"""Проби за заетите дни: отбелязване, бележка, период, освобождаване, граници,
търсенето по свободна дата и това, че бележката не излиза никъде другаде. Кой
може да ги пипа е в tests_owner_page.py."""

import datetime
from unittest import mock

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from . import owner_page
from .models import Business, BusyDate, ServiceCategory
from .tests_owner_page import OwnerData, setting

NOTE = "Частно тържество за Петрови"
DAY = datetime.timedelta(days=1)
# „Сега“ в пробите с календар: в София вече е 1 януари, по UTC още е 31 декември.
NOW = datetime.datetime(2026, 12, 31, 23, 0, tzinfo=datetime.UTC)
TODAY = datetime.date(2027, 1, 1)


class BusyData(OwnerData):
    def setUp(self):
        self.login(self.owner)
        clock = mock.patch.object(owner_page.timezone, "now", return_value=NOW)
        clock.start()
        self.addCleanup(clock.stop)

    def mark(self, **body):
        return self.client.post(self.url("busy-dates/"), body, format="json")

    def one(self, method: str, day, **body):
        url = self.url(f"busy-dates/{day}/")
        return getattr(self.client, method)(url, body, format="json")

    def window(self, **params):
        return self.client.get(self.url("busy-dates/"), params)

    def rows(self):
        busy = BusyDate.objects.filter(business=self.firm).order_by("date")
        return [(row.date.isoformat(), row.note) for row in busy]


