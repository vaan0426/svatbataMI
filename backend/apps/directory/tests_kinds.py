"""Проби за видовете фирми: на кой модул е всеки вид и кои видове виждат младоженците.

Затворен вид (няма ред в „какво е позволено“, редът е затворен или модулът му е
изключен) не се вижда никъде: нито в търсачката, нито на страницата на фирмата,
нито при избора на ресторант, нито в броя фирми по градове.
"""

from datetime import date
from importlib import import_module

from django.apps import apps as django_apps
from django.contrib.auth.models import Permission
from django.test import TestCase
from django.utils import translation
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff, make_user
from apps.core.models import AdminAction, Setting
from apps.weddings.models import Wedding
from config.modules import MODULES

from .models import Business, CategoryPolicy, ServiceCategory, WithdrawalRight
from .modules import MODULE_OF, categories_of, module_of
from .testing import make_business

SOFIA = {"lat": 42.6977, "lon": 23.3219}

# Таблицата „видове и техният модул“ от плана — преписана тук нарочно, за да не
# се смени мълчаливо в кода.
PLANNED = {
    "venue": "RES",
    "decor": "PC",
    "dj": "MUZ",
    "singer": "MUZ",
    "orchestra": "MUZ",
    "singer_orchestra": "MUZ",
    "host": "MUZ",
    "dress": "MAG",
    "suit": "MAG",
    "makeup_hair": "MAG",
    "manicure": "MAG",
    "photo": "FV",
    "video": "FV",
    "gifts": "PC",
    "flowers": "PC",
    "invitations": "PC",
    "agency": "AG",
    "catering": "KET",
    "cake": "KET",
    "transport": "BE",
    "winery": "AP",
    "drinks_trade": "AP",
    "pyro": "AP",
    "other": "BE",
}
CLOSED = {"winery", "drinks_trade", "pyro"}


def switch(code: str, value: int) -> None:
    Setting.objects.update_or_create(key=f"module_on_{code.lower()}", defaults={"value_int": value})


class ModuleOfKindTests(TestCase):
    def test_every_kind_has_exactly_one_module(self):
        self.assertEqual(set(MODULE_OF), set(ServiceCategory.values))
        in_modules = [kind for code in MODULES for kind in categories_of(code)]
        self.assertCountEqual(in_modules, ServiceCategory.values)

    def test_the_codes_are_the_ones_of_the_module_registry(self):
        self.assertLessEqual(set(MODULE_OF.values()), set(MODULES))

    def test_the_map_is_the_one_of_the_plan(self):
        self.assertEqual(dict(MODULE_OF), PLANNED)

    def test_the_kinds_come_in_one_order_everywhere(self):
        self.assertEqual(list(MODULE_OF), ServiceCategory.values)

    def test_module_of_and_categories_of(self):
        self.assertEqual(module_of(ServiceCategory.HOST), "MUZ")
        self.assertEqual(
            categories_of("MUZ"), ("dj", "singer", "orchestra", "singer_orchestra", "host")
        )
        self.assertEqual(module_of("makeup_hair"), "MAG")
        self.assertEqual(categories_of("MAG"), ("dress", "suit", "makeup_hair", "manicure"))
        self.assertEqual(categories_of("BE"), ("transport", "other"))
        self.assertEqual(categories_of("CER"), ())

    def test_the_old_kinds_keep_their_values(self):
        old = {
            "venue",
            "decor",
            "dress",
            "suit",
            "photo",
            "video",
            "gifts",
            "invitations",
            "agency",
            "other",
        }
        self.assertLessEqual(old, set(ServiceCategory.values))
        self.assertEqual(len(ServiceCategory.values), 24)
        # „DJ и музика“ стана „dj“; старата стойност я няма.
        self.assertNotIn("music", ServiceCategory.values)
        longest = max(len(value) for value in ServiceCategory.values)
        self.assertLessEqual(longest, Business._meta.get_field("category").max_length)

    def test_the_new_kinds_have_bulgarian_names(self):
        names = {
            "dj": "Диджей",
            "singer": "Певец / певица",
            "orchestra": "Оркестър",
            "singer_orchestra": "Певица с оркестър",
            "host": "Водещ",
            "makeup_hair": "Грим и прическа",
            "manicure": "Маникюр",
            "flowers": "Цветя",
            "catering": "Кетъринг",
            "cake": "Торта и сладкиши",
            "transport": "Превоз",
            "winery": "Винарна",
            "drinks_trade": "Борса за напитки",
            "pyro": "Пиро ефекти",
        }
        with translation.override("bg"):
            shown = {value: str(label) for value, label in ServiceCategory.choices}
        self.assertEqual({value: shown[value] for value in names}, names)


