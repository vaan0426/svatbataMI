"""Обхватът на фирмата: изборът ѝ, какво се показва и кой идва в търсения град."""

import datetime

from django.core import mail
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.accounts.testing import make_staff
from apps.core.models import AdminAction

from .coverage import reach_of
from .models import Business, BusinessCoverage, BusyDate, City, CoverageScope, ServiceCategory
from .testing import city, hide_business, make_business
from .tests_owner_admin import AdminForm
from .tests_owner_page import OwnerData, business_user

COVERAGE_KEYS = {"can_choose", "scope", "towns", "own_town"}


def cover(business, scope=CoverageScope.TOWNS, *slugs):
    """Слага обхвата направо, без адреса."""
    row, _ = BusinessCoverage.objects.update_or_create(business=business, defaults={"scope": scope})
    row.towns.set([city(slug) for slug in slugs])
    return row


def fresh(business) -> Business:
    return Business.objects.select_related("city", "coverage").get(pk=business.pk)


def town_slugs(business):
    return [town.slug for town in reach_of(fresh(business))["towns"]]


def abroad(slug="bukuresht") -> City:
    return City.objects.create(
        country="RO", slug=slug, name="Букурещ", latitude=44.4, longitude=26.1
    )


class CoverageData(OwnerData):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.photo_owner = business_user("snimki@example.com")
        cls.photo = make_business(cls.photo_owner, "Фото", ServiceCategory.PHOTO)

    def address(self, business=None):
        return self.url("coverage/", business or self.photo)

    def save(self, scope, towns=None, business=None):
        body = {"scope": scope}
        if towns is not None:
            body["towns"] = towns
        return self.client.put(self.address(business), body, format="json")


class ChoiceTests(CoverageData):
    def setUp(self):
        self.login(self.photo_owner)

    def test_without_a_row_it_is_the_own_town_only(self):
        answer = self.client.get(self.address()).json()
        self.assertEqual(set(answer), COVERAGE_KEYS)
        self.assertEqual(
            answer,
            {
                "can_choose": True,
                "scope": "town",
                "towns": [],
                "own_town": {"slug": "sofia", "name": "София"},
            },
        )
        self.assertFalse(BusinessCoverage.objects.exists())

    def test_each_scope_is_saved_and_read(self):
        response = self.save("towns", ["varna", "plovdiv", "sofia", "varna"])
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["scope"], "towns")
        # Своят град и повторенията ги няма; редът е този на градовете.
        self.assertEqual(response.json()["towns"], ["plovdiv", "varna"])
        self.assertEqual(self.client.get(self.address()).json(), response.json())
        self.assertNotIn("sofia", [t.slug for t in BusinessCoverage.objects.get().towns.all()])
        for scope in ("country", "town"):
            with self.subTest(scope=scope):
                # Градовете не се гледат при другите два избора и се махат.
                answer = self.save(scope, ["nyama-takav"])
                self.assertEqual(answer.status_code, 200, answer.content)
                self.assertEqual(answer.json()["scope"], scope)
                self.assertEqual(answer.json()["towns"], [])
                self.assertEqual(BusinessCoverage.objects.get().towns.count(), 0)

    def test_refused_choices_change_nothing(self):
        abroad()
        City.objects.filter(slug="ruse").update(is_active=False)
        self.save("towns", ["varna"])
        for towns, code in (
            ([], "coverage_towns_empty"),
            (None, "coverage_towns_empty"),
            (["sofia"], "coverage_towns_empty"),
            (["nyama-takav"], "coverage_town_unknown"),
            (["varna", "ruse"], "coverage_town_unknown"),
            (["bukuresht"], "coverage_town_unknown"),
        ):
            with self.subTest(towns=towns):
                response = self.save("towns", towns)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json()["towns"], [code])
                self.assertEqual(town_slugs(self.photo), ["sofia", "varna"])
        response = self.save("everywhere")
        self.assertEqual(response.status_code, 400)
        self.assertIn("scope", response.json())

    def test_the_last_save_is_the_whole_truth(self):
        self.save("towns", ["varna", "ruse"])
        City.objects.filter(slug="ruse").update(is_active=False)
        self.assertEqual(self.client.get(self.address()).json()["towns"], ["varna"])
        self.assertEqual(BusinessCoverage.objects.get().towns.count(), 2)
        self.save("towns", ["varna"])
        self.assertEqual([t.slug for t in BusinessCoverage.objects.get().towns.all()], ["varna"])

    def test_the_same_save_twice_changes_nothing(self):
        self.save("towns", ["varna"])
        first = BusinessCoverage.objects.values().get()
        self.save("towns", ["varna"])
        self.assertEqual(BusinessCoverage.objects.values().get(), first)

    def test_new_towns_alone_move_the_date(self):
        self.save("towns", ["varna"])
        old = datetime.datetime(2020, 1, 1, tzinfo=datetime.UTC)
        BusinessCoverage.objects.update(updated_at=old)
        self.save("towns", ["burgas", "ruse"])
        self.assertGreater(BusinessCoverage.objects.get().updated_at, old)

    def test_a_restaurant_has_nothing_to_choose(self):
        self.login(self.owner)
        answer = self.client.get(self.address(self.firm)).json()
        self.assertEqual(
            (answer["can_choose"], answer["scope"], answer["towns"]), (False, "town", [])
        )
        response = self.save("country", business=self.firm)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "coverage_fixed_place")
        self.assertFalse(BusinessCoverage.objects.exists())

    def test_the_firm_itself_is_not_touched_in_any_status(self):
        for status in ("draft", "pending", "approved", "returned", "hidden"):
            with self.subTest(status=status):
                self.put(status, self.photo, latitude=42.7, longitude=23.3)
                before = Business.objects.values().get(pk=self.photo.pk)
                self.assertEqual(self.save("country").status_code, 200)
                self.assertEqual(Business.objects.values().get(pk=self.photo.pk), before)
                self.save("town")
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(len(mail.outbox), 0)


