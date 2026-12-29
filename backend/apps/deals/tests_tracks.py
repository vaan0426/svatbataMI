"""Споделена и скрити уговорки с една и съща фирма: всяка е отделна сделка."""

import json
from decimal import Decimal

from django.core import mail as django_mail
from django.core.cache import cache
from django.utils import timezone

from apps.budget.models import BudgetLine
from apps.budget.services import summarize
from apps.inquiries.models import Offer, OfferStatus
from apps.weddings.models import Task, TaskStatus

from .models import Deal, DealPayment
from .tests import DealCase, couple_deals, firm_deals

BRIDE, GROOM = "maria@example.com", "ivan@example.com"


class TrackCase(DealCase):
    """Булката (couple) и младоженецът (partner) имат по една скрита задача и една обща."""

    def setUp(self):
        super().setUp()
        # Паметта помни кое писмо за отметка е пратено (виж tests_payments.py).
        cache.clear()
        self.addCleanup(cache.clear)
        self.hers = self.secret("bride", "Изненада за него")
        self.his = self.secret("groom", "Изненада за нея")

    def secret(self, track, title) -> Task:
        return Task.objects.create(
            wedding=self.wedding, title=title, track=track, is_private=True
        )

    def hide(self, task, track):
        task.refresh_from_db()
        task.track, task.is_private = track, True
        task.save()

    def ids(self, user) -> list:
        return [row["id"] for row in self.listed(user)["results"]]

    def agreed(self, user) -> str:
        return str(summarize(self.wedding, user).deals.agreed)

    def services(self, user) -> str:
        return str(summarize(self.wedding, user).services)

    def row(self, task) -> tuple:
        line = BudgetLine.objects.get(task=task)
        return str(line.agreed), line.private_of

    def told(self) -> list:
        """На кого е писано досега; кутията се изпразва."""
        people = sorted(to for letter in django_mail.outbox for to in letter.to)
        django_mail.outbox.clear()
        return people

    def told_at_the_yes(self, recipient, user=None, **changes) -> tuple:
        """(сделката, на кого е писано при приемането на офертата)."""
        offer = self.send_offer(recipient, **changes)
        django_mail.outbox.clear()
        self.accept(offer, user)
        return Deal.objects.get(versions__offer=offer), self.told()

    def marks(self, deal, user, *parts):
        """Адресът на отметките по първата вноска — от страната на този човек."""
        first = deal.versions.order_by("-number").first().instalments.order_by("order").first()
        parts = (deal.pk, "instalments", first.pk, "marks", *parts)
        self.login(user)
        if user == deal.business.owner:
            return firm_deals(deal.business, *parts)
        return couple_deals(self.wedding, *parts)

    def mark(self, deal, user, amount="100.00"):
        url = self.marks(deal, user)
        body = {"amount": amount, "moved_on": str(timezone.localdate())}
        return self.client.post(url, body, format="json")

    def assert_absent(self, deal, user):
        """За този човек сделката я няма: в списъка, по номер и при всяко действие."""
        self.assertNotIn(deal.pk, self.ids(user))
        card = self.card(deal, user)
        missing = self.client.get(couple_deals(self.wedding, 10**9))
        self.assertEqual((card.status_code, card.data), (404, missing.data))
        self.assertEqual(self.cancel_couple(deal, user=user).status_code, 404)
        self.assertEqual(self.mark(deal, user).status_code, 404)


