from unittest import mock
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings

from apps.accounts.models import User

from . import services
from .geo import bounding_box, distance_km
from .models import Setting
from .services import (
    SETTINGS_CACHE_KEY,
    all_settings,
    clear_settings_cache,
    country_time_zone,
    get_setting,
)

SOFIA = (42.6977, 23.3219)
PLOVDIV = (42.1354, 24.7453)


class GeoTests(SimpleTestCase):
    def test_distance_sofia_plovdiv(self):
        self.assertAlmostEqual(distance_km(*SOFIA, *PLOVDIV), 133, delta=3)

    def test_distance_to_same_point_is_zero(self):
        self.assertEqual(distance_km(*SOFIA, *SOFIA), 0)

    def test_box_contains_points_inside_radius(self):
        min_lat, max_lat, min_lon, max_lon = bounding_box(*SOFIA, 150)
        self.assertTrue(min_lat <= PLOVDIV[0] <= max_lat)
        self.assertTrue(min_lon <= PLOVDIV[1] <= max_lon)

    def test_box_excludes_far_points(self):
        min_lat, max_lat, min_lon, max_lon = bounding_box(*SOFIA, 20)
        inside = min_lat <= PLOVDIV[0] <= max_lat and min_lon <= PLOVDIV[1] <= max_lon
        self.assertFalse(inside)

    def test_box_near_pole_and_date_line_takes_all_longitudes(self):
        self.assertEqual(bounding_box(89.9, 10, 50)[2:], (-180.0, 180.0))
        self.assertEqual(bounding_box(0, 179.9, 50)[2:], (-180.0, 180.0))


class HealthTests(TestCase):
    def test_healthz_answers_for_any_host(self):
        response = self.client.get("/healthz", HTTP_HOST="internal.invalid")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"ok")

    def test_root_names_the_service(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["name"], "svatbataMI")


SEEDED_NUMBERS = {
    "guest_page_days_after": 30,
    "business_guest_access_days": 30,
    "guest_contacts_delete_days": 30,
    "guest_data_delete_days": 90,
    "inactive_wedding_months": 12,
    "inquiry_contact_anonymise_months": 6,
    "client_anonymise_months_after_wedding": 12,
    "inquiry_recipients_max": 5,
    "inquiry_per_category_per_wedding": 10,
    "inquiry_recipients_per_day": 15,
    "ad_slots_per_page": 3,
    "photos_per_business": 40,
    "layouts_per_hall": 3,
    "guests_per_wedding": 300,
    "unanswered_nudge_hours": 48,
    "availability_dates_per_visitor_day": 10,
    "phone_reveals_per_visitor_day": 10,
    "ai_source_delete_hours": 24,
    "programme_share_days_after": 3,
    "print_file_days": 14,
    "provisional_access_hours": 48,
    "after_wedding_view_days": 90,
    "unverified_account_delete_days": 7,
    "package_cutoff_hour": 12,
    "max_date_changes": 2,
    "verify_email_link_hours": 48,
    "password_reset_link_hours": 2,
    "max_date_shift_days": 365,
}


class SettingSeedTests(TestCase):
    def test_every_agreed_number_comes_with_the_database(self):
        self.assertEqual(dict(Setting.objects.values_list("key", "value_int")), SEEDED_NUMBERS)

    def test_every_number_is_explained(self):
        self.assertFalse(Setting.objects.filter(description="").exists())

    def test_number_nobody_agreed_on_is_marked_provisional(self):
        for key in (
            "phone_reveals_per_visitor_day",
            "verify_email_link_hours",
            "password_reset_link_hours",
            "max_date_shift_days",
        ):
            with self.subTest(key=key):
                self.assertIn("Provisional", Setting.objects.get(key=key).description)


class GetSettingTests(TestCase):
    def test_reads_the_number_by_key(self):
        self.assertEqual(get_setting("print_file_days"), 14)

    def test_missing_key_gives_the_default(self):
        self.assertEqual(get_setting("no_such_number", 7), 7)
        self.assertIsNone(get_setting("no_such_number"))

    def test_changed_number_is_seen_at_once(self):
        Setting.objects.filter(key="print_file_days").update(value_int=21)
        self.assertEqual(get_setting("print_file_days"), 21)

    def test_inside_a_transaction_nothing_is_remembered(self):
        # Всяка проба върви в операция към базата, която накрая се отказва.
        get_setting("print_file_days")
        self.assertIsNone(cache.get(SETTINGS_CACHE_KEY))

    # Двете проби по-долу са еднакви нарочно: която и да тръгне втора, щеше
    # да види числото на първата, ако пробите си оставяха запомнени стойности.
    def test_tests_do_not_leak_numbers_to_each_other_one(self):
        self.assertEqual(get_setting("photos_per_business"), 40)
        Setting.objects.update_or_create(key="photos_per_business", defaults={"value_int": 5})
        self.assertEqual(get_setting("photos_per_business"), 5)

    def test_tests_do_not_leak_numbers_to_each_other_two(self):
        self.assertEqual(get_setting("photos_per_business"), 40)
        Setting.objects.update_or_create(key="photos_per_business", defaults={"value_int": 5})
        self.assertEqual(get_setting("photos_per_business"), 5)


