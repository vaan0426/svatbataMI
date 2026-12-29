"""Сватба с „от – до“ и с неизбрана дата: полетата, проверките, сроковете и кой какво научава."""

import json
from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest import mock

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts import demo
from apps.accounts.models import AccountKind, User
from apps.accounts.testing import make_user
from apps.core.models import Setting
from apps.directory.models import ServiceCategory
from apps.directory.testing import city, make_business
from apps.guests.models import Guest
from apps.inquiries.models import Inquiry, InquiryRecipient
from apps.plans.models import Entitlement
from apps.plans.testing import switch_on

from .models import MemberPreset, TaskStatus, Wedding, WeddingMember
from .programme import known_date
from .ready_sets import apply_ready_set
from .services import budget_range, guest_range, wedding_point
from .when import season_days, when_of

TODAY = date(2027, 3, 10)
KEY = "proben-klyuch-za-sayta-0123456789abcdef"


def at_today(testcase):
    """Часовникът на пробата: обяд на TODAY."""
    noon = datetime(TODAY.year, TODAY.month, TODAY.day, 10, tzinfo=dt_timezone.utc)
    patcher = mock.patch.object(timezone, "now", return_value=noon)
    patcher.start()
    testcase.addCleanup(patcher.stop)


DATES = {"date_form": "dates", "date_choices": ["2027-06-19", "2027-06-12", "2027-06-26"]}
PERIOD = {"date_form": "period", "date_from": "2027-05-01", "date_to": "2027-06-30"}
SEASONS = {"date_form": "seasons", "date_choices": ["2027-autumn", "2027-summer"]}
MONTH = {"date": "2027-06-01", "date_month_only": True}
EXACT = {"date": "2027-06-12"}
UNKNOWN = {"date": None, "date_form": ""}
FORMS = {
    "exact": EXACT,
    "month": MONTH,
    "dates": DATES,
    "period": PERIOD,
    "seasons": SEASONS,
    "unknown": UNKNOWN,
}
# Какво остава записано след всяка форма: (date, month_only, form, choices, from, to).
STORED = {
    "exact": (date(2027, 6, 12), False, "", [], None, None),
    "month": (date(2027, 6, 30), True, "", [], None, None),
    "dates": (
        None,
        False,
        "dates",
        ["2027-06-12", "2027-06-19", "2027-06-26"],
        date(2027, 6, 12),
        date(2027, 6, 26),
    ),
    "period": (None, False, "period", [], date(2027, 5, 1), date(2027, 6, 30)),
    "seasons": (
        None,
        False,
        "seasons",
        ["2027-summer", "2027-autumn"],
        date(2027, 6, 1),
        date(2027, 11, 30),
    ),
    "unknown": (None, False, "", [], None, None),
}


def stored(wedding):
    wedding.refresh_from_db()
    return (
        wedding.date,
        wedding.date_month_only,
        wedding.date_form,
        wedding.date_choices,
        wedding.date_from,
        wedding.date_to,
    )


class SeasonTests(TestCase):
    def test_every_season_has_its_days(self):
        self.assertEqual(season_days("2027-spring"), (date(2027, 3, 1), date(2027, 5, 31)))
        self.assertEqual(season_days("2027-summer"), (date(2027, 6, 1), date(2027, 8, 31)))
        self.assertEqual(season_days("2027-autumn"), (date(2027, 9, 1), date(2027, 11, 30)))

    def test_winter_goes_over_new_year_and_knows_leap_years(self):
        self.assertEqual(season_days("2027-winter"), (date(2027, 12, 1), date(2028, 2, 29)))
        self.assertEqual(season_days("2028-winter"), (date(2028, 12, 1), date(2029, 2, 28)))

    def test_anything_else_is_not_a_season(self):
        for code in ("2027", "2027-март", "summer", "0001-summer", "2027-summer ", "9999-winter"):
            with self.subTest(code=code):
                self.assertIsNone(season_days(code))


class WhenCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")
        cls.partner = make_user("ivan@example.com")
        cls.kum = make_user("kum@example.com")
        cls.stranger = make_user("drug@example.com")
        cls.wedding = Wedding.objects.create(
            owner=cls.couple, title="Мария и Иван", city=city(), expected_guests=120
        )
        for user, preset in ((cls.partner, MemberPreset.PARTNER), (cls.kum, MemberPreset.KUM)):
            WeddingMember.objects.create(wedding=cls.wedding, user=user, preset=preset)
        cls.url = f"/api/weddings/{cls.wedding.pk}/"

    def setUp(self):
        at_today(self)
        self.login(self.couple)

    def login(self, user):
        self.client.force_authenticate(user)

    def patch(self, **data):
        return self.client.patch(self.url, data, format="json")

    def saved(self, **data):
        response = self.patch(**data)
        self.assertEqual(response.status_code, 200, response.data)
        return response

    def refused(self, field, **data):
        before = stored(self.wedding)
        response = self.patch(**data)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn(field, response.data["fields"] if "fields" in response.data else response.data)
        self.assertEqual(stored(self.wedding), before)
        return response


class EveryFormTests(WhenCase):
    def test_each_form_is_kept_through_patch(self):
        for name, data in FORMS.items():
            with self.subTest(form=name):
                response = self.saved(**data)
                self.assertEqual(stored(self.wedding), STORED[name])
                self.assertEqual(when_of(self.wedding).form, name)
                self.assertEqual(response.data["date_form"], STORED[name][2])
                self.assertEqual(response.data["date_choices"], STORED[name][3])

    def test_each_form_is_kept_through_post(self):
        for name, data in FORMS.items():
            with self.subTest(form=name):
                user = make_user(f"{name}@example.com")
                self.login(user)
                response = self.client.post(
                    "/api/weddings/", {"title": name, **data}, format="json"
                )
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(stored(Wedding.objects.get(owner=user)), STORED[name])

    def test_switching_between_any_two_forms_leaves_nothing_of_the_old_one(self):
        for first, second in ((a, b) for a in FORMS for b in FORMS if a != b):
            with self.subTest(first=first, second=second):
                self.saved(**FORMS[first])
                self.saved(**FORMS[second])
                self.assertEqual(stored(self.wedding), STORED[second])

    def test_day_is_given_only_when_it_is_really_chosen(self):
        for name, data in FORMS.items():
            with self.subTest(form=name):
                self.saved(**data)
                self.wedding.refresh_from_db()
                day = date(2027, 6, 12) if name == "exact" else None
                self.assertEqual(when_of(self.wedding).day, day)
        self.saved(**MONTH)
        self.wedding.refresh_from_db()
        month = when_of(self.wedding)
        self.assertEqual((month.first, month.last), (date(2027, 6, 1), date(2027, 6, 30)))

    def test_an_explicit_date_alone_clears_the_possible_days(self):
        self.saved(**DATES)
        self.saved(date="2027-06-19")
        self.assertEqual(stored(self.wedding)[0], date(2027, 6, 19))
        self.assertEqual(stored(self.wedding)[2:], ("", [], None, None))

    def test_a_change_of_something_else_keeps_the_possible_days(self):
        self.saved(**SEASONS)
        self.saved(title="Друго", expected_guests=90)
        self.assertEqual(stored(self.wedding), STORED["seasons"])

    def test_the_partner_changes_everything_too(self):
        self.login(self.partner)
        self.saved(**PERIOD, guests_from=80, budget_from="9000", budget_total="12000")
        self.assertEqual(stored(self.wedding), STORED["period"])


