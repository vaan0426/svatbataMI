"""Отметките по вноските: кой отбелязва и потвърждава, какво се отказва и кой какво вижда."""

import json
import re
import time
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from unittest import mock

from django.conf import settings
from django.core import mail as django_mail
from django.core.cache import cache
from django.utils import timezone, translation

from apps.accounts.testing import make_user
from apps.budget.models import BudgetLine
from apps.budget.services import summarize
from apps.core.management.commands.compile_translations import parse_po
from apps.core.models import Setting
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.inquiries.services import today_of
from apps.inquiries.tests_api import SITE
from apps.weddings.models import MemberPreset, Task, Wedding, WeddingMember

from .models import DealPayment, Instalment
from .serializers import InstalmentSerializer, MarkInputSerializer, MarkSerializer
from .tests import DealCase, couple_deals, firm_deals


def today():
    return timezone.localdate()


class MarkCase(DealCase):
    """Сделка за 1200 с капаро 300 и остатък 900."""

    def setUp(self):
        super().setUp()
        # Паметта помни кое писмо за отметка е пратено, а номерата на сделките
        # се повтарят между пробите.
        cache.clear()
        self.addCleanup(cache.clear)
        self.first = self.recipient(task=self.task)
        self.deal = self.deal_from(self.first)
        self.deposit, self.rest = Instalment.objects.order_by("order")
        django_mail.outbox.clear()

    def url(self, side, instalment, *parts, deal=None):
        deal = deal or self.deal
        parts = (deal.pk, "instalments", instalment.pk, "marks", *parts)
        if side == "firm":
            return firm_deals(deal.business, *parts)
        return couple_deals(self.wedding, *parts)

    def login_side(self, side, user=None, deal=None):
        deal = deal or self.deal
        self.login(user or (deal.business.owner if side == "firm" else self.couple))

    def mark(self, side, instalment=None, amount="300.00", user=None, deal=None, **body):
        self.login_side(side, user, deal)
        body = {"amount": amount, "moved_on": str(today()), **body}
        url = self.url(side, instalment or self.deposit, deal=deal)
        return self.client.post(url, body, format="json")

    def made(self, side, instalment=None, amount="300.00", user=None, **body) -> DealPayment:
        response = self.mark(side, instalment, amount, user, **body)
        self.assertEqual(response.status_code, 201, response.data)
        return DealPayment.objects.order_by("-id").first()

    def confirm(self, side, row, user=None, deal=None, instalment=None):
        self.login_side(side, user, deal)
        url = self.url(side, instalment or row.instalment, row.pk, "confirm", deal=deal)
        return self.client.post(url)

    def take_back(self, side, row, user=None, deal=None, instalment=None):
        self.login_side(side, user, deal)
        url = self.url(side, instalment or row.instalment, row.pk, deal=deal)
        return self.client.delete(url)

    def amounts(self, side="couple", user=None) -> list:
        """(сума, от едната страна, от двете, остава) за всяка вноска в картона."""
        self.login_side(side, user)
        url = (
            firm_deals(self.firm_a, self.deal.pk)
            if side == "firm"
            else couple_deals(self.wedding, self.deal.pk)
        )
        return [
            (row["amount"], row["marked_by_one"], row["marked_by_both"], row["left"])
            for row in self.client.get(url).data["instalments"]
        ]


