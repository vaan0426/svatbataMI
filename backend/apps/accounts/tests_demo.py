"""Проби за пробните данни (seed_demo), входа с пробния профил (demo-token),
главния администратор (ensure_admin) и стъпките при качване (build.sh, render.yaml)."""

import logging
import os
import re
import shutil
import subprocess
from datetime import date, timedelta
from decimal import Decimal
from io import StringIO
from unittest import mock

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core import mail as django_mail
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.geo import distance_km
from apps.core.services import country_time_zone
from apps.deals.models import Deal
from apps.directory.models import (
    Business,
    BusinessCoverage,
    BusinessPhoto,
    BusinessStatus,
    BusyDate,
    City,
    ServiceCategory,
    ServicePackage,
)
from apps.directory.testing import city, make_business
from apps.inquiries import services as inquiries
from apps.inquiries.models import Inquiry, InquiryRecipient, Offer, OfferStatus
from apps.inquiries.testing import make_inquiry, offer_fields
from apps.venues.models import Hall, Menu
from apps.venues.tests_demo import venue_rows
from apps.weddings.models import Wedding

from . import demo, services
from .authentication import ALLOWED_FOR_DEMO, DemoAwareJWTAuthentication
from .models import AccountKind, Role, User
from .testing import make_user

KEY = "proben-klyuch-za-sayta-0123456789abcdef"
DEMO_TOKEN = "/api/auth/demo-token/"
ME = "/api/auth/me/"
TOKEN = "/api/auth/token/"
REFRESH = "/api/auth/token/refresh/"
BIG_CITIES = ("sofia", "plovdiv", "varna", "burgas")
# Видовете, които идват затворени: пробни фирми от тях няма.
CLOSED_KINDS = {"winery", "drinks_trade", "pyro"}
NEW_OPEN_KINDS = ("host", "makeup_hair", "manicure", "flowers", "catering", "cake", "transport")
MUSIC_KINDS = ("singer", "orchestra", "singer_orchestra")
REPO = settings.BASE_DIR.parent


def today_bg():
    return timezone.now().astimezone(country_time_zone("BG")).date()


def snapshot() -> dict:
    """Всичко, което пробните данни пипат — за сравнение преди и след."""
    return {
        "users": list(
            User.objects.order_by("pk").values_list(
                "pk",
                "email",
                "password",
                "first_name",
                "last_name",
                "account_kind",
                "role",
                "phone",
                "country",
                "language",
                "is_active",
                "is_staff",
                "email_verified_at",
            )
        ),
        "firms": list(
            Business.objects.order_by("pk").values_list(
                "pk",
                "owner",
                "name",
                "category",
                "city",
                "description",
                "address",
                "latitude",
                "longitude",
                "price_from",
                "price_to",
                "status",
                "is_demo",
                "updated_at",
            )
        ),
        "coverage": list(
            BusinessCoverage.objects.order_by("business", "towns").values_list(
                "business", "scope", "towns", "updated_at"
            )
        ),
        "packages": list(
            ServicePackage.objects.order_by("pk").values_list(
                "pk", "business", "name", "price", "unit", "is_active", "updated_at"
            )
        ),
        "weddings": list(
            Wedding.objects.order_by("pk").values_list(
                "pk", "owner", "title", "date", "city", "budget_total", "updated_at"
            )
        ),
        "busy": list(BusyDate.objects.order_by("pk").values_list("pk", "business", "date", "note")),
    }


def run(*args, **options) -> tuple[str, str]:
    out, err = StringIO(), StringIO()
    call_command("seed_demo", *args, stdout=out, stderr=err, **options)
    return out.getvalue(), err.getvalue()


# --- seed_demo: какво прави --------------------------------------------------------------


class SampleCoverageTests(TestCase):
    def test_the_table_names_only_firms_that_travel(self):
        kinds = {nickname: category for _, category, _, nickname in demo.CATALOGUE}
        self.assertEqual(set(demo.SAMPLE_COVERAGE) - set(kinds), set())
        self.assertNotIn(
            ServiceCategory.VENUE, {kinds[name] for name in demo.SAMPLE_COVERAGE}
        )
        slugs = {slug for slug, *_ in demo.CATALOGUE}
        for towns in demo.SAMPLE_COVERAGE.values():
            if towns != "country":
                self.assertEqual(set(towns) - slugs, set())

    def test_every_kind_of_coverage_is_seeded_and_put_back(self):
        demo.seed()
        rows = BusinessCoverage.objects.all()
        self.assertEqual(rows.count(), len(demo.SAMPLE_COVERAGE))
        self.assertEqual({row.scope for row in rows}, {"towns", "country"})
        self.assertFalse(rows.filter(business__category=ServiceCategory.VENUE).exists())
        self.assertTrue(
            Business.objects.filter(is_demo=True, coverage__isnull=True).exists()
        )
        changed = rows.get(business__name="Примерно фото студио „Светлина“")
        changed.towns.set([city("varna")])
        own = Business.objects.get(name="Примерна украса „Божур“")
        BusinessCoverage.objects.filter(business=own).delete()
        extra = Business.objects.get(name="Примерен салон за рокли „Дантела“")
        BusinessCoverage.objects.create(business=extra, scope="country")
        self.assertEqual(demo.seed().firms.updated, 3)
        self.assertEqual(
            [town.slug for town in changed.towns.order_by("id")],
            ["plovdiv", "pleven", "blagoevgrad"],
        )
        self.assertTrue(BusinessCoverage.objects.filter(business=own).exists())
        self.assertFalse(BusinessCoverage.objects.filter(business=extra).exists())


class SeedTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.report = demo.seed()
        cls.firms = list(Business.objects.filter(is_demo=True).select_related("city", "owner"))

    def test_about_fifty_firms_of_every_open_kind_in_every_seeded_city(self):
        self.assertEqual(len(self.firms), 60)
        self.assertEqual(self.report.firms.created, 60)
        self.assertEqual(
            {firm.category for firm in self.firms},
            set(ServiceCategory.values) - CLOSED_KINDS,
        )
        self.assertEqual(
            {firm.city.slug for firm in self.firms}, set(City.objects.values_list("slug", flat=True))
        )
        per_city = {}
        for firm in self.firms:
            per_city[firm.city.slug] = per_city.get(firm.city.slug, 0) + 1
        smaller = max(count for slug, count in per_city.items() if slug not in BIG_CITIES)
        for slug in BIG_CITIES:
            self.assertGreater(per_city[slug], smaller, slug)

    def test_every_new_open_kind_has_two_firms_in_different_cities(self):
        for kind in NEW_OPEN_KINDS + MUSIC_KINDS:
            with self.subTest(kind=kind):
                cities = [firm.city.slug for firm in self.firms if firm.category == kind]
                self.assertEqual(len(cities), 2)
                self.assertEqual(len(set(cities)), 2)

    def test_firms_are_approved_demo_and_belong_to_the_demo_business_account(self):
        owner = User.objects.get(email=demo.DEMO_FIRMS_EMAIL)
        restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        for firm in self.firms:
            with self.subTest(firm=firm.name):
                self.assertTrue(firm.is_approved)
                self.assertTrue(firm.is_demo)
                # Една фирма е на пробния профил на ресторант, другите — общи.
                expected = restaurant if firm.name == demo.DEMO_VENUE_FIRM else owner
                self.assertEqual(firm.owner, expected)
        # Видими са за младоженците по общото правило.
        self.assertEqual(Business.objects.approved().filter(is_demo=True).count(), 60)
        self.assertEqual(owner.account_kind, AccountKind.BUSINESS)
        self.assertFalse(owner.has_usable_password())
        self.assertFalse(owner.is_staff or owner.is_superuser)

    def test_firms_say_plainly_that_they_are_samples(self):
        names = [firm.name for firm in self.firms]
        self.assertEqual(len(names), len(set(names)))
        for firm in self.firms:
            with self.subTest(firm=firm.name):
                self.assertRegex(firm.name, r"^Пример(ен|на|но) .+ „.+“$")
                self.assertIn("Примерна фирма", firm.description)
                self.assertIn("не е истинска", firm.description)
                # Едно изречение.
                self.assertEqual(firm.description.count("."), 1)
                self.assertTrue(firm.description.endswith("."))
                self.assertIn(firm.city.name, firm.address)

    def test_no_photos_no_phones_no_e_mails_no_websites(self):
        self.assertFalse(BusinessPhoto.objects.filter(business__is_demo=True).exists())
        for firm in self.firms:
            with self.subTest(firm=firm.name):
                self.assertEqual(firm.phone, "")
                self.assertEqual(firm.website, "")
                self.assertNotIn("@", firm.description + firm.address)

    def test_coordinates_are_near_the_centre_and_not_all_the_same(self):
        for firm in self.firms:
            with self.subTest(firm=firm.name):
                away = distance_km(
                    firm.city.latitude, firm.city.longitude, firm.latitude, firm.longitude
                )
                self.assertLess(away, 5)
        places = {(firm.latitude, firm.longitude) for firm in self.firms}
        self.assertEqual(len(places), len(self.firms))

    def test_prices_are_in_euro_and_the_packages_fit_the_range(self):
        for firm in self.firms:
            with self.subTest(firm=firm.name):
                packages = [p for p in firm.packages.all() if p.price is not None]
                self.assertIn(len(packages), (1, 2, 3))
                self.assertTrue(all(package.is_active for package in packages))
                self.assertEqual(firm.currency, "EUR")
                self.assertIsInstance(firm.price_from, Decimal)
                self.assertLessEqual(firm.price_from, firm.price_to)
                for package in packages:
                    self.assertGreater(package.price, 0)
                    self.assertGreaterEqual(package.price, firm.price_from)
                    self.assertLessEqual(package.price, firm.price_to)
        counts = {firm.packages.filter(price__isnull=False).count() for firm in self.firms}
        self.assertEqual(counts, {1, 2, 3})

    def test_two_sample_firms_have_a_service_on_request(self):
        rows = ServicePackage.objects.filter(business__is_demo=True, price__isnull=True)
        self.assertEqual(
            {(row.business.name, row.name, row.unit) for row in rows},
            {
                ("Примерно фото студио „Светлина“", "Фотосесия извън града", ""),
                ("Примерна сватбена агенция „Два пръстена“", "Сватба в чужбина", ""),
            },
        )
        for row in rows:
            with self.subTest(firm=row.business.name):
                # До услуги с цена, накрая на списъка; ресторант няма такава.
                others = row.business.packages.exclude(pk=row.pk)
                self.assertTrue(others.exists())
                self.assertTrue(all(other.price for other in others))
                self.assertGreater(row.order, max(other.order for other in others))
                self.assertNotEqual(row.business.category, ServiceCategory.VENUE)
                self.assertNotIn("примерна цена", row.description)

    def test_the_demo_couple(self):
        couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        self.assertEqual(couple.email, "demo@svatbatami.example")
        self.assertEqual(couple.account_kind, AccountKind.PERSONAL)
        self.assertEqual(couple.role, Role.COUPLE)
        self.assertEqual(couple.first_name, "Елена")
        self.assertTrue(couple.email_verified)
        self.assertFalse(couple.has_usable_password())
        self.assertFalse(couple.is_staff or couple.is_superuser)
        self.assertTrue(couple.is_active)
        self.assertEqual(demo.demo_couple(), couple)

    def test_the_demo_wedding(self):
        couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        wedding = Wedding.objects.get(owner=couple)
        self.assertTrue(self.report.wedding_created)
        self.assertIn("Елена", wedding.title)
        self.assertIn("Георги", wedding.title)
        self.assertEqual(wedding.city.slug, "sofia")
        ahead = (wedding.date - today_bg()).days
        self.assertTrue(255 <= ahead <= 285, ahead)
        self.assertEqual(wedding.budget_total, Decimal("18000.00"))
        self.assertEqual(wedding.currency, "EUR")
        self.assertTrue(wedding.is_active)

    def test_search_shows_the_demo_firms_with_the_mark(self):
        response = self.client.get("/api/businesses/", {"city": "sofia", "category": "venue"})
        rows = response.json()["results"]
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(row["is_demo"] is True for row in rows))
        near = self.client.get("/api/businesses/", {"lat": 42.6977, "lon": 23.3219, "radius_km": 5})
        self.assertEqual(near.json()["count"], 12)


