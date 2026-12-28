"""Проби за алергените към ястията, вида на менюто и отметката „алергените са
проверени“: кой я слага, кога пада, какво виждат двойката и гостите."""

from unittest import mock

from django.core.exceptions import ValidationError
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone, translation
from django.utils.dateparse import parse_datetime
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.directory.models import ServiceCategory
from apps.directory.testing import hide_business, make_business

from .models import Menu, MenuItem, MenuVariant
from .serializers import GuestMenuSerializer
from .tests_api import VenueData, owner_of
from .views import MenuItemViewSet


def confirm(menu) -> None:
    Menu.objects.filter(pk=menu.pk).update(allergens_confirmed_at=timezone.now())


def is_confirmed(menu) -> bool:
    menu.refresh_from_db()
    return menu.allergens_confirmed_at is not None


class AllergenData(VenueData):
    def setUp(self):
        self.login(self.owner)
        self.items = self.url(f"menus/{self.menu.pk}/items/")
        self.item_address = self.url(f"items/{self.item.pk}/")
        self.menu_address = self.url(f"menus/{self.menu.pk}/")
        self.confirm_address = self.url(f"menus/{self.menu.pk}/confirm-allergens/")


class DishAllergenTests(AllergenData):
    def test_a_new_dish_has_none_marked(self):
        made = self.client.post(self.items, {"name": "Хляб"}, format="json")
        self.assertEqual(made.status_code, 201, made.content)
        self.assertEqual(made.json()["allergens"], [])
        self.assertEqual(MenuItem.objects.get(pk=made.json()["id"]).allergens, [])

    def test_marks_are_kept_in_the_order_of_the_one_list(self):
        made = self.client.post(
            self.items, {"name": "Паста", "allergens": ["milk", "gluten", "eggs"]}, format="json"
        )
        self.assertEqual(made.status_code, 201, made.content)
        self.assertEqual(made.json()["allergens"], ["gluten", "eggs", "milk"])
        stored = MenuItem.objects.get(pk=made.json()["id"])
        self.assertEqual(stored.allergens, ["gluten", "eggs", "milk"])
        self.assertEqual(
            self.client.get(self.url(f"items/{stored.pk}/")).json()["allergens"],
            ["gluten", "eggs", "milk"],
        )

    def test_marks_from_a_form(self):
        made = self.client.post(
            self.items, {"name": "Риба", "allergens": ["milk", "fish"]}, format="multipart"
        )
        self.assertEqual(made.status_code, 201, made.content)
        self.assertEqual(made.json()["allergens"], ["fish", "milk"])
        address = self.url(f"items/{made.json()['id']}/")
        replaced = self.client.put(address, {"name": "Риба"}, format="multipart")
        self.assertEqual(replaced.status_code, 200, replaced.content)
        self.assertEqual(replaced.json()["allergens"], ["fish", "milk"])

    def test_unsent_marks_stay_and_an_empty_list_clears_them(self):
        self.client.patch(self.item_address, {"allergens": ["nuts"]}, format="json")
        kept = self.client.put(self.item_address, {"name": "Салата"}, format="json")
        self.assertEqual(kept.json()["allergens"], ["nuts"])
        cleared = self.client.patch(self.item_address, {"allergens": []}, format="json")
        self.assertEqual(cleared.status_code, 200, cleared.content)
        self.assertEqual(cleared.json()["allergens"], [])

    def test_unknown_twice_and_not_a_list_are_refused_and_nothing_changes(self):
        confirm(self.menu)
        for bad in (["milk", "chocolate"], ["milk", "milk"], "milk", None, {"milk": True}, [None]):
            for method, address, sent in (
                ("post", self.items, {"name": "Ново", "allergens": bad}),
                ("patch", self.item_address, {"name": "Друго", "allergens": bad}),
            ):
                with self.subTest(bad=bad, method=method):
                    send = getattr(self.client, method)
                    response = send(address, sent, format="json")
                    self.assertEqual(response.status_code, 400, response.content)
                    self.assertIn("allergens", response.json())
        self.item.refresh_from_db()
        self.assertEqual((self.item.name, self.item.allergens), ("Салата", []))
        self.assertEqual(self.menu.items.count(), 1)
        self.assertTrue(is_confirmed(self.menu))

    def test_the_refusal_says_why_in_bulgarian(self):
        for bad, message in (
            (["chocolate"], "Непознати алергени: chocolate."),
            (["milk", "milk"], "Всеки алерген се отбелязва само веднъж."),
        ):
            with self.subTest(bad=bad):
                response = self.client.patch(
                    self.item_address, {"allergens": bad}, format="json"
                )
                self.assertEqual(response.json()["allergens"], [message])

    def test_nobody_else_marks_a_dish(self):
        for user, expected in ((None, 401), (self.stranger, 404), (self.other_owner, 404)):
            self.client.force_authenticate(user)
            with self.subTest(user=user):
                response = self.client.patch(
                    self.item_address, {"allergens": ["milk"]}, format="json"
                )
                self.assertEqual(response.status_code, expected, response.content)
        self.item.refresh_from_db()
        self.assertEqual(self.item.allergens, [])

    def test_a_save_outside_the_addresses_is_ordered_and_checked_too(self):
        item = MenuItem.objects.create(menu=self.menu, name="Торта", allergens=["milk", "eggs"])
        item.refresh_from_db()
        self.assertEqual(item.allergens, ["eggs", "milk"])
        item.allergens = ["sugar"]
        with self.assertRaises(ValidationError):
            item.save()
        item.refresh_from_db()
        self.assertEqual(item.allergens, ["eggs", "milk"])


