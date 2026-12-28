"""Проби за примерните данни на ресторантите (apps/venues/demo.py, seed_demo)."""

from datetime import timedelta
from decimal import Decimal
from io import StringIO

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts import demo as sample_data
from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.core.allergens import ALLERGEN_CODES
from apps.core.models import Setting
from apps.directory.models import Business, ServiceCategory, VenueFacts
from apps.weddings.models import Wedding

from . import demo
from .models import (
    Hall,
    HallLayout,
    HallTable,
    Menu,
    MenuItem,
    MenuVariant,
    VenueTerms,
)

SEARCH = "/api/businesses/"
UNCHECKED = {"Примерен ресторант „Морски бряг“", "Примерен ресторант „Дунавски кът“"}
OTHER_VARIANTS = [MenuVariant.VEGETARIAN, MenuVariant.VEGAN, MenuVariant.FASTING]


def venue_rows() -> dict:
    """Всичко за ресторантите, с номерата и часовете на промяна — за сравнение."""
    wanted = {
        "halls": Hall,
        "layouts": HallLayout,
        "tables": HallTable,
        "menus": Menu,
        "dishes": MenuItem,
        "terms": VenueTerms,
        "facts": VenueFacts,
    }
    return {key: list(model.objects.order_by("pk").values()) for key, model in wanted.items()}


def sample_venues():
    venues = Business.objects.filter(is_demo=True, category=ServiceCategory.VENUE)
    return list(venues.order_by("name"))


def firm_named(part: str) -> Business:
    return Business.objects.get(is_demo=True, name__contains=f"„{part}“")


class SampleRestaurantTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        sample_data.seed()
        cls.venues = sample_venues()

    def test_every_sample_restaurant_has_a_plan_and_no_plan_is_left_over(self):
        in_catalogue = {
            f"{prefix} „{nickname}“"
            for _, category, prefix, nickname in sample_data.CATALOGUE
            if category == ServiceCategory.VENUE
        }
        self.assertEqual(set(demo.RESTAURANTS), in_catalogue)
        self.assertEqual(len(self.venues), 11)
        self.assertIn(sample_data.DEMO_VENUE_FIRM, in_catalogue)

    def test_halls_layouts_and_tables(self):
        limit = Setting.objects.get(key="layouts_per_hall").value_int
        for firm in self.venues:
            with self.subTest(firm=firm.name):
                halls = list(firm.halls.all())
                self.assertIn(len(halls), (1, 2))
                for hall in halls:
                    layouts = list(hall.layouts.all())
                    self.assertIn(len(layouts), range(1, min(2, limit) + 1))
                    for layout in layouts:
                        tables = list(layout.tables.all())
                        self.assertEqual([table.is_head for table in tables].count(True), 1)
                        self.assertTrue(all(table.seats >= 1 for table in tables))
                        for table in tables:
                            # Всяка маса е вътре в залата, всяка на свое място.
                            self.assertLess(table.x_cm, hall.width_cm)
                            self.assertLess(table.y_cm, hall.length_cm)
                        places = {(table.x_cm, table.y_cm) for table in tables}
                        self.assertEqual(len(places), len(tables))

    def test_the_restaurants_differ_in_seats_price_garden_and_parking(self):
        facts = [VenueFacts.objects.get(business=firm) for firm in self.venues]
        seats = [row.seats_max for row in facts]
        self.assertEqual((min(seats), max(seats)), (60, 350))
        prices = [row.price_per_person_from for row in facts]
        self.assertEqual((min(prices), max(prices)), (Decimal("35.00"), Decimal("75.00")))
        self.assertTrue(all(isinstance(price, Decimal) for price in prices))
        kinds = {(row.has_garden, row.has_parking) for row in facts}
        self.assertEqual(kinds, {(True, True), (True, False), (False, True), (False, False)})

    def test_menus_dishes_and_allergens(self):
        children, others = set(), set()
        for firm in self.venues:
            menus = list(firm.menus.all())
            with self.subTest(firm=firm.name):
                self.assertGreaterEqual(len(menus), 2)
                self.assertTrue(all(menu.is_active for menu in menus))
            for menu in menus:
                dishes = list(menu.items.all())
                with self.subTest(firm=firm.name, menu=menu.name):
                    self.assertIn(len(dishes), range(6, 11))
                    self.assertGreaterEqual(len({dish.course for dish in dishes}), 3)
                    for dish in dishes:
                        self.assertLessEqual(set(dish.allergens), set(ALLERGEN_CODES))
                    self.assertTrue(any(dish.allergens for dish in dishes))
                if menu.variant == MenuVariant.CHILD:
                    children.add(firm.pk)
                    adult = VenueFacts.objects.get(business=firm).price_per_person_from
                    self.assertLess(menu.price_per_person, adult)
                elif menu.variant in OTHER_VARIANTS:
                    others.add(firm.pk)
        self.assertGreaterEqual(len(children), 3)
        self.assertGreaterEqual(len(others), 3)

    def test_two_restaurants_have_unchecked_allergens_and_the_trial_one_has_both(self):
        unchecked = {
            firm.name
            for firm in self.venues
            if not firm.menus.filter(allergens_confirmed_at__isnull=False).exists()
        }
        self.assertEqual(unchecked, UNCHECKED)
        trial = Business.objects.get(is_demo=True, name=sample_data.DEMO_VENUE_FIRM)
        states = {menu.allergens_confirmed_at is None for menu in trial.menus.all()}
        self.assertEqual(states, {True, False})

    def test_only_the_trial_restaurant_shows_its_hall_prices(self):
        shown, hidden = set(), set()
        for hall in Hall.objects.filter(business__is_demo=True).select_related("business"):
            (shown if hall.prices_public else hidden).add(hall.business.name)
        # На живия сайт се виждат и двете състояния.
        self.assertEqual(shown, {sample_data.DEMO_VENUE_FIRM})
        self.assertEqual(shown & hidden, set())
        self.assertGreaterEqual(len(hidden), 2)

    def test_terms_are_filled_varied_and_valid(self):
        rows = []
        for firm in self.venues:
            with self.subTest(firm=firm.name):
                terms = VenueTerms.objects.get(business=firm)
                terms.full_clean()
                self.assertTrue(terms.has_answers)
                rows.append(terms)
        for field in ("own_drinks", "outside_cake", "outside_catering", "final_count_days"):
            with self.subTest(field=field):
                self.assertGreaterEqual(len({getattr(terms, field) for terms in rows}), 3)
        self.assertEqual({terms.has_kitchen for terms in rows}, {True, False})

    def test_the_services_of_the_firm_are_its_menus_with_the_same_prices(self):
        for firm in self.venues:
            with self.subTest(firm=firm.name):
                # Всички менюта за възрастни — и вегетарианското, и постното; без детското.
                menus = firm.menus.exclude(variant=MenuVariant.CHILD)
                self.assertEqual(
                    set(firm.packages.values_list("name", "price")),
                    set(menus.values_list("name", "price_per_person")),
                )
                facts = VenueFacts.objects.get(business=firm)
                self.assertEqual(firm.price_from, facts.price_per_person_from)
                # И горният край на „Цени“ е меню от страницата, не общ таван.
                dearest = max(menu.price_per_person for menu in menus)
                self.assertEqual(firm.price_to, dearest)


class SampleRestaurantSearchTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        sample_data.seed()

    def found(self, **query) -> set[str]:
        response = self.client.get(SEARCH, {"category": "venue", **query})
        self.assertEqual(response.status_code, 200)
        return {row["name"].split("„")[1].rstrip("“") for row in response.json()["results"]}

    def test_every_sample_restaurant_comes_with_its_numbers(self):
        rows = self.client.get(SEARCH, {"category": "venue"}).json()["results"]
        self.assertEqual(len(rows), 11)
        for row in rows:
            with self.subTest(firm=row["name"]):
                facts = row["venue_facts"]
                for name in ("seats_min", "seats_max", "price_per_person_from"):
                    self.assertIsNotNone(facts[name])

    def test_the_filters_separate_the_restaurants(self):
        cases = {
            "seats=150": (
                {"seats": 150},
                {"Липите", "Бялата роза", "Чайката", "Пясъка", "Кайлъка"},
            ),
            "garden=1": (
                {"garden": 1},
                {"Липите", "Тепетата", "Морски бряг", "Пясъка", "Липова алея", "Кайлъка"},
            ),
            "parking=1": (
                {"parking": 1},
                {"Липите", "Бялата роза", "Чайката", "Пясъка", "Кайлъка", "Боровете"},
            ),
            "price_to=45": (
                {"price_to": 45},
                {"Тепетата", "Пясъка", "Дунавски кът", "Липова алея", "Кайлъка"},
            ),
        }
        for label, (query, expected) in cases.items():
            with self.subTest(label):
                self.assertEqual(self.found(**query), expected)

    def test_anyone_reads_halls_menus_and_terms_without_unchecked_allergens(self):
        couple = make_user("dvoika@example.com")
        for signed_in in (None, couple):
            self.client.force_authenticate(signed_in)
            for part in ("Липите", "Морски бряг"):
                firm = firm_named(part)
                base = f"{SEARCH}{firm.pk}/"
                with self.subTest(signed_in=bool(signed_in), firm=part):
                    halls = self.client.get(f"{base}halls/")
                    self.assertEqual(halls.status_code, 200)
                    self.assertGreater(halls.json()[0]["layouts"][0]["capacity"], 0)
                    terms = self.client.get(f"{base}terms/")
                    self.assertIs(terms.json()["answered"], True)
                    menus = self.client.get(f"{base}menus/").json()
                    self.assertEqual(len(menus), firm.menus.count())
                    for menu in menus:
                        marks = [dish["allergens"] for dish in menu["items"]]
                        if menu["allergens_confirmed"]:
                            self.assertTrue(all(isinstance(mark, list) for mark in marks))
                        else:
                            self.assertEqual(set(marks), {None})
                    confirmed = {menu["allergens_confirmed"] for menu in menus}
                    self.assertEqual(confirmed, {True, False} if part == "Липите" else {False})


