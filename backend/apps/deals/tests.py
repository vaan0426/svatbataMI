"""Сделките: как се правят от приета оферта, какво не се променя и кой какво вижда."""

import hashlib
import json
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.core import mail as django_mail
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts import demo
from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.budget.models import BudgetLine
from apps.budget.services import summarize
from apps.core.models import Setting
from apps.directory.models import Business, BusinessStatus, ServiceCategory
from apps.directory.testing import make_business
from apps.guests.models import Guest, GuestPart
from apps.inquiries import services
from apps.inquiries.models import InquiryRecipient, Offer, OfferStatus, RecipientStatus, Side
from apps.inquiries.testing import make_inquiry, offer_fields
from apps.inquiries.tests_api import PHOTO, SITE, InquiryCase, couple_url, firm_url
from apps.weddings.models import MemberPreset, Task, TaskStatus, Wedding, WeddingMember

from . import services as payments
from .models import Deal, DealPayment, DealVersion, ImmutableError, Instalment


def couple_deals(wedding, *parts) -> str:
    return "/".join([f"/api/weddings/{wedding.pk}/deals", *map(str, parts)]) + "/"


def firm_deals(business, *parts) -> str:
    return "/".join([f"/api/businesses/{business.pk}/deals", *map(str, parts)]) + "/"


class DealCase(InquiryCase):
    """Двойка (булката е собственикът, младоженецът — другият) и три студия."""

    def setUp(self):
        self.partner = make_user("ivan@example.com", first_name="Иван")
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.partner, preset=MemberPreset.PARTNER
        )
        for user, side, name in (
            (self.couple, "bride", "Мария Булчинска"),
            (self.partner, "groom", "Иван Женихов"),
        ):
            Guest.objects.create(
                wedding=self.wedding, full_name=name, part=GuestPart.PARTNER, side=side, user=user
            )

    def recipient(self, firm=None, **extra) -> InquiryRecipient:
        return make_inquiry(self.wedding, firm or self.firm_a, **extra).recipients.get()

    def answer(self, offer, action, user=None):
        self.login(user or self.couple)
        inquiry = offer.recipient.inquiry
        return self.client.post(couple_url(inquiry.wedding, inquiry.pk, "offers", offer.pk, action))

    def accept(self, offer, user=None):
        response = self.answer(offer, "accept", user)
        self.assertEqual(response.status_code, 200, response.data)
        return response

    def deal_from(self, recipient, user=None, **changes) -> Deal:
        """Офертата по този разговор е пратена и приета."""
        offer = self.send_offer(recipient, **changes)
        self.accept(offer, user)
        return Deal.objects.get(versions__offer=offer)

    def draft(self, recipient, **changes):
        self.login(recipient.business.owner)
        url = firm_url(recipient.business, recipient.pk, "offer")
        return self.client.post(url, offer_fields(**changes), format="json")

    def offer_action(self, recipient, action):
        self.login(recipient.business.owner)
        return self.client.post(firm_url(recipient.business, recipient.pk, "offer", action))

    def cancel_couple(self, deal, reason="Отлагаме сватбата.", user=None):
        self.login(user or self.couple)
        url = couple_deals(self.wedding, deal.pk, "cancel")
        return self.client.post(url, {"reason": reason}, format="json")

    def cancel_firm(self, deal, reason="Болен съм.", user=None):
        self.login(user or deal.business.owner)
        url = firm_deals(deal.business, deal.pk, "cancel")
        return self.client.post(url, {"reason": reason}, format="json")

    def card(self, deal, user=None):
        self.login(user or self.couple)
        return self.client.get(couple_deals(self.wedding, deal.pk))

    def listed(self, user):
        self.login(user)
        response = self.client.get(couple_deals(self.wedding))
        self.assertEqual(response.status_code, 200, response.data)
        return response.data