class RefusedTests(WhenCase):
    def test_one_day_is_asked_to_be_sent_as_an_exact_date(self):
        response = self.refused(
            "date_choices", date_form="dates", date_choices=["2027-06-12", "2027-06-12"]
        )
        self.assertNotIn("2027", str(response.data))

    def test_more_days_than_the_setting_allows(self):
        six = [f"2027-06-{day}" for day in range(11, 17)]
        self.refused("date_choices", date_form="dates", date_choices=six)
        setting = Setting.objects.get(key="wedding_date_choices_max")
        setting.value_int = 6
        setting.save()
        self.saved(date_form="dates", date_choices=six)
        self.assertEqual(self.client.get(self.url).data["date_choices_max"], 6)

    def test_past_days_and_broken_days(self):
        for choices in (
            ["2027-03-09", "2027-06-12"],
            ["2027-02-30", "2027-06-12"],
            ["20270612", "2027-06-19"],
            ["утре", "2027-06-19"],
        ):
            with self.subTest(choices=choices):
                self.refused("date_choices", date_form="dates", date_choices=choices)

    def test_periods_upside_down_past_or_without_an_end(self):
        self.refused("date_to", date_form="period", date_from="2027-06-30", date_to="2027-05-01")
        self.refused("date_to", date_form="period", date_from="2027-06-30", date_to="2027-06-30")
        self.refused("date_from", date_form="period", date_from="2027-03-01", date_to="2027-06-30")
        self.refused("date_to", date_form="period", date_from="2027-05-01")
        self.refused("date_from", date_form="period", date_to="2027-05-01")

    def test_unknown_past_or_too_many_seasons(self):
        five = [f"2027-{name}" for name in ("spring", "summer", "autumn", "winter")]
        for choices in ([], ["2027-monsoon"], ["2026-summer"], [*five, "2028-spring"]):
            with self.subTest(choices=choices):
                self.refused("date_choices", date_form="seasons", date_choices=choices)
        # Започналият сезон още става: не е минал.
        self.saved(date_form="seasons", date_choices=["2027-spring"])

    def test_the_form_and_the_date_never_come_together(self):
        self.refused("date", date="2027-06-12", **DATES)
        self.saved(**DATES)
        self.refused("date", date="2027-06-12", date_form="dates")
        self.refused("date_form", date_form="weeks")

    def test_days_without_saying_what_they_are(self):
        self.refused("date_form", date_choices=["2027-06-12", "2027-06-19"])

    def test_passed_days_do_not_stop_a_change_of_the_name(self):
        self.saved(**DATES)
        later = datetime(2027, 6, 15, 10, tzinfo=dt_timezone.utc)
        with mock.patch.object(timezone, "now", return_value=later):
            self.saved(title="Ново", **self.sent_again())
            # Но нов минал ден не се приема.
            self.refused(
                "date_choices", date_form="dates", date_choices=["2027-06-13", "2027-06-19"]
            )

    def sent_again(self):
        """Както формата праща непроменените дни."""
        return {"date_form": "dates", "date_choices": STORED["dates"][3]}

    def test_guests_from_to(self):
        self.refused("guests_from", guests_from=130)
        self.refused("guests_from", guests_from=0)
        self.saved(guests_from=80)
        self.refused("expected_guests", expected_guests=50)
        self.refused("expected_guests", expected_guests=0)
        self.saved(guests_from=None, expected_guests=50)

    def test_budget_from_to(self):
        self.refused("budget_from", budget_from="1000")
        self.refused("budget_from", budget_from="-1", budget_total="5000")
        self.saved(budget_total="5000")
        self.refused("budget_from", budget_from="5001")
        self.saved(budget_from="4000")
        self.refused("budget_total", budget_total="3999")
        self.refused("budget_total", budget_total=None)
        self.saved(budget_from=None, budget_total=None)

    def test_the_database_keeps_the_two_apart_and_the_ends_in_order(self):
        rows = Wedding.objects.filter(pk=self.wedding.pk)
        ends = {"date_from": date(2027, 6, 1), "date_to": date(2027, 6, 30)}
        broken = (
            {"date": date(2027, 6, 1), "date_form": "period", **ends},
            {"date_form": "period"},
            {"date_from": date(2027, 6, 1)},
            {"date_form": "period", "date_from": date(2027, 7, 1), "date_to": date(2027, 6, 1)},
        )
        for changes in broken:
            with self.subTest(changes=changes):
                with self.assertRaises(IntegrityError), transaction.atomic():
                    rows.update(**changes)

    def test_saving_one_of_the_fields_writes_the_others_with_it(self):
        self.saved(**DATES)
        wedding = Wedding.objects.get(pk=self.wedding.pk)
        wedding.date = date(2027, 6, 19)
        wedding.save(update_fields=["date", "updated_at"])
        self.assertEqual(stored(wedding), (date(2027, 6, 19), False, "", [], None, None))


