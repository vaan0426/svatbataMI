import inspect
from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest import mock
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core import mail as django_mail
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError
from django.test import SimpleTestCase, TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff
from apps.budget import services as budget_services
from apps.budget.services import summarize
from apps.core import mail as core_mail
from apps.core import services as core_services
from apps.core.models import AdminAction, EmailLog, Setting
from apps.core.services import clear_settings_cache
from apps.directory.testing import make_business
from apps.guests.models import Guest, Household, Invitation, RsvpStatus
from apps.venues.models import Hall, HallLayout, HallTable, Menu
from apps.weddings.models import MemberRole, Side, Wedding, WeddingMember

from .admin import logged_action
from .models import (
    Audience,
    Billing,
    Entitlement,
    EntitlementStatus,
    Feature,
    FeatureKind,
    Plan,
    PlanFeature,
)
from .services import (
    FeatureLocked,
    LimitReached,
    NeedsStaff,
    access_for,
    change_covered_date,
    clone_plan,
    effective_end,
    package_cutoff,
    usage_for,
    usage_for_many,
)
from .testing import switch_on

UTC = dt_timezone.utc
SOFIA = ZoneInfo("Europe/Sofia")

WEDDING_KEYS = [
    "budget_detailed",
    "guest_details",
    "invitations",
    "seating",
    "ai_hall_decor",
    "ai_tryon",
    "helpers",
]
BUSINESS_KEYS = ["ads_site", "ads_external", "client_manager", "shop_products", "industry_module"]


def utc(*parts) -> datetime:
    return datetime(*parts, tzinfo=UTC)


def sofia(*parts) -> datetime:
    return datetime(*parts, tzinfo=SOFIA)


def set_number(key: str, value: int) -> None:
    Setting.objects.update_or_create(key=key, defaults={"value_int": value})


def plan_rows(code: str) -> dict:
    """Таблицата на един план: част -> (включено, число)."""
    rows = PlanFeature.objects.filter(plan__code=code)
    values = rows.values_list("feature__key", "enabled", "limit")
    return {key: (enabled, limit) for key, enabled, limit in values}


class SeedTests(TestCase):
    def test_twelve_features_with_audience_and_kind(self):
        found = list(Feature.objects.order_by("id").values_list("key", "audience", "kind"))
        self.assertEqual(
            found,
            [
                ("budget_detailed", "wedding", "switch"),
                ("guest_details", "wedding", "limit"),
                ("invitations", "wedding", "limit"),
                ("seating", "wedding", "limit"),
                ("ai_hall_decor", "wedding", "limit"),
                ("ai_tryon", "wedding", "limit"),
                ("helpers", "wedding", "limit"),
                ("ads_site", "business", "limit"),
                ("ads_external", "business", "switch"),
                ("client_manager", "business", "switch"),
                ("shop_products", "business", "limit"),
                ("industry_module", "business", "switch"),
            ],
        )
        self.assertFalse(Feature.objects.filter(title="").exists())

    def test_six_plans(self):
        found = list(Plan.objects.order_by("id").values_list("code", "audience", "billing"))
        self.assertEqual(
            found,
            [
                ("wedding_free", "wedding", "free"),
                ("wedding_package", "wedding", "one_time"),
                ("business_free", "business", "free"),
                ("business_ads", "business", "period"),
                ("business_workplace", "business", "period"),
                ("business_shop", "business", "period"),
            ],
        )

    def test_wedding_package_lasts_one_day_after_the_wedding_and_18_months_at_most(self):
        package = Plan.objects.get(code="wedding_package")
        self.assertEqual(package.grace_days, 1)
        self.assertEqual(package.max_valid_days, 548)
        self.assertIsNone(package.price)
        self.assertEqual(package.currency, "EUR")

    def test_prices_and_periods_are_not_decided_yet(self):
        self.assertFalse(Plan.objects.exclude(price=None).exists())
        self.assertFalse(Plan.objects.exclude(period_days=None).exists())

    def test_free_wedding_plan_gives_the_trial_numbers(self):
        self.assertEqual(
            plan_rows("wedding_free"),
            {
                "budget_detailed": (False, None),
                "guest_details": (True, 10),
                "invitations": (True, 10),
                "seating": (True, 2),
                "ai_hall_decor": (False, 0),
                "ai_tryon": (False, 0),
                "helpers": (False, 0),
            },
        )

    def test_wedding_package_gives_the_paid_numbers(self):
        self.assertEqual(
            plan_rows("wedding_package"),
            {
                "budget_detailed": (True, None),
                "guest_details": (True, 300),
                "invitations": (True, 300),
                # Без граница = включено и празно число.
                "seating": (True, None),
                "ai_hall_decor": (True, 10),
                "ai_tryon": (True, 20),
                "helpers": (True, 5),
            },
        )

    def test_free_business_plan_gives_nothing_paid(self):
        self.assertEqual(set(plan_rows("business_free")), set(BUSINESS_KEYS))
        self.assertFalse(
            PlanFeature.objects.filter(plan__code="business_free", enabled=True).exists()
        )

    def test_paid_business_plans(self):
        def switched_on(code):
            return {key: row for key, row in plan_rows(code).items() if row[0]}

        self.assertEqual(
            switched_on("business_ads"), {"ads_site": (True, 2), "ads_external": (True, None)}
        )
        self.assertEqual(
            switched_on("business_workplace"),
            {"client_manager": (True, None), "industry_module": (True, None)},
        )
        self.assertEqual(switched_on("business_shop"), {"shop_products": (True, 100)})

    def test_every_plan_lists_every_feature_of_its_audience_and_no_other(self):
        for plan in Plan.objects.all():
            expected = WEDDING_KEYS if plan.audience == Audience.WEDDING else BUSINESS_KEYS
            self.assertEqual(set(plan_rows(plan.code)), set(expected), plan.code)

    def test_a_switch_never_carries_a_number(self):
        switches = PlanFeature.objects.filter(feature__kind=FeatureKind.SWITCH)
        self.assertFalse(switches.exclude(limit=None).exists())

    def test_seeded_rows_pass_the_rules_of_the_admin(self):
        for row in [*Feature.objects.all(), *Plan.objects.all(), *PlanFeature.objects.all()]:
            row.full_clean()