class SampleRestaurantAgainTests(TestCase):
    def setUp(self):
        sample_data.seed()

    def test_running_twice_changes_nothing_and_makes_no_doubles(self):
        before = venue_rows()
        report = sample_data.seed()
        self.assertEqual(venue_rows(), before)
        self.assertEqual((report.firms.updated, report.firms.unchanged), (0, 60))

    def test_changed_rows_are_brought_back_in_place(self):
        firm = firm_named("Липите")
        hall = firm.halls.order_by("pk").first()
        layout = hall.layouts.order_by("pk").first()
        confirmed = firm.menus.get(name="Меню „Класика“")
        unchecked = firm.menus.get(name="Вегетарианско меню")
        kept = (hall.pk, layout.pk, confirmed.pk, unchecked.pk)

        def state():
            return (
                (hall.width_cm, hall.rental_price, hall.min_spend),
                sorted(layout.tables.values_list("label", "seats", "is_head", "x_cm", "y_cm")),
                sorted(firm.halls.values_list("name", flat=True)),
                sorted(HallLayout.objects.filter(hall__business=firm).values_list("name")),
                list(firm.menus.order_by("name").values_list("name", "price_per_person")),
                list(confirmed.items.values_list("name", "allergens", "course", "order")),
                VenueTerms.objects.filter(business=firm).values(*VenueTerms.ANSWERS).get(),
                VenueFacts.objects.filter(business=firm)
                .values("seats_min", "seats_max", "price_per_person_from", "has_garden")
                .get(),
            )

        described = state()
        Hall.objects.filter(pk=hall.pk).update(width_cm=100)
        layout.tables.get(label="1").delete()
        table = layout.tables.get(label="2")
        table.seats = 99
        table.save()
        layout.tables.create(label="Излишна", seats=2)
        firm.halls.create(name="Чужда зала")
        hall.layouts.create(name="Чужда подредба")
        confirmed.price_per_person = Decimal("1.00")
        confirmed.save()
        dish = confirmed.items.get(name="Шопска салата")
        dish.allergens = []
        dish.save()
        confirmed.items.get(name="Сватбена торта").delete()
        confirmed.items.create(name="Чуждо ястие")
        firm.menus.create(name="Чуждо меню", price_per_person=Decimal("2.00"))
        Menu.objects.filter(pk=unchecked.pk).update(allergens_confirmed_at=timezone.now())
        VenueTerms.objects.filter(business=firm).update(final_count_days=300)
        VenueFacts.objects.filter(business=firm).update(has_garden=False, seats_max=1)

        report = sample_data.seed()
        for row in (hall, layout, confirmed, unchecked):
            row.refresh_from_db()
        self.assertEqual(state(), described)
        self.assertEqual((hall.pk, layout.pk, confirmed.pk, unchecked.pk), kept)
        self.assertIsNotNone(confirmed.allergens_confirmed_at)
        self.assertIsNone(unchecked.allergens_confirmed_at)
        self.assertEqual(report.firms.updated, 1)
        self.assertEqual(sample_data.seed().firms.updated, 0)

    def test_sync_brings_old_sample_halls_to_the_described_switch(self):
        # Както след миграцията на живо: всяка зала е тръгнала „при запитване“.
        Hall.objects.update(prices_public=False)
        # Ресторантът на друг пример пък е бил отворен на ръка.
        other = firm_named("Боровете")
        with override_settings(DEMO_DATA=True):
            call_command("seed_demo", "--sync", stdout=StringIO())
            trial = Hall.objects.filter(business__name=sample_data.DEMO_VENUE_FIRM)
            self.assertEqual(set(trial.values_list("prices_public", flat=True)), {True})
            Hall.objects.filter(business=other).update(prices_public=True)
            call_command("seed_demo", "--sync", stdout=StringIO())
            self.assertFalse(other.halls.filter(prices_public=True).exists())
            before = venue_rows()
            call_command("seed_demo", "--sync", stdout=StringIO())
        self.assertEqual(venue_rows(), before)

    def test_a_missing_part_alone_is_noticed(self):
        firm = firm_named("Боровете")
        VenueTerms.objects.filter(business=firm).delete()
        self.assertEqual(sample_data.seed().firms.updated, 1)
        self.assertTrue(VenueTerms.objects.filter(business=firm).exists())

    def test_the_choice_of_a_wedding_survives_the_next_seed(self):
        firm = firm_named("Пясъка")
        layout = HallLayout.objects.get(hall__business=firm)
        menu = firm.menus.get(name="Морско меню")
        wedding = Wedding.objects.create(
            owner=make_user("dvoika@example.com"),
            title="Истинска",
            date=timezone.localdate() + timedelta(days=200),
            venue=firm,
            layout=layout,
            menu=menu,
        )
        Menu.objects.filter(pk=menu.pk).update(description="Друго")
        sample_data.seed()
        wedding.refresh_from_db()
        self.assertEqual((wedding.layout_id, wedding.menu_id), (layout.pk, menu.pk))

    def test_the_limit_of_layouts_per_hall_is_respected(self):
        setting = Setting.objects.get(key="layouts_per_hall")
        setting.value_int = 1
        setting.save()
        sample_data.seed()
        for hall in Hall.objects.all():
            self.assertEqual(hall.layouts.count(), 1)
        # Остава най-голямата подредба.
        facts = VenueFacts.objects.get(business=firm_named("Бялата роза"))
        self.assertEqual(facts.seats_max, 350)

    def test_an_older_database_gives_the_trial_restaurant_its_firm(self):
        owner = User.objects.get(email=sample_data.DEMO_FIRMS_EMAIL)
        firm = firm_named("Липите")
        Business.objects.filter(pk=firm.pk).update(owner=owner)
        User.objects.filter(email=sample_data.DEMO_VENUE_EMAIL).delete()
        before = venue_rows()
        report = sample_data.seed()
        firm.refresh_from_db()
        self.assertEqual(firm.owner.email, sample_data.DEMO_VENUE_EMAIL)
        self.assertEqual((report.firms.created, report.firms.updated), (0, 1))
        self.assertEqual(venue_rows(), before)


class SampleRestaurantRemoveTests(TestCase):
    def setUp(self):
        sample_data.seed()

    def assertNothingLeft(self):
        for key, rows in venue_rows().items():
            with self.subTest(table=key):
                self.assertEqual(rows, [])
        self.assertFalse(Business.objects.filter(is_demo=True).exists())

    def test_remove_takes_the_venue_data_with_the_firms(self):
        sample_data.remove()
        self.assertNothingLeft()

    @override_settings(DEMO_DATA=False)
    def test_sync_with_demo_data_off_removes_it_all(self):
        call_command("seed_demo", "--sync", stdout=StringIO(), stderr=StringIO())
        self.assertNothingLeft()
        self.assertFalse(User.objects.filter(email=sample_data.DEMO_VENUE_EMAIL).exists())

    @override_settings(DEMO_DATA=True)
    def test_sync_with_demo_data_on_keeps_it_as_it_is(self):
        before = venue_rows()
        call_command("seed_demo", "--sync", stdout=StringIO(), stderr=StringIO())
        self.assertEqual(venue_rows(), before)