class MarkTests(MarkCase):
    def test_either_side_starts_and_the_other_confirms_the_same_row(self):
        for starter, other in (("firm", "couple"), ("couple", "firm")):
            with self.subTest(starter=starter):
                response = self.mark(starter, amount="150.00", note="В брой.")
                self.assertEqual(response.status_code, 201, response.data)
                row = DealPayment.objects.order_by("-id").first()
                self.assertEqual(
                    (row.instalment, row.amount, row.currency, row.moved_on, row.channel),
                    (self.deposit, Decimal("150.00"), "EUR", today(), "marked_by_both"),
                )
                (shown,) = [
                    item
                    for item in response.data["instalments"][0]["marks"]
                    if item["id"] == row.pk
                ]
                self.assertEqual((shown["state"], shown["note"]), ("one_side", "В брой."))
                self.assertIsNone(shown[f"{other}_marked_at"])
                self.assertIsNotNone(shown[f"{starter}_marked_at"])

                response = self.confirm(other, row)
                self.assertEqual(response.status_code, 200, response.data)
                count = DealPayment.objects.count()
                row.refresh_from_db()
                self.assertIsNotNone(row.firm_marked_at)
                self.assertIsNotNone(row.couple_marked_at)
                self.assertEqual(
                    (row.firm_marked_by, row.couple_marked_by), (self.owner_a, self.couple)
                )
                self.assertEqual(count, DealPayment.objects.count())
        self.assertEqual(self.amounts()[0], ("300.00", "0.00", "300.00", "0.00"))

    def test_the_card_counts_one_side_both_sides_and_what_is_left(self):
        self.assertEqual(
            self.amounts(),
            [("300.00", "0.00", "0.00", "300.00"), ("900.00", "0.00", "0.00", "900.00")],
        )
        first = self.made("couple", self.rest, "200.00")
        self.made("firm", self.rest, "100.00")
        self.confirm("firm", first)
        for side in ("couple", "firm"):
            with self.subTest(side=side):
                self.assertEqual(self.amounts(side)[1], ("900.00", "100.00", "200.00", "600.00"))

    def test_the_old_fields_of_an_instalment_stay(self):
        row = self.card(self.deal).data["instalments"][1]
        self.assertEqual(
            (row["id"], row["kind"], row["amount"], row["currency"], row["due_date"]),
            (self.rest.pk, "rest", "900.00", "EUR", str(self.rest.due_date)),
        )

    def test_the_wording_of_the_state_is_in_the_language_of_the_person(self):
        row = self.made("couple")
        for language, one, both in (
            ("bg", "Отбелязано от едната страна", "Отбелязано от двете страни"),
            ("en", "Marked by one side", "Marked by both sides"),
        ):
            with self.subTest(language=language), translation.override(language):
                row.refresh_from_db()
                row.firm_marked_at = None
                self.assertEqual(MarkSerializer(row).data["state_label"], one)
                row.firm_marked_at = timezone.now()
                self.assertEqual(MarkSerializer(row).data["state_label"], both)

    def test_the_sum_of_the_marks_does_not_go_above_the_instalment(self):
        row = self.made("couple", amount="200.00")
        for side in ("couple", "firm"):
            with self.subTest(side=side):
                response = self.mark(side, amount="100.01")
                self.assertEqual(
                    (response.status_code, response.data.get("code")), (400, "over_instalment")
                )
        # И потвърдената, и чакащата се броят; точно до вноската може.
        self.confirm("firm", row)
        self.assertEqual(self.mark("firm", amount="100.01").status_code, 400)
        self.assertEqual(self.mark("firm", amount="100.00").status_code, 201)
        self.assertEqual(self.mark("couple", amount="0.01").status_code, 400)
        # Другата вноска си има своя сбор.
        self.assertEqual(self.mark("couple", self.rest, "900.00").status_code, 201)

    def test_bad_input_is_refused(self):
        # „Утре“ по часовника на сватбата: след полунощ в София денят по UTC е още вчерашният.
        tomorrow = today_of(self.wedding) + timedelta(days=1)
        for name, body, field in (
            ("zero", {"amount": "0"}, "amount"),
            ("negative", {"amount": "-5"}, "amount"),
            ("three decimals", {"amount": "1.005"}, "amount"),
            ("no amount", {"amount": ""}, "amount"),
            ("no day", {"moved_on": ""}, "moved_on"),
            ("in the future", {"moved_on": str(tomorrow)}, "moved_on"),
            ("long note", {"note": "а" * 201}, "note"),
        ):
            with self.subTest(name=name):
                response = self.mark("couple", **body)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
        self.assertFalse(DealPayment.objects.exists())

    def test_today_is_the_day_in_the_country_of_the_wedding(self):
        # 22:30 UTC на 10.06 е 01:30 на 11.06 в София.
        night = datetime(2027, 6, 10, 22, 30, tzinfo=UTC)
        for country in ("BG", None):
            with self.subTest(country=country), mock.patch(
                "django.utils.timezone.now", return_value=night
            ):
                if country is None:
                    # Изтрита сватба: фирмата отбелязва по часовника по подразбиране.
                    self.wedding.delete()
                side = "couple" if country else "firm"
                response = self.mark(side, amount="1.00", moved_on=str(date(2027, 6, 12)))
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn("moved_on", response.data)
                response = self.mark(side, amount="1.00", moved_on=str(date(2027, 6, 11)))
                self.assertEqual(response.status_code, 201, response.data)

    def test_the_currency_and_the_other_side_are_not_taken_from_the_request(self):
        row = self.made(
            "couple", currency="USD", firm_marked_at="2026-01-01T00:00:00Z", channel="card"
        )
        self.assertEqual(
            (row.currency, row.firm_marked_at, row.channel), ("EUR", None, "marked_by_both")
        )

    def test_nobody_confirms_their_own_side(self):
        row = self.made("couple")
        # И другият от двойката е същата страна.
        for user in (self.couple, self.partner):
            with self.subTest(user=user.email):
                response = self.confirm("couple", row, user=user)
                self.assertEqual(
                    (response.status_code, response.data.get("code")), (400, "own_mark")
                )
        firms = self.made("firm", self.rest, "10.00")
        response = self.confirm("firm", firms)
        self.assertEqual((response.status_code, response.data.get("code")), (400, "own_mark"))
        self.assertEqual(self.confirm("couple", firms, user=self.partner).status_code, 200)

    def test_one_side_takes_its_own_waiting_mark_back(self):
        row = self.made("couple")
        response = self.take_back("firm", row)
        self.assertEqual((response.status_code, response.data.get("code")), (400, "not_your_mark"))
        # Другият от двойката е същата страна.
        self.assertEqual(self.take_back("couple", row, user=self.partner).status_code, 204)
        self.assertFalse(DealPayment.objects.exists())
        firms = self.made("firm")
        self.assertEqual(self.take_back("couple", firms).data.get("code"), "not_your_mark")
        self.assertEqual(self.take_back("firm", firms).status_code, 204)
        self.assertFalse(DealPayment.objects.exists())

    def test_after_both_marks_the_row_stays_as_it_is(self):
        row = self.made("couple")
        self.confirm("firm", row)
        before = DealPayment.objects.values().get()
        for side in ("couple", "firm"):
            for action in (self.confirm, self.take_back):
                with self.subTest(side=side, action=action.__name__):
                    response = action(side, row)
                    self.assertEqual(
                        (response.status_code, response.data.get("code")),
                        (400, "mark_confirmed"),
                    )
        self.assertEqual(DealPayment.objects.values().get(), before)

    def test_a_cancelled_deal_takes_no_new_mark_but_the_waiting_one_can_be_answered(self):
        waiting = self.made("couple")
        mistake = self.made("firm", self.rest, "10.00")
        self.cancel_firm(self.deal)
        for side in ("couple", "firm"):
            with self.subTest(side=side):
                response = self.mark(side, self.rest, "1.00")
                self.assertEqual(
                    (response.status_code, response.data.get("code")), (400, "deal_cancelled")
                )
        self.assertEqual(self.confirm("firm", waiting).status_code, 200)
        self.assertEqual(self.take_back("firm", mistake).status_code, 204)

    def test_a_deleted_person_or_wedding_leaves_the_marks(self):
        row = self.made("couple", user=self.partner)
        self.confirm("firm", row)
        self.partner.delete()
        self.wedding.delete()
        row.refresh_from_db()
        self.assertIsNone(row.couple_marked_by)
        self.assertIsNotNone(row.couple_marked_at)