class PlansTestCase(TestCase):
    """Обща основа: двойка, сватба на 12.06.2027 (събота) и човек от екипа."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = User.objects.create_user(email="maria@example.com")
        cls.staff = User.objects.create_user(email="ekip@example.com", is_staff=True)
        cls.wedding = Wedding.objects.create(
            owner=cls.couple, title="Мария и Иван", date=date(2027, 6, 12)
        )
        cls.venue_owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.business = make_business(cls.venue_owner, "Ресторант")

    # Пакетът, включен на 10.01.2027: затваря се на 13.06.2027 в 12:00 българско
    # време, което през лятото е 09:00 по UTC.
    STARTS = utc(2027, 1, 10, 9, 0)
    CLOSES = utc(2027, 6, 13, 9, 0)

    def package(self, **extra):
        extra.setdefault("starts_at", self.STARTS)
        return switch_on("wedding_package", wedding=self.wedding, **extra)

    def modes(self, access, keys):
        return {key: access.mode(key) for key in keys}

    def part(self, access, key):
        return access.mode(key), access.limit(key)

    def state_at(self, now):
        return access_for(wedding=self.wedding, now=now).state


class FreePlanTests(PlansTestCase):
    NOW = utc(2027, 3, 1, 12, 0)

    def test_wedding_without_anything_paid_gets_the_free_plan(self):
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(
            access.features(),
            {
                "ai_hall_decor": {"mode": "off", "limit": 0},
                "ai_tryon": {"mode": "off", "limit": 0},
                "budget_detailed": {"mode": "off", "limit": 0},
                "guest_details": {"mode": "full", "limit": 10},
                "helpers": {"mode": "off", "limit": 0},
                "invitations": {"mode": "full", "limit": 10},
                "seating": {"mode": "full", "limit": 2},
            },
        )
        self.assertEqual(access.state, "none")
        self.assertEqual(access.plan_code, "wedding_free")
        self.assertIsNone(access.valid_until)

    def test_business_without_anything_paid_has_every_paid_part_closed(self):
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(self.modes(access, BUSINESS_KEYS), dict.fromkeys(BUSINESS_KEYS, "off"))
        self.assertEqual(access.plan_code, "business_free")
        self.assertEqual(access.state, "none")

    def test_free_numbers_are_data_and_can_be_changed(self):
        # „10 е проба и може да стане 0“.
        rows = PlanFeature.objects.filter(plan__code="wedding_free", feature__key="guest_details")
        rows.update(enabled=False, limit=0)
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(access.mode("guest_details"), "off")
        rows.update(enabled=True, limit=None)
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(self.part(access, "guest_details"), ("full", None))

    def test_enabled_limit_of_zero_means_closed(self):
        rows = PlanFeature.objects.filter(plan__code="wedding_free", feature__key="seating")
        rows.update(enabled=True, limit=0)
        self.assertEqual(access_for(wedding=self.wedding, now=self.NOW).mode("seating"), "off")

    def test_unknown_feature_is_closed(self):
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(self.part(access, "no_such_part"), ("off", 0))
        with self.assertRaises(FeatureLocked):
            access.require("no_such_part")

    def test_business_feature_is_closed_for_a_wedding(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(self.modes(access, BUSINESS_KEYS), dict.fromkeys(BUSINESS_KEYS, "off"))

    def test_without_a_free_plan_everything_is_closed(self):
        Plan.objects.filter(code="wedding_free").delete()
        access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(self.modes(access, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "off"))
        self.assertIsNone(access.plan_code)

    def test_exactly_one_of_wedding_and_business_is_asked(self):
        with self.assertRaises(TypeError):
            access_for()
        with self.assertRaises(TypeError):
            access_for(wedding=self.wedding, business=self.business)
        with self.assertRaises(TypeError):
            usage_for("guest_details")
        with self.assertRaises(TypeError):
            usage_for("guest_details", wedding=self.wedding, business=self.business)


class WeddingPackageTests(PlansTestCase):
    def test_active_package_opens_everything_with_the_paid_numbers(self):
        self.package()
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        self.assertEqual(
            access.features(),
            {
                "ai_hall_decor": {"mode": "full", "limit": 10},
                "ai_tryon": {"mode": "full", "limit": 20},
                "budget_detailed": {"mode": "full", "limit": None},
                "guest_details": {"mode": "full", "limit": 300},
                "helpers": {"mode": "full", "limit": 5},
                "invitations": {"mode": "full", "limit": 300},
                "seating": {"mode": "full", "limit": None},
            },
        )
        self.assertEqual(access.state, "active")
        self.assertEqual(access.plan_code, "wedding_package")
        self.assertEqual(access.valid_until, self.CLOSES)

    def test_package_of_another_wedding_opens_nothing_here(self):
        other = Wedding.objects.create(owner=self.couple, title="Друга", date=date(2027, 9, 4))
        self.package()
        access = access_for(wedding=other, now=utc(2027, 3, 1, 12, 0))
        self.assertEqual(access.state, "none")
        self.assertEqual(access.limit("guest_details"), 10)

    def test_request_alone_opens_nothing(self):
        self.package(status=EntitlementStatus.REQUESTED)
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        self.assertEqual(access.state, "none")
        self.assertEqual(access.mode("budget_detailed"), "off")
        self.assertEqual(access.limit("guest_details"), 10)

    def test_package_that_has_not_started_yet_opens_nothing(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.STARTS - timedelta(minutes=1))
        self.assertEqual(access.state, "none")
        self.assertEqual(access.mode("budget_detailed"), "off")

    # --- „Платих“: временно отваряне ---

    def test_provisional_gives_full_access_for_the_agreed_hours(self):
        pressed = utc(2027, 3, 1, 10, 0)
        self.package(status=EntitlementStatus.PROVISIONAL, starts_at=pressed)
        access = access_for(wedding=self.wedding, now=pressed + timedelta(hours=47, minutes=59))
        self.assertEqual(access.state, "provisional")
        self.assertEqual(access.mode("budget_detailed"), "full")
        self.assertEqual(access.limit("guest_details"), 300)
        self.assertEqual(access.valid_until, utc(2027, 3, 3, 10, 0))

    def test_unconfirmed_provisional_falls_back_to_the_free_plan(self):
        pressed = utc(2027, 3, 1, 10, 0)
        self.package(status=EntitlementStatus.PROVISIONAL, starts_at=pressed)
        access = access_for(wedding=self.wedding, now=pressed + timedelta(hours=48))
        self.assertEqual(access.state, "none")
        self.assertEqual(access.plan_code, "wedding_free")
        self.assertEqual(access.mode("budget_detailed"), "off")
        # Безплатният план, а не „само гледане“ и не „затворено“.
        self.assertEqual(self.part(access, "guest_details"), ("full", 10))

    def test_provisional_hours_come_from_the_settings(self):
        pressed = utc(2027, 3, 1, 10, 0)
        self.package(status=EntitlementStatus.PROVISIONAL, starts_at=pressed)
        set_number("provisional_access_hours", 2)
        self.assertEqual(self.state_at(pressed + timedelta(hours=1, minutes=59)), "provisional")
        self.assertEqual(self.state_at(pressed + timedelta(hours=2)), "none")

    def test_provisional_does_not_outlive_the_package_itself(self):
        pressed = sofia(2027, 6, 12, 20, 0)
        self.package(status=EntitlementStatus.PROVISIONAL, starts_at=pressed)
        self.assertEqual(self.state_at(sofia(2027, 6, 13, 11, 59)), "provisional")
        self.assertEqual(self.state_at(sofia(2027, 6, 13, 12, 0)), "none")

    # --- Краят: 12:00 на деня след сватбата, по българско време ---

    def test_package_closes_at_noon_sofia_time_on_the_day_after_the_wedding(self):
        entitlement = self.package()
        self.assertEqual(effective_end(entitlement), utc(2027, 6, 13, 9, 0))

        before = access_for(wedding=self.wedding, now=sofia(2027, 6, 13, 11, 59))
        self.assertEqual(before.state, "active")
        self.assertEqual(before.mode("guest_details"), "full")

        at_noon = access_for(wedding=self.wedding, now=sofia(2027, 6, 13, 12, 0))
        self.assertEqual(at_noon.state, "read_only")

        after = access_for(wedding=self.wedding, now=sofia(2027, 6, 13, 12, 1))
        self.assertEqual(after.state, "read_only")
        self.assertEqual(after.mode("guest_details"), "read")

    def test_noon_is_counted_by_the_sofia_clock_and_not_by_utc(self):
        self.package()
        # Лято: България е 3 часа пред UTC — 12:00 там е 09:00 по UTC.
        self.assertEqual(self.state_at(utc(2027, 6, 13, 8, 59)), "active")
        self.assertEqual(self.state_at(utc(2027, 6, 13, 9, 1)), "read_only")

    def test_winter_wedding_closes_at_noon_winter_time(self):
        # Зима: България е 2 часа пред UTC — 12:00 там е 10:00 по UTC.
        self.wedding.date = date(2027, 1, 16)
        self.wedding.save()
        entitlement = self.package(starts_at=utc(2026, 10, 1, 9, 0))
        self.assertEqual(effective_end(entitlement), utc(2027, 1, 17, 10, 0))
        self.assertEqual(self.state_at(utc(2027, 1, 17, 9, 59)), "active")
        self.assertEqual(self.state_at(utc(2027, 1, 17, 10, 1)), "read_only")

    def test_country_without_a_listed_clock_uses_the_server_clock(self):
        self.wedding.country = "DE"
        self.wedding.save()
        self.assertEqual(effective_end(self.package()), utc(2027, 6, 13, 12, 0))

    def test_more_grace_days_move_the_end_by_whole_days(self):
        Plan.objects.filter(code="wedding_package").update(grace_days=3)
        self.assertEqual(effective_end(self.package()), sofia(2027, 6, 15, 12, 0))

    def test_closing_hour_comes_from_the_settings(self):
        set_number("package_cutoff_hour", 18)
        self.package()
        self.assertEqual(self.state_at(sofia(2027, 6, 13, 17, 59)), "active")
        self.assertEqual(self.state_at(sofia(2027, 6, 13, 18, 0)), "read_only")

    def test_impossible_closing_hour_does_not_break_anything(self):
        set_number("package_cutoff_hour", 99)
        self.assertEqual(effective_end(self.package()), sofia(2027, 6, 13, 23, 0))

    def test_cutoff_formula(self):
        self.assertEqual(package_cutoff(date(2027, 6, 12), "BG", 1, 12), sofia(2027, 6, 13, 12, 0))
        self.assertEqual(package_cutoff(date(2027, 6, 12), "BG", 2, 12), sofia(2027, 6, 14, 12, 0))
        # В нощта срещу 28.03.2027 часовникът се мести; обядът си остава обяд.
        self.assertEqual(package_cutoff(date(2027, 3, 27), "BG", 1, 12), utc(2027, 3, 28, 9, 0))
        self.assertEqual(package_cutoff(date(2027, 3, 26), "BG", 1, 12), utc(2027, 3, 27, 10, 0))

    # --- Таванът: най-много 18 месеца след включването ---

    def test_package_never_lasts_longer_than_the_cap_of_the_plan(self):
        bought = utc(2025, 11, 1, 9, 0)
        cap = utc(2027, 5, 3, 9, 0)  # 548 дни по-късно, преди сватбата
        entitlement = self.package(starts_at=bought)
        self.assertEqual(effective_end(entitlement), cap)

        before = access_for(wedding=self.wedding, now=cap - timedelta(minutes=1))
        self.assertEqual((before.state, before.valid_until), ("active", cap))
        self.assertEqual(before.mode("budget_detailed"), "full")

        after = access_for(wedding=self.wedding, now=cap + timedelta(minutes=1))
        self.assertEqual(after.state, "read_only")
        self.assertEqual(after.mode("budget_detailed"), "read")

    def test_cap_is_data_of_the_plan(self):
        Plan.objects.filter(code="wedding_package").update(max_valid_days=30)
        self.assertEqual(effective_end(self.package()), self.STARTS + timedelta(days=30))
        Plan.objects.filter(code="wedding_package").update(max_valid_days=None)
        self.assertEqual(effective_end(self.package()), self.CLOSES)

    def test_end_typed_by_the_team_closes_earlier(self):
        typed = utc(2027, 4, 1, 0, 0)
        entitlement = self.package(ends_at=typed)
        self.assertEqual(effective_end(entitlement), typed)
        self.assertEqual(self.state_at(typed - timedelta(minutes=1)), "active")
        self.assertEqual(self.state_at(typed + timedelta(minutes=1)), "read_only")

    def test_end_typed_by_the_team_cannot_prolong_the_package(self):
        entitlement = self.package(ends_at=utc(2029, 1, 1, 0, 0))
        self.assertEqual(effective_end(entitlement), self.CLOSES)

    # --- След края: само гледане, после затворено ---

    def test_after_the_end_everything_paid_is_for_viewing_only(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=1))
        self.assertEqual(self.modes(access, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "read"))
        self.assertEqual(access.state, "read_only")
        self.assertEqual(access.plan_code, "wedding_package")
        self.assertEqual(access.valid_until, self.CLOSES + timedelta(days=90))

    def test_limits_do_not_apply_to_viewing(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=1))
        # Нито границата на пакета (300), нито тази на безплатния план (10).
        self.assertIsNone(access.limit("guest_details"))
        self.assertIsNone(access.limit("ai_tryon"))
        access.require("guest_details")

    def test_nothing_can_be_changed_while_viewing_only(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=1))
        with self.assertRaises(FeatureLocked):
            access.require("guest_details", write=True)
        with self.assertRaises(FeatureLocked):
            access.require_room("guest_details", used=0)

    def test_after_the_viewing_days_the_paid_parts_are_closed(self):
        self.package()
        closes_for_good = self.CLOSES + timedelta(days=90)

        last = access_for(wedding=self.wedding, now=closes_for_good - timedelta(minutes=1))
        self.assertEqual(last.mode("guest_details"), "read")

        gone = access_for(wedding=self.wedding, now=closes_for_good)
        self.assertEqual(self.modes(gone, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "off"))
        self.assertEqual(gone.limit("guest_details"), 0)
        self.assertEqual(gone.state, "expired")
        self.assertIsNone(gone.valid_until)
        with self.assertRaises(FeatureLocked):
            gone.require("guest_details")

    def test_viewing_days_come_from_the_settings(self):
        self.package()
        set_number("after_wedding_view_days", 7)
        still = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=6))
        gone = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=7))
        self.assertEqual((still.mode("seating"), gone.mode("seating")), ("read", "off"))

    # --- Спряно преди сватбата: никога по-малко от безплатния план ---

    BEFORE_THE_WEDDING = utc(2027, 3, 1, 12, 0)
    FREE_PARTS = {"guest_details": ("full", 10), "invitations": ("full", 10), "seating": ("full", 2)}
    PAID_ONLY = ("budget_detailed", "ai_hall_decor", "ai_tryon", "helpers")

    def assert_free_plan_still_applies(self, access):
        for key, part in self.FREE_PARTS.items():
            with self.subTest(part=key):
                self.assertEqual(self.part(access, key), part)
                access.require(key, write=True)
                access.require_room(key, used=part[1] - 1)
                with self.assertRaises(LimitReached):
                    access.require_room(key, used=part[1])

    def test_package_stopped_or_refunded_before_the_wedding_leaves_the_free_plan(self):
        for status in (EntitlementStatus.ENDED, EntitlementStatus.REFUNDED):
            with self.subTest(status=status):
                Entitlement.objects.all().delete()
                package = self.package()
                package.status = status
                package.save()
                access = access_for(wedding=self.wedding, now=self.BEFORE_THE_WEDDING)
                self.assertEqual(access.state, "read_only")
                self.assert_free_plan_still_applies(access)
                # Каквото е било само в платеното, остава за гледане, не за промяна.
                for key in self.PAID_ONLY:
                    self.assertEqual(self.part(access, key), ("read", None), key)
                    with self.assertRaises(FeatureLocked):
                        access.require(key, write=True)

    def test_refunded_couple_never_has_less_than_a_couple_that_never_paid(self):
        never_paid = access_for(wedding=self.wedding, now=self.BEFORE_THE_WEDDING)
        self.package(status=EntitlementStatus.REFUNDED, ends_at=utc(2027, 1, 20, 0, 0))
        moments = {
            "while viewing": utc(2027, 2, 1, 12, 0),
            "after the viewing days": utc(2027, 5, 20, 12, 0),  # над 90 дни след края
        }
        for name, now in moments.items():
            with self.subTest(moment=name):
                refunded = access_for(wedding=self.wedding, now=now)
                for key in self.FREE_PARTS:
                    self.assertEqual(self.part(refunded, key), self.part(never_paid, key), key)
        # След дните за гледане платеното само се затваря — безплатното не.
        gone = access_for(wedding=self.wedding, now=moments["after the viewing days"])
        self.assertEqual(self.modes(gone, self.PAID_ONLY), dict.fromkeys(self.PAID_ONLY, "off"))

    def test_package_stopped_by_the_cap_before_the_wedding_leaves_the_free_plan(self):
        Plan.objects.filter(code="wedding_package").update(max_valid_days=30)
        self.package()
        access = access_for(wedding=self.wedding, now=self.STARTS + timedelta(days=31))
        self.assertEqual(access.state, "read_only")
        self.assert_free_plan_still_applies(access)
        self.assertEqual(access.mode("budget_detailed"), "read")

    def test_after_the_wedding_day_a_stopped_package_is_for_viewing_like_any_other(self):
        # Денят на сватбата е минал: всичко от пакета е само за гледане, а
        # после се затваря — и за спрения, и за изтеклия по своя ред.
        self.package(status=EntitlementStatus.ENDED)
        after = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=1))
        self.assertEqual(self.modes(after, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "read"))
        with self.assertRaises(FeatureLocked):
            after.require("guest_details", write=True)
        gone = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=90))
        self.assertEqual(self.modes(gone, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "off"))

    def test_new_package_beats_an_old_closed_one(self):
        self.package(status=EntitlementStatus.REFUNDED, ends_at=utc(2027, 1, 20, 0, 0))
        when = utc(2027, 5, 20, 12, 0)  # повече от 90 дни след върнатите пари
        closed = access_for(wedding=self.wedding, now=when)
        # Сватбата още предстои: върнатите пари я оставят на безплатния план.
        self.assertEqual(self.part(closed, "guest_details"), ("full", 10))
        self.assertEqual(closed.mode("budget_detailed"), "off")

        self.package(starts_at=utc(2027, 5, 1, 9, 0))
        access = access_for(wedding=self.wedding, now=when)
        self.assertEqual(access.state, "active")
        self.assertEqual(self.part(access, "guest_details"), ("full", 300))

    # --- Запис, който никога не е бил действащ, не е платено ---

    def assert_as_if_never_paid(self, now=None):
        now = now or self.BEFORE_THE_WEDDING
        access = access_for(wedding=self.wedding, now=now)
        self.assertEqual((access.state, access.plan_code), ("none", "wedding_free"))
        self.assertIsNone(access.valid_until)
        self.assert_free_plan_still_applies(access)
        # И нищо платено не се отваря, дори за гледане.
        self.assertEqual(self.modes(access, self.PAID_ONLY), dict.fromkeys(self.PAID_ONLY, "off"))

    def test_unpaid_provisional_that_the_team_stops_is_not_a_paid_package(self):
        package = self.package(status=EntitlementStatus.PROVISIONAL)
        for status in (EntitlementStatus.ENDED, EntitlementStatus.REFUNDED):
            with self.subTest(status=status):
                package.status = status
                package.save()
                self.assertIsNone(package.activated_at)
                self.assert_as_if_never_paid(self.STARTS + timedelta(hours=1))
                self.assert_as_if_never_paid()
                # И след деня на сватбата, и след дните за гледане: нищо не се затваря.
                self.assert_as_if_never_paid(self.CLOSES + timedelta(days=1))
                self.assert_as_if_never_paid(self.CLOSES + timedelta(days=200))

    def test_declined_request_is_not_a_paid_package(self):
        undated = Wedding.objects.create(owner=self.couple, title="Без дата")
        for wedding in (self.wedding, undated):
            with self.subTest(wedding=wedding.title):
                request = switch_on(
                    "wedding_package", wedding=wedding, status=EntitlementStatus.REQUESTED
                )
                request.status = EntitlementStatus.ENDED
                request.save()
                self.assertIsNone(request.covered_date)
                access = access_for(wedding=wedding, now=self.BEFORE_THE_WEDDING)
                self.assertEqual(access.state, "none")
                self.assertEqual(self.part(access, "guest_details"), ("full", 10))
                self.assertEqual(access.mode("budget_detailed"), "off")

    def test_package_switched_on_by_mistake_is_undone_by_taking_it_back_to_a_request(self):
        package = self.package()
        self.assertIsNotNone(package.activated_at)
        # Екипът го връща към „заявено“: все едно никога не е било включвано…
        package.status = EntitlementStatus.REQUESTED
        package.save()
        self.assertIsNone(Entitlement.objects.get(pk=package.pk).activated_at)
        self.assert_as_if_never_paid()
        # …и остава така, ако после заявката бъде отказана.
        package.status = EntitlementStatus.ENDED
        package.save()
        self.assert_as_if_never_paid()

    def test_when_a_package_became_active_is_remembered_once(self):
        package = self.package(status=EntitlementStatus.PROVISIONAL)
        self.assertIsNone(package.activated_at)
        package.status = EntitlementStatus.ACTIVE
        package.save(update_fields=["status"])
        first = Entitlement.objects.get(pk=package.pk).activated_at
        self.assertIsNotNone(first)
        for status in (EntitlementStatus.ENDED, EntitlementStatus.ACTIVE):
            package.status = status
            package.save()
            self.assertEqual(Entitlement.objects.get(pk=package.pk).activated_at, first)
        # Платен и после спрян пакет се брои: остава за гледане.
        package.status = EntitlementStatus.REFUNDED
        package.save()
        access = access_for(wedding=self.wedding, now=self.BEFORE_THE_WEDDING)
        self.assertEqual((access.state, access.mode("budget_detailed")), ("read_only", "read"))

    def test_part_the_package_does_not_give_stays_as_in_the_free_plan(self):
        PlanFeature.objects.filter(
            plan__code="wedding_package", feature__key="invitations"
        ).update(enabled=False, limit=0)
        self.package()
        open_now = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        self.assertEqual(self.part(open_now, "invitations"), ("full", 10))
        closed = access_for(wedding=self.wedding, now=self.CLOSES + timedelta(days=200))
        self.assertEqual(self.part(closed, "invitations"), ("full", 10))
        self.assertEqual(closed.mode("guest_details"), "off")

    # --- Датата, за която важи пакетът ---

    def test_switching_on_remembers_the_wedding_date(self):
        self.assertEqual(self.package().covered_date, date(2027, 6, 12))
        requested = self.package(status=EntitlementStatus.REQUESTED)
        self.assertIsNone(requested.covered_date)
        requested.status = EntitlementStatus.ACTIVE
        requested.save(update_fields=["status"])
        requested.refresh_from_db()
        self.assertEqual(requested.covered_date, date(2027, 6, 12))

    def test_editing_the_wedding_date_alone_does_not_prolong_the_package(self):
        entitlement = self.package()
        self.wedding.date = date(2028, 6, 10)
        self.wedding.save()
        entitlement.refresh_from_db()
        self.assertEqual(effective_end(entitlement), self.CLOSES)
        self.assertEqual(self.state_at(self.CLOSES - timedelta(minutes=1)), "active")
        self.assertEqual(self.state_at(self.CLOSES + timedelta(minutes=1)), "read_only")

    def test_switching_on_needs_a_wedding_date(self):
        undated = Wedding.objects.create(owner=self.couple, title="Без дата")
        plan = Plan.objects.get(code="wedding_package")
        for status in (EntitlementStatus.PROVISIONAL, EntitlementStatus.ACTIVE):
            with self.subTest(status=status), self.assertRaises(ValidationError) as caught:
                Entitlement(plan=plan, wedding=undated, status=status).full_clean()
            self.assertIn("wedding", caught.exception.message_dict)
        # Заявка без дата може; включва се едва когато има дата.
        Entitlement(plan=plan, wedding=undated, status=EntitlementStatus.REQUESTED).full_clean()
        Entitlement(plan=plan, wedding=self.wedding, status=EntitlementStatus.ACTIVE).full_clean()

    def test_package_cannot_be_saved_as_switched_on_without_a_wedding_date(self):
        # Не само в таблото: никой път към базата не включва пакет без дата.
        undated = Wedding.objects.create(owner=self.couple, title="Без дата")
        for status in (EntitlementStatus.PROVISIONAL, EntitlementStatus.ACTIVE):
            with self.subTest(status=status), self.assertRaises(ValidationError):
                switch_on("wedding_package", wedding=undated, status=status)
        requested = switch_on(
            "wedding_package", wedding=undated, status=EntitlementStatus.REQUESTED
        )
        requested.status = EntitlementStatus.ACTIVE
        with self.assertRaises(ValidationError):
            requested.save()
        self.assertEqual(Entitlement.objects.get().status, EntitlementStatus.REQUESTED)
        self.assertEqual(self.state_at(utc(2027, 3, 1, 12, 0)), "none")

    def test_package_that_lost_every_date_is_held_only_by_the_cap(self):
        # Не бива да се случва (горната проба). Ако данните все пак са такива,
        # платилият не остава заключен, а таванът продължава да важи.
        entitlement = self.package()
        Entitlement.objects.update(covered_date=None)
        Wedding.objects.update(date=None)
        entitlement.refresh_from_db()
        self.assertEqual(effective_end(entitlement), self.STARTS + timedelta(days=548))


class DateChangeTests(PlansTestCase):
    def test_couple_moves_the_date_twice_and_then_needs_the_team(self):
        entitlement = self.package()

        change_covered_date(entitlement, date(2027, 7, 3), by=self.couple)
        change_covered_date(entitlement, date(2027, 9, 4), by=self.couple)
        with self.assertRaises(NeedsStaff) as caught:
            change_covered_date(entitlement, date(2027, 10, 2), by=self.couple)

        self.assertEqual(caught.exception.status_code, 403)
        self.assertEqual(caught.exception.detail["code"], "needs_staff")
        entitlement.refresh_from_db()
        self.wedding.refresh_from_db()
        self.assertEqual(entitlement.covered_date, date(2027, 9, 4))
        self.assertEqual(entitlement.date_changes, 2)
        self.assertEqual(self.wedding.date, date(2027, 9, 4))

    def test_team_can_move_the_date_after_that(self):
        entitlement = self.package(date_changes=2)
        changed = change_covered_date(entitlement, date(2027, 10, 2), by=self.staff)
        for row in (changed, entitlement):
            self.assertEqual((row.covered_date, row.date_changes), (date(2027, 10, 2), 3))
        self.wedding.refresh_from_db()
        self.assertEqual(self.wedding.date, date(2027, 10, 2))

    def test_number_of_free_moves_comes_from_the_settings(self):
        entitlement = self.package()
        set_number("max_date_changes", 0)
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 7, 3), by=self.couple)
        set_number("max_date_changes", 1)
        change_covered_date(entitlement, date(2027, 7, 3), by=self.couple)
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 7, 10), by=self.couple)

    def test_couple_cannot_move_the_date_further_than_the_agreed_days(self):
        entitlement = self.package()
        self.assertEqual(core_services.get_setting("max_date_shift_days"), 365)
        too_far = {
            "later": date(2028, 6, 12),  # 366 дни напред
            "earlier": date(2026, 6, 11),  # 366 дни назад
        }
        for name, new_date in too_far.items():
            with self.subTest(move=name):
                with self.assertRaises(NeedsStaff) as caught:
                    change_covered_date(entitlement, new_date, by=self.couple)
                self.assertEqual(caught.exception.detail["code"], "needs_staff")
        entitlement.refresh_from_db()
        self.wedding.refresh_from_db()
        self.assertEqual((entitlement.covered_date, entitlement.date_changes), (date(2027, 6, 12), 0))
        self.assertEqual(self.wedding.date, date(2027, 6, 12))
        # Точно на границата минава — и се брои за едно местене.
        change_covered_date(entitlement, date(2028, 6, 11), by=self.couple)
        self.assertEqual((entitlement.covered_date, entitlement.date_changes), (date(2028, 6, 11), 1))

    def test_how_far_the_date_moves_comes_from_the_settings(self):
        entitlement = self.package()
        set_number("max_date_shift_days", 30)
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 7, 13), by=self.couple)  # 31 дни
        change_covered_date(entitlement, date(2027, 7, 12), by=self.couple)  # 30 дни
        # Мери се от датата, за която пакетът важи в момента, не от първата.
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 6, 11), by=self.couple)
        set_number("max_date_shift_days", 0)
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 7, 13), by=self.couple)

    def test_team_moves_the_date_as_far_as_needed(self):
        entitlement = self.package()
        set_number("max_date_shift_days", 30)
        change_covered_date(entitlement, date(2029, 6, 9), by=self.staff)
        self.assertEqual((entitlement.covered_date, entitlement.date_changes), (date(2029, 6, 9), 1))

    def test_team_member_is_a_client_like_any_other_in_their_own_wedding(self):
        entitlement = self.package(date_changes=2)
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2027, 7, 3), by=self.staff, self_service=True)
        entitlement.date_changes = 0
        entitlement.save()
        with self.assertRaises(NeedsStaff):
            change_covered_date(entitlement, date(2029, 6, 9), by=self.staff, self_service=True)
        entitlement.refresh_from_db()
        self.assertEqual(entitlement.covered_date, date(2027, 6, 12))

    def test_same_date_is_not_counted_as_a_move(self):
        entitlement = self.package(date_changes=2)
        change_covered_date(entitlement, date(2027, 6, 12), by=self.couple)
        entitlement.refresh_from_db()
        self.assertEqual(entitlement.date_changes, 2)

    def test_package_follows_the_moved_date(self):
        entitlement = self.package()
        change_covered_date(entitlement, date(2027, 7, 3), by=self.couple)
        self.assertEqual(effective_end(entitlement), sofia(2027, 7, 4, 12, 0))
        self.assertEqual(self.state_at(sofia(2027, 7, 4, 11, 59)), "active")
        self.assertEqual(self.state_at(sofia(2027, 7, 4, 12, 0)), "read_only")

    def test_moving_the_date_cannot_beat_the_cap(self):
        entitlement = self.package()
        change_covered_date(entitlement, date(2030, 6, 8), by=self.staff)
        self.assertEqual(effective_end(entitlement), self.STARTS + timedelta(days=548))

    def test_date_cannot_be_removed_or_set_on_a_business(self):
        with self.assertRaises(ValidationError):
            change_covered_date(self.package(), None, by=self.staff)
        ads = switch_on("business_ads", business=self.business)
        with self.assertRaises(ValidationError):
            change_covered_date(ads, date(2027, 7, 3), by=self.staff)


class BusinessAccessTests(PlansTestCase):
    NOW = utc(2027, 2, 1, 12, 0)
    FROM = utc(2027, 1, 1, 0, 0)
    TO = utc(2027, 4, 1, 0, 0)

    def on(self, code, **extra):
        extra.setdefault("starts_at", self.FROM)
        return switch_on(code, business=self.business, **extra)

    def copy_of(self, code, **features):
        """Копие на план с други числа: част -> (включено, число)."""
        copy = clone_plan(Plan.objects.get(code=code))
        for key, (enabled, limit) in features.items():
            copy.features.filter(feature__key=key).update(enabled=enabled, limit=limit)
        return copy

    def test_one_paid_plan_opens_only_its_own_parts(self):
        self.on("business_ads", ends_at=self.TO)
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(
            access.features(),
            {
                "ads_external": {"mode": "full", "limit": None},
                "ads_site": {"mode": "full", "limit": 2},
                "client_manager": {"mode": "off", "limit": 0},
                "industry_module": {"mode": "off", "limit": 0},
                "shop_products": {"mode": "off", "limit": 0},
            },
        )
        self.assertEqual((access.state, access.valid_until), ("active", self.TO))

    def test_two_paid_plans_add_up(self):
        self.on("business_ads")
        self.on("business_shop")
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(
            self.modes(access, BUSINESS_KEYS),
            {
                "ads_site": "full",
                "ads_external": "full",
                "client_manager": "off",
                "shop_products": "full",
                "industry_module": "off",
            },
        )
        self.assertEqual(access.limit("ads_site"), 2)
        self.assertEqual(access.limit("shop_products"), 100)
        self.assertEqual(len(access.grants), 2)

    def test_larger_limit_wins(self):
        bigger = self.copy_of("business_ads", ads_site=(True, 5))
        self.on("business_ads")
        Entitlement.objects.create(
            plan=bigger, business=self.business, status="active", starts_at=self.FROM
        )
        self.assertEqual(access_for(business=self.business, now=self.NOW).limit("ads_site"), 5)

    def test_unlimited_beats_any_number(self):
        unlimited = self.copy_of("business_ads", ads_site=(True, None))
        Entitlement.objects.create(
            plan=unlimited, business=self.business, status="active", starts_at=self.FROM
        )
        self.on("business_ads")
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(self.part(access, "ads_site"), ("full", None))

    def test_paid_plan_of_another_business_opens_nothing_here(self):
        other = make_business(self.venue_owner, "Друг ресторант")
        switch_on("business_ads", business=other, starts_at=self.FROM)
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(access.mode("ads_site"), "off")
        self.assertEqual(access.grants, [])

    def test_paid_period_runs_between_the_two_dates(self):
        self.on("business_ads", ends_at=self.TO)

        def ads(now):
            return access_for(business=self.business, now=now).mode("ads_site")

        self.assertEqual(ads(self.FROM - timedelta(minutes=1)), "off")
        self.assertEqual(ads(self.FROM), "full")
        self.assertEqual(ads(self.TO - timedelta(minutes=1)), "full")
        self.assertEqual(ads(self.TO), "read")

    def test_stopped_paid_plan_stays_for_viewing_without_a_time_limit(self):
        self.on("business_workplace", ends_at=self.TO)
        access = access_for(business=self.business, now=self.TO + timedelta(days=3650))
        self.assertEqual(access.mode("client_manager"), "read")
        self.assertEqual((access.state, access.valid_until), ("read_only", None))
        access.require("client_manager")
        with self.assertRaises(FeatureLocked):
            access.require("client_manager", write=True)
        # Това, което никога не е било платено, остава затворено.
        self.assertEqual(access.mode("shop_products"), "off")

    def test_ended_plan_is_read_only_while_another_one_is_still_running(self):
        self.on("business_ads", status=EntitlementStatus.ENDED)
        self.on("business_shop")
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(access.mode("ads_site"), "read")
        self.assertEqual(access.mode("shop_products"), "full")
        self.assertEqual(access.state, "active")

    def test_without_a_typed_end_the_period_of_the_plan_applies(self):
        monthly = self.copy_of("business_shop")
        Plan.objects.filter(pk=monthly.pk).update(period_days=30)
        Entitlement.objects.create(
            plan=monthly, business=self.business, status="active", starts_at=self.FROM
        )
        last_day = access_for(business=self.business, now=self.FROM + timedelta(days=29))
        after = access_for(business=self.business, now=self.FROM + timedelta(days=30))
        self.assertEqual(last_day.mode("shop_products"), "full")
        self.assertEqual(after.mode("shop_products"), "read")

    def test_without_any_end_the_plan_runs_until_the_team_stops_it(self):
        self.on("business_shop")
        access = access_for(business=self.business, now=self.FROM + timedelta(days=3650))
        self.assertEqual((access.mode("shop_products"), access.valid_until), ("full", None))

    def test_wedding_plan_switched_on_for_a_business_by_mistake_gives_nothing(self):
        switch_on("wedding_package", business=self.business, starts_at=self.FROM)
        access = access_for(business=self.business, now=self.NOW)
        self.assertEqual(access.state, "none")
        self.assertEqual(self.modes(access, BUSINESS_KEYS), dict.fromkeys(BUSINESS_KEYS, "off"))
        self.assertEqual(self.modes(access, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "off"))


class GuardedView(APIView):
    """Както ще го ползват адресите по-късно: проверката спира заявката сама."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        access_for(wedding=Wedding.objects.get()).require("budget_detailed")
        return Response({"ok": True})

    def post(self, request):
        access_for(wedding=Wedding.objects.get()).require_room("guest_details", used=10)
        return Response({"ok": True})


