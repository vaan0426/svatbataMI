"""Адресите на запитванията: кой какво вижда и може, какво се отказва и кои писма тръгват."""

from datetime import date, timedelta
from decimal import Decimal

from django.core import mail as django_mail
from django.db import transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import AccountKind
from apps.accounts.testing import make_user
from apps.core.models import Setting
from apps.deals.models import Deal
from apps.deals.services import cancel
from apps.directory.models import BusinessStatus, CategoryPolicy, ServiceCategory
from apps.directory.testing import city, make_business
from apps.guests.models import Guest, GuestPart
from apps.weddings.models import MemberPreset, Task, Wedding, WeddingMember

from .models import (
    Inquiry,
    InquiryRecipient,
    Message,
    Offer,
    OfferStatus,
    RecipientStatus,
    Side,
)
from .testing import make_inquiry, offer_fields

PHOTO = ServiceCategory.PHOTO
SITE = "https://svatbatami.example"


def couple_url(wedding, *parts) -> str:
    return "/".join([f"/api/weddings/{wedding.pk}/inquiries", *map(str, parts)]) + "/"


def firm_url(business, *parts) -> str:
    return "/".join([f"/api/businesses/{business.pk}/inquiries", *map(str, parts)]) + "/"


@override_settings(FRONTEND_URL=SITE)
class InquiryCase(APITestCase):
    """Двойка с една сватба и три фотографски студия на трима различни хора."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com", first_name="Мария", phone="0888111222")
        cls.wedding = Wedding.objects.create(
            owner=cls.couple,
            title="Мария и Иван",
            date=timezone.localdate() + timedelta(days=200),
            city=city(),
            expected_guests=120,
        )
        cls.task = Task.objects.create(wedding=cls.wedding, title="Избор на фотограф")
        cls.owners, cls.firms = [], []
        for letter in ("a", "b", "c"):
            owner = make_user(f"foto-{letter}@example.com", account_kind=AccountKind.BUSINESS)
            cls.owners.append(owner)
            cls.firms.append(make_business(owner, f"Студио {letter.upper()}", PHOTO))
        cls.owner_a, cls.owner_b, cls.owner_c = cls.owners
        cls.firm_a, cls.firm_b, cls.firm_c = cls.firms
        cls.stranger = make_user("chuzhd@example.com")

    def login(self, user):
        self.client.force_authenticate(user)

    def new_inquiry(self, **changes):
        body = {
            "category": "photo",
            "message": "Търсим фотограф за целия ден.",
            "businesses": [self.firm_a.pk, self.firm_b.pk],
        }
        body.update(changes)
        return self.client.post(couple_url(self.wedding), body, format="json")

    def two_firm_inquiry(self):
        inquiry = make_inquiry(self.wedding, self.firm_a, self.firm_b)
        first, second = inquiry.recipients.order_by("id")
        return inquiry, first, second

    def send_offer(self, recipient, **changes):
        """Фирмата на получателя прави и праща оферта през адресите."""
        business = recipient.business
        self.login(business.owner)
        made = self.client.post(
            firm_url(business, recipient.pk, "offer"), offer_fields(**changes), format="json"
        )
        self.assertEqual(made.status_code, 201, made.data)
        sent = self.client.post(firm_url(business, recipient.pk, "offer", "send"))
        self.assertEqual(sent.status_code, 200, sent.data)
        # Най-новата: до нея може да стоят приети по-рано оферти.
        return recipient.offers.exclude(status=OfferStatus.WITHDRAWN).first()


class CoupleSendsTests(InquiryCase):
    def setUp(self):
        self.login(self.couple)

    def test_one_inquiry_to_two_firms(self):
        response = self.new_inquiry(task=self.task.pk, details={"hours": 8})
        self.assertEqual(response.status_code, 201, response.data)
        inquiry = Inquiry.objects.get()
        self.assertEqual(response.data["id"], inquiry.pk)
        self.assertEqual(response.data["task"], self.task.pk)
        self.assertEqual(response.data["task_title"], "Избор на фотограф")
        self.assertEqual(response.data["details"], {"hours": 8})
        # Датата и броят гости идват от сватбата, ако не са казани.
        self.assertEqual(response.data["event_date"], str(self.wedding.date))
        self.assertEqual(response.data["guests_count"], 120)
        rows = response.data["recipients"]
        self.assertEqual(
            [(row["business"]["id"], row["status"]) for row in rows],
            [(self.firm_a.pk, "new"), (self.firm_b.pk, "new")],
        )
        self.assertEqual(rows[0]["business"]["name"], "Студио A")
        self.assertEqual((rows[0]["messages"], rows[0]["offers"]), ([], []))

    def test_each_firm_owner_gets_a_letter_without_the_text(self):
        self.new_inquiry()
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["foto-a@example.com", "foto-b@example.com"],
        )
        for letter in django_mail.outbox:
            self.assertIn(f"\n{SITE}/moyata-firma\n", letter.body)
            self.assertNotIn("целия ден", letter.body)
            self.assertNotIn("Мария", letter.body)
        first = next(m for m in django_mail.outbox if m.to == ["foto-a@example.com"])
        self.assertIn("Студио A", first.body)
        self.assertNotIn("Студио B", first.body)

    def test_demo_firm_gets_no_letter(self):
        self.firm_a.is_demo = True
        self.firm_a.save(update_fields=["is_demo"])
        self.assertEqual(self.new_inquiry().status_code, 201)
        self.assertEqual([m.to for m in django_mail.outbox], [["foto-b@example.com"]])

    def test_only_firms_that_couples_see_and_of_the_chosen_kind(self):
        owner = make_user("drug@example.com")
        refused = {
            "waiting": make_business(owner, "Чакаща", PHOTO, status=BusinessStatus.PENDING),
            "hidden": make_business(owner, "Скрита", PHOTO, status=BusinessStatus.HIDDEN),
            "closed kind": make_business(owner, "Винарна", ServiceCategory.WINERY),
            "another kind": make_business(owner, "Зала", ServiceCategory.VENUE),
        }
        numbers = {name: firm.pk for name, firm in refused.items()}
        numbers["missing"] = 999_999
        answers = set()
        for name, number in numbers.items():
            with self.subTest(name=name):
                category = "winery" if name == "closed kind" else "photo"
                response = self.new_inquiry(
                    category=category, businesses=[self.firm_a.pk, number]
                )
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(set(response.data), {"businesses"})
                answers.add(str(response.data["businesses"]))
        # Отговорът не издава защо фирмата не може да получи запитване.
        self.assertEqual(len(answers), 1)
        self.assertEqual(Inquiry.objects.count(), 0)
        self.assertEqual(django_mail.outbox, [])

    def test_a_closed_kind_is_refused_even_for_an_approved_firm(self):
        CategoryPolicy.objects.filter(category="photo").update(is_open=False)
        self.assertEqual(self.new_inquiry().status_code, 400)

    def test_the_same_firm_twice_is_one_recipient(self):
        response = self.new_inquiry(businesses=[self.firm_a.pk, self.firm_a.pk])
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(InquiryRecipient.objects.count(), 1)

    def test_what_is_missing_or_wrong_in_the_request(self):
        cases = {
            "businesses": {"businesses": []},
            "category": {"category": "nyama"},
            "message": {"message": "   "},
            "guests_count": {"guests_count": -1},
            "details": {"details": ["не", "е", "обект"]},
        }
        for field, change in cases.items():
            with self.subTest(field=field):
                response = self.new_inquiry(**change)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
        self.assertEqual(Inquiry.objects.count(), 0)

    def test_details_must_be_a_small_object_that_the_database_takes(self):
        for name, details in (
            ("text", "осем часа"),
            ("number", 8),
            ("huge", {"note": "а" * 5000}),
            ("zero byte", {"note": "a\x00b"}),
        ):
            with self.subTest(name=name):
                response = self.new_inquiry(details=details)
                self.assertEqual(response.status_code, 400)
        # Половин знак не може да се прати с клиента на пробите: тялото е на ръка.
        body = (
            '{"category": "photo", "message": "x", "businesses": [%d], '
            '"details": {"note": "\\ud800"}}' % self.firm_a.pk
        )
        response = self.client.post(
            couple_url(self.wedding), body, content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("details", response.data)
        self.assertEqual(Inquiry.objects.count(), 0)

    def test_the_task_must_be_of_this_wedding(self):
        other = Wedding.objects.create(owner=self.stranger, title="Чужда")
        foreign = Task.objects.create(wedding=other, title="Чужда задача")
        answers = []
        for number in (foreign.pk, 999_999):
            response = self.new_inquiry(task=number)
            self.assertEqual(response.status_code, 400)
            answers.append(response.data)
        self.assertEqual(answers[0], answers[1])

    def test_a_task_hidden_from_the_partner_stays_hidden_here_too(self):
        partner = make_user("ivan@example.com")
        WeddingMember.objects.create(
            wedding=self.wedding, user=partner, preset=MemberPreset.PARTNER
        )
        for user, side in ((self.couple, "bride"), (partner, "groom")):
            Guest.objects.create(
                wedding=self.wedding,
                full_name=user.email,
                part=GuestPart.PARTNER,
                side=side,
                user=user,
            )
        hidden = Task.objects.create(
            wedding=self.wedding, title="Тайна", track="bride", is_private=True
        )
        self.login(partner)
        missing = self.new_inquiry(task=10**9)
        refused = self.new_inquiry(task=hidden.pk)
        self.assertEqual((refused.status_code, refused.data), (400, missing.data))
        self.assertFalse(Inquiry.objects.exists())

        self.login(self.couple)
        made = self.new_inquiry(task=hidden.pk)
        self.assertEqual((made.status_code, made.data["task"]), (201, hidden.pk))
        number = made.data["id"]
        one = self.client.get(couple_url(self.wedding, number))
        self.assertEqual((one.status_code, one.data["task"]), (200, hidden.pk))
        # Другият не вижда и самото запитване (подробно — в HiddenInquiryTests).
        self.login(partner)
        self.assertEqual(self.client.get(couple_url(self.wedding)).data["count"], 0)
        self.assertEqual(self.client.get(couple_url(self.wedding, number)).status_code, 404)

    def test_deleting_the_task_keeps_the_inquiry(self):
        self.new_inquiry(task=self.task.pk)
        self.task.delete()
        self.assertIsNone(Inquiry.objects.get().task)

    def test_at_most_five_firms_in_one_inquiry(self):
        extra = [make_business(self.owner_a, f"Още {n}", PHOTO) for n in range(3)]
        ids = [firm.pk for firm in [*self.firms, *extra]]
        response = self.new_inquiry(businesses=ids)
        self.assertEqual(response.status_code, 400)
        self.assertIn("businesses", response.data)
        self.assertEqual(self.new_inquiry(businesses=ids[:5]).status_code, 201)

    def test_limits_come_from_the_settings(self):
        Setting.objects.filter(key="inquiry_recipients_max").update(value_int=1)
        self.assertEqual(self.new_inquiry().status_code, 400)

    def test_how_many_firms_of_one_kind_a_wedding_may_ask(self):
        Setting.objects.filter(key="inquiry_per_category_per_wedding").update(value_int=2)
        self.assertEqual(self.new_inquiry().status_code, 201)
        # Същите фирми втори път не са нови.
        self.assertEqual(self.new_inquiry().status_code, 201)
        response = self.new_inquiry(businesses=[self.firm_c.pk])
        self.assertEqual(response.status_code, 400)
        self.assertIn("businesses", response.data)

    def test_how_many_firms_a_wedding_may_ask_in_one_day(self):
        Setting.objects.filter(key="inquiry_recipients_per_day").update(value_int=3)
        self.assertEqual(self.new_inquiry().status_code, 201)
        self.assertEqual(self.new_inquiry().status_code, 400)
        InquiryRecipient.objects.update(created_at=timezone.now() - timedelta(hours=25))
        self.assertEqual(self.new_inquiry().status_code, 201)

    def test_partner_sends_too(self):
        partner = make_user("ivan@example.com")
        WeddingMember.objects.create(
            wedding=self.wedding, user=partner, preset=MemberPreset.PARTNER
        )
        self.login(partner)
        self.assertEqual(self.new_inquiry().status_code, 201)

    def test_list_is_newest_first_and_paged(self):
        first = make_inquiry(self.wedding, self.firm_a)
        second = make_inquiry(self.wedding, self.firm_b)
        response = self.client.get(couple_url(self.wedding))
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data["results"]], [second.pk, first.pk])
        row = response.data["results"][0]
        self.assertEqual(row["recipients"][0]["business"]["name"], "Студио B")
        self.assertNotIn("offers", row["recipients"][0])


class LimitsForTheSiteTests(InquiryCase):
    """Какво научава сайтът за границите: числата без вход и код на всеки отказ."""

    URL = "/api/inquiry-limits/"

    def test_anyone_reads_the_three_numbers_of_the_team_panel(self):
        response = self.client.get(self.URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {"firms_per_inquiry": 5, "firms_per_kind": 10, "firms_per_day": 15},
        )
        setting = Setting.objects.get(key="inquiry_recipients_max")
        setting.value_int = 2
        setting.save()
        self.assertEqual(self.client.get(self.URL).data["firms_per_inquiry"], 2)

    def test_the_numbers_can_only_be_read(self):
        self.assertEqual(self.client.post(self.URL, {}, format="json").status_code, 405)

    def test_each_limit_says_which_it_is(self):
        self.login(self.couple)
        cases = (
            ("inquiry_recipients_max", "inquiry_too_many_firms"),
            ("inquiry_per_category_per_wedding", "inquiry_kind_limit"),
            ("inquiry_recipients_per_day", "inquiry_day_limit"),
        )
        for key, code in cases:
            with self.subTest(key=key):
                before = Setting.objects.get(key=key).value_int
                Setting.objects.filter(key=key).update(value_int=1)
                response = self.new_inquiry()
                Setting.objects.filter(key=key).update(value_int=before)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(set(response.data), {"businesses", "code"})
                self.assertEqual(response.data["code"], code)
        self.assertEqual(Inquiry.objects.count(), 0)


class HiddenAndTheLimitsTests(InquiryCase):
    """Границите не издават, че другият от двойката има скрити запитвания."""

    KIND, DAY = "inquiry_per_category_per_wedding", "inquiry_recipients_per_day"

    def setUp(self):
        self.partner = make_user("ivan@example.com")
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.partner, preset=MemberPreset.PARTNER
        )
        Guest.objects.create(
            wedding=self.wedding,
            full_name="Иван",
            part=GuestPart.PARTNER,
            side="groom",
            user=self.partner,
        )
        secret = Task.objects.create(
            wedding=self.wedding, title="Изненада", track="groom", is_private=True
        )
        self.login(self.partner)
        self.assertEqual(self.new_inquiry(task=secret.pk).status_code, 201)

    def asked(self, user, *firms):
        self.login(user)
        response = self.new_inquiry(businesses=[firm.pk for firm in firms])
        return response.status_code, response.data.get("code")

    def test_the_hidden_ones_count_only_for_the_one_who_sees_them(self):
        for key, code in ((self.KIND, "inquiry_kind_limit"), (self.DAY, "inquiry_day_limit")):
            with self.subTest(key=key):
                before = Setting.objects.get(key=key).value_int
                Setting.objects.filter(key=key).update(value_int=2)
                shown = Inquiry.objects.filter(task=None)
                # Неговите две фирми пълнят неговата граница…
                self.assertEqual(self.asked(self.partner, self.firm_c), (400, code))
                # …а за нея още няма запитване: нова фирма и тайно питана минават еднакво.
                self.assertEqual(self.asked(self.couple, self.firm_c), (201, None))
                self.assertEqual(self.asked(self.couple, self.firm_a), (201, None))
                # Своите ѝ се броят, както досега.
                self.assertEqual(self.asked(self.couple, self.firm_b), (400, code))
                shown.delete()
                Setting.objects.filter(key=key).update(value_int=before)

    def test_nothing_changes_when_the_other_leaves(self):
        for key in (self.KIND, self.DAY):
            Setting.objects.filter(key=key).update(value_int=2)
        self.login(self.partner)
        left = self.client.post(f"/api/weddings/{self.wedding.pk}/partner/leave/")
        self.assertEqual(left.status_code, 204)
        self.assertEqual(self.asked(self.couple, self.firm_c, self.firm_a), (201, None))


class WeddingAccessTests(InquiryCase):
    """Кой стига до запитванията на една сватба."""

    def setUp(self):
        self.inquiry, self.first, _second = self.two_firm_inquiry()
        self.offer = Offer.objects.create(
            recipient=self.first, status=OfferStatus.SENT, **offer_fields()
        )

    def urls(self):
        inquiry, first = self.inquiry.pk, self.first.pk
        return (
            ("get", couple_url(self.wedding)),
            ("post", couple_url(self.wedding)),
            ("get", couple_url(self.wedding, inquiry)),
            ("post", couple_url(self.wedding, inquiry, "recipients", first, "messages")),
            ("post", couple_url(self.wedding, inquiry, "offers", self.offer.pk, "accept")),
            ("post", couple_url(self.wedding, inquiry, "offers", self.offer.pk, "decline")),
        )

    def assertEveryAddress(self, status):
        body = {"category": "photo", "message": "x", "businesses": [self.firm_c.pk], "text": "x"}
        for method, url in self.urls():
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, status)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, OfferStatus.SENT)
        self.assertEqual((Inquiry.objects.count(), Message.objects.count()), (1, 0))

    def test_user_of_another_wedding_gets_404(self):
        Wedding.objects.create(owner=self.stranger, title="Друга")
        self.login(self.stranger)
        self.assertEveryAddress(404)

    def test_the_firms_owner_is_not_part_of_the_wedding(self):
        self.login(self.owner_a)
        self.assertEveryAddress(404)

    def test_helpers_have_no_inquiries(self):
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            with self.subTest(preset=preset):
                helper = make_user(f"{preset}@example.com")
                WeddingMember.objects.create(
                    wedding=self.wedding, user=helper, preset=preset, side="bride"
                )
                self.login(helper)
                self.assertEveryAddress(403)

    def test_without_login(self):
        self.assertEveryAddress(401)

    def test_unconfirmed_e_mail_only_looks(self):
        self.couple.email_verified_at = None
        self.couple.save(update_fields=["email_verified_at"])
        self.login(self.couple)
        for method, url in self.urls():
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, {}, format="json")
                if method == "get":
                    self.assertEqual(response.status_code, 200)
                else:
                    self.assertEqual(response.status_code, 403)
                    self.assertEqual(response.data["code"], "email_not_verified")

    def test_inquiry_recipient_and_offer_of_another_wedding_are_not_found(self):
        other = Wedding.objects.create(owner=self.stranger, title="Друга")
        foreign = make_inquiry(other, self.firm_c)
        theirs = foreign.recipients.get()
        offer = Offer.objects.create(recipient=theirs, status=OfferStatus.SENT, **offer_fields())
        self.login(self.couple)
        mine = self.inquiry.pk
        for method, url in (
            ("get", couple_url(self.wedding, foreign.pk)),
            ("get", couple_url(self.wedding, 10**30)),
            ("post", couple_url(self.wedding, foreign.pk, "recipients", theirs.pk, "messages")),
            ("post", couple_url(self.wedding, mine, "recipients", theirs.pk, "messages")),
            ("post", couple_url(self.wedding, mine, "offers", offer.pk, "accept")),
            ("post", couple_url(self.wedding, mine, "offers", 999_999, "accept")),
        ):
            with self.subTest(url=url):
                response = getattr(self.client, method)(url, {"text": "x"}, format="json")
                self.assertEqual(response.status_code, 404)
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.SENT)


class FirmAccessTests(InquiryCase):
    """Фирма вижда само своите редове и нищо за другите получатели."""

    def setUp(self):
        self.inquiry, self.mine, self.other = self.two_firm_inquiry()
        Message.objects.create(recipient=self.other, sender=self.couple, text="Тайна за B")
        self.other_offer = Offer.objects.create(
            recipient=self.other,
            status=OfferStatus.SENT,
            **offer_fields(included="Тайната оферта на B", final_price="777.00"),
        )

    def writes(self, business, recipient):
        return (
            ("post", firm_url(business, recipient.pk, "messages")),
            ("post", firm_url(business, recipient.pk, "offer")),
            ("patch", firm_url(business, recipient.pk, "offer")),
            ("post", firm_url(business, recipient.pk, "offer", "send")),
            ("post", firm_url(business, recipient.pk, "offer", "withdraw")),
            ("post", firm_url(business, recipient.pk, "decline")),
        )

    def assertNothingChanged(self):
        self.other.refresh_from_db()
        self.other_offer.refresh_from_db()
        self.assertEqual(self.other.status, RecipientStatus.NEW)
        self.assertEqual(self.other_offer.status, OfferStatus.SENT)
        self.assertEqual((Message.objects.count(), Offer.objects.count()), (1, 1))

    def test_another_firms_recipient_is_the_same_404_as_a_missing_one(self):
        self.login(self.owner_a)
        body = {"text": "x", **offer_fields()}
        for method, url in (
            ("get", firm_url(self.firm_a, self.other.pk)),
            ("get", firm_url(self.firm_a, 999_999)),
            *self.writes(self.firm_a, self.other),
        ):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, 404)
                self.assertEqual(set(response.data), {"detail"})
        self.assertNothingChanged()

    def test_another_persons_firm_is_404(self):
        self.login(self.owner_a)
        body = {"text": "x", **offer_fields()}
        for method, url in (
            ("get", firm_url(self.firm_b)),
            ("get", firm_url(self.firm_b, self.other.pk)),
            *self.writes(self.firm_b, self.other),
        ):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, 404)
        self.assertNothingChanged()

    def test_the_couple_cannot_use_the_firms_side(self):
        self.login(self.couple)
        self.assertEqual(self.client.get(firm_url(self.firm_a)).status_code, 404)
        self.assertEqual(self.client.get(firm_url(self.firm_a, self.mine.pk)).status_code, 404)

    def test_the_answers_carry_nothing_about_the_other_firm(self):
        self.login(self.owner_a)
        listed = self.client.get(firm_url(self.firm_a))
        self.assertEqual([row["id"] for row in listed.data["results"]], [self.mine.pk])
        answers = [listed, self.client.get(firm_url(self.firm_a, self.mine.pk))]
        answers.append(
            self.client.post(
                firm_url(self.firm_a, self.mine.pk, "messages"), {"text": "Да"}, format="json"
            )
        )
        answers.append(
            self.client.post(
                firm_url(self.firm_a, self.mine.pk, "offer"), offer_fields(), format="json"
            )
        )
        answers.append(self.client.post(firm_url(self.firm_a, self.mine.pk, "offer", "send")))
        for response in answers:
            self.assertLess(response.status_code, 300, response.data)
            text = response.content.decode()
            for secret in ("Студио B", "Тайна", "777.00", "foto-b"):
                self.assertNotIn(secret, text)
        detail = answers[1].data
        self.assertEqual(
            set(detail),
            {
                *("id", "status", "created_at", "first_reply_at", "inquiry", "awaits_reply"),
                *("messages", "offers", "deal_cancelled", "deal", "deal_replaced"),
            },
        )
        self.assertEqual(
            set(detail["inquiry"]),
            {"category", "message", "event_date", "guests_count", "city", "details"},
        )
        self.assertEqual(detail["inquiry"]["city"]["slug"], "sofia")
        self.assertEqual((detail["messages"], detail["offers"]), ([], []))

    def test_no_names_e_mail_or_phone_of_the_couple(self):
        Message.objects.create(recipient=self.mine, sender=self.couple, text="Здравейте")
        self.login(self.owner_a)
        for response in (
            self.client.get(firm_url(self.firm_a)),
            self.client.get(firm_url(self.firm_a, self.mine.pk)),
        ):
            text = response.content.decode()
            for private in ("maria@example.com", "0888111222", "Мария"):
                self.assertNotIn(private, text)
        self.assertEqual(response.data["messages"][0]["side"], "couple")

    def test_reading_marks_the_recipient_as_seen(self):
        self.login(self.owner_a)
        self.client.get(firm_url(self.firm_a))
        self.mine.refresh_from_db()
        self.assertEqual(self.mine.status, RecipientStatus.NEW)
        response = self.client.get(firm_url(self.firm_a, self.mine.pk))
        self.assertEqual(response.data["status"], "seen")
        self.mine.refresh_from_db()
        self.assertIsNotNone(self.mine.seen_at)

    def test_unconfirmed_e_mail_only_looks(self):
        self.owner_a.email_verified_at = None
        self.owner_a.save(update_fields=["email_verified_at"])
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_url(self.firm_a, self.mine.pk)).status_code, 200)
        for method, url in self.writes(self.firm_a, self.mine):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, {"text": "x"}, format="json")
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data["code"], "email_not_verified")
        self.mine.refresh_from_db()
        self.assertEqual(self.mine.status, RecipientStatus.NEW)
        self.assertNothingChanged()

    def test_a_firm_not_yet_approved_still_reads_its_own_rows(self):
        self.firm_a.status = BusinessStatus.RETURNED
        self.firm_a.save(update_fields=["status"])
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_url(self.firm_a, self.mine.pk)).status_code, 200)


class FirmNoLongerShownTests(InquiryCase):
    """Фирма, скрита след запитването: чете и се оттегля, но не стига до двойката."""

    def setUp(self):
        self.inquiry, self.first, self.second = self.two_firm_inquiry()
        self.offer = self.send_offer(self.first)
        self.login(self.owner_b)
        self.client.post(
            firm_url(self.firm_b, self.second.pk, "offer"), offer_fields(), format="json"
        )
        django_mail.outbox.clear()

    def hide(self, *firms):
        for firm in firms:
            firm.status = BusinessStatus.HIDDEN
            firm.save(update_fields=["status"])

    def assertRefused(self, response):
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data["code"], "firm_not_available")

    def test_a_hidden_firm_cannot_write_or_send_and_its_offer_is_not_accepted(self):
        self.hide(self.firm_a, self.firm_b)
        self.login(self.owner_a)
        url = firm_url(self.firm_a, self.first.pk, "messages")
        self.assertRefused(self.client.post(url, {"text": "Пишете ми"}, format="json"))
        self.login(self.owner_b)
        self.assertRefused(
            self.client.post(firm_url(self.firm_b, self.second.pk, "offer", "send"))
        )
        self.login(self.couple)
        url = couple_url(self.wedding, self.inquiry.pk, "offers", self.offer.pk, "accept")
        self.assertRefused(self.client.post(url))
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, OfferStatus.SENT)
        self.assertEqual(Message.objects.count(), 0)
        self.assertEqual(Offer.objects.filter(status=OfferStatus.DRAFT).count(), 1)
        self.assertEqual(django_mail.outbox, [])

    def test_a_firm_of_a_kind_that_is_closed_later_is_refused_too(self):
        CategoryPolicy.objects.filter(category="photo").update(is_open=False)
        self.login(self.couple)
        url = couple_url(self.wedding, self.inquiry.pk, "offers", self.offer.pk, "accept")
        self.assertRefused(self.client.post(url))

    def test_reading_withdrawing_and_declining_stay_open(self):
        self.hide(self.firm_a, self.firm_b)
        self.login(self.couple)
        self.assertEqual(
            self.client.get(couple_url(self.wedding, self.inquiry.pk)).status_code, 200
        )
        url = couple_url(self.wedding, self.inquiry.pk, "offers", self.offer.pk, "decline")
        self.assertEqual(self.client.post(url).status_code, 200)
        self.login(self.owner_a)
        self.assertEqual(
            self.client.get(firm_url(self.firm_a, self.first.pk)).status_code, 200
        )
        url = firm_url(self.firm_a, self.first.pk, "offer", "withdraw")
        self.assertEqual(self.client.post(url).status_code, 200)
        self.login(self.owner_b)
        url = firm_url(self.firm_b, self.second.pk, "decline")
        self.assertEqual(self.client.post(url).status_code, 200)


class DemoProfileTests(InquiryCase):
    """Пробният профил само гледа — и от двете страни."""

    def as_demo(self, user):
        token = RefreshToken.for_user(user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def test_demo_couple_cannot_send_or_write(self):
        demo = make_user("elena@svatbatami.example")
        wedding = Wedding.objects.create(owner=demo, title="Пробна")
        inquiry = make_inquiry(wedding, self.firm_a)
        recipient = inquiry.recipients.get()
        offer = Offer.objects.create(
            recipient=recipient, status=OfferStatus.SENT, **offer_fields()
        )
        self.as_demo(demo)
        self.assertEqual(self.client.get(couple_url(wedding, inquiry.pk)).status_code, 200)
        for url in (
            couple_url(wedding),
            couple_url(wedding, inquiry.pk, "recipients", recipient.pk, "messages"),
            couple_url(wedding, inquiry.pk, "offers", offer.pk, "accept"),
            couple_url(wedding, inquiry.pk, "offers", offer.pk, "decline"),
        ):
            with self.subTest(url=url):
                response = self.client.post(url, {"text": "x"}, format="json")
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data["code"], "demo_read_only")

    def test_demo_firm_cannot_answer(self):
        demo = make_user("firmi@svatbatami.example")
        firm = make_business(demo, "Примерно студио", PHOTO, is_demo=True)
        recipient = make_inquiry(self.wedding, firm).recipients.get()
        self.as_demo(demo)
        self.assertEqual(self.client.get(firm_url(firm, recipient.pk)).status_code, 200)
        for method, url in (
            ("post", firm_url(firm, recipient.pk, "messages")),
            ("post", firm_url(firm, recipient.pk, "offer")),
            ("patch", firm_url(firm, recipient.pk, "offer")),
            ("post", firm_url(firm, recipient.pk, "offer", "send")),
            ("post", firm_url(firm, recipient.pk, "offer", "withdraw")),
            ("post", firm_url(firm, recipient.pk, "decline")),
        ):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, {"text": "x"}, format="json")
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data["code"], "demo_read_only")
        recipient.refresh_from_db()
        # И гледането не отбелязва нищо.
        self.assertEqual(recipient.status, RecipientStatus.NEW)


class ConversationTests(InquiryCase):
    def test_each_firm_has_its_own_conversation(self):
        inquiry, first, second = self.two_firm_inquiry()
        self.login(self.couple)
        url = couple_url(self.wedding, inquiry.pk, "recipients", first.pk, "messages")
        response = self.client.post(url, {"text": "Имате ли свободна дата?"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.login(self.owner_a)
        response = self.client.post(
            firm_url(self.firm_a, first.pk, "messages"), {"text": "Да."}, format="json"
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            [(m["side"], m["text"]) for m in response.data["messages"]],
            [("couple", "Имате ли свободна дата?"), ("firm", "Да.")],
        )
        self.assertEqual(response.data["status"], "answered")
        self.assertIsNotNone(response.data["first_reply_at"])
        self.login(self.owner_b)
        self.assertEqual(
            self.client.get(firm_url(self.firm_b, second.pk)).data["messages"], []
        )
        self.login(self.couple)
        rows = self.client.get(couple_url(self.wedding, inquiry.pk)).data["recipients"]
        self.assertEqual([len(row["messages"]) for row in rows], [2, 0])
        # Разговорът не праща писма.
        self.assertEqual(django_mail.outbox, [])

    def test_empty_or_too_long_message(self):
        inquiry, first, _second = self.two_firm_inquiry()
        self.login(self.couple)
        url = couple_url(self.wedding, inquiry.pk, "recipients", first.pk, "messages")
        for text in ("", "   ", "а" * 4001):
            response = self.client.post(url, {"text": text}, format="json")
            self.assertEqual(response.status_code, 400)
            self.assertIn("text", response.data)


class OfferTests(InquiryCase):
    def setUp(self):
        self.inquiry, self.first, self.second = self.two_firm_inquiry()

    def draft(self, body, method="post"):
        self.login(self.owner_a)
        url = firm_url(self.firm_a, self.first.pk, "offer")
        return getattr(self.client, method)(url, body, format="json")

    def send(self):
        self.login(self.owner_a)
        return self.client.post(firm_url(self.firm_a, self.first.pk, "offer", "send"))

    def withdraw(self):
        self.login(self.owner_a)
        return self.client.post(firm_url(self.firm_a, self.first.pk, "offer", "withdraw"))

    def answer(self, offer, verb):
        self.login(self.couple)
        url = couple_url(self.wedding, self.inquiry.pk, "offers", offer.pk, verb)
        return self.client.post(url)

    def couple_sees(self):
        self.login(self.couple)
        response = self.client.get(couple_url(self.wedding, self.inquiry.pk))
        return response.data["recipients"][0]

    def test_a_draft_is_only_the_firms(self):
        response = self.draft({})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["offers"][0]["status"], "draft")
        self.assertEqual(response.data["offers"][0]["currency"], "EUR")
        offer = Offer.objects.get()
        row = self.couple_sees()
        self.assertEqual((row["offers"], row["status"]), ([], "new"))
        self.assertEqual(django_mail.outbox, [])
        for verb in ("accept", "decline"):
            self.assertEqual(self.answer(offer, verb).status_code, 404)
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.DRAFT)

    def test_sending_names_every_missing_field(self):
        self.draft({})
        response = self.send()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            set(response.data),
            {
                "included",
                "final_price",
                "deposit_amount",
                "performance_date",
                "valid_until",
                "withdrawal_note",
            },
        )
        self.assertEqual(Offer.objects.get().status, OfferStatus.DRAFT)
        self.assertEqual(django_mail.outbox, [])

    def test_each_field_is_mandatory_on_its_own(self):
        self.draft(offer_fields())
        for field in offer_fields():
            empty = "" if field in ("included", "withdrawal_note") else None
            with self.subTest(field=field):
                self.assertEqual(
                    self.draft(offer_fields(**{field: empty}), "patch").status_code, 200
                )
                response = self.send()
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.data), {field})

    def test_deposit_above_the_price_and_a_passed_day(self):
        passed = str(date(2020, 1, 1))
        self.draft(offer_fields(deposit_amount="1200.01", valid_until=passed))
        response = self.send()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.data), {"deposit_amount", "valid_until"})
        self.draft(offer_fields(deposit_amount="1200.00"), "patch")
        self.assertEqual(self.send().status_code, 200)

    def test_a_passed_day_of_the_performance(self):
        yesterday = str(timezone.localdate() - timedelta(days=2))
        self.draft(offer_fields(performance_date=yesterday))
        response = self.send()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(set(response.data), {"performance_date"})
        self.assertEqual(Offer.objects.get().status, OfferStatus.DRAFT)
        self.assertEqual(django_mail.outbox, [])

    def test_an_offer_for_a_passed_day_cannot_be_accepted(self):
        offer = self.send_offer(self.first)
        Offer.objects.filter(pk=offer.pk).update(performance_date=date(2020, 1, 1))
        response = self.answer(offer, "accept")
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_expired"))
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.SENT)

    def test_money_is_checked(self):
        for value in ("-1", "12.345", "много"):
            with self.subTest(value=value):
                response = self.draft(offer_fields(final_price=value))
                self.assertEqual(response.status_code, 400)
                self.assertIn("final_price", response.data)
        self.assertEqual(Offer.objects.count(), 0)

    def test_the_firm_cannot_set_the_state_itself(self):
        response = self.draft(offer_fields(status="accepted", sent_at="2026-01-01T00:00:00Z"))
        self.assertEqual(response.status_code, 201)
        offer = Offer.objects.get()
        self.assertEqual((offer.status, offer.sent_at), (OfferStatus.DRAFT, None))

    def test_one_offer_at_a_time(self):
        self.draft(offer_fields())
        response = self.draft(offer_fields())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "offer_exists")
        self.assertEqual(Offer.objects.count(), 1)

    def test_sent_offer_reaches_the_couple_with_a_letter_without_price(self):
        self.draft(offer_fields())
        response = self.send()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], "offer")
        row = self.couple_sees()
        self.assertEqual(row["status"], "offer")
        (offer,) = row["offers"]
        self.assertEqual(
            (offer["status"], offer["final_price"], offer["deposit_amount"], offer["is_expired"]),
            ("sent", "1200.00", "300.00", False),
        )
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["maria@example.com"])
        self.assertIn("Студио A", letter.body)
        self.assertIn(f"\n{SITE}/moyata-svatba\n", letter.body)
        for secret in ("1200", "300", "албум"):
            self.assertNotIn(secret, letter.body)

    def test_the_partner_gets_the_letter_too_and_a_helper_does_not(self):
        for email, preset in (("ivan@example.com", "partner"), ("kum@example.com", "kum")):
            WeddingMember.objects.create(
                wedding=self.wedding, user=make_user(email), preset=preset
            )
        self.draft(offer_fields())
        self.send()
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["ivan@example.com", "maria@example.com"],
        )

    def test_sending_again_and_again_does_not_flood_the_couple(self):
        for _turn in range(3):
            self.send_offer(self.first)
            self.assertEqual(self.withdraw().status_code, 200)
        self.assertEqual(len(django_mail.outbox), 1)
        # Офертата на друга фирма си има свое писмо.
        self.send_offer(self.second)
        self.assertEqual(len(django_mail.outbox), 2)
        # След тихото време писмото тръгва пак.
        Offer.objects.update(sent_at=timezone.now() - timedelta(hours=25))
        self.send_offer(self.first)
        self.assertEqual(len(django_mail.outbox), 3)

    def test_the_quiet_time_between_offer_letters_comes_from_the_settings(self):
        Setting.objects.filter(key="offer_letter_gap_hours").update(value_int=0)
        for _turn in range(2):
            self.send_offer(self.first)
            self.withdraw()
        self.assertEqual(len(django_mail.outbox), 2)

    def test_a_new_offer_after_the_couples_no_is_announced(self):
        offer = self.send_offer(self.first)
        self.answer(offer, "decline")
        self.withdraw()
        django_mail.outbox.clear()
        self.send_offer(self.first)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["maria@example.com"])
        # Но само веднъж: следващата замяна пак мълчи.
        self.withdraw()
        self.send_offer(self.first)
        self.assertEqual(len(django_mail.outbox), 1)

    def test_a_sent_offer_is_not_changed_and_not_sent_twice(self):
        self.send_offer(self.first)
        response = self.draft({"final_price": "1.00"}, "patch")
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_not_draft"))
        response = self.send()
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_not_draft"))
        self.assertEqual(Offer.objects.get().final_price, Decimal("1200.00"))

    def test_nothing_to_change_send_or_withdraw_is_404(self):
        self.assertEqual(self.draft({}, "patch").status_code, 404)
        self.assertEqual(self.send().status_code, 404)
        self.assertEqual(self.withdraw().status_code, 404)

    def test_withdrawn_offer_cannot_be_accepted_and_a_new_one_can_be_made(self):
        offer = self.send_offer(self.first)
        response = self.withdraw()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], "answered")
        response = self.answer(offer, "accept")
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_not_open"))
        self.assertEqual(self.couple_sees()["offers"][0]["status"], "withdrawn")
        self.assertEqual(self.draft(offer_fields()).status_code, 201)

    def test_a_withdrawn_draft_is_never_shown_to_the_couple(self):
        self.draft(offer_fields())
        self.withdraw()
        self.assertEqual(self.couple_sees()["offers"], [])
        self.assertEqual(self.answer(Offer.objects.get(), "accept").status_code, 404)

    def test_expired_offer_cannot_be_accepted_or_declined(self):
        offer = self.send_offer(self.first)
        Offer.objects.filter(pk=offer.pk).update(valid_until=date(2020, 1, 1))
        self.assertIs(self.couple_sees()["offers"][0]["is_expired"], True)
        for verb in ("accept", "decline"):
            response = self.answer(offer, verb)
            self.assertEqual((response.status_code, response.data["code"]), (400, "offer_expired"))
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.SENT)

    def test_an_offer_without_the_mandatory_fields_cannot_be_accepted(self):
        # Заварена или добавена от таблото оферта само с цена.
        offer = Offer.objects.create(
            recipient=self.first, status=OfferStatus.SENT, final_price=Decimal("10")
        )
        response = self.answer(offer, "accept")
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_incomplete"))

    def test_accept(self):
        offer = self.send_offer(self.first)
        django_mail.outbox.clear()
        response = self.answer(offer, "accept")
        self.assertEqual(response.status_code, 200, response.data)
        row = response.data["recipients"][0]
        self.assertEqual((row["status"], row["offers"][0]["status"]), ("accepted", "accepted"))
        offer.refresh_from_db()
        self.assertIsNotNone(offer.decided_at)
        # До фирмата е едно писмо — за приетата оферта; другото е за двойката
        # („имате сделка“, apps/deals).
        self.assertEqual(
            sorted(one.to[0] for one in django_mail.outbox),
            ["foto-a@example.com", "maria@example.com"],
        )
        (letter,) = [one for one in django_mail.outbox if one.to == ["foto-a@example.com"]]
        self.assertIn("приеха", letter.body)
        self.assertIn(f"\n{SITE}/moyata-firma\n", letter.body)
        self.assertNotIn("1200", letter.body)
        # Приетата оферта не се приема пак и не се оттегля.
        self.assertEqual(self.answer(offer, "accept").data["code"], "offer_not_open")
        self.assertEqual(self.answer(offer, "decline").data["code"], "offer_not_open")
        self.assertEqual(self.withdraw().data["code"], "offer_accepted")
        self.assertEqual(len(django_mail.outbox), 2)

    def test_decline(self):
        offer = self.send_offer(self.first)
        django_mail.outbox.clear()
        response = self.answer(offer, "decline")
        self.assertEqual(response.status_code, 200, response.data)
        row = response.data["recipients"][0]
        self.assertEqual((row["status"], row["offers"][0]["status"]), ("answered", "declined"))
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["foto-a@example.com"])
        self.assertIn("отказаха", letter.body)
        # Фирмата може да я оттегли и да предложи друга.
        self.assertEqual(self.withdraw().status_code, 200)
        self.assertEqual(self.draft(offer_fields()).status_code, 201)

    def test_the_firm_declines_the_inquiry(self):
        offer = self.send_offer(self.first)
        django_mail.outbox.clear()
        self.login(self.owner_a)
        url = firm_url(self.firm_a, self.first.pk, "decline")
        response = self.client.post(url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], "declined")
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.WITHDRAWN)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["maria@example.com"])
        self.assertIn("Студио A", letter.body)
        self.assertIn(f"\n{SITE}/moyata-svatba\n", letter.body)
        response = self.client.post(url)
        self.assertEqual((response.status_code, response.data["code"]), (400, "inquiry_declined"))
        self.assertEqual(self.draft(offer_fields()).data["code"], "inquiry_declined")
        self.assertEqual(len(django_mail.outbox), 1)
        # Другата фирма не е засегната.
        self.second.refresh_from_db()
        self.assertEqual(self.second.status, RecipientStatus.NEW)

    def test_the_firm_learns_that_the_deal_was_cancelled(self):
        offer = self.send_offer(self.first)
        url = firm_url(self.firm_a, self.first.pk)
        self.answer(offer, "accept")
        self.login(self.owner_a)
        self.assertIs(self.client.get(url).data["deal_cancelled"], False)
        (row,) = self.client.get(firm_url(self.firm_a)).data["results"]
        self.assertIs(row["deal_cancelled"], False)
        deal = Deal.objects.get()
        cancel(deal, by=self.owner_a, side=Side.FIRM, reason="Не можем.")
        response = self.client.get(url)
        self.assertIs(response.data["deal_cancelled"], True)
        # The list already says it, without opening the inquiry.
        (row,) = self.client.get(firm_url(self.firm_a)).data["results"]
        self.assertIs(row["deal_cancelled"], True)
        self.assertEqual(self.draft(offer_fields()).data["code"], "deal_cancelled")
        # Разговорът с другата фирма не е засегнат. The couple reads the same as the firm.
        self.login(self.owner_b)
        other = self.client.get(firm_url(self.firm_b, self.second.pk))
        self.assertIs(other.data["deal_cancelled"], False)
        self.assertIs(self.couple_sees()["deal_cancelled"], True)

    def test_the_firm_learns_which_deal_came_from_the_conversation(self):
        offer = self.send_offer(self.first)
        url = firm_url(self.firm_a, self.first.pk)
        self.login(self.owner_a)
        self.assertIsNone(self.client.get(url).data["deal"])
        self.answer(offer, "accept")
        self.login(self.owner_a)
        deal = Deal.objects.get()
        self.assertEqual(self.client.get(url).data["deal"], deal.pk)
        cancel(deal, by=self.owner_a, side=Side.FIRM, reason="Не можем.")
        self.assertEqual(self.client.get(url).data["deal"], deal.pk)
        self.login(self.owner_b)
        other = self.client.get(firm_url(self.firm_b, self.second.pk))
        self.assertIsNone(other.data["deal"])
        self.assertNotIn("deal", self.couple_sees())

    def test_the_firm_learns_that_an_offer_from_another_conversation_is_in_force(self):
        self.answer(self.send_offer(self.first), "accept")
        url = firm_url(self.firm_a, self.first.pk)
        self.login(self.owner_a)
        self.assertIs(self.client.get(url).data["deal_replaced"], False)

        again = make_inquiry(self.wedding, self.firm_a).recipients.get()
        offer = self.send_offer(again)
        self.assertIs(self.client.get(url).data["deal_replaced"], False)
        self.login(self.couple)
        inquiry = again.inquiry_id
        accepted = self.client.post(
            couple_url(self.wedding, inquiry, "offers", offer.pk, "accept")
        )
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(Deal.objects.get().versions.count(), 2)
        self.login(self.owner_a)
        self.assertIs(self.client.get(url).data["deal_replaced"], True)
        newer = self.client.get(firm_url(self.firm_a, again.pk)).data
        self.assertIs(newer["deal_replaced"], False)
        self.assertIs(self.couple_sees()["deal_replaced"], True)

    def test_an_accepted_offer_stops_the_decline(self):
        offer = self.send_offer(self.first)
        self.answer(offer, "accept")
        self.login(self.owner_a)
        response = self.client.post(firm_url(self.firm_a, self.first.pk, "decline"))
        self.assertEqual((response.status_code, response.data["code"]), (400, "offer_accepted"))

    @override_settings(EMAIL_BACKEND="apps.core.tests_mail.BrokenBackend")
    def test_a_broken_mail_service_stops_nothing(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            offer = self.send_offer(self.first)
            self.assertEqual(self.answer(offer, "accept").status_code, 200)
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.ACCEPTED)


class HiddenInquiryTests(InquiryCase):
    """Запитване по скрита задача: другият от двойката не научава за него (privacy.py).

    Тук крие булката (собственикът) от младоженеца; обратната посока е в
    HiddenByThePartnerTests — същите проби.
    """

    # Личният списък на този, който крие.
    track = "bride"

    def setUp(self):
        partner = make_user("ivan@example.com", first_name="Иван")
        WeddingMember.objects.create(
            wedding=self.wedding, user=partner, preset=MemberPreset.PARTNER
        )
        sides = {"bride": self.couple, "groom": partner}
        for side, user in sides.items():
            Guest.objects.create(
                wedding=self.wedding,
                full_name=user.email,
                part=GuestPart.PARTNER,
                side=side,
                user=user,
            )
        self.hides = sides.pop(self.track)
        (self.other,) = sides.values()

    def secret(self) -> Task:
        return Task.objects.create(
            wedding=self.wedding, title="Изненада", track=self.track, is_private=True
        )

    def inquiry_about(self, task) -> Inquiry:
        self.login(self.hides)
        response = self.new_inquiry(task=task.pk)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["task"], task.pk)
        return Inquiry.objects.get(pk=response.data["id"])

    def offered(self, inquiry, firm):
        recipient = inquiry.recipients.get(business=firm)
        return recipient, self.send_offer(recipient)

    def listed(self, user):
        self.login(user)
        return self.client.get(couple_url(self.wedding)).data

    def written_to(self) -> set:
        return {to for letter in django_mail.outbox for to in letter.to}

    def assert_not_there(self, inquiry):
        """Нито в списъка и бройката, нито по номер, нито по някой от адресите му."""
        rows = self.listed(self.other)
        self.assertEqual((rows["count"], rows["results"]), (0, []))
        missing = self.client.get(couple_url(self.wedding, 10**9))
        response = self.client.get(couple_url(self.wedding, inquiry.pk))
        self.assertEqual((response.status_code, response.data), (404, missing.data))
        recipient = inquiry.recipients.order_by("id").first()
        offers = Offer.objects.filter(recipient__inquiry=inquiry)
        addresses = [("recipients", recipient.pk, "messages")]
        addresses += [
            ("offers", offer.pk, action) for offer in offers for action in ("accept", "decline")
        ]
        for parts in addresses:
            with self.subTest(parts=parts):
                response = self.client.post(
                    couple_url(self.wedding, inquiry.pk, *parts), {"text": "?"}, format="json"
                )
                self.assertEqual((response.status_code, response.data), (404, missing.data))
        self.assertFalse(recipient.messages.filter(side=Side.COUPLE).exists())
        self.assertFalse(offers.exclude(status=OfferStatus.SENT).exists())

    def test_the_other_partner_does_not_find_it_anywhere(self):
        inquiry = self.inquiry_about(self.secret())
        self.offered(inquiry, self.firm_a)
        self.assert_not_there(inquiry)
        self.assertEqual(self.listed(self.hides)["count"], 1)
        self.assertEqual(self.client.get(couple_url(self.wedding, inquiry.pk)).status_code, 200)

    def test_no_letter_of_the_inquiry_reaches_the_other_partner(self):
        django_mail.outbox.clear()
        inquiry = self.inquiry_about(self.secret())
        _, offer = self.offered(inquiry, self.firm_a)
        second = inquiry.recipients.get(business=self.firm_b)
        self.login(self.owner_b)
        self.client.post(firm_url(self.firm_b, second.pk, "messages"), {"text": "Да"})
        self.assertEqual(
            self.client.post(firm_url(self.firm_b, second.pk, "decline")).status_code, 200
        )
        self.login(self.hides)
        accepted = self.client.post(
            couple_url(self.wedding, inquiry.pk, "offers", offer.pk, "accept")
        )
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertIn(self.hides.email, self.written_to())
        self.assertNotIn(self.other.email, self.written_to())

    def test_hidden_later_and_shown_again(self):
        task = Task.objects.create(wedding=self.wedding, title="Идея", track=self.track)
        inquiry = self.inquiry_about(task)
        self.assertEqual(self.listed(self.other)["count"], 1)
        task.is_private = True
        task.save()
        django_mail.outbox.clear()
        self.offered(inquiry, self.firm_a)
        self.assertEqual(self.written_to(), {self.hides.email})
        self.assert_not_there(inquiry)
        task.is_private = False
        task.save()
        self.assertEqual(self.listed(self.other)["count"], 1)

    def test_deleting_the_hidden_task_does_not_show_the_inquiry(self):
        task = self.secret()
        inquiry = self.inquiry_about(task)
        recipient = inquiry.recipients.get(business=self.firm_a)
        task.delete()
        django_mail.outbox.clear()
        self.send_offer(recipient)
        self.assertEqual(self.written_to(), {self.hides.email})
        self.assert_not_there(inquiry)
        self.assertEqual(self.listed(self.hides)["count"], 1)

    def test_a_shared_inquiry_stays_for_both_and_the_firm_keeps_the_hidden_one(self):
        self.inquiry_about(self.secret())
        self.login(self.hides)
        shared = self.new_inquiry(businesses=[self.firm_c.pk])
        self.assertEqual(shared.status_code, 201, shared.data)
        rows = self.listed(self.other)
        self.assertEqual(rows["count"], 1)
        self.assertEqual([row["id"] for row in rows["results"]], [shared.data["id"]])
        self.assertEqual(self.listed(self.hides)["count"], 2)
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_url(self.firm_a)).data["count"], 1)


    def test_filtering_by_a_hidden_task_answers_like_a_missing_one(self):
        task = self.secret()
        inquiry = self.inquiry_about(task)
        elsewhere = Wedding.objects.create(owner=self.stranger, title="Друга")
        foreign = Task.objects.create(wedding=elsewhere, title="Чужда задача")
        make_inquiry(elsewhere, self.firm_c, task=foreign)

        def filtered(user, number):
            self.login(user)
            response = self.client.get(couple_url(self.wedding) + f"?task={number}")
            return response.status_code, response.data

        mine = filtered(self.hides, task.pk)[1]
        self.assertEqual([row["id"] for row in mine["results"]], [inquiry.pk])
        missing = filtered(self.other, 10**9)
        self.assertEqual((missing[0], missing[1]["count"], missing[1]["results"]), (200, 0, []))
        for number in (task.pk, foreign.pk):
            with self.subTest(number=number):
                self.assertEqual(filtered(self.other, number), missing)


class HiddenByThePartnerTests(HiddenInquiryTests):
    """Същото, но младоженецът крие от собственика на сватбата."""

    track = "groom"


class DeclinedOfferTests(InquiryCase):
    """`offer_declined`: дали двойката е отказала най-новата оферта, стигнала до нея."""

    def setUp(self):
        self.inquiry, self.first, self.second = self.two_firm_inquiry()

    def seen_by_the_couple(self):
        """(отказана ли е, състоянието) на първата фирма — еднакво в списъка и по номер."""
        self.login(self.couple)
        listed = self.client.get(couple_url(self.wedding)).data["results"][0]["recipients"]
        card = self.client.get(couple_url(self.wedding, self.inquiry.pk)).data["recipients"]
        self.assertEqual(
            [(row["offer_declined"], row["status"]) for row in listed],
            [(row["offer_declined"], row["status"]) for row in card],
        )
        # Другата фирма няма оферта.
        self.assertIs(listed[1]["offer_declined"], False)
        return listed[0]["offer_declined"], listed[0]["status"]

    def decide(self, offer, verb):
        self.login(self.couple)
        url = couple_url(self.wedding, self.inquiry.pk, "offers", offer.pk, verb)
        response = self.client.post(url)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data["recipients"][0]

    def firm_does(self, *parts):
        self.login(self.owner_a)
        response = self.client.post(firm_url(self.firm_a, self.first.pk, *parts), offer_fields())
        self.assertIn(response.status_code, (200, 201), response.data)

    def test_only_after_the_couple_declines_it(self):
        self.assertEqual(self.seen_by_the_couple(), (False, "new"))
        self.firm_does("offer")
        # Черновата не е стигнала до двойката.
        self.assertEqual(self.seen_by_the_couple(), (False, "new"))
        self.firm_does("offer", "send")
        self.assertEqual(self.seen_by_the_couple(), (False, "offer"))
        offer = self.first.offers.get()
        # И отговорът на самото действие го казва.
        self.assertIs(self.decide(offer, "decline")["offer_declined"], True)
        self.assertEqual(self.seen_by_the_couple(), (True, "answered"))

    def test_a_withdrawn_or_newer_offer_takes_over(self):
        self.decide(self.send_offer(self.first), "decline")
        self.firm_does("offer", "withdraw")
        self.assertEqual(self.seen_by_the_couple(), (False, "answered"))
        self.send_offer(self.first, final_price="1100.00")
        self.assertEqual(self.seen_by_the_couple(), (False, "offer"))

    def test_an_accepted_offer_stays_accepted(self):
        self.decide(self.send_offer(self.first), "accept")
        self.decide(self.send_offer(self.first, final_price="1100.00"), "decline")
        self.assertEqual(self.seen_by_the_couple(), (True, "accepted"))

    def test_the_firm_is_not_told_in_a_field_of_its_own(self):
        self.decide(self.send_offer(self.first), "decline")
        self.login(self.owner_a)
        listed = self.client.get(firm_url(self.firm_a)).data["results"][0]
        card = self.client.get(firm_url(self.firm_a, self.first.pk)).data
        self.assertNotIn("offer_declined", listed)
        self.assertNotIn("offer_declined", card)


class TaskFilterTests(InquiryCase):
    """?task= на списъка на двойката: само запитванията от тези задачи."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.music = Task.objects.create(wedding=cls.wedding, title="Избор на музика")
        cls.photo = make_inquiry(cls.wedding, cls.firm_a, task=cls.task)
        cls.dj = make_inquiry(cls.wedding, cls.firm_b, task=cls.music)
        cls.loose = make_inquiry(cls.wedding, cls.firm_c)

    def setUp(self):
        self.login(self.couple)

    def asked(self, value):
        return self.client.get(couple_url(self.wedding), {"task": value})

    def numbers(self, value) -> list:
        response = self.asked(value)
        self.assertEqual(response.status_code, 200, response.data)
        rows = [row["id"] for row in response.data["results"]]
        self.assertEqual(response.data["count"], len(rows))
        return rows

    def test_one_task_and_several(self):
        self.assertEqual(self.numbers(str(self.task.pk)), [self.photo.pk])
        both = f"{self.task.pk},{self.music.pk}"
        self.assertEqual(self.numbers(both), [self.dj.pk, self.photo.pk])
        # Празно значи без отсяване; непозната задача — празен списък, не 404.
        self.assertEqual(self.numbers(""), [self.loose.pk, self.dj.pk, self.photo.pk])
        self.assertEqual(self.numbers("999999"), [])

    def test_the_pages_and_the_count_follow_the_filter(self):
        for _ in range(21):
            make_inquiry(self.wedding, self.firm_a, task=self.music)
        first = self.asked(str(self.music.pk)).data
        self.assertEqual((first["count"], len(first["results"])), (22, 20))
        second = self.client.get(couple_url(self.wedding), {"task": self.music.pk, "page": 2})
        self.assertEqual((second.data["count"], len(second.data["results"])), (22, 2))
        self.assertEqual({row["task"] for row in second.data["results"]}, {self.music.pk})

    def test_anything_else_is_refused(self):
        hundred = ",".join(str(number) for number in range(1, 101))
        self.assertEqual(self.asked(hundred).status_code, 200)
        bad = ("abc", "-1", "0", "3,,4", "3,", " 3", "1.5", "\u0663", "9" * 19, hundred + ",101")
        for value in bad:
            with self.subTest(value=value[:20]):
                response = self.asked(value)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.data), {"task"})

    def test_it_changes_nothing_for_one_inquiry_and_its_offers(self):
        recipient = self.photo.recipients.get()
        offer = self.send_offer(recipient)
        self.login(self.couple)
        away = f"?task={self.music.pk}"
        card = self.client.get(couple_url(self.wedding, self.photo.pk) + away)
        self.assertEqual(card.status_code, 200)
        url = couple_url(self.wedding, self.photo.pk, "offers", offer.pk, "decline") + away
        self.assertEqual(self.client.post(url).status_code, 200)

    def test_who_may_not_read_is_refused_as_before(self):
        url = couple_url(self.wedding) + f"?task={self.task.pk}"
        helper = make_user("kum@example.com")
        WeddingMember.objects.create(
            wedding=self.wedding, user=helper, preset=MemberPreset.KUM, side="bride"
        )
        for user, expected in ((helper, 403), (self.stranger, 404), (self.owner_a, 404)):
            with self.subTest(user=user.email):
                self.login(user)
                self.assertEqual(self.client.get(url).status_code, expected)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(url).status_code, 401)