class MarkAccessTests(MarkCase):
    def every_action(self, side, row, user=None, deal=None, instalment=None):
        """Трите действия с тези номера в адреса."""
        yield "mark", self.mark(side, instalment or row.instalment, "1.00", user, deal)
        yield "confirm", self.confirm(side, row, user, deal, instalment)
        yield "take back", self.take_back(side, row, user, deal, instalment)

    def assert_all(self, status, actions):
        for name, response in actions:
            with self.subTest(action=name):
                self.assertEqual(response.status_code, status, getattr(response, "data", None))

    def test_helpers_of_the_wedding_cannot(self):
        row = self.made("firm")
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            user = make_user(f"{preset}@example.com")
            WeddingMember.objects.create(wedding=self.wedding, user=user, preset=preset)
            self.assert_all(403, self.every_action("couple", row, user))
        self.assertEqual(DealPayment.objects.count(), 1)

    def test_strangers_and_the_wrong_side_get_404(self):
        row = self.made("firm")
        for user in (self.stranger, self.owner_a, self.owner_b):
            with self.subTest(user=user.email):
                self.assert_all(404, self.every_action("couple", row, user))
        for user in (self.stranger, self.couple, self.owner_b):
            with self.subTest(user=user.email):
                self.assert_all(404, self.every_action("firm", row, user))
        self.assertEqual(DealPayment.objects.count(), 1)

    def test_an_instalment_or_a_mark_of_another_deal_is_as_missing(self):
        other = self.deal_from(self.recipient(self.firm_b))
        foreign = Instalment.objects.filter(version__deal=other).order_by("order").first()
        theirs = self.mark("couple", foreign, deal=other)
        self.assertEqual(theirs.status_code, 201, theirs.data)
        their_row = DealPayment.objects.get()
        mine = self.made("firm")
        missing = Instalment(pk=10**9)
        self.login(self.couple)
        expected = self.client.post(self.url("couple", missing), {}, format="json")
        self.assertEqual(expected.status_code, 404)
        for side in ("couple", "firm"):
            with self.subTest(side=side):
                response = self.mark(side, foreign, "1.00")
                self.assertEqual((response.status_code, response.data), (404, expected.data))
                # Чуждата вноска с чуждата отметка и своята вноска с чуждата отметка.
                for instalment in (foreign, self.deposit):
                    for action in (self.confirm, self.take_back):
                        response = action(side, their_row, instalment=instalment)
                        self.assertEqual(response.status_code, 404)
                # Отметка на друга вноска от същата сделка.
                for action in (self.confirm, self.take_back):
                    response = action(side, mine, instalment=self.rest)
                    self.assertEqual(response.status_code, 404)
        self.assertEqual(DealPayment.objects.count(), 2)

    def test_a_replaced_instalment_takes_no_mark(self):
        self.accept(self.send_offer(self.first, final_price="1500.00"))
        response = self.mark("couple", self.deposit, "1.00")
        self.assertEqual(response.status_code, 404)

    def test_without_a_confirmed_e_mail_and_without_login(self):
        row = self.made("firm")
        for side, user in (("couple", self.couple), ("firm", self.owner_a)):
            user.email_verified_at = None
            user.save(update_fields=["email_verified_at"])
            for name, response in self.every_action(side, row, user):
                with self.subTest(side=side, action=name):
                    self.assertEqual(response.status_code, 403)
                    self.assertEqual(response.data["code"], "email_not_verified")
        self.client.force_authenticate(None)
        response = self.client.post(self.url("couple", self.deposit), {}, format="json")
        self.assertEqual(response.status_code, 401)

    def test_nothing_else_is_done_at_these_addresses(self):
        row = self.made("firm")
        self.login(self.couple)
        for parts in ((), (row.pk,), (row.pk, "confirm")):
            url = self.url("couple", self.deposit, *parts)
            for method in ("get", "put", "patch"):
                with self.subTest(url=url, method=method):
                    self.assertEqual(getattr(self.client, method)(url).status_code, 405)

    def test_the_firm_sees_no_one_of_the_couple(self):
        row = self.made("couple", user=self.partner)
        self.confirm("firm", row)
        self.login(self.owner_a)
        card = self.client.get(firm_deals(self.firm_a, self.deal.pk)).data
        (mark,) = card["instalments"][0]["marks"]
        self.assertEqual(
            set(mark),
            {
                "id",
                "amount",
                "currency",
                "moved_on",
                "note",
                "state",
                "state_label",
                "couple_marked_at",
                "firm_marked_at",
            },
        )
        text = json.dumps(card, ensure_ascii=False, default=str)
        for secret in ("Мария", "Иван", "maria@example.com", "ivan@example.com", "0888111222"):
            self.assertNotIn(secret, text)