class SeededKindRulesTests(TestCase):
    def test_every_kind_has_a_rule_and_only_the_ap_kinds_are_closed(self):
        rules = dict(CategoryPolicy.objects.values_list("category", "is_open"))
        self.assertEqual(set(rules), set(ServiceCategory.values))
        self.assertEqual({kind for kind, is_open in rules.items() if not is_open}, CLOSED)

    def test_nothing_is_claimed_about_the_law_yet(self):
        for rule in CategoryPolicy.objects.all():
            with self.subTest(kind=rule.category):
                self.assertEqual(rule.withdrawal_right, WithdrawalRight.ASK_LAWYER)
                self.assertEqual(rule.approval_checklist, "")
                self.assertIsNone(rule.lawyer_reply_on)

    def test_a_new_rule_is_closed_and_the_rules_have_an_order(self):
        CategoryPolicy.objects.filter(category="venue").delete()
        self.assertFalse(CategoryPolicy.objects.create(category="venue").is_open)
        self.assertTrue(CategoryPolicy.objects.all().ordered)

    def test_running_the_seed_again_changes_nothing_the_team_has_decided(self):
        # Последната миграция, която пипа редовете (тя идва след тази, която ги зарежда).
        seed = import_module("apps.directory.migrations.0008_music_module")
        CategoryPolicy.objects.filter(category="venue").update(is_open=False)
        CategoryPolicy.objects.filter(category="pyro").update(is_open=True)
        before = list(CategoryPolicy.objects.values_list("pk", "category", "is_open"))
        seed.forward(django_apps, None)
        self.assertEqual(list(CategoryPolicy.objects.values_list("pk", "category", "is_open")), before)