class BusyDateTests(BusyData):
    def test_today_is_that_of_the_country_of_the_firm(self):
        body = self.window().json()
        self.assertEqual(
            body, {"today": "2027-01-01", "last_day": "2030-01-01", "dates": []}
        )
        self.assertLess(timezone.localdate(NOW), TODAY)

    def test_one_day_and_a_range(self):
        response = self.mark(date_from="2027-06-12", note=NOTE)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {"added": 1, "already": 0})
        response = self.mark(date_from="2027-06-11", date_to="2027-06-13", note="Ремонт")
        self.assertEqual(response.json(), {"added": 2, "already": 1})
        # Вече заетият ден пази бележката си.
        self.assertEqual(
            self.rows(),
            [("2027-06-11", "Ремонт"), ("2027-06-12", NOTE), ("2027-06-13", "Ремонт")],
        )

    def test_today_and_the_last_day_can_be_marked(self):
        self.assertEqual(self.mark(date_from="2027-01-01").status_code, 200)
        self.assertEqual(self.mark(date_from="2030-01-01").status_code, 200)

    def test_wrong_periods_are_refused_on_their_field(self):
        cases = (
            ({"date_from": "2026-12-31"}, "date_from"),
            ({"date_from": "2030-01-02"}, "date_from"),
            ({"date_from": "2029-12-31", "date_to": "2030-01-02"}, "date_to"),
            ({"date_from": "2027-05-02", "date_to": "2027-05-01"}, "date_to"),
            ({"date_from": "2027-02-30"}, "date_from"),
            ({"date_from": "утре"}, "date_from"),
            ({}, "date_from"),
            ({"date_from": "2027-05-02", "note": "я" * 161}, "note"),
        )
        for body, field in cases:
            with self.subTest(body=str(body)[:60]):
                response = self.mark(**body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {field})
        self.assertEqual(self.rows(), [])

    def test_how_far_ahead_is_a_setting(self):
        setting("busy_dates_months_ahead", 2)
        self.assertEqual(self.window().json()["last_day"], "2027-03-01")
        self.assertEqual(self.mark(date_from="2027-03-01").status_code, 200)
        self.assertEqual(self.mark(date_from="2027-03-02").status_code, 400)

    def test_the_end_of_a_shorter_month(self):
        later = owner_page._months_later
        self.assertEqual(later(datetime.date(2027, 1, 31), 1), datetime.date(2027, 2, 28))
        self.assertEqual(later(datetime.date(2028, 2, 29), 12), datetime.date(2029, 2, 28))
        self.assertEqual(later(datetime.date(2026, 12, 29), 36), datetime.date(2029, 12, 29))

    def test_mark_change_the_note_and_free_one_day(self):
        response = self.one("put", "2027-06-12")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {"date": "2027-06-12", "note": ""})
        self.assertEqual(self.one("put", "2027-06-12", note=NOTE).json()["note"], NOTE)
        # Без бележка в заявката тя остава; празна я изчиства.
        self.assertEqual(self.one("put", "2027-06-12").json()["note"], NOTE)
        self.assertEqual(self.rows(), [("2027-06-12", NOTE)])
        self.assertEqual(self.one("put", "2027-06-12", note="").json()["note"], "")
        self.assertEqual(self.one("delete", "2027-06-12").status_code, 204)
        self.assertEqual(self.one("delete", "2027-06-12").status_code, 204)
        self.assertEqual(self.rows(), [])

    def test_a_past_or_too_far_day_cannot_be_marked(self):
        for day in ("2026-12-31", "2030-01-02"):
            with self.subTest(day=day):
                response = self.one("put", day)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.json()), {"date"})
        self.assertEqual(self.rows(), [])

    def test_what_is_not_a_date_is_no_address(self):
        for day in ("2027-02-30", "20270212", "tomorrow", "1", "2027-6-1"):
            for method in ("put", "delete"):
                with self.subTest(day=day, method=method):
                    self.assertEqual(self.one(method, day).status_code, 404)

    def test_the_window(self):
        for day in ("2027-01-31", "2027-02-01", "2027-02-28", "2027-03-01"):
            self.mark(date_from=day)

        def shown(**params):
            return [row["date"] for row in self.window(**params).json()["dates"]]

        # Без нищо — текущият месец.
        self.assertEqual(shown(), ["2027-01-31"])
        self.assertEqual(shown(**{"from": "2027-02-01"}), ["2027-02-01", "2027-02-28"])
        self.assertEqual(shown(to="2027-02-01"), ["2027-02-01"])
        self.assertEqual(
            shown(**{"from": "2027-01-31", "to": "2027-03-01"}),
            ["2027-01-31", "2027-02-01", "2027-02-28", "2027-03-01"],
        )

    def test_a_wrong_window_is_refused(self):
        cases = (
            ({"from": "2027-02-02", "to": "2027-02-01"}, "to"),
            # 401 дни.
            ({"from": "2027-01-01", "to": "2028-02-05"}, "to"),
            ({"from": "вчера"}, "from"),
            ({"to": "2027-13-01"}, "to"),
        )
        for params, field in cases:
            with self.subTest(params=params):
                response = self.window(**params)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {field})
        widest = self.window(**{"from": "2027-01-01", "to": "2028-02-04"})
        self.assertEqual(widest.status_code, 200)

    def test_busy_days_are_for_every_kind_of_firm(self):
        for number, kind in enumerate(ServiceCategory.values):
            with self.subTest(kind=kind):
                Business.objects.filter(pk=self.firm.pk).update(category=kind)
                day = (TODAY + number * DAY).isoformat()
                self.assertEqual(self.one("put", day).status_code, 200)

    def test_search_and_map_leave_out_a_busy_firm_and_bring_it_back(self):
        def found(path: str) -> bool:
            answer = self.client.get(path, {"free_on": "2027-06-12", "city": "sofia"}).json()
            rows = answer["results"] if "results" in answer else answer["firms"]
            return self.firm.pk in [row["id"] for row in rows]

        for path in ("/api/businesses/", "/api/businesses/map/"):
            with self.subTest(path=path):
                self.one("delete", "2027-06-12")
                self.assertTrue(found(path))
                self.one("put", "2027-06-12")
                self.assertFalse(found(path))

    def test_the_note_is_in_no_other_answer(self):
        self.mark(date_from="2027-06-12", note=NOTE)
        self.assertIn(NOTE, self.window(**{"from": "2027-06-01"}).content.decode())
        self.client.force_authenticate(None)
        public = (
            "/api/businesses/",
            "/api/businesses/map/",
            f"/api/businesses/{self.firm.pk}/",
            "/api/businesses/?free_on=2027-06-13",
        )
        for path in public:
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertNotIn("Петрови", response.content.decode())
        self.login(self.other_owner)
        self.assertEqual(self.window().status_code, 404)

    def test_the_days_are_read_and_marked_under_the_lock(self):
        lock = owner_page.lock_firm

        def after_another_request(user, business_id):
            BusyDate.objects.create(
                business=self.firm, date=datetime.date(2027, 6, 12), note="Първа"
            )
            return lock(user, business_id)

        with mock.patch.object(owner_page, "lock_firm", side_effect=after_another_request):
            response = self.mark(date_from="2027-06-12", date_to="2027-06-13", note="Втора")
        self.assertEqual(response.json(), {"added": 1, "already": 1})
        self.assertEqual(self.rows(), [("2027-06-12", "Първа"), ("2027-06-13", "Втора")])

    def test_the_list_costs_the_same_with_few_and_many_days(self):
        def count() -> int:
            with CaptureQueriesContext(connection) as queries:
                response = self.window(**{"from": "2027-01-01", "to": "2027-12-31"})
                self.assertEqual(response.status_code, 200)
            return len(queries)

        self.mark(date_from="2027-03-01", date_to="2027-03-02")
        few = count()
        self.mark(date_from="2027-04-01", date_to="2027-05-30")
        self.assertEqual(count(), few)
