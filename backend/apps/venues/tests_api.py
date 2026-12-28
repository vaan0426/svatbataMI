"""Проби за адресите на залите, подредбите, масите и менютата:
кой какво вижда и прави, какво се отказва и какво връща чуждото или липсващото."""

from decimal import Decimal

from django.db import transaction
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Role, User
from apps.accounts.testing import make_user
from apps.core.models import Setting
from apps.directory.models import ServiceCategory
from apps.directory.testing import hide_business, make_business

from .models import Hall, HallLayout, HallTable, Menu, MenuItem


def owner_of(email: str, *, verified: bool = True) -> User:
    return make_user(email, role=Role.VENUE, verified=verified)


class VenueData(APITestCase):
    """Две фирми с по една зала, подредба, маса, меню и ястие."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = owner_of("moite@example.com")
        cls.other_owner = owner_of("chuzhdi@example.com")
        cls.stranger = make_user("dvoika@example.com")
        cls.venue = make_business(cls.owner, "Моят ресторант")
        cls.foreign = make_business(cls.other_owner, "Чуждият ресторант")

        cls.hall = Hall.objects.create(business=cls.venue, name="Голяма зала", rental_price=500)
        cls.layout = HallLayout.objects.create(hall=cls.hall, name="Кръгли маси")
        cls.table = HallTable.objects.create(layout=cls.layout, label="1", seats=10)
        cls.menu = Menu.objects.create(business=cls.venue, name="Основно", price_per_person=60)
        cls.item = MenuItem.objects.create(menu=cls.menu, name="Салата", course="starter")

        cls.foreign_hall = Hall.objects.create(business=cls.foreign, name="Чужда зала")
        cls.foreign_layout = HallLayout.objects.create(hall=cls.foreign_hall, name="Чужда")
        cls.foreign_table = HallTable.objects.create(
            layout=cls.foreign_layout, label="7", seats=6
        )
        cls.foreign_menu = Menu.objects.create(
            business=cls.foreign, name="Чуждо", price_per_person=40
        )
        cls.foreign_item = MenuItem.objects.create(menu=cls.foreign_menu, name="Супа")

    def url(self, tail: str, business=None) -> str:
        return f"/api/businesses/{(business or self.venue).pk}/{tail}"

    def login(self, user):
        self.client.force_authenticate(user)

    def addresses(self, hall, layout, table, menu, item):
        """Всички адреси за тези редове: (частта от адреса, какви заявки приема)."""
        read_change = ("get", "put", "patch", "delete")
        list_add = ("get", "post")
        return [
            (f"halls/{hall.pk}/", read_change),
            (f"halls/{hall.pk}/layouts/", list_add),
            (f"layouts/{layout.pk}/", read_change),
            (f"layouts/{layout.pk}/tables/", list_add),
            (f"tables/{table.pk}/", read_change),
            (f"menus/{menu.pk}/", read_change),
            (f"menus/{menu.pk}/items/", list_add),
            (f"items/{item.pk}/", read_change),
        ]

    def mine(self):
        return self.addresses(self.hall, self.layout, self.table, self.menu, self.item)

    def theirs(self):
        return self.addresses(
            self.foreign_hall,
            self.foreign_layout,
            self.foreign_table,
            self.foreign_menu,
            self.foreign_item,
        )

    def counts(self):
        return [m.objects.count() for m in (Hall, HallLayout, HallTable, Menu, MenuItem)]

    def check_all(self, expected, business, rows, *, skip=()):
        for tail, methods in rows:
            for method in methods:
                if (method, tail) in skip:
                    continue
                with self.subTest(method=method, tail=tail):
                    send = getattr(self.client, method)
                    response = send(self.url(tail, business), {"name": "X"}, format="json")
                    self.assertEqual(response.status_code, expected, response.content)


class ForeignBusinessTests(VenueData):
    def test_a_foreign_business_is_404_for_everything(self):
        self.login(self.owner)
        before = self.counts()
        self.check_all(404, self.foreign, self.theirs())
        for tail in ("halls/", "menus/"):
            response = self.client.post(self.url(tail, self.foreign), {"name": "X"}, format="json")
            self.assertEqual(response.status_code, 404, tail)
        self.assertEqual(
            self.client.patch(
                self.url("venue-facts/", self.foreign), {"has_garden": True}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(self.client.get(self.url("venue-facts/", self.foreign)).status_code, 404)
        self.assertEqual(self.counts(), before)

    def test_a_missing_business_sounds_the_same_as_a_foreign_one(self):
        self.login(self.owner)
        foreign = self.client.post(self.url("halls/", self.foreign), {"name": "X"}, format="json")
        missing = self.client.post("/api/businesses/999999/halls/", {"name": "X"}, format="json")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json(), foreign.json())

    def test_a_foreign_child_under_my_business_is_404(self):
        self.login(self.owner)
        before = self.counts()
        self.check_all(404, self.venue, self.theirs())
        self.assertEqual(self.counts(), before)
        self.foreign_hall.refresh_from_db()
        self.assertEqual(self.foreign_hall.name, "Чужда зала")

    def test_a_missing_child_is_404(self):
        self.login(self.owner)
        for tail in ("halls/999999/", "layouts/999999/tables/", "menus/999999/items/"):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(self.url(tail)).status_code, 404)

    def test_a_person_without_a_business_gets_404(self):
        self.login(self.stranger)
        self.check_all(404, self.venue, self.mine())


class SignInAndEmailTests(VenueData):
    def test_without_a_sign_in_only_the_two_public_lists_open(self):
        before = self.counts()
        self.check_all(401, self.venue, self.mine())
        for tail in ("halls/", "menus/"):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(self.url(tail)).status_code, 200)
                response = self.client.post(self.url(tail), {"name": "X"}, format="json")
                self.assertEqual(response.status_code, 401)
        self.assertEqual(self.client.get(self.url("venue-facts/")).status_code, 401)
        self.assertEqual(self.counts(), before)

    def test_without_a_confirmed_email_the_owner_only_looks(self):
        User.objects.filter(pk=self.owner.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.owner.pk))
        before = self.counts()
        writes = [
            (tail, tuple(m for m in methods if m != "get")) for tail, methods in self.mine()
        ] + [("halls/", ("post",)), ("menus/", ("post",)), ("venue-facts/", ("patch",))]
        for tail, methods in writes:
            for method in methods:
                with self.subTest(method=method, tail=tail):
                    send = getattr(self.client, method)
                    response = send(self.url(tail), {"name": "X"}, format="json")
                    self.assertEqual(response.status_code, 403, response.content)
                    self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertEqual(self.counts(), before)
        self.assertEqual(self.client.get(self.url(f"halls/{self.hall.pk}/")).status_code, 200)

    def test_the_demo_profile_is_refused(self):
        demo_owner = owner_of("probna-zala@svatbatami.example")
        venue = make_business(demo_owner, "Примерен ресторант")
        hall = Hall.objects.create(business=venue, name="Зала")
        token = RefreshToken.for_user(demo_owner).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        for method, tail in (
            ("post", "halls/"),
            ("patch", f"halls/{hall.pk}/"),
            ("delete", f"halls/{hall.pk}/"),
            ("post", "menus/"),
            ("patch", "venue-facts/"),
        ):
            with self.subTest(method=method, tail=tail):
                send = getattr(self.client, method)
                response = send(self.url(tail, venue), {"name": "X"}, format="json")
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(self.client.get(self.url(f"halls/{hall.pk}/", venue)).status_code, 200)
        self.assertEqual(Hall.objects.get(pk=hall.pk).name, "Зала")


class OwnerKeepsHallsTests(VenueData):
    def setUp(self):
        self.login(self.owner)

    def test_the_whole_way_from_hall_to_table(self):
        hall = self.client.post(
            self.url("halls/"),
            {"name": "Градинска", "rental_price": "300.00", "min_spend": "2000.00"},
            format="json",
        )
        self.assertEqual(hall.status_code, 201, hall.content)
        self.assertEqual(Hall.objects.get(pk=hall.json()["id"]).business, self.venue)
        self.assertEqual(hall.json()["rental_price"], "300.00")

        layout = self.client.post(
            self.url(f"halls/{hall.json()['id']}/layouts/"), {"name": "П-образна"}, format="json"
        )
        self.assertEqual(layout.status_code, 201, layout.content)
        self.assertEqual(layout.json()["hall"], hall.json()["id"])

        table = self.client.post(
            self.url(f"layouts/{layout.json()['id']}/tables/"),
            {"label": "М", "seats": 2, "shape": "rect", "is_head": True, "x_cm": 100},
            format="json",
        )
        self.assertEqual(table.status_code, 201, table.content)
        self.assertIs(table.json()["is_head"], True)

        changed = self.client.patch(
            self.url(f"tables/{table.json()['id']}/"), {"seats": 4}, format="json"
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        read = self.client.get(self.url(f"layouts/{layout.json()['id']}/"))
        self.assertEqual(read.json()["capacity"], 4)

        gone = self.client.delete(self.url(f"halls/{hall.json()['id']}/"))
        self.assertEqual(gone.status_code, 204)
        self.assertFalse(HallLayout.objects.filter(pk=layout.json()["id"]).exists())

    def test_the_lists_are_of_one_hall_and_one_layout_and_in_order(self):
        second = HallLayout.objects.create(hall=self.hall, name="А - втора")
        HallTable.objects.create(layout=self.layout, label="0", seats=4)
        layouts = self.client.get(self.url(f"halls/{self.hall.pk}/layouts/")).json()
        self.assertEqual([row["id"] for row in layouts], [self.layout.pk, second.pk])
        tables = self.client.get(self.url(f"layouts/{self.layout.pk}/tables/")).json()
        self.assertEqual([row["label"] for row in tables], ["0", "1"])
        self.assertEqual(layouts[0]["capacity"], 14)

    def test_nothing_moves_to_another_business_hall_or_layout(self):
        sent = {
            "business": self.foreign.pk,
            "hall": self.foreign_hall.pk,
            "layout": self.foreign_layout.pk,
            "menu": self.foreign_menu.pk,
        }
        for tail in (
            f"halls/{self.hall.pk}/",
            f"layouts/{self.layout.pk}/",
            f"tables/{self.table.pk}/",
            f"menus/{self.menu.pk}/",
            f"items/{self.item.pk}/",
        ):
            with self.subTest(tail=tail):
                response = self.client.patch(self.url(tail), sent, format="json")
                self.assertEqual(response.status_code, 200, response.content)
        made = self.client.post(
            self.url(f"halls/{self.hall.pk}/layouts/"),
            {"name": "Нова", **sent},
            format="json",
        )
        self.assertEqual(made.json()["hall"], self.hall.pk)
        for row, field, expected in (
            (self.hall, "business_id", self.venue.pk),
            (self.layout, "hall_id", self.hall.pk),
            (self.table, "layout_id", self.layout.pk),
            (self.menu, "business_id", self.venue.pk),
            (self.item, "menu_id", self.menu.pk),
        ):
            row.refresh_from_db()
            self.assertEqual(getattr(row, field), expected)

    def test_names_and_numbers_cannot_repeat(self):
        layout = self.client.post(
            self.url(f"halls/{self.hall.pk}/layouts/"), {"name": "Кръгли маси"}, format="json"
        )
        self.assertEqual(layout.status_code, 400, layout.content)
        self.assertEqual(layout.json()["name"], ["В тази зала вече има подредба с това име."])
        table = self.client.post(
            self.url(f"layouts/{self.layout.pk}/tables/"),
            {"label": "1", "seats": 8},
            format="json",
        )
        self.assertEqual(table.status_code, 400, table.content)
        self.assertEqual(table.json()["label"], ["В тази подредба вече има маса с този номер."])
        second = HallTable.objects.create(layout=self.layout, label="2", seats=8)
        renamed = self.client.patch(
            self.url(f"tables/{second.pk}/"), {"label": "1"}, format="json"
        )
        self.assertEqual(renamed.status_code, 400, renamed.content)
        # Същото име върху същия ред не е повторение.
        for tail, sent in (
            (f"tables/{second.pk}/", {"label": "2"}),
            (f"layouts/{self.layout.pk}/", {"name": "Кръгли маси"}),
        ):
            self.assertEqual(
                self.client.patch(self.url(tail), sent, format="json").status_code, 200
            )

    def test_bad_values_are_refused(self):
        for tail, sent, field in (
            ("halls/", {"name": "З", "rental_price": "-1"}, "rental_price"),
            ("halls/", {"name": "З", "min_spend": "-1"}, "min_spend"),
            ("halls/", {"name": ""}, "name"),
            (f"layouts/{self.layout.pk}/tables/", {"label": "9", "seats": 0}, "seats"),
            (f"layouts/{self.layout.pk}/tables/", {"label": "9", "seats": 10**9}, "seats"),
            ("menus/", {"name": "М", "price_per_person": "-5"}, "price_per_person"),
            ("menus/", {"name": "М"}, "price_per_person"),
            (f"menus/{self.menu.pk}/items/", {"name": "Я", "course": "none"}, "course"),
            (f"menus/{self.menu.pk}/items/", {"name": "Я", "order": -1}, "order"),
            (f"menus/{self.menu.pk}/items/", {"name": "Я", "order": 10**6}, "order"),
            (f"layouts/{self.layout.pk}/tables/", {"label": "9", "seats": 4, "x_cm": -1}, "x_cm"),
            (
                f"layouts/{self.layout.pk}/tables/",
                {"label": "9", "seats": 4, "y_cm": 10**12},
                "y_cm",
            ),
            (
                f"layouts/{self.layout.pk}/tables/",
                {"label": "9", "seats": 4, "rotation_deg": 10**6},
                "rotation_deg",
            ),
            ("halls/", {"name": "З", "width_cm": -5}, "width_cm"),
            ("halls/", {"name": "З", "length_cm": 10**12}, "length_cm"),
        ):
            with self.subTest(tail=tail, field=field):
                response = self.client.post(self.url(tail), sent, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(field, response.json())

    def test_only_a_venue_can_get_halls_and_menus(self):
        studio = make_business(self.owner, "Студио", ServiceCategory.PHOTO)
        for tail, sent in (
            ("halls/", {"name": "Зала"}),
            ("menus/", {"name": "Меню", "price_per_person": "10"}),
        ):
            with self.subTest(tail=tail):
                response = self.client.post(self.url(tail, studio), sent, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(
                    response.json()["business"],
                    ["Само ресторант или зала може да има зали и менюта."],
                )
        self.assertFalse(Hall.objects.filter(business=studio).exists())
        self.assertFalse(Menu.objects.filter(business=studio).exists())

    def test_a_firm_that_is_no_longer_a_venue_gets_no_new_layouts_tables_or_items(self):
        type(self.venue).objects.filter(pk=self.venue.pk).update(category=ServiceCategory.PHOTO)
        for tail, sent in (
            (f"halls/{self.hall.pk}/layouts/", {"name": "Нова"}),
            (f"layouts/{self.layout.pk}/tables/", {"label": "5", "seats": 4}),
            (f"menus/{self.menu.pk}/items/", {"name": "Ново"}),
        ):
            with self.subTest(tail=tail):
                response = self.client.post(self.url(tail), sent, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn("business", response.json())


class LayoutLimitTests(VenueData):
    def setUp(self):
        self.login(self.owner)
        self.layouts = self.url(f"halls/{self.hall.pk}/layouts/")

    def add(self, name):
        return self.client.post(self.layouts, {"name": name}, format="json")

    def test_one_more_than_the_number_is_refused(self):
        # Залата вече има една подредба, а числото е 3.
        self.assertEqual(self.add("Втора").status_code, 201)
        self.assertEqual(self.add("Трета").status_code, 201)
        fourth = self.add("Четвърта")
        self.assertEqual(fourth.status_code, 400, fourth.content)
        self.assertEqual(
            fourth.json()["non_field_errors"],
            ["Тази зала вече има най-многото позволени подредби (3)."],
        )
        self.assertEqual(self.hall.layouts.count(), 3)

    def test_the_number_comes_from_the_settings(self):
        setting = Setting.objects.get(key="layouts_per_hall")
        setting.value_int = 1
        setting.save()
        self.assertEqual(self.add("Втора").status_code, 400)
        setting.value_int = 2
        setting.save()
        self.assertEqual(self.add("Втора").status_code, 201)

    def test_a_full_hall_can_still_be_changed_and_other_halls_are_free(self):
        Setting.objects.filter(key="layouts_per_hall").update(value_int=1)
        changed = self.client.patch(
            self.url(f"layouts/{self.layout.pk}/"), {"name": "Друга"}, format="json"
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        other = Hall.objects.create(business=self.venue, name="Малка")
        made = self.client.post(
            self.url(f"halls/{other.pk}/layouts/"), {"name": "Първа"}, format="json"
        )
        self.assertEqual(made.status_code, 201, made.content)


class OwnerKeepsMenusTests(VenueData):
    def setUp(self):
        self.login(self.owner)

    def test_menu_and_items(self):
        menu = self.client.post(
            self.url("menus/"), {"name": "Детско", "price_per_person": "25.50"}, format="json"
        )
        self.assertEqual(menu.status_code, 201, menu.content)
        self.assertIs(menu.json()["is_active"], True)
        self.assertEqual(menu.json()["price_per_person"], "25.50")
        items = self.url(f"menus/{menu.json()['id']}/items/")
        second = self.client.post(items, {"name": "Торта", "course": "dessert", "order": 2})
        first = self.client.post(items, {"name": "Супа", "course": "starter", "order": 1})
        self.assertEqual((first.status_code, second.status_code), (201, 201), second.content)
        self.assertEqual([row["name"] for row in self.client.get(items).json()], ["Супа", "Торта"])
        read = self.client.get(self.url(f"menus/{menu.json()['id']}/"))
        self.assertEqual([row["name"] for row in read.json()["items"]], ["Супа", "Торта"])
        deleted = self.client.delete(self.url(f"items/{first.json()['id']}/"))
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(self.client.delete(self.url(f"menus/{menu.json()['id']}/")).status_code, 204)
        self.assertFalse(MenuItem.objects.filter(pk=second.json()["id"]).exists())

    def test_a_menu_from_a_form_is_active_unless_it_says_otherwise(self):
        data = {"name": "От формуляр", "price_per_person": "10"}
        made = self.client.post(self.url("menus/"), data, format="multipart")
        self.assertEqual(made.status_code, 201, made.content)
        self.assertIs(made.json()["is_active"], True)
        address = self.url(f"menus/{made.json()['id']}/")
        replaced = self.client.put(address, data, format="multipart")
        self.assertEqual(replaced.status_code, 200, replaced.content)
        self.assertIs(replaced.json()["is_active"], True)
        hidden = self.client.put(address, {**data, "is_active": "false"}, format="multipart")
        self.assertIs(hidden.json()["is_active"], False)
        # Неизпратеното поле остава каквото е било.
        again = self.client.put(address, data, format="multipart")
        self.assertIs(again.json()["is_active"], False)

    def test_replacing_a_table_from_a_form_keeps_the_head_mark(self):
        HallTable.objects.filter(pk=self.table.pk).update(is_head=True)
        address = self.url(f"tables/{self.table.pk}/")
        replaced = self.client.put(address, {"label": "1", "seats": 12}, format="multipart")
        self.assertEqual(replaced.status_code, 200, replaced.content)
        self.assertIs(replaced.json()["is_head"], True)

    def test_the_owner_sees_inactive_menus_too_even_before_approval(self):
        Menu.objects.create(
            business=self.venue, name="Старо", price_per_person=Decimal("1"), is_active=False
        )
        hide_business(self.venue)
        response = self.client.get(self.url("menus/"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["name"] for row in response.json()], ["Основно", "Старо"])
        halls = self.client.get(self.url("halls/"))
        self.assertEqual([row["name"] for row in halls.json()], ["Голяма зала"])


class PublicReadTests(VenueData):
    def test_halls_with_their_layouts_and_tables(self):
        response = self.client.get(self.url("halls/"))
        self.assertEqual(response.status_code, 200)
        (hall,) = response.json()
        self.assertEqual(hall["name"], "Голяма зала")
        # Без разрешение на ресторанта сумите не се дават (tests_prices.py).
        self.assertEqual((hall["rental_price"], hall["prices_on_request"]), (None, True))
        (layout,) = hall["layouts"]
        self.assertEqual(layout["capacity"], 10)
        (table,) = layout["tables"]
        self.assertEqual((table["label"], table["seats"], table["is_head"]), ("1", 10, False))

    def test_only_active_menus_with_items_and_price(self):
        Menu.objects.create(
            business=self.venue, name="Скрито", price_per_person=1, is_active=False
        )
        for user in (None, self.stranger, self.other_owner):
            self.client.force_authenticate(user)
            with self.subTest(user=user):
                response = self.client.get(self.url("menus/"))
                self.assertEqual(response.status_code, 200)
                (menu,) = response.json()
                self.assertEqual(menu["name"], "Основно")
                self.assertEqual(menu["price_per_person"], "60.00")
                self.assertEqual([item["name"] for item in menu["items"]], ["Салата"])

    def test_the_number_of_queries_does_not_grow_with_the_rows(self):
        for number in range(3):
            hall = Hall.objects.create(business=self.venue, name=f"З{number}")
            layout = HallLayout.objects.create(hall=hall, name="П")
            HallTable.objects.create(layout=layout, label="1", seats=2)
        with self.assertNumQueries(4):
            self.client.get(self.url("halls/"))

    def test_a_firm_couples_do_not_see_is_404(self):
        hidden_city = self.venue.city
        cases = {
            "unapproved": lambda: hide_business(self.venue),
            "city off": lambda: type(hidden_city).objects.filter(pk=hidden_city.pk).update(
                is_active=False
            ),
            "module off": lambda: Setting.objects.filter(key="module_on_res").update(value_int=0),
        }
        for name, hide in cases.items():
            with self.subTest(name), transaction.atomic():
                hide()
                for user in (None, self.stranger):
                    self.client.force_authenticate(user)
                    for tail in ("halls/", "menus/"):
                        self.assertEqual(self.client.get(self.url(tail)).status_code, 404, tail)
                transaction.set_rollback(True)

    def test_a_missing_firm_is_404(self):
        self.assertEqual(self.client.get("/api/businesses/999999/menus/").status_code, 404)

    def test_an_approved_firm_of_another_kind_has_nothing(self):
        type(self.venue).objects.filter(pk=self.venue.pk).update(category=ServiceCategory.PHOTO)
        for tail in ("halls/", "menus/"):
            self.assertEqual(self.client.get(self.url(tail)).json(), [], tail)

    def test_an_old_login_key_is_told_so(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer nyama-takav-kluch")
        self.assertEqual(self.client.get(self.url("halls/")).status_code, 401)

    def test_head_of_a_public_list(self):
        self.assertEqual(self.client.head(self.url("menus/")).status_code, 200)
