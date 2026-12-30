"""Проби за отсяването по места, куверт, градина и паркинг в търсачката."""

from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.testing import make_user

from .models import VenueFacts
from .testing import hide_business, make_business

SEARCH = "/api/businesses/"


class SearchByVenueFactsTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        owner = make_user("sobstvenik@example.com")
        cls.small = make_business(owner, "А малък")
        VenueFacts.objects.create(
            business=cls.small,
            seats_min=20,
            seats_max=60,
            price_per_person_from=Decimal("40"),
            has_garden=True,
        )
        cls.big = make_business(owner, "Б голям")
        VenueFacts.objects.create(
            business=cls.big,
            seats_min=100,
            seats_max=300,
            price_per_person_from=Decimal("90.50"),
            has_parking=True,
        )
        cls.blank = make_business(owner, "В без факти")
        cls.only_garden = make_business(owner, "Г само градина")
        VenueFacts.objects.create(business=cls.only_garden, has_garden=True)
        cls.hidden = make_business(owner, "Д неодобрен")
        hide_business(cls.hidden)
        VenueFacts.objects.create(
            business=cls.hidden,
            seats_min=1,
            seats_max=500,
            price_per_person_from=Decimal("1"),
            has_garden=True,
            has_parking=True,
        )

    def found(self, **params):
        response = self.client.get(SEARCH, params)
        self.assertEqual(response.status_code, 200, response.content)
        return [row["id"] for row in response.json()["results"]]

    def test_without_these_parameters_everyone_is_there(self):
        everyone = [self.small.pk, self.big.pk, self.blank.pk, self.only_garden.pk]
        self.assertEqual(self.found(), everyone)
        self.assertEqual(self.found(garden=0, parking=0), everyone)

    def test_seats_means_room_for_that_many_guests(self):
        # Търси се зала, която побира гостите: по-голямата също става,
        # а най-малката подредба не е долна граница.
        for seats, expected in (
            (1, [self.small.pk, self.big.pk]),
            (19, [self.small.pk, self.big.pk]),
            (60, [self.small.pk, self.big.pk]),
            (61, [self.big.pk]),
            (80, [self.big.pk]),
            (300, [self.big.pk]),
            (301, []),
        ):
            with self.subTest(seats=seats):
                self.assertEqual(self.found(seats=seats), expected)

    def test_price_up_to(self):
        self.assertEqual(self.found(price_to="39.99"), [])
        self.assertEqual(self.found(price_to="40"), [self.small.pk])
        self.assertEqual(self.found(price_to="90.50"), [self.small.pk, self.big.pk])

    def test_garden_and_parking(self):
        self.assertEqual(self.found(garden=1), [self.small.pk, self.only_garden.pk])
        self.assertEqual(self.found(parking=1), [self.big.pk])
        self.assertEqual(self.found(garden=1, parking=1), [])
        self.assertEqual(self.found(garden=1, price_to=100), [self.small.pk])

    def test_bad_values_are_refused(self):
        for params in (
            {"seats": "0"},
            {"seats": "-3"},
            {"seats": "много"},
            {"seats": "99999999999999999999"},
            {"price_to": "-1"},
            {"price_to": "евтино"},
            {"price_to": "1.234"},
            {"price_to": "NaN"},
            {"garden": "maybe"},
            {"parking": "2"},
        ):
            with self.subTest(params=params):
                response = self.client.get(SEARCH, params)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(next(iter(params)), response.json())

    def test_the_firm_says_its_facts_or_null(self):
        rows = {row["id"]: row for row in self.client.get(SEARCH).json()["results"]}
        self.assertIsNone(rows[self.blank.pk]["venue_facts"])
        self.assertEqual(
            rows[self.big.pk]["venue_facts"],
            {
                "seats_min": 100,
                "seats_max": 300,
                "price_per_person_from": "90.50",
                "has_garden": False,
                "has_parking": True,
            },
        )
        page = self.client.get(f"{SEARCH}{self.small.pk}/").json()
        self.assertEqual(page["venue_facts"]["price_per_person_from"], "40.00")
        self.assertIsNone(self.client.get(f"{SEARCH}{self.blank.pk}/").json()["venue_facts"])

    def test_one_query_for_the_facts_of_all(self):
        # Брой, фирми, снимки и услуги — колкото и да са фирмите.
        with self.assertNumQueries(4):
            self.client.get(SEARCH)

    def test_near_a_point_too(self):
        type(self.big).objects.filter(pk=self.big.pk).update(latitude=42.7, longitude=23.32)
        self.assertEqual(self.found(lat=42.7, lon=23.32, seats=200), [self.big.pk])