class AcceptingTests(DealCase):
    def test_the_accepted_offer_becomes_a_deal_with_a_locked_text(self):
        Setting.objects.filter(key="deal_terms_version").update(value_int=3)
        recipient = self.recipient()
        offer = self.send_offer(recipient)
        self.accept(offer, self.partner)

        deal = Deal.objects.get()
        self.assertEqual(
            (deal.wedding, deal.business, deal.category, deal.recipient, deal.stage),
            (self.wedding, self.firm_a, "photo", recipient, "agreed"),
        )
        version = deal.versions.get()
        self.assertEqual(
            (version.number, version.offer, version.accepted_by, version.terms_version),
            (1, offer, self.partner, 3),
        )
        self.assertIsNotNone(version.accepted_at)
        self.assertEqual(
            version.snapshot,
            {
                "offer": {
                    "included": "Осем часа снимане и албум.",
                    "final_price": "1200.00",
                    "deposit_amount": "300.00",
                    "currency": "EUR",
                    "performance_date": str(offer.performance_date),
                    "cancellation_terms": "Отказ без неустойка до 30 дни преди датата.",
                },
                "seller": {
                    "name": "Студио A",
                    "kind": "photo",
                    "city": self.firm_a.city.name,
                    "address": "",
                    "phone": "",
                    "website": "",
                },
            },
        )
        canonical = json.dumps(
            version.snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        )
        self.assertEqual(version.content_hash, hashlib.sha256(canonical.encode()).hexdigest())

    def test_the_text_does_not_follow_later_changes_of_the_firm_or_the_offer(self):
        deal = self.deal_from(self.recipient())
        self.firm_a.name = "Ново име"
        self.firm_a.phone = "0888000000"
        self.firm_a.save()
        Offer.objects.update(final_price=Decimal("9999"))
        version = self.card(deal).data["version"]
        self.assertEqual(version["terms"]["seller"]["name"], "Студио A")
        self.assertEqual(version["terms"]["seller"]["phone"], "")
        self.assertEqual(version["terms"]["offer"]["final_price"], "1200.00")

    def test_deposit_and_rest(self):
        recipient = self.recipient()
        offer = self.send_offer(recipient)
        self.accept(offer)
        rows = [
            (row.kind, row.amount, row.currency, row.due_date, row.order)
            for row in Instalment.objects.order_by("order")
        ]
        self.assertEqual(
            rows,
            [
                ("deposit", Decimal("300.00"), "EUR", None, 1),
                ("rest", Decimal("900.00"), "EUR", offer.performance_date, 2),
            ],
        )

    def test_one_instalment_without_a_deposit_or_when_it_is_the_whole_price(self):
        for firm, deposit, kind in ((self.firm_a, "0", "rest"), (self.firm_b, "1200.00", "deposit")):
            with self.subTest(deposit=deposit):
                deal = self.deal_from(self.recipient(firm), deposit_amount=deposit)
                row = Instalment.objects.get(version__deal=deal)
                self.assertEqual((row.kind, row.amount), (kind, Decimal("1200.00")))

    def test_a_declined_offer_makes_no_deal(self):
        offer = self.send_offer(self.recipient())
        self.assertEqual(self.answer(offer, "decline").status_code, 200)
        self.assertFalse(Deal.objects.exists())

    def test_all_in_one_operation(self):
        offer = self.send_offer(self.recipient(task=self.task))
        django_mail.outbox.clear()
        self.client.raise_request_exception = False
        with mock.patch("apps.deals.services.agree", side_effect=RuntimeError("пад")):
            with self.assertLogs("django.request", level="ERROR"):
                self.assertEqual(self.answer(offer, "accept").status_code, 500)
        offer.refresh_from_db()
        self.assertEqual(offer.status, OfferStatus.SENT)
        self.assertEqual(
            (Deal.objects.count(), DealVersion.objects.count(), Instalment.objects.count()),
            (0, 0, 0),
        )
        self.assertEqual(django_mail.outbox, [])

    def test_every_firm_and_kind_has_its_own_deal(self):
        first = self.deal_from(self.recipient())
        second = self.deal_from(self.recipient(self.firm_b))
        video = make_business(self.owner_a, "Видео A", ServiceCategory.VIDEO)
        third = self.deal_from(self.recipient(video))
        self.assertEqual(len({first.pk, second.pk, third.pk}), 3)
        rows = self.listed(self.couple)
        self.assertEqual(rows["count"], 3)
        self.assertEqual([row["id"] for row in rows["results"]], [third.pk, second.pk, first.pk])


class NewVersionTests(DealCase):
    def test_the_firm_offers_again_and_the_couple_accepts(self):
        recipient = self.recipient()
        deal = self.deal_from(recipient)
        first = deal.versions.get()

        again = self.send_offer(recipient, final_price="1500.00", included="Десет часа.")
        # Докато новата чака, действа старата.
        self.assertEqual(self.card(deal).data["version"]["number"], 1)
        self.accept(again, self.partner)

        self.assertEqual(Deal.objects.count(), 1)
        card = self.card(deal).data
        self.assertEqual((card["version_number"], card["final_price"]), (2, "1500.00"))
        self.assertEqual(card["version"]["terms"]["offer"]["included"], "Десет часа.")
        (earlier,) = card["earlier_versions"]
        self.assertEqual((earlier["number"], earlier["hash"]), (1, first.content_hash))
        self.assertEqual(earlier["terms"], first.snapshot)
        self.assertEqual(
            [(row["kind"], row["amount"]) for row in card["instalments"]],
            [("deposit", "300.00"), ("rest", "1200.00")],
        )

    def test_a_no_to_the_new_offer_leaves_the_current_version(self):
        recipient = self.recipient()
        deal = self.deal_from(recipient)
        again = self.send_offer(recipient, final_price="1500.00")
        response = self.answer(again, "decline")
        self.assertEqual(response.data["recipients"][0]["status"], "accepted")
        self.assertEqual(self.card(deal).data["version_number"], 1)
        self.assertEqual(deal.versions.count(), 1)

    def test_withdrawing_the_new_offer_leaves_the_accepted_one(self):
        recipient = self.recipient()
        self.deal_from(recipient)
        self.send_offer(recipient, final_price="1500.00")
        response = self.offer_action(recipient, "withdraw")
        self.assertEqual((response.status_code, response.data["status"]), (200, "accepted"))
        # Приетата не се оттегля.
        response = self.offer_action(recipient, "withdraw")
        self.assertEqual(response.data["code"], "offer_accepted")

    def test_one_new_offer_at_a_time(self):
        recipient = self.recipient()
        self.deal_from(recipient)
        self.assertEqual(self.draft(recipient).status_code, 201)
        self.assertEqual(self.draft(recipient).data["code"], "offer_exists")

    def test_another_inquiry_to_the_same_firm_is_the_next_version(self):
        deal = self.deal_from(self.recipient())
        second = self.recipient()
        self.assertEqual(self.deal_from(second, final_price="1400.00"), deal)
        deal.refresh_from_db()
        self.assertEqual(deal.recipient, second)
        self.assertEqual(list(deal.versions.values_list("number", flat=True)), [1, 2])


class LockedVersionTests(DealCase):
    def setUp(self):
        super().setUp()
        self.deal = self.deal_from(self.recipient(), user=self.partner)
        self.version = self.deal.versions.get()

    def test_a_version_is_neither_changed_nor_deleted(self):
        self.version.snapshot = {}
        for name, change in (
            ("save", self.version.save),
            ("delete", self.version.delete),
            ("update", lambda: DealVersion.objects.update(number=7)),
            ("delete many", lambda: DealVersion.objects.all().delete()),
            ("through the deal", lambda: self.deal.versions.update(number=7)),
        ):
            with self.subTest(name=name):
                with self.assertRaises(ImmutableError):
                    change()
        stored = DealVersion.objects.get()
        self.assertEqual((stored.number, stored.snapshot["offer"]["final_price"]), (1, "1200.00"))

    def test_the_text_outlives_the_offer_the_person_and_the_wedding(self):
        self.partner.delete()
        self.wedding.delete()
        self.assertFalse(Offer.objects.exists())
        self.deal.refresh_from_db()
        self.assertIsNone(self.deal.wedding)
        version = DealVersion.objects.get()
        self.assertEqual((version.offer, version.accepted_by), (None, None))
        self.assertEqual(version.content_hash, self.version.content_hash)
        # Фирмата още си вижда уговорката и може да я отмени.
        self.login(self.owner_a)
        card = self.client.get(firm_deals(self.firm_a, self.deal.pk)).data
        self.assertEqual((card["city"], card["event_date"], card["inquiry"]), (None, None, None))
        django_mail.outbox.clear()
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        self.assertEqual(django_mail.outbox, [])