class SeedAgainTests(TestCase):
    def test_running_twice_changes_nothing(self):
        demo.seed()
        before = snapshot()
        report = demo.seed()
        self.assertEqual(snapshot(), before)
        self.assertEqual(report.firms.created + report.firms.updated + report.firms.removed, 0)
        self.assertEqual(report.firms.unchanged, 60)
        self.assertEqual(report.accounts.created + report.accounts.updated, 0)
        self.assertFalse(report.wedding_created)

    def test_seeding_again_brings_back_a_service_on_request(self):
        demo.seed()
        row = ServicePackage.objects.get(business__is_demo=True, name="Сватба в чужбина")
        row.price, row.unit = Decimal("5.00"), "hour"
        row.save()
        demo.seed()
        row.refresh_from_db()
        self.assertEqual((row.price, row.unit), (None, ""))

    def test_changes_made_by_visitors_are_brought_back_without_touching_the_password(self):
        demo.seed()
        couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        password = couple.password
        couple.first_name, couple.phone = "Хакер", "0888"
        couple.save(update_fields=["first_name", "phone"])
        firm = Business.objects.filter(is_demo=True).first()
        firm.description = "Друго"
        firm.save(update_fields=["description"])
        firm.packages.first().delete()
        firm.packages.create(name="Чужда услуга", price=Decimal("1.00"))

        report = demo.seed()
        couple.refresh_from_db()
        firm.refresh_from_db()
        self.assertEqual(couple.first_name, "Елена")
        self.assertEqual(couple.phone, "")
        # Нова парола би спряла входовете на всички, които разглеждат в момента.
        self.assertEqual(couple.password, password)
        self.assertIn("Примерна фирма", firm.description)
        self.assertFalse(firm.packages.filter(name="Чужда услуга").exists())
        self.assertEqual(report.firms.updated, 1)
        self.assertEqual(report.accounts.updated, 1)
        self.assertEqual(demo.seed().firms.updated, 0)

    def test_the_wedding_of_the_couple_is_not_touched_once_there_is_one(self):
        demo.seed()
        wedding = Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)
        wedding.title = "Променено от посетител"
        wedding.save()
        demo.seed()
        self.assertEqual(Wedding.objects.filter(owner__email=demo.DEMO_COUPLE_EMAIL).count(), 1)
        wedding.refresh_from_db()
        self.assertEqual(wedding.title, "Променено от посетител")

    def test_old_demo_firm_no_longer_in_the_list_is_removed(self):
        demo.seed()
        owner = User.objects.get(email=demo.DEMO_FIRMS_EMAIL)
        old = make_business(owner, "Примерна стара фирма „Вчера“", is_demo=True)
        real = make_business(owner, "Истинска фирма на профила")
        report = demo.seed()
        self.assertEqual(report.firms.removed, 1)
        self.assertFalse(Business.objects.filter(pk=old.pk).exists())
        self.assertTrue(Business.objects.filter(pk=real.pk).exists())

    def test_a_city_that_is_missing_is_skipped_and_reported(self):
        City.objects.filter(slug="pleven").delete()
        report = demo.seed()
        self.assertEqual(report.skipped_cities, ("pleven",))
        self.assertEqual(Business.objects.filter(is_demo=True).count(), 56)

    def test_an_account_with_the_demo_e_mail_that_is_not_a_demo_one_is_left_alone(self):
        for extra in ({"password": "Istinska-parola-2026"}, {"is_staff": True}):
            with self.subTest(**{key: str(value) for key, value in extra.items()}):
                person = make_user(demo.DEMO_COUPLE_EMAIL, first_name="Някой", **extra)
                before = snapshot()
                with self.assertRaises(demo.DemoError):
                    demo.seed()
                with self.assertRaises(demo.DemoError):
                    demo.remove()
                # Нищо не е направено и нищо не е пипнато.
                self.assertEqual(snapshot(), before)
                person.delete()


# --- Заетите дни и редът на услугите на пробния ресторант -------------------------------


class SeedBusyDaysTests(TestCase):
    TODAY = date(2027, 3, 1)

    def setUp(self):
        demo.seed(today=self.TODAY)
        self.firm = Business.objects.get(name=demo.DEMO_VENUE_FIRM)

    def days(self):
        return list(self.firm.busy_dates.order_by("date").values_list("date", "note"))

    def test_only_the_trial_restaurant_has_sample_busy_days(self):
        self.assertEqual(set(BusyDate.objects.values_list("business", flat=True)), {self.firm.pk})
        days = self.days()
        self.assertGreater(len(days), 10)
        for day, note in days:
            with self.subTest(day=day):
                self.assertEqual(day.weekday(), 5)
                self.assertEqual(day.isocalendar().week % 3, 0)
                self.assertTrue(self.TODAY <= day <= self.TODAY + timedelta(days=366))
                self.assertIn(note, demo.BUSY_NOTES)
        # Бележките не носят нищо за двойката.
        self.assertNotIn("Елена", " ".join(note for _, note in days))

    def test_the_days_follow_the_calendar_and_not_the_day_of_the_run(self):
        first = dict(self.days())
        demo.seed(today=self.TODAY + timedelta(days=30))
        later = dict(self.days())
        for day, note in first.items():
            self.assertEqual(later[day], note, day)
        self.assertGreaterEqual(len(later), len(first))
        demo.seed(today=self.TODAY + timedelta(days=30))
        self.assertEqual(dict(self.days()), later)

    def test_the_days_are_brought_back_and_the_past_is_left_alone(self):
        wanted = self.days()
        past = BusyDate.objects.create(business=self.firm, date=date(2027, 2, 2), note="Минал")
        BusyDate.objects.create(business=self.firm, date=date(2027, 3, 2), note="Чужд")
        BusyDate.objects.filter(business=self.firm, date=wanted[0][0]).update(note="Друго")
        BusyDate.objects.filter(business=self.firm, date=wanted[1][0]).delete()
        demo.seed(today=self.TODAY)
        self.assertEqual(self.days(), [(past.date, "Минал"), *wanted])

    def test_the_services_are_in_the_order_of_the_plan(self):
        ServicePackage.objects.filter(business__is_demo=True).update(order=0)
        demo.seed(today=self.TODAY)
        for firm in Business.objects.filter(is_demo=True):
            places = [package.order for package in firm.packages.order_by("order", "id")]
            self.assertEqual(places, list(range(1, len(places) + 1)), firm.name)

    def test_the_trial_restaurant_shows_a_filled_page(self):
        client = APIClient()
        client.force_authenticate(User.objects.get(email=demo.DEMO_VENUE_EMAIL))
        base = f"/api/businesses/{self.firm.pk}/"
        page = client.get(base + "page/").json()
        self.assertEqual((page["status"], page["is_demo"], page["decision"]), ("approved", True, None))
        # Телефон не му измисляме.
        self.assertEqual((page["phone"], page["missing"]), ("", ["phone"]))
        self.assertGreater(len(client.get(base + "packages/").json()), 0)
        shown = client.get(base + "busy-dates/", {"from": "2027-03-01", "to": "2028-02-28"})
        self.assertEqual(shown.status_code, 200)
        self.assertEqual(len(shown.json()["dates"]), len(self.days()))