class FirmWaitingMarksTests(MarkCase):
    """Списъкът на фирмата казва колко отметки на двойката я чакат."""

    def waiting(self) -> int:
        self.login(self.owner_a)
        (row,) = self.client.get(firm_deals(self.firm_a)).data["results"]
        card = self.client.get(firm_deals(self.firm_a, self.deal.pk)).data
        self.assertEqual(card["waiting_marks"], row["waiting_marks"])
        return row["waiting_marks"]

    def test_only_the_couples_unconfirmed_marks_are_counted(self):
        self.assertEqual(self.waiting(), 0)
        self.made("firm", amount="10.00")
        self.assertEqual(self.waiting(), 0)
        first = self.made("couple", amount="20.00")
        self.made("couple", self.rest, "30.00")
        self.assertEqual(self.waiting(), 2)
        self.assertEqual(self.confirm("firm", first).status_code, 200)
        self.assertEqual(self.waiting(), 1)

    def test_the_couple_does_not_get_the_field(self):
        self.made("couple")
        self.login(self.couple)
        (row,) = self.client.get(couple_deals(self.wedding)).data["results"]
        self.assertNotIn("waiting_marks", row)


class HiddenMarkTests(MarkCase):
    """Задачата на сделката е скрита от младоженеца: нито пише, нито научава."""

    def setUp(self):
        super().setUp()
        self.task.track, self.task.is_private = "bride", True
        self.task.save()

    def test_the_partner_gets_404_and_no_letter(self):
        row = self.made("firm")
        self.assertEqual([letter.to for letter in django_mail.outbox], [["maria@example.com"]])
        for name, response in (
            ("mark", self.mark("couple", amount="1.00", user=self.partner)),
            ("confirm", self.confirm("couple", row, user=self.partner)),
            ("take back", self.take_back("couple", row, user=self.partner)),
        ):
            with self.subTest(action=name):
                self.assertEqual(response.status_code, 404)
        self.assertEqual(DealPayment.objects.count(), 1)
        self.assertEqual(self.confirm("couple", row).status_code, 200)

    def test_the_budget_of_the_partner_has_nothing_of_it(self):
        row = self.made("firm")
        self.confirm("couple", row)
        mine = summarize(self.wedding, self.couple).deals
        self.assertEqual(
            (mine.agreed, mine.marked_by_both, mine.next_due.amount),
            (Decimal("1200.00"), Decimal("300.00"), Decimal("900.00")),
        )
        for user in (self.partner, self.stranger, None):
            with self.subTest(user=user):
                theirs = summarize(self.wedding, user).deals
                self.assertEqual(
                    (theirs.agreed, theirs.marked_by_both, theirs.next_due),
                    (Decimal("0"), Decimal("0"), None),
                )


