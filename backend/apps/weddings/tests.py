from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest import mock

from django.contrib import admin
from django.contrib.admin.utils import flatten_fieldsets
from django.contrib.auth.models import AnonymousUser
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import AccountKind, Role, User
from apps.accounts.testing import make_staff, make_user
from apps.core.models import Setting
from apps.core.services import country_time_zone
from apps.directory.testing import city, make_business
from apps.guests import models as guest_models
from apps.plans.models import EntitlementStatus
from apps.plans.services import package_cutoff
from apps.plans.testing import switch_on
from apps.venues.models import Hall, HallLayout, Menu

from .models import MemberPreset, MemberRole, Side, Task, Wedding, WeddingMember
from .ready_sets import apply_ready_set
from .rights import NO_RIGHTS, Section, rights_for
from .serializers import BUDGET_FIELDS

HELPER_PRESETS = (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER)


def set_number(key: str, value: int) -> None:
    Setting.objects.update_or_create(key=key, defaults={"value_int": value})


class WeddingApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        # Всички тук са с потвърден имейл — без него профилът само разглежда.
        # Единственият без потвърден е `unverified`, за пробите на това правило.
        cls.couple = make_user("maria@example.com")
        cls.stranger = make_user("drug@example.com")
        cls.unverified = User.objects.create_user(email="nov@example.com")
        cls.venue_owner = make_user(
            "zala@example.com", role=Role.VENUE, account_kind=AccountKind.BUSINESS
        )

        cls.venue = make_business(cls.venue_owner, "Ресторант")
        hall = Hall.objects.create(
            business=cls.venue, name="Зала", rental_price=Decimal("500"), prices_public=True
        )
        cls.layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        cls.menu = Menu.objects.create(
            business=cls.venue, name="Класик", price_per_person=Decimal("60")
        )
        cls.other_venue = make_business(cls.venue_owner, "Друг ресторант")
        cls.other_menu = Menu.objects.create(
            business=cls.other_venue, name="Чуждо", price_per_person=Decimal("40")
        )

    def create_wedding(self, **overrides):
        data = {"title": "Мария и Иван", "expected_guests": 100, "city": "sofia"}
        data.update(overrides)
        return self.client.post("/api/weddings/", data, format="json")

    def wedding_with(self, preset=None, **member):
        """Сватба на двойката; с `preset` — и „другият“ е поканен в нея с този набор."""
        wedding = Wedding.objects.create(
            owner=self.couple,
            title="Наша",
            expected_guests=100,
            budget_total=Decimal("20000"),
            venue=self.venue,
            menu=self.menu,
        )
        if preset:
            if preset == MemberPreset.PARENT:
                member.setdefault("side", Side.BRIDE)
            WeddingMember.objects.create(
                wedding=wedding, user=self.stranger, preset=preset, **member
            )
        return wedding

    def test_couple_creates_wedding_and_sees_its_cost(self):
        self.client.force_authenticate(self.couple)
        response = self.create_wedding(
            venue=self.venue.pk, layout=self.layout.pk, menu=self.menu.pk
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["currency"], "EUR")
        self.assertEqual(response.data["city"], "sofia")

        budget = self.client.get(f"/api/weddings/{response.data['id']}/budget/")
        self.assertEqual(budget.status_code, 200)
        self.assertEqual(budget.data["food"], "6000.00")
        self.assertEqual(budget.data["hall"], "500.00")
        self.assertEqual(budget.data["total"], "6500.00")

    def test_changing_guest_number_changes_the_cost(self):
        self.client.force_authenticate(self.couple)
        wedding_id = self.create_wedding(venue=self.venue.pk, menu=self.menu.pk).data["id"]
        self.client.patch(f"/api/weddings/{wedding_id}/", {"expected_guests": 80}, format="json")
        budget = self.client.get(f"/api/weddings/{wedding_id}/budget/")
        self.assertEqual(budget.data["total"], "4800.00")

    def test_menu_of_another_venue_is_rejected(self):
        self.client.force_authenticate(self.couple)
        response = self.create_wedding(venue=self.venue.pk, menu=self.other_menu.pk)
        self.assertEqual(response.status_code, 400)
        self.assertIn("menu", response.data)

    def test_unapproved_venue_cannot_be_chosen(self):
        hidden = make_business(self.venue_owner, "Скрит", is_approved=False)
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.create_wedding(venue=hidden.pk).status_code, 400)

    def test_wedding_is_invisible_to_others(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Наша")
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get("/api/weddings/").data["results"], [])
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/budget/").status_code, 404)

    def test_stranger_gets_404_whatever_he_tries(self):
        wedding = self.wedding_with()
        url = f"/api/weddings/{wedding.pk}/"
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.patch(url, {"title": "Моя"}, format="json").status_code, 404)
        self.assertEqual(self.client.put(url, {"title": "Моя"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        wedding.refresh_from_db()
        self.assertEqual(wedding.title, "Наша")
        # Същият отговор като за сватба, която изобщо я няма.
        missing = self.client.get("/api/weddings/999999/")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(self.client.get(url).data, missing.data)

    def test_owning_the_venue_or_being_staff_opens_no_wedding(self):
        # Сватбата е в ресторанта на този собственик — това не му дава достъп.
        wedding = self.wedding_with()
        staff = User.objects.create_superuser(
            email="ekip@example.com", email_verified_at=timezone.now()
        )
        for user in (self.venue_owner, staff):
            with self.subTest(user=user.email):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get("/api/weddings/").data["results"], [])
                self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 404)
                self.assertEqual(
                    self.client.get(f"/api/weddings/{wedding.pk}/budget/").status_code, 404
                )
                self.assertEqual(
                    self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 404
                )
        self.assertTrue(Wedding.objects.filter(pk=wedding.pk).exists())

    # --- Помощниците: какво виждат и какво НЕ могат. По една проба за всяко правило. ---

    def assert_sees_profile(self, wedding):
        self.assertEqual(len(self.client.get("/api/weddings/").data["results"]), 1)
        response = self.client.get(f"/api/weddings/{wedding.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["title"], "Наша")

    def assert_cannot_change_profile(self, wedding):
        url = f"/api/weddings/{wedding.pk}/"
        patched = self.client.patch(url, {"expected_guests": 50}, format="json")
        self.assertEqual(patched.status_code, 403)
        replaced = self.client.put(url, {"title": "Друго", "expected_guests": 50}, format="json")
        self.assertEqual(replaced.status_code, 403)
        wedding.refresh_from_db()
        self.assertEqual((wedding.title, wedding.expected_guests), ("Наша", 100))

    def assert_cannot_see_budget(self, wedding):
        response = self.client.get(f"/api/weddings/{wedding.pk}/budget/")
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("total", response.data)

    def assert_cannot_delete(self, wedding):
        self.assertEqual(self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 403)
        self.assertTrue(Wedding.objects.filter(pk=wedding.pk).exists())

    def test_kum_sees_the_profile(self):
        wedding = self.wedding_with(MemberPreset.KUM)
        self.client.force_authenticate(self.stranger)
        self.assert_sees_profile(wedding)

    def test_kum_cannot_change_the_profile(self):
        wedding = self.wedding_with(MemberPreset.KUM)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_change_profile(wedding)

    def test_kum_cannot_see_the_budget(self):
        wedding = self.wedding_with(MemberPreset.KUM)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_see_budget(wedding)

    def test_kum_cannot_delete_the_wedding(self):
        wedding = self.wedding_with(MemberPreset.KUM)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_delete(wedding)

    def test_parent_sees_the_profile(self):
        wedding = self.wedding_with(MemberPreset.PARENT)
        self.client.force_authenticate(self.stranger)
        self.assert_sees_profile(wedding)

    def test_parent_cannot_change_the_profile(self):
        wedding = self.wedding_with(MemberPreset.PARENT)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_change_profile(wedding)

    def test_parent_cannot_see_the_budget(self):
        wedding = self.wedding_with(MemberPreset.PARENT)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_see_budget(wedding)

    def test_parent_cannot_delete_the_wedding(self):
        wedding = self.wedding_with(MemberPreset.PARENT)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_delete(wedding)

    def test_viewer_sees_the_profile(self):
        wedding = self.wedding_with(MemberPreset.VIEWER)
        self.client.force_authenticate(self.stranger)
        self.assert_sees_profile(wedding)

    def test_viewer_cannot_change_the_profile(self):
        wedding = self.wedding_with(MemberPreset.VIEWER)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_change_profile(wedding)

    def test_viewer_cannot_see_the_budget(self):
        wedding = self.wedding_with(MemberPreset.VIEWER)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_see_budget(wedding)

    def test_viewer_cannot_delete_the_wedding(self):
        wedding = self.wedding_with(MemberPreset.VIEWER)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_delete(wedding)

    def test_helper_does_not_see_the_money_in_the_profile(self):
        self.client.force_authenticate(self.stranger)
        for preset in HELPER_PRESETS:
            with self.subTest(preset=preset.value):
                wedding = self.wedding_with(preset)
                detail = self.client.get(f"/api/weddings/{wedding.pk}/").data
                listed = self.client.get("/api/weddings/").data["results"][0]
                for shown in (detail, listed):
                    for name in BUDGET_FIELDS:
                        self.assertNotIn(name, shown)
                    self.assertEqual(shown["expected_guests"], 100)
                wedding.delete()

    def test_the_couple_sees_the_money_in_the_profile(self):
        self.assertEqual(
            BUDGET_FIELDS, ("budget_total", "budget_from", "reserve_percent", "venue_paid")
        )
        wedding = self.wedding_with(MemberPreset.PARTNER)
        for user in (self.couple, self.stranger):
            with self.subTest(user=user.email):
                self.client.force_authenticate(user)
                detail = self.client.get(f"/api/weddings/{wedding.pk}/").data
                self.assertEqual(detail["budget_total"], "20000.00")
                self.assertEqual(detail["venue_paid"], "0.00")
                self.assertEqual(detail["reserve_percent"], "0.00")

    def test_partner_changes_the_profile_and_sees_the_budget(self):
        wedding = self.wedding_with(MemberPreset.PARTNER)
        self.client.force_authenticate(self.stranger)
        patched = self.client.patch(
            f"/api/weddings/{wedding.pk}/", {"expected_guests": 50}, format="json"
        )
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.data["expected_guests"], 50)
        budget = self.client.get(f"/api/weddings/{wedding.pk}/budget/")
        self.assertEqual(budget.status_code, 200)
        self.assertEqual(budget.data["total"], "3000.00")

    def test_partner_cannot_delete_the_wedding(self):
        wedding = self.wedding_with(MemberPreset.PARTNER)
        self.client.force_authenticate(self.stranger)
        self.assert_cannot_delete(wedding)

    def test_access_ends_when_the_membership_is_removed(self):
        wedding = self.wedding_with(MemberPreset.KUM)
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 200)
        wedding.members.all().delete()
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 404)

    def test_owner_can_delete(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Наша")
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 204)

    def test_business_account_cannot_create_a_wedding(self):
        self.client.force_authenticate(self.venue_owner)
        response = self.create_wedding()
        self.assertEqual(response.status_code, 403)
        # Отказът е заради вида на профила, не заради нещо друго.
        self.assertEqual(response.data["code"], "personal_account_required")
        self.assertFalse(Wedding.objects.exists())

    def test_business_kind_decides_and_not_the_role_hint(self):
        # Служебен профил с подсказка „младоженци“ пак не прави сватба,
        # а личен профил с подсказка „агенция“ прави.
        business = make_user("firma@example.com", account_kind=AccountKind.BUSINESS)
        self.assertEqual(business.role, Role.COUPLE)
        self.client.force_authenticate(business)
        self.assertEqual(self.create_wedding().data["code"], "personal_account_required")

        personal = make_user(
            "lichen@example.com", role=Role.AGENCY, account_kind=AccountKind.PERSONAL
        )
        self.client.force_authenticate(personal)
        self.assertEqual(self.create_wedding().status_code, 201)

    # --- Без потвърден имейл профилът само разглежда ---

    def own_wedding_of_the_unverified(self):
        """Сватба, чийто собственик е без потвърден имейл (заварен или записан от екипа)."""
        return Wedding.objects.create(owner=self.unverified, title="Наша", expected_guests=100)

    def assert_refused_until_confirmed(self, response):
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], "email_not_verified")

    def test_unverified_account_cannot_create_a_wedding(self):
        self.client.force_authenticate(self.unverified)
        self.assert_refused_until_confirmed(self.create_wedding())
        self.assertFalse(Wedding.objects.exists())

    def test_unverified_owner_cannot_change_the_wedding(self):
        wedding = self.own_wedding_of_the_unverified()
        self.client.force_authenticate(self.unverified)
        patched = self.client.patch(
            f"/api/weddings/{wedding.pk}/", {"expected_guests": 50}, format="json"
        )
        self.assert_refused_until_confirmed(patched)
        wedding.refresh_from_db()
        self.assertEqual(wedding.expected_guests, 100)

    def test_unverified_owner_cannot_replace_the_wedding(self):
        wedding = self.own_wedding_of_the_unverified()
        self.client.force_authenticate(self.unverified)
        replaced = self.client.put(
            f"/api/weddings/{wedding.pk}/", {"title": "Друго", "expected_guests": 5}, format="json"
        )
        self.assert_refused_until_confirmed(replaced)
        wedding.refresh_from_db()
        self.assertEqual((wedding.title, wedding.expected_guests), ("Наша", 100))

    def test_unverified_owner_cannot_delete_the_wedding(self):
        wedding = self.own_wedding_of_the_unverified()
        self.client.force_authenticate(self.unverified)
        self.assert_refused_until_confirmed(self.client.delete(f"/api/weddings/{wedding.pk}/"))
        self.assertTrue(Wedding.objects.filter(pk=wedding.pk).exists())

    def test_unverified_partner_cannot_change_the_wedding_either(self):
        wedding = self.wedding_with()
        WeddingMember.objects.create(
            wedding=wedding, user=self.unverified, preset=MemberPreset.PARTNER
        )
        self.client.force_authenticate(self.unverified)
        patched = self.client.patch(
            f"/api/weddings/{wedding.pk}/", {"expected_guests": 50}, format="json"
        )
        self.assert_refused_until_confirmed(patched)
        wedding.refresh_from_db()
        self.assertEqual(wedding.expected_guests, 100)

    def test_refusal_says_nothing_about_weddings_of_other_people(self):
        # Отказът идва преди да се потърси сватбата: еднакъв е за чужда
        # сватба и за такава, която изобщо я няма.
        wedding = self.wedding_with()
        self.client.force_authenticate(self.unverified)
        for url in (f"/api/weddings/{wedding.pk}/", "/api/weddings/999999/"):
            with self.subTest(url=url):
                self.assert_refused_until_confirmed(
                    self.client.patch(url, {"title": "Моя"}, format="json")
                )
                self.assert_refused_until_confirmed(self.client.delete(url))
        wedding.refresh_from_db()
        self.assertEqual(wedding.title, "Наша")

    def test_unverified_account_still_looks_around(self):
        own = self.own_wedding_of_the_unverified()
        helped = self.wedding_with()
        WeddingMember.objects.create(
            wedding=helped, user=self.unverified, preset=MemberPreset.VIEWER
        )
        self.client.force_authenticate(self.unverified)
        self.assertEqual(len(self.client.get("/api/weddings/").data["results"]), 2)
        self.assertEqual(self.client.get(f"/api/weddings/{own.pk}/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/weddings/{own.pk}/budget/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/weddings/{helped.pk}/").status_code, 200)
        self.assertEqual(self.client.get("/api/businesses/").status_code, 200)

    def test_confirming_the_email_opens_the_way_to_a_wedding(self):
        self.client.force_authenticate(self.unverified)
        self.assertEqual(self.create_wedding().status_code, 403)
        self.unverified.mark_email_verified()
        created = self.create_wedding()
        self.assertEqual(created.status_code, 201)
        # …и да я променя и да я изтрие.
        url = f"/api/weddings/{created.data['id']}/"
        self.assertEqual(
            self.client.patch(url, {"expected_guests": 50}, format="json").status_code, 200
        )
        self.assertEqual(self.client.delete(url).status_code, 204)

    # --- Един профил — една действаща сватба ---

    def assert_second_wedding_refused(self, **new):
        before = Wedding.objects.count()
        response = self.create_wedding(title="Втора", **new)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data["code"], "active_wedding_exists")
        self.assertEqual(Wedding.objects.count(), before)

    def test_second_wedding_is_refused_while_the_first_has_no_date(self):
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.create_wedding().status_code, 201)
        self.assert_second_wedding_refused()
        self.assert_second_wedding_refused(date="2040-06-12")

    def test_second_wedding_is_refused_while_the_first_is_still_ahead(self):
        Wedding.objects.create(owner=self.couple, title="Наша", date=date(2040, 6, 12))
        self.client.force_authenticate(self.couple)
        self.assert_second_wedding_refused()
        self.assert_second_wedding_refused(date="2041-06-12")

    def today(self):
        """Днешната дата по българския часовник — по него вървят сватбите тук."""
        return timezone.now().astimezone(country_time_zone("BG")).date()

    def test_wedding_today_is_still_an_active_one(self):
        Wedding.objects.create(owner=self.couple, title="Наша", date=self.today())
        self.client.force_authenticate(self.couple)
        self.assert_second_wedding_refused()

    def test_new_wedding_is_allowed_after_the_first_has_passed(self):
        yesterday = self.today() - timedelta(days=1)
        Wedding.objects.create(owner=self.couple, title="Отминала", date=yesterday)
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.create_wedding().status_code, 201)
        # …но само една: третата пак е отказана.
        self.assert_second_wedding_refused()

    def test_new_wedding_is_allowed_after_the_first_is_deleted(self):
        self.client.force_authenticate(self.couple)
        first = self.create_wedding().data["id"]
        self.assert_second_wedding_refused()
        self.assertEqual(self.client.delete(f"/api/weddings/{first}/").status_code, 204)
        self.assertEqual(self.create_wedding().status_code, 201)

    def test_being_invited_to_a_wedding_does_not_count_as_having_one(self):
        other = make_user("ivan@example.com")
        theirs = Wedding.objects.create(owner=other, title="Тяхна")
        WeddingMember.objects.create(
            wedding=theirs, user=self.couple, preset=MemberPreset.PARTNER
        )
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.create_wedding().status_code, 201)
        # И обратно: чуждата сватба си остава една за собственика си.
        self.client.force_authenticate(other)
        self.assert_second_wedding_refused()

    def test_past_wedding_cannot_be_revived_next_to_an_active_one(self):
        long_ago = date(2020, 6, 12)
        old = Wedding.objects.create(owner=self.couple, title="Отминала", date=long_ago)
        Wedding.objects.create(owner=self.couple, title="Наша")
        self.client.force_authenticate(self.couple)
        url = f"/api/weddings/{old.pk}/"
        for new_date in ("2040-06-12", None):
            with self.subTest(new_date=new_date):
                response = self.client.patch(
                    url, {"date": new_date, "title": "Пак"}, format="json"
                )
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data["code"], "active_wedding_exists")
                old.refresh_from_db()
                # Нищо от заявката не е останало записано.
                self.assertEqual((old.date, old.title), (long_ago, "Отминала"))
        # Всичко друго по отминалата сватба се променя свободно.
        renamed = self.client.patch(url, {"title": "Спомен"}, format="json")
        self.assertEqual(renamed.status_code, 200)

    def test_the_only_wedding_changes_its_date_freely(self):
        self.client.force_authenticate(self.couple)
        url = f"/api/weddings/{self.create_wedding().data['id']}/"
        for new_date in ("2040-06-12", "2020-06-12", "2041-06-12", None):
            with self.subTest(new_date=new_date):
                response = self.client.patch(url, {"date": new_date}, format="json")
                self.assertEqual(response.status_code, 200, response.data)

    def test_weddings_need_login(self):
        self.assertEqual(self.client.get("/api/weddings/").status_code, 401)
        self.assertEqual(self.create_wedding().status_code, 401)

    def test_one_wedding_needs_login_too(self):
        wedding = self.wedding_with()
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 401)
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/budget/").status_code, 401)
        self.assertEqual(self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 401)