class SeedBusyDaysAndWeddingTests(TestCase):
    """Пробната двойка е избрала пробния ресторант („Датата е свободна“): двата пробни
    профила не бива да си противоречат за деня на сватбата."""

    # От този ден пробната сватба се пада в събота, която правилото отбелязва.
    TODAY = date(2027, 1, 5)
    WEDDING_DAY = date(2027, 10, 2)

    def setUp(self):
        demo.seed(today=self.TODAY)
        self.firm = Business.objects.get(name=demo.DEMO_VENUE_FIRM)

    def assert_free_on_the_wedding_day(self):
        wedding = Wedding.objects.get(title=demo.WEDDING_TITLE)
        self.assertEqual(wedding.date, self.WEDDING_DAY)
        self.assertIn(self.WEDDING_DAY, demo.demo_busy_days(self.TODAY))
        self.assertFalse(self.firm.busy_dates.filter(date=wedding.date).exists())
        self.assertIn(self.firm, Business.objects.approved().free_on(wedding.date))
        # Останалите примерни дни си стоят.
        self.assertEqual(
            self.firm.busy_dates.count(), len(demo.demo_busy_days(self.TODAY)) - 1
        )

    def test_the_wedding_day_is_not_busy_and_a_second_run_changes_nothing(self):
        self.assert_free_on_the_wedding_day()
        before = snapshot()
        demo.seed(today=self.TODAY)
        self.assertEqual(snapshot(), before)

    def test_a_day_marked_on_the_wedding_date_is_freed_by_the_next_run(self):
        BusyDate.objects.update_or_create(
            business=self.firm, date=self.WEDDING_DAY, defaults={"note": "Фирмена вечеря"}
        )
        demo.seed(today=self.TODAY)
        self.assert_free_on_the_wedding_day()


# --- seed_demo --remove -----------------------------------------------------------------


class RemoveTests(TestCase):
    def setUp(self):
        self.someone = make_user("istinski@example.com")
        self.real_firm = make_business(self.someone, "Истински ресторант")
        # Фирма със знака, но на друг собственик, не е от пробните данни.
        self.marked_elsewhere = make_business(self.someone, "Чужда маркирана", is_demo=True)
        self.real_wedding = Wedding.objects.create(owner=self.someone, title="Истинска")
        demo.seed()

    def test_removes_exactly_what_seed_made(self):
        report = demo.remove()
        self.assertEqual(report.firms, 60)
        self.assertEqual(report.accounts, 3)
        self.assertEqual(report.weddings, 1)
        emails = [demo.DEMO_COUPLE_EMAIL, demo.DEMO_FIRMS_EMAIL, demo.DEMO_VENUE_EMAIL]
        self.assertFalse(User.objects.filter(email__in=emails).exists())
        self.assertEqual(
            set(Business.objects.values_list("pk", flat=True)),
            {self.real_firm.pk, self.marked_elsewhere.pk},
        )
        self.assertEqual(list(Wedding.objects.values_list("pk", flat=True)), [self.real_wedding.pk])
        self.assertEqual(ServicePackage.objects.count(), 0)
        self.assertEqual(City.objects.count(), 9)

    def test_second_remove_does_nothing(self):
        demo.remove()
        before = snapshot()
        report = demo.remove()
        self.assertEqual((report.firms, report.accounts, report.weddings), (0, 0, 0))
        self.assertEqual(snapshot(), before)

    def test_the_firms_account_stays_when_it_also_has_a_real_firm(self):
        owner = User.objects.get(email=demo.DEMO_FIRMS_EMAIL)
        kept = make_business(owner, "Истинска фирма на профила")
        report = demo.remove()
        self.assertTrue(report.kept_firms_account)
        self.assertTrue(User.objects.filter(pk=owner.pk).exists())
        self.assertTrue(Business.objects.filter(pk=kept.pk).exists())
        self.assertFalse(Business.objects.filter(owner=owner, is_demo=True).exists())

    def test_seed_after_remove_makes_everything_again(self):
        demo.remove()
        report = demo.seed()
        self.assertEqual(report.firms.created, 60)
        self.assertEqual(report.accounts.created, 3)


# --- Командата seed_demo ---------------------------------------------------------------


class SeedCommandTests(TestCase):
    def test_demo_data_is_off_by_default(self):
        self.assertIs(settings.DEMO_DATA, False)
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        self.assertIn('DEMO_DATA = False if TESTING else env_bool("DEMO_DATA", False)', source)

    def test_refuses_when_demo_data_is_off(self):
        for args in ((), ("--remove",)):
            with self.subTest(args=args):
                with self.assertRaisesMessage(CommandError, "DEMO_DATA"):
                    run(*args)
        self.assertFalse(User.objects.exists())
        self.assertFalse(Business.objects.exists())

    def test_if_enabled_does_nothing_and_does_not_fail_when_off(self):
        out, _ = run("--if-enabled")
        self.assertIn("switched off", out)
        self.assertFalse(User.objects.exists())
        self.assertFalse(Business.objects.exists())

    def test_force_runs_when_off(self):
        out, _ = run("--force")
        self.assertIn("60 created", out)
        self.assertEqual(Business.objects.filter(is_demo=True).count(), 60)
        out, _ = run("--force", "--remove")
        self.assertIn("60 demo businesses", out)
        self.assertFalse(Business.objects.exists())

    @override_settings(DEMO_DATA=True)
    def test_runs_when_on_and_twice_is_the_same(self):
        run()
        before = snapshot()
        out, _ = run("--if-enabled")
        self.assertIn("60 unchanged", out)
        self.assertEqual(snapshot(), before)
        run("--remove")
        self.assertFalse(User.objects.exists())

    @override_settings(DEMO_DATA=True)
    def test_account_that_is_not_a_demo_one_stops_the_command_with_a_reason(self):
        make_user(demo.DEMO_FIRMS_EMAIL, password="Istinska-parola-2026")
        with self.assertRaisesMessage(CommandError, demo.DEMO_FIRMS_EMAIL):
            run()
        self.assertFalse(Business.objects.exists())


# --- Входът с пробния профил ------------------------------------------------------------


@override_settings(DEMO_DATA=True, FRONTEND_PROXY_KEY=KEY)
class DemoTokenTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)

    def ask(self, method="post", key=KEY, **headers):
        if key is not None:
            headers["HTTP_X_FRONTEND_KEY"] = key
        return getattr(self.client, method)(DEMO_TOKEN, **headers)

    def assertRefused(self, response):
        self.assertEqual(response.status_code, 404)
        self.assertEqual(set(response.json()), {"detail"})

    def test_gives_the_keys_of_the_demo_couple(self):
        response = self.ask()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"access", "refresh"})
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
        me = self.client.get(ME).json()
        self.assertEqual(me["user"]["email"], demo.DEMO_COUPLE_EMAIL)
        self.assertEqual(me["user"]["account_kind"], "personal")
        self.assertEqual(len(me["weddings"]), 1)
        self.client.credentials()
        renewed = self.client.post(REFRESH, {"refresh": response.json()["refresh"]}, format="json")
        self.assertEqual(renewed.status_code, 200)

    def test_get_is_not_offered_any_more_and_gives_no_keys(self):
        # Дали входът се предлага, сайтът пита в GET /api/status/ (договор C1).
        # (По-рано тук GET отговаряше {"available": true}.)
        self.assertEqual(self.ask("get").status_code, 405)
        self.assertEqual(self.ask("get", key=None).status_code, 405)
        self.assertFalse(OutstandingToken.objects.exists())

    def test_404_without_the_key_or_with_a_wrong_one(self):
        for key in (None, "", "greshen", KEY + "x", KEY[:-1], KEY.upper()):
            with self.subTest(key=key):
                self.assertRefused(self.ask(key=key))
        self.assertFalse(OutstandingToken.objects.exists())

    def test_404_when_demo_data_is_off(self):
        with override_settings(DEMO_DATA=False):
            self.assertRefused(self.ask())

    def test_404_when_the_website_key_is_not_set_at_all(self):
        with override_settings(FRONTEND_PROXY_KEY=""):
            self.assertRefused(self.ask(key=""))
            self.assertRefused(self.ask(key=KEY))

    def test_404_when_there_is_no_demo_couple(self):
        demo.remove()
        self.assertRefused(self.ask())

    def test_404_when_the_account_is_not_a_demo_one_any_more(self):
        cases = (
            {"is_active": False},
            {"is_staff": True},
            {"account_kind": AccountKind.BUSINESS},
            {"email_verified_at": None},
        )
        for change in cases:
            with self.subTest(change=str(change)):
                User.objects.filter(pk=self.couple.pk).update(**change)
                self.assertRefused(self.ask())
                User.objects.filter(pk=self.couple.pk).update(
                    is_active=True,
                    is_staff=False,
                    account_kind=AccountKind.PERSONAL,
                    email_verified_at=timezone.now(),
                )
        self.couple.refresh_from_db()
        self.couple.set_password("Nyakoya-parola-2026")
        self.couple.save()
        self.assertRefused(self.ask())

    def test_refusals_look_the_same(self):
        refused = [self.ask(key="greshen").json()]
        with override_settings(DEMO_DATA=False):
            refused.append(self.ask().json())
        demo.remove()
        refused.append(self.ask().json())
        self.assertEqual(len({str(answer) for answer in refused}), 1)

    def test_shares_the_counter_with_the_login(self):
        cache.clear()
        self.addCleanup(cache.clear)
        patcher = mock.patch.dict(ScopedRateThrottle.THROTTLE_RATES, {"auth_token": "3/min"})
        patcher.start()
        self.addCleanup(patcher.stop)
        visitor = {"HTTP_X_CLIENT_IP": "198.51.100.20"}
        self.assertEqual(self.ask(**visitor).status_code, 200)
        login = self.client.post(
            TOKEN,
            {"email": "nyama@example.com", "password": "x"},
            format="json",
            HTTP_X_FRONTEND_KEY=KEY,
            **visitor,
        )
        self.assertEqual(login.status_code, 401)
        self.assertEqual(self.ask(**visitor).status_code, 200)
        self.assertEqual(self.ask(**visitor).status_code, 429)
        # Друг посетител зад същия сайт има свой брояч.
        self.assertEqual(self.ask(HTTP_X_CLIENT_IP="198.51.100.21").status_code, 200)
        # Без ключа измисленият адрес не значи нищо: и отказите (404) се броят
        # по истинския адрес, затова нов адрес всеки път не дава нови опити.
        statuses = [
            self.ask(key=None, HTTP_X_CLIENT_IP=f"192.0.2.{number}").status_code
            for number in range(4)
        ]
        self.assertEqual(statuses, [404, 404, 404, 429])