class MarkLetterTests(MarkCase):
    def assert_nothing_secret(self, letter):
        text = letter.subject + letter.body
        for secret in ("1200", "300", "150", "Мария", "Иван", "maria@", "ivan@", "0888", "Тайна"):
            self.assertNotIn(secret, text)
        self.assertNotRegex(text.lower(), r"плат(?!форм)|\bpaid\b")

    def test_the_couple_marks_and_only_the_firm_is_told(self):
        row = self.made("couple", note="Тайна бележка")
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["foto-a@example.com"])
        self.assertIn("Студио A", letter.body)
        self.assertIn(f"\n{SITE}/moyata-firma\n", letter.body)
        self.assert_nothing_secret(letter)
        # Потвърждаването и връщането не пращат писмо.
        django_mail.outbox.clear()
        self.confirm("firm", row)
        self.take_back("firm", self.made("firm", self.rest, "150.00"))
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["ivan@example.com", "maria@example.com"],
        )

    def test_the_firm_marks_and_both_partners_are_told(self):
        self.made("firm", amount="150.00", note="Тайна бележка")
        self.assertEqual(
            sorted(letter.to[0] for letter in django_mail.outbox),
            ["ivan@example.com", "maria@example.com"],
        )
        for letter in django_mail.outbox:
            self.assertIn("Студио A", letter.body)
            self.assertIn(f"\n{SITE}/moyata-svatba\n", letter.body)
            self.assert_nothing_secret(letter)

    def test_marking_and_taking_back_again_and_again_sends_one_letter(self):
        for side, told in (
            ("firm", ["ivan@example.com", "maria@example.com"]),
            ("couple", ["foto-a@example.com"]),
        ):
            with self.subTest(side=side):
                django_mail.outbox.clear()
                for _again in range(5):
                    self.take_back(side, self.made(side, amount="0.01"))
                self.made(side, self.rest, "0.01")
                self.assertEqual(sorted(letter.to[0] for letter in django_mail.outbox), told)

    def test_after_an_answer_or_after_an_hour_the_next_mark_is_told_again(self):
        first = self.made("couple", amount="1.00")
        self.made("couple", amount="1.00")
        self.assertEqual(len(django_mail.outbox), 1)
        self.confirm("firm", first)
        self.made("couple", amount="1.00")
        self.assertEqual(len(django_mail.outbox), 2)
        later = time.time() + 3601
        with mock.patch("time.time", return_value=later):
            self.made("couple", amount="1.00")
        self.assertEqual(len(django_mail.outbox), 3)

    def test_the_team_changes_how_often_from_the_panel(self):
        # Нула: писмо за всяка отметка.
        Setting.objects.filter(key="deal_mark_letter_minutes").update(value_int=0)
        for _again in range(3):
            self.made("couple", amount="1.00")
        self.assertEqual(len(django_mail.outbox), 3)

    def test_a_demo_firm_gets_no_letter_and_a_refusal_sends_none(self):
        self.mark("couple", amount="301.00")
        self.firm_a.is_demo = True
        self.firm_a.save(update_fields=["is_demo"])
        self.made("couple")
        self.assertEqual(django_mail.outbox, [])