class RequireTests(PlansTestCase):
    NOW = utc(2027, 3, 1, 12, 0)

    def test_closed_part_is_refused_with_feature_locked(self):
        access = access_for(wedding=self.wedding, now=self.NOW)
        for write in (False, True):
            with self.subTest(write=write), self.assertRaises(FeatureLocked) as caught:
                access.require("budget_detailed", write=write)
            self.assertEqual(caught.exception.status_code, 403)
            self.assertEqual(caught.exception.detail["code"], "feature_locked")
            self.assertEqual(caught.exception.detail["code"].code, "feature_locked")
            self.assertEqual(caught.exception.detail["feature"], "budget_detailed")

    def test_open_part_passes(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.NOW)
        access.require("budget_detailed")
        access.require("budget_detailed", write=True)
        access.require_room("guest_details", used=299)
        access.require_room("seating", used=10_000)  # без граница

    def test_full_part_is_refused_with_limit_reached(self):
        access = access_for(wedding=self.wedding, now=self.NOW)
        access.require_room("guest_details", used=9)
        for used in (10, 11):
            with self.subTest(used=used), self.assertRaises(LimitReached) as caught:
                access.require_room("guest_details", used=used)
            self.assertEqual(caught.exception.status_code, 403)
            self.assertEqual(caught.exception.detail["code"], "limit_reached")
            self.assertEqual(caught.exception.detail["feature"], "guest_details")

    def test_paid_limit_is_a_limit_too(self):
        self.package()
        access = access_for(wedding=self.wedding, now=self.NOW)
        with self.assertRaises(LimitReached):
            access.require_room("guest_details", used=300)
        with self.assertRaises(LimitReached):
            access.require_room("helpers", used=5)

    def test_room_in_a_closed_part_is_feature_locked_not_limit_reached(self):
        access = access_for(wedding=self.wedding, now=self.NOW)
        with self.assertRaises(FeatureLocked):
            access.require_room("helpers", used=0)

    def test_an_address_answers_403_and_names_the_reason(self):
        view = GuardedView.as_view()
        factory = APIRequestFactory()

        locked = view(factory.get("/"))
        self.assertEqual(locked.status_code, 403)
        self.assertEqual(locked.data["code"], "feature_locked")
        self.assertEqual(locked.data["feature"], "budget_detailed")
        self.assertIn("detail", locked.data)

        full = view(factory.post("/"))
        self.assertEqual(full.status_code, 403)
        self.assertEqual(full.data["code"], "limit_reached")

        # Тук часът е истинският, затова пакетът е направен да важи „винаги“.
        Plan.objects.filter(code="wedding_package").update(max_valid_days=None)
        self.wedding.date = date(2999, 1, 1)
        self.wedding.save()
        self.package(starts_at=utc(2020, 1, 1, 0, 0))
        self.assertEqual(view(factory.get("/")).status_code, 200)
        self.assertEqual(view(factory.post("/")).status_code, 200)