class CoupleAccessTests(DealCase):
    def setUp(self):
        super().setUp()
        self.deal = self.deal_from(self.recipient())

    def test_both_partners_see_the_list_and_the_card(self):
        for user in (self.couple, self.partner):
            with self.subTest(user=user.email):
                (row,) = self.listed(user)["results"]
                self.assertEqual(row["business"], {"id": self.firm_a.pk, "name": "Студио A"})
                self.assertEqual((row["stage"], row["version_number"]), ("agreed", 1))
                card = self.card(self.deal, user)
                self.assertEqual(card.status_code, 200)
                self.assertEqual(card.data["inquiry"], self.deal.recipient.inquiry_id)
                self.assertEqual(card.data["inquiry_recipient"], self.deal.recipient_id)
                self.assertIsNone(card.data["cancellation"])

    def test_helpers_have_no_deals(self):
        kum = make_user("kum@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=kum, preset=MemberPreset.KUM)
        self.login(kum)
        self.assertEqual(self.client.get(couple_deals(self.wedding)).status_code, 403)
        self.assertEqual(self.card(self.deal, kum).status_code, 403)
        self.assertEqual(self.cancel_couple(self.deal, user=kum).status_code, 403)

    def test_a_foreign_wedding_and_a_foreign_deal_are_404(self):
        for user in (self.stranger, self.owner_a):
            with self.subTest(user=user.email):
                self.login(user)
                self.assertEqual(self.client.get(couple_deals(self.wedding)).status_code, 404)
                self.assertEqual(self.card(self.deal, user).status_code, 404)
                self.assertEqual(self.cancel_couple(self.deal, user=user).status_code, 404)
        # Чужда сделка под моя сватба е като липсваща.
        own = Wedding.objects.create(owner=self.stranger, title="Друга")
        self.login(self.stranger)
        foreign = self.client.get(couple_deals(own, self.deal.pk))
        missing = self.client.get(couple_deals(own, 10**9))
        self.assertEqual((foreign.status_code, foreign.data), (404, missing.data))
        url = couple_deals(own, self.deal.pk, "cancel")
        self.assertEqual(self.client.post(url, {"reason": "x"}).status_code, 404)
        self.assertEqual(self.client.get(couple_deals(own)).data["count"], 0)

    def test_without_login_and_without_a_confirmed_e_mail(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(couple_deals(self.wedding)).status_code, 401)
        self.couple.email_verified_at = None
        self.couple.save(update_fields=["email_verified_at"])
        self.assertEqual(self.card(self.deal).status_code, 200)
        response = self.cancel_couple(self.deal)
        self.assertEqual((response.status_code, response.data["code"]), (403, "email_not_verified"))

    def test_nothing_else_changes_a_deal(self):
        self.login(self.couple)
        for url in (couple_deals(self.wedding), couple_deals(self.wedding, self.deal.pk)):
            for method in ("post", "put", "patch", "delete"):
                with self.subTest(url=url, method=method):
                    self.assertEqual(getattr(self.client, method)(url).status_code, 405)


class FirmAccessTests(DealCase):
    def setUp(self):
        super().setUp()
        self.first = self.recipient(task=self.task)
        self.deal = self.deal_from(self.first)

    def test_the_firm_gets_the_day_and_the_city_and_nothing_about_the_couple(self):
        self.login(self.owner_a)
        rows = self.client.get(firm_deals(self.firm_a)).data
        card = self.client.get(firm_deals(self.firm_a, self.deal.pk)).data
        self.assertEqual(rows["count"], 1)
        row_fields = {
            "id",
            "category",
            "stage",
            "created_at",
            "version_number",
            "final_price",
            "currency",
            "performance_date",
            "inquiry",
            "event_date",
            "city",
            "waiting_marks",
        }
        self.assertEqual(set(rows["results"][0]), row_fields)
        self.assertEqual(
            set(card),
            row_fields | {"version", "earlier_versions", "instalments", "cancellation"},
        )
        self.assertEqual(card["inquiry"], self.first.pk)
        self.assertEqual(card["city"]["slug"], self.wedding.city.slug)
        text = json.dumps(card, ensure_ascii=False, default=str)
        for secret in (
            "Мария",
            "Иван",
            "maria@example.com",
            "ivan@example.com",
            "0888111222",
            self.task.title,
        ):
            self.assertNotIn(secret, text)

    def test_another_firms_deal_and_another_persons_firm_are_404(self):
        self.login(self.owner_b)
        foreign = self.client.get(firm_deals(self.firm_b, self.deal.pk))
        missing = self.client.get(firm_deals(self.firm_b, 10**9))
        self.assertEqual((foreign.status_code, foreign.data), (404, missing.data))
        url = firm_deals(self.firm_b, self.deal.pk, "cancel")
        self.assertEqual(self.client.post(url, {"reason": "x"}).status_code, 404)
        self.assertEqual(self.client.get(firm_deals(self.firm_b)).data["count"], 0)
        for user in (self.owner_b, self.couple, self.stranger):
            with self.subTest(user=user.email):
                self.login(user)
                for parts in ((), (self.deal.pk,)):
                    response = self.client.get(firm_deals(self.firm_a, *parts))
                    self.assertEqual(response.status_code, 404)
                self.assertEqual(self.cancel_firm(self.deal, user=user).status_code, 404)
        self.deal.refresh_from_db()
        self.assertEqual(self.deal.stage, "agreed")

    def test_unconfirmed_e_mail_only_looks(self):
        self.owner_a.email_verified_at = None
        self.owner_a.save(update_fields=["email_verified_at"])
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_deals(self.firm_a)).status_code, 200)
        response = self.cancel_firm(self.deal)
        self.assertEqual((response.status_code, response.data["code"]), (403, "email_not_verified"))

    def test_a_firm_no_longer_shown_keeps_its_deals(self):
        self.firm_a.status = BusinessStatus.HIDDEN
        self.firm_a.save(update_fields=["status"])
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_deals(self.firm_a)).data["count"], 1)
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)