class SettingCacheTests(TestCase):
    """Помненето на числата — както е при заявка към сървъра, извън операция
    към базата. Пробите сами вървят в такава операция, затова тук нарочно
    казваме „не сме в операция“ и чистим запомненото преди и след всяка проба.
    """

    def setUp(self):
        outside = mock.patch.object(services, "_in_transaction", return_value=False)
        outside.start()
        self.addCleanup(outside.stop)
        clear_settings_cache()
        self.addCleanup(clear_settings_cache)

    def test_numbers_are_read_from_the_database_once(self):
        with self.assertNumQueries(1):
            self.assertEqual(get_setting("print_file_days"), 14)
        with self.assertNumQueries(0):
            self.assertEqual(get_setting("print_file_days"), 14)
            self.assertEqual(get_setting("layouts_per_hall"), 3)
            self.assertEqual(all_settings(), SEEDED_NUMBERS)

    def test_save_forgets_the_remembered_number(self):
        self.assertEqual(get_setting("print_file_days"), 14)
        setting = Setting.objects.get(key="print_file_days")
        setting.value_int = 21
        setting.save()
        self.assertEqual(get_setting("print_file_days"), 21)

    def test_new_number_is_seen_at_once(self):
        self.assertIsNone(get_setting("brand_new_number"))
        Setting.objects.create(key="brand_new_number", value_int=1)
        self.assertEqual(get_setting("brand_new_number"), 1)

    def test_delete_forgets_the_remembered_number(self):
        self.assertEqual(get_setting("print_file_days", 99), 14)
        Setting.objects.get(key="print_file_days").delete()
        self.assertEqual(get_setting("print_file_days", 99), 99)

    def test_deleting_many_at_once_forgets_too(self):
        self.assertEqual(get_setting("layouts_per_hall", 99), 3)
        Setting.objects.filter(key__in=["layouts_per_hall", "print_file_days"]).delete()
        self.assertEqual(get_setting("layouts_per_hall", 99), 99)

    def test_number_read_before_the_change_was_final_does_not_stay(self):
        setting = Setting.objects.get(key="print_file_days")
        with self.captureOnCommitCallbacks(execute=True):
            setting.value_int = 21
            setting.save()
            # Друга заявка чете в същия миг и запомня старото число.
            cache.set(SETTINGS_CACHE_KEY, {"print_file_days": 14})
        self.assertEqual(get_setting("print_file_days"), 21)

    def test_update_without_save_needs_the_cache_cleared_by_hand(self):
        self.assertEqual(get_setting("print_file_days"), 14)
        Setting.objects.filter(key="print_file_days").update(value_int=21)
        clear_settings_cache()
        self.assertEqual(get_setting("print_file_days"), 21)


class SettingAdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.setting = Setting.objects.get(key="print_file_days")

    def setUp(self):
        self.client.force_login(self.boss)

    def test_numbers_are_listed_and_can_be_opened(self):
        self.assertEqual(self.client.get("/admin/core/setting/").status_code, 200)
        self.assertEqual(self.client.get("/admin/core/setting/add/").status_code, 200)
        self.assertEqual(
            self.client.get(f"/admin/core/setting/{self.setting.pk}/change/").status_code, 200
        )

    def test_value_is_changed_but_the_key_is_not(self):
        response = self.client.post(
            f"/admin/core/setting/{self.setting.pk}/change/",
            {"key": "renamed", "value_int": 21, "description": "Changed."},
        )
        self.assertEqual(response.status_code, 302)
        self.setting.refresh_from_db()
        self.assertEqual(self.setting.key, "print_file_days")
        self.assertEqual(get_setting("print_file_days"), 21)

    def test_negative_number_is_rejected(self):
        response = self.client.post(
            f"/admin/core/setting/{self.setting.pk}/change/",
            {"value_int": -1, "description": "x"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(get_setting("print_file_days"), 14)

    def test_number_cannot_be_deleted_from_the_admin(self):
        response = self.client.post(
            f"/admin/core/setting/{self.setting.pk}/delete/", {"post": "yes"}
        )
        self.assertEqual(response.status_code, 403)
        self.assertTrue(Setting.objects.filter(pk=self.setting.pk).exists())


class CountryTimeZoneTests(SimpleTestCase):
    def test_bulgaria_runs_on_sofia_time(self):
        self.assertEqual(country_time_zone("BG"), ZoneInfo("Europe/Sofia"))

    def test_unknown_country_falls_back_to_the_server_clock(self):
        self.assertEqual(country_time_zone("XX"), ZoneInfo("UTC"))

    @override_settings(COUNTRY_TIME_ZONES={"BG": "Europe/Sofia", "RO": "Europe/Bucharest"})
    def test_new_country_is_added_in_settings(self):
        self.assertEqual(country_time_zone("RO"), ZoneInfo("Europe/Bucharest"))
