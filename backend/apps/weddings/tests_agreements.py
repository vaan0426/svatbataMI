"""Проби за пътя „от задача към фирма“: търсенето, „уговорено“, вписаната фирма и сметката.

Кой кои редове вижда, се пази от privacy.py; тук се проверява, че и новото
(вписаната фирма и редът в сметката) минава през същата проверка.
"""

import dataclasses
from decimal import Decimal

from django.core import mail
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.budget.models import BudgetLine
from apps.budget.services import summarize
from apps.core.models import EmailLog, Setting
from apps.directory.models import CategoryPolicy, City, ServiceCategory
from apps.directory.testing import city, make_business
from apps.guests.models import Guest, GuestPart

from . import outside_firms
from .models import MemberPreset, OutsideFirm, Task, TaskStatus, Wedding
from .privacy import visible_to
from .tests_privacy import TrackTestCase
from .tests_tasks import DAY, MISSING, closed_city


def close_kind(category):
    CategoryPolicy.objects.filter(category=category).update(is_open=False)


class AgreementTestCase(TrackTestCase):
    """Сватба в София с булка и младоженец, всеки със свой личен списък."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.wedding.city = city()
        cls.wedding.save()
        for user, side in ((cls.bride, "bride"), (cls.groom, "groom")):
            Guest.objects.create(
                wedding=cls.wedding,
                full_name=user.first_name,
                part=GuestPart.PARTNER,
                side=side,
                user=user,
            )
        cls.vendor = make_user("firma@example.com")
        cls.photo = make_business(cls.vendor, "Студио", ServiceCategory.PHOTO)
        cls.venue = make_business(cls.vendor, "Ресторант", ServiceCategory.VENUE)

    def agreed_url(self, task, wedding=None):
        return self.url(f"tasks/{getattr(task, 'pk', task)}/agreed/", wedding)

    def outside_url(self, task, wedding=None):
        return self.url(f"tasks/{getattr(task, 'pk', task)}/outside-firm/", wedding)

    def agree(self, task, **data):
        data.setdefault("business", self.photo.pk)
        return self.client.post(self.agreed_url(task), data, format="json")

    def type_in(self, task, **data):
        data.setdefault("name", "Снимки Ники")
        return self.client.post(self.outside_url(task), data, format="json")

    def ok(self, response):
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def refused(self, response, field):
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn(field, response.data)

    def budget(self):
        return self.ok(self.client.get(self.url("budget/")))

    def fresh(self, task):
        return Task.objects.get(pk=task.pk)

    def assert_untouched(self, task):
        row = self.fresh(task)
        self.assertEqual(
            (row.status, row.business_id, row.outside_firm_id), (TaskStatus.TODO, None, None)
        )
        self.assertFalse(BudgetLine.objects.exists())
        self.assertFalse(OutsideFirm.objects.exists())


class SearchTests(AgreementTestCase):
    def search_of(self, task):
        data = self.ok(self.client.get(self.task_url(task.pk)))
        return data["search"], data["search_unavailable"]

    def test_the_parts_of_the_link_to_the_public_search(self):
        task = self.add("Фотограф", category="photo")
        expected = {"city": "sofia", "category": "photo", "date": DAY.isoformat()}
        self.assertEqual(self.search_of(task), (expected, None))
        row = self.listed()[0]
        self.assertEqual((row["search"], row["search_unavailable"]), (expected, None))

    def test_the_search_finds_the_firms_with_these_values(self):
        task = self.add("Фотограф", category="photo")
        search, _ = self.search_of(task)
        response = self.client.get(
            "/api/businesses/",
            {"city": search["city"], "category": search["category"], "free_on": search["date"]},
        )
        self.assertEqual([row["name"] for row in response.data["results"]], ["Студио"])

    def test_no_city_and_no_day_are_empty(self):
        task = self.add("Фотограф", category="photo")
        empty = {"city": None, "category": "photo", "date": None}
        for changes in (
            {"city": None, "date": None},
            # Само месецът не е ден, в който да се търси свободна фирма.
            {"city": closed_city(), "date": DAY, "date_month_only": True},
        ):
            with self.subTest(changes=changes):
                wedding = Wedding.objects.get(pk=self.wedding.pk)
                for name, value in changes.items():
                    setattr(wedding, name, value)
                wedding.save()
                self.assertEqual(self.search_of(task), (empty, None))

    def test_a_kind_closed_by_the_team(self):
        for category in ("winery", "drinks_trade"):
            with self.subTest(category=category):
                task = self.add("Вино", category=category)
                self.assertEqual(self.search_of(task), (None, "kind_closed"))

    def test_a_kind_whose_module_is_switched_off(self):
        task = self.add("Фотограф", category="photo")
        Setting.objects.update_or_create(key="module_on_fv", defaults={"value_int": 0})
        self.assertEqual(self.search_of(task), (None, "kind_closed"))

    def test_a_task_without_a_kind(self):
        task = self.add("Халки")
        self.assertEqual(self.search_of(task), (None, "no_kind"))

    def test_the_rule_is_asked_once_for_the_whole_list(self):
        self.add("1", category="photo")

        def queries():
            with CaptureQueriesContext(connection) as context:
                self.listed()
            return len(context)

        one = queries()
        for number in range(5):
            self.add(str(number), category="cake")
        self.assertEqual(queries(), one)


class AgreedWithFirmTests(AgreementTestCase):
    def setUp(self):
        super().setUp()
        self.task = self.add("Фотограф", category="photo")

    def test_the_firm_the_status_and_the_budget_row(self):
        data = self.ok(
            self.agree(self.task, agreed="800.50", paid="100", due_date="2028-05-01")
        )
        self.assertEqual(
            (data["task"]["status"], data["task"]["business"]), ("done", self.photo.pk)
        )
        self.assertIsNone(data["budget"]["reason"])
        line = BudgetLine.objects.get()
        self.assertEqual(data["budget"]["line"]["id"], line.pk)
        self.assertEqual(
            (line.task_id, line.category, line.title, line.private_of),
            (self.task.pk, "photo", "Фотограф", ""),
        )
        self.assertEqual(
            (line.planned, line.agreed, line.paid),
            (Decimal("0"), Decimal("800.50"), Decimal("100")),
        )
        self.assertEqual(line.due_date.isoformat(), "2028-05-01")
        self.assertEqual(data["budget"]["line"]["agreed"], "800.50")
        self.assertEqual(self.fresh(self.task).completed_by, self.bride)
        budget = self.budget()
        self.assertEqual(
            (budget["currency"], budget["services"], budget["paid"]),
            ("EUR", "800.50", "100.00"),
        )
        self.assertEqual([row["task"] for row in budget["lines"]], [self.task.pk])

    def test_without_a_price_there_is_still_one_row(self):
        self.ok(self.agree(self.task))
        line = BudgetLine.objects.get()
        self.assertEqual((line.agreed, line.paid, line.due_date), (0, 0, None))

    def test_the_second_time_updates_the_same_row(self):
        self.ok(self.agree(self.task, agreed="800", paid="100", due_date="2028-05-01"))
        self.ok(self.agree(self.task, paid="300"))
        line = BudgetLine.objects.get()
        self.assertEqual((line.agreed, line.paid), (Decimal("800"), Decimal("300")))
        self.assertEqual(line.due_date.isoformat(), "2028-05-01")
        self.ok(self.agree(self.task, agreed="900", due_date=None))
        line = BudgetLine.objects.get()
        self.assertEqual((line.agreed, line.paid, line.due_date), (900, 300, None))

    def test_the_base_itself_refuses_a_second_row_for_the_task(self):
        self.ok(self.agree(self.task))
        with self.assertRaises(IntegrityError), transaction.atomic():
            BudgetLine.objects.create(
                wedding=self.wedding, category="photo", title="Още", task=self.task
            )

    def test_only_a_firm_that_couples_see(self):
        hidden = make_business(self.vendor, "Скрита", ServiceCategory.PHOTO)
        type(hidden).objects.filter(pk=hidden.pk).update(city=closed_city())
        closed = make_business(self.vendor, "Винарна", ServiceCategory.WINERY)
        for firm in (hidden.pk, closed.pk, MISSING, None):
            with self.subTest(firm=firm):
                self.refused(self.agree(self.task, business=firm), "business")
        self.refused(self.client.post(self.agreed_url(self.task), {}, format="json"), "business")
        self.assert_untouched(self.task)

    def test_the_chosen_firm_stays_accepted_when_it_is_hidden_later(self):
        self.ok(self.agree(self.task, agreed="800"))
        close_kind("photo")
        self.ok(self.agree(self.task, paid="800"))
        self.assertEqual(BudgetLine.objects.get().paid, Decimal("800"))

    def test_a_bad_amount_changes_nothing(self):
        for data in ({"agreed": "-1"}, {"paid": "1.234"}, {"agreed": "много"}):
            with self.subTest(data=data):
                self.refused(self.agree(self.task, **data), next(iter(data)))
        self.assert_untouched(self.task)

    def test_the_venue_is_not_a_row_in_the_budget(self):
        for title, category in (("Ресторант", "venue"), ("Зала", "")):
            with self.subTest(category=category):
                task = self.add(title, category=category)
                data = self.ok(
                    self.agree(task, business=self.venue.pk, agreed="5000", paid="500")
                )
                self.assertEqual(data["budget"], {"line": None, "reason": "venue_not_a_row"})
                self.assertEqual(data["task"]["status"], "done")
                self.assertEqual(self.fresh(task).business, self.venue)
        self.assertFalse(BudgetLine.objects.exists())
        self.assertEqual(self.budget()["total"], "0.00")

    def test_an_unpaid_row_goes_when_the_task_becomes_the_venue(self):
        self.ok(self.agree(self.task, agreed="900"))
        self.ok(
            self.client.patch(self.task_url(self.task.pk), {"category": "venue"}, format="json")
        )
        data = self.ok(self.type_in(self.task, name="Зала", agreed="5000"))
        self.assertEqual(data["budget"], {"line": None, "reason": "venue_not_a_row"})
        self.assertFalse(BudgetLine.objects.exists())
        self.assertEqual(self.budget()["total"], "0.00")

    def test_a_paid_row_stays_as_it_was_and_is_returned(self):
        self.ok(self.agree(self.task, agreed="900", paid="100"))
        self.ok(
            self.client.patch(self.task_url(self.task.pk), {"category": "venue"}, format="json")
        )
        data = self.ok(self.type_in(self.task, name="Зала", agreed="5000", paid="500"))
        line = BudgetLine.objects.get()
        self.assertEqual(data["budget"]["line"]["id"], line.pk)
        self.assertIsNone(data["budget"]["reason"])
        # Сумите за залата не влизат в реда: той си остава на предишната фирма.
        self.assertEqual(
            (line.category, line.agreed, line.paid),
            ("photo", Decimal("900"), Decimal("100")),
        )
        self.assertEqual(self.budget()["services"], "900.00")

    def test_the_kind_of_the_row(self):
        plain = self.add("Нещо")
        self.ok(self.agree(plain))
        self.assertEqual(BudgetLine.objects.get(task=plain).category, "photo")

    def test_a_long_title_fits_in_the_row(self):
        self.task.title = "я" * 200
        self.task.save()
        self.ok(self.agree(self.task))
        self.assertEqual(BudgetLine.objects.get().title, "я" * 160)

    def test_a_renamed_task_renames_its_row(self):
        self.ok(self.agree(self.task))
        self.ok(self.client.patch(self.task_url(self.task.pk), {"title": "я" * 200}, format="json"))
        self.assertEqual(BudgetLine.objects.get().title, "я" * 160)
        task = self.fresh(self.task)
        task.title = "Само името"
        task.save(update_fields=["title"])
        self.assertEqual(BudgetLine.objects.get().title, "Само името")


class OutsideFirmTests(AgreementTestCase):
    def setUp(self):
        super().setUp()
        self.task = self.add("Фотограф", category="photo")

    def test_the_typed_in_firm_the_status_and_the_budget_row(self):
        data = self.ok(
            self.type_in(
                self.task, phone="0888 123", note="От приятели", agreed="700", paid="50"
            )
        )
        firm = OutsideFirm.objects.get()
        self.assertEqual(
            (firm.wedding, firm.name, firm.category, firm.city, firm.phone, firm.note),
            (self.wedding, "Снимки Ники", "photo", "София", "0888 123", "От приятели"),
        )
        self.assertEqual(firm.created_by, self.bride)
        task = self.fresh(self.task)
        self.assertEqual((task.status, task.outside_firm, task.business), ("done", firm, None))
        self.assertEqual(data["task"]["outside_firm"]["name"], "Снимки Ники")
        self.assertEqual(data["task"]["outside_firm"]["id"], firm.pk)
        line = BudgetLine.objects.get()
        self.assertEqual((line.task, line.agreed, line.paid), (task, 700, 50))

    def test_the_same_firm_is_picked_and_not_typed_twice(self):
        self.ok(self.type_in(self.task, phone="1", agreed="700"))
        other = self.add("Албум", category="photo")
        self.ok(self.type_in(other, name="  снимки   НИКИ ", note="Албумът"))
        firm = OutsideFirm.objects.get()
        self.assertEqual((firm.name, firm.phone, firm.note), ("Снимки Ники", "1", "Албумът"))
        self.assertEqual(BudgetLine.objects.count(), 2)
        self.ok(self.type_in(self.task, phone="2"))
        self.assertEqual(OutsideFirm.objects.get().phone, "2")
        self.assertEqual(BudgetLine.objects.get(task=self.task).agreed, 700)

    def test_another_city_or_kind_is_another_firm(self):
        self.ok(self.type_in(self.task))
        self.ok(self.type_in(self.task, city="Пловдив"))
        self.ok(self.type_in(self.task, category="video"))
        self.assertEqual(OutsideFirm.objects.count(), 3)
        self.assertEqual(BudgetLine.objects.count(), 1)

    def test_picking_a_typed_in_firm_by_its_number(self):
        self.ok(self.type_in(self.task, phone="1"))
        firm = OutsideFirm.objects.get()
        other = self.add("Албум", category="photo")
        data = {"outside_firm": firm.pk, "agreed": "20"}
        self.ok(self.client.post(self.outside_url(other), data, format="json"))
        self.assertEqual(self.fresh(other).outside_firm, firm)
        self.assertEqual(OutsideFirm.objects.count(), 1)

    def test_a_number_that_is_not_a_firm_of_this_wedding(self):
        theirs = OutsideFirm.objects.create(wedding=self.other, name="Чужда", city="Русе")
        Task.objects.create(wedding=self.other, title="X", outside_firm=theirs)
        answers = []
        for number in (theirs.pk, MISSING):
            response = self.client.post(
                self.outside_url(self.task), {"outside_firm": number}, format="json"
            )
            self.refused(response, "outside_firm")
            answers.append(str(response.data).replace(str(number), "N"))
        self.assertEqual(answers[0], answers[1])
        self.assertEqual(self.fresh(self.task).status, TaskStatus.TODO)
        self.assertFalse(BudgetLine.objects.exists())

    def test_either_the_number_or_the_details(self):
        self.ok(self.type_in(self.task))
        firm = OutsideFirm.objects.get()
        both = {"outside_firm": firm.pk, "phone": "2"}
        self.refused(
            self.client.post(self.outside_url(self.task), both, format="json"), "outside_firm"
        )
        for data in ({}, {"name": "  "}):
            with self.subTest(data=data):
                self.refused(
                    self.client.post(self.outside_url(self.task), data, format="json"), "name"
                )
        self.assertEqual(OutsideFirm.objects.get().phone, "")

    def test_the_city_is_needed_when_the_wedding_has_none(self):
        Wedding.objects.filter(pk=self.wedding.pk).update(city=None)
        self.refused(self.type_in(self.task), "city")
        self.assert_untouched(self.task)
        self.ok(self.type_in(self.task, city=" с. Марково "))
        self.assertEqual(OutsideFirm.objects.get().city, "с. Марково")

    def test_bad_details_change_nothing(self):
        for data in (
            {"name": "я" * 161},
            {"category": "rings"},
            {"website": "не е адрес"},
            {"note": "я" * 501},
            {"agreed": "-5"},
        ):
            with self.subTest(data=data):
                self.refused(self.type_in(self.task, **data), next(iter(data)))
        self.assert_untouched(self.task)

    def test_a_website_longer_than_its_column_is_refused(self):
        # SQLite приема и по-дългото, PostgreSQL — не: отказва се още на входа.
        start = "https://example.com/"
        limit = OutsideFirm._meta.get_field("website").max_length
        longest = start + "a" * (limit - len(start))
        self.refused(self.type_in(self.task, website=longest + "a"), "website")
        self.assert_untouched(self.task)
        self.ok(self.type_in(self.task, website=longest))
        self.assertEqual(OutsideFirm.objects.get().website, longest)

    def test_rings_have_no_kind_and_still_go_into_the_budget(self):
        rings = self.add("Халки")
        self.ok(self.type_in(rings, name="Златар", agreed="300"))
        self.assertEqual(OutsideFirm.objects.get().category, "")
        self.assertEqual(BudgetLine.objects.get().category, "other")

    def test_a_closed_kind_takes_a_typed_in_firm(self):
        wine = self.add("Вино", category="winery")
        self.ok(self.type_in(wine, name="Изба"))
        self.assertEqual(BudgetLine.objects.get().category, "winery")

    def test_a_typed_in_restaurant_is_not_a_row_either(self):
        hall = self.add("Ресторант", category="venue")
        data = self.ok(self.type_in(hall, name="Механа", agreed="100"))
        self.assertEqual(data["budget"], {"line": None, "reason": "venue_not_a_row"})
        self.assertFalse(BudgetLine.objects.exists())

    def test_one_of_the_two_firms_stands_on_the_task(self):
        self.ok(self.type_in(self.task))
        self.ok(self.agree(self.task))
        task = self.fresh(self.task)
        self.assertEqual((task.business, task.outside_firm), (self.photo, None))
        self.ok(self.type_in(self.task))
        task = self.fresh(self.task)
        self.assertEqual((task.business, task.outside_firm.name), (None, "Снимки Ники"))
        self.assertEqual(BudgetLine.objects.count(), 1)

    def test_an_empty_kind_is_the_kind_of_the_task(self):
        self.ok(self.type_in(self.task, category="", city=""))
        firm = OutsideFirm.objects.get()
        self.assertEqual((firm.category, firm.city), ("photo", "София"))

    def test_the_wedding_is_deleted_with_its_firms_and_rows(self):
        self.ok(self.type_in(self.task, agreed="1"))
        self.assertEqual(self.client.delete(self.url("")).status_code, 204)
        self.assertFalse(OutsideFirm.objects.exists())
        self.assertFalse(BudgetLine.objects.exists())

    def test_a_firm_of_another_wedding_cannot_stand_on_a_task(self):
        theirs = OutsideFirm.objects.create(wedding=self.other, name="Чужда", city="Русе")
        self.task.outside_firm = theirs
        with self.assertRaises(ValidationError):
            self.task.full_clean()


class NoMessageTests(AgreementTestCase):
    def test_nothing_is_sent_to_anybody(self):
        task = self.add("Фотограф", category="photo")
        self.ok(self.type_in(task, phone="0888", website="https://example.com", agreed="1"))
        self.ok(self.agree(task))
        self.ok(self.client.patch(self.task_url(task.pk), {"status": "todo"}, format="json"))
        self.assertEqual(mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())


class UndoTests(AgreementTestCase):
    def setUp(self):
        super().setUp()
        self.task = self.add("Фотограф", category="photo")

    def patch(self, task=None, **data):
        return self.client.patch(self.task_url((task or self.task).pk), data, format="json")

    def test_reopening_keeps_the_row_and_says_so(self):
        self.ok(self.agree(self.task, agreed="800"))
        for status in ("todo", "skipped"):
            with self.subTest(status=status):
                self.ok(self.agree(self.task))
                data = self.ok(self.patch(status=status))
                self.assertEqual((data["status"], data["budget_row_kept"]), (status, True))
                self.assertEqual(data["business"], self.photo.pk)
                self.assertEqual(BudgetLine.objects.get().agreed, 800)

    def test_nothing_is_said_without_a_row(self):
        plain = self.add("Без ред", status="done")
        self.assertNotIn("budget_row_kept", self.ok(self.patch(plain, status="todo")))
        self.ok(self.agree(self.task))
        self.assertNotIn("budget_row_kept", self.ok(self.patch(title="Друго")))

    def test_a_helper_is_not_told_about_the_budget(self):
        self.ok(self.agree(self.task))
        self.login(self.helpers[MemberPreset.KUM])
        data = self.ok(self.patch(status="todo"))
        self.assertNotIn("budget_row_kept", data)
        self.assertEqual(BudgetLine.objects.count(), 1)

    def test_the_couple_takes_the_typed_in_firm_off_the_task(self):
        self.ok(self.type_in(self.task))
        firm = OutsideFirm.objects.get()
        self.login(self.helpers[MemberPreset.KUM])
        response = self.patch(outside_firm=None)
        self.assertEqual((response.status_code, response.data["code"]), (403, "couple_only"))
        self.login(self.bride)
        for value in (firm.pk, {"name": "X"}):
            with self.subTest(value=value):
                self.refused(self.patch(outside_firm=value), "outside_firm")
        self.assertIsNone(self.ok(self.patch(outside_firm=None))["outside_firm"])
        self.assertIsNone(self.fresh(self.task).outside_firm)

    def test_a_firm_chosen_by_hand_takes_the_place_of_the_typed_in_one(self):
        self.ok(self.type_in(self.task))
        data = self.ok(self.patch(business=self.photo.pk))
        self.assertEqual((data["business"], data["outside_firm"]), (self.photo.pk, None))

    def test_a_change_without_a_firm_leaves_the_typed_in_one(self):
        self.ok(self.type_in(self.task))
        data = self.ok(self.patch(business=None, title="Фотограф 2"))
        self.assertEqual(data["outside_firm"]["name"], "Снимки Ники")


class AgreementAccessTests(AgreementTestCase):
    def setUp(self):
        super().setUp()
        self.task = self.add("Фотограф", category="photo")

    def both(self, task=None, wedding=None):
        task = task or self.task
        yield self.client.post(
            self.agreed_url(task, wedding), {"business": self.photo.pk}, format="json"
        )
        yield self.client.post(
            self.outside_url(task, wedding), {"name": "X", "city": "Y"}, format="json"
        )

    def test_the_partner_agrees_too(self):
        self.login(self.groom)
        self.ok(self.agree(self.task))

    def test_a_helper_does_not_choose_a_firm(self):
        for preset, code in (
            (MemberPreset.KUM, "couple_only"),
            (MemberPreset.PARENT, None),
            (MemberPreset.VIEWER, None),
        ):
            self.login(self.helpers[preset])
            for response in self.both():
                with self.subTest(preset=preset):
                    self.assertEqual(response.status_code, 403)
                    if code:
                        self.assertEqual(response.data["code"], code)
        self.assert_untouched(self.task)

    def test_another_wedding_is_404(self):
        self.login(self.stranger)
        missing = self.client.get(self.task_url(wedding=MISSING)).data
        for response in self.both():
            self.assertEqual((response.status_code, response.data), (404, missing))
        # И чужда задача през своя адрес.
        for response in self.both(wedding=self.other.pk):
            self.assertEqual(response.status_code, 404)
        self.assert_untouched(self.task)

    def test_without_login_and_without_a_confirmed_email(self):
        self.client.force_authenticate(None)
        for response in self.both():
            self.assertEqual(response.status_code, 401)
        User.objects.filter(pk=self.bride.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.bride.pk))
        for response in self.both():
            self.assertEqual(
                (response.status_code, response.data["code"]), (403, "email_not_verified")
            )
        self.assert_untouched(self.task)

    def test_only_post(self):
        for url in (self.agreed_url(self.task), self.outside_url(self.task)):
            self.assertEqual(self.client.get(url).status_code, 405)


class PrivateRowTests(AgreementTestCase):
    """Младоженецът има скрита задача с вписана фирма; булката не вижда нищо от нея."""

    def setUp(self):
        super().setUp()
        self.secret = self.add("Изненада", track="groom", category="gifts", is_private=True)
        self.shared = self.add("Фотограф", category="photo")
        self.login(self.groom)
        self.ok(
            self.type_in(
                self.secret, name="Златар", phone="0888 999", note="тайна", agreed="300", paid="30"
            )
        )
        self.line = BudgetLine.objects.get(task=self.secret)
        self.firm = OutsideFirm.objects.get()
        self.login(self.bride)
        self.ok(self.agree(self.shared, agreed="800", paid="80"))

    def seen_by(self, user):
        self.login(user)
        data = self.budget()
        return {row["title"] for row in data["lines"]}, data["services"], data["paid"]

    def test_the_owner_sees_the_row_and_counts_it(self):
        self.assertEqual(
            self.seen_by(self.groom), ({"Изненада", "Фотограф"}, "1100.00", "110.00")
        )
        self.assertEqual(self.line.private_of, "groom")
        self.assertTrue(visible_to(self.groom, self.line))

    def test_the_other_partner_gets_neither_the_row_nor_the_sum(self):
        self.assertEqual(self.seen_by(self.bride), ({"Фотограф"}, "800.00", "80.00"))
        self.assertEqual(self.budget()["total"], "800.00")
        self.assertFalse(visible_to(self.bride, self.line))

    def test_without_a_viewer_only_the_shared_rows_count(self):
        self.assertEqual(summarize(self.wedding).services, Decimal("800"))

    def test_the_other_partner_cannot_act_on_the_task(self):
        missing = self.client.get(self.task_url(MISSING)).data
        for response in (
            self.client.post(
                self.agreed_url(self.secret), {"business": self.photo.pk}, format="json"
            ),
            self.client.post(self.outside_url(self.secret), {"name": "X"}, format="json"),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing))
        self.assertEqual(self.fresh(self.secret).outside_firm, self.firm)

    def test_the_firm_of_a_private_task_is_not_offered_to_the_other(self):
        other = self.add("Подарък", category="gifts")
        response = self.client.post(
            self.outside_url(other), {"outside_firm": self.firm.pk}, format="json"
        )
        self.refused(response, "outside_firm")
        data = self.ok(self.type_in(other, name="Златар"))
        firm = data["task"]["outside_firm"]
        self.assertNotEqual(firm["id"], self.firm.pk)
        self.assertEqual((firm["phone"], firm["note"]), ("", ""))
        self.assertNotIn("тайна", str(self.listed()))

    def test_a_shared_task_of_the_owner_does_not_reuse_the_private_record(self):
        self.login(self.groom)
        other = self.add("Подарък", category="gifts")
        data = self.ok(self.type_in(other, name="Златар"))
        self.assertNotEqual(data["task"]["outside_firm"]["id"], self.firm.pk)
        self.assertEqual(data["task"]["outside_firm"]["note"], "")

    def test_the_row_follows_the_task_when_it_is_shown_and_hidden(self):
        self.login(self.groom)
        self.ok(self.client.patch(self.task_url(self.secret.pk), {"is_private": False}))
        self.assertEqual(self.seen_by(self.bride)[1], "1100.00")
        self.login(self.groom)
        self.ok(self.client.patch(self.task_url(self.secret.pk), {"is_private": True}))
        self.assertEqual(self.seen_by(self.bride)[1], "800.00")

    def test_the_old_secret_title_is_not_shown_with_the_row(self):
        renamed = {"title": "Украса"}
        shown = {"is_private": False}
        hidden = {"title": "Изненада", "is_private": True}
        for steps in (({**renamed, **shown},), (renamed, shown)):
            with self.subTest(patches=len(steps)):
                self.login(self.groom)
                self.ok(self.client.patch(self.task_url(self.secret.pk), hidden, format="json"))
                for data in steps:
                    self.ok(self.client.patch(self.task_url(self.secret.pk), data, format="json"))
                self.assertEqual(self.seen_by(self.bride)[0], {"Украса", "Фотограф"})

    def test_the_row_stays_private_when_the_task_is_deleted(self):
        self.login(self.groom)
        self.assertEqual(self.client.delete(self.task_url(self.secret.pk)).status_code, 204)
        self.line.refresh_from_db()
        self.assertEqual((self.line.task_id, self.line.private_of), (None, "groom"))
        self.assertEqual(self.seen_by(self.bride), ({"Фотограф"}, "800.00", "80.00"))
        self.assertEqual(self.seen_by(self.groom)[1], "1100.00")

    def test_a_helper_and_a_stranger_get_no_budget(self):
        self.login(self.helpers[MemberPreset.KUM])
        self.assertEqual(self.client.get(self.url("budget/")).status_code, 403)
        self.login(self.stranger)
        self.assertEqual(self.client.get(self.url("budget/")).status_code, 404)

    def test_the_team_does_not_see_the_private_row(self):
        boss = User.objects.create_superuser(email="boss@example.com", password="x")
        self.client.force_authenticate(None)
        self.client.force_login(boss)
        page = self.client.get("/admin/budget/budgetline/")
        self.assertContains(page, "Фотограф")
        self.assertNotContains(page, "Изненада")
        shared = BudgetLine.objects.get(task=self.shared)
        for pk, status in ((shared.pk, 200), (self.line.pk, 302)):
            response = self.client.get(f"/admin/budget/budgetline/{pk}/change/")
            self.assertEqual(response.status_code, status)
            # Списъкът със задачи не бива да е сред полетата: в него са и скритите.
            self.assertNotIn("Изненада", response.content.decode())


class SuggestedFirmTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.weddings = [
            Wedding.objects.create(
                owner=make_user(f"dvoika{number}@example.com", first_name="Мария"),
                title=f"Сватбата на Мария {number}",
            )
            for number in range(3)
        ]

    def add(self, number, name, category="photo", place="София", **extra):
        wedding = self.weddings[number]
        return OutsideFirm.objects.create(
            wedding=wedding,
            name=name,
            category=category,
            city=place,
            created_by=wedding.owner,
            **extra,
        )

    def test_one_line_per_firm_with_the_number_of_weddings(self):
        self.add(0, "Снимки Ники", phone="0888", note="лично", website="https://example.com")
        self.add(0, "снимки  ники")
        self.add(1, "СНИМКИ НИКИ", place="софия")
        self.add(2, "Снимки Ники", place="Пловдив")
        self.add(2, "Златар", category="")
        found = [dataclasses.astuple(firm) for firm in outside_firms.suggested()]
        self.assertEqual(
            found,
            [
                ("Снимки Ники", "photo", "София", 2),
                ("Златар", "", "София", 1),
                ("Снимки Ники", "photo", "Пловдив", 1),
            ],
        )

    def test_nothing_about_the_couple_comes_out(self):
        self.add(0, "Снимки Ники", phone="0888", note="лично", website="https://example.com")
        (firm,) = outside_firms.suggested()
        self.assertEqual(
            [field.name for field in dataclasses.fields(firm)],
            ["name", "category", "city", "weddings"],
        )
        self.assertEqual(set(vars(firm)), {"name", "category", "city", "weddings"})
        for secret in ("Мария", "dvoika", "0888", "лично", "example.com"):
            self.assertNotIn(secret, repr(firm))


class DemoAgreementTests(APITestCase):
    """Пробният профил само гледа — по една проба за всеки нов адрес."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("proba@svatbatami.example")
        cls.wedding = Wedding.objects.create(
            owner=cls.couple, title="Пробна", city=City.objects.get(slug="sofia")
        )
        cls.task = Task.objects.create(wedding=cls.wedding, title="Фотограф", category="photo")
        cls.firm = make_business(make_user("firma@example.com"), "Студио", ServiceCategory.PHOTO)

    def setUp(self):
        token = RefreshToken.for_user(self.couple)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        self.base = f"/api/weddings/{self.wedding.pk}/tasks/{self.task.pk}/"

    def refused(self, path, data):
        response = self.client.post(self.base + path, data, format="json")
        self.assertEqual((response.status_code, response.json()["code"]), (403, "demo_read_only"))
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "todo")
        self.assertFalse(BudgetLine.objects.exists())
        self.assertFalse(OutsideFirm.objects.exists())

    def test_agreed_address(self):
        self.refused("agreed/", {"business": self.firm.pk})

    def test_outside_firm_address(self):
        self.refused("outside-firm/", {"name": "X"})
