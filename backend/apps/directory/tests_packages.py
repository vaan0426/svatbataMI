"""Проби за услугите с цени, които фирмата държи сама: добавяне, промяна, триене,
граница, ред и какво от тях стига до публичната страница. Кой може да ги пипа е
в tests_owner_page.py."""

from decimal import Decimal
from unittest import mock

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import User

from . import owner_page
from .models import Business, ServiceCategory, ServicePackage
from .tests_owner_page import OwnerData, setting


class PackageTests(OwnerData):
    def setUp(self):
        self.login(self.owner)
        ServicePackage.objects.filter(business=self.firm).delete()

    def add(self, name="Услуга", **extra):
        body = {"name": name, "price": "100.00", **extra}
        return self.client.post(self.url("packages/"), body, format="json")

    def names(self) -> list[str]:
        return [row["name"] for row in self.client.get(self.url("packages/")).json()]

    def move(self, pk, direction):
        url = self.url(f"packages/{pk}/move/")
        return self.client.post(url, {"direction": direction}, format="json")

    def three(self) -> list[int]:
        return [self.add(name).json()["id"] for name in ("А", "Б", "В")]

    def test_a_new_service_goes_last(self):
        response = self.add(
            "Първа", description="Осем часа", price="700", unit="hour", is_active=False
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            response.json(),
            {
                "id": response.json()["id"],
                "name": "Първа",
                "description": "Осем часа",
                "price": "700.00",
                "unit": "hour",
                "is_active": False,
            },
        )
        self.add("Втора")
        self.add("Трета")
        self.assertEqual(self.names(), ["Първа", "Втора", "Трета"])
        places = ServicePackage.objects.filter(business=self.firm).values_list("order", flat=True)
        self.assertEqual(list(places), [1, 2, 3])

    def test_rows_from_before_keep_their_order_and_new_ones_follow(self):
        for name in ("Стара първа", "Стара втора"):
            ServicePackage.objects.create(business=self.firm, name=name, price=1)
        self.add("Нова")
        self.assertEqual(self.names(), ["Стара първа", "Стара втора", "Нова"])

    def test_wrong_values_are_refused_on_their_field(self):
        cases = (
            ({"name": ""}, "name"),
            ({"name": "я" * 161}, "name"),
            ({"price": "-1"}, "price"),
            ({"price": ""}, "price"),
            ({"price": "сто"}, "price"),
            ({"unit": "week"}, "unit"),
            ({"description": "я" * 5001}, "description"),
        )
        for extra, field in cases:
            with self.subTest(extra=str(extra)[:40]):
                response = self.add(**extra)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {field})
        empty = self.client.post(self.url("packages/"), {}, format="json")
        self.assertEqual(set(empty.json()), {"name", "price"})
        self.assertFalse(ServicePackage.objects.filter(business=self.firm).exists())

    def test_a_service_on_request(self):
        """price: null — „при запитване“: без цена и без мярка, каквото и да е пратено."""
        response = self.add("Извън града", price=None, unit="hour")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual((response.json()["price"], response.json()["unit"]), (None, ""))
        row = ServicePackage.objects.get(business=self.firm)
        self.assertEqual((row.price, row.unit), (None, ""))
        public = self.client.get(f"/api/businesses/{self.firm.pk}/").json()["packages"]
        self.assertEqual([(p["price"], p["unit"]) for p in public], [(None, "")])

    def test_the_list_says_whether_a_shown_service_has_a_price(self):
        def said() -> bool:
            rows = self.client.get("/api/businesses/", {"q": self.firm.name}).json()["results"]
            return next(row for row in rows if row["id"] == self.firm.pk)["has_service_price"]

        self.add("Без цена", price=None)
        self.add("Скрита", is_active=False)
        self.assertIs(said(), False)
        self.add("С цена")
        self.assertIs(said(), True)

    def test_the_save_says_when_it_removed_a_price(self):
        pk = self.add().json()["id"]
        url = self.url(f"packages/{pk}/")

        def removed(body) -> bool:
            response = self.client.patch(url, body, format="json")
            self.assertEqual(response.status_code, 200, response.content)
            return response.json().get("price_removed", False)

        self.assertIs(removed({"price": None}), True)
        self.assertIs(removed({"price": None}), False)
        self.assertIs(removed({"price": "300.00", "unit": "person"}), False)
        self.assertIs(removed({"name": "Друго име"}), False)
        self.assertIs(removed({"price": None}), True)

    def test_switching_to_on_request_and_back(self):
        pk = self.add("А", price="500", unit="hour").json()["id"]
        url = self.url(f"packages/{pk}/")
        response = self.client.patch(url, {"price": None}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        row = ServicePackage.objects.get(pk=pk)
        self.assertEqual((row.price, row.unit), (None, ""))
        # Скриването не пипа цената; мярка без цена не се запомня.
        self.client.patch(url, {"is_active": False, "unit": "item"}, format="json")
        row.refresh_from_db()
        self.assertEqual((row.price, row.unit, row.is_active), (None, "", False))
        response = self.client.patch(url, {"price": "200.00"}, format="json")
        self.assertEqual((response.json()["price"], response.json()["unit"]), ("200.00", "event"))
        row.refresh_from_db()
        self.assertEqual((row.price, row.unit), (Decimal("200.00"), "event"))
        # Смяна само на цената не пипа мярката.
        self.client.patch(url, {"unit": "hour"}, format="json")
        self.client.patch(url, {"price": "210"}, format="json")
        self.assertEqual(ServicePackage.objects.get(pk=pk).unit, "hour")

    def test_on_request_is_said_with_null_not_with_an_empty_value(self):
        pk = self.add("А").json()["id"]
        for value in ("", "  ", [], {}):
            with self.subTest(value=value):
                response = self.client.patch(
                    self.url(f"packages/{pk}/"), {"price": value}, format="json"
                )
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {"price"})
        for body in ({"name": "Без цена"}, {"name": "Без цена", "price": ""}):
            with self.subTest(body=body):
                response = self.client.post(self.url("packages/"), body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
        as_form = self.client.post(self.url("packages/"), {"name": "Форма"}, format="multipart")
        self.assertEqual(as_form.status_code, 400, as_form.content)
        self.assertEqual(self.client.patch(self.url(f"packages/{pk}/"), {"unit": ""}, format="json").status_code, 400)
        self.assertEqual(ServicePackage.objects.get(pk=pk).price, Decimal("100.00"))

    def test_change_hide_and_delete(self):
        first, second, _third = self.three()
        response = self.client.patch(
            self.url(f"packages/{first}/"),
            {"price": "55.50", "is_active": False, "business": self.foreign.pk, "order": 99},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        row = ServicePackage.objects.get(pk=first)
        self.assertEqual(
            (row.price, row.is_active, row.business, row.order, row.name),
            (Decimal("55.50"), False, self.firm, 1, "А"),
        )
        self.assertEqual(self.client.get(self.url(f"packages/{first}/")).json()["price"], "55.50")
        # Фирмата вижда и скритата; двойките — не.
        self.assertEqual(self.names(), ["А", "Б", "В"])
        public = self.client.get(f"/api/businesses/{self.firm.pk}/").json()["packages"]
        self.assertEqual([row["name"] for row in public], ["Б", "В"])
        self.assertEqual(self.client.delete(self.url(f"packages/{second}/")).status_code, 204)
        self.assertEqual(self.names(), ["А", "В"])
        self.assertEqual(self.client.put(self.url(f"packages/{first}/")).status_code, 405)

    def test_move_and_the_order_of_the_public_page(self):
        first, second, third = self.three()
        response = self.move(third, "earlier")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual([row["name"] for row in response.json()], ["А", "В", "Б"])
        self.move(first, "later")
        self.assertEqual(self.names(), ["В", "А", "Б"])
        public = self.client.get(f"/api/businesses/{self.firm.pk}/").json()["packages"]
        self.assertEqual([row["name"] for row in public], ["В", "А", "Б"])

    def test_nothing_moves_past_the_two_ends(self):
        first, _second, third = self.three()
        before = self.everything()
        self.assertEqual(self.move(first, "earlier").status_code, 200)
        self.assertEqual(self.move(third, "later").status_code, 200)
        self.assertEqual(self.everything(), before)

    def test_moving_old_rows_numbers_them(self):
        rows = [
            ServicePackage.objects.create(business=self.firm, name=name, price=1)
            for name in ("А", "Б", "В")
        ]
        self.move(rows[2].pk, "earlier")
        self.assertEqual(self.names(), ["А", "В", "Б"])
        places = ServicePackage.objects.filter(business=self.firm).order_by("order", "id")
        self.assertEqual(list(places.values_list("order", flat=True)), [1, 2, 3])

    def test_a_wrong_direction_is_refused(self):
        first = self.three()[0]
        for body in ({}, {"direction": "up"}):
            with self.subTest(body=body):
                url = self.url(f"packages/{first}/move/")
                response = self.client.post(url, body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.json()), {"direction"})

    def test_a_change_does_not_undo_a_move_made_meanwhile(self):
        first = self.three()[0]
        row = ServicePackage.objects.get(pk=first)
        with mock.patch(
            "apps.directory.owner_views.OwnerPackageViewSet.get_object", return_value=row
        ):
            ServicePackage.objects.filter(pk=first).update(order=3)
            self.client.patch(self.url(f"packages/{first}/"), {"name": "Ново"}, format="json")
        self.assertEqual(ServicePackage.objects.get(pk=first).order, 3)

    def test_a_service_deleted_meanwhile_is_simply_missing(self):
        """Втори раздел или втори човек: редът е прочетен, а после изтрит."""
        for method, body in (("patch", {"name": "Ново"}), ("delete", None)):
            with self.subTest(method=method):
                first = self.add("А").json()["id"]
                row = ServicePackage.objects.get(pk=first)
                ServicePackage.objects.filter(pk=first).delete()
                with mock.patch(
                    "apps.directory.owner_views.OwnerPackageViewSet.get_object", return_value=row
                ):
                    url = self.url(f"packages/{first}/")
                    response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, 404, response.content)
                self.assertFalse(ServicePackage.objects.filter(business=self.firm).exists())

    def test_the_number_of_services_is_limited(self):
        setting("packages_per_firm", 2)
        self.add("А")
        self.add("Б")
        response = self.add("В")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "package_limit_reached")
        self.assertEqual(self.names(), ["А", "Б"])

    def test_the_services_are_counted_and_numbered_under_the_lock(self):
        setting("packages_per_firm", 2)
        self.add("А")
        lock = owner_page.lock_firm

        def after_another_request(user, business_id):
            ServicePackage.objects.create(business=self.firm, name="Друга", price=1, order=2)
            return lock(user, business_id)

        with mock.patch.object(owner_page, "lock_firm", side_effect=after_another_request):
            response = self.add("Б")
        self.assertEqual(response.json()["code"], "package_limit_reached")

        setting("packages_per_firm", 40)
        with mock.patch.object(owner_page, "lock_firm", side_effect=after_another_request):
            self.add("Б")
        self.assertEqual(ServicePackage.objects.get(business=self.firm, name="Б").order, 3)

    def test_services_and_prices_are_for_every_kind_of_firm(self):
        for kind in ServiceCategory.values:
            with self.subTest(kind=kind):
                Business.objects.filter(pk=self.firm.pk).update(category=kind)
                self.assertEqual(self.add(kind).status_code, 201)

    def test_the_list_costs_the_same_with_few_and_many_rows(self):
        def count() -> int:
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get(self.url("packages/")).status_code, 200)
            return len(queries)

        self.add("А")
        self.add("Б")
        few = count()
        for index in range(18):
            self.add(f"У{index}")
        self.assertEqual(count(), few)