class UsageTests(PlansTestCase):
    def test_list_of_names_alone_is_free_and_is_not_counted(self):
        for n in range(50):
            Guest.objects.create(wedding=self.wedding, full_name=f"Гост {n}", side=Side.BRIDE)
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), 0)
        self.assertEqual(usage_for("invitations", wedding=self.wedding), 0)
        # Двойка на безплатния план с 50 имена още има място за 10 с подробности.
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        access.require_room("guest_details", usage_for("guest_details", wedding=self.wedding))

    def test_families_and_sides_are_not_details(self):
        family = Household.objects.create(wedding=self.wedding, name="Петрови")
        for side in Side:
            Guest.objects.create(
                wedding=self.wedding, household=family, full_name=side.label, side=side
            )
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), 0)

    def test_guests_with_details_are_the_ones_counted(self):
        hall = Hall.objects.create(business=self.business, name="Зала")
        table = HallTable.objects.create(
            layout=HallLayout.objects.create(hall=hall, name="Кръгли маси"), label="1", seats=10
        )
        menu = Menu.objects.create(
            business=self.business, name="Класик", price_per_person=Decimal("60")
        )
        details = {
            "phone": {"phone": "0888 123 456"},
            "e-mail": {"email": "ana@example.com"},
            "answer yes": {"rsvp": RsvpStatus.YES},
            "answer no": {"rsvp": RsvpStatus.NO},
            "menu": {"menu_choice": menu},
            "food note": {"dietary_note": "без глутен"},
            "table": {"table": table},
        }
        Guest.objects.create(wedding=self.wedding, full_name="Само име")
        for number, (name, detail) in enumerate(details.items(), start=1):
            with self.subTest(detail=name):
                Guest.objects.create(wedding=self.wedding, full_name=name, **detail)
                self.assertEqual(usage_for("guest_details", wedding=self.wedding), number)
        # Гост с няколко подробности е един гост.
        Guest.objects.create(
            wedding=self.wedding, full_name="Всичко", phone="1", email="v@example.com", table=table
        )
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), len(details) + 1)
        other = Wedding.objects.create(owner=self.couple, title="Друга")
        Guest.objects.create(wedding=other, full_name="Чужд", phone="0888")
        self.assertEqual(usage_for(key="guest_details", wedding=other), 1)
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), len(details) + 1)

    def test_invitations_are_counted_by_the_guests_they_cover(self):
        family = Invitation.objects.create(wedding=self.wedding, recipient_name="Семейство Петрови")
        for name in ("Ана", "Борис", "Васил", "Гергана"):
            Guest.objects.create(wedding=self.wedding, full_name=name, invitation=family)
        Guest.objects.create(wedding=self.wedding, full_name="Без покана")
        # Една покана за четирима е четирима гости с покана, не един.
        self.assertEqual(usage_for("invitations", wedding=self.wedding), 4)

        single = Invitation.objects.create(wedding=self.wedding, recipient_name="Димитър")
        # Покана, към която още няма записан гост, е за един човек.
        self.assertEqual(usage_for("invitations", wedding=self.wedding), 5)
        Guest.objects.create(wedding=self.wedding, full_name="Димитър", invitation=single)
        self.assertEqual(usage_for("invitations", wedding=self.wedding), 5)

        other = Wedding.objects.create(owner=self.couple, title="Друга")
        Invitation.objects.create(wedding=other, recipient_name="Чужди")
        self.assertEqual(usage_for("invitations", wedding=other), 1)
        self.assertEqual(usage_for("invitations", wedding=self.wedding), 5)

    def test_family_invitations_cannot_pass_the_free_limit(self):
        # 3 покани за по 4 души са 12 гости с покана — над безплатните 10.
        for number in range(3):
            family = Invitation.objects.create(
                wedding=self.wedding, recipient_name=f"Семейство {number}"
            )
            for person in range(4):
                Guest.objects.create(
                    wedding=self.wedding, full_name=f"Гост {number}-{person}", invitation=family
                )
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        with self.assertRaises(LimitReached):
            access.require_room("invitations", usage_for("invitations", wedding=self.wedding))

    def test_seating_counts_the_tables_with_guests_on_them(self):
        hall = Hall.objects.create(business=self.business, name="Зала")
        layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        first, second, _empty = (
            HallTable.objects.create(layout=layout, label=str(n), seats=10) for n in (1, 2, 3)
        )
        self.assertEqual(usage_for("seating", wedding=self.wedding), 0)
        Guest.objects.create(wedding=self.wedding, full_name="Ана", table=first)
        Guest.objects.create(wedding=self.wedding, full_name="Борис", table=first)
        Guest.objects.create(wedding=self.wedding, full_name="Васил", table=second)
        Guest.objects.create(wedding=self.wedding, full_name="Гергана")
        self.assertEqual(usage_for("seating", wedding=self.wedding), 2)

    def test_helpers_are_the_members_other_than_the_partner(self):
        people = [User.objects.create_user(email=f"h{n}@example.com") for n in range(3)]
        roles = (MemberRole.PARTNER, MemberRole.HELPER, MemberRole.AGENCY)
        for user, role in zip(people, roles, strict=True):
            WeddingMember.objects.create(wedding=self.wedding, user=user, role=role)
        self.assertEqual(usage_for("helpers", wedding=self.wedding), 2)

    def test_parts_without_a_counter_yet_give_none(self):
        for key in ("budget_detailed", "ai_hall_decor", "ai_tryon", "no_such_part"):
            self.assertIsNone(usage_for(key, wedding=self.wedding), key)
        for key in BUSINESS_KEYS:
            self.assertIsNone(usage_for(key, business=self.business), key)

    def test_one_query_per_count(self):
        for key in ("guest_details", "invitations", "seating", "helpers"):
            with self.subTest(key=key), self.assertNumQueries(1):
                usage_for(key, wedding=self.wedding)

    def test_all_counters_of_several_weddings_come_with_one_query(self):
        other = Wedding.objects.create(owner=self.couple, title="Друга")
        empty = Wedding.objects.create(owner=self.couple, title="Празна")
        hall = Hall.objects.create(business=self.business, name="Зала")
        layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        table = HallTable.objects.create(layout=layout, label="1", seats=10)
        for name in ("Ана", "Борис"):
            Guest.objects.create(wedding=self.wedding, full_name=name, table=table)
        Guest.objects.create(wedding=self.wedding, full_name="Васил")
        Guest.objects.create(wedding=other, full_name="Чужд")
        Invitation.objects.create(wedding=other, recipient_name="Семейство Петрови")
        helper = User.objects.create_user(email="kum@example.com")
        WeddingMember.objects.create(wedding=other, user=helper, role=MemberRole.HELPER)

        weddings = [self.wedding, other, empty]
        with self.assertNumQueries(1):
            usage = usage_for_many(weddings=weddings)
        self.assertEqual(
            usage,
            {
                # Двамата на масата са с подробности; „Васил“ е само име.
                self.wedding.pk: {"guest_details": 2, "invitations": 0, "seating": 1, "helpers": 0},
                other.pk: {"guest_details": 0, "invitations": 1, "seating": 0, "helpers": 1},
                empty.pk: {"guest_details": 0, "invitations": 0, "seating": 0, "helpers": 0},
            },
        )
        # Същите числа, които дава броячът един по един.
        for wedding in weddings:
            for key, number in usage[wedding.pk].items():
                with self.subTest(wedding=wedding.title, key=key):
                    self.assertEqual(usage_for(key, wedding=wedding), number)

    def test_counters_at_once_for_businesses_and_for_nobody(self):
        # Фирмите още нямат броячи: отговорът е празен и не струва заявка.
        with self.assertNumQueries(0):
            self.assertEqual(usage_for_many(businesses=[self.business]), {self.business.pk: {}})
            self.assertEqual(usage_for_many(weddings=[]), {})
            self.assertEqual(usage_for_many(businesses=[]), {})
        with self.assertRaises(TypeError):
            usage_for_many()
        with self.assertRaises(TypeError):
            usage_for_many(weddings=[self.wedding], businesses=[self.business])

    def test_every_counter_is_in_the_answer_for_many(self):
        usage = usage_for_many(weddings=[self.wedding])[self.wedding.pk]
        self.assertEqual(set(usage), {"guest_details", "invitations", "seating", "helpers"})

    def test_usage_and_room_work_together(self):
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        for n in range(9):
            Guest.objects.create(wedding=self.wedding, full_name=f"Гост {n}", phone=f"0888 00{n}")
        # Деветима с подробности: има място за още един.
        access.require_room("guest_details", usage_for("guest_details", wedding=self.wedding))
        Guest.objects.create(wedding=self.wedding, full_name="Десети", email="d@example.com")
        with self.assertRaises(LimitReached):
            access.require_room("guest_details", usage_for("guest_details", wedding=self.wedding))