class TwoSurprisesTests(TrackCase):
    """Всеки от двамата има изненада за другия при едно и също студио."""

    def setUp(self):
        super().setUp()
        self.her_deal = self.deal_from(self.recipient(task=self.hers), final_price="1000.00")
        self.his_deal, self.his_letters = self.told_at_the_yes(
            self.recipient(task=self.his), self.partner, final_price="2000.00"
        )

    def test_each_has_exactly_their_own_deal(self):
        self.assertNotEqual(self.her_deal, self.his_deal)
        self.assertEqual(self.his_letters, ["foto-a@example.com", GROOM])
        for user, mine, other, price in (
            (self.couple, self.her_deal, self.his_deal, "1000.00"),
            (self.partner, self.his_deal, self.her_deal, "2000.00"),
        ):
            with self.subTest(user=user.email):
                self.assertEqual(self.ids(user), [mine.pk])
                card = self.card(mine, user)
                self.assertEqual((card.status_code, card.data["final_price"]), (200, price))
                self.assertEqual(card.data["version_number"], 1)
                self.assertEqual(card.data["earlier_versions"], [])
                self.assert_absent(other, user)
                self.assertEqual((self.agreed(user), self.services(user)), (price, price))
        self.assertEqual(self.row(self.hers), ("1000.00", "bride"))
        self.assertEqual(self.row(self.his), ("2000.00", "groom"))

    def test_each_marks_confirms_and_cancels_in_their_own(self):
        self.told()
        for user, deal in ((self.couple, self.her_deal), (self.partner, self.his_deal)):
            with self.subTest(user=user.email):
                self.assertEqual(self.mark(deal, user).status_code, 201)
                self.assertEqual(self.told(), ["foto-a@example.com"])
                self.assertEqual(self.mark(deal, self.owner_a, "50.00").status_code, 201)
                self.assertEqual(self.told(), [user.email])
                row = DealPayment.objects.get(instalment__version__deal=deal, amount=50)
                other = self.partner if user == self.couple else self.couple
                url = self.marks(deal, other, row.pk, "confirm")
                self.assertEqual(self.client.post(url).status_code, 404)
                self.login(user)
                self.assertEqual(self.client.post(url).status_code, 200)
                self.assertEqual(
                    summarize(self.wedding, user).deals.marked_by_both, Decimal("50.00")
                )
                self.assertEqual(self.cancel_couple(deal, user=user).status_code, 200)
                self.assertEqual(self.told(), ["foto-a@example.com"])
        self.assertEqual(Deal.objects.filter(stage="cancelled").count(), 2)

    def test_the_firm_cancels_one_and_only_its_owner_is_told(self):
        self.told()
        self.assertEqual(self.cancel_firm(self.her_deal).status_code, 200)
        self.assertEqual(self.told(), [BRIDE])
        self.his_deal.refresh_from_db()
        self.assertEqual(self.his_deal.stage, "agreed")
        self.assertEqual(self.agreed(self.couple), "0.00")
        self.assertEqual(self.agreed(self.partner), "2000.00")
        self.assertEqual(self.cancel_firm(self.his_deal).status_code, 200)
        self.assertEqual(self.told(), [GROOM])

    def test_the_firm_sees_two_deals_and_not_whose_they_are(self):
        self.login(self.owner_a)
        rows = self.client.get(firm_deals(self.firm_a)).data["results"]
        self.assertEqual([row["id"] for row in rows], [self.his_deal.pk, self.her_deal.pk])
        cards = [
            self.client.get(firm_deals(self.firm_a, deal.pk)).data
            for deal in (self.her_deal, self.his_deal)
        ]
        self.assertEqual(set(cards[0]), set(cards[1]))
        text = json.dumps([rows, cards], ensure_ascii=False, default=str)
        for secret in ("bride", "groom", "private", "Изненада", "Мария", "Иван", "@example.com"):
            self.assertNotIn(secret, text)

    def test_the_next_offer_stays_in_its_own_deal(self):
        for user, task, deal in (
            (self.couple, self.hers, self.her_deal),
            (self.partner, self.his, self.his_deal),
        ):
            with self.subTest(user=user.email):
                again = self.deal_from(
                    self.recipient(task=task), user=user, final_price="3000.00"
                )
                self.assertEqual(again, deal)
                self.assertEqual(self.card(deal, user).data["version_number"], 2)
                self.assertEqual(self.row(task)[0], "3000.00")
        self.assertEqual(Deal.objects.count(), 2)

    def test_after_the_tasks_are_deleted_they_are_still_two(self):
        self.hers.delete()
        self.his.delete()
        for user, mine, other in (
            (self.couple, self.her_deal, self.his_deal),
            (self.partner, self.his_deal, self.her_deal),
        ):
            with self.subTest(user=user.email):
                self.assertEqual(self.ids(user), [mine.pk])
                self.assert_absent(other, user)
        # Нова скрита уговорка на булката намира своята сделка по това, което тя помни.
        again = self.deal_from(self.recipient(task=self.secret("bride", "Още една")))
        self.assertEqual(again, self.her_deal)