# --- „Кой съм аз“: новите полета ---------------------------------------------------------


class MeExtraFieldsTests(APITestCase):
    def test_me_shows_the_kind_role_phone_country_and_language(self):
        user = make_user(
            "firma@example.com",
            account_kind=AccountKind.BUSINESS,
            role=Role.VENDOR,
            phone="+359 88 000 0000",
            country="BG",
            language="bg",
        )
        self.client.force_authenticate(user)
        shown = self.client.get(ME).json()["user"]
        self.assertEqual(
            {name: shown[name] for name in ("account_kind", "role", "phone", "country", "language")},
            {
                "account_kind": "business",
                "role": "vendor",
                "phone": "+359 88 000 0000",
                "country": "BG",
                "language": "bg",
            },
        )
        # Старите полета са на мястото си.
        self.assertEqual(shown["names"], {"first_name": "", "last_name": ""})
        self.assertIs(shown["email_verified"], True)


# --- ensure_admin -----------------------------------------------------------------------


ADMIN_PASSWORD = "Glaven-Admin-Parola-2026!"


class CollectLogs(logging.Handler):
    def __init__(self):
        super().__init__(level=logging.DEBUG)
        self.messages = []

    def emit(self, record):
        self.messages.append(record.getMessage())


class EnsureAdminTests(TestCase):
    def run_with(self, **env) -> tuple[str, str, list[str]]:
        out, err = StringIO(), StringIO()
        handler = CollectLogs()
        root = logging.getLogger()
        old_level = root.level
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)
        try:
            with mock.patch.dict(os.environ, env):
                for name in ("ADMIN_EMAIL", "ADMIN_PASSWORD"):
                    if name not in env:
                        os.environ.pop(name, None)
                call_command("ensure_admin", stdout=out, stderr=err)
        finally:
            root.removeHandler(handler)
            root.setLevel(old_level)
        return out.getvalue(), err.getvalue(), handler.messages

    def assertPasswordNowhere(self, *texts):
        for text in texts:
            self.assertNotIn(ADMIN_PASSWORD, str(text))

    def test_creates_the_main_administrator(self):
        out, err, logs = self.run_with(ADMIN_EMAIL=" Boss@Example.com ", ADMIN_PASSWORD=ADMIN_PASSWORD)
        boss = User.objects.get()
        self.assertEqual(boss.email, "boss@example.com")
        self.assertTrue(boss.is_staff)
        self.assertTrue(boss.is_superuser)
        self.assertTrue(boss.email_verified)
        self.assertTrue(boss.check_password(ADMIN_PASSWORD))
        self.assertIn("boss@example.com", out)
        self.assertPasswordNowhere(out, err, logs)
        login = self.client.post(
            TOKEN, {"email": "boss@example.com", "password": ADMIN_PASSWORD}, format="json"
        )
        self.assertEqual(login.status_code, 200)

    def test_does_nothing_when_either_is_missing(self):
        for env in ({}, {"ADMIN_EMAIL": "boss@example.com"}, {"ADMIN_PASSWORD": ADMIN_PASSWORD},
                    {"ADMIN_EMAIL": "", "ADMIN_PASSWORD": ADMIN_PASSWORD},
                    {"ADMIN_EMAIL": "boss@example.com", "ADMIN_PASSWORD": ""}):
            with self.subTest(env=sorted(env)):
                out, err, logs = self.run_with(**env)
                self.assertIn("not set", out)
                self.assertFalse(User.objects.exists())
                self.assertPasswordNowhere(out, err, logs)

    def test_a_real_account_that_is_not_the_main_administrator_stops_with_a_reason(self):
        # Истински профил с този имейл (потвърден, от екипа или направен в
        # таблото) не се пипа, а командата казва ясно защо няма администратор.
        # (По-рано тук командата минаваше тихо с „already exists“.)
        cases = (
            {"password": "Staro-Parola-2025", "verified": False},
            {"password": "Staro-Parola-2025"},
            {"is_staff": True},
        )
        for extra in cases:
            with self.subTest(**{key: str(value) for key, value in extra.items()}):
                someone = make_user("boss@example.com", **extra)
                before = User.objects.values().get(pk=someone.pk)
                with self.assertRaises(CommandError) as raised:
                    self.run_with(ADMIN_EMAIL="BOSS@example.com", ADMIN_PASSWORD=ADMIN_PASSWORD)
                self.assertIn("boss@example.com", str(raised.exception))
                self.assertIn("not the main administrator", str(raised.exception))
                self.assertPasswordNowhere(raised.exception)
                self.assertEqual(User.objects.values().get(pk=someone.pk), before)
                self.assertEqual(User.objects.count(), 1)
                someone.delete()

    def test_an_existing_main_administrator_is_never_touched(self):
        boss = User.objects.create_superuser(email="boss@example.com", password="Staro-Parola-2025")
        before = User.objects.values().get(pk=boss.pk)
        out, err, logs = self.run_with(ADMIN_EMAIL="BOSS@example.com", ADMIN_PASSWORD=ADMIN_PASSWORD)
        self.assertEqual(User.objects.values().get(pk=boss.pk), before)
        self.assertIn("already exists", out)
        self.assertPasswordNowhere(out, err, logs)

    def test_an_unconfirmed_registration_on_the_e_mail_is_replaced(self):
        # Чужд човек се е регистрирал пръв с имейла на администратора и не е
        # потвърдил: това не е ничий профил и не пречи на администратора.
        services.register(
            email="boss@example.com",
            password="Chuzhda-Parola-2026!",
            account_kind=AccountKind.PERSONAL,
        )
        stranger = User.objects.get()
        self.assertTrue(services.is_unclaimed_registration(stranger))
        out, err, logs = self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=ADMIN_PASSWORD)
        boss = User.objects.get()
        self.assertNotEqual(boss.pk, stranger.pk)
        self.assertTrue(boss.is_superuser and boss.is_staff and boss.email_verified)
        self.assertTrue(boss.check_password(ADMIN_PASSWORD))
        self.assertFalse(boss.check_password("Chuzhda-Parola-2026!"))
        self.assertIn("unconfirmed registration", out)
        self.assertPasswordNowhere(out, err, logs)

    def test_a_weak_password_does_not_remove_the_unconfirmed_registration(self):
        services.register(
            email="boss@example.com",
            password="Chuzhda-Parola-2026!",
            account_kind=AccountKind.PERSONAL,
        )
        before = list(User.objects.values())
        with self.assertRaises(CommandError):
            self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD="12345678")
        self.assertEqual(list(User.objects.values()), before)

    def test_second_run_changes_nothing(self):
        self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=ADMIN_PASSWORD)
        before = list(User.objects.values())
        out, _, _ = self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD="Druga-Parola-2027!")
        self.assertEqual(list(User.objects.values()), before)
        self.assertIn("already exists", out)

    def test_weak_password_is_refused_without_showing_it(self):
        weak = "12345678"
        with self.assertRaises(CommandError) as raised:
            self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=weak)
        self.assertNotIn(weak, str(raised.exception))
        self.assertFalse(User.objects.exists())

    def test_a_password_pasted_with_spaces_or_quotes_around_it_is_refused(self):
        # С такава парола администраторът би се направил, но с „истинската“
        # никой не би влязъл — а готов администратор после не се пипа.
        for pasted in (
            f"{ADMIN_PASSWORD}\n",
            f" {ADMIN_PASSWORD}",
            f"{ADMIN_PASSWORD} ",
            f'"{ADMIN_PASSWORD}"',
            f"'{ADMIN_PASSWORD}'",
        ):
            with self.subTest(pasted=pasted.replace(ADMIN_PASSWORD, "<password>")):
                with self.assertRaises(CommandError) as raised:
                    self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=pasted)
                self.assertPasswordNowhere(raised.exception)
                self.assertIn("ADMIN_PASSWORD", str(raised.exception))
                self.assertFalse(User.objects.exists())

    def test_an_existing_administrator_is_left_alone_whatever_the_password_setting(self):
        self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=ADMIN_PASSWORD)
        out, _, _ = self.run_with(ADMIN_EMAIL="boss@example.com", ADMIN_PASSWORD=f"{ADMIN_PASSWORD} ")
        self.assertIn("already exists", out)
        self.assertTrue(User.objects.get().check_password(ADMIN_PASSWORD))

    def test_bad_e_mail_is_refused(self):
        with self.assertRaises(CommandError) as raised:
            self.run_with(ADMIN_EMAIL="ne-e-imeyl", ADMIN_PASSWORD=ADMIN_PASSWORD)
        self.assertPasswordNowhere(raised.exception)
        self.assertFalse(User.objects.exists())