class ClosedKindsTests(APITestCase):
    """Кое от фирмите вижда младоженец."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        place = {"latitude": 42.70, "longitude": 23.32}
        cls.venue = make_business(cls.owner, "Ресторант", **place)
        cls.photo = make_business(cls.owner, "Фото", ServiceCategory.PHOTO, **place)
        cls.winery = make_business(cls.owner, "Винарна", ServiceCategory.WINERY, **place)
        cls.trade = make_business(cls.owner, "Борса", ServiceCategory.DRINKS_TRADE, **place)
        cls.pyro = make_business(cls.owner, "Пиро", ServiceCategory.PYRO, **place)

    def names(self, **params):
        response = self.client.get("/api/businesses/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return sorted(row["name"] for row in response.data["results"])

    def status_of(self, business) -> int:
        return self.client.get(f"/api/businesses/{business.pk}/").status_code

    def sofia_count(self) -> int:
        rows = self.client.get("/api/cities/").data
        return next(row["business_count"] for row in rows if row["slug"] == "sofia")

    def assert_hidden(self, business):
        self.assertNotIn(business, Business.objects.approved())
        self.assertNotIn(business.name, self.names())
        self.assertNotIn(business.name, self.names(**SOFIA, radius_km=50))
        self.assertEqual(self.names(category=business.category), [])
        self.assertEqual(self.status_of(business), 404)

    def assert_shown(self, business):
        self.assertIn(business, Business.objects.approved())
        self.assertIn(business.name, self.names(category=business.category))
        self.assertEqual(self.status_of(business), 200)

    def test_firms_of_the_closed_kinds_are_nowhere(self):
        for business in (self.winery, self.trade, self.pyro):
            with self.subTest(kind=business.category):
                self.assert_hidden(business)
        self.assertEqual(self.names(), ["Ресторант", "Фото"])
        self.assertEqual(self.names(free_on="2027-06-12", city="sofia"), ["Ресторант", "Фото"])
        self.assertEqual(self.sofia_count(), 2)

    def test_the_owner_still_manages_a_firm_of_a_closed_kind(self):
        self.assertIn(self.winery, Business.objects.managed_by(self.owner))

    def test_opening_and_closing_a_kind_shows_and_hides_its_firms(self):
        CategoryPolicy.objects.filter(category="winery").update(is_open=True)
        self.assert_shown(self.winery)
        self.assertEqual(self.sofia_count(), 3)
        CategoryPolicy.objects.filter(category="winery").update(is_open=False)
        self.assert_hidden(self.winery)

    def test_a_kind_without_a_rule_is_closed(self):
        CategoryPolicy.objects.filter(category="photo").delete()
        self.assert_hidden(self.photo)
        self.assertEqual(self.sofia_count(), 1)

    def test_with_every_kind_closed_nothing_is_listed_or_counted(self):
        CategoryPolicy.objects.update(is_open=False)
        self.assertEqual(self.names(), [])
        self.assertEqual(self.sofia_count(), 0)

    def test_a_module_switched_off_hides_the_kinds_of_that_module_only(self):
        switch("FV", 0)
        self.assert_hidden(self.photo)
        self.assert_shown(self.venue)
        self.assertEqual(self.sofia_count(), 1)
        switch("FV", 1)
        self.assert_shown(self.photo)

    def test_a_missing_switch_means_the_module_is_on(self):
        Setting.objects.filter(key__startswith="module_on_").delete()
        self.assert_shown(self.photo)
        self.assert_shown(self.venue)

    def test_a_switch_that_is_on_does_not_open_a_closed_kind(self):
        switch("AP", 1)
        self.assert_hidden(self.pyro)

    def test_a_query_prepared_earlier_still_follows_the_rules_of_now(self):
        # Някои адреси пазят готова заявка още от пускането на сървъра: тя не
        # бива да е запомнила кои видове са били отворени тогава.
        prepared = Business.objects.approved()
        CategoryPolicy.objects.filter(category="photo").update(is_open=False)
        self.assertNotIn(self.photo, prepared.all())
        switch("RES", 0)
        self.assertNotIn(self.venue, prepared.all())

    def test_a_venue_of_a_closed_kind_cannot_be_chosen_for_a_wedding(self):
        couple = make_user("maria@example.com")
        wedding = Wedding.objects.create(owner=couple, title="Наша", date=date(2027, 6, 12))
        self.client.force_authenticate(couple)
        url = f"/api/weddings/{wedding.pk}/"
        switch("RES", 0)
        response = self.client.patch(url, {"venue": self.venue.pk})
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("venue", response.data)
        switch("RES", 1)
        self.assertEqual(self.client.patch(url, {"venue": self.venue.pk}).status_code, 200)


class SearchByModuleTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        make_business(cls.owner, "Рокли", ServiceCategory.DRESS)
        make_business(cls.owner, "Костюми", ServiceCategory.SUIT)
        make_business(cls.owner, "Грим", ServiceCategory.MAKEUP_HAIR)
        make_business(cls.owner, "Маникюр", ServiceCategory.MANICURE)
        make_business(cls.owner, "Фото", ServiceCategory.PHOTO)
        make_business(cls.owner, "Пиро", ServiceCategory.PYRO)
        make_business(cls.owner, "Неодобрен грим", ServiceCategory.MAKEUP_HAIR, is_approved=False)

    def names(self, **params):
        response = self.client.get("/api/businesses/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row["name"] for row in response.data["results"]]

    def test_the_module_of_music_lists_all_its_open_kinds(self):
        for kind in ("dj", "singer", "orchestra", "singer_orchestra", "host"):
            make_business(self.owner, f"Музика {kind}", kind)
        listed = [
            "Музика dj",
            "Музика host",
            "Музика orchestra",
            "Музика singer",
            "Музика singer_orchestra",
        ]
        self.assertEqual(self.names(module="MUZ"), listed)
        CategoryPolicy.objects.filter(category="orchestra").update(is_open=False)
        self.assertEqual(self.names(module="MUZ"), [n for n in listed if n != "Музика orchestra"])
        switch("MUZ", 0)
        self.assertEqual(self.names(module="MUZ"), [])

    def test_the_old_kind_music_is_unknown_to_the_server(self):
        response = self.client.get("/api/businesses/", {"category": "music"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("category", response.data)

    def test_all_kinds_of_the_module(self):
        self.assertEqual(self.names(module="MAG"), ["Грим", "Костюми", "Маникюр", "Рокли"])
        self.assertEqual(self.names(module="FV"), ["Фото"])

    def test_module_and_kind_must_both_hold(self):
        self.assertEqual(self.names(module="MAG", category="suit"), ["Костюми"])
        self.assertEqual(self.names(module="MAG", category="photo"), [])
        self.assertEqual(self.names(module="FV", category="suit"), [])

    def test_closed_kinds_of_the_module_are_not_listed(self):
        self.assertEqual(self.names(module="AP"), [])
        switch("MAG", 0)
        self.assertEqual(self.names(module="MAG"), [])

    def test_a_module_without_firm_kinds_gives_an_empty_list(self):
        self.assertEqual(self.names(module="CER"), [])

    def test_an_unknown_code_is_an_error(self):
        for code in ("XYZ", "mag", "photo"):
            with self.subTest(code=code):
                response = self.client.get("/api/businesses/", {"module": code})
                self.assertEqual(response.status_code, 400)
                self.assertIn("module", response.data)


class CategoriesEndpointTests(APITestCase):
    def rows(self, **headers):
        response = self.client.get("/api/categories/", **headers)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_every_kind_with_its_module_in_the_order_of_the_list(self):
        rows = self.rows()
        self.assertEqual([row["value"] for row in rows], ServiceCategory.values)
        for row in rows:
            with self.subTest(kind=row["value"]):
                self.assertEqual(set(row), {"value", "key", "label", "module", "is_open"})
                self.assertEqual(row["key"], row["value"])
                self.assertEqual(row["module"], PLANNED[row["value"]])
                self.assertIs(row["is_open"], row["value"] not in CLOSED)

    def test_the_label_stays_english(self):
        for headers in ({}, {"HTTP_ACCEPT_LANGUAGE": "bg"}):
            with self.subTest(headers=headers):
                labels = {row["value"]: row["label"] for row in self.rows(**headers)}
                self.assertEqual(labels["venue"], "Restaurant / venue")
                self.assertEqual(labels["host"], "Host")
                self.assertEqual(labels["pyro"], "Pyrotechnic effects")

    def test_closed_by_the_team_or_by_the_module_switch(self):
        CategoryPolicy.objects.filter(category="photo").update(is_open=False)
        CategoryPolicy.objects.filter(category="video").delete()
        switch("KET", 0)
        opened = {row["value"]: row["is_open"] for row in self.rows()}
        for kind in ("photo", "video", "catering", "cake"):
            with self.subTest(kind=kind):
                self.assertFalse(opened[kind])
        self.assertTrue(opened["venue"])


class KindRuleAdminTests(TestCase):
    """Отваряне и затваряне на вид от таблото: с писмена причина и със запис."""

    LIST = "/admin/directory/categorypolicy/"

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.winery = CategoryPolicy.objects.get(category="winery")
        cls.photo = CategoryPolicy.objects.get(category="photo")

    def setUp(self):
        self.client.force_login(self.boss)

    def choose(self, action, *rules, **confirmation):
        data = {"action": action, "_selected_action": [rule.pk for rule in rules]}
        if confirmation:
            data |= {"apply": "Confirm", **confirmation}
        return self.client.post(self.LIST, data)

    def is_open(self, rule) -> bool:
        return CategoryPolicy.objects.values_list("is_open", flat=True).get(pk=rule.pk)

    def test_the_list_opens_and_says_the_module(self):
        response = self.client.get(self.LIST)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "AP")

    def test_without_a_reason_nothing_happens(self):
        asked = self.choose("open_kinds", self.winery)
        self.assertEqual(asked.status_code, 200)
        self.assertTemplateUsed(asked, "admin/action_with_reason.html")
        for reason in ("", "   "):
            with self.subTest(reason=reason):
                self.assertEqual(
                    self.choose("open_kinds", self.winery, reason=reason).status_code, 200
                )
                self.assertEqual(
                    self.choose("close_kinds", self.photo, reason=reason).status_code, 200
                )
        self.assertFalse(self.is_open(self.winery))
        self.assertTrue(self.is_open(self.photo))
        self.assertFalse(AdminAction.objects.exists())

    def test_opening_and_closing_are_done_and_written_down(self):
        response = self.choose("open_kinds", self.winery, reason="  Отговор от юрист.  ")
        self.assertEqual(response.status_code, 302)
        self.assertTrue(self.is_open(self.winery))
        row = AdminAction.objects.get()
        self.assertEqual(
            (row.actor, row.action, row.reason), (self.boss, "kind_opened", "Отговор от юрист.")
        )
        self.assertEqual(
            (row.target_type, row.target_id), ("directory.categorypolicy", str(self.winery.pk))
        )
        self.assertEqual(row.details, "category: winery; module: AP")

        self.assertEqual(self.choose("close_kinds", self.photo, reason="Сигнал.").status_code, 302)
        self.assertFalse(self.is_open(self.photo))
        closed = AdminAction.objects.get(action="kind_closed")
        self.assertEqual((closed.reason, closed.details), ("Сигнал.", "category: photo; module: FV"))

    def test_a_kind_already_in_that_state_is_left_alone(self):
        self.assertEqual(self.choose("open_kinds", self.photo, reason="Пак.").status_code, 302)
        self.assertTrue(self.is_open(self.photo))
        self.assertFalse(AdminAction.objects.exists())

    def test_open_is_not_a_tick_in_the_form_and_the_kind_cannot_be_swapped(self):
        page = f"{self.LIST}{self.winery.pk}/change/"
        opened = self.client.get(page)
        self.assertNotContains(opened, 'name="is_open"')
        self.assertNotContains(opened, 'name="category"')
        response = self.client.post(
            page,
            {
                "category": "photo",
                "is_open": "on",
                "withdrawal_right": "applies",
                "approval_checklist": "Разрешение.",
                "lawyer_reply_on": "2027-01-15",
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.winery.refresh_from_db()
        self.assertEqual((self.winery.category, self.winery.is_open), ("winery", False))
        self.assertEqual(self.winery.withdrawal_right, "applies")
        self.assertEqual(self.winery.lawyer_reply_on, date(2027, 1, 15))
        self.assertFalse(AdminAction.objects.exists())

    def test_a_rule_is_not_deleted(self):
        deleted = self.client.post(f"{self.LIST}{self.photo.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        chosen = {"action": "delete_selected", "_selected_action": [self.photo.pk], "post": "yes"}
        self.client.post(self.LIST, chosen)
        self.assertTrue(CategoryPolicy.objects.filter(pk=self.photo.pk).exists())

    def test_the_moderator_does_not_open_or_close_kinds(self):
        self.client.force_login(self.moderator)
        self.assertEqual(self.client.get(self.LIST).status_code, 403)
        self.assertEqual(
            self.choose("open_kinds", self.winery, reason="Аз реших.").status_code, 403
        )
        self.assertFalse(self.is_open(self.winery))
        self.assertFalse(AdminAction.objects.exists())

    def test_viewing_rights_alone_do_not_open_or_close(self):
        viewer = make_staff("viewer@example.com")
        viewer.user_permissions.add(Permission.objects.get(codename="view_categorypolicy"))
        self.client.force_login(viewer)
        self.assertEqual(self.client.get(self.LIST).status_code, 200)
        self.choose("open_kinds", self.winery, reason="Аз реших.")
        self.choose("close_kinds", self.photo, reason="Аз реших.")
        self.assertFalse(self.is_open(self.winery))
        self.assertTrue(self.is_open(self.photo))
        self.assertFalse(AdminAction.objects.exists())