class SharedThenHiddenTests(TrackCase):
    def test_a_hidden_agreement_does_not_touch_the_shared_deal(self):
        shared = self.deal_from(self.recipient(task=self.task), user=self.partner)
        self.assertEqual(self.mark(shared, self.partner).status_code, 201)
        before = self.card(shared, self.partner).data

        hidden, told = self.told_at_the_yes(self.recipient(task=self.hers), final_price="7777.00")
        self.assertNotEqual(hidden, shared)
        self.assertEqual(told, ["foto-a@example.com", BRIDE])
        self.assertEqual(self.card(shared, self.partner).data, before)
        self.assertEqual(before["instalments"][0]["marked_by_one"], "100.00")
        self.assertEqual(self.ids(self.partner), [shared.pk])
        self.assert_absent(hidden, self.partner)
        self.assertEqual(
            (self.agreed(self.partner), self.services(self.partner)), ("1200.00", "1200.00")
        )
        # Булката вижда и двете.
        self.assertEqual(self.ids(self.couple), [hidden.pk, shared.pk])
        self.assertEqual((self.agreed(self.couple), self.services(self.couple)), ("8977.00",) * 2)
        self.assertEqual(self.row(self.task), ("1200.00", ""))
        self.assertEqual(self.row(self.hers), ("7777.00", "bride"))


class HiddenThenSharedTests(TrackCase):
    def setUp(self):
        super().setUp()
        self.hidden = self.deal_from(self.recipient(task=self.hers), final_price="7777.00")

    def test_a_shared_agreement_is_its_own_deal(self):
        shared, told = self.told_at_the_yes(
            self.recipient(task=self.task), self.partner, final_price="500.00"
        )
        self.assertEqual(told, ["foto-a@example.com", GROOM, BRIDE])
        card = self.card(shared, self.partner)
        self.assertEqual(
            (card.status_code, card.data["final_price"], card.data["version_number"]),
            (200, "500.00", 1),
        )
        self.assertEqual(self.ids(self.partner), [shared.pk])
        self.assertEqual(self.agreed(self.partner), "500.00")
        self.assertEqual(self.services(self.partner), "500.00")
        # Нейната е същата, а в общия списък е и новата.
        self.assertEqual(self.ids(self.couple), [shared.pk, self.hidden.pk])
        self.assertEqual(self.card(self.hidden).data["version_number"], 1)
        self.assert_absent(self.hidden, self.partner)
        self.assertEqual(self.row(self.task), ("500.00", ""))
        self.assertEqual(self.row(self.hers), ("7777.00", "bride"))

        self.assertEqual(self.cancel_firm(shared).status_code, 200)
        self.assertEqual(self.told(), [GROOM, BRIDE])
        self.hidden.refresh_from_db()
        self.assertEqual(self.hidden.stage, "agreed")

    def test_the_cancel_of_a_hidden_deal_neither_stops_nor_tells(self):
        """Споделена оферта, пратена преди отмяната на скритата сделка, се приема."""
        waiting = self.send_offer(self.recipient(task=self.task), final_price="500.00")
        self.assertEqual(self.cancel_firm(self.hidden).status_code, 200)
        response = self.accept(waiting, self.partner)
        (firm,) = response.data["recipients"]
        self.assertIs(firm.pop("deal_cancelled"), False)
        self.assertIs(firm.pop("deal_replaced"), False)
        self.assertNotRegex(str(response.data).lower(), "cancel|отмен")
        shared = Deal.objects.get(versions__offer=waiting)
        card = self.card(shared, self.partner).data
        self.assertEqual((card["version_number"], card["cancellation"]), (1, None))
        self.assertIsNone(shared.cancelled_at)
        self.hidden.refresh_from_db()
        self.assertEqual((self.hidden.stage, self.hidden.versions.count()), ("cancelled", 1))

    def test_a_cancelled_shared_deal_does_not_stop_the_hidden_one(self):
        shared = self.deal_from(self.recipient(task=self.task))
        waiting = self.send_offer(self.recipient(task=self.hers), final_price="8000.00")
        self.assertEqual(self.cancel_firm(shared).status_code, 200)
        self.accept(waiting)
        self.assertEqual(self.card(self.hidden).data["version_number"], 2)
        shared.refresh_from_db()
        self.assertEqual((shared.stage, shared.versions.count()), ("cancelled", 1))