class CancelTests(DealCase):
    def setUp(self):
        super().setUp()
        self.first = self.recipient(task=self.task)
        self.deal = self.deal_from(self.first)
        django_mail.outbox.clear()

    def test_a_reason_is_required(self):
        for reason in ("", "   ", "а" * 2001):
            with self.subTest(length=len(reason)):
                for response in (
                    self.cancel_couple(self.deal, reason),
                    self.cancel_firm(self.deal, reason),
                ):
                    self.assertEqual(response.status_code, 400)
                    self.assertIn("reason", response.data)
        self.deal.refresh_from_db()
        self.assertEqual(self.deal.stage, "agreed")
        self.assertEqual(django_mail.outbox, [])

    def test_the_couple_cancels_and_the_firm_is_told(self):
        response = self.cancel_couple(self.deal, user=self.partner)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["stage"], "cancelled")
        self.assertEqual(response.data["cancellation"]["side"], "couple")
        self.assertEqual(response.data["cancellation"]["reason"], "Отлагаме сватбата.")
        self.deal.refresh_from_db()
        self.assertEqual(self.deal.cancelled_by, self.partner)
        self.assertIsNotNone(self.deal.cancelled_at)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["foto-a@example.com"])
        self.assertIn(f"\n{SITE}/moyata-firma\n", letter.body)
        for secret in ("Отлагаме", "1200", "300", "Мария", "Иван"):
            self.assertNotIn(secret, letter.subject + letter.body)
        # Втора отмяна няма — от никоя страна.
        for again in (self.cancel_couple(self.deal), self.cancel_firm(self.deal)):
            self.assertEqual((again.status_code, again.data["code"]), (400, "deal_cancelled"))
        self.assertEqual(len(django_mail.outbox), 1)

    def test_the_firm_cancels_and_both_partners_are_told(self):
        response = self.cancel_firm(self.deal)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["cancellation"]["side"], "firm")
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["ivan@example.com", "maria@example.com"],
        )
        for letter in django_mail.outbox:
            self.assertIn("Студио A", letter.body)
            self.assertNotIn("Болен", letter.body)

    def test_no_new_offer_in_the_same_conversation(self):
        self.cancel_couple(self.deal)
        response = self.draft(self.first)
        self.assertEqual((response.status_code, response.data["code"]), (400, "deal_cancelled"))

    def test_an_offer_waiting_at_the_cancel_is_neither_sent_nor_accepted(self):
        waiting = self.send_offer(self.first, final_price="1500.00")
        self.cancel_couple(self.deal)
        django_mail.outbox.clear()
        response = self.answer(waiting, "accept")
        self.assertEqual((response.status_code, response.data["code"]), (400, "deal_cancelled"))
        self.assertEqual(DealVersion.objects.count(), 1)
        self.assertEqual(django_mail.outbox, [])
        self.assertEqual(self.answer(waiting, "decline").status_code, 200)

        Offer.objects.filter(pk=waiting.pk).update(status=OfferStatus.DRAFT)
        response = self.offer_action(self.first, "send")
        self.assertEqual((response.status_code, response.data["code"]), (400, "deal_cancelled"))

    def test_an_offer_sent_before_the_cancel_never_brings_the_deal_back(self):
        # Втори разговор със същата фирма, който още не е правил версия.
        second = self.recipient()
        waiting = self.send_offer(second, final_price="999.00")
        self.cancel_firm(self.deal)

        django_mail.outbox.clear()
        response = self.answer(waiting, "accept")
        self.assertEqual((response.status_code, response.data.get("code")), (400, "deal_cancelled"))
        self.deal.refresh_from_db()
        self.assertEqual((self.deal.stage, self.deal.versions.count()), ("cancelled", 1))
        self.assertEqual(django_mail.outbox, [])

        # И след като ново запитване уговори сделката отново.
        self.deal_from(self.recipient(), final_price="1300.00")
        response = self.answer(waiting, "accept")
        self.assertEqual((response.status_code, response.data.get("code")), (400, "deal_cancelled"))
        self.assertEqual(self.card(self.deal).data["final_price"], "1300.00")

        # Оферта, пратена след отмяната, се приема.
        self.assertEqual(self.offer_action(second, "withdraw").status_code, 200)
        self.deal_from(second, final_price="1100.00")
        self.assertEqual(self.card(self.deal).data["version_number"], 3)

    def test_a_new_inquiry_can_agree_again(self):
        self.cancel_couple(self.deal)
        deal = self.deal_from(self.recipient(), final_price="1300.00")
        self.assertEqual(deal, self.deal)
        card = self.card(deal).data
        self.assertEqual((card["stage"], card["version_number"]), ("agreed", 2))
        self.assertIsNone(card["cancellation"])
        # И старият разговор пак приема предложение за нова версия.
        self.assertEqual(self.draft(self.first).status_code, 201)

    def test_cancelling_leaves_the_task_and_the_budget(self):
        self.cancel_couple(self.deal)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, TaskStatus.DONE)
        self.assertEqual(BudgetLine.objects.get().agreed, Decimal("1200.00"))