class GrantStateTests(PlansTestCase):
    """Положението на всяко включено платено поотделно — за „кой съм аз“."""

    NOW = utc(2027, 3, 1, 12, 0)

    def states(self, **target):
        access = access_for(now=self.NOW, **target)
        return {grant.entitlement.plan.code: grant.state for grant in access.grants}

    def test_each_entitlement_of_a_business_has_its_own_state(self):
        long_ago = utc(2026, 1, 1, 0, 0)
        switch_on("business_ads", business=self.business, starts_at=long_ago)
        switch_on(
            "business_shop",
            business=self.business,
            starts_at=long_ago,
            status=EntitlementStatus.ENDED,
        )
        switch_on(
            "business_workplace",
            business=self.business,
            starts_at=long_ago,
            status=EntitlementStatus.REQUESTED,
        )
        self.assertEqual(
            self.states(business=self.business),
            {"business_ads": "active", "business_shop": "read_only", "business_workplace": None},
        )

    def test_state_of_the_wedding_package_follows_its_life(self):
        package = self.package(status=EntitlementStatus.PROVISIONAL, starts_at=self.NOW)
        self.assertEqual(self.states(wedding=self.wedding), {"wedding_package": "provisional"})
        package.status = EntitlementStatus.ACTIVE
        package.save()
        self.assertEqual(self.states(wedding=self.wedding), {"wedding_package": "active"})
        after_the_wedding = access_for(wedding=self.wedding, now=utc(2027, 6, 20, 12, 0))
        self.assertEqual(after_the_wedding.grants[0].state, "read_only")
        self.assertEqual(after_the_wedding.state, "read_only")
        long_after = access_for(wedding=self.wedding, now=utc(2028, 6, 20, 12, 0))
        self.assertEqual(long_after.grants[0].state, "expired")
        self.assertEqual(long_after.state, "expired")


class QueryCountTests(PlansTestCase):
    NOW = utc(2027, 3, 1, 12, 0)

    def test_the_answer_costs_the_same_few_queries_whatever_is_switched_on(self):
        # Включените платени, таблицата „план × част“ и числата. Третата
        # заявка е само вътре в операция към базата, както вървят пробите.
        with self.assertNumQueries(3):
            access_for(wedding=self.wedding, now=self.NOW)

        self.package()
        self.package(status=EntitlementStatus.REFUNDED)
        with self.assertNumQueries(3):
            access = access_for(wedding=self.wedding, now=self.NOW)
        with self.assertNumQueries(0):
            self.assertEqual(self.modes(access, WEDDING_KEYS), dict.fromkeys(WEDDING_KEYS, "full"))
            self.assertEqual(access.limit("guest_details"), 300)
            access.require("budget_detailed", write=True)
            self.assertEqual(len(access.features()), 7)
            self.assertEqual(
                (access.state, access.valid_until, access.plan_code),
                ("active", self.CLOSES, "wedding_package"),
            )

        switch_on("business_ads", business=self.business)
        switch_on("business_shop", business=self.business)
        switch_on("business_workplace", business=self.business)
        with self.assertNumQueries(3):
            access_for(business=self.business, now=self.NOW)

    def test_on_the_server_the_numbers_are_remembered_and_cost_no_query(self):
        outside = mock.patch.object(core_services, "_in_transaction", return_value=False)
        outside.start()
        self.addCleanup(outside.stop)
        clear_settings_cache()
        self.addCleanup(clear_settings_cache)

        self.package()
        access_for(wedding=self.wedding, now=self.NOW)
        with self.assertNumQueries(2):
            access = access_for(wedding=self.wedding, now=self.NOW)
        self.assertEqual(access.state, "active")