class MenuVariantTests(AllergenData):
    def test_a_menu_is_standard_unless_it_says_otherwise(self):
        made = self.client.post(
            self.url("menus/"), {"name": "М", "price_per_person": "10"}, format="json"
        )
        self.assertEqual(made.status_code, 201, made.content)
        self.assertEqual(made.json()["variant"], "standard")
        self.assertIs(made.json()["allergens_confirmed"], False)

    def test_every_kind_is_accepted_and_kept_when_unsent(self):
        for variant in ("standard", "child", "vegetarian", "vegan", "fasting", "other"):
            with self.subTest(variant=variant):
                changed = self.client.patch(
                    self.menu_address, {"variant": variant}, format="json"
                )
                self.assertEqual(changed.status_code, 200, changed.content)
                self.assertEqual(changed.json()["variant"], variant)
        kept = self.client.put(
            self.menu_address, {"name": "М", "price_per_person": "10"}, format="multipart"
        )
        self.assertEqual(kept.json()["variant"], "other")

    def test_an_unknown_kind_is_refused(self):
        for bad in ("gluten-free", "", None):
            with self.subTest(bad=bad):
                response = self.client.patch(self.menu_address, {"variant": bad}, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn("variant", response.json())
        self.menu.refresh_from_db()
        self.assertEqual(self.menu.variant, MenuVariant.STANDARD)

    def test_every_kind_has_a_bulgarian_name(self):
        with translation.override("bg"):
            for kind in MenuVariant:
                with self.subTest(kind=kind.value):
                    self.assertRegex(str(kind.label), "[а-я]")

    def test_rows_made_without_the_new_columns_get_the_defaults(self):
        # Както редовете отпреди миграцията и тези на старата версия, докато
        # се качва новата: базата сама слага вида и празния списък.
        now = timezone.now()
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO venues_menu (business_id, name, description, price_per_person,"
                " is_active, created_at, updated_at) VALUES (%s, %s, '', %s, %s, %s, %s)",
                [self.venue.pk, "Старо", 10, True, now, now],
            )
            menu = Menu.objects.get(name="Старо")
            cursor.execute(
                'INSERT INTO venues_menuitem (menu_id, course, name, description, "order")'
                " VALUES (%s, 'main', 'Старо ястие', '', 0)",
                [menu.pk],
            )
        self.assertEqual(menu.variant, "standard")
        self.assertIsNone(menu.allergens_confirmed_at)
        self.assertEqual(menu.items.get().allergens, [])


class ConfirmTests(AllergenData):
    def test_the_owner_ticks_that_the_allergens_are_checked(self):
        before = timezone.now()
        response = self.client.post(self.confirm_address)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIs(response.json()["allergens_confirmed"], True)
        self.assertEqual(response.json()["id"], self.menu.pk)
        self.menu.refresh_from_db()
        self.assertGreaterEqual(self.menu.allergens_confirmed_at, before)
        self.assertIs(self.client.get(self.menu_address).json()["allergens_confirmed"], True)

    def test_the_owner_reads_when_the_tick_was_set_and_it_falls_with_it(self):
        self.assertIsNone(self.client.get(self.menu_address).json()["allergens_confirmed_at"])
        confirmed = self.client.post(self.confirm_address).json()
        self.menu.refresh_from_db()
        self.assertEqual(
            parse_datetime(confirmed["allergens_confirmed_at"]), self.menu.allergens_confirmed_at
        )
        listed = self.client.get(self.url("menus/")).json()
        self.assertEqual(listed[0]["allergens_confirmed_at"], confirmed["allergens_confirmed_at"])
        self.client.patch(self.item_address, {"allergens": ["milk"]}, format="json")
        self.assertIsNone(self.client.get(self.menu_address).json()["allergens_confirmed_at"])

    def test_nobody_outside_the_firm_reads_when_the_tick_was_set(self):
        confirm(self.menu)
        for user in (None, self.stranger, self.other_owner):
            self.client.force_authenticate(user)
            with self.subTest(user=user):
                seen = self.client.get(self.url("menus/")).json()
                self.assertIs(seen[0]["allergens_confirmed"], True)
                self.assertNotIn("allergens_confirmed_at", seen[0])

    def test_the_tick_cannot_be_set_by_writing_the_menu(self):
        sent = {"allergens_confirmed": True, "allergens_confirmed_at": "2026-01-01T00:00:00Z"}
        changed = self.client.patch(self.menu_address, sent, format="json")
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertIs(changed.json()["allergens_confirmed"], False)
        self.assertFalse(is_confirmed(self.menu))
        made = self.client.post(
            self.url("menus/"), {"name": "М", "price_per_person": "10", **sent}, format="json"
        )
        self.assertIsNone(Menu.objects.get(pk=made.json()["id"]).allergens_confirmed_at)

    def test_only_the_owner_with_a_confirmed_email(self):
        for user, expected in ((None, 401), (self.stranger, 404), (self.other_owner, 404)):
            self.client.force_authenticate(user)
            with self.subTest(user=user):
                response = self.client.post(self.confirm_address)
                self.assertEqual(response.status_code, expected, response.content)
        User.objects.filter(pk=self.owner.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.owner.pk))
        response = self.client.post(self.confirm_address)
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertFalse(is_confirmed(self.menu))

    def test_a_foreign_or_missing_menu_is_404(self):
        for menu_id in (self.foreign_menu.pk, 999999):
            with self.subTest(menu=menu_id):
                response = self.client.post(self.url(f"menus/{menu_id}/confirm-allergens/"))
                self.assertEqual(response.status_code, 404, response.content)
        foreign = self.url(f"menus/{self.foreign_menu.pk}/confirm-allergens/", self.foreign)
        self.assertEqual(self.client.post(foreign).status_code, 404)
        self.assertFalse(is_confirmed(self.foreign_menu))

    def test_the_demo_profile_is_refused(self):
        demo_owner = owner_of("probna-menu@svatbatami.example")
        venue = make_business(demo_owner, "Примерен ресторант")
        menu = Menu.objects.create(business=venue, name="М", price_per_person=1)
        self.client.force_authenticate(None)
        token = RefreshToken.for_user(demo_owner).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        response = self.client.post(self.url(f"menus/{menu.pk}/confirm-allergens/", venue))
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertFalse(is_confirmed(menu))

    def test_only_by_post(self):
        for method in ("get", "put", "patch", "delete"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(self.confirm_address)
                self.assertEqual(response.status_code, 405, response.content)
        self.assertFalse(is_confirmed(self.menu))

    def test_a_firm_that_is_no_longer_a_venue_cannot_tick(self):
        type(self.venue).objects.filter(pk=self.venue.pk).update(category=ServiceCategory.PHOTO)
        response = self.client.post(self.confirm_address)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("business", response.json())
        self.assertFalse(is_confirmed(self.menu))


class TickFallsTests(AllergenData):
    """Пипне ли се ястие, отметката пада — менюто трябва да се провери наново."""

    def setUp(self):
        super().setUp()
        self.second = Menu.objects.create(business=self.venue, name="Второ", price_per_person=1)
        confirm(self.menu)
        confirm(self.second)

    def assert_fell(self):
        self.assertFalse(is_confirmed(self.menu))
        # Другото меню не е пипано.
        self.assertTrue(is_confirmed(self.second))

    def test_a_dish_is_added(self):
        made = self.client.post(self.items, {"name": "Супа"}, format="json")
        self.assertEqual(made.status_code, 201, made.content)
        self.assert_fell()

    def test_a_dish_is_removed(self):
        self.assertEqual(self.client.delete(self.item_address).status_code, 204)
        self.assert_fell()

    def test_the_name_changes(self):
        self.client.patch(self.item_address, {"name": "Шопска салата"}, format="json")
        self.assert_fell()

    def test_the_description_changes(self):
        self.client.patch(self.item_address, {"description": "със сирене"}, format="json")
        self.assert_fell()

    def test_the_allergens_change(self):
        self.client.patch(self.item_address, {"allergens": ["milk"]}, format="json")
        self.assert_fell()

    def test_the_same_values_and_the_place_of_the_dish_keep_the_tick(self):
        same = {"name": "Салата", "description": "", "allergens": []}
        for sent in (same, {"order": 5}, {"course": "main"}):
            with self.subTest(sent=sent):
                response = self.client.patch(self.item_address, sent, format="json")
                self.assertEqual(response.status_code, 200, response.content)
                self.assertTrue(is_confirmed(self.menu))

    def test_the_menu_itself_keeps_the_tick(self):
        changed = self.client.patch(
            self.menu_address,
            {"name": "Ново име", "price_per_person": "70", "variant": "vegan", "is_active": False},
            format="json",
        )
        self.assertIs(changed.json()["allergens_confirmed"], True)
        self.assertTrue(is_confirmed(self.menu))

    def test_changes_outside_the_addresses(self):
        # Таблото и командите записват направо в модела.
        self.item.allergens = ["celery"]
        self.item.save()
        self.assert_fell()
        confirm(self.menu)
        MenuItem.objects.filter(menu=self.menu).delete()
        self.assert_fell()

    def test_a_dish_moved_to_another_menu_drops_both_ticks(self):
        self.item.menu = self.second
        self.item.save()
        self.assertFalse(is_confirmed(self.menu))
        self.assertFalse(is_confirmed(self.second))

    def test_a_confirmed_menu_can_be_deleted_with_its_dishes(self):
        self.assertEqual(self.client.delete(self.menu_address).status_code, 204)
        self.assertFalse(MenuItem.objects.filter(pk=self.item.pk).exists())


class TickRaceTests(AllergenData):
    """Потвърждаване и пипане на ястие в същата секунда. Малката база не може
    да ги пусне едновременно, затова тук се гледат самите заявки."""

    def test_a_removed_dish_writes_the_menu_even_when_no_tick_is_seen(self):
        # На PostgreSQL още незаписаната отметка не се вижда. Записът трябва да
        # стигне до реда на менюто и без нея — така изчаква потвърждаването.
        with CaptureQueriesContext(connection) as seen:
            self.assertEqual(self.client.delete(self.item_address).status_code, 204)
        (write,) = [q["sql"] for q in seen if q["sql"].startswith('UPDATE "venues_menu"')]
        self.assertNotIn("allergens_confirmed_at", write.split(" WHERE ")[1])

    def test_the_menu_is_locked_before_its_dish_is_removed(self):
        # Редът на заключване е един и същ с промяната: менюто, после ястието.
        locked = []

        def note(view, parent):
            locked.append((parent, MenuItem.objects.filter(pk=self.item.pk).exists()))

        with mock.patch.object(MenuItemViewSet, "lock", autospec=True, side_effect=note):
            self.assertEqual(self.client.delete(self.item_address).status_code, 204)
        self.assertEqual(locked, [(self.menu, True)])


class AdminTickTests(AllergenData):
    """Таблото: ястията се редят на страницата на менюто, след самото меню."""

    def setUp(self):
        super().setUp()
        admin = User.objects.create_superuser(email="glaven@example.com", password="x-12345-parola")
        self.client.force_authenticate(None)
        self.client.force_login(admin)
        self.address = f"/admin/venues/menu/{self.menu.pk}/change/"
        confirm(self.menu)

    def send(self, **dish):
        row = {
            "id": self.item.pk,
            "menu": self.menu.pk,
            "course": "starter",
            "name": "Салата",
            "description": "",
            "order": 0,
            **dish,
        }
        data = {
            "business": self.venue.pk,
            "name": "Основно",
            "description": "",
            "price_per_person": "60.00",
            "is_active": "on",
            "variant": "child",
            "items-TOTAL_FORMS": "1",
            "items-INITIAL_FORMS": "1",
            "items-MIN_NUM_FORMS": "0",
            "items-MAX_NUM_FORMS": "1000",
            **{f"items-0-{name}": value for name, value in row.items()},
        }
        response = self.client.post(self.address, data)
        self.assertEqual(response.status_code, 302, response.content)
        self.menu.refresh_from_db()
        self.item.refresh_from_db()

    def test_saving_without_touching_the_dishes_keeps_the_tick(self):
        self.send()
        self.assertEqual(self.menu.variant, "child")
        self.assertIsNotNone(self.menu.allergens_confirmed_at)

    def test_marking_an_allergen_drops_the_tick(self):
        self.send(allergens=["milk", "eggs"])
        self.assertEqual(self.item.allergens, ["eggs", "milk"])
        self.assertIsNone(self.menu.allergens_confirmed_at)

    def test_the_tick_is_only_shown(self):
        page = self.client.get(self.address)
        self.assertEqual(page.status_code, 200)
        self.assertNotContains(page, 'name="allergens_confirmed_at')
        self.assertContains(page, 'name="items-0-allergens"')


class PublicAllergenTests(AllergenData):
    def setUp(self):
        super().setUp()
        self.item.allergens = ["milk"]
        self.item.save()
        self.client.force_authenticate(None)

    def read(self):
        (menu,) = self.client.get(self.url("menus/")).json()
        return menu

    def test_without_the_tick_the_marks_are_not_shown(self):
        for user in (None, self.stranger, self.other_owner):
            self.client.force_authenticate(user)
            with self.subTest(user=user):
                menu = self.read()
                self.assertEqual(menu["variant"], "standard")
                self.assertIs(menu["allergens_confirmed"], False)
                (item,) = menu["items"]
                self.assertIsNone(item["allergens"])
                self.assertEqual(item["name"], "Салата")

    def test_with_the_tick_they_are(self):
        confirm(self.menu)
        menu = self.read()
        self.assertIs(menu["allergens_confirmed"], True)
        self.assertEqual(menu["items"][0]["allergens"], ["milk"])
        self.assertEqual(menu["price_per_person"], "60.00")

    def test_a_confirmed_dish_with_nothing_marked_is_an_empty_list(self):
        self.item.allergens = []
        self.item.save()
        confirm(self.menu)
        self.assertEqual(self.read()["items"][0]["allergens"], [])

    def test_each_menu_answers_for_itself(self):
        other = Menu.objects.create(
            business=self.venue, name="Детско", price_per_person=20, variant="child"
        )
        MenuItem.objects.create(menu=other, name="Крем", allergens=["eggs"])
        confirm(other)
        first, second = self.client.get(self.url("menus/")).json()
        self.assertIsNone(first["items"][0]["allergens"])
        self.assertEqual((second["variant"], second["items"][0]["allergens"]), ("child", ["eggs"]))

    def test_the_owner_sees_the_marks_before_the_tick(self):
        self.login(self.owner)
        self.assertEqual(self.read()["items"][0]["allergens"], ["milk"])
        hide_business(self.venue)
        self.assertEqual(self.read()["items"][0]["allergens"], ["milk"])

    def test_the_number_of_queries_does_not_grow_with_the_menus(self):
        for number in range(3):
            menu = Menu.objects.create(
                business=self.venue, name=f"М{number}", price_per_person=1
            )
            MenuItem.objects.create(menu=menu, name="Я")
        # Фирмата (и проверката ѝ), менютата и ястията — колкото и да са.
        with self.assertNumQueries(self.queries_for_one_menu()):
            self.client.get(self.url("menus/"))

    def queries_for_one_menu(self) -> int:
        lone = make_business(self.owner, "Сам")
        menu = Menu.objects.create(business=lone, name="М", price_per_person=1)
        MenuItem.objects.create(menu=menu, name="Я")
        with CaptureQueriesContext(connection) as seen:
            self.client.get(self.url("menus/", lone))
        return len(seen)


def every_key(value):
    """Всички имена на полета в отговора, колкото и навътре да са."""
    if isinstance(value, dict):
        for key, inner in value.items():
            yield key
            yield from every_key(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from every_key(inner)


MONEY_WORDS = ("price", "rental", "spend", "cost", "amount", "money", "total", "currency")


class GuestMenuTests(AllergenData):
    def setUp(self):
        super().setUp()
        self.item.allergens = ["milk"]
        self.item.save()

    def shown(self):
        menus = Menu.objects.filter(business=self.venue).prefetch_related("items")
        return GuestMenuSerializer(menus, many=True).data

    def test_a_guest_never_gets_a_price(self):
        for ticked in (False, True):
            if ticked:
                confirm(self.menu)
            (menu,) = self.shown()
            with self.subTest(ticked=ticked):
                for key in every_key(menu):
                    for word in MONEY_WORDS:
                        self.assertNotIn(word, key)
                self.assertNotIn("60.00", str(menu))

    def test_exactly_what_a_guest_gets(self):
        confirm(self.menu)
        (menu,) = self.shown()
        self.assertEqual(
            set(menu),
            {"id", "name", "description", "variant", "allergens_confirmed", "items"},
        )
        (item,) = menu["items"]
        self.assertEqual(set(item), {"id", "course", "name", "description", "allergens"})
        self.assertEqual(item["allergens"], ["milk"])
        self.assertIs(menu["allergens_confirmed"], True)

    def test_without_the_tick_a_guest_sees_no_marks(self):
        (menu,) = self.shown()
        self.assertIs(menu["allergens_confirmed"], False)
        self.assertIsNone(menu["items"][0]["allergens"])

    def test_only_active_and_confirmed_menus_are_offered(self):
        ticked = Menu.objects.create(business=self.venue, name="Б", price_per_person=1)
        confirm(ticked)
        hidden = Menu.objects.create(
            business=self.venue, name="А", price_per_person=1, is_active=False
        )
        confirm(hidden)
        offered = Menu.objects.offered_to_guests()
        self.assertEqual(list(offered), [ticked])
        confirm(self.menu)
        self.assertEqual(list(self.venue.menus.offered_to_guests()), [self.menu, ticked])
        self.assertTrue(offered.ordered)