class PassedMonthTests(WhenCase):
    """Нов минал месец не се приема: една сбъркана година прави сватбата „минала“."""

    def month(self, day):
        return {"date": day, "date_month_only": True}

    def test_a_passed_month_cannot_be_chosen(self):
        for start in (UNKNOWN, EXACT, DATES):
            self.saved(**start)
            for day in ("2027-02-01", "2026-03-31"):
                with self.subTest(start=start, day=day):
                    self.refused("date", **self.month(day))

    def test_the_current_month_is_not_passed(self):
        response = self.saved(**self.month("2027-03-01"))
        self.assertEqual(response.data["date"], "2027-03-31")

    def test_a_new_wedding_cannot_start_with_a_passed_month(self):
        self.login(self.stranger)
        data = {"title": "Нова", **self.month("2027-02-01")}
        response = self.client.post("/api/weddings/", data, format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(Wedding.objects.filter(owner=self.stranger).exists())

    def test_the_kept_month_does_not_stop_other_changes_once_it_passes(self):
        self.saved(**MONTH)
        later = datetime(2027, 7, 15, 10, tzinfo=dt_timezone.utc)
        with mock.patch.object(timezone, "now", return_value=later):
            # Както формата праща непроменения месец, и без него.
            self.saved(title="Ново", **self.month("2027-06-30"))
            self.saved(title="Друго")
            self.refused("date", **self.month("2027-05-31"))
            # Денят, в който са се оженили, може да се запише.
            self.saved(date="2027-06-19")


class DeadlineTests(WhenCase):
    def setUp(self):
        super().setUp()
        apply_ready_set(self.wedding, "both")

    def due(self, key="common.venue"):
        row = self.wedding.tasks.get(template_key=key)
        return row.due_date, row.date_is_approximate

    def expected(self, anchor, key="common.venue"):
        from .models import TaskTemplate

        template = TaskTemplate.objects.get(country="BG", key=key)
        return anchor + timedelta(days=template.days_after - template.days_before)

    def test_from_the_earliest_possible_day_and_marked_approximate(self):
        earliest = {
            "dates": date(2027, 6, 12),
            "period": date(2027, 5, 1),
            "seasons": date(2027, 6, 1),
        }
        for name, anchor in earliest.items():
            with self.subTest(form=name):
                self.saved(**FORMS[name])
                self.assertEqual(self.due(), (self.expected(anchor), True))

    def test_the_month_still_counts_from_its_last_day(self):
        self.saved(**MONTH)
        self.assertEqual(self.due(), (self.expected(date(2027, 6, 30)), True))

    def test_nothing_said_means_no_deadlines(self):
        self.saved(**DATES)
        self.saved(**UNKNOWN)
        self.assertEqual(self.due(), (None, False))

    def test_a_ready_set_added_later_counts_the_same_way(self):
        wedding = Wedding.objects.create(
            owner=self.stranger, title="Друга", date_form="seasons", date_choices=["2028-summer"]
        )
        apply_ready_set(wedding, "both")
        row = wedding.tasks.get(template_key="common.venue")
        self.assertEqual(
            (row.due_date, row.date_is_approximate), (self.expected(date(2028, 6, 1)), True)
        )

    def test_choosing_one_date_moves_only_the_open_ready_rows(self):
        self.saved(**PERIOD)
        manual = self.wedding.tasks.get(template_key="common.dj")
        manual.due_date, manual.date_is_manual = date(2027, 4, 1), True
        manual.date_is_approximate = False
        manual.save()
        done = self.wedding.tasks.get(template_key="common.photo")
        done.status = TaskStatus.DONE
        done.save(update_fields=["status", "updated_at"])
        done_due = done.due_date
        self.saved(date="2027-06-19", date_form="", date_month_only=False)
        self.assertEqual(self.due(), (self.expected(date(2027, 6, 19)), False))
        self.assertEqual(self.due("common.dj")[0], date(2027, 4, 1))
        self.assertEqual(self.due("common.photo")[0], done_due)
        self.assertFalse(self.wedding.tasks.filter(date_is_approximate=True, status="todo"))


class ReaderTests(WhenCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.owner = make_user("foto@example.com", account_kind=AccountKind.BUSINESS)
        cls.firm = make_business(cls.owner, "Студио", ServiceCategory.PHOTO)

    def send(self, **body):
        body = {"category": "photo", "message": "Здравейте", "businesses": [self.firm.pk], **body}
        response = self.client.post(f"{self.url}inquiries/", body, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response

    def test_only_a_chosen_day_goes_with_an_inquiry(self):
        for name, data in FORMS.items():
            with self.subTest(form=name):
                self.saved(**data)
                sent = self.send()
                expected = "2027-06-12" if name == "exact" else None
                self.assertEqual(sent.data["event_date"], expected)
                self.assertEqual(sent.data["guests_count"], 120)
                Inquiry.objects.all().delete()

    def test_the_firm_learns_nothing_new(self):
        self.saved(**SEASONS, guests_from=81, budget_from="7001", budget_total="9002")
        self.send()
        row = InquiryRecipient.objects.get()
        self.login(self.owner)
        base = f"/api/businesses/{self.firm.pk}/inquiries/"
        for url in (base, f"{base}{row.pk}/"):
            with self.subTest(url=url):
                text = json.dumps(self.client.get(url).data, default=str, ensure_ascii=False)
                for secret in ("7001", "9002", "seasons", "summer", "2027-06", "guests_from"):
                    self.assertNotIn(secret, text)

    def test_task_search_and_programme_have_no_day(self):
        apply_ready_set(self.wedding, "both")
        for name in ("month", "dates", "period", "seasons"):
            with self.subTest(form=name):
                self.saved(**FORMS[name])
                self.wedding.refresh_from_db()
                if name != "month":
                    self.assertIsNone(self.wedding.date)
                self.assertIsNone(known_date(self.wedding))
                task = self.wedding.tasks.get(template_key="common.photo")
                data = self.client.get(f"{self.url}tasks/{task.pk}/").data
                self.assertIsNone(data["search"]["date"])

    def test_a_package_cannot_be_switched_on_without_one_date(self):
        from django.core.exceptions import ValidationError

        self.saved(**DATES)
        self.wedding.refresh_from_db()
        with self.assertRaises(ValidationError):
            switch_on("wedding_package", wedding=self.wedding)
        self.assertFalse(Entitlement.objects.exists())

    def test_a_paid_wedding_refuses_to_go_back_to_possible_days(self):
        self.saved(**EXACT)
        self.wedding.refresh_from_db()
        switch_on(
            "wedding_package", wedding=self.wedding, starts_at=timezone.now() - timedelta(days=1)
        )
        for data in (DATES, PERIOD, SEASONS, UNKNOWN):
            with self.subTest(form=data):
                self.refused("date", **data)


class RightsTests(WhenCase):
    def setUp(self):
        super().setUp()
        self.saved(**PERIOD, guests_from=80, budget_from="9000", budget_total="12000")

    def test_the_helper_sees_when_and_how_many_but_no_budget(self):
        self.login(self.kum)
        data = self.client.get(self.url).data
        self.assertEqual((data["date_from"], data["guests_from"]), ("2027-05-01", 80))
        for name in ("budget_from", "budget_total"):
            self.assertNotIn(name, data)
        self.assertEqual(self.client.get(f"{self.url}budget/").status_code, 403)
        self.assertEqual(self.patch(**DATES).status_code, 403)

    def test_the_couple_sees_the_budget_range(self):
        self.login(self.partner)
        self.assertEqual(self.client.get(self.url).data["budget_from"], "9000.00")
        summary = self.client.get(f"{self.url}budget/").data
        self.assertEqual(
            (summary["budget_from"], summary["budget_total"], summary["guest_count"]),
            ("9000.00", "12000.00", 120),
        )

    def test_a_stranger_finds_nothing(self):
        self.login(self.stranger)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.patch(**DATES).status_code, 404)

    def test_the_list_asks_as_many_questions_for_three_weddings_as_for_one(self):
        def count():
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get("/api/weddings/").status_code, 200)
            return len(queries)

        self.client.get("/api/weddings/")
        one = count()
        for letter in ("a", "b"):
            other = Wedding.objects.create(
                owner=make_user(f"{letter}@example.com"),
                title=letter,
                date_form="seasons",
                date_choices=["2027-summer"],
            )
            WeddingMember.objects.create(
                wedding=other, user=self.couple, preset=MemberPreset.PARTNER
            )
        # Правата се питат по веднъж за всяка сватба, както досега; за новите полета — нищо.
        self.assertEqual(count() - one, 2)


class FunctionTests(TestCase):
    def setUp(self):
        self.owner = make_user("maria@example.com")
        self.wedding = Wedding.objects.create(owner=self.owner, title="Наша")

    def test_guest_range_takes_the_upper_number_from_the_one_rule(self):
        self.assertEqual(guest_range(self.wedding), (None, 0))
        self.wedding.expected_guests, self.wedding.guests_from = 2, 1
        self.wedding.save()
        for name in ("а", "б", "в"):
            Guest.objects.create(wedding=self.wedding, full_name=name)
        self.assertEqual(guest_range(self.wedding), (1, 3))

    def test_budget_range(self):
        self.assertEqual(budget_range(self.wedding), (None, None))
        self.wedding.budget_from, self.wedding.budget_total = Decimal("1"), Decimal("2")
        self.assertEqual(budget_range(self.wedding), (Decimal("1"), Decimal("2")))

    def test_the_point_of_the_wedding_goes_restaurant_then_own_then_town(self):
        self.assertIsNone(wedding_point(self.wedding))
        town = city()
        self.wedding.city = town
        self.assertEqual(wedding_point(self.wedding), (town.latitude, town.longitude, "city"))
        self.wedding.latitude, self.wedding.longitude = 42.0, 23.0
        self.assertEqual(wedding_point(self.wedding), (42.0, 23.0, "wedding"))
        venue = make_business(
            make_user("zala@example.com", account_kind=AccountKind.BUSINESS),
            "Зала",
            latitude=43.0,
            longitude=25.0,
        )
        self.wedding.venue = venue
        self.assertEqual(wedding_point(self.wedding), (43.0, 25.0, "venue"))
        venue.latitude = venue.longitude = None
        self.assertEqual(wedding_point(self.wedding), (42.0, 23.0, "wedding"))


class SampleWeddingTests(TestCase):
    """Пробната двойка: датата остава точна, долните числа са добавени."""

    def sample(self):
        return Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)

    def test_the_sample_wedding_has_from_to_and_an_exact_date(self):
        demo.seed()
        wedding = self.sample()
        self.assertEqual(
            (wedding.guests_from, wedding.expected_guests, wedding.budget_from),
            (100, 120, Decimal("15000.00")),
        )
        self.assertEqual((when_of(wedding).form, wedding.date_form), ("exact", ""))

    def test_an_older_sample_wedding_gets_them_and_a_changed_one_does_not(self):
        demo.seed()
        Wedding.objects.update(guests_from=None, budget_from=None)
        demo.seed()
        self.assertEqual(self.sample().guests_from, 100)
        Wedding.objects.update(guests_from=None, budget_from=None, expected_guests=50)
        demo.seed()
        self.assertIsNone(self.sample().guests_from)

    def test_the_trial_couple_only_looks(self):
        with override_settings(DEMO_DATA=True, FRONTEND_PROXY_KEY=KEY):
            demo.seed()
            access = self.client.post("/api/auth/demo-token/", HTTP_X_FRONTEND_KEY=KEY).json()
            client = APIClient()
            client.credentials(HTTP_AUTHORIZATION=f"Bearer {access['access']}")
            wedding = self.sample()
            for data in (PERIOD, UNKNOWN, {"guests_from": 1}, {"budget_from": "1"}):
                response = client.patch(f"/api/weddings/{wedding.pk}/", data, format="json")
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(stored(wedding)[2], "")

    def test_removing_the_sample_data_removes_it_all(self):
        demo.seed()
        demo.remove()
        self.assertFalse(Wedding.objects.exists())
        self.assertFalse(User.objects.filter(email=demo.DEMO_COUPLE_EMAIL).exists())