class HiddenLaterTests(TrackCase):
    """Обща сделка с две версии; после задачата на втората става скрита."""

    def setUp(self):
        super().setUp()
        self.other = Task.objects.create(wedding=self.wedding, title="Още снимки")
        self.first = self.recipient(task=self.task)
        self.second = self.recipient(task=self.other)
        self.deal = self.deal_from(self.first)
        self.assertEqual(self.deal_from(self.second, final_price="1500.00"), self.deal)
        self.assertEqual((self.row(self.task)[0], self.row(self.other)[0]), ("1500.00", "0.00"))

    def test_the_shared_conversation_goes_on_as_a_new_deal(self):
        self.hide(self.other, "bride")
        self.assert_absent(self.deal, self.partner)
        fresh = self.deal_from(self.first, user=self.partner, final_price="500.00")
        self.assertNotEqual(fresh, self.deal)
        self.assertEqual(self.ids(self.partner), [fresh.pk])
        # Общата задача вече е по новата сделка: в реда ѝ е новата цена.
        self.assertEqual(self.row(self.task), ("500.00", ""))

        # Скритата не пише в реда на другата, а в своя.
        self.assertEqual(self.deal_from(self.second, final_price="1700.00"), self.deal)
        self.assertEqual(self.row(self.task), ("500.00", ""))
        self.assertEqual(self.row(self.other), ("1700.00", "bride"))

        # Изтритата задача оставя реда си на сделката, чиято цена е в него.
        self.task.delete()
        self.assertEqual(
            dict(Deal.objects.values_list("pk", "price_row_left")),
            {self.deal.pk: False, fresh.pk: True},
        )

    def test_a_cancel_of_the_old_deal_does_not_close_the_new_one(self):
        self.hide(self.other, "bride")
        fresh = self.deal_from(self.first, user=self.partner, final_price="500.00")
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        self.assertEqual(self.deal_from(self.first, user=self.partner), fresh)
        self.assertEqual(self.draft(self.second).data["code"], "deal_cancelled")

    def test_a_refusal_after_a_cancel_tells_only_who_sees_the_deal(self):
        waiting = self.send_offer(self.first, final_price="500.00")
        self.hide(self.other, "bride")
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        refused = self.answer(waiting, "accept", self.partner)
        self.assertEqual((refused.status_code, refused.data["code"]), (400, "offer_not_open"))
        self.assertNotRegex(str(refused.data["detail"]).lower(), "сделка|отмен|отмян|deal|cancel")
        self.assertEqual(self.answer(waiting, "accept").data["code"], "deal_cancelled")
        self.assertEqual(Deal.objects.count(), 1)

    def test_a_deal_hidden_from_both_takes_no_new_version(self):
        """Всеки е скрил по една от задачите ѝ: приетото след това се вижда от приелия."""
        self.hide(self.other, "bride")
        self.hide(self.task, "groom")
        for user, recipient in ((self.couple, self.second), (self.partner, self.first)):
            with self.subTest(user=user.email):
                self.assertEqual(self.ids(user), [])
                fresh = self.deal_from(recipient, user=user, final_price="900.00")
                self.assertNotEqual(fresh, self.deal)
                self.assertEqual(self.ids(user), [fresh.pk])


