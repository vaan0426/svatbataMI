"""Точките за картата на сайта: GET /api/businesses/map/."""

from datetime import date
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User

from .models import (
    Business,
    BusinessStatus,
    BusyDate,
    CategoryPolicy,
    City,
    ServiceCategory,
    VenueFacts,
)
from .testing import city, hide_business, make_business

URL = "/api/businesses/map/"
FIRM_KEYS = {"id", "name", "category", "city", "latitude", "longitude", "is_demo"}
CITY_KEYS = {"slug", "name", "latitude", "longitude"}


class BusinessMapTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="karta@example.com", role=Role.VENUE)
        cls.venue = make_business(
            cls.owner,
            "Ресторант Бояна",
            latitude=42.6447,
            longitude=23.2660,
            phone="+359 88 123 4567",
            website="https://boyana.example.com",
            description="Зала с градина.",
            address="ул. Първа 1",
        )
        cls.photo = make_business(
            cls.owner, "Ателие Кадър", ServiceCategory.PHOTO, city=city("plovdiv"), is_demo=True
        )

    def get(self):
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def names(self):
        return [firm["name"] for firm in self.get()["firms"]]

    def test_one_answer_without_sign_in_carries_only_what_the_map_draws(self):
        data = self.get()
        self.assertEqual(set(data), {"cities", "firms"})
        for firm in data["firms"]:
            self.assertEqual(set(firm), FIRM_KEYS)
        for town in data["cities"]:
            self.assertEqual(set(town), CITY_KEYS)
        venue = next(firm for firm in data["firms"] if firm["id"] == self.venue.pk)
        self.assertEqual(
            venue,
            {
                "id": self.venue.pk,
                "name": "Ресторант Бояна",
                "category": "venue",
                "city": "sofia",
                "latitude": 42.6447,
                "longitude": 23.2660,
                "is_demo": False,
            },
        )
        text = self.client.get(URL).content.decode()
        for secret in ("+359", "karta@example.com", "boyana.example.com", "Зала с градина", "Първа"):
            self.assertNotIn(secret, text)

    def test_firm_without_a_place_is_kept_and_half_a_place_is_no_place(self):
        make_business(self.owner, "Само ширина", latitude=42.7)
        make_business(self.owner, "Само дължина", longitude=23.3)
        places = {firm["name"]: (firm["latitude"], firm["longitude"]) for firm in self.get()["firms"]}
        for name in ("Ателие Кадър", "Само ширина", "Само дължина"):
            self.assertEqual(places[name], (None, None), name)

    def test_demo_mark_and_town_of_each_firm(self):
        data = self.get()
        photo = next(firm for firm in data["firms"] if firm["id"] == self.photo.pk)
        self.assertTrue(photo["is_demo"])
        self.assertEqual(photo["city"], "plovdiv")
        plovdiv = next(town for town in data["cities"] if town["slug"] == "plovdiv")
        self.assertEqual((plovdiv["latitude"], plovdiv["longitude"]), (42.1354, 24.7453))

    def test_only_towns_with_firms_in_the_order_of_the_town_list(self):
        make_business(self.owner, "Ресторант Море", city=city("varna"))
        self.assertEqual([town["slug"] for town in self.get()["cities"]], ["sofia", "plovdiv", "varna"])

    def test_firms_are_ordered_by_name_and_then_by_number(self):
        second = make_business(self.owner, "Ателие Кадър", ServiceCategory.PHOTO)
        firms = self.get()["firms"]
        self.assertEqual([firm["name"] for firm in firms], ["Ателие Кадър", "Ателие Кадър", "Ресторант Бояна"])
        self.assertEqual([firm["id"] for firm in firms[:2]], [self.photo.pk, second.pk])

    def test_firms_that_are_not_approved_are_missing(self):
        for status in BusinessStatus.values:
            if status != BusinessStatus.APPROVED:
                make_business(self.owner, f"Състояние {status}", status=status)
        self.assertEqual(self.names(), ["Ателие Кадър", "Ресторант Бояна"])

    def test_a_hidden_firm_leaves_the_map_and_its_town_with_it(self):
        hide_business(self.photo)
        data = self.get()
        self.assertEqual([firm["id"] for firm in data["firms"]], [self.venue.pk])
        self.assertEqual([town["slug"] for town in data["cities"]], ["sofia"])

    def test_a_firm_returned_for_corrections_leaves_the_map(self):
        Business.objects.filter(pk=self.venue.pk).update(status=BusinessStatus.RETURNED)
        self.assertEqual(self.names(), ["Ателие Кадър"])

    def test_a_closed_kind_is_missing(self):
        CategoryPolicy.objects.filter(category=ServiceCategory.PHOTO).update(is_open=False)
        self.assertEqual(self.names(), ["Ресторант Бояна"])

    def test_a_closed_town_is_missing(self):
        City.objects.filter(slug="plovdiv").update(is_active=False)
        data = self.get()
        self.assertEqual([firm["name"] for firm in data["firms"]], ["Ресторант Бояна"])
        self.assertEqual([town["slug"] for town in data["cities"]], ["sofia"])

    def test_a_town_outside_bulgaria_is_not_on_the_map_of_bulgaria(self):
        abroad = City.objects.create(country="RO", slug="giurgiu", name="Гюргево", latitude=43.9, longitude=25.97)
        make_business(self.owner, "Зала отвъд реката", city=abroad)
        self.assertEqual(self.names(), ["Ателие Кадър", "Ресторант Бояна"])

    def test_with_no_firms_the_answer_is_empty(self):
        Business.objects.all().delete()
        self.assertEqual(self.get(), {"cities": [], "firms": []})

    def test_all_the_firms_come_at_once_with_the_same_number_of_queries(self):
        def queries():
            with CaptureQueriesContext(connection) as captured:
                count = len(self.get()["firms"])
            return count, len(captured)

        _, few = queries()
        for number in range(45):
            make_business(self.owner, f"Още {number:02d}", city=city("ruse"))
        count, many = queries()
        self.assertEqual(count, 47)
        self.assertEqual(many, few)

    def test_the_map_address_does_not_write(self):
        self.assertEqual(self.client.post(URL, {}).status_code, 405)