class HiddenDealTests(DealCase):
    """Задачата е на булката и е скрита: младоженецът не научава нищо."""

    def setUp(self):
        super().setUp()
        self.secret = Task.objects.create(
            wedding=self.wedding, title="Изненада", track="bride", is_private=True
        )
        self.first = self.recipient(task=self.secret)

    def assert_hidden_from_the_partner(self, deal):
        self.assertEqual(self.listed(self.partner)["count"], 0)
        hidden = self.card(deal, self.partner)
        missing = self.client.get(couple_deals(self.wedding, 10**9))
        self.assertEqual((hidden.status_code, hidden.data), (404, missing.data))
        self.assertEqual(self.cancel_couple(deal, user=self.partner).status_code, 404)
        self.assertEqual(self.listed(self.couple)["count"], 1)
        self.assertEqual(self.card(deal).status_code, 200)

    def test_the_partner_neither_sees_it_nor_is_told(self):
        offer = self.send_offer(self.first)
        django_mail.outbox.clear()
        self.accept(offer)
        deal = Deal.objects.get()
        self.assertNotIn(
            "ivan@example.com", [to for letter in django_mail.outbox for to in letter.to]
        )
        self.assertIn(
            ["maria@example.com"], [letter.to for letter in django_mail.outbox]
        )
        self.assert_hidden_from_the_partner(deal)

        django_mail.outbox.clear()
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assertEqual([letter.to for letter in django_mail.outbox], [["maria@example.com"]])
        # Фирмата вижда своята сделка, каквото и да крие двойката.
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_deals(self.firm_a)).data["count"], 1)

    def test_shown_again_when_the_task_is_shown(self):
        deal = self.deal_from(self.first)
        self.secret.is_private = False
        self.secret.save()
        self.assertEqual(self.card(deal, self.partner).status_code, 200)

    def test_hidden_later_hides_the_deal_too(self):
        deal = self.deal_from(self.recipient(task=self.task))
        self.assertEqual(self.card(deal, self.partner).status_code, 200)
        self.task.track, self.task.is_private = "bride", True
        self.task.save()
        self.assert_hidden_from_the_partner(deal)

    def test_deleting_the_hidden_task_does_not_show_the_deal(self):
        deal = self.deal_from(self.first)
        self.secret.delete()
        deal.refresh_from_db()
        self.assertEqual(deal.private_of, "bride")
        self.assert_hidden_from_the_partner(deal)

    def test_a_task_deleted_before_the_offer_is_accepted_keeps_the_deal_hidden(self):
        offer = self.send_offer(self.first)
        self.secret.delete()
        django_mail.outbox.clear()
        self.accept(offer)
        deal = Deal.objects.get()
        self.assertNotIn(
            "ivan@example.com", [to for letter in django_mail.outbox for to in letter.to]
        )
        self.assert_hidden_from_the_partner(deal)
        self.assertEqual(summarize(self.wedding, self.partner).deals.agreed, Decimal("0"))
        self.assertEqual(summarize(self.wedding, self.couple).deals.agreed, Decimal("1200.00"))

    def test_the_price_of_a_deleted_hidden_task_stays_out_of_the_shared_row(self):
        self.deal_from(self.recipient(task=self.task))
        offer = self.send_offer(self.first, final_price="7777.00")
        self.secret.delete()
        self.accept(offer)
        self.assertEqual(self.row(self.task), (Decimal("1200.00"), ""))
        self.assertEqual(summarize(self.wedding, self.partner).services, Decimal("1200.00"))

    def test_the_price_of_a_deleted_hidden_task_stays_out_of_the_others_hidden_row(self):
        self.deal_from(self.first)
        his = self.grooms_secret()
        offer = self.send_offer(self.recipient(task=his), final_price="7777.00")
        his.delete()
        self.accept(offer, self.partner)
        self.assertEqual(self.row(self.secret), (Decimal("1200.00"), "bride"))
        self.assertEqual(summarize(self.wedding, self.couple).services, Decimal("1200.00"))

    def test_a_deal_born_hidden_stays_hidden_without_its_inquiry(self):
        offer = self.send_offer(self.first)
        self.secret.delete()
        self.accept(offer)
        # Изтрито от таблото запитване: сделката вече не сочи към него.
        self.first.inquiry.delete()
        self.assert_hidden_from_the_partner(Deal.objects.get())

    def assert_hidden_after(self, delete):
        """Изтрито от таблото, докато скритата задача още стои: нищо не се открива."""
        deal = self.deal_from(self.first, final_price="7777.00")
        delete(InquiryRecipient.objects.get(pk=self.first.pk))
        self.assertIsNone(deal.versions.get().offer)
        self.assertTrue(Task.objects.filter(pk=self.secret.pk).exists())
        self.assert_hidden_from_the_partner(deal)
        for user, agreed in ((self.partner, "0"), (self.couple, "7777.00")):
            with self.subTest(user=user.email):
                self.assertEqual(summarize(self.wedding, user).deals.agreed, Decimal(agreed))
        django_mail.outbox.clear()
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assertEqual([letter.to for letter in django_mail.outbox], [["maria@example.com"]])

    def test_deleting_the_offer_does_not_show_the_deal(self):
        self.assert_hidden_after(lambda recipient: recipient.offers.get().delete())

    def test_deleting_the_recipient_does_not_show_the_deal(self):
        self.assert_hidden_after(lambda recipient: recipient.delete())

    def test_deleting_the_inquiry_does_not_show_the_deal(self):
        self.assert_hidden_after(lambda recipient: recipient.inquiry.delete())

    def test_deleting_a_shared_inquiry_leaves_the_deal_shared(self):
        deal = self.deal_from(self.recipient(task=self.task))
        deal.recipient.inquiry.delete()
        deal.refresh_from_db()
        self.assertEqual(deal.private_of, "")
        self.assertEqual(self.card(deal, self.partner).status_code, 200)

    def test_one_version_hidden_later_hides_the_whole_card(self):
        """Обща сделка с две версии: скрита е само задачата на едната."""
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        deal = self.deal_from(self.recipient(task=self.task))
        offer = self.send_offer(self.recipient(task=other), final_price="1500.00")
        self.accept(offer)
        self.assertEqual(self.card(deal, self.partner).data["version_number"], 2)

        other.refresh_from_db()
        other.track, other.is_private = "bride", True
        other.save()
        self.assert_hidden_from_the_partner(deal)
        self.assertEqual(summarize(self.wedding, self.partner).deals.agreed, Decimal("0"))
        django_mail.outbox.clear()
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assertEqual([letter.to for letter in django_mail.outbox], [["maria@example.com"]])

    def test_a_price_hidden_later_does_not_go_into_the_shared_row(self):
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.deal_from(self.recipient(task=self.task))
        second = self.recipient(task=other)
        self.deal_from(second, final_price="1500.00")
        other.refresh_from_db()
        other.track, other.is_private = "bride", True
        other.save()
        self.deal_from(second, final_price="7777.00")
        self.assertEqual(self.row(self.task), (Decimal("1500.00"), ""))
        # Скритата задача е уговорена; цената не се брои втори път.
        self.assert_agreed(other)
        self.assertEqual(self.row(other), (Decimal("0"), "bride"))

    def row(self, task):
        line = BudgetLine.objects.get(task=task)
        return line.agreed, line.private_of

    def assert_agreed(self, task):
        task.refresh_from_db()
        self.assertEqual((task.status, task.business), (TaskStatus.DONE, self.firm_a))

    def grooms_secret(self) -> Task:
        return Task.objects.create(
            wedding=self.wedding, title="Подарък", track="groom", is_private=True
        )

    def test_each_hidden_price_is_in_its_own_hidden_row(self):
        self.deal_from(self.first)
        mine = self.grooms_secret()
        self.deal_from(self.recipient(task=mine), user=self.partner, final_price="7777.00")
        self.assertEqual(self.row(self.secret), (Decimal("1200.00"), "bride"))
        self.assert_agreed(mine)
        self.assertEqual(self.row(mine), (Decimal("7777.00"), "groom"))
        self.assertEqual(summarize(self.wedding, self.couple).services, Decimal("1200.00"))
        self.assertEqual(summarize(self.wedding, self.partner).services, Decimal("7777.00"))

    def test_a_price_agreed_on_a_shared_task_leaves_the_hidden_row(self):
        self.deal_from(self.first)
        self.deal_from(self.recipient(task=self.task), user=self.partner, final_price="2000.00")
        self.assert_agreed(self.task)
        self.assertEqual(self.row(self.task), (Decimal("2000.00"), ""))
        self.assertEqual(self.row(self.secret), (Decimal("1200.00"), "bride"))
        self.assertEqual(summarize(self.wedding, self.partner).services, Decimal("2000.00"))
        # Двете уговорки са отделни: булката вижда и двете.
        self.assertEqual(summarize(self.wedding, self.couple).services, Decimal("3200.00"))

    def test_the_grooms_secret_is_hidden_from_the_owner_too(self):
        offer = self.send_offer(self.recipient(task=self.grooms_secret()))
        django_mail.outbox.clear()
        self.accept(offer, self.partner)
        deal = Deal.objects.get()
        self.assertNotIn(
            "maria@example.com", [to for letter in django_mail.outbox for to in letter.to]
        )
        self.assertEqual(self.listed(self.couple)["count"], 0)
        self.assertEqual(self.card(deal).status_code, 404)
        self.assertEqual(self.cancel_couple(deal).status_code, 404)
        self.assertEqual(self.listed(self.partner)["count"], 1)
        self.assertEqual(self.card(deal, self.partner).status_code, 200)

        django_mail.outbox.clear()
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assertEqual([letter.to for letter in django_mail.outbox], [["ivan@example.com"]])