class OwnerPageMigrationTests(TransactionTestCase):
    """Миграцията върху база с редове: услугите пазят реда си, нищо не се губи."""

    BEFORE = [("directory", "0014_fill_place_source")]
    AFTER = [("directory", "0015_owner_page")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return MigrationExecutor(connection).loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_old_rows_get_place_zero(self):
        self.addCleanup(self.to_latest)
        owner = User.objects.create_user(email="stara@example.com")
        old = self.migrate(self.BEFORE)
        # Заредените с миграция градове може вече да са изчистени от друга такава проба.
        town, _created = old.get_model("directory", "City").objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        firm = old.get_model("directory", "Business").objects.create(
            owner_id=owner.pk, city=town, category="venue", name="Стара фирма"
        )
        for name in ("Първа", "Втора"):
            old.get_model("directory", "ServicePackage").objects.create(
                business=firm, name=name, price=1
            )
        new = self.migrate(self.AFTER)
        rows = new.get_model("directory", "ServicePackage").objects.order_by("order", "id")
        self.assertEqual(list(rows.values_list("name", "order")), [("Първа", 0), ("Втора", 0)])
        kept = new.get_model("directory", "Business").objects.get(pk=firm.pk)
        self.assertEqual((kept.name, kept.submitted_at), ("Стара фирма", None))


class OnRequestMigrationTests(TransactionTestCase):
    """0020 върху база с услуги: цените и мерките остават каквито са."""

    BEFORE = [("directory", "0019_page_change")]
    AFTER = [("directory", "0020_package_price_on_request")]

    migrate = OwnerPageMigrationTests.migrate
    to_latest = OwnerPageMigrationTests.to_latest

    def test_old_prices_stay_and_a_price_may_then_be_empty(self):
        self.addCleanup(self.to_latest)
        owner = User.objects.create_user(email="stara2@example.com")
        old = self.migrate(self.BEFORE)
        town, _created = old.get_model("directory", "City").objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        firm = old.get_model("directory", "Business").objects.create(
            owner_id=owner.pk, city=town, category="photo", name="Стара фирма"
        )
        old.get_model("directory", "ServicePackage").objects.create(
            business=firm, name="Репортаж", price=Decimal("800"), unit="hour"
        )
        new = self.migrate(self.AFTER)
        rows = new.get_model("directory", "ServicePackage").objects
        self.assertEqual(list(rows.values_list("name", "price", "unit")), [("Репортаж", Decimal("800.00"), "hour")])
        rows.create(business_id=firm.pk, name="По запитване", price=None, unit="")
        self.assertEqual(rows.filter(price__isnull=True).count(), 1)