class MarkedScheduleTests(MarkCase):
    """Нова версия на сделката: отбелязаната вноска остава, другите се подменят."""

    def new_version(self, price, **changes):
        self.accept(self.send_offer(self.first, final_price=price, **changes))
        return self.card(self.deal).data

    def schedule(self, card) -> list:
        return [(row["kind"], row["amount"]) for row in card["instalments"]]

    def test_nothing_marked_and_all_is_new(self):
        row = self.made("couple")
        self.take_back("couple", row)
        card = self.new_version("1500.00")
        self.assertEqual(self.schedule(card), [("deposit", "300.00"), ("rest", "1200.00")])
        self.assertNotIn(self.deposit.pk, [item["id"] for item in card["instalments"]])

    def test_the_marked_deposit_stays_and_the_rest_is_new(self):
        row = self.made("couple", amount="100.00")
        card = self.new_version("1500.00", deposit_amount="500.00")
        self.assertEqual(self.schedule(card), [("deposit", "300.00"), ("rest", "1200.00")])
        first, second = card["instalments"]
        self.assertEqual(first["id"], self.deposit.pk)
        self.assertNotEqual(second["id"], self.rest.pk)
        self.assertEqual([item["id"] for item in first["marks"]], [row.pk])
        # Чакащата отметка може да се потвърди и след новата версия.
        self.assertEqual(self.confirm("firm", row).status_code, 200)

    def test_the_marked_remainder_stays_and_the_difference_is_beside_it(self):
        self.made("firm", self.rest, "900.00")
        card = self.new_version("1500.00", deposit_amount="400.00")
        self.assertEqual(
            self.schedule(card), [("deposit", "400.00"), ("rest", "900.00"), ("rest", "200.00")]
        )
        self.assertEqual(card["instalments"][1]["id"], self.rest.pk)

    def test_everything_marked_and_only_the_difference_is_new(self):
        self.made("couple")
        self.made("couple", self.rest, "900.00")
        # И трета версия със същата цена не трупа редове.
        for _again in range(2):
            card = self.new_version("1500.00")
            self.assertEqual(
                self.schedule(card),
                [("deposit", "300.00"), ("rest", "900.00"), ("rest", "300.00")],
            )

    def test_a_price_below_what_is_marked_adds_nothing(self):
        self.made("couple", self.rest, "900.00")
        card = self.new_version("600.00", deposit_amount="100.00")
        self.assertEqual(self.schedule(card), [("rest", "900.00")])
        self.assertEqual(card["version_number"], 2)

    def test_another_currency_leaves_the_whole_schedule(self):
        self.made("couple")
        self.firm_a.currency = "USD"
        self.firm_a.save(update_fields=["currency"])
        card = self.new_version("1500.00")
        self.assertEqual(
            [item["id"] for item in card["instalments"]], [self.deposit.pk, self.rest.pk]
        )