class PaidWeddingProfileTests(APITestCase):
    """Платена сватба: датата ѝ мести и пакета, броено и в граници, а името
    ѝ след включването сменя само екипът."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")
        cls.partner = make_user("ivan@example.com")
        today = timezone.now().astimezone(country_time_zone("BG")).date()
        cls.day = today + timedelta(days=200)
        cls.wedding = Wedding.objects.create(
            owner=cls.couple, title="Мария и Иван", date=cls.day, expected_guests=100
        )
        WeddingMember.objects.create(
            wedding=cls.wedding, user=cls.partner, preset=MemberPreset.PARTNER
        )
        cls.url = f"/api/weddings/{cls.wedding.pk}/"

    def setUp(self):
        self.client.force_authenticate(self.couple)

    def pay(self, **extra):
        extra.setdefault("starts_at", timezone.now() - timedelta(days=1))
        return switch_on("wedding_package", wedding=self.wedding, **extra)

    def move(self, days, **more):
        new_day = self.day + timedelta(days=days)
        return self.client.patch(self.url, {"date": new_day.isoformat(), **more}, format="json")

    def assert_needs_the_team(self, response):
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data["code"], "needs_staff")

    def stored(self, package):
        package.refresh_from_db()
        self.wedding.refresh_from_db()
        return self.wedding.date, package.covered_date, package.date_changes

    # --- Датата ---

    def test_moving_the_date_moves_the_package_with_it(self):
        package = self.pay()
        response = self.move(30)
        self.assertEqual(response.status_code, 200, response.data)
        new_day = self.day + timedelta(days=30)
        self.assertEqual(self.stored(package), (new_day, new_day, 1))
        # „Кой съм аз“ показва края по новата дата, не по старата.
        (shown,) = self.client.get("/api/auth/me/").json()["weddings"]
        self.assertEqual(shown["plan"]["state"], "active")
        self.assertEqual(
            datetime.fromisoformat(shown["plan"]["valid_until"]),
            package_cutoff(new_day, "BG", 1, 12),
        )

    def test_third_move_of_the_date_needs_the_team(self):
        package = self.pay()
        self.assertEqual(self.move(7).status_code, 200)
        self.assertEqual(self.move(14).status_code, 200)
        self.assert_needs_the_team(self.move(21, expected_guests=50))
        moved_twice = self.day + timedelta(days=14)
        self.assertEqual(self.stored(package), (moved_twice, moved_twice, 2))
        # Нищо от отказаната заявка не е останало записано.
        self.assertEqual(self.wedding.expected_guests, 100)

    def test_number_of_moves_comes_from_the_settings(self):
        package = self.pay()
        set_number("max_date_changes", 0)
        self.assert_needs_the_team(self.move(7))
        self.assertEqual(self.stored(package), (self.day, self.day, 0))

    def test_too_large_a_move_needs_the_team(self):
        package = self.pay()
        limit = Setting.objects.get(key="max_date_shift_days").value_int
        for days in (limit + 1, -(limit + 1)):
            with self.subTest(days=days):
                self.assert_needs_the_team(self.move(days))
                self.assertEqual(self.stored(package), (self.day, self.day, 0))
        # Точно на границата минава.
        self.assertEqual(self.move(limit).status_code, 200)

    def test_size_of_the_move_comes_from_the_settings(self):
        package = self.pay()
        set_number("max_date_shift_days", 10)
        self.assert_needs_the_team(self.move(11))
        self.assertEqual(self.move(10).status_code, 200)
        self.assertEqual(self.stored(package)[2], 1)
        # Без число в таблото двойката не мести нищо сама.
        Setting.objects.filter(key="max_date_shift_days").delete()
        self.assert_needs_the_team(self.move(12))

    def test_sending_the_same_date_is_not_a_move(self):
        package = self.pay(date_changes=2)
        self.assertEqual(self.move(0, expected_guests=80).status_code, 200)
        self.assertEqual(self.stored(package), (self.day, self.day, 2))
        self.assertEqual(self.wedding.expected_guests, 80)

    def test_date_of_a_paid_wedding_cannot_be_removed(self):
        package = self.pay()
        response = self.client.patch(self.url, {"date": None}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("date", response.data)
        self.assertEqual(self.stored(package), (self.day, self.day, 0))

    def test_partner_is_counted_together_with_the_owner(self):
        package = self.pay()
        self.assertEqual(self.move(7).status_code, 200)
        self.client.force_authenticate(self.partner)
        self.assertEqual(self.move(14).status_code, 200)
        self.assert_needs_the_team(self.move(21))
        self.assertEqual(self.stored(package)[2], 2)

    def test_team_member_is_limited_like_everyone_in_the_own_wedding(self):
        package = self.pay(date_changes=2)
        User.objects.filter(pk=self.couple.pk).update(is_staff=True)
        self.client.force_authenticate(User.objects.get(pk=self.couple.pk))
        self.assert_needs_the_team(self.move(7))
        self.assertEqual(self.stored(package), (self.day, self.day, 2))

    def test_provisional_package_follows_the_date_too(self):
        package = self.pay(status=EntitlementStatus.PROVISIONAL, starts_at=timezone.now())
        self.assertEqual(self.move(7).status_code, 200)
        new_day = self.day + timedelta(days=7)
        self.assertEqual(self.stored(package), (new_day, new_day, 1))

    def test_tasks_of_a_paid_wedding_follow_the_new_date(self):
        self.pay()
        apply_ready_set(self.wedding, "both")
        task = self.wedding.tasks.get(template_key="common.venue")
        before = task.due_date
        self.assertEqual(self.move(7).status_code, 200)
        task.refresh_from_db()
        self.assertEqual(task.due_date, before + timedelta(days=7))

    # --- Името ---

    def test_names_of_a_paid_wedding_are_not_changed_by_the_couple(self):
        self.pay()
        for user in (self.couple, self.partner):
            with self.subTest(user=user.email):
                self.client.force_authenticate(user)
                patched = self.client.patch(
                    self.url, {"title": "Петя и Георги", "expected_guests": 50}, format="json"
                )
                self.assert_needs_the_team(patched)
                replaced = self.client.put(self.url, {"title": "Петя и Георги"}, format="json")
                self.assert_needs_the_team(replaced)
                self.wedding.refresh_from_db()
                self.assertEqual(
                    (self.wedding.title, self.wedding.expected_guests), ("Мария и Иван", 100)
                )

    def test_everything_else_of_a_paid_wedding_is_changed_freely(self):
        self.pay()
        patched = self.client.patch(self.url, {"expected_guests": 50}, format="json")
        self.assertEqual(patched.status_code, 200)
        # Същото име, пратено пак, не е смяна.
        replaced = self.client.put(
            self.url, {"title": "Мария и Иван", "expected_guests": 60}, format="json"
        )
        self.assertEqual(replaced.status_code, 200, replaced.data)
        self.wedding.refresh_from_db()
        self.assertEqual(self.wedding.expected_guests, 60)

    def test_provisional_package_does_not_lock_the_names_yet(self):
        self.pay(status=EntitlementStatus.PROVISIONAL, starts_at=timezone.now())
        renamed = self.client.patch(self.url, {"title": "Мария и Иван П."}, format="json")
        self.assertEqual(renamed.status_code, 200)

    # --- Без отворен пакет няма ограничения ---

    def test_package_that_is_not_open_limits_nothing(self):
        long_ago = timezone.now() - timedelta(days=30)
        cases = {
            "only requested": {"status": EntitlementStatus.REQUESTED},
            "provisional that ran out": {
                "status": EntitlementStatus.PROVISIONAL,
                "starts_at": long_ago,
            },
            "ended": {"status": EntitlementStatus.ENDED, "starts_at": long_ago},
            "refunded": {"status": EntitlementStatus.REFUNDED, "starts_at": long_ago},
        }
        for name, extra in cases.items():
            with self.subTest(case=name):
                self.wedding.entitlements.all().delete()
                Wedding.objects.filter(pk=self.wedding.pk).update(
                    date=self.day, title="Мария и Иван"
                )
                package = self.pay(**extra)
                covered = package.covered_date
                for days in (500, 3, 900):
                    self.assertEqual(self.move(days).status_code, 200)
                renamed = self.client.patch(self.url, {"title": "Друго име"}, format="json")
                self.assertEqual(renamed.status_code, 200)
                package.refresh_from_db()
                # Пакетът не е пипнат: нито датата му, нито броячът.
                self.assertEqual((package.covered_date, package.date_changes), (covered, 0))


class WeddingOrderTests(TestCase):
    """Редът на сватбите в списъците е един и същ на компютъра и на сървъра."""

    def test_weddings_without_a_date_come_first_and_it_is_said_explicitly(self):
        owner = make_user("maria@example.com")
        later = Wedding.objects.create(owner=owner, title="По-късна", date=date(2031, 6, 12))
        undated = Wedding.objects.create(owner=owner, title="Без дата")
        earlier = Wedding.objects.create(owner=owner, title="По-ранна", date=date(2030, 6, 12))
        also_undated = Wedding.objects.create(owner=owner, title="И тя без дата")

        ordered = Wedding.objects.in_order()
        self.assertEqual(list(ordered), [undated, also_undated, earlier, later])
        # Мястото на сватбите без дата не е оставено на базата: SQLite и
        # PostgreSQL ги редят различно, ако не им се каже.
        by_date = ordered.query.order_by[0]
        self.assertTrue(by_date.nulls_first)
        self.assertIn("NULLS FIRST", str(ordered.query).upper())

    def test_the_api_and_who_am_i_use_that_order(self):
        owner = make_user("maria@example.com")
        dated = Wedding.objects.create(owner=owner, title="С дата", date=date(2020, 6, 12))
        undated = Wedding.objects.create(owner=owner, title="Без дата")
        client = APIClient()
        client.force_authenticate(owner)
        listed = [row["id"] for row in client.get("/api/weddings/").data["results"]]
        mine = [row["id"] for row in client.get("/api/auth/me/").data["weddings"]]
        self.assertEqual(listed, [undated.pk, dated.pk])
        self.assertEqual(mine, [undated.pk, dated.pk])
        with mock.patch.object(
            type(Wedding.objects.all()), "in_order", side_effect=RuntimeError("in_order")
        ):
            for url in ("/api/weddings/", "/api/auth/me/"):
                with self.subTest(url=url), self.assertRaisesMessage(RuntimeError, "in_order"):
                    client.get(url)


class ActiveWeddingTests(TestCase):
    """Действаща сватба: още без дата или с дата днес или по-късно."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="maria@example.com")

    def at(self, *moment):
        """Спира часовника в този миг по UTC."""
        now = datetime(*moment, tzinfo=dt_timezone.utc)
        patcher = mock.patch("django.utils.timezone.now", return_value=now)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_without_a_date_the_wedding_is_active(self):
        self.assertTrue(Wedding(owner=self.owner, title="Наша").is_active)

    def test_the_wedding_day_itself_is_the_last_active_day(self):
        self.at(2027, 6, 12, 10, 0)
        for day, active in ((11, False), (12, True), (13, True)):
            with self.subTest(day=day):
                wedding = Wedding(owner=self.owner, title="Наша", date=date(2027, 6, day))
                self.assertEqual(wedding.is_active, active)

    def test_today_is_counted_by_the_clock_of_the_weddings_country(self):
        # 22:30 по UTC на 12 юни е вече 01:30 на 13 юни в София.
        self.at(2027, 6, 12, 22, 30)
        day = date(2027, 6, 12)
        self.assertFalse(Wedding(owner=self.owner, title="Наша", date=day, country="BG").is_active)
        # За държава без записан часовник важи часовникът на сървъра (UTC).
        self.assertTrue(Wedding(owner=self.owner, title="Наша", date=day, country="XX").is_active)

    def test_has_active_looks_only_at_the_weddings_the_person_owns(self):
        other = User.objects.create_user(email="ivan@example.com")
        self.assertFalse(Wedding.objects.has_active(self.owner))
        past = Wedding.objects.create(owner=self.owner, title="Отминала", date=date(2020, 1, 1))
        self.assertFalse(Wedding.objects.has_active(self.owner))
        theirs = Wedding.objects.create(owner=other, title="Тяхна")
        WeddingMember.objects.create(wedding=theirs, user=self.owner, preset=MemberPreset.KUM)
        self.assertFalse(Wedding.objects.has_active(self.owner))
        mine = Wedding.objects.create(owner=self.owner, title="Наша")
        self.assertTrue(Wedding.objects.has_active(self.owner))
        self.assertFalse(Wedding.objects.has_active(self.owner, exclude=mine))
        self.assertTrue(Wedding.objects.has_active(self.owner, exclude=past))