class OldWeddingsMigrationTests(TransactionTestCase):
    """Заварените сватби остават каквито бяха: само с празни нови полета."""

    BEFORE = [("weddings", "0012_programme")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_old_weddings_keep_their_values(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        owner = old.get_model("accounts", "User").objects.create(email="maria@example.com")
        OldWedding = old.get_model("weddings", "Wedding")
        rows = [
            {"title": "С дата", "date": date(2028, 6, 10)},
            {"title": "С месец", "date": date(2028, 6, 30), "date_month_only": True},
            {"title": "Без нищо"},
        ]
        for row in rows:
            OldWedding.objects.create(
                owner=owner, expected_guests=80, budget_total=Decimal("9000"), **row
            )

        self.to_latest()

        kept = list(
            Wedding.objects.order_by("id").values_list(
                "title",
                "date",
                "date_month_only",
                "expected_guests",
                "budget_total",
                "date_form",
                "date_choices",
                "date_from",
                "date_to",
                "guests_from",
                "budget_from",
            )
        )
        empty = ("", [], None, None, None, None)
        self.assertEqual(
            kept,
            [
                ("С дата", date(2028, 6, 10), False, 80, Decimal("9000"), *empty),
                ("С месец", date(2028, 6, 30), True, 80, Decimal("9000"), *empty),
                ("Без нищо", None, False, 80, Decimal("9000"), *empty),
            ],
        )
