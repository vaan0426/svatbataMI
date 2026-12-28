"""Проби за фактите за търсачката (directory.VenueFacts): местата идват от
залите, цената — от действащите менюта, градината и паркингът — от собственика."""

from decimal import Decimal
from importlib import import_module

from django.apps import apps as django_apps
from rest_framework.test import APITestCase

from apps.accounts.models import Role
from apps.accounts.testing import make_user
from apps.directory.models import Business, ServiceCategory, VenueFacts
from apps.directory.testing import make_business

from .models import Hall, HallLayout, HallTable, Menu


def add_layout(hall, name, *seats) -> HallLayout:
    layout = HallLayout.objects.create(hall=hall, name=name)
    for number, count in enumerate(seats, start=1):
        HallTable.objects.create(layout=layout, label=str(number), seats=count)
    return layout


class FactsData(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("zala@example.com", role=Role.VENUE)
        cls.venue = make_business(cls.owner, "Ресторант")

    def facts(self, business=None):
        row = VenueFacts.objects.filter(business=business or self.venue).first()
        if row is None:
            return None
        return (row.seats_min, row.seats_max, row.price_per_person_from)


class RefreshTests(FactsData):
    def test_a_firm_with_nothing_has_no_row(self):
        Hall.objects.create(business=self.venue, name="Празна")
        self.assertIsNone(self.facts())

    def test_seats_from_the_smallest_to_the_largest_layout_of_all_halls(self):
        big = Hall.objects.create(business=self.venue, name="Голяма")
        small = Hall.objects.create(business=self.venue, name="Малка")
        add_layout(big, "Кръгли", 10, 10, 10)
        add_layout(big, "Празна подредба")
        self.assertEqual(self.facts(), (30, 30, None))
        layout = add_layout(small, "Малки", 8, 4)
        self.assertEqual(self.facts(), (12, 30, None))
        table = layout.tables.get(label="1")
        table.seats = 40
        table.save()
        self.assertEqual(self.facts(), (30, 44, None))
        table.delete()
        self.assertEqual(self.facts(), (4, 30, None))
        layout.delete()
        self.assertEqual(self.facts(), (30, 30, None))
        big.delete()
        self.assertIsNone(self.facts())

    def test_the_price_is_the_lowest_of_the_active_menus(self):
        dear = Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        cheap = Menu.objects.create(business=self.venue, name="Б", price_per_person=Decimal("55.50"))
        self.assertEqual(self.facts(), (None, None, Decimal("55.50")))
        cheap.is_active = False
        cheap.save()
        self.assertEqual(self.facts(), (None, None, Decimal("80")))
        dear.delete()
        self.assertIsNone(self.facts())

    def test_a_childrens_menu_does_not_set_the_price(self):
        # Цената „от“ е за възрастен гост: по-евтиното детско меню не я сваля.
        Menu.objects.create(business=self.venue, name="Основно", price_per_person=70)
        child = Menu.objects.create(
            business=self.venue, name="Детско", price_per_person=25, variant="child"
        )
        self.assertEqual(self.facts(), (None, None, Decimal("70")))
        child.variant = "vegetarian"
        child.save()
        self.assertEqual(self.facts(), (None, None, Decimal("25")))

    def test_deleting_many_at_once_counts_too(self):
        Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6)
        Hall.objects.filter(business=self.venue).delete()
        self.assertEqual(self.facts(), (None, None, Decimal("80")))
        Menu.objects.filter(business=self.venue).delete()
        self.assertIsNone(self.facts())

    def test_moving_in_the_admin_changes_both_firms(self):
        other = make_business(self.owner, "Втори")
        hall = Hall.objects.create(business=self.venue, name="З")
        add_layout(hall, "П", 6)
        menu = Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        hall.business = other
        hall.save()
        menu.business = other
        menu.save()
        self.assertIsNone(self.facts())
        self.assertEqual(self.facts(other), (6, 6, Decimal("80")))

    def test_a_firm_with_halls_and_menus_can_still_be_deleted(self):
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6, 8)
        Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        self.venue.delete()
        self.assertFalse(VenueFacts.objects.exists())
        self.assertFalse(HallTable.objects.exists())

    def test_deleting_several_firms_at_once(self):
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6)
        Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        Business.objects.filter(pk=self.venue.pk).delete()
        self.assertFalse(VenueFacts.objects.exists())

    def test_a_firm_that_stops_being_a_venue_has_no_facts(self):
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6)
        self.venue.category = ServiceCategory.CATERING
        self.venue.save()
        self.assertIsNone(self.facts())
        self.venue.category = ServiceCategory.VENUE
        self.venue.save()
        self.assertEqual(self.facts(), (6, 6, None))

    def test_the_migration_fills_what_is_already_there(self):
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6, 8)
        Menu.objects.create(business=self.venue, name="А", price_per_person=80)
        Menu.objects.create(business=self.venue, name="Б", price_per_person=10, is_active=False)
        empty = make_business(self.owner, "Празен")
        Hall.objects.create(business=empty, name="Без маси")
        VenueFacts.objects.all().delete()
        migration = import_module("apps.venues.migrations.0003_fill_search_facts")
        migration.fill(django_apps, None)
        migration.fill(django_apps, None)
        self.assertEqual(self.facts(), (14, 14, Decimal("80")))
        self.assertIsNone(self.facts(empty))


