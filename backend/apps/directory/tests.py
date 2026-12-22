from datetime import date
from decimal import Decimal

from django.db import IntegrityError, transaction
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User

from .models import BusinessPhoto, BusyDate, City, ServiceCategory, ServicePackage
from .testing import city, make_business

SOFIA = {"lat": 42.6977, "lon": 23.3219}


class SearchTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.boyana = make_business(
            cls.owner, "Ресторант Бояна", latitude=42.6447, longitude=23.2660, address="ул. Първа 1"
        )
        cls.plovdiv = make_business(
            cls.owner, "Ресторант Тракия", city=city("plovdiv"), latitude=42.1354, longitude=24.7453
        )
        cls.varna = make_business(
            cls.owner, "Ресторант Море", city=city("varna"), latitude=43.2141, longitude=27.9147
        )
        cls.hidden = make_business(
            cls.owner, "Неодобрен", latitude=42.70, longitude=23.33, is_approved=False
        )
        cls.photo = make_business(
            cls.owner, "Фото студио", ServiceCategory.PHOTO, latitude=42.69, longitude=23.32
        )
        cls.dj = make_business(cls.owner, "DJ Иван", ServiceCategory.MUSIC)

    def names(self, **params):
        response = self.client.get("/api/businesses/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row["name"] for row in response.data["results"]]

    def test_search_by_city_and_category(self):
        self.assertEqual(self.names(city="sofia", category="venue"), ["Ресторант Бояна"])
        self.assertEqual(self.names(city="plovdiv"), ["Ресторант Тракия"])
        self.assertEqual(self.names(city="sofia", category="music"), ["DJ Иван"])

    def test_search_by_part_of_the_name(self):
        self.assertEqual(self.names(q="Тракия"), ["Ресторант Тракия"])

    def test_result_carries_address_city_and_cover_photo(self):
        BusinessPhoto.objects.create(
            business=self.boyana, image_url="https://example.com/2.jpg", order=2
        )
        BusinessPhoto.objects.create(
            business=self.boyana, image_url="https://example.com/1.jpg", order=1
        )
        response = self.client.get("/api/businesses/", {"q": "Бояна"})
        row = response.data["results"][0]
        self.assertEqual(row["address"], "ул. Първа 1")
        self.assertEqual(row["city"]["slug"], "sofia")
        self.assertEqual(row["cover_photo"], "https://example.com/1.jpg")

        detail = self.client.get(f"/api/businesses/{self.boyana.pk}/")
        self.assertEqual(len(detail.data["photos"]), 2)

    def test_near_returns_only_what_is_inside_the_radius(self):
        self.assertEqual(self.names(**SOFIA, radius_km=50, category="venue"), ["Ресторант Бояна"])

    def test_near_sorts_from_closest_and_reports_distance(self):
        response = self.client.get("/api/businesses/", {**SOFIA, "radius_km": 200})
        rows = response.data["results"]
        self.assertEqual(
            [row["name"] for row in rows], ["Фото студио", "Ресторант Бояна", "Ресторант Тракия"]
        )
        self.assertAlmostEqual(rows[2]["distance_km"], 133, delta=3)

    def test_unapproved_business_is_never_listed(self):
        self.assertNotIn("Неодобрен", self.names())
        self.assertNotIn("Неодобрен", self.names(**SOFIA, radius_km=500))
        self.assertEqual(self.client.get(f"/api/businesses/{self.hidden.pk}/").status_code, 404)

    def test_switched_off_city_hides_its_businesses(self):
        City.objects.filter(slug="varna").update(is_active=False)
        self.assertNotIn("Ресторант Море", self.names())

    def test_busy_date_hides_the_business_for_that_day_only(self):
        BusyDate.objects.create(business=self.boyana, date=date(2027, 6, 12))
        self.assertNotIn("Ресторант Бояна", self.names(free_on="2027-06-12"))
        self.assertIn("Ресторант Бояна", self.names(free_on="2027-06-13"))

    def test_lat_without_lon_is_an_error(self):
        self.assertEqual(self.client.get("/api/businesses/", {"lat": 42}).status_code, 400)

    def test_detail_shows_only_active_packages(self):
        ServicePackage.objects.create(business=self.photo, name="8 часа", price=Decimal("900"))
        ServicePackage.objects.create(
            business=self.photo, name="Стар пакет", price=Decimal("500"), is_active=False
        )
        response = self.client.get(f"/api/businesses/{self.photo.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([p["name"] for p in response.data["packages"]], ["8 часа"])

    def test_cities_come_with_the_number_of_visible_businesses(self):
        response = self.client.get("/api/cities/")
        self.assertEqual(response.status_code, 200)
        counts = {row["slug"]: row["business_count"] for row in response.data}
        self.assertEqual(counts["sofia"], 3)
        self.assertEqual(counts["plovdiv"], 1)
        self.assertEqual(counts["burgas"], 0)

    def test_categories_are_public(self):
        response = self.client.get("/api/categories/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("venue", [row["value"] for row in response.data])


class BusinessRulesTests(APITestCase):
    def test_price_from_cannot_be_above_price_to(self):
        owner = User.objects.create_user(email="x@example.com", role=Role.VENDOR)
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_business(owner, "Грешна", price_from=Decimal("500"), price_to=Decimal("100"))