# --- Качването в Render ------------------------------------------------------------------


class DeployStepsTests(TestCase):
    def build_lines(self) -> list[str]:
        return [
            line.strip()
            for line in (settings.BASE_DIR / "build.sh").read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]

    def test_build_runs_ensure_admin_after_migrate_and_then_syncs_the_demo_data(self):
        lines = self.build_lines()
        self.assertIn("set -o errexit", lines)
        migrate = lines.index("python manage.py migrate --no-input")
        self.assertTrue(lines[migrate + 1].startswith("python manage.py ensure_admin || echo "))
        self.assertTrue(lines[migrate + 2].startswith("python manage.py seed_demo --sync || echo "))
        self.assertTrue(
            lines[migrate + 3].startswith("python manage.py sweep_wedding_answers || echo ")
        )
        self.assertEqual(len(lines), migrate + 4)

    def test_build_says_which_database_is_used_before_it_touches_it(self):
        lines = self.build_lines()
        migrate = lines.index("python manage.py migrate --no-input")
        self.assertEqual(lines[migrate - 1], "python manage.py show_database")

    def test_the_optional_steps_never_stop_the_deploy(self):
        # С „|| echo …“ грешка в стъпката оставя ред в дневника, а качването
        # продължава. Тук стъпките се пускат наистина, с команда, която пада.
        bash = shutil.which("bash")
        # На Windows „bash“ в System32 е пускачът на WSL, не обикновен bash.
        if bash is None or re.search(r"system32|windowsapps", bash, re.IGNORECASE):
            self.skipTest("No plain bash on this computer.")
        for line in self.build_lines()[-3:]:
            with self.subTest(line=line.split(" || ")[0]):
                failing = line.replace("python manage.py", "false", 1)
                script = f"set -o errexit\n{failing}\necho DEPLOY-GOES-ON\n"
                done = subprocess.run(
                    [bash, "-c", script], capture_output=True, text=True, timeout=30
                )
                self.assertEqual(done.returncode, 0, done.stderr)
                self.assertIn("failed", done.stdout)
                self.assertIn("DEPLOY-GOES-ON", done.stdout)

    def test_render_has_the_new_settings_with_a_comment(self):
        text = (REPO / "render.yaml").read_text(encoding="utf-8")
        for key in ("ADMIN_EMAIL", "ADMIN_PASSWORD", "DEMO_DATA"):
            with self.subTest(key=key):
                self.assertRegex(text, rf"- key: {key}\n +sync: false\n")
        self.assertRegex(text, r"- key: FRONTEND_PROXY_KEY\n +generateValue: true\n")
        for key in ("ADMIN_EMAIL", "DEMO_DATA", "FRONTEND_PROXY_KEY"):
            with self.subTest(comment=key):
                before = text.split(f"- key: {key}")[0].rstrip().splitlines()[-1]
                self.assertTrue(before.strip().startswith("#"), key)
                self.assertRegex(before, r"[а-я]")

    def test_readme_lists_the_new_settings_and_commands(self):
        text = (REPO / "README.md").read_text(encoding="utf-8")
        for word in (
            "ADMIN_EMAIL",
            "ADMIN_PASSWORD",
            "DEMO_DATA",
            "FRONTEND_PROXY_KEY",
            "seed_demo",
            "seed_demo --remove",
            "ensure_admin",
        ):
            with self.subTest(word=word):
                self.assertIn(word, text)

    def test_the_demo_e_mails_are_in_the_reserved_example_domain(self):
        for email in (demo.DEMO_COUPLE_EMAIL, demo.DEMO_FIRMS_EMAIL):
            self.assertTrue(re.fullmatch(r"[a-z-]+@svatbatami\.example", email), email)

    def test_the_wedding_date_is_about_nine_months_ahead(self):
        self.assertTrue(
            timedelta(days=255) <= timedelta(days=demo.WEDDING_DAYS_AHEAD) <= timedelta(days=285)
        )


# --- Запазеният домейн и чуждите регистрации ---------------------------------------------


def unclaimed_registration(email: str) -> User:
    """Регистрация, която никой не е потвърдил — като направена през сайта."""
    user = make_user(
        email, verified=False, password="Chuzhda-Parola-2026!", terms_accepted_at=timezone.now()
    )
    assert services.is_unclaimed_registration(user)
    return user


class UnclaimedRegistrationOnDemoEmailTests(TestCase):
    def test_seed_replaces_it_with_the_demo_account(self):
        for email in (demo.DEMO_COUPLE_EMAIL, demo.DEMO_FIRMS_EMAIL):
            with self.subTest(email=email):
                stranger = unclaimed_registration(email)
                report = demo.seed()
                account = User.objects.get(email=email)
                self.assertNotEqual(account.pk, stranger.pk)
                self.assertFalse(account.has_usable_password())
                self.assertTrue(demo.looks_like_demo(account))
                self.assertEqual(Business.objects.filter(is_demo=True).count(), 60)
                self.assertGreaterEqual(report.accounts.created, 1)
                demo.remove()

    def test_seed_command_does_not_fail_because_of_it(self):
        unclaimed_registration(demo.DEMO_COUPLE_EMAIL)
        with override_settings(DEMO_DATA=True):
            run("--sync")
        self.assertIsNotNone(demo.demo_couple())

    def test_remove_takes_it_away_too(self):
        stranger = unclaimed_registration(demo.DEMO_COUPLE_EMAIL)
        someone = make_user("istinski@example.com")
        report = demo.remove()
        self.assertEqual(report.accounts, 1)
        self.assertFalse(User.objects.filter(pk=stranger.pk).exists())
        self.assertTrue(User.objects.filter(pk=someone.pk).exists())


class ReservedDomainTests(APITestCase):
    def register(self, email):
        return self.client.post(
            "/api/auth/register/",
            {
                "email": email,
                "password": "Dulga-Parola-2026!",
                "account_kind": "personal",
                "accept_terms": True,
            },
            format="json",
        )

    def test_registration_with_the_demo_domain_is_refused_on_the_email_field(self):
        for email in (
            demo.DEMO_COUPLE_EMAIL,
            demo.DEMO_FIRMS_EMAIL,
            "DEMO@SvatbataMI.example",
            " nyakoy@svatbatami.example ",
        ):
            with self.subTest(email=email):
                response = self.register(email)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.json()), {"email"})
        self.assertFalse(User.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_other_domains_are_not_touched(self):
        for email in ("maria@example.com", "maria@svatbatami.example.com", "a@mail.svatbatami.bg"):
            with self.subTest(email=email):
                self.assertEqual(self.register(email).status_code, 201)

    def test_new_password_and_new_letter_for_a_demo_e_mail_send_and_change_nothing(self):
        demo.seed()
        unclaimed_registration("drug@svatbatami.example")
        before = snapshot()
        answers = {}
        for path in ("/api/auth/password-reset/", "/api/auth/verify-email/resend/"):
            for email in (demo.DEMO_COUPLE_EMAIL, "drug@svatbatami.example"):
                with self.subTest(path=path, email=email):
                    response = self.client.post(path, {"email": email}, format="json")
                    self.assertEqual(response.status_code, 200)
                    answers.setdefault(path, set()).add(str(response.json()))
            # Същият отговор като за непознат имейл.
            unknown = self.client.post(path, {"email": "nyama@example.com"}, format="json")
            answers[path].add(str(unknown.json()))
            self.assertEqual(len(answers[path]), 1, path)
        self.assertEqual(django_mail.outbox, [])
        self.assertEqual(snapshot(), before)


# --- Датата на пробната сватба ----------------------------------------------------------


class DemoWeddingDateTests(TestCase):
    def test_a_date_that_comes_close_or_passed_is_moved_ahead_again(self):
        today = today_bg()
        demo.seed(today=today)
        wedding = Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)
        for old in (today - timedelta(days=30), today + timedelta(days=10), None):
            with self.subTest(old=old):
                Wedding.objects.filter(pk=wedding.pk).update(date=old)
                report = demo.seed(today=today)
                wedding.refresh_from_db()
                self.assertEqual(wedding.date, today + timedelta(days=demo.WEDDING_DAYS_AHEAD))
                self.assertIs(report.wedding_moved, True)
                self.assertIs(report.wedding_created, False)

    def test_a_date_far_enough_ahead_is_left_as_it_is(self):
        today = today_bg()
        demo.seed(today=today)
        wedding = Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)
        far = today + timedelta(days=demo.WEDDING_DAYS_MIN_AHEAD)
        Wedding.objects.filter(pk=wedding.pk).update(date=far)
        before = snapshot()
        report = demo.seed(today=today)
        self.assertIs(report.wedding_moved, False)
        self.assertEqual(snapshot(), before)

    def test_nine_months_later_the_demo_wedding_is_still_ahead(self):
        demo.seed()
        later = timezone.now() + timedelta(days=demo.WEDDING_DAYS_AHEAD + 5)
        with mock.patch("django.utils.timezone.now", return_value=later):
            out, _ = run("--force")
        wedding = Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)
        self.assertGreater(wedding.date, later.date())
        self.assertIn("moved ahead", out)

    def test_another_wedding_title_is_not_touched(self):
        today = today_bg()
        demo.seed(today=today)
        wedding = Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)
        past = today - timedelta(days=5)
        Wedding.objects.filter(pk=wedding.pk).update(title="Друга", date=past)
        self.assertIs(demo.seed(today=today).wedding_moved, False)
        wedding.refresh_from_db()
        self.assertEqual(wedding.date, past)



