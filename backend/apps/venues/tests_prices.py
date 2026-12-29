"""Наемът и минималната консумация на залата: виждат ли ги хората извън фирмата.

Решава го ресторантът за всяка зала (Hall.prices_public). Докато не е разрешил,
сумите са null за всички, които не управляват фирмата, и не се намират в никой
отговор до двойките — нито направо, нито сметнати в сметката на сватбата.
"""

import json
from decimal import Decimal, InvalidOperation

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APITestCase

from apps.accounts import demo as sample_data
from apps.accounts.models import AccountKind, Role
from apps.accounts.testing import make_user
from apps.budget.services import summarize
from apps.directory.models import Business
from apps.directory.testing import make_business
from apps.weddings.models import Wedding

from .models import Hall, HallLayout, HallTable, Menu, VenueTerms

# Нарочно различими суми: намерят ли се някъде, дошли са от залата.
RENT = Decimal("7771.37")
MIN_SPEND = Decimal("8888.91")


def values_in(data):
    """Всички стойности в един JSON отговор, колкото и дълбоко да са."""
    if isinstance(data, dict):
        for value in data.values():
            yield from values_in(value)
    elif isinstance(data, list):
        for value in data:
            yield from values_in(value)
    else:
        yield data


def as_amount(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


class HallData(APITestCase):
    """Ресторант със зала със суми, друг ресторант и двойка, насочила сватбата си
    към залата."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("moite@example.com", role=Role.VENUE)
        cls.other_owner = make_user("drugi@example.com", role=Role.VENUE)
        cls.couple = make_user("dvoika@example.com")
        cls.venue = make_business(cls.owner, "Моят ресторант")
        cls.other = make_business(cls.other_owner, "Другият ресторант")
        cls.hall = Hall.objects.create(
            business=cls.venue, name="Зала", rental_price=RENT, min_spend=MIN_SPEND
        )
        cls.layout = HallLayout.objects.create(hall=cls.hall, name="Кръгли маси")
        HallTable.objects.create(layout=cls.layout, label="1", seats=10)
        cls.menu = Menu.objects.create(business=cls.venue, name="Меню", price_per_person=50)
        VenueTerms.objects.create(business=cls.venue, has_kitchen=True)
        cls.wedding = Wedding.objects.create(
            owner=cls.couple,
            title="Нашата",
            expected_guests=100,
            venue=cls.venue,
            layout=cls.layout,
            menu=cls.menu,
        )

    def url(self, tail: str, business=None) -> str:
        return f"/api/businesses/{(business or self.venue).pk}/{tail}"

    def allow(self, shown: bool = True):
        Hall.objects.filter(pk=self.hall.pk).update(prices_public=shown)

    def halls(self, user) -> dict:
        self.client.force_authenticate(user)
        response = self.client.get(self.url("halls/"))
        self.assertEqual(response.status_code, 200, response.content)
        (hall,) = response.json()
        return hall

    def outsiders(self):
        """Всички, които не управляват фирмата."""
        return {"без вход": None, "двойка": self.couple, "друг ресторант": self.other_owner}


class WhoSeesTheSumsTests(HallData):
    def test_a_new_hall_keeps_its_sums_to_itself(self):
        self.assertFalse(Hall.objects.get(pk=self.hall.pk).prices_public)

    def test_without_permission_everybody_else_gets_null_and_why(self):
        for name, user in self.outsiders().items():
            with self.subTest(name):
                hall = self.halls(user)
                self.assertIsNone(hall["rental_price"])
                self.assertIsNone(hall["min_spend"])
                self.assertIs(hall["prices_on_request"], True)
                self.assertNotIn("prices_public", hall)
                # Останалото за залата си остава.
                self.assertEqual(hall["name"], "Зала")
                self.assertEqual(hall["layouts"][0]["capacity"], 10)

    def test_with_permission_everybody_gets_the_sums(self):
        self.allow()
        for name, user in self.outsiders().items():
            with self.subTest(name):
                hall = self.halls(user)
                self.assertEqual(
                    (hall["rental_price"], hall["min_spend"]), ("7771.37", "8888.91")
                )
                self.assertIs(hall["prices_on_request"], False)
                self.assertNotIn("prices_public", hall)

    def test_no_rent_and_no_minimum_are_hidden_too(self):
        # „Без наем“ също е отговор, който ресторантът не е разрешил да се казва.
        Hall.objects.filter(pk=self.hall.pk).update(rental_price=0, min_spend=None)
        hall = self.halls(None)
        self.assertIsNone(hall["rental_price"])
        self.assertIs(hall["prices_on_request"], True)

    def test_the_manager_always_gets_the_sums_and_the_switch(self):
        for shown in (False, True):
            self.allow(shown)
            with self.subTest(shown=shown):
                hall = self.halls(self.owner)
                self.assertEqual(
                    (hall["rental_price"], hall["min_spend"]), ("7771.37", "8888.91")
                )
                self.assertIs(hall["prices_public"], shown)
                one = self.client.get(self.url(f"halls/{self.hall.pk}/")).json()
                self.assertEqual(one["rental_price"], "7771.37")
                self.assertIs(one["prices_public"], shown)

    def test_one_hall_alone_is_only_for_the_manager(self):
        for shown in (False, True):
            self.allow(shown)
            for name, user, expected in (
                ("без вход", None, 401),
                ("двойка", self.couple, 404),
                ("друг ресторант", self.other_owner, 404),
            ):
                self.client.force_authenticate(user)
                with self.subTest(name, shown=shown):
                    response = self.client.get(self.url(f"halls/{self.hall.pk}/"))
                    self.assertEqual(response.status_code, expected)
                    self.assertNotIn("7771", response.content.decode())

    def test_each_hall_has_its_own_switch(self):
        Hall.objects.create(
            business=self.venue, name="Втора", rental_price=250, prices_public=True
        )
        response = self.client.get(self.url("halls/"))
        self.assertEqual(
            [(row["name"], row["rental_price"]) for row in response.json()],
            [("Зала", None), ("Втора", "250.00")],
        )


class SumsStayHiddenTests(HallData):
    """Обхожда отговорите до хората и двойките при изключена отметка."""

    def assert_no_sums(self, path: str, expected: int = 200):
        response = self.client.get(path)
        self.assertEqual(response.status_code, expected, f"{path}: {response.content}")
        text = response.content.decode()
        for written in ("7771.37", "7771,37", "8888.91", "8888,91"):
            self.assertNotIn(written, text, path)
        if response.headers.get("Content-Type", "").startswith("application/json"):
            found = [as_amount(value) for value in values_in(json.loads(text))]
            self.assertNotIn(RENT, found, path)
            self.assertNotIn(MIN_SPEND, found, path)
        return response

    def public_addresses(self):
        return [
            "/api/businesses/",
            "/api/businesses/?category=venue",
            f"/api/businesses/{self.venue.pk}/",
            self.url("halls/"),
            self.url("menus/"),
            self.url("terms/"),
        ]

    def wedding_addresses(self):
        base = f"/api/weddings/{self.wedding.pk}"
        return [
            "/api/auth/me/",
            "/api/weddings/",
            f"{base}/",
            f"{base}/budget/",
            f"{base}/home/",
            f"{base}/tasks/",
            f"{base}/tracks/",
            f"{base}/programme/",
            f"{base}/inquiries/",
        ]

    def test_without_a_sign_in(self):
        for path in self.public_addresses():
            with self.subTest(path=path):
                self.assert_no_sums(path)

    def test_the_couple_with_the_wedding_in_this_hall(self):
        self.client.force_authenticate(self.couple)
        made = self.client.post(
            f"/api/weddings/{self.wedding.pk}/inquiries/",
            {
                "category": "venue",
                "businesses": [self.venue.pk],
                "message": "Свободни ли сте?",
                "event_date": "2030-06-15",
                "guests_count": 100,
            },
            format="json",
        )
        self.assertEqual(made.status_code, 201, made.content)
        paths = [
            *self.public_addresses(),
            *self.wedding_addresses(),
            f"/api/weddings/{self.wedding.pk}/inquiries/{made.json()['id']}/",
        ]
        for path in paths:
            with self.subTest(path=path):
                self.assert_no_sums(path)

    def test_another_restaurant(self):
        self.client.force_authenticate(self.other_owner)
        for path in self.public_addresses():
            with self.subTest(path=path):
                self.assert_no_sums(path)

    def test_the_budget_counts_neither_the_rent_nor_the_minimum(self):
        self.client.force_authenticate(self.couple)
        data = self.assert_no_sums(f"/api/weddings/{self.wedding.pk}/budget/").json()
        self.assertEqual(data["hall"], "0.00")
        # 100 гости по 50: минималната консумация не вдига храната.
        self.assertEqual(data["food"], "5000.00")
        self.assertEqual(data["total"], "5000.00")
        self.assertIs(data["hall_on_request"], True)

    def test_the_budget_with_permission_counts_as_before(self):
        self.allow()
        self.client.force_authenticate(self.couple)
        data = self.client.get(f"/api/weddings/{self.wedding.pk}/budget/").json()
        self.assertEqual((data["hall"], data["food"]), ("7771.37", "8888.91"))
        self.assertEqual(data["total"], "16660.28")
        self.assertIs(data["hall_on_request"], False)

    def test_a_wedding_without_a_hall_has_nothing_on_request(self):
        Wedding.objects.filter(pk=self.wedding.pk).update(layout=None)
        summary = summarize(Wedding.objects.get(pk=self.wedding.pk))
        self.assertIs(summary.hall_on_request, False)
        self.assertEqual(summary.hall, Decimal("0.00"))


# Пробен вход се дава само на заявка с ключа на сайта (accounts/views.py).
KEY = "proben-klyuch-za-sayta-0123456789abcdef"


@override_settings(DEMO_DATA=True, FRONTEND_PROXY_KEY=KEY)
class TrialProfilesTests(APITestCase):
    """Пробната двойка и пробният ресторант — отворени за всеки."""

    @classmethod
    def setUpTestData(cls):
        sample_data.seed()
        cls.trial_venue = Business.objects.get(is_demo=True, name=sample_data.DEMO_VENUE_FIRM)
        # Чужда за пробните профили фирма със своя зала и скрити суми.
        owner = make_user("istinski@example.com", account_kind=AccountKind.BUSINESS)
        cls.venue = make_business(owner, "Истински ресторант", city=cls.trial_venue.city)
        cls.hall = Hall.objects.create(
            business=cls.venue, name="Зала", rental_price=RENT, min_spend=MIN_SPEND
        )

    def sign_in(self, profile: str):
        self.client.credentials()
        response = self.client.post(
            "/api/auth/demo-token/",
            {"profile": profile},
            format="json",
            headers={"X-Frontend-Key": KEY},
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")

    def test_both_get_null_for_a_hall_without_permission(self):
        for profile in ("couple", "venue"):
            self.sign_in(profile)
            with self.subTest(profile=profile):
                response = self.client.get(f"/api/businesses/{self.venue.pk}/halls/")
                (hall,) = response.json()
                self.assertEqual(
                    (hall["rental_price"], hall["min_spend"], hall["prices_on_request"]),
                    (None, None, True),
                )

    def test_the_trial_restaurant_sees_its_own_state_but_cannot_change_it(self):
        self.sign_in("venue")
        url = f"/api/businesses/{self.trial_venue.pk}/halls/"
        halls = self.client.get(url).json()
        self.assertEqual([row["prices_public"] for row in halls], [True, True])
        response = self.client.patch(
            f"{url}{halls[0]['id']}/", {"prices_public": False}, format="json"
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertTrue(Hall.objects.get(pk=halls[0]["id"]).prices_public)

    def test_the_trial_wedding_in_the_trial_restaurant_counts_the_hall(self):
        wedding = Wedding.objects.get(title=sample_data.WEDDING_TITLE)
        # Пробната сватба е в Голямата зала, която е без наем.
        self.assertEqual(wedding.layout.hall.name, "Голямата зала")
        hall = self.trial_venue.halls.get(name="Малката зала")
        wedding.venue = self.trial_venue
        wedding.layout = hall.layouts.order_by("pk").first()
        wedding.save()
        self.sign_in("couple")
        data = self.client.get(f"/api/weddings/{wedding.pk}/budget/").json()
        self.assertEqual(data["hall"], "250.00")
        self.assertIs(data["hall_on_request"], False)


class WritingTheSwitchTests(HallData):
    def switch(self) -> bool:
        return Hall.objects.get(pk=self.hall.pk).prices_public

    def patch(self, body, **extra):
        return self.client.patch(self.url(f"halls/{self.hall.pk}/"), body, **extra)

    def test_the_manager_allows_and_takes_back(self):
        self.client.force_authenticate(self.owner)
        for wanted in (True, False):
            with self.subTest(wanted=wanted):
                response = self.patch({"prices_public": wanted}, format="json")
                self.assertEqual(response.status_code, 200, response.content)
                self.assertIs(response.json()["prices_public"], wanted)
                self.assertIs(self.switch(), wanted)

    def test_a_new_hall_is_closed_unless_it_says_otherwise(self):
        self.client.force_authenticate(self.owner)
        for body, wanted in (
            ({"name": "Без отговор"}, False),
            ({"name": "Отворена", "prices_public": True}, True),
        ):
            with self.subTest(body=body):
                response = self.client.post(self.url("halls/"), body, format="json")
                self.assertEqual(response.status_code, 201, response.content)
                self.assertIs(response.json()["prices_public"], wanted)

    def test_an_unsent_switch_stays_as_it_is(self):
        self.allow()
        self.client.force_authenticate(self.owner)
        self.patch({"name": "Ново име"}, format="json")
        self.assertTrue(self.switch())
        # И от формуляр: липсваща отметка не значи „не“.
        self.patch({"name": "Друго име"})
        self.assertTrue(self.switch())
        self.client.put(self.url(f"halls/{self.hall.pk}/"), {"name": "Цяла"}, format="json")
        self.assertTrue(self.switch())

    def test_something_that_is_not_yes_or_no_is_refused(self):
        self.client.force_authenticate(self.owner)
        response = self.patch({"prices_public": "може би"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("prices_public", response.json())
        self.assertFalse(self.switch())

    def test_nobody_else_can_switch_it(self):
        for name, user, expected in (
            ("без вход", None, 401),
            ("двойка", self.couple, 404),
            ("друг ресторант", self.other_owner, 404),
        ):
            self.client.force_authenticate(user)
            with self.subTest(name):
                response = self.patch({"prices_public": True}, format="json")
                self.assertEqual(response.status_code, expected)
                self.assertFalse(self.switch())
        # И под чуждата фирма залата я няма.
        self.client.force_authenticate(self.other_owner)
        response = self.client.patch(
            self.url(f"halls/{self.hall.pk}/", self.other), {"prices_public": True}, format="json"
        )
        self.assertEqual(response.status_code, 404)
        self.assertFalse(self.switch())

    def test_without_a_confirmed_email_the_switch_is_not_written(self):
        self.owner.email_verified_at = None
        self.owner.save(update_fields=["email_verified_at"])
        self.client.force_authenticate(self.owner)
        response = self.patch({"prices_public": True}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertFalse(self.switch())


class PricesPublicMigrationTests(TransactionTestCase):
    """venues 0006 върху база със заварени зали: всяка тръгва като „при запитване“."""

    BEFORE = [("venues", "0005_venue_terms")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        executor = MigrationExecutor(connection)
        applied = list(executor.loader.applied_migrations)
        nodes = [node for node in applied if node in executor.loader.graph.nodes]
        return executor.loader.project_state(nodes).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_old_halls_start_closed_and_keep_their_sums(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        User = old.get_model("accounts", "User")
        City = old.get_model("directory", "City")
        town, _ = City.objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        firm = old.get_model("directory", "Business").objects.create(
            owner=User.objects.create(email="zavaren@example.com"),
            city=town,
            name="Заварен",
            category="venue",
        )
        OldHall = old.get_model("venues", "Hall")
        self.assertNotIn("prices_public", {field.name for field in OldHall._meta.fields})
        pk = OldHall.objects.create(business=firm, name="Зала", rental_price=RENT).pk

        new = self.migrate([("venues", "0006_hall_prices_public")])

        hall = new.get_model("venues", "Hall").objects.get(pk=pk)
        self.assertEqual((hall.prices_public, hall.rental_price), (False, RENT))