class TaskAndBudgetTests(DealCase):
    def test_the_task_is_agreed_and_the_price_is_in_the_budget(self):
        self.deal_from(self.recipient(task=self.task), user=self.partner)
        self.task.refresh_from_db()
        self.assertEqual(
            (self.task.status, self.task.business, self.task.completed_by),
            (TaskStatus.DONE, self.firm_a, self.partner),
        )
        line = BudgetLine.objects.get()
        self.assertEqual(
            (line.task, line.category, line.agreed, line.paid),
            (self.task, "photo", Decimal("1200.00"), Decimal("0")),
        )

    def test_a_new_version_changes_the_same_row(self):
        recipient = self.recipient(task=self.task)
        self.deal_from(recipient)
        self.accept(self.send_offer(recipient, final_price="1500.00"))
        self.assertEqual(BudgetLine.objects.get().agreed, Decimal("1500.00"))
        # И от друго запитване, с друга задача: редът остава един.
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.deal_from(self.recipient(task=other), final_price="1600.00")
        # Задачата на новото запитване също е уговорена, но цената е в един ред.
        other.refresh_from_db()
        self.assertEqual((other.status, other.business), (TaskStatus.DONE, self.firm_a))
        self.assertEqual(self.prices(), {self.task.pk: "1600.00", other.pk: "0.00"})

    def prices(self) -> dict:
        return {line.task_id: str(line.agreed) for line in BudgetLine.objects.all()}

    def test_another_firms_price_does_not_stay_under_this_firm(self):
        self.deal_from(self.recipient(task=self.task))
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.deal_from(self.recipient(self.firm_b, task=other), final_price="500.00")
        self.deal_from(self.recipient(task=other), final_price="1600.00")
        self.assertEqual(self.prices(), {self.task.pk: "1600.00", other.pk: "0.00"})

    def test_a_task_agreed_since_with_another_firm_is_left_alone(self):
        deal = self.deal_from(self.recipient(task=self.task))
        self.assertEqual(self.cancel_couple(deal).status_code, 200)
        self.deal_from(self.recipient(self.firm_b, task=self.task), final_price="1000.00")

        # Нова версия от запитване без задача: изборът на двойката остава.
        self.deal_from(self.recipient(), final_price="1300.00")
        self.task.refresh_from_db()
        self.assertEqual(self.task.business, self.firm_b)
        self.assertEqual(self.prices(), {self.task.pk: "1000.00"})

        # От друга задача: тя поема цената.
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.deal_from(self.recipient(task=other), final_price="1400.00")
        self.task.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual((self.task.business, other.business), (self.firm_b, self.firm_a))
        self.assertEqual(self.prices(), {self.task.pk: "1000.00", other.pk: "1400.00"})

    def test_a_deleted_task_does_not_make_the_price_count_twice(self):
        self.deal_from(self.recipient(task=self.task))
        self.task.delete()
        other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.deal_from(self.recipient(task=other), final_price="1500.00")
        other.refresh_from_db()
        self.assertEqual((other.status, other.business), (TaskStatus.DONE, self.firm_a))
        self.assertEqual(self.prices(), {None: "1200.00", other.pk: "0.00"})

    def test_without_a_task_there_is_no_budget_row(self):
        self.deal_from(self.recipient())
        self.assertFalse(BudgetLine.objects.exists())

    def test_the_restaurant_is_not_a_budget_row(self):
        owner = make_user("zala@example.com")
        venue = make_business(owner, "Зала Липа", ServiceCategory.VENUE)
        task = Task.objects.create(wedding=self.wedding, title="Ресторант")
        self.deal_from(self.recipient(venue, task=task))
        task.refresh_from_db()
        self.assertEqual((task.status, task.business), (TaskStatus.DONE, venue))
        self.assertFalse(BudgetLine.objects.exists())

    def test_a_price_in_another_currency_is_not_written_in_the_budget(self):
        self.firm_a.currency = "USD"
        self.firm_a.save(update_fields=["currency"])
        self.deal_from(self.recipient(task=self.task))
        self.assertEqual(BudgetLine.objects.get().agreed, Decimal("0"))