class BusinessMapFilterTests(APITestCase):
    """Със същите параметри картата дава същите фирми като търсачката."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="filtri@example.com", role=Role.VENUE)
        cls.big = make_business(cls.owner, "Голяма зала", latitude=42.70, longitude=23.32)
        cls.small = make_business(cls.owner, "Малка зала", city=city("plovdiv"))
        cls.bare = make_business(cls.owner, "Зала без данни", latitude=42.65, longitude=23.27)
        cls.photo = make_business(cls.owner, "Кадър", ServiceCategory.PHOTO)
        VenueFacts.objects.create(
            business=cls.big,
            seats_min=50,
            seats_max=200,
            price_per_person_from=Decimal("60.00"),
            has_garden=True,
        )
        VenueFacts.objects.create(
            business=cls.small,
            seats_max=80,
            price_per_person_from=Decimal("40.00"),
            has_parking=True,
        )
        BusyDate.objects.create(business=cls.big, date=date(2027, 6, 12))

    def ids(self, url, query):
        response = self.client.get(url, query)
        self.assertEqual(response.status_code, 200, response.data)
        data = response.data
        rows = data["firms"] if url == URL else data["results"]
        return [row["id"] for row in rows]

    def test_each_filter_gives_the_same_firms_as_the_search(self):
        big, small, bare, photo = self.big.pk, self.small.pk, self.bare.pk, self.photo.pk
        cases = [
            ({}, {big, small, bare, photo}),
            ({"city": "plovdiv"}, {small}),
            ({"category": "photo"}, {photo}),
            ({"module": "FV"}, {photo}),
            ({"q": "голяма"}, {big}),
            ({"free_on": "2027-06-12"}, {small, bare, photo}),
            ({"category": "venue", "seats": 100}, {big}),
            ({"category": "venue", "price_to": 45}, {small}),
            ({"category": "venue", "garden": 1}, {big}),
            ({"category": "venue", "parking": 1}, {small}),
            ({"category": "venue", "garden": 0, "parking": 0}, {big, small, bare}),
            ({"category": "venue", "city": "sofia", "seats": 50, "price_to": 70}, {big}),
            ({"lat": 42.70, "lon": 23.32, "radius_km": 20}, {big, bare}),
            ({"q": "няма такава"}, set()),
        ]
        for query, expected in cases:
            with self.subTest(query=query):
                on_map = self.ids(URL, query)
                self.assertEqual(set(on_map), expected)
                self.assertEqual(len(on_map), len(expected))
                self.assertEqual(set(self.ids("/api/businesses/", query)), expected)

    def test_the_towns_follow_the_filtered_firms(self):
        data = self.client.get(URL, {"category": "venue", "parking": 1}).data
        self.assertEqual([town["slug"] for town in data["cities"]], ["plovdiv"])
        self.assertEqual(set(data["firms"][0]), FIRM_KEYS)

    def test_a_filtered_map_has_no_pages(self):
        for number in range(25):
            make_business(self.owner, f"Още {number:02d}")
        self.assertEqual(len(self.ids(URL, {"category": "venue", "page": 2})), 28)

    def test_the_search_rules_of_who_is_seen_stay(self):
        hide_business(self.big)
        self.assertEqual(self.ids(URL, {"category": "venue", "seats": 100}), [])
        CategoryPolicy.objects.filter(category=ServiceCategory.PHOTO).update(is_open=False)
        self.assertEqual(self.ids(URL, {"category": "photo"}), [])

    def test_a_wrong_parameter_is_refused_as_in_the_search(self):
        for query in (
            {"category": "boats"},
            {"free_on": "утре"},
            {"seats": "много"},
            {"price_to": "-1"},
            {"lat": "42"},
        ):
            with self.subTest(query=query):
                self.assertEqual(self.client.get(URL, query).status_code, 400)