class AmenitiesTests(FactsData):
    def setUp(self):
        self.url = f"/api/businesses/{self.venue.pk}/venue-facts/"
        self.client.force_authenticate(self.owner)

    def test_before_anything_is_entered(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            response.json(),
            {
                "seats_min": None,
                "seats_max": None,
                "price_per_person_from": None,
                "has_garden": False,
                "has_parking": False,
            },
        )
        self.assertIsNone(self.facts())

    def test_the_owner_sets_garden_and_parking_and_only_them(self):
        add_layout(Hall.objects.create(business=self.venue, name="З"), "П", 6)
        response = self.client.patch(
            self.url,
            {"has_garden": True, "seats_max": 999, "price_per_person_from": "1"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["has_garden"], True)
        self.assertEqual(response.json()["has_parking"], False)
        self.assertEqual(response.json()["seats_max"], 6)
        self.assertIsNone(response.json()["price_per_person_from"])
        self.client.patch(self.url, {"has_parking": True}, format="json")
        row = VenueFacts.objects.get(business=self.venue)
        self.assertEqual((row.has_garden, row.has_parking, row.seats_max), (True, True, 6))

    def test_a_form_changes_only_what_it_sends(self):
        self.client.patch(self.url, {"has_parking": True}, format="json")
        response = self.client.patch(self.url, {"has_garden": True}, format="multipart")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            (response.json()["has_garden"], response.json()["has_parking"]), (True, True)
        )
        for content_type in (None, "application/x-www-form-urlencoded"):
            with self.subTest(content_type=content_type):
                if content_type:
                    response = self.client.patch(self.url, "", content_type=content_type)
                else:
                    response = self.client.patch(self.url, {}, format="multipart")
                self.assertEqual(response.status_code, 200, response.content)
                row = VenueFacts.objects.get(business=self.venue)
                self.assertEqual((row.has_garden, row.has_parking), (True, True))
        self.client.patch(self.url, {"has_parking": "false"}, format="multipart")
        row = VenueFacts.objects.get(business=self.venue)
        self.assertEqual((row.has_garden, row.has_parking), (True, False))

    def test_they_stay_when_the_halls_go(self):
        hall = Hall.objects.create(business=self.venue, name="З")
        add_layout(hall, "П", 6)
        self.client.patch(self.url, {"has_parking": True}, format="json")
        hall.delete()
        row = VenueFacts.objects.get(business=self.venue)
        self.assertEqual((row.has_parking, row.seats_min), (True, None))
        self.client.patch(self.url, {"has_parking": False}, format="json")
        self.assertIsNone(self.facts())

    def test_a_wrong_value_and_another_kind(self):
        response = self.client.patch(self.url, {"has_garden": "maybe"}, format="json")
        self.assertEqual(response.status_code, 400)
        studio = make_business(self.owner, "Студио", ServiceCategory.PHOTO)
        response = self.client.patch(
            f"/api/businesses/{studio.pk}/venue-facts/", {"has_garden": True}, format="json"
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("business", response.json())
        self.assertIsNone(self.facts(studio))


class SearchAfterTheFirmsScreensTests(FactsData):
    """От екрана на фирмата до търсачката на двойката."""

    def test_what_the_owner_enters_is_found(self):
        self.client.force_authenticate(self.owner)
        base = f"/api/businesses/{self.venue.pk}"
        hall = self.client.post(f"{base}/halls/", {"name": "З"}, format="json").json()["id"]
        layout = self.client.post(
            f"{base}/halls/{hall}/layouts/", {"name": "П"}, format="json"
        ).json()["id"]
        self.client.post(
            f"{base}/layouts/{layout}/tables/", {"label": "1", "seats": 100}, format="json"
        )
        self.client.post(
            f"{base}/menus/", {"name": "М", "price_per_person": "70"}, format="json"
        )
        self.client.patch(f"{base}/venue-facts/", {"has_garden": True}, format="json")
        self.client.force_authenticate(None)
        found = self.client.get(
            "/api/businesses/", {"seats": 100, "price_to": "70", "garden": 1}
        ).json()["results"]
        self.assertEqual([row["id"] for row in found], [self.venue.pk])
        self.assertEqual(
            found[0]["venue_facts"],
            {
                "seats_min": 100,
                "seats_max": 100,
                "price_per_person_from": "70.00",
                "has_garden": True,
                "has_parking": False,
            },
        )
