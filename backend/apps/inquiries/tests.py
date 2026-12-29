"""Моделите на запитванията и преместването на заварените редове към получатели."""

from contextlib import redirect_stdout
from datetime import date
from decimal import Decimal
from io import StringIO

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from django.urls import reverse

from apps.accounts.models import Role, User
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.weddings.models import Wedding

from .models import Inquiry, Message, Offer, OfferStatus, RecipientStatus
from .testing import make_inquiry


class InquiryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.vendor = User.objects.create_user(email="foto@example.com", role=Role.VENDOR)
        cls.studios = [
            make_business(cls.vendor, name, ServiceCategory.PHOTO)
            for name in ("Студио А", "Студио Б")
        ]
        cls.couple = User.objects.create_user(email="maria@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Мария и Иван")

    def test_one_inquiry_goes_to_several_businesses_and_collects_offers(self):
        inquiry = make_inquiry(self.wedding, *self.studios, message="Търсим фотограф за 8 часа.")
        first, second = inquiry.recipients.all()
        Offer.objects.create(recipient=first, final_price=Decimal("900"))
        Offer.objects.create(recipient=second, final_price=Decimal("750"))

        cheapest = Offer.objects.filter(recipient__inquiry=inquiry).order_by("final_price").first()
        self.assertEqual(cheapest.recipient.business, self.studios[1])
        self.assertEqual(cheapest.status, OfferStatus.DRAFT)
        self.assertEqual(cheapest.currency, "EUR")
        self.assertEqual(first.status, RecipientStatus.NEW)
        self.assertEqual(inquiry.details, {})

    def test_the_database_keeps_one_offer_per_recipient_apart_from_the_withdrawn(self):
        recipient = make_inquiry(self.wedding, self.studios[0]).recipients.get()
        Offer.objects.create(recipient=recipient, status=OfferStatus.WITHDRAWN)
        Offer.objects.create(recipient=recipient, status=OfferStatus.WITHDRAWN)
        Offer.objects.create(recipient=recipient, status=OfferStatus.DECLINED)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Offer.objects.create(recipient=recipient)

    def test_accepted_offers_stay_beside_the_next_one(self):
        # Всяка приета оферта е версия на сделката; до нея стои само една нова.
        recipient = make_inquiry(self.wedding, self.studios[0]).recipients.get()
        Offer.objects.create(recipient=recipient, status=OfferStatus.ACCEPTED)
        Offer.objects.create(recipient=recipient, status=OfferStatus.ACCEPTED)
        Offer.objects.create(recipient=recipient)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Offer.objects.create(recipient=recipient)

    def test_one_firm_is_a_recipient_only_once(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_inquiry(self.wedding, self.studios[0], self.studios[0])

    def test_a_message_knows_whose_side_it_is(self):
        recipient = make_inquiry(self.wedding, self.studios[0]).recipients.get()
        asked = Message.objects.create(recipient=recipient, sender=self.couple, text="?")
        told = Message.objects.create(recipient=recipient, sender=self.vendor, text="!")
        self.assertEqual((asked.side, told.side), ("couple", "firm"))

    def test_without_an_answer(self):
        def one(**extra):
            inquiry = make_inquiry(self.wedding, self.studios[0], **extra)
            return inquiry, inquiry.recipients.get()

        waiting = {one()[0]}
        # Реплика на двойката и чернова на фирмата не са отговор.
        inquiry, recipient = one()
        Message.objects.create(recipient=recipient, sender=self.couple, text="?")
        Offer.objects.create(recipient=recipient)
        waiting.add(inquiry)
        Message.objects.create(recipient=one()[1], sender=self.vendor, text="Да")
        Offer.objects.create(recipient=one()[1], status=OfferStatus.SENT)
        declined = one()[1]
        declined.status = RecipientStatus.DECLINED
        declined.save()
        one(is_open=False)

        self.assertEqual(set(Inquiry.objects.unanswered()), waiting)


class InquiryAdminTests(TestCase):
    """Кутията за особените отговори в таблото."""

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.wedding = Wedding.objects.create(owner=cls.boss, title="Мария и Иван")

    def add(self, details):
        self.client.force_login(self.boss)
        return self.client.post(
            reverse("admin:inquiries_inquiry_add"),
            {
                "wedding": self.wedding.pk,
                "category": "photo",
                "message": "Здравейте",
                "details": details,
                "recipients-TOTAL_FORMS": "0",
                "recipients-INITIAL_FORMS": "0",
                "recipients-MIN_NUM_FORMS": "0",
                "recipients-MAX_NUM_FORMS": "1000",
            },
        )

    def test_the_task_is_not_changed_from_the_panel(self):
        # Смяната би показала скрито запитване и сделката му на другия от двойката.
        self.client.force_login(self.boss)
        inquiry = Inquiry.objects.create(wedding=self.wedding, category="photo", message="Здравейте")
        for name, args in (("add", ()), ("change", (inquiry.pk,))):
            with self.subTest(page=name):
                response = self.client.get(reverse(f"admin:inquiries_inquiry_{name}", args=args))
                self.assertEqual(response.status_code, 200)
                self.assertNotIn("task", response.context["adminform"].form.fields)

    def test_an_empty_box_is_an_empty_object(self):
        for details in ("", "null"):
            with self.subTest(details=details):
                self.assertEqual(self.add(details).status_code, 302)
        self.assertEqual([row.details for row in Inquiry.objects.all()], [{}, {}])

    def test_only_an_object_is_accepted(self):
        for details in ("[1]", "[]", "8", '"text"'):
            with self.subTest(details=details):
                response = self.add(details)
                self.assertEqual(response.status_code, 200)
                self.assertIn("details", response.context["adminform"].form.errors)
        self.assertEqual(Inquiry.objects.count(), 0)


class RecipientMigrationTests(TransactionTestCase):
    """Заварените запитвания: всяка двойка „запитване–фирма“ става получател."""

    BEFORE = "0003_music_module_kinds"
    AFTER = "0006_recipients_replace_businesses"

    def migrate(self, name):
        """Моделите според миграциите, които остават приложени след връщането.

        Части, чиито миграции стъпват на по-нова от `name` (apps.deals), се
        връщат заедно с нея и не влизат.
        """
        MigrationExecutor(connection).migrate([("inquiries", name)])
        loader = MigrationExecutor(connection).loader
        applied = [node for node in loader.applied_migrations if node in loader.graph.nodes]
        return loader.project_state(applied).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_rows_are_moved_to_recipients(self):
        self.addCleanup(self.to_latest)
        apps = self.migrate(self.BEFORE)
        get = apps.get_model
        User_, Business = get("accounts", "User"), get("directory", "Business")
        OldInquiry, OldOffer = get("inquiries", "Inquiry"), get("inquiries", "Offer")
        OldMessage = get("inquiries", "Message")

        couple = User_.objects.create(email="maria@example.com")
        # Заредените с миграция градове може вече да са изчистени от друга такава проба.
        city, _created = get("directory", "City").objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        owners, firms = [], []
        for name in ("a", "b", "c"):
            owner = User_.objects.create(email=f"{name}@example.com")
            owners.append(owner)
            firms.append(
                Business.objects.create(
                    owner=owner, category="photo", name=name, city=city, status="approved"
                )
            )
        a, b, c = firms
        wedding = get("weddings", "Wedding").objects.create(owner=couple, title="М и И")
        inquiry = OldInquiry.objects.create(wedding=wedding, category="photo", message="?")
        inquiry.businesses.add(a, b)

        def offer(firm, price, status="sent"):
            return OldOffer.objects.create(
                inquiry=inquiry, business=firm, price=Decimal(price), status=status,
                valid_until=date(2027, 5, 1),
            ).pk

        older = offer(a, "100")
        newer = offer(a, "200")
        # Фирма c не е между избраните фирми на запитването (добавено от таблото).
        stray = offer(c, "300", "accepted")
        asked = OldMessage.objects.create(
            inquiry=inquiry, business=b, sender=couple, text="Въпрос"
        ).pk
        told = OldMessage.objects.create(
            inquiry=inquiry, business=b, sender=owners[1], text="Отговор"
        ).pk

        out = StringIO()
        with redirect_stdout(out):
            apps = self.migrate(self.AFTER)
        get = apps.get_model
        Recipient, NewOffer = get("inquiries", "InquiryRecipient"), get("inquiries", "Offer")

        rows = {row.business_id: row for row in Recipient.objects.all()}
        self.assertEqual(set(rows), {a.pk, b.pk, c.pk})
        self.assertEqual(
            {firm: row.status for firm, row in rows.items()},
            {a.pk: "offer", b.pk: "answered", c.pk: "accepted"},
        )
        self.assertEqual(rows[a.pk].created_at, inquiry.created_at)
        offers = {
            row.pk: (row.recipient_id, row.final_price, row.status, row.sent_at is not None)
            for row in NewOffer.objects.all()
        }
        self.assertEqual(
            offers,
            {
                older: (rows[a.pk].pk, Decimal("100"), "withdrawn", True),
                newer: (rows[a.pk].pk, Decimal("200"), "sent", True),
                stray: (rows[c.pk].pk, Decimal("300"), "accepted", True),
            },
        )
        messages = {
            row.pk: (row.recipient_id, row.side)
            for row in get("inquiries", "Message").objects.all()
        }
        self.assertEqual(
            messages, {asked: (rows[b.pk].pk, "couple"), told: (rows[b.pk].pk, "firm")}
        )
        # Нищо не е направено мълчаливо: двата особени случая са казани.
        report = out.getvalue()
        self.assertIn(f"offer {stray}", report)
        self.assertIn(f"offer {older}", report)