class BudgetStaysFreeTests(PlansTestCase):
    """Простата сметка е вярна за всички: не пита кой какво е платил."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        hall = Hall.objects.create(
            business=cls.business, name="Зала", rental_price=Decimal("500"), prices_public=True
        )
        cls.wedding.venue = cls.business
        cls.wedding.layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        cls.wedding.menu = Menu.objects.create(
            business=cls.business, name="Класик", price_per_person=Decimal("60")
        )
        cls.wedding.expected_guests = 100
        cls.wedding.save()

    def test_summary_is_the_same_with_and_without_the_package(self):
        free = summarize(self.wedding)
        self.package()
        paid = summarize(self.wedding)
        Entitlement.objects.update(status=EntitlementStatus.ENDED)
        ended = summarize(self.wedding)
        self.assertEqual(free.total, Decimal("6500.00"))
        self.assertEqual(free, paid)
        self.assertEqual(free, ended)

    def test_summary_never_reads_the_plans(self):
        self.package()
        with CaptureQueriesContext(connection) as queries:
            summarize(self.wedding)
        self.assertTrue(queries.captured_queries)
        touched = [query["sql"] for query in queries if "plans_" in query["sql"]]
        self.assertEqual(touched, [])
        source = inspect.getsource(budget_services).lower()
        self.assertNotIn("plans", source)
        self.assertNotIn("entitlement", source)


class ConstraintTests(PlansTestCase):
    def setUp(self):
        self.plan = Plan.objects.get(code="wedding_package")

    def test_entitlement_without_a_target_is_refused_by_the_database(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Entitlement.objects.create(plan=self.plan)

    def test_entitlement_for_both_a_wedding_and_a_business_is_refused_by_the_database(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Entitlement.objects.create(plan=self.plan, wedding=self.wedding, business=self.business)

    def test_exactly_one_target_is_also_checked_before_saving(self):
        for target in ({}, {"wedding": self.wedding, "business": self.business}):
            with self.subTest(target=sorted(target)), self.assertRaises(ValidationError) as caught:
                Entitlement(plan=self.plan, **target).full_clean()
            self.assertIn("exactly one", str(caught.exception))

    def test_one_target_is_accepted(self):
        Entitlement.objects.create(plan=self.plan, wedding=self.wedding)
        Entitlement.objects.create(
            plan=Plan.objects.get(code="business_ads"), business=self.business
        )
        self.assertEqual(Entitlement.objects.count(), 2)

    def test_there_is_only_one_free_plan_for_an_audience(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Plan.objects.create(code="wedding_free_two", audience="wedding", billing="free")
        Plan.objects.create(code="wedding_gift", audience="wedding", billing="one_time")

    def test_feature_appears_once_in_a_plan(self):
        row = PlanFeature.objects.filter(plan=self.plan).first()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PlanFeature.objects.create(plan=self.plan, feature=row.feature, enabled=True)

    def test_plan_and_feature_in_use_cannot_be_deleted(self):
        self.package()
        with self.assertRaises(ProtectedError):
            self.plan.delete()
        with self.assertRaises(ProtectedError):
            Feature.objects.get(key="seating").delete()

    def test_business_with_something_paid_cannot_be_deleted(self):
        switch_on("business_ads", business=self.business)
        with self.assertRaises(ProtectedError):
            self.business.delete()

    def test_wedding_can_always_be_deleted_by_its_owner(self):
        self.package()
        self.wedding.delete()
        self.assertFalse(Entitlement.objects.exists())


class ValidationTests(PlansTestCase):
    def errors(self, instance) -> dict:
        with self.assertRaises(ValidationError) as caught:
            instance.full_clean()
        return caught.exception.message_dict

    def test_plan_must_match_the_kind_of_client(self):
        ads = Plan.objects.get(code="business_ads")
        package = Plan.objects.get(code="wedding_package")
        self.assertIn("plan", self.errors(Entitlement(plan=ads, wedding=self.wedding)))
        self.assertIn("plan", self.errors(Entitlement(plan=package, business=self.business)))

    def test_free_plan_is_never_switched_on(self):
        free = Plan.objects.get(code="wedding_free")
        self.assertIn("plan", self.errors(Entitlement(plan=free, wedding=self.wedding)))

    def test_end_must_be_after_the_start(self):
        ads = Plan.objects.get(code="business_ads")
        wrong = Entitlement(
            plan=ads, business=self.business, starts_at=utc(2027, 4, 1), ends_at=utc(2027, 1, 1)
        )
        self.assertIn("ends_at", self.errors(wrong))

    def test_money_is_never_negative(self):
        ads = Plan.objects.get(code="business_ads")
        wrong = Entitlement(plan=ads, business=self.business, amount=Decimal("-1"))
        self.assertIn("amount", self.errors(wrong))
        plan = Plan(code="x", audience="business", billing="period", price=Decimal("-1"))
        self.assertIn("price", self.errors(plan))

    def test_feature_of_the_other_audience_does_not_fit_the_plan(self):
        package = Plan.objects.get(code="wedding_package")
        ads_site = Feature.objects.get(key="ads_site")
        row = PlanFeature(plan=package, feature=ads_site, enabled=True, limit=2)
        self.assertIn("feature", self.errors(row))

    def test_switch_takes_no_number(self):
        clone = clone_plan(Plan.objects.get(code="wedding_package"))
        row = clone.features.get(feature__key="budget_detailed")
        row.limit = 5
        self.assertIn("limit", self.errors(row))

    def test_wedding_package_lasts_at_least_through_the_wedding_day(self):
        plan = Plan(code="short", audience="wedding", billing="one_time", grace_days=0)
        self.assertIn("grace_days", self.errors(plan))


class CloneTests(PlansTestCase):
    def test_copy_has_the_same_numbers_and_a_new_code(self):
        original = Plan.objects.get(code="wedding_package")
        copy = clone_plan(original)
        self.assertEqual(copy.code, "wedding_package_v2")
        self.assertEqual(
            (copy.audience, copy.billing, copy.grace_days, copy.max_valid_days, copy.price),
            ("wedding", "one_time", 1, 548, None),
        )
        self.assertEqual(plan_rows(copy.code), plan_rows("wedding_package"))
        self.assertEqual(clone_plan(original).code, "wedding_package_v3")
        self.assertEqual(clone_plan(copy).code, "wedding_package_v4")

    def test_buyers_stay_on_the_old_plan_when_the_copy_changes(self):
        self.package()
        copy = clone_plan(Plan.objects.get(code="wedding_package"))
        copy.features.filter(feature__key="guest_details").update(limit=500)
        access = access_for(wedding=self.wedding, now=utc(2027, 3, 1, 12, 0))
        self.assertEqual(access.limit("guest_details"), 300)

    def test_free_plan_is_not_copied(self):
        with self.assertRaises(ValidationError):
            clone_plan(Plan.objects.get(code="business_free"))
        self.assertEqual(Plan.objects.count(), 6)


def plan_form(plan, **changes) -> dict:
    """Каквото праща формата на плана в таблото, без нищо променено."""

    def text(value):
        return "" if value is None else str(value)

    data = {
        "audience": plan.audience,
        "billing": plan.billing,
        "period_days": text(plan.period_days),
        "grace_days": text(plan.grace_days),
        "max_valid_days": text(plan.max_valid_days),
        "price": text(plan.price),
        "currency": plan.currency,
    }
    rows = list(plan.features.order_by("id"))
    data |= {
        "features-TOTAL_FORMS": len(rows),
        "features-INITIAL_FORMS": len(rows),
        "features-MIN_NUM_FORMS": 0,
        "features-MAX_NUM_FORMS": 1000,
    }
    for index, row in enumerate(rows):
        data[f"features-{index}-id"] = row.pk
        data[f"features-{index}-plan"] = plan.pk
        data[f"features-{index}-feature"] = row.feature_id
        data[f"features-{index}-limit"] = text(row.limit)
        if row.enabled:
            data[f"features-{index}-enabled"] = "on"
    return data | changes


def new_plan_form(code, rows=(), **changes) -> dict:
    """Формата за нов план за сватба; rows = [(част, включено, число), …]."""
    data = {
        "code": code,
        "audience": "wedding",
        "billing": "one_time",
        "period_days": "",
        "grace_days": "1",
        "max_valid_days": "",
        "price": "",
        "currency": "EUR",
        "features-TOTAL_FORMS": len(rows),
        "features-INITIAL_FORMS": 0,
        "features-MIN_NUM_FORMS": 0,
        "features-MAX_NUM_FORMS": 1000,
    }
    for index, (feature, enabled, limit) in enumerate(rows):
        data |= {
            f"features-{index}-id": "",
            f"features-{index}-plan": "",
            f"features-{index}-feature": feature.pk,
            f"features-{index}-enabled": enabled,
            f"features-{index}-limit": limit,
        }
    return data | changes


class AdminTests(PlansTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.plan = Plan.objects.get(code="wedding_package")

    def setUp(self):
        self.client.force_login(self.boss)

    def plan_url(self, plan=None):
        return f"/admin/plans/plan/{(plan or self.plan).pk}/change/"

    def guests_row(self, plan=None):
        """На кой ред във формата е „подробен списък с гости“ и самият ред."""
        rows = list((plan or self.plan).features.order_by("id"))
        index = next(i for i, row in enumerate(rows) if row.feature.key == "guest_details")
        return index, rows[index]

    def formset_error_codes(self, response):
        formset = response.context["inline_admin_formsets"][0].formset
        return [error.code for error in formset.non_form_errors().as_data()]

    def test_pages_open(self):
        entitlement = self.package()
        feature = Feature.objects.get(key="seating")
        for url in (
            "/admin/plans/feature/",
            "/admin/plans/feature/add/",
            f"/admin/plans/feature/{feature.pk}/change/",
            "/admin/plans/plan/",
            "/admin/plans/plan/add/",
            self.plan_url(),
            "/admin/plans/entitlement/",
            "/admin/plans/entitlement/add/",
            f"/admin/plans/entitlement/{entitlement.pk}/change/",
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_plans_are_not_open_to_people_outside_the_team(self):
        self.client.force_login(self.couple)
        for url in ("/admin/plans/plan/", "/admin/plans/entitlement/add/", "/admin/core/setting/"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 302)

    # --- Части ---

    def test_feature_is_fixed_once_created_except_for_its_title(self):
        feature = Feature.objects.get(key="seating")
        response = self.client.post(
            f"/admin/plans/feature/{feature.pk}/change/",
            {"key": "renamed", "audience": "business", "kind": "switch", "title": "New title"},
        )
        self.assertEqual(response.status_code, 302)
        feature.refresh_from_db()
        self.assertEqual(
            (feature.key, feature.audience, feature.kind, feature.title),
            ("seating", "wedding", "limit", "New title"),
        )

    def test_new_feature_gets_its_key_when_created(self):
        response = self.client.post(
            "/admin/plans/feature/add/",
            {"key": "gift_list", "audience": "wedding", "kind": "switch", "title": "Gift list"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertTrue(Feature.objects.filter(key="gift_list").exists())

    # --- Планове ---

    def test_plan_without_buyers_is_edited_freely(self):
        index, row = self.guests_row()
        response = self.client.post(
            self.plan_url(), plan_form(self.plan, **{f"features-{index}-limit": "400"})
        )
        self.assertEqual(response.status_code, 302)
        row.refresh_from_db()
        self.assertEqual(row.limit, 400)

    def test_features_of_a_plan_with_buyers_cannot_be_changed(self):
        self.package()
        index, row = self.guests_row()
        attempts = {
            "another number": {f"features-{index}-limit": "5"},
            "switched off": {f"features-{index}-enabled": ""},
            "deleted": {f"features-{index}-DELETE": "on"},
        }
        for name, change in attempts.items():
            with self.subTest(attempt=name):
                response = self.client.post(self.plan_url(), plan_form(self.plan, **change))
                self.assertEqual(response.status_code, 200)
                self.assertEqual(self.formset_error_codes(response), ["plan_locked"])
                self.assertContains(response, "Clone plan")
                row.refresh_from_db()
                self.assertEqual((row.enabled, row.limit), (True, 300))

    def test_feature_cannot_be_added_to_a_plan_with_buyers(self):
        self.package()
        extra = Feature.objects.create(
            key="gift_list", audience="wedding", kind="switch", title="Gift list"
        )
        data = plan_form(self.plan)
        new = data["features-TOTAL_FORMS"]
        data |= {
            "features-TOTAL_FORMS": new + 1,
            f"features-{new}-id": "",
            f"features-{new}-plan": self.plan.pk,
            f"features-{new}-feature": extra.pk,
            f"features-{new}-enabled": "on",
            f"features-{new}-limit": "",
        }
        response = self.client.post(self.plan_url(), data)
        self.assertEqual(self.formset_error_codes(response), ["plan_locked"])
        self.assertFalse(PlanFeature.objects.filter(feature=extra).exists())

    def test_provisional_buyer_locks_the_plan_too_but_a_request_does_not(self):
        index, row = self.guests_row()
        change = {f"features-{index}-limit": "5"}

        requested = self.package(status=EntitlementStatus.REQUESTED)
        response = self.client.post(self.plan_url(), plan_form(self.plan, **change))
        self.assertEqual(response.status_code, 302)

        requested.status = EntitlementStatus.PROVISIONAL
        requested.save()
        change = {f"features-{index}-limit": "6"}
        response = self.client.post(self.plan_url(), plan_form(self.plan, **change))
        self.assertEqual(self.formset_error_codes(response), ["plan_locked"])
        row.refresh_from_db()
        self.assertEqual(row.limit, 5)

    def test_price_of_a_plan_with_buyers_can_still_be_set(self):
        self.package()
        response = self.client.post(self.plan_url(), plan_form(self.plan, price="49.00"))
        self.assertEqual(response.status_code, 302)
        self.plan.refresh_from_db()
        self.assertEqual(self.plan.price, Decimal("49.00"))

    def plan_days(self, plan):
        plan.refresh_from_db()
        return plan.period_days, plan.grace_days, plan.max_valid_days

    def test_days_of_a_plan_with_buyers_cannot_be_changed(self):
        entitlement = self.package()
        end = effective_end(entitlement)
        self.assertEqual(end, self.CLOSES)

        page = self.client.get(self.plan_url())
        for name in ("period_days", "grace_days", "max_valid_days"):
            self.assertNotContains(page, f'name="{name}"')
        # Страницата казва защо и какво се прави вместо това.
        self.assertContains(page, "its days cannot be changed")
        self.assertContains(page, "Clone plan")

        attempts = {
            "longer after the wedding": {"grace_days": "30"},
            "shorter cap": {"max_valid_days": "5"},
            "longer cap": {"max_valid_days": "3650"},
            "a period": {"period_days": "7"},
            "all at once": {"grace_days": "30", "max_valid_days": "5", "period_days": "7"},
        }
        for name, change in attempts.items():
            with self.subTest(attempt=name):
                response = self.client.post(self.plan_url(), plan_form(self.plan, **change))
                self.assertEqual(response.status_code, 302)
                self.assertEqual(self.plan_days(self.plan), (None, 1, 548))
                # Платилият не губи и не печели нито ден.
                bought = Entitlement.objects.get(pk=entitlement.pk)
                self.assertEqual(effective_end(bought), end)
                self.assertEqual(self.state_at(self.CLOSES - timedelta(minutes=1)), "active")
                self.assertEqual(self.state_at(self.CLOSES), "read_only")

    def test_days_of_a_period_plan_with_buyers_cannot_be_changed(self):
        ads = Plan.objects.get(code="business_ads")
        Plan.objects.filter(pk=ads.pk).update(period_days=30)
        bought = switch_on("business_ads", business=self.business, starts_at=self.STARTS)
        end = self.STARTS + timedelta(days=30)
        self.assertEqual(effective_end(bought), end)
        ads.refresh_from_db()
        response = self.client.post(self.plan_url(ads), plan_form(ads, period_days="3650"))
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.plan_days(ads), (30, 0, None))
        self.assertEqual(effective_end(Entitlement.objects.get(pk=bought.pk)), end)

    def test_provisional_buyer_locks_the_days_too_but_a_request_does_not(self):
        requested = self.package(status=EntitlementStatus.REQUESTED)
        response = self.client.post(self.plan_url(), plan_form(self.plan, grace_days="2"))
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.plan_days(self.plan), (None, 2, 548))

        requested.status = EntitlementStatus.PROVISIONAL
        requested.save()
        self.client.post(self.plan_url(), plan_form(self.plan, grace_days="9"))
        self.assertEqual(self.plan_days(self.plan), (None, 2, 548))

    def test_days_are_changed_in_a_copy_and_buyers_keep_theirs(self):
        entitlement = self.package()
        copy = clone_plan(self.plan)
        changed = plan_form(copy, grace_days="3", max_valid_days="700")
        self.assertEqual(self.client.post(self.plan_url(copy), changed).status_code, 302)
        self.assertEqual(self.plan_days(copy), (None, 3, 700))
        self.assertEqual(self.plan_days(self.plan), (None, 1, 548))
        self.assertEqual(effective_end(Entitlement.objects.get(pk=entitlement.pk)), self.CLOSES)

    def test_plan_keeps_its_code_and_kind_once_created(self):
        changed = plan_form(self.plan, code="renamed", audience="business", billing="period")
        response = self.client.post(self.plan_url(), changed | {"grace_days": "2"})
        self.assertEqual(response.status_code, 302)
        self.plan.refresh_from_db()
        self.assertEqual(
            (self.plan.code, self.plan.audience, self.plan.billing, self.plan.grace_days),
            ("wedding_package", "wedding", "one_time", 2),
        )

    def test_new_plan_is_created_with_its_features(self):
        seating = Feature.objects.get(key="seating")
        response = self.client.post(
            "/admin/plans/plan/add/", new_plan_form("wedding_gift", rows=[(seating, "on", "")])
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(plan_rows("wedding_gift"), {"seating": (True, None)})

    def test_new_plan_cannot_take_a_feature_of_the_other_audience(self):
        ads_site = Feature.objects.get(key="ads_site")
        response = self.client.post(
            "/admin/plans/plan/add/", new_plan_form("wedding_gift", rows=[(ads_site, "on", "2")])
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.formset_error_codes(response), ["wrong_audience"])
        self.assertFalse(Plan.objects.filter(code="wedding_gift").exists())

    def test_second_free_plan_is_refused(self):
        data = new_plan_form("wedding_free_two", billing="free", grace_days="0")
        response = self.client.post("/admin/plans/plan/add/", data)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(Plan.objects.filter(code="wedding_free_two").exists())

    def test_wedding_package_shorter_than_the_wedding_day_is_refused(self):
        data = new_plan_form("wedding_short", grace_days="0")
        response = self.client.post("/admin/plans/plan/add/", data)
        self.assertEqual(response.status_code, 200)
        self.assertIn("grace_days", response.context["adminform"].form.errors)
        self.assertFalse(Plan.objects.filter(code="wedding_short").exists())

    def test_feature_of_the_other_audience_is_refused_in_a_plan(self):
        index, row = self.guests_row()
        ads_site = Feature.objects.get(key="ads_site")
        response = self.client.post(
            self.plan_url(), plan_form(self.plan, **{f"features-{index}-feature": ads_site.pk})
        )
        self.assertEqual(response.status_code, 200)
        row.refresh_from_db()
        self.assertEqual(row.feature.key, "guest_details")

    def test_clone_action_makes_an_editable_copy(self):
        self.package()
        chosen = {"action": "clone", "_selected_action": [self.plan.pk]}
        response = self.client.post("/admin/plans/plan/", chosen, follow=True)
        self.assertEqual(response.status_code, 200)
        copy = Plan.objects.get(code="wedding_package_v2")
        self.assertEqual(plan_rows(copy.code), plan_rows("wedding_package"))
        self.assertIn("wedding_package_v2", [str(m) for m in response.context["messages"]][0])

        # Копието няма купувачи и се редактира.
        index, row = self.guests_row(copy)
        response = self.client.post(
            self.plan_url(copy), plan_form(copy, **{f"features-{index}-limit": "400"})
        )
        self.assertEqual(response.status_code, 302)
        row.refresh_from_db()
        self.assertEqual(row.limit, 400)
        self.assertEqual(plan_rows("wedding_package")["guest_details"], (True, 300))

    def test_clone_action_refuses_the_free_plan(self):
        free = Plan.objects.get(code="wedding_free")
        chosen = {"action": "clone", "_selected_action": [free.pk]}
        response = self.client.post("/admin/plans/plan/", chosen, follow=True)
        self.assertEqual(Plan.objects.count(), 6)
        self.assertIn("wedding_free", [str(m) for m in response.context["messages"]][0])

    def test_free_plan_is_edited_directly(self):
        free = Plan.objects.get(code="wedding_free")
        # Дори ако някой по грешка го е „включил“ на сватба: той няма купувачи.
        Entitlement.objects.create(plan=free, wedding=self.wedding, status="active")
        index, row = self.guests_row(free)
        response = self.client.post(
            self.plan_url(free), plan_form(free, **{f"features-{index}-limit": "0"})
        )
        self.assertEqual(response.status_code, 302)
        row.refresh_from_db()
        self.assertEqual(row.limit, 0)

    # --- Включване на платено ---

    def entitlement_form(self, **changes) -> dict:
        data = {
            "plan": self.plan.pk,
            "wedding": self.wedding.pk,
            "business": "",
            "status": "active",
            "source": "manual",
            "starts_at_0": "2027-01-10",
            "starts_at_1": "09:00:00",
            "ends_at_0": "",
            "ends_at_1": "",
            "covered_date": "",
            "date_changes": "0",
            "amount": "49.00",
            "payment_ref": "SV-0001",
            "paid_by": self.couple.pk,
            "note": "Bank transfer",
            "reason": "Transfer SV-0001 received",
        }
        return data | changes

    def test_switching_on_records_who_did_it(self):
        response = self.client.post(
            "/admin/plans/entitlement/add/", self.entitlement_form(granted_by=self.couple.pk)
        )
        self.assertEqual(response.status_code, 302)
        entitlement = Entitlement.objects.get()
        self.assertEqual(entitlement.granted_by, self.boss)
        self.assertEqual(entitlement.paid_by, self.couple)
        self.assertEqual(entitlement.amount, Decimal("49.00"))
        self.assertEqual(entitlement.starts_at, self.STARTS)
        self.assertEqual(entitlement.covered_date, date(2027, 6, 12))

    def test_later_edit_by_someone_else_keeps_who_switched_it_on(self):
        self.client.post("/admin/plans/entitlement/add/", self.entitlement_form())
        entitlement = Entitlement.objects.get()
        other = User.objects.create_superuser(email="vtori@example.com", password="x")
        self.client.force_login(other)
        response = self.client.post(
            f"/admin/plans/entitlement/{entitlement.pk}/change/",
            self.entitlement_form(note="Checked", covered_date="2027-06-12", reason=""),
        )
        self.assertEqual(response.status_code, 302)
        entitlement.refresh_from_db()
        self.assertEqual((entitlement.note, entitlement.granted_by), ("Checked", self.boss))

    def test_package_is_not_switched_on_for_a_wedding_without_a_date(self):
        undated = Wedding.objects.create(owner=self.couple, title="Без дата")
        response = self.client.post(
            "/admin/plans/entitlement/add/", self.entitlement_form(wedding=undated.pk)
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("wedding", response.context["adminform"].form.errors)
        self.assertFalse(Entitlement.objects.exists())

    def test_wedding_and_business_together_are_refused(self):
        response = self.client.post(
            "/admin/plans/entitlement/add/", self.entitlement_form(business=self.business.pk)
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(Entitlement.objects.exists())

    def test_neither_wedding_nor_business_is_refused(self):
        response = self.client.post(
            "/admin/plans/entitlement/add/", self.entitlement_form(wedding="")
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(Entitlement.objects.exists())

    # --- Дневник на действията ---

    ADD = "/admin/plans/entitlement/add/"

    GRANTED = ("entitlement_granted", "Transfer SV-0001 received")

    def log(self):
        return list(AdminAction.objects.order_by("id").values_list("action", "reason"))

    def change_url(self, entitlement):
        return f"/admin/plans/entitlement/{entitlement.pk}/change/"

    def change(self, entitlement, **changes):
        form = self.entitlement_form(covered_date="2027-06-12", **changes)
        response = self.client.post(self.change_url(entitlement), form)
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))

    def granted(self, **changes):
        """Пакет, включен от таблото — с първия ред в дневника."""
        response = self.client.post(self.ADD, self.entitlement_form(**changes))
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        return Entitlement.objects.get()

    def test_switching_on_is_written_in_the_log_of_actions(self):
        entitlement = self.granted()
        row = AdminAction.objects.get()
        self.assertEqual(row.actor, self.boss)
        self.assertEqual(row.action, "entitlement_granted")
        self.assertEqual(
            (row.target_type, row.target_id, row.target_text),
            ("plans.entitlement", str(entitlement.pk), "wedding_package → Мария и Иван"),
        )
        # Причината е написаната във формата — не бележката към записа.
        self.assertEqual(row.reason, "Transfer SV-0001 received")
        # И какво точно е включено: на кого, от кога и парите.
        self.assertEqual(
            row.details,
            f"wedding #{self.wedding.pk}; plan wedding_package; status active; "
            "from 2027-01-10 09:00 UTC to —; wedding date 2027-06-12; amount 49.00 EUR; "
            f"payment ref SV-0001; source manual; paid by user #{self.couple.pk}",
        )

    def test_note_alone_is_changed_without_a_reason_and_without_a_row(self):
        entitlement = self.granted()
        self.change(entitlement, note="Checked", reason="")
        entitlement.refresh_from_db()
        self.assertEqual(entitlement.note, "Checked")
        self.assertEqual(self.log(), [self.GRANTED])

    def test_saving_the_page_untouched_writes_nothing_more(self):
        entitlement = self.granted()
        self.change(entitlement, reason="")
        self.assertEqual(self.log(), [self.GRANTED])

    def test_change_of_the_dates_or_the_money_is_written_with_what_changed(self):
        entitlement = self.granted()
        changes = {
            "amount": ({"amount": "50.00"}, "amount: 49.00 → 50.00"),
            "payment ref": ({"payment_ref": "SV-0002"}, "payment_ref: SV-0001 → SV-0002"),
            "end in the past": (
                {"ends_at_0": "2027-01-20", "ends_at_1": "00:00:00"},
                "ends_at: — → 2027-01-20 00:00 UTC",
            ),
            "start": (
                {"starts_at_0": "2027-01-05"},
                "starts_at: 2027-01-10 09:00 UTC → 2027-01-05 09:00 UTC",
            ),
            "counter of moves": ({"date_changes": "2"}, "date_changes: 0 → 2"),
            "payer": ({"paid_by": self.staff.pk}, f"paid_by: {self.couple.pk} → {self.staff.pk}"),
        }
        sent = {}
        for number, (name, (change, written)) in enumerate(changes.items(), start=1):
            with self.subTest(change=name):
                sent |= change
                self.change(entitlement, reason=f"Reason {number}", **sent)
                row = AdminAction.objects.order_by("id").last()
                self.assertEqual(
                    (row.action, row.actor, row.reason, row.target_id),
                    ("entitlement_changed", self.boss, f"Reason {number}", str(entitlement.pk)),
                )
                # Само току-що смененото — и състоянието на записа след него.
                self.assertEqual(row.details.split("\nchanged: ")[1], written)
                self.assertIn(f"wedding #{self.wedding.pk}; plan wedding_package", row.details)
        self.assertEqual(AdminAction.objects.count(), 1 + len(changes))
        # Краят в миналото наистина е спрял пакета — и това вече личи в дневника.
        self.assertEqual(self.state_at(utc(2027, 3, 1, 12, 0)), "read_only")

    def test_moving_the_wedding_date_of_the_package_is_written_too(self):
        entitlement = self.granted()
        form = self.entitlement_form(covered_date="2027-09-04", reason="Moved by phone")
        self.assertEqual(self.client.post(self.change_url(entitlement), form).status_code, 302)
        row = AdminAction.objects.order_by("id").last()
        self.assertEqual((row.action, row.reason), ("entitlement_changed", "Moved by phone"))
        self.assertIn("covered_date: 2027-06-12 → 2027-09-04", row.details)

    def test_important_change_without_a_reason_is_refused(self):
        entitlement = self.granted()
        before = Entitlement.objects.filter(pk=entitlement.pk).values().get()
        attempts = {
            "ended": {"status": "ended"},
            "refunded": {"status": "refunded"},
            "back to a request": {"status": "requested"},
            "amount": {"amount": "1.00"},
            "payment ref": {"payment_ref": "SV-9999"},
            "payer": {"paid_by": self.staff.pk},
            "source": {"source": "gift"},
            "start": {"starts_at_0": "2026-01-10"},
            "end": {"ends_at_0": "2027-01-20", "ends_at_1": "00:00:00"},
            "wedding date": {"covered_date": "2028-06-10"},
            "counter of moves": {"date_changes": "0", "covered_date": "2027-06-13"},
        }
        for name, change in attempts.items():
            for reason in ("", "   \n "):
                with self.subTest(attempt=name, reason=reason):
                    form = self.entitlement_form(covered_date="2027-06-12", reason=reason)
                    response = self.client.post(self.change_url(entitlement), form | change)
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(list(response.context["adminform"].form.errors), ["reason"])
                    now = Entitlement.objects.filter(pk=entitlement.pk).values().get()
                    self.assertEqual(now, before)
        self.assertEqual(self.log(), [self.GRANTED])

    def test_hidden_starting_value_from_the_page_does_not_spare_the_reason(self):
        # Страницата праща и скрита „начална“ стойност на „от кога“. Който я
        # нагласи да съвпада с новата, пак трябва да напише причина.
        entitlement = self.granted()
        form = self.entitlement_form(covered_date="2027-06-12", reason="") | {
            "starts_at_0": "2026-01-05",
            "initial-starts_at_0": "2026-01-05",
            "initial-starts_at_1": "09:00:00",
        }
        response = self.client.post(self.change_url(entitlement), form)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(response.context["adminform"].form.errors), ["reason"])
        entitlement.refresh_from_db()
        self.assertEqual(entitlement.starts_at, self.STARTS)
        self.assertEqual(self.log(), [self.GRANTED])

    def test_switching_on_without_a_reason_is_refused(self):
        for status in ("active", "provisional", "ended", "refunded"):
            with self.subTest(status=status):
                form = self.entitlement_form(status=status, reason="")
                response = self.client.post(self.ADD, form)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(list(response.context["adminform"].form.errors), ["reason"])
        self.assertFalse(Entitlement.objects.exists())
        self.assertEqual(self.log(), [])

    def test_plan_and_whose_it_is_stay_as_first_recorded(self):
        entitlement = self.granted()
        other_wedding = Wedding.objects.create(
            owner=self.staff, title="Друга двойка", date=date(2027, 8, 7)
        )
        copy = clone_plan(self.plan)
        page = self.client.get(self.change_url(entitlement))
        for name in ("plan", "wedding", "business"):
            self.assertNotContains(page, f'name="{name}"')
        attempts = {
            "another wedding": {"wedding": other_wedding.pk},
            "a business instead": {"wedding": "", "business": self.business.pk},
            "another plan": {"plan": copy.pk},
        }
        for name, change in attempts.items():
            with self.subTest(attempt=name):
                self.change(entitlement, reason="Moving it", **change)
                entitlement.refresh_from_db()
                self.assertEqual(
                    (entitlement.plan, entitlement.wedding, entitlement.business_id),
                    (self.plan, self.wedding, None),
                )
        # Нищо не е сменено — и в дневника няма нов ред.
        self.assertEqual(self.log(), [self.GRANTED])
        self.assertEqual(access_for(wedding=other_wedding, now=self.STARTS).state, "none")

    def test_ending_and_refunding_are_written_in_the_log_of_actions(self):
        entitlement = self.granted()
        other = User.objects.create_superuser(email="vtori@example.com", password="x")
        self.client.force_login(other)
        self.change(entitlement, status="ended", reason="Stopped at the couple's request")
        self.change(entitlement, status="refunded", reason="Money returned")
        rows = AdminAction.objects.order_by("id")
        self.assertEqual(
            list(rows.values_list("action", "actor__email", "reason")),
            [
                ("entitlement_granted", "boss@example.com", "Transfer SV-0001 received"),
                ("entitlement_ended", "vtori@example.com", "Stopped at the couple's request"),
                ("entitlement_refunded", "vtori@example.com", "Money returned"),
            ],
        )
        self.assertIn("status: active → ended", rows[1].details)
        self.assertIn("status: ended → refunded", rows[2].details)
        # При върнати пари в реда са и самите пари.
        self.assertIn("amount 49.00 EUR; payment ref SV-0001", rows[2].details)

    def test_request_alone_is_not_an_action_but_confirming_it_is(self):
        # Заявката сама не е действие на екипа: нито ред, нито причина.
        entitlement = self.granted(status="requested", reason="")
        self.assertEqual(self.log(), [])
        self.change(entitlement, status="provisional", reason="Pressed “I paid”")
        self.change(entitlement, status="active", reason="Transfer received")
        self.assertEqual(
            self.log(),
            [
                ("entitlement_granted", "Pressed “I paid”"),
                ("entitlement_granted", "Transfer received"),
            ],
        )

    def test_taking_a_switched_on_package_back_to_a_request_is_written_as_ending(self):
        entitlement = self.granted()
        self.change(entitlement, status="requested", reason="Switched on by mistake")
        self.assertEqual(self.log()[-1], ("entitlement_ended", "Switched on by mistake"))

    # --- Включено платено не се трие от своята страница ---

    def test_nobody_deletes_an_entitlement_from_its_own_pages(self):
        entitlement = self.granted()
        base = "/admin/plans/entitlement/"
        # И главният администратор: платеното се спира, не се трие.
        self.assertEqual(self.client.get(f"{base}{entitlement.pk}/delete/").status_code, 403)
        deleted = self.client.post(f"{base}{entitlement.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        self.assertNotContains(self.client.get(base), "delete_selected")
        page = self.client.get(self.change_url(entitlement))
        self.assertNotContains(page, f"{base}{entitlement.pk}/delete/")
        chosen = {"action": "delete_selected", "_selected_action": [entitlement.pk], "post": "yes"}
        self.client.post(base, chosen)
        self.assertTrue(Entitlement.objects.filter(pk=entitlement.pk).exists())
        self.assertEqual(self.log(), [self.GRANTED])

    def test_deleting_the_wedding_takes_its_package_but_the_money_stays_in_the_log(self):
        entitlement = self.granted()
        self.change(entitlement, status="refunded", reason="Money returned")
        url = f"/admin/weddings/wedding/{self.wedding.pk}/delete/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertFalse(Wedding.objects.filter(pk=self.wedding.pk).exists())
        self.assertFalse(Entitlement.objects.exists())
        # Следата за парите остава: кой, на коя сватба, колко и по кое плащане.
        rows = list(AdminAction.objects.order_by("id"))
        self.assertEqual(
            [row.action for row in rows], ["entitlement_granted", "entitlement_refunded"]
        )
        for row in rows:
            self.assertEqual(row.actor, self.boss)
            self.assertEqual(row.target_id, str(entitlement.pk))
            self.assertIn(f"wedding #{self.wedding.pk}", row.details)
            self.assertIn("amount 49.00 EUR; payment ref SV-0001", row.details)
            self.assertIn(f"paid by user #{self.couple.pk}", row.details)

    def test_money_stays_in_the_log_when_the_owner_deletes_the_wedding(self):
        self.granted()
        self.wedding.delete()
        self.assertFalse(Entitlement.objects.exists())
        row = AdminAction.objects.get()
        self.assertIn("amount 49.00 EUR; payment ref SV-0001", row.details)

    # --- Писмото „платената част е включена“ ---

    def paid_letters(self):
        rows = EmailLog.objects.filter(template_key="paid_part_on").order_by("id")
        return list(rows.values_list("recipient", "status"))

    def test_owner_gets_a_letter_when_the_package_becomes_active(self):
        self.granted()
        self.assertEqual(self.paid_letters(), [("maria@example.com", "sent")])
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["maria@example.com"])
        self.assertIn(settings.FRONTEND_URL, letter.body)
        # Писмото не носи пари, основание на плащането или имена.
        for private in ("49", "SV-0001", "Мария"):
            self.assertNotIn(private, letter.subject + letter.body)

    def test_letter_goes_once_and_not_at_every_save(self):
        entitlement = self.granted()
        self.change(entitlement, note="Checked", reason="")
        self.change(entitlement, amount="50.00", reason="Wrong amount typed")
        self.assertEqual(len(self.paid_letters()), 1)

    def test_request_and_provisional_opening_send_no_letter_until_confirmed(self):
        entitlement = self.granted(status="requested", reason="")
        self.change(entitlement, status="provisional", reason="Pressed “I paid”")
        self.assertEqual(self.paid_letters(), [])
        self.change(entitlement, status="active", reason="Transfer received")
        self.assertEqual(self.paid_letters(), [("maria@example.com", "sent")])

    def test_stopping_and_refunding_send_no_letter_but_switching_on_again_does(self):
        entitlement = self.granted()
        self.change(entitlement, status="ended", reason="Stopped")
        self.change(entitlement, status="refunded", reason="Money returned")
        self.assertEqual(len(self.paid_letters()), 1)
        self.change(entitlement, status="active", reason="Paid again")
        self.assertEqual(len(self.paid_letters()), 2)

    def test_refused_form_sends_no_letter(self):
        self.client.post(self.ADD, self.entitlement_form(reason=""))
        self.assertEqual(self.paid_letters(), [])
        self.assertEqual(django_mail.outbox, [])

    def test_owner_of_the_business_gets_the_letter_for_a_business_plan(self):
        ads = Plan.objects.get(code="business_ads")
        form = self.entitlement_form(
            plan=ads.pk, wedding="", business=self.business.pk, paid_by=""
        )
        self.assertEqual(self.client.post(self.ADD, form).status_code, 302)
        self.assertEqual(self.paid_letters(), [("zala@example.com", "sent")])

    def test_letter_is_in_the_language_of_the_owner(self):
        calls = []
        with mock.patch.object(
            core_mail, "send_later", side_effect=lambda *a, **kw: calls.append((a, kw))
        ):
            self.granted()
        self.assertEqual(
            calls,
            [
                (
                    ("paid_part_on", "maria@example.com", {"url": settings.FRONTEND_URL}),
                    {"language": self.couple.language},
                )
            ],
        )

    def test_switching_on_outside_the_admin_sends_no_letter(self):
        self.package()
        self.assertEqual(self.paid_letters(), [])

    def test_refused_form_writes_nothing_in_the_log_of_actions(self):
        undated = Wedding.objects.create(owner=self.couple, title="Без дата")
        response = self.client.post(self.ADD, self.entitlement_form(wedding=undated.pk))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.log(), [])

    def test_switching_on_outside_the_admin_writes_nothing_in_the_log_of_actions(self):
        # Дневникът е за действията на екипа в таблото; пробите и бъдещото
        # плащане с карта минават по друг път.
        self.package()
        self.assertEqual(self.log(), [])


class ActivatedAtMigrationTests(TransactionTestCase):
    """Заварените записи за платено: кои се приемат за били действащи."""

    BEFORE = [("plans", "0002_seed_plans")]
    AFTER = [("plans", "0003_entitlement_activated_at")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_entitlements_keep_what_they_gave(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        OldEntitlement = old.get_model("plans", "Entitlement")
        self.assertFalse(hasattr(OldEntitlement, "activated_at"))

        owner = old.get_model("accounts", "User").objects.create(email="maria@example.com")
        wedding = old.get_model("weddings", "Wedding").objects.create(
            owner=owner, title="Наша", date=date(2027, 6, 12)
        )
        plan, _ = old.get_model("plans", "Plan").objects.get_or_create(
            code="wedding_package",
            defaults={"audience": "wedding", "billing": "one_time", "grace_days": 1},
        )
        starts = utc(2027, 1, 10, 9, 0)
        ids = {
            status: OldEntitlement.objects.create(
                plan=plan, wedding=wedding, status=status, starts_at=starts
            ).pk
            for status in EntitlementStatus.values
        }

        self.migrate(self.AFTER)

        expected = {
            # Заявката и пробно отвореното никога не са били действащи.
            "requested": None,
            "provisional": None,
            # Действащото е действащо от началото си; за свършилото и за
            # върнатите пари вече не се знае, затова остават платено.
            "active": starts,
            "ended": starts,
            "refunded": starts,
        }
        self.assertEqual(set(expected), set(ids))
        for status, activated_at in expected.items():
            with self.subTest(status=status):
                entitlement = Entitlement.objects.get(pk=ids[status])
                self.assertEqual(entitlement.status, status)
                self.assertEqual(entitlement.activated_at, activated_at)


class LoggedActionTests(SimpleTestCase):
    """Кое действие влиза в дневника при всяка смяна на състоянието."""

    def test_every_change_of_status(self):
        granted, ended, refunded = (
            AdminAction.ENTITLEMENT_GRANTED,
            AdminAction.ENTITLEMENT_ENDED,
            AdminAction.ENTITLEMENT_REFUNDED,
        )
        cases = [
            # (преди, след, действие)
            (None, "requested", None),
            (None, "provisional", granted),
            (None, "active", granted),
            (None, "ended", ended),
            (None, "refunded", refunded),
            ("requested", "requested", None),
            ("requested", "provisional", granted),
            ("requested", "active", granted),
            ("provisional", "active", granted),
            ("active", "active", None),
            ("ended", "active", granted),
            ("refunded", "active", granted),
            ("requested", "ended", ended),
            ("provisional", "ended", ended),
            ("active", "ended", ended),
            ("ended", "ended", None),
            ("active", "refunded", refunded),
            ("ended", "refunded", refunded),
            ("refunded", "refunded", None),
            ("provisional", "requested", ended),
            ("active", "requested", ended),
            ("ended", "requested", None),
            ("refunded", "requested", None),
        ]
        for before, after, action in cases:
            with self.subTest(before=before, after=after):
                self.assertEqual(logged_action(before, after), action)

    def test_no_status_is_left_out(self):
        statuses = [None, *EntitlementStatus.values]
        for before in statuses:
            for after in EntitlementStatus.values:
                with self.subTest(before=before, after=after):
                    self.assertIn(
                        logged_action(before, after),
                        {
                            None,
                            AdminAction.ENTITLEMENT_GRANTED,
                            AdminAction.ENTITLEMENT_ENDED,
                            AdminAction.ENTITLEMENT_REFUNDED,
                        },
                    )
                    if before != after and after != EntitlementStatus.REQUESTED:
                        self.assertIsNotNone(logged_action(before, after))


class BillingGroupAdminTests(PlansTestCase):
    """Група „billing“: гледа плановете и включва платено; нищо друго."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.billing = make_staff("billing@example.com", "billing")
        cls.plan = Plan.objects.get(code="wedding_package")

    def setUp(self):
        self.client.force_login(self.billing)

    def entitlement_form(self, **changes) -> dict:
        data = {
            "plan": self.plan.pk,
            "wedding": self.wedding.pk,
            "business": "",
            "status": "active",
            "source": "manual",
            "starts_at_0": "2027-01-10",
            "starts_at_1": "09:00:00",
            "ends_at_0": "",
            "ends_at_1": "",
            "covered_date": "",
            "date_changes": "0",
            "amount": "49.00",
            "payment_ref": "SV-0001",
            "paid_by": "",
            "note": "Bank transfer",
            "reason": "Transfer SV-0001 received",
        }
        return data | changes

    def test_billing_looks_at_the_plans_and_the_features(self):
        feature = Feature.objects.get(key="seating")
        for url in (
            "/admin/plans/plan/",
            f"/admin/plans/plan/{self.plan.pk}/change/",
            "/admin/plans/feature/",
            f"/admin/plans/feature/{feature.pk}/change/",
        ):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 200)
                self.assertNotContains(response, 'name="_save"')
        # Таблицата „план × част“ се вижда в страницата на плана.
        self.assertContains(self.client.get(f"/admin/plans/plan/{self.plan.pk}/change/"), "seating")

    def test_billing_cannot_change_add_clone_or_delete_a_plan_or_a_feature(self):
        feature = Feature.objects.get(key="seating")
        refused = [
            self.client.post(f"/admin/plans/plan/{self.plan.pk}/change/", {"price": "1.00"}),
            self.client.get("/admin/plans/plan/add/"),
            self.client.post(f"/admin/plans/plan/{self.plan.pk}/delete/", {"post": "yes"}),
            self.client.post(f"/admin/plans/feature/{feature.pk}/change/", {"title": "x"}),
            self.client.get("/admin/plans/feature/add/"),
        ]
        self.assertEqual([response.status_code for response in refused], [403] * 5)
        plans = Plan.objects.count()
        chosen = {"action": "clone", "_selected_action": [self.plan.pk]}
        self.client.post("/admin/plans/plan/", chosen)
        self.assertEqual(Plan.objects.count(), plans)
        self.plan.refresh_from_db()
        self.assertIsNone(self.plan.price)

    def test_billing_switches_on_a_package_and_it_is_written_who_did_it(self):
        self.assertEqual(self.client.get("/admin/plans/entitlement/add/").status_code, 200)
        response = self.client.post("/admin/plans/entitlement/add/", self.entitlement_form())
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        entitlement = Entitlement.objects.get()
        self.assertEqual(entitlement.granted_by, self.billing)
        self.assertEqual(access_for(wedding=self.wedding, now=self.STARTS).state, "active")
        row = AdminAction.objects.get()
        self.assertEqual(
            (row.actor, row.action, row.target_id),
            (self.billing, "entitlement_granted", str(entitlement.pk)),
        )

        # Спира го пак този човек — и това се записва.
        response = self.client.post(
            f"/admin/plans/entitlement/{entitlement.pk}/change/",
            self.entitlement_form(status="ended", covered_date="2027-06-12", reason="Stopped"),
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.assertEqual(
            list(AdminAction.objects.order_by("id").values_list("action", "actor__email")),
            [
                ("entitlement_granted", "billing@example.com"),
                ("entitlement_ended", "billing@example.com"),
            ],
        )

    def test_billing_cannot_delete_what_is_switched_on(self):
        entitlement = self.package()
        base = "/admin/plans/entitlement/"
        self.assertEqual(self.client.get(f"{base}{entitlement.pk}/delete/").status_code, 403)
        deleted = self.client.post(f"{base}{entitlement.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        chosen = {"action": "delete_selected", "_selected_action": [entitlement.pk], "post": "yes"}
        self.client.post(base, chosen)
        self.assertTrue(Entitlement.objects.filter(pk=entitlement.pk).exists())

    def test_billing_finds_the_wedding_and_the_business_for_the_form(self):
        cases = (("wedding", "Мария", "Мария и Иван"), ("business", "Рест", "Ресторант"))
        for field, term, found in cases:
            with self.subTest(field=field):
                response = self.client.get(
                    "/admin/autocomplete/",
                    {
                        "app_label": "plans",
                        "model_name": "entitlement",
                        "field_name": field,
                        "term": term,
                    },
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual([row["text"] for row in response.json()["results"]], [found])

    def test_billing_does_not_browse_the_profiles_of_people(self):
        response = self.client.get(
            "/admin/autocomplete/",
            {
                "app_label": "plans",
                "model_name": "entitlement",
                "field_name": "paid_by",
                "term": "m",
            },
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get("/admin/accounts/user/").status_code, 403)

    def test_billing_only_looks_at_weddings_and_businesses(self):
        wedding = f"/admin/weddings/wedding/{self.wedding.pk}/change/"
        business = f"/admin/directory/business/{self.business.pk}/change/"
        for url in (wedding, business):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)
                changed = self.client.post(url, {"title": "x", "name": "x"})
                self.assertEqual(changed.status_code, 403)
        self.wedding.refresh_from_db()
        self.business.refresh_from_db()
        self.assertEqual((self.wedding.title, self.business.name), ("Мария и Иван", "Ресторант"))