class LetterTests(DealCase):
    def test_both_sides_are_told_without_sums_or_names(self):
        offer = self.send_offer(self.recipient())
        django_mail.outbox.clear()
        self.accept(offer)
        # По едно писмо на човек: фирмата не получава две в един и същ миг.
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["foto-a@example.com", "ivan@example.com", "maria@example.com"],
        )
        deal_letters = {letter.to[0]: letter for letter in django_mail.outbox}
        firm_letter = deal_letters["foto-a@example.com"]
        self.assertEqual(firm_letter.subject, "Има отговор по офертата Ви в svatbataMI")
        self.assertIn(
            "вече е сделка със заключен текст, записана към фирмата Ви на сайта.",
            firm_letter.body,
        )
        for to, letter in deal_letters.items():
            with self.subTest(to=to):
                text = letter.subject + letter.body
                for secret in ("1200", "300", "Мария", "Иван", "maria@", "ivan@", "0888"):
                    self.assertNotIn(secret, text)
                self.assertIn("Студио A", letter.body)
        self.assertIn(f"\n{SITE}/moyata-svatba\n", deal_letters["maria@example.com"].body)
        self.assertIn(f"\n{SITE}/moyata-firma\n", deal_letters["foto-a@example.com"].body)

    def test_a_declined_offer_says_nothing_about_a_deal(self):
        offer = self.send_offer(self.recipient())
        django_mail.outbox.clear()
        self.assertEqual(self.answer(offer, "decline").status_code, 200)
        (letter,) = django_mail.outbox
        self.assertNotIn("сделка", letter.body)

    def test_a_demo_firm_gets_no_letter(self):
        recipient = self.recipient()
        offer = self.send_offer(recipient)
        self.firm_a.is_demo = True
        self.firm_a.save(update_fields=["is_demo"])
        django_mail.outbox.clear()
        self.accept(offer)
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["ivan@example.com", "maria@example.com"],
        )


class OldOfferTests(DealCase):
    def test_an_offer_accepted_before_deals_existed_does_not_stop_the_next(self):
        recipient = self.recipient()
        Offer.objects.create(recipient=recipient, status=OfferStatus.ACCEPTED)
        recipient.status = RecipientStatus.ACCEPTED
        recipient.save(update_fields=["status"])
        yesterday = timezone.now() - timedelta(days=1)
        Offer.objects.update(created_at=yesterday)
        deal = self.deal_from(recipient)
        self.assertEqual(deal.versions.get().number, 1)


class TwoFirmsOneKindTests(DealCase):
    def test_the_list_is_only_of_this_wedding(self):
        self.deal_from(self.recipient())
        other = Wedding.objects.create(owner=self.stranger, title="Чужда")
        inquiry = make_inquiry(other, make_business(self.owner_a, "Друго студио", PHOTO))
        offer = self.send_offer(inquiry.recipients.get())
        self.accept(offer, self.stranger)
        self.assertEqual(self.listed(self.couple)["count"], 1)