class ShownLaterTests(TrackCase):
    """Скрита и обща сделка; после и скритата става обща — с една фирма стават две."""

    def setUp(self):
        super().setUp()
        self.old = self.recipient(task=self.hers)
        self.shown = self.deal_from(self.old, final_price="1000.00")
        self.first = self.recipient(task=self.task)
        self.shared = self.deal_from(self.first, final_price="2000.00")
        self.hers.refresh_from_db()
        self.hers.is_private = False
        self.hers.save()

    def test_both_see_both(self):
        for user in (self.couple, self.partner):
            with self.subTest(user=user.email):
                self.assertEqual(self.ids(user), [self.shared.pk, self.shown.pk])
                self.assertEqual((self.agreed(user), self.services(user)), ("3000.00",) * 2)

    def test_which_of_the_two_takes_the_next_version(self):
        # Разговорът продължава своята сделка, дори да не е най-новата.
        self.assertEqual(self.deal_from(self.old, final_price="1100.00"), self.shown)
        # Нов разговор по същата задача — нейната.
        by_task = self.recipient(task=self.hers)
        self.assertEqual(self.deal_from(by_task, final_price="1200.00"), self.shown)
        # Без нито едно от двете — по-новата.
        self.assertEqual(self.deal_from(self.recipient(), final_price="2100.00"), self.shared)
        # А отменената отстъпва на действащата.
        self.assertEqual(self.cancel_firm(self.shared).status_code, 200)
        self.assertEqual(self.deal_from(self.recipient(), final_price="1300.00"), self.shown)
        self.assertEqual(self.row(self.hers), ("1300.00", ""))
        self.assertEqual(self.row(self.task), ("2100.00", ""))
        self.assertEqual(Deal.objects.count(), 2)

    def test_an_offer_from_before_any_cancel_is_refused(self):
        waiting = self.send_offer(self.recipient())
        self.assertEqual(self.cancel_firm(self.shared).status_code, 200)
        response = self.answer(waiting, "accept", self.partner)
        self.assertEqual((response.status_code, response.data["code"]), (400, "deal_cancelled"))
        self.assertEqual(Offer.objects.get(pk=waiting.pk).status, OfferStatus.SENT)
        # Чужда отмяна не спира разговор, който си има своя действаща сделка.
        self.assertEqual(self.deal_from(self.old, final_price="1100.00"), self.shown)


class NoTaskTests(TrackCase):
    def test_a_hidden_inquiry_without_its_task_opens_its_own_deal(self):
        shared = self.deal_from(self.recipient(task=self.task))
        offer = self.send_offer(self.recipient(task=self.hers), final_price="7777.00")
        self.hers.delete()
        self.accept(offer)
        hidden = Deal.objects.get(versions__offer=offer)
        self.assertNotEqual(hidden, shared)
        self.assertEqual(hidden.private_of, "bride")
        self.assertEqual(self.ids(self.partner), [shared.pk])
        self.assertEqual(self.ids(self.couple), [hidden.pk, shared.pk])
        self.assertEqual(self.row(self.task), ("1200.00", ""))

    def test_the_task_of_each_deal_is_agreed(self):
        self.deal_from(self.recipient(task=self.task))
        self.deal_from(self.recipient(task=self.hers))
        for task in (self.task, self.hers):
            task.refresh_from_db()
            self.assertEqual((task.status, task.business), (TaskStatus.DONE, self.firm_a))