# --- seed_demo --sync (build.sh) --------------------------------------------------------


class SyncCommandTests(TestCase):
    @override_settings(DEMO_DATA=True)
    def test_on_creates_the_demo_data_and_twice_is_the_same(self):
        out, _ = run("--sync")
        self.assertIn("60 created", out)
        before = snapshot()
        run("--sync")
        self.assertEqual(snapshot(), before)

    def test_off_removes_the_demo_data_from_the_search(self):
        someone = make_user("istinski@example.com")
        real = make_business(someone, "Истински ресторант", city=city("sofia"))
        demo.seed()
        self.assertEqual(Business.objects.filter(is_demo=True).count(), 60)
        out, _ = run("--sync")
        self.assertIn("switched off", out)
        self.assertIn("60 demo businesses", out)
        self.assertFalse(Business.objects.filter(is_demo=True).exists())
        self.assertFalse(User.objects.filter(email__endswith="@svatbatami.example").exists())
        self.assertEqual(list(Business.objects.all()), [real])
        names = [row["name"] for row in self.client.get("/api/businesses/").json()["results"]]
        self.assertEqual(names, ["Истински ресторант"])

    def test_off_with_nothing_to_remove_is_quiet_and_does_not_fail(self):
        out, _ = run("--sync")
        self.assertIn("0 demo businesses", out)
        self.assertFalse(User.objects.exists())

    def test_cannot_be_mixed_with_other_options(self):
        for extra in ("--remove", "--force", "--if-enabled"):
            with self.subTest(extra=extra):
                with self.assertRaises(CommandError):
                    run("--sync", extra)

    def test_a_problem_is_reported_as_a_command_error(self):
        make_user(demo.DEMO_FIRMS_EMAIL, password="Istinska-parola-2026")
        for on in (True, False):
            with self.subTest(on=on), override_settings(DEMO_DATA=on):
                with self.assertRaisesMessage(CommandError, demo.DEMO_FIRMS_EMAIL):
                    run("--sync")


# --- GET /api/status/ -------------------------------------------------------------------

STATUS = "/api/status/"


@override_settings(DEMO_DATA=True, FRONTEND_PROXY_KEY=KEY)
class StatusTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        demo.seed()

    def status(self, key=KEY, **headers):
        if key is not None:
            headers["HTTP_X_FRONTEND_KEY"] = key
        response = self.client.get(STATUS, **headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"demo", "demo_venue", "mail"})
        return response.json()

    def test_demo_is_true_exactly_when_the_demo_login_would_give_keys(self):
        self.assertEqual(self.status(), {"demo": True, "demo_venue": True, "mail": True})
        self.assertEqual(self.client.post(DEMO_TOKEN, HTTP_X_FRONTEND_KEY=KEY).status_code, 200)

    def test_demo_is_false_whenever_the_demo_login_says_404(self):
        cases = [
            ({"key": None}, {}),
            ({"key": "greshen"}, {}),
            ({}, {"DEMO_DATA": False}),
            ({}, {"FRONTEND_PROXY_KEY": ""}),
        ]
        for ask, settings_change in cases:
            with self.subTest(ask=ask, settings=settings_change):
                with override_settings(**settings_change):
                    self.assertIs(self.status(**ask)["demo"], False)
                    key = ask.get("key", KEY)
                    login = self.client.post(DEMO_TOKEN, HTTP_X_FRONTEND_KEY=key or "")
                    self.assertEqual(login.status_code, 404)
        demo.remove()
        self.assertIs(self.status()["demo"], False)

    def test_needs_no_login_and_ignores_a_bad_one(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer nevaliden")
        self.assertEqual(self.status(), {"demo": True, "demo_venue": True, "mail": True})

    def test_mail_is_false_without_a_real_mail_service(self):
        for change in (
            {"EMAIL_BACKEND": "django.core.mail.backends.console.EmailBackend"},
            {"EMAIL_BACKEND": "django.core.mail.backends.smtp.EmailBackend", "EMAIL_HOST": ""},
        ):
            with self.subTest(change=change), override_settings(**change):
                self.assertIs(self.status()["mail"], False)
        # Само адресът на пощенската услуга не стига: трябват и входът в нея, и истински подател.
        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
            EMAIL_HOST="smtp.example.com",
            EMAIL_HOST_USER="",
            EMAIL_HOST_PASSWORD="",
        ):
            self.assertIs(self.status()["mail"], False)
        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
            EMAIL_HOST="smtp.example.com",
            EMAIL_HOST_USER="login@example.com",
            EMAIL_HOST_PASSWORD="a-long-test-key",
            DEFAULT_FROM_EMAIL="svatbataMI <hello@example.com>",
        ):
            self.assertIs(self.status()["mail"], True)

    def test_only_get(self):
        self.assertEqual(self.client.post(STATUS, HTTP_X_FRONTEND_KEY=KEY).status_code, 405)


# --- Пробният профил само гледа ---------------------------------------------------------

UNSAFE = ("post", "put", "patch", "delete")
# Адресите без вход: там никой не е „влязъл“, затова и пробният профил не е.
# Нов адрес без вход се добавя тук съзнателно (пробата по-долу го хваща).
PUBLIC_NAMES = {
    "status",
    "auth-register",
    "auth-verify-email",
    "auth-verify-email-resend",
    "auth-password-reset",
    "auth-password-reset-confirm",
    "auth-token",
    "auth-token-refresh",
    "auth-demo-token",
    "category-list",
    "allergen-list",
    "city-list",
    "business-list",
    "business-detail",
    "business-map",
    # Трите граници на запитванията: само за четене, без нищо лично.
    "inquiry-limits",
}


def api_patterns(resolver=None, prefix=""):
    """Всички адреси на сървъра: (пълен път като образец, URLPattern)."""
    from django.urls import URLResolver, get_resolver

    resolver = resolver or get_resolver()
    for pattern in resolver.url_patterns:
        route = prefix + str(pattern.pattern)
        if isinstance(pattern, URLResolver):
            yield from api_patterns(pattern, route)
        else:
            yield route, pattern


class DemoReadOnlyTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        cls.wedding = Wedding.objects.get(owner=cls.couple)

    def setUp(self):
        token = RefreshToken.for_user(self.couple)
        self.refresh = str(token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def assertReadOnly(self, response, where):
        self.assertEqual(response.status_code, 403, where)
        self.assertEqual(response.json()["code"], "demo_read_only", where)
        self.assertTrue(response.json()["detail"], where)

    def number_for(self, name):
        """Номерът, който отива в адреса на мястото на `name`."""
        return self.wedding.pk

    def write_endpoints(self):
        """Всеки адрес на /api/ с вход: (име, път)."""
        from django.urls import reverse

        found = []
        public = set()
        for route, pattern in api_patterns():
            if not route.startswith("api/"):
                continue
            view = getattr(pattern.callback, "cls", None)
            self.assertIsNotNone(view, route)
            if not view.authentication_classes:
                public.add(pattern.name)
                continue
            self.assertIn(DemoAwareJWTAuthentication, view.authentication_classes, route)
            kwargs = {name: self.number_for(name) for name in pattern.pattern.regex.groupindex}
            found.append((pattern.name, reverse(pattern.name, kwargs=kwargs)))
        self.assertEqual(public, PUBLIC_NAMES)
        return found

    def test_every_write_to_the_api_is_refused(self):
        endpoints = self.write_endpoints()
        names = {name for name, _ in endpoints}
        # Поне тези, които днес има: профилът, изходът отвсякъде, сватбите и сметката.
        for name in ("auth-me", "auth-logout-all", "wedding-list", "wedding-detail"):
            self.assertIn(name, names)
        before = snapshot()
        alive = OutstandingToken.objects.count()
        body = {"first_name": "Чужд", "title": "Чужда", "expected_guests": 3, "city": "sofia"}
        for name, path in endpoints:
            for method in UNSAFE:
                with self.subTest(name=name, method=method):
                    response = getattr(self.client, method)(path, body, format="json")
                    self.assertReadOnly(response, f"{method} {path}")
        self.assertEqual(snapshot(), before)
        self.assertEqual(OutstandingToken.objects.count(), alive)
        self.assertFalse(
            OutstandingToken.objects.filter(blacklistedtoken__isnull=False).exists()
        )

    def test_looking_still_works(self):
        me = self.client.get(ME)
        self.assertEqual(me.status_code, 200)
        self.assertIs(me.json()["user"]["is_demo"], True)
        self.assertEqual(len(me.json()["weddings"]), 1)
        self.assertEqual(self.client.get("/api/weddings/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/weddings/{self.wedding.pk}/").status_code, 200)
        self.assertEqual(self.client.options(ME).status_code, 200)

    def test_renewing_the_login_still_works(self):
        self.client.credentials()
        renewed = self.client.post(REFRESH, {"refresh": self.refresh}, format="json")
        self.assertEqual(renewed.status_code, 200)

    def test_the_refusal_has_its_own_text(self):
        response = self.client.patch(ME, {"first_name": "Чужд"}, format="json")
        self.assertReadOnly(response, "patch me")
        self.assertIn("demo", response.json()["detail"])

    def test_the_guard_is_the_default_login_for_every_view(self):
        self.assertEqual(
            settings.REST_FRAMEWORK["DEFAULT_AUTHENTICATION_CLASSES"],
            ["apps.accounts.authentication.DemoAwareJWTAuthentication"],
        )
        self.assertEqual(ALLOWED_FOR_DEMO, {"auth-token-refresh", "auth-token-verify", "auth-logout"})

    def test_any_account_in_the_demo_domain_is_read_only(self):
        other = make_user("drug@svatbatami.example", password="Nyakakva-Parola-2026")
        token = RefreshToken.for_user(other)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        self.assertReadOnly(self.client.patch(ME, {"first_name": "X"}, format="json"), "drug")
        self.assertIs(self.client.get(ME).json()["user"]["is_demo"], True)


class OrdinaryAccountIsNotReadOnlyTests(APITestCase):
    def setUp(self):
        demo.seed()
        self.user = make_user("maria@example.com", password="Mariina-Parola-2026")
        token = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def test_writes_work_as_before(self):
        me = self.client.get(ME).json()["user"]
        self.assertIs(me["is_demo"], False)
        changed = self.client.patch(ME, {"first_name": "Мария"}, format="json")
        self.assertEqual(changed.status_code, 200, changed.content)
        made = self.client.post(
            "/api/weddings/",
            {"title": "Мария и Иван", "expected_guests": 100, "city": "sofia"},
            format="json",
        )
        self.assertEqual(made.status_code, 201, made.content)
        path = f"/api/weddings/{made.json()['id']}/"
        self.assertEqual(
            self.client.patch(path, {"expected_guests": 90}, format="json").status_code, 200
        )
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertEqual(self.client.post("/api/auth/logout-all/").status_code, 204)


# --- Пробният профил на ресторант: само гледа ---------------------------------------------


class DemoVenueReadOnlyTests(DemoReadOnlyTests):
    """Същите проби за пробния профил на ресторант — и още за неговите адреси."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        cls.firm = Business.objects.get(owner=cls.restaurant)
        cls.other = Business.objects.filter(is_demo=True, halls__isnull=False)
        cls.other = cls.other.exclude(pk=cls.firm.pk).order_by("pk").first()

    def setUp(self):
        token = RefreshToken.for_user(self.restaurant)
        self.refresh = str(token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def number_for(self, name):
        return self.firm.pk if name == "business_pk" else super().number_for(name)

    def rows_of(self, firm):
        hall = Hall.objects.filter(business=firm).order_by("pk").first()
        layout = hall.layouts.order_by("pk").first()
        menu = Menu.objects.filter(business=firm).order_by("pk").first()
        return {
            "halls": hall.pk,
            "layouts": layout.pk,
            "tables": layout.tables.order_by("pk").first().pk,
            "menus": menu.pk,
            "items": menu.items.order_by("id").first().pk,
        }

    def test_every_write_to_the_api_is_refused(self):
        before = venue_rows()
        super().test_every_write_to_the_api_is_refused()
        self.assertEqual(venue_rows(), before)

    def test_looking_still_works(self):
        me = self.client.get(ME).json()
        self.assertIs(me["user"]["is_demo"], True)
        self.assertEqual(me["user"]["account_kind"], "business")
        self.assertEqual(me["user"]["role"], "venue")
        self.assertEqual(me["weddings"], [])
        self.assertEqual(
            [(firm["id"], firm["name"], firm["my_role"]) for firm in me["businesses"]],
            [(self.firm.pk, demo.DEMO_VENUE_FIRM, "owner")],
        )
        base = f"/api/businesses/{self.firm.pk}/"
        rows = self.rows_of(self.firm)
        for tail in ("halls/", "menus/", "terms/", "venue-facts/", "inquiries/"):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(base + tail).status_code, 200)
        for tail in ("page/", "packages/", "busy-dates/"):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(base + tail).status_code, 200)
        for kind, number in rows.items():
            with self.subTest(kind=kind):
                self.assertEqual(self.client.get(f"{base}{kind}/{number}/").status_code, 200)
        # Собственикът вижда алергените и преди отметката.
        for menu in self.client.get(base + "menus/").json():
            self.assertNotIn(None, [dish["allergens"] for dish in menu["items"]])

    def test_its_own_restaurant_cannot_be_changed(self):
        base = f"/api/businesses/{self.firm.pk}/"
        rows = self.rows_of(self.firm)
        menu, item = rows["menus"], rows["items"]
        requests = [
            ("post", "halls/", {"name": "Нова зала"}),
            ("patch", "venue-facts/", {"has_garden": False}),
            ("put", "terms/", {"final_count_days": 3}),
            ("post", f"menus/{menu}/confirm-allergens/", {}),
            ("post", "menus/", {"name": "Ново меню", "price_per_person": "10.00"}),
            ("delete", f"menus/{menu}/", None),
            ("post", f"menus/{menu}/items/", {"name": "Ново ястие"}),
            ("delete", f"items/{item}/", None),
        ]
        before = venue_rows()
        for method, tail, body in requests:
            with self.subTest(method=method, tail=tail):
                response = getattr(self.client, method)(base + tail, body, format="json")
                self.assertReadOnly(response, f"{method} {tail}")
        self.assertEqual(venue_rows(), before)

    def test_another_restaurant_has_no_owner_addresses_for_it(self):
        base = f"/api/businesses/{self.other.pk}/"
        addresses = ["venue-facts/", "inquiries/"]
        addresses += [f"{kind}/{number}/" for kind, number in self.rows_of(self.other).items()]
        for tail in addresses:
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(base + tail).status_code, 404)

    def test_an_inquiry_from_a_real_couple_is_not_shown_to_everyone(self):
        def inquiry_from(owner):
            wedding = Wedding.objects.create(owner=owner, title="Запитваща")
            inquiry = Inquiry.objects.create(
                wedding=wedding, category=ServiceCategory.VENUE, message="Лично съобщение"
            )
            return InquiryRecipient.objects.create(inquiry=inquiry, business=self.firm)

        real = inquiry_from(make_user("istinska@example.com"))
        sample = inquiry_from(self.couple)
        address = f"/api/businesses/{self.firm.pk}/inquiries/"
        listed = self.client.get(address).json()
        # Другият ред е от подготовката на пробната двойка.
        shown = InquiryRecipient.objects.filter(
            business=self.firm, inquiry__wedding__owner=self.couple
        )
        self.assertEqual(
            {row["id"] for row in listed["results"]}, set(shown.values_list("pk", flat=True))
        )
        self.assertIn(sample.pk, {row["id"] for row in listed["results"]})
        self.assertEqual(self.client.get(f"{address}{real.pk}/").status_code, 404)
        self.assertEqual(self.client.get(f"{address}{sample.pk}/").status_code, 200)


# --- Входът с пробния профил на ресторант ------------------------------------------------


@override_settings(DEMO_DATA=True, FRONTEND_PROXY_KEY=KEY)
class DemoVenueTokenTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)

    def ask(self, body=None, key=KEY):
        headers = {"HTTP_X_FRONTEND_KEY": key} if key is not None else {}
        return self.client.post(DEMO_TOKEN, body, format="json", **headers)

    def status(self):
        return self.client.get("/api/status/", HTTP_X_FRONTEND_KEY=KEY).json()

    def who(self, response) -> str:
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"access", "refresh"})
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
        email = self.client.get(ME).json()["user"]["email"]
        self.client.credentials()
        return email

    def test_the_account_is_like_a_real_owner_but_without_a_password(self):
        user = self.restaurant
        self.assertEqual(user.email, "rest@svatbatami.example")
        self.assertEqual(user.account_kind, AccountKind.BUSINESS)
        self.assertEqual(user.role, Role.VENUE)
        self.assertTrue(user.email_verified)
        self.assertFalse(user.has_usable_password())
        self.assertFalse(user.is_staff or user.is_superuser)
        managed = list(Business.objects.managed_by(user))
        self.assertEqual([firm.name for firm in managed], [demo.DEMO_VENUE_FIRM])
        self.assertEqual(managed[0].city.slug, "sofia")
        self.assertEqual(demo.demo_venue(), user)

    def test_the_profile_in_the_body_chooses_the_account(self):
        self.assertEqual(self.who(self.ask({"profile": "venue"})), demo.DEMO_VENUE_EMAIL)
        for body in (None, {}, {"profile": "couple"}, {"other": "venue"}):
            with self.subTest(body=body):
                self.assertEqual(self.who(self.ask(body)), demo.DEMO_COUPLE_EMAIL)

    def test_any_other_value_is_a_bad_request(self):
        bodies = (
            {"profile": "admin"},
            {"profile": "Venue"},
            {"profile": ""},
            {"profile": None},
            {"profile": ["venue"]},
            ["venue"],
            "venue",
        )
        for body in bodies:
            with self.subTest(body=body):
                self.assertEqual(self.ask(body).status_code, 400)
        self.assertFalse(OutstandingToken.objects.exists())

    def test_not_offered_without_the_site_or_the_demo_data(self):
        cache.clear()
        for body in ({"profile": "venue"}, {"profile": "admin"}):
            for key in (None, "greshen"):
                with self.subTest(body=body, key=key):
                    self.assertEqual(self.ask(body, key=key).status_code, 404)
            with self.subTest(body=body, demo_data=False), override_settings(DEMO_DATA=False):
                self.assertEqual(self.ask(body).status_code, 404)
                self.assertIs(self.status()["demo_venue"], False)

    def assertNotOffered(self, why):
        self.assertEqual(self.ask({"profile": "venue"}).status_code, 404, why)
        status = self.status()
        self.assertIs(status["demo_venue"], False, why)
        # Двойката си остава.
        self.assertIs(status["demo"], True, why)

    def test_not_offered_when_the_account_is_not_as_it_should_be(self):
        self.assertIs(self.status()["demo_venue"], True)
        fields = ("is_active", "is_staff", "account_kind", "email_verified_at", "password")
        right = User.objects.values(*fields).get(pk=self.restaurant.pk)
        cases = (
            {"is_active": False},
            {"is_staff": True},
            {"account_kind": AccountKind.PERSONAL},
            {"email_verified_at": None},
            {"password": make_password("Nyakoya-parola-2026")},
        )
        row = User.objects.filter(pk=self.restaurant.pk)
        for change in cases:
            with self.subTest(change=sorted(change)):
                row.update(**change)
                self.assertNotOffered(change)
                row.update(**right)

    def test_not_offered_unless_it_manages_exactly_one_sample_restaurant(self):
        firms = User.objects.get(email=demo.DEMO_FIRMS_EMAIL)
        mine = Business.objects.filter(owner=self.restaurant)
        own_pk = mine.get().pk
        with self.subTest("истинска фирма до примерната"):
            real = make_business(self.restaurant, "Истински ресторант")
            self.assertNotOffered("real firm too")
            real.delete()
        with self.subTest("само истинска фирма"):
            mine.update(is_demo=False)
            self.assertNotOffered("not a sample")
            mine.update(is_demo=True)
        with self.subTest("никаква фирма"):
            mine.update(owner=firms)
            self.assertNotOffered("no firm")
            Business.objects.filter(pk=own_pk).update(owner=self.restaurant)
        self.assertIs(self.status()["demo_venue"], True)

    def test_not_offered_after_remove(self):
        demo.remove()
        self.assertEqual(self.ask({"profile": "venue"}).status_code, 404)
        self.assertIs(self.status()["demo_venue"], False)

    def test_remove_keeps_the_account_that_also_has_a_real_firm(self):
        real = make_business(self.restaurant, "Истински ресторант")
        report = demo.remove()
        self.assertTrue(report.kept_venue_account)
        self.assertFalse(report.kept_firms_account)
        self.assertTrue(User.objects.filter(pk=self.restaurant.pk).exists())
        self.assertEqual(list(Business.objects.values_list("pk", flat=True)), [real.pk])

    def test_the_command_says_which_account_it_kept(self):
        make_business(self.restaurant, "Истински ресторант")
        _, err = run("--remove")
        self.assertIn(demo.DEMO_VENUE_EMAIL, err)


# --- Пробните данни и сделките ----------------------------------------------------------


def make_deal(wedding, firm, by) -> Deal:
    """Приета оферта на `firm` за тази сватба — така, както я прави двойката."""
    recipient = make_inquiry(wedding, firm).recipients.get()
    offer = Offer.objects.create(
        recipient=recipient, status=OfferStatus.SENT, sent_at=timezone.now(), **offer_fields()
    )
    inquiries.accept_offer(offer, by=by)
    return Deal.objects.get(versions__offer=offer)


class SampleDealTests(APITestCase):
    """Фирма, с която истинска двойка има сделка, не се трие.

    Какво има в подготовката на пробната двойка — tests_demo_planning.py.
    """

    def setUp(self):
        demo.seed()
        self.firms_account = User.objects.get(email=demo.DEMO_FIRMS_EMAIL)
        self.restaurant = Business.objects.get(name=demo.DEMO_VENUE_FIRM)
        self.studio = Business.objects.filter(
            owner=self.firms_account, category=ServiceCategory.PHOTO
        ).first()
        self.real = make_user("istinska@example.com")
        self.wedding = Wedding.objects.create(owner=self.real, title="Истинска")

    def test_the_budget_of_a_real_couple_at_a_sample_restaurant(self):
        hall = Hall.objects.filter(business=self.restaurant).order_by("pk").first()
        menu = Menu.objects.filter(business=self.restaurant).order_by("pk").first()
        self.wedding.venue, self.wedding.menu = self.restaurant, menu
        self.wedding.layout = hall.layouts.order_by("pk").first()
        self.wedding.expected_guests = 10
        self.wedding.save()
        nothing = {"agreed": "0.00", "marked_by_both": "0.00", "next_due": None}
        # Храната е по менюто, но не под минималната консумация на залата.
        at_the_restaurant = max(menu.price_per_person * 10, hall.min_spend or Decimal("0"))
        self.client.force_authenticate(self.real)
        data = self.client.get(f"/api/weddings/{self.wedding.pk}/budget/").json()
        self.assertEqual(Decimal(data["food"]), at_the_restaurant)
        self.assertEqual(data["deals"], nothing)

    @override_settings(DEMO_DATA=False)
    def test_switching_off_keeps_a_firm_with_a_deal_hidden_instead_of_failing(self):
        deal = make_deal(self.wedding, self.studio, self.real)
        out, err = run("--sync")
        self.assertIn("59 demo businesses", out)
        self.assertIn("скрита от сайта", err)
        # Нито една друга сметка не е „запазена заради истински фирми“.
        self.assertNotIn(demo.DEMO_FIRMS_EMAIL, err)
        (kept,) = Business.objects.filter(is_demo=True)
        self.assertEqual((kept.pk, kept.status), (self.studio.pk, BusinessStatus.HIDDEN))
        self.assertEqual(self.client.get("/api/businesses/").json()["count"], 0)
        # Сделката на истинската двойка остава.
        self.client.force_authenticate(self.real)
        rows = self.client.get(f"/api/weddings/{self.wedding.pk}/deals/").json()
        self.assertEqual([row["id"] for row in rows["results"]], [deal.pk])
        # Второ пускане пак не пада и не сменя нищо.
        before = snapshot()
        run("--sync")
        self.assertEqual(snapshot(), before)

    @override_settings(DEMO_DATA=False)
    def test_a_deal_of_the_trial_couple_does_not_stop_the_removal(self):
        # И уговореното извън подготовката: и двете страни са пробни.
        couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        make_deal(couple.weddings.get(), self.studio, couple)
        run("--sync")
        self.assertFalse(Deal.objects.exists())
        self.assertFalse(Business.objects.filter(is_demo=True).exists())
        self.assertFalse(User.objects.filter(email__endswith=f"@{demo.DEMO_DOMAIN}").exists())

    @override_settings(DEMO_DATA=False)
    def test_the_trial_restaurant_stays_hidden_with_the_deal_of_a_real_couple(self):
        deal = make_deal(self.wedding, self.restaurant, self.real)
        run("--sync")
        self.assertEqual(list(Deal.objects.all()), [deal])
        (kept,) = Business.objects.filter(is_demo=True)
        self.assertEqual((kept.pk, kept.status), (self.restaurant.pk, BusinessStatus.HIDDEN))
        # Профилът на ресторанта остава с фирмата си, но пробен вход с него няма.
        self.assertEqual(self.client.post(DEMO_TOKEN, {"profile": "venue"}).status_code, 404)

    def test_switching_on_again_shows_the_kept_firm(self):
        make_deal(self.wedding, self.studio, self.real)
        demo.remove()
        report = demo.seed()
        self.assertEqual((report.firms.created, report.firms.updated), (59, 1))
        self.studio.refresh_from_db()
        self.assertEqual(self.studio.status, BusinessStatus.APPROVED)

    def test_a_firm_dropped_from_the_list_is_kept_hidden_when_it_has_a_deal(self):
        Business.objects.filter(pk=self.studio.pk).update(name="Примерно старо студио")
        self.studio.refresh_from_db()
        make_deal(self.wedding, self.studio, self.real)
        report = demo.seed()
        self.assertEqual((report.firms.created, report.firms.removed), (1, 0))
        self.studio.refresh_from_db()
        self.assertEqual(self.studio.status, BusinessStatus.HIDDEN)
        before = snapshot()
        demo.seed()
        self.assertEqual(snapshot(), before)