class BudgetDealsTests(MarkCase):
    def budget(self, user=None):
        self.login(user or self.couple)
        response = self.client.get(f"/api/weddings/{self.wedding.pk}/budget/")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_agreed_marked_by_both_and_next_due(self):
        day = str(self.rest.due_date)
        self.assertEqual(
            self.budget()["deals"],
            {
                "agreed": "1200.00",
                "marked_by_both": "0.00",
                # Капарото няма ден, затова следващият срок е на остатъка.
                "next_due": {"date": day, "amount": "900.00"},
            },
        )
        row = self.made("couple", self.rest, "200.00")
        # Отбелязаното само от едната страна не е „от двете“, но не е и остатък.
        self.assertEqual(self.budget()["deals"]["marked_by_both"], "0.00")
        self.confirm("firm", row)
        self.assertEqual(
            self.budget(self.partner)["deals"],
            {
                "agreed": "1200.00",
                "marked_by_both": "200.00",
                "next_due": {"date": day, "amount": "700.00"},
            },
        )
        self.made("firm", self.rest, "700.00")
        self.assertIsNone(self.budget()["deals"]["next_due"])

    def test_the_marks_change_no_older_number_of_the_budget(self):
        before = dict(self.budget())
        self.confirm("firm", self.made("couple"))
        after = dict(self.budget())
        del before["deals"], after["deals"]
        self.assertEqual(before, after)
        self.assertEqual(BudgetLine.objects.get().paid, Decimal("0"))

    def test_the_hall_is_only_in_the_deals(self):
        owner = make_user("zala@example.com")
        venue = make_business(owner, "Зала Липа", ServiceCategory.VENUE)
        task = Task.objects.create(wedding=self.wedding, title="Ресторант")
        before = summarize(self.wedding, self.couple)
        self.deal_from(self.recipient(venue, task=task), final_price="5000.00")
        after = summarize(self.wedding, self.couple)
        self.assertEqual(after.deals.agreed, Decimal("6200.00"))
        self.assertEqual(BudgetLine.objects.count(), 1)
        self.assertEqual(
            (after.services, after.hall, after.total, after.paid),
            (before.services, before.hall, before.total, before.paid),
        )

    def test_the_earliest_day_of_all_deals_comes_first(self):
        sooner = today() + timedelta(days=100)
        self.deal_from(self.recipient(self.firm_b), performance_date=str(sooner))
        due = summarize(self.wedding, self.couple).deals.next_due
        self.assertEqual((due.date, due.amount), (sooner, Decimal("900.00")))

    def test_everything_left_for_the_same_day_is_one_amount(self):
        day = self.rest.due_date
        self.deal_from(
            self.recipient(self.firm_b), final_price="500.00", performance_date=str(day)
        )
        due = summarize(self.wedding, self.couple).deals.next_due
        self.assertEqual((due.date, due.amount), (day, Decimal("1100.00")))

    def test_cancelled_deals_and_another_currency_are_left_out(self):
        other = Wedding.objects.create(owner=self.stranger, title="Чужда")
        self.assertEqual(summarize(other, self.stranger).deals.agreed, Decimal("0"))
        self.confirm("firm", self.made("couple"))
        self.wedding.currency = "USD"
        self.assertEqual(summarize(self.wedding, self.couple).deals.agreed, Decimal("0"))
        self.wedding.currency = "EUR"
        self.cancel_couple(self.deal)
        deals = summarize(self.wedding, self.couple).deals
        self.assertEqual(
            (deals.agreed, deals.marked_by_both, deals.next_due),
            (Decimal("0"), Decimal("0"), None),
        )


class WordingTests(MarkCase):
    """Платформата не вижда парите: отбелязаното никъде не се нарича платено."""

    FORBIDDEN = re.compile(r"\bpaid\b|плат(?!форм)", re.IGNORECASE)

    def test_labels_of_the_model_and_the_serializers(self):
        row = self.made("couple")
        for language in ("en", "bg"):
            with self.subTest(language=language), translation.override(language):
                words = []
                for field in DealPayment._meta.fields:
                    words.append(str(field.verbose_name))
                    words += [str(label) for _value, label in field.choices or ()]
                for serializer in (MarkSerializer(), MarkInputSerializer(), InstalmentSerializer()):
                    for name, field in serializer.fields.items():
                        words += [name, str(field.label), str(field.help_text or "")]
                words.append(MarkSerializer(row).data["state_label"])
                words.append(json.dumps(self.card(self.deal).data, ensure_ascii=False, default=str))
                for text in words:
                    self.assertIsNone(self.FORBIDDEN.search(text), text)

    def test_translations_of_the_deals_and_their_letters(self):
        po = settings.BASE_DIR / "locale" / "bg" / "LC_MESSAGES" / "django.po"
        blocks = [
            block
            for block in po.read_text(encoding="utf-8").split("\n\n")
            if re.search(r"^#: .*apps/(deals/|core/templates/mail/deal_)", block, re.MULTILINE)
        ]
        catalog = {}
        for block in blocks:
            catalog.update(parse_po(block))
        self.assertIn("Marked by both sides", catalog)
        for english, bulgarian in catalog.items():
            for text in (english, bulgarian):
                self.assertIsNone(self.FORBIDDEN.search(text), text)