class WeddingAdminTests(TestCase):
    """В таблото екипът вижда от сватбата само най-общото и бройки.

    Хората с достъп и задачите вече не се въвеждат и не се виждат оттук;
    правилата за набора права се пазят от самия модел (виж MemberModelTests).
    """

    COUNTS = ("guests", "invitations", "members", "tasks", "inquiries")
    SHOWN = ["title", "city", "month", "owner", *(f"{name}_count" for name in COUNTS)]

    @classmethod
    def setUpTestData(cls):
        cls.couple = User.objects.create_user(email="maria@example.com")
        cls.other = User.objects.create_user(email="drug@example.com")
        cls.boss = User.objects.create_superuser(email="ekip@example.com")
        cls.billing = make_staff("billing@example.com", "billing")
        cls.wedding = Wedding.objects.create(
            owner=cls.couple,
            title="Наша",
            date=date(2027, 6, 12),
            city=city(),
            expected_guests=120,
            budget_total=Decimal("12345.67"),
            venue_paid=Decimal("2345.67"),
        )
        cls.url = f"/admin/weddings/wedding/{cls.wedding.pk}/change/"
        WeddingMember.objects.create(wedding=cls.wedding, user=cls.other, preset=MemberPreset.KUM)
        Task.objects.create(wedding=cls.wedding, title="Да изберем торта")
        for name in ("Ана Петрова", "Борис Петров", "Васил Иванов"):
            guest_models.Guest.objects.create(wedding=cls.wedding, full_name=name)
        for name in ("Семейство Петрови", "Васил Иванов"):
            guest_models.Invitation.objects.create(wedding=cls.wedding, recipient_name=name)

    def setUp(self):
        self.client.force_login(self.boss)

    def assertNothingPrivate(self, response):
        """Няма хора с достъп, задачи, гости, точна дата и пари."""
        self.assertEqual(response.status_code, 200)
        for private in (
            "drug@example.com",
            "Да изберем торта",
            "Ана Петрова",
            "Семейство Петрови",
            "2027-06-12",
            "12.06.2027",
            "12 юни",
            "12345",
            "2345",
            'name="members-TOTAL_FORMS"',
            'name="tasks-TOTAL_FORMS"',
            'name="date"',
            'name="expected_guests"',
            'name="budget_total"',
            'name="venue_paid"',
        ):
            with self.subTest(private=private):
                self.assertNotContains(response, private)

    def test_wedding_page_shows_only_the_general_things_and_the_counts(self):
        response = self.client.get(self.url)
        self.assertNothingPrivate(response)
        self.assertEqual(flatten_fieldsets(response.context["adminform"].fieldsets), self.SHOWN)
        self.assertEqual(response.context["inline_admin_formsets"], [])
        self.assertContains(response, 'name="title"')
        self.assertContains(response, "maria@example.com")
        # Само месецът и годината на датата.
        month = admin.site._registry[Wedding].month(self.wedding)
        self.assertIn("2027", month)
        self.assertNotIn("12", month)
        self.assertContains(response, month)

    def test_blank_page_for_a_new_wedding_opens_with_the_same_few_fields(self):
        response = self.client.get("/admin/weddings/wedding/add/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(flatten_fieldsets(response.context["adminform"].fieldsets), self.SHOWN)
        self.assertNotContains(response, 'name="date"')
        self.assertNotContains(response, 'name="budget_total"')

    def test_list_shows_the_same_and_counts_without_opening_anything(self):
        response = self.client.get("/admin/weddings/wedding/")
        self.assertNothingPrivate(response)
        listed = response.context["cl"]
        self.assertEqual(listed.list_display, ["action_checkbox", *self.SHOWN])
        row = listed.result_list.get()
        self.assertEqual(
            {name: getattr(row, f"number_of_{name}") for name in self.COUNTS},
            {"guests": 3, "invitations": 2, "members": 1, "tasks": 1, "inquiries": 0},
        )

    def test_counts_of_one_wedding_do_not_mix_with_another(self):
        second = Wedding.objects.create(owner=self.other, title="Тяхна")
        guest_models.Guest.objects.create(wedding=second, full_name="Гост")
        rows = self.client.get("/admin/weddings/wedding/").context["cl"].result_list
        self.assertEqual(
            {row.title: (row.number_of_guests, row.number_of_invitations) for row in rows},
            {"Наша": (3, 2), "Тяхна": (1, 0)},
        )

    def test_list_is_sifted_only_by_what_is_shown(self):
        # Отсяването през адреса също е гледане: по точната дата и по парите не става.
        for who in (self.boss, self.billing):
            self.client.force_login(who)
            for lookup in (
                {"date__exact": "2027-06-12"},
                {"date__gte": "2027-06-12"},
                {"budget_total__gte": "10000"},
                {"venue_paid__gt": "0"},
                {"expected_guests__gte": "100"},
                {"guests__full_name__startswith": "Ана"},
                {"owner__password__startswith": "md5"},
            ):
                with self.subTest(who=who.email, lookup=lookup):
                    response = self.client.get("/admin/weddings/wedding/", lookup)
                    self.assertEqual(response.status_code, 400)
            by_city = self.client.get("/admin/weddings/wedding/", {"city__id__exact": city().pk})
            self.assertEqual(by_city.context["cl"].result_count, 1)
            found = self.client.get("/admin/weddings/wedding/", {"q": "maria@example.com"})
            self.assertEqual(found.context["cl"].result_count, 1)

    def test_team_member_who_may_view_weddings_only_looks(self):
        self.client.force_login(self.billing)
        self.assertNothingPrivate(self.client.get("/admin/weddings/wedding/"))
        page = self.client.get(self.url)
        self.assertNothingPrivate(page)
        self.assertNotContains(page, 'name="title"')
        self.assertNotContains(page, 'name="_save"')

        base = "/admin/weddings/wedding/"
        form = {"title": "Друго име", "city": "", "owner": self.billing.pk}
        self.assertEqual(self.client.post(self.url, form).status_code, 403)
        self.assertEqual(self.client.get(f"{base}add/").status_code, 403)
        self.assertEqual(self.client.post(f"{base}add/", form).status_code, 403)
        deleted = self.client.post(f"{base}{self.wedding.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        self.wedding.refresh_from_db()
        self.assertEqual((self.wedding.title, self.wedding.owner), ("Наша", self.couple))

    def test_even_with_every_permission_a_team_member_cannot_edit_a_wedding(self):
        self.client.force_login(make_staff("vsichko@example.com", every_permission=True))
        self.assertNothingPrivate(self.client.get(self.url))
        form = {"title": "Друго име", "city": "", "owner": self.other.pk}
        self.assertEqual(self.client.post(self.url, form).status_code, 403)
        deleted = self.client.post(
            f"/admin/weddings/wedding/{self.wedding.pk}/delete/", {"post": "yes"}
        )
        self.assertEqual(deleted.status_code, 403)
        self.wedding.refresh_from_db()
        self.assertEqual((self.wedding.title, self.wedding.owner), ("Наша", self.couple))

    def test_team_member_without_that_right_does_not_open_weddings(self):
        self.client.force_login(make_staff("moderator@example.com", "moderator"))
        self.assertEqual(self.client.get("/admin/weddings/wedding/").status_code, 403)
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_main_administrator_changes_only_the_title_the_city_and_the_owner(self):
        response = self.client.post(
            self.url,
            {
                "title": "Мария и Иван",
                "city": city("plovdiv").pk,
                "owner": self.couple.pk,
                # Това го няма във формата и не се приема.
                "date": "2030-01-01",
                "expected_guests": "5",
                "budget_total": "1.00",
                "venue_paid": "999.00",
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.wedding.refresh_from_db()
        self.assertEqual((self.wedding.title, self.wedding.city.slug), ("Мария и Иван", "plovdiv"))
        self.assertEqual(self.wedding.date, date(2027, 6, 12))
        self.assertEqual(self.wedding.expected_guests, 120)
        self.assertEqual(
            (self.wedding.budget_total, self.wedding.venue_paid),
            (Decimal("12345.67"), Decimal("2345.67")),
        )
        self.assertEqual(self.wedding.members.count(), 1)


class MemberModelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = User.objects.create_user(email="maria@example.com")
        cls.other = User.objects.create_user(email="drug@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Наша")

    def member(self, **fields):
        return WeddingMember.objects.create(wedding=self.wedding, user=self.other, **fields)

    def stored(self, member):
        return WeddingMember.objects.values_list("role", "preset").get(pk=member.pk)

    def test_preset_decides_and_the_role_follows(self):
        cases = [
            # (подадено, записано: роля и набор)
            ({"preset": MemberPreset.PARTNER}, ("partner", "partner")),
            ({"preset": MemberPreset.KUM}, ("helper", "kum")),
            ({"preset": MemberPreset.PARENT, "side": Side.GROOM}, ("helper", "parent")),
            ({"preset": MemberPreset.VIEWER}, ("helper", "viewer")),
            ({"preset": MemberPreset.VIEWER, "role": MemberRole.AGENCY}, ("agency", "viewer")),
            # Наборът печели, когато двете си противоречат.
            ({"preset": MemberPreset.KUM, "role": MemberRole.PARTNER}, ("helper", "kum")),
            ({"preset": MemberPreset.PARTNER, "role": MemberRole.HELPER}, ("partner", "partner")),
        ]
        for given, expected in cases:
            with self.subTest(given=given):
                member = self.member(**given)
                self.assertEqual(self.stored(member), expected)
                member.delete()

    def test_without_a_preset_the_partner_stays_partner_and_anyone_else_only_views(self):
        cases = [
            ({"role": MemberRole.PARTNER}, ("partner", "partner")),
            ({"role": MemberRole.HELPER}, ("helper", "viewer")),
            ({"role": MemberRole.AGENCY}, ("agency", "viewer")),
            ({}, ("helper", "viewer")),
        ]
        for given, expected in cases:
            with self.subTest(given=given):
                member = self.member(**given)
                self.assertEqual(self.stored(member), expected)
                member.delete()

    def test_the_role_alone_cannot_make_a_helper_a_partner(self):
        member = self.member(preset=MemberPreset.VIEWER)
        member.role = MemberRole.PARTNER
        member.save()
        self.assertEqual(self.stored(member), ("helper", "viewer"))
        member.role = MemberRole.PARTNER
        member.save(update_fields=["role"])
        self.assertEqual(self.stored(member), ("helper", "viewer"))
        self.assertFalse(rights_for(self.wedding, self.other).can(Section.BUDGET))

    def test_changing_the_preset_moves_the_role_with_it(self):
        member = self.member(preset=MemberPreset.KUM)
        member.preset = MemberPreset.PARTNER
        member.save(update_fields=["preset"])
        self.assertEqual(self.stored(member), ("partner", "partner"))
        member.preset = MemberPreset.VIEWER
        member.save(update_fields=["preset"])
        self.assertEqual(self.stored(member), ("helper", "viewer"))

    def test_the_database_refuses_a_role_and_a_preset_that_disagree(self):
        member = self.member(preset=MemberPreset.KUM)
        rows = WeddingMember.objects.filter(pk=member.pk)
        for change in (
            {"role": "partner"},
            {"preset": "partner"},
            {"preset": ""},
            {"preset": "boss"},
        ):
            with self.subTest(change=change), self.assertRaises(IntegrityError):
                with transaction.atomic():
                    rows.update(**change)
        self.assertEqual(self.stored(member), ("helper", "kum"))

    def test_parent_needs_the_brides_or_the_grooms_side(self):
        for side in ("", Side.BOTH):
            parent = WeddingMember(
                wedding=self.wedding, user=self.other, preset=MemberPreset.PARENT, side=side
            )
            with self.subTest(side=side), self.assertRaises(ValidationError) as caught:
                parent.full_clean()
            self.assertIn("side", caught.exception.message_dict)
        for side in (Side.BRIDE, Side.GROOM):
            WeddingMember(
                wedding=self.wedding, user=self.other, preset=MemberPreset.PARENT, side=side
            ).full_clean()

    def test_the_other_presets_do_not_need_a_side(self):
        for preset in (MemberPreset.PARTNER, MemberPreset.KUM, MemberPreset.VIEWER):
            WeddingMember(wedding=self.wedding, user=self.other, preset=preset).full_clean()

    def test_form_check_lets_the_role_follow_the_preset(self):
        # Както в таблото: избран е само наборът, ролята е останала „помощник“.
        member = WeddingMember(wedding=self.wedding, user=self.other, preset=MemberPreset.PARTNER)
        member.full_clean()
        self.assertEqual(member.role, MemberRole.PARTNER)

    def test_form_check_refuses_an_unknown_preset(self):
        member = WeddingMember(wedding=self.wedding, user=self.other, preset="boss")
        with self.assertRaises(ValidationError) as caught:
            member.full_clean()
        self.assertIn("preset", caught.exception.message_dict)

    def test_form_check_refuses_a_member_without_a_preset(self):
        member = WeddingMember(wedding=self.wedding, user=self.other)
        with self.assertRaises(ValidationError) as caught:
            member.full_clean()
        self.assertIn("preset", caught.exception.message_dict)

    def test_who_invited_and_when_is_recorded(self):
        member = self.member(preset=MemberPreset.KUM, invited_by=self.couple)
        self.assertIsNotNone(member.created_at)
        self.assertEqual(member.invited_by, self.couple)
        self.assertEqual(list(self.couple.invited_wedding_members.all()), [member])

    def test_membership_survives_the_account_of_the_one_who_invited(self):
        inviter = User.objects.create_user(email="partnior@example.com")
        member = self.member(preset=MemberPreset.KUM, invited_by=inviter)
        inviter.delete()
        member.refresh_from_db()
        self.assertIsNone(member.invited_by)

    def test_one_membership_per_person_and_wedding(self):
        self.member(preset=MemberPreset.KUM)
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.member(preset=MemberPreset.VIEWER)

    def test_guests_and_members_share_one_list_of_sides(self):
        self.assertIs(guest_models.Side, Side)
        self.assertEqual(
            WeddingMember._meta.get_field("side").choices,
            guest_models.Guest._meta.get_field("side").choices,
        )


# Какво трябва да може всеки: раздел -> (гледа, променя). Написано на ръка,
# за да не повтаря таблицата в rights.py.
YES = (True, True)
READ_ONLY = (True, False)
NO = (False, False)
EXPECTED_RIGHTS = {
    "owner": dict.fromkeys(Section, YES),
    MemberPreset.PARTNER: dict.fromkeys(Section, YES),
    MemberPreset.KUM: {
        Section.PROFILE: READ_ONLY,
        Section.BUDGET: NO,
        Section.GUESTS: YES,
        Section.SEATING: YES,
        Section.INVITATIONS: YES,
        Section.TASKS: YES,
        Section.INQUIRIES: NO,
    },
    MemberPreset.PARENT: {
        Section.PROFILE: READ_ONLY,
        Section.BUDGET: NO,
        Section.GUESTS: YES,
        Section.SEATING: NO,
        Section.INVITATIONS: NO,
        Section.TASKS: READ_ONLY,
        Section.INQUIRIES: NO,
    },
    MemberPreset.VIEWER: {
        Section.PROFILE: READ_ONLY,
        Section.BUDGET: NO,
        Section.GUESTS: NO,
        Section.SEATING: NO,
        Section.INVITATIONS: NO,
        Section.TASKS: READ_ONLY,
        Section.INQUIRIES: NO,
    },
}


class RightsTests(TestCase):
    """apps/weddings/rights.py: кой какво може според набора."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="maria@example.com")
        cls.other = User.objects.create_user(email="drug@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.owner, title="Наша")

    def rights(self, preset, **member):
        """Кани „другия“ с този набор и връща правата му."""
        if preset == MemberPreset.PARENT:
            member.setdefault("side", Side.BRIDE)
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.other, preset=preset, **member
        )
        return rights_for(self.wedding, self.other)

    def assert_closed(self, rights, section):
        self.assertFalse(rights.can(section))
        self.assertFalse(rights.can(section, write=True))

    def assert_read_only(self, rights, section):
        self.assertTrue(rights.can(section))
        self.assertFalse(rights.can(section, write=True))

    def assert_open(self, rights, section):
        self.assertTrue(rights.can(section))
        self.assertTrue(rights.can(section, write=True))

    def test_the_whole_table(self):
        self.assertEqual(
            list(Section),
            ["profile", "budget", "guests", "seating", "invitations", "tasks", "inquiries"],
        )
        for who, expected in EXPECTED_RIGHTS.items():
            if who == "owner":
                rights = rights_for(self.wedding, self.owner)
            else:
                rights = self.rights(who)
            for section, (read, write) in expected.items():
                with self.subTest(who=str(who), section=section.value):
                    self.assertEqual(rights.can(section), read)
                    self.assertEqual(rights.can(section, write=True), write)
                    # Разделът може да бъде подаден и като обикновен текст.
                    self.assertEqual(rights.can(section.value), read)
            self.wedding.members.all().delete()

    # --- Собственикът и другият от двойката ---

    def test_owner_can_everything_and_is_the_only_one_who_deletes(self):
        rights = rights_for(self.wedding, self.owner)
        self.assertEqual(rights.my_role, "owner")
        self.assertTrue(rights.is_member and rights.is_couple)
        self.assertTrue(rights.can_delete_wedding)
        self.assertIsNone(rights.guest_side)
        for section in Section:
            self.assert_open(rights, section)

    def test_partner_can_everything_but_does_not_delete_the_wedding(self):
        rights = self.rights(MemberPreset.PARTNER)
        self.assertEqual(rights.my_role, "partner")
        self.assertTrue(rights.is_member and rights.is_couple)
        self.assertFalse(rights.can_delete_wedding)
        self.assertIsNone(rights.guest_side)
        for section in Section:
            self.assert_open(rights, section)

    # --- Кум или кума ---

    def test_kum_works_with_guests_seating_invitations_and_tasks(self):
        rights = self.rights(MemberPreset.KUM)
        self.assertEqual(rights.my_role, "helper")
        self.assertTrue(rights.is_member)
        self.assertFalse(rights.is_couple)
        self.assertIsNone(rights.guest_side)
        for section in (Section.GUESTS, Section.SEATING, Section.INVITATIONS, Section.TASKS):
            self.assert_open(rights, section)

    def test_kum_reads_the_profile_but_does_not_change_it(self):
        self.assert_read_only(self.rights(MemberPreset.KUM), Section.PROFILE)

    def test_kum_has_no_budget(self):
        self.assert_closed(self.rights(MemberPreset.KUM), Section.BUDGET)

    def test_kum_has_no_inquiries(self):
        self.assert_closed(self.rights(MemberPreset.KUM), Section.INQUIRIES)

    def test_kum_does_not_delete_the_wedding(self):
        self.assertFalse(self.rights(MemberPreset.KUM).can_delete_wedding)

    # --- Родител ---

    def test_parent_works_with_the_guests_of_the_own_side_only(self):
        for side in (Side.BRIDE, Side.GROOM):
            with self.subTest(side=side.value):
                rights = self.rights(MemberPreset.PARENT, side=side)
                self.assertEqual(rights.my_role, "helper")
                self.assert_open(rights, Section.GUESTS)
                # Страната е изнесена, за да отсяват по нея адресите за гостите.
                self.assertEqual(rights.guest_side, side)
                self.wedding.members.all().delete()

    def test_parent_without_a_clear_side_sees_no_guests(self):
        for side in ("", Side.BOTH):
            with self.subTest(side=str(side)):
                rights = self.rights(MemberPreset.PARENT, side=side)
                self.assert_closed(rights, Section.GUESTS)
                self.assertIsNone(rights.guest_side)
                self.assertNotIn("guests:read", rights.as_list())
                # Останалото от набора си остава.
                self.assert_read_only(rights, Section.TASKS)
                self.wedding.members.all().delete()

    def test_parent_reads_the_profile_but_does_not_change_it(self):
        self.assert_read_only(self.rights(MemberPreset.PARENT), Section.PROFILE)

    def test_parent_reads_the_tasks_but_does_not_change_them(self):
        self.assert_read_only(self.rights(MemberPreset.PARENT), Section.TASKS)

    def test_parent_has_no_budget(self):
        self.assert_closed(self.rights(MemberPreset.PARENT), Section.BUDGET)

    def test_parent_has_no_seating(self):
        self.assert_closed(self.rights(MemberPreset.PARENT), Section.SEATING)

    def test_parent_has_no_invitations(self):
        self.assert_closed(self.rights(MemberPreset.PARENT), Section.INVITATIONS)

    def test_parent_has_no_inquiries(self):
        self.assert_closed(self.rights(MemberPreset.PARENT), Section.INQUIRIES)

    def test_parent_does_not_delete_the_wedding(self):
        self.assertFalse(self.rights(MemberPreset.PARENT).can_delete_wedding)

    # --- „Само гледа“ ---

    def test_viewer_reads_the_profile_but_does_not_change_it(self):
        self.assert_read_only(self.rights(MemberPreset.VIEWER), Section.PROFILE)

    def test_viewer_reads_the_tasks_but_does_not_change_them(self):
        self.assert_read_only(self.rights(MemberPreset.VIEWER), Section.TASKS)

    def test_viewer_has_no_budget(self):
        self.assert_closed(self.rights(MemberPreset.VIEWER), Section.BUDGET)

    def test_viewer_has_no_guests_even_with_a_side(self):
        rights = self.rights(MemberPreset.VIEWER, side=Side.BRIDE)
        self.assert_closed(rights, Section.GUESTS)
        self.assertIsNone(rights.guest_side)

    def test_viewer_has_no_seating(self):
        self.assert_closed(self.rights(MemberPreset.VIEWER), Section.SEATING)

    def test_viewer_has_no_invitations(self):
        self.assert_closed(self.rights(MemberPreset.VIEWER), Section.INVITATIONS)

    def test_viewer_has_no_inquiries(self):
        self.assert_closed(self.rights(MemberPreset.VIEWER), Section.INQUIRIES)

    def test_viewer_does_not_delete_the_wedding(self):
        self.assertFalse(self.rights(MemberPreset.VIEWER).can_delete_wedding)

    def test_viewer_changes_nothing_at_all(self):
        rights = self.rights(MemberPreset.VIEWER)
        for section in Section:
            self.assertFalse(rights.can(section, write=True), section)

    # --- Хора без достъп ---

    def assert_nothing(self, rights):
        self.assertIsNone(rights.my_role)
        self.assertFalse(rights.is_member or rights.is_couple or rights.can_delete_wedding)
        self.assertEqual(rights.as_list(), [])
        for section in Section:
            self.assert_closed(rights, section)

    def test_stranger_has_nothing(self):
        self.assert_nothing(rights_for(self.wedding, self.other))

    def test_visitor_without_login_has_nothing(self):
        self.assert_nothing(rights_for(self.wedding, AnonymousUser()))
        self.assert_nothing(rights_for(self.wedding, None))
        self.assert_nothing(NO_RIGHTS)

    def test_staff_has_nothing_in_a_wedding(self):
        staff = User.objects.create_superuser(email="ekip@example.com")
        self.assert_nothing(rights_for(self.wedding, staff))

    def test_owning_the_venue_of_the_wedding_gives_nothing(self):
        venue_owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        self.wedding.venue = make_business(venue_owner, "Ресторант")
        self.wedding.save()
        self.assert_nothing(rights_for(self.wedding, venue_owner))

    def test_membership_in_another_wedding_gives_nothing_here(self):
        elsewhere = Wedding.objects.create(owner=self.other, title="Друга")
        WeddingMember.objects.create(
            wedding=elsewhere, user=self.owner, preset=MemberPreset.PARTNER
        )
        self.assert_nothing(rights_for(self.wedding, self.other))
        self.assertEqual(rights_for(elsewhere, self.owner).my_role, "partner")

    # --- Останалото ---

    def test_unknown_section_is_closed_even_for_the_owner(self):
        rights = rights_for(self.wedding, self.owner)
        self.assertFalse(rights.can("no_such_section"))
        self.assertFalse(rights.can(None))

    def test_rights_as_a_list_for_the_who_am_i_address(self):
        self.assertEqual(
            self.rights(MemberPreset.PARENT).as_list(),
            ["profile:read", "guests:read", "guests:write", "tasks:read"],
        )
        self.wedding.members.all().delete()
        self.assertEqual(
            self.rights(MemberPreset.VIEWER).as_list(), ["profile:read", "tasks:read"]
        )
        everything = [
            f"{section.value}:{verb}" for section in Section for verb in ("read", "write")
        ]
        self.assertEqual(rights_for(self.wedding, self.owner).as_list(), everything)

    def test_rights_cannot_be_widened_after_they_are_resolved(self):
        rights = self.rights(MemberPreset.VIEWER)
        with self.assertRaises(TypeError):
            rights.levels[Section.BUDGET] = "write"
        with self.assertRaises(AttributeError):
            rights.my_role = "owner"
        self.assert_closed(rights_for(self.wedding, self.other), Section.BUDGET)
        # И таблицата на собственика не е останала отворена за писане.
        with self.assertRaises(TypeError):
            rights_for(self.wedding, self.owner).levels[Section.BUDGET] = "read"

    def test_the_answer_costs_at_most_one_query(self):
        with self.assertNumQueries(0):
            rights_for(self.wedding, self.owner)
        self.rights(MemberPreset.KUM)
        with self.assertNumQueries(1):
            rights_for(self.wedding, self.other)


class MemberPresetMigrationTests(TransactionTestCase):
    """Заварените хора с достъп получават набор според старата си роля."""

    BEFORE = [("weddings", "0001_initial")]
    AFTER = [("weddings", "0004_member_role_follows_preset")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_members_get_a_preset_from_their_role(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        OldUser = old.get_model("accounts", "User")
        OldWedding = old.get_model("weddings", "Wedding")
        OldMember = old.get_model("weddings", "WeddingMember")
        self.assertFalse(hasattr(OldMember, "preset"))

        owner = OldUser.objects.create(email="maria@example.com")
        wedding = OldWedding.objects.create(owner=owner, title="Наша")
        expected = {"partner": "partner", "helper": "kum", "agency": "viewer"}
        ids = {}
        for role in expected:
            user = OldUser.objects.create(email=f"{role}@example.com")
            ids[role] = OldMember.objects.create(wedding=wedding, user=user, role=role).pk

        self.migrate(self.AFTER)

        for role, preset in expected.items():
            with self.subTest(role=role):
                member = WeddingMember.objects.get(pk=ids[role])
                # Ролята остава, наборът идва от нея, останалото е празно.
                self.assertEqual((member.role, member.preset), (role, preset))
                self.assertEqual(member.side, "")
                self.assertIsNone(member.invited_by)
                self.assertIsNotNone(member.created_at)
                # Редът е изправен и по правилата на таблото, и по тези на базата.
                member.full_clean()
                member.save()
                self.assertEqual((member.role, member.preset), (role, preset))