class TrialProfileTests(APITestCase):
    """Пробните профили само гледат, а пробният ресторант не вижда истински двойки."""

    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        cls.restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        cls.firm = Business.objects.get(owner=cls.restaurant)
        cls.real_couple = make_user("istinska@example.com")
        # Сделката от пробните данни: с една чакаща отметка — от двойката.
        cls.sample = Deal.objects.get(business=cls.firm, wedding__owner=cls.couple)
        cls.real = cls.make_deal(
            Wedding.objects.create(owner=cls.real_couple, title="Истинска"), cls.real_couple
        )

    @classmethod
    def make_deal(cls, wedding, person) -> Deal:
        """Приета оферта на пробния ресторант с една чакаща отметка от фирмата."""
        recipient = make_inquiry(wedding, cls.firm).recipients.get()
        offer = Offer.objects.create(
            recipient=recipient,
            status=OfferStatus.SENT,
            sent_at=timezone.now(),
            **offer_fields(),
        )
        services.accept_offer(offer, by=person)
        deal = Deal.objects.get(versions__offer=offer)
        payments.mark(
            deal,
            deal.versions.get().instalments.order_by("order").first().pk,
            by=None,
            side=Side.FIRM,
            amount=Decimal("100"),
            moved_on=timezone.localdate(),
        )
        return deal

    def log_in(self, user):
        # С истински ключ: само така важи правилото за пробния профил.
        token = RefreshToken.for_user(user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def marks_of(self, deal):
        instalment = Instalment.objects.filter(version__deal=deal).order_by("order").first()
        return instalment.pk, instalment.marks.get().pk

    def writes(self, address, deal):
        instalment, mark = self.marks_of(deal)
        base = address(deal.pk, "instalments", instalment, "marks")
        return (
            ("post", address(deal.pk, "cancel"), {"reason": "Не."}),
            ("post", base, {"amount": "10.00", "moved_on": str(timezone.localdate())}),
            ("post", f"{base}{mark}/confirm/", {}),
            ("delete", f"{base}{mark}/", None),
        )

    def test_neither_trial_profile_writes_anything(self):
        sides = (
            (self.couple, lambda *parts: couple_deals(self.sample.wedding, *parts)),
            (self.restaurant, lambda *parts: firm_deals(self.firm, *parts)),
        )
        for user, address in sides:
            self.log_in(user)
            for method, url, body in self.writes(address, self.sample):
                with self.subTest(user=user.email, method=method, url=url):
                    response = getattr(self.client, method)(url, body, format="json")
                    self.assertEqual(response.status_code, 403)
                    self.assertEqual(response.json()["code"], "demo_read_only")
        self.sample.refresh_from_db()
        self.assertEqual(self.sample.stage, "agreed")
        marks = DealPayment.objects.filter(instalment__version__deal=self.sample)
        self.assertEqual([mark.by_both_sides for mark in marks], [False])

    def test_both_trial_profiles_see_the_sample_deal(self):
        for user, address in (
            (self.couple, lambda *parts: couple_deals(self.sample.wedding, *parts)),
            (self.restaurant, lambda *parts: firm_deals(self.firm, *parts)),
        ):
            with self.subTest(user=user.email):
                self.log_in(user)
                self.assertEqual(self.client.get(address(self.sample.pk)).status_code, 200)

    def test_the_trial_restaurant_sees_no_deal_of_a_real_couple(self):
        self.log_in(self.restaurant)
        listed = self.client.get(firm_deals(self.firm)).json()
        self.assertEqual(listed["count"], 1)
        self.assertEqual([row["id"] for row in listed["results"]], [self.sample.pk])
        missing = self.client.get(firm_deals(self.firm, 10**9))
        card = self.client.get(firm_deals(self.firm, self.real.pk))
        self.assertEqual((card.status_code, card.json()), (404, missing.json()))

    def test_the_mark_addresses_follow_the_same_rule(self):
        """Дори без спирането на входа по номер не се стига до чуждата сделка."""
        self.client.force_authenticate(self.restaurant)
        for method, url, body in self.writes(
            lambda *parts: firm_deals(self.firm, *parts), self.real
        ):
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, 404)
        self.real.refresh_from_db()
        self.assertEqual(self.real.stage, "agreed")
        self.assertEqual(
            DealPayment.objects.filter(instalment__version__deal=self.real).count(), 1
        )

    def test_the_restaurants_own_account_would_see_both(self):
        """Правилото е само за пробния профил: друг управител на фирма вижда всичко."""
        manager = make_user("upravitel@example.com")
        Business.objects.filter(pk=self.firm.pk).update(owner=manager)
        self.client.force_authenticate(manager)
        self.assertEqual(self.client.get(firm_deals(self.firm)).data["count"], 2)


class HiddenFromPartnerFieldTests(DealCase):
    """Полето `hidden_from_partner` — за знака на екрана на двойката."""

    def flags(self, deal, user=None):
        card = self.card(deal, user).data["hidden_from_partner"]
        rows = {row["id"]: row for row in self.listed(user or self.couple)["results"]}
        return card, rows[deal.pk]["hidden_from_partner"]

    def test_a_shared_deal_is_not_hidden_and_a_surprise_is(self):
        secret = Task.objects.create(
            wedding=self.wedding, title="Изненада", track="bride", is_private=True
        )
        shared = self.deal_from(self.recipient())
        surprise = self.deal_from(self.recipient(task=secret))
        self.assertNotEqual(shared, surprise)
        self.assertEqual(self.flags(shared), (False, False))
        self.assertEqual(self.flags(shared, self.partner), (False, False))
        self.assertEqual(self.flags(surprise), (True, True))

        # След изтриването на задачата скритото си остава скрито.
        secret.delete()
        self.assertEqual(self.flags(surprise), (True, True))

    def test_shown_again_it_is_not_hidden(self):
        secret = Task.objects.create(
            wedding=self.wedding, title="Изненада", track="bride", is_private=True
        )
        deal = self.deal_from(self.recipient(task=secret))
        secret.is_private = False
        secret.save()
        self.assertEqual(self.flags(deal), (False, False))

    def test_the_firm_is_never_told(self):
        secret = Task.objects.create(
            wedding=self.wedding, title="Изненада", track="bride", is_private=True
        )
        deal = self.deal_from(self.recipient(task=secret))
        self.login(self.owner_a)
        rows = self.client.get(firm_deals(self.firm_a)).data["results"]
        card = self.client.get(firm_deals(self.firm_a, deal.pk)).data
        self.assertNotIn("hidden_from_partner", rows[0])
        self.assertNotIn("hidden_from_partner", card)