class AccessTests(CoverageData):
    def test_who_may_read_and_write(self):
        self.assertEqual(self.client.get(self.address()).status_code, 401)
        self.assertEqual(self.save("country").status_code, 401)
        self.login(self.owner)
        foreign = self.client.get(self.address())
        missing = self.client.get("/api/businesses/999999/coverage/")
        self.assertEqual((foreign.status_code, missing.status_code), (404, 404))
        self.assertEqual(foreign.json(), missing.json())
        self.assertEqual(self.save("country").status_code, 404)
        self.assertFalse(BusinessCoverage.objects.exists())

    def test_without_a_confirmed_email_it_is_read_only(self):
        unconfirmed = business_user("nepotvarden@example.com", verified=False)
        firm = make_business(unconfirmed, "Ново фото", ServiceCategory.PHOTO)
        self.login(unconfirmed)
        self.assertEqual(self.client.get(self.address(firm)).status_code, 200)
        self.assertEqual(self.save("country", business=firm).status_code, 403)
        self.assertFalse(BusinessCoverage.objects.exists())

    def test_options_describes_the_address(self):
        self.login(self.photo_owner)
        response = self.client.options(self.address())
        self.assertEqual(response.status_code, 200, response.content)
        self.login(self.owner)
        self.assertEqual(self.client.options(self.address(self.firm)).status_code, 200)
        self.assertFalse(BusinessCoverage.objects.exists())

    def test_no_other_method_is_offered(self):
        self.login(self.photo_owner)
        for method in ("post", "patch", "delete"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(self.address())
                self.assertEqual(response.status_code, 405)


class ReachTests(CoverageData):
    def test_own_town_first_then_the_others(self):
        self.assertEqual(town_slugs(self.photo), ["sofia"])
        Business.objects.filter(pk=self.photo.pk).update(city=city("varna"))
        cover(self.photo, CoverageScope.TOWNS, "plovdiv", "sofia")
        self.assertEqual(town_slugs(self.photo), ["varna", "sofia", "plovdiv"])

    def test_the_whole_country_grows_with_the_site_and_stays_inside_it(self):
        cover(self.photo, CoverageScope.COUNTRY)
        abroad()
        before = town_slugs(self.photo)
        self.assertEqual(len(before), City.objects.filter(country="BG", is_active=True).count())
        City.objects.create(slug="vidin", name="Видин", latitude=43.99, longitude=22.88)
        self.assertEqual(town_slugs(self.photo), [*before, "vidin"])

    def test_a_switched_off_town_leaves_and_returns(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        City.objects.filter(slug="varna").update(is_active=False)
        reach = reach_of(fresh(self.photo))
        self.assertEqual(reach["scope"], "town")
        self.assertEqual([town.slug for town in reach["towns"]], ["sofia"])
        City.objects.filter(slug="varna").update(is_active=True)
        self.assertEqual(town_slugs(self.photo), ["sofia", "varna"])

    def test_a_firm_that_moves_into_a_chosen_town_is_not_repeated(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        Business.objects.filter(pk=self.photo.pk).update(city=city("varna"))
        self.assertEqual(town_slugs(self.photo), ["varna"])

    def test_the_public_page_says_it(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        data = self.client.get(f"/api/businesses/{self.photo.pk}/").json()["coverage"]
        self.assertEqual(data["scope"], "towns")
        self.assertEqual([town["slug"] for town in data["towns"]], ["sofia", "varna"])
        self.assertEqual(set(data["towns"][0]), {"slug", "name", "latitude", "longitude"})
        Business.objects.filter(pk=self.photo.pk).update(category=ServiceCategory.VENUE)
        self.assertIsNone(self.client.get(f"/api/businesses/{self.photo.pk}/").json()["coverage"])


class SearchTests(APITestCase):
    """Кой излиза в един град, когато сайтът пита и за гостуващите (visiting=1)."""

    LIST = "/api/businesses/"
    MAP = "/api/businesses/map/"

    @classmethod
    def setUpTestData(cls):
        cls.owner = business_user("tyrsene@example.com")

        def firm(name, category=ServiceCategory.PHOTO, town="sofia", scope=None, towns=(), **more):
            made = make_business(cls.owner, name, category, city=city(town), **more)
            if scope:
                cover(made, scope, *towns)
            return made

        cls.local = firm("Я местна", town="varna")
        cls.local_dj = firm("А местен диджей", ServiceCategory.DJ, town="varna")
        cls.chosen = firm("Б избрани", scope="towns", towns=("varna",))
        cls.whole = firm("В цяла страна", town="plovdiv", scope="country")
        cls.stays = firm("Г само у дома")
        cls.elsewhere = firm("Д другаде", scope="towns", towns=("burgas",))
        # Остатъчен ред на ресторант и фирми, които двойките не виждат.
        cls.venue = firm("Е зала", ServiceCategory.VENUE, scope="country")
        firm("Ж чакаща", scope="country", is_approved=False)
        hide_business(firm("З скрита", scope="country"))
        firm("И затворен вид", ServiceCategory.WINERY, scope="country")
        firm("Й изключен град", town="ruse", scope="country")
        City.objects.filter(slug="ruse").update(is_active=False)

    VISITING = ["Б избрани", "В цяла страна"]
    LOCAL = ["А местен диджей", "Я местна"]

    def get(self, url=None, **params):
        response = self.client.get(url or self.LIST, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def names(self, **params):
        return [row["name"] for row in self.get(**params)["results"]]

    def test_local_first_then_the_visiting_ones(self):
        data = self.get(city="varna", visiting="1")
        self.assertEqual([row["name"] for row in data["results"]], self.LOCAL + self.VISITING)
        self.assertEqual((data["count"], data["visiting_count"]), (4, 2))
        # Гостуващата си стои в своя град.
        self.assertEqual(data["results"][2]["city"]["slug"], "sofia")

    def test_without_the_parameter_nothing_changes(self):
        data = self.get(city="varna")
        self.assertEqual([row["name"] for row in data["results"]], self.LOCAL)
        self.assertEqual(set(data), {"count", "next", "previous", "results"})
        self.assertEqual(self.names(city="varna", visiting="0"), self.LOCAL)
        self.assertEqual(
            set(self.get(visiting="1")), {"count", "next", "previous", "results"}
        )
        self.assertEqual(self.client.get(self.LIST, {"visiting": "abc"}).status_code, 400)

    def test_unknown_or_switched_off_town_finds_nothing(self):
        for town in ("nyama-takav", "ruse"):
            with self.subTest(town=town):
                self.assertEqual(self.names(city=town, visiting="1"), [])

    def test_with_the_other_filters(self):
        self.assertEqual(
            self.names(city="varna", visiting="1", category="dj"), ["А местен диджей"]
        )
        self.assertEqual(
            self.names(city="varna", visiting="1", q="цяла"), ["В цяла страна"]
        )
        day = datetime.date.today() + datetime.timedelta(days=90)
        BusyDate.objects.create(business=self.chosen, date=day)
        self.assertEqual(
            self.names(city="varna", visiting="1", category="photo", free_on=day.isoformat()),
            ["Я местна", "В цяла страна"],
        )

    def test_with_a_point_the_distance_rules(self):
        Business.objects.filter(pk=self.local.pk).update(latitude=43.2, longitude=27.9)
        data = self.get(city="varna", visiting="1", lat="43.2", lon="27.9")
        self.assertEqual([row["name"] for row in data["results"]], ["Я местна"])
        self.assertNotIn("visiting_count", data)

    def test_the_map_gives_the_same_firms(self):
        for params in (
            {"city": "varna", "visiting": "1"},
            {"city": "varna", "visiting": "1", "category": "photo"},
            {"city": "varna"},
        ):
            with self.subTest(params=params):
                data = self.get(self.MAP, **params)
                self.assertEqual([firm["name"] for firm in data["firms"]], self.names(**params))

    def test_the_searched_town_is_on_the_map_even_with_only_visiting_firms(self):
        data = self.get(self.MAP, city="burgas", visiting="1", category="photo")
        self.assertEqual([firm["city"] for firm in data["firms"]], ["plovdiv", "sofia"])
        self.assertIn("burgas", [town["slug"] for town in data["cities"]])
        empty = self.get(self.MAP, city="burgas", visiting="1", category="cake")
        self.assertEqual(empty, {"cities": [], "firms": []})

    def test_pages_lose_and_repeat_nothing(self):
        for number in range(25):
            made = make_business(
                self.owner, f"Гост {number % 3}", ServiceCategory.CAKE, city=city("sofia")
            )
            cover(made, CoverageScope.TOWNS, "varna")
        local = make_business(self.owner, "Ю местна", ServiceCategory.CAKE, city=city("varna"))
        params = {"city": "varna", "visiting": "1", "category": "cake"}
        first, second = self.get(**params), self.get(**params, page=2)
        ids = [row["id"] for row in first["results"] + second["results"]]
        self.assertEqual((len(ids), len(set(ids))), (26, 26))
        self.assertEqual(ids[0], local.pk)
        self.assertEqual((first["visiting_count"], second["visiting_count"]), (25, 25))

    def test_the_number_of_queries_does_not_grow_with_the_firms(self):
        def queries(url):
            with CaptureQueriesContext(connection) as context:
                self.get(url, city="varna", visiting="1")
            return len(context.captured_queries)

        before = queries(self.LIST), queries(self.MAP)
        for number in range(10):
            made = make_business(self.owner, f"Още {number}", ServiceCategory.CAKE)
            cover(made, CoverageScope.COUNTRY)
        self.assertEqual((queries(self.LIST), queries(self.MAP)), before)


class DashboardTests(CoverageData):
    def test_the_team_reads_it_and_cannot_change_it(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        self.client.force_login(make_staff("shef@example.com", is_superuser=True))
        page = self.client.get(f"/admin/directory/business/{self.photo.pk}/change/")
        html = page.content.decode()
        self.assertIn("field-works_where", html)
        self.assertIn("Варна", html)
        body = AdminForm(html).body()
        self.assertNotIn("works_where", body)
        self.assertNotIn("coverage", " ".join(body))
        body["phone"] = ["02 111 111"]
        saved = self.client.post(
            f"/admin/directory/business/{self.photo.pk}/change/", body, format="multipart"
        )
        self.assertEqual(saved.status_code, 302)
        self.assertEqual(town_slugs(self.photo), ["sofia", "varna"])


class CoverageMigrationTests(TransactionTestCase):
    """Миграцията само прави таблица: минава назад и пак напред."""

    def test_back_and_forward(self):
        def migrate(targets):
            MigrationExecutor(connection).migrate(targets)

        leaves = MigrationExecutor(connection).loader.graph.leaf_nodes()
        try:
            migrate([("directory", "0017_place_lookup_repeat")])
            self.assertNotIn(
                "directory_businesscoverage", connection.introspection.table_names()
            )
        finally:
            migrate(leaves)
        self.assertIn("directory_businesscoverage", connection.introspection.table_names())
