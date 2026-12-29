"""Проби за таблото на екипа: кое е затворено и за кого, дневникът на действията
(core.AdminAction) и адресът на таблото (ADMIN_PATH)."""

import importlib
import os
from decimal import Decimal
from unittest import mock

from django.conf import settings
from django.contrib import admin
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import Client, SimpleTestCase, TestCase, override_settings
from django.urls import clear_url_caches, reverse
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

import config.urls
from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff, make_user
from apps.budget.models import BudgetLine
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.guests.models import Guest, Invitation
from apps.inquiries.models import Message, Offer
from apps.inquiries.testing import make_inquiry
from apps.weddings.models import Wedding
from config.settings import env_path

from .middleware import AdminLoginThrottle
from .models import AdminAction, AppendOnlyError, Setting


class PrivateDataAdminTests(TestCase):
    """Гости, покани, сметки, запитвания и оферти вижда само главният администратор."""

    @classmethod
    def setUpTestData(cls):
        couple = make_user("maria@example.com")
        vendor = make_user("foto@example.com", role=Role.VENDOR)
        studio = make_business(vendor, "Студио", ServiceCategory.PHOTO)
        wedding = Wedding.objects.create(owner=couple, title="Мария и Иван")
        invitation = Invitation.objects.create(wedding=wedding, recipient_name="Семейство Петрови")
        guest = Guest.objects.create(
            wedding=wedding, invitation=invitation, full_name="Ана Петрова"
        )
        line = BudgetLine.objects.create(
            wedding=wedding, category=ServiceCategory.PHOTO, title="Снимки", planned=Decimal("900")
        )
        inquiry = make_inquiry(wedding, studio, message="Търсим фотограф.")
        recipient = inquiry.recipients.get()
        offer = Offer.objects.create(recipient=recipient, final_price=Decimal("850"))
        Message.objects.create(recipient=recipient, sender=couple, text="Здравейте!")

        cls.private = {
            "guests/guest": guest,
            "guests/invitation": invitation,
            "budget/budgetline": line,
            "inquiries/inquiry": inquiry,
            "inquiries/inquiryrecipient": recipient,
            "inquiries/offer": offer,
        }
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.team = {
            "moderator": make_staff("moderator@example.com", "moderator"),
            "billing": make_staff("billing@example.com", "billing"),
            # Дори с всяко право, дадено на ръка, човекът не е главен администратор.
            "every permission": make_staff("vsichko@example.com", every_permission=True),
        }

    def pages(self):
        for name, row in self.private.items():
            base = f"/admin/{name}/"
            yield base
            yield f"{base}add/"
            for page in ("change", "delete", "history"):
                yield f"{base}{row.pk}/{page}/"

    def test_main_administrator_opens_them(self):
        self.client.force_login(self.boss)
        for url in self.pages():
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_the_team_cannot_open_them(self):
        for who, user in self.team.items():
            self.client.force_login(user)
            for url in self.pages():
                with self.subTest(who=who, url=url):
                    self.assertEqual(self.client.get(url).status_code, 403)

    def test_the_team_cannot_change_or_delete_them(self):
        for who, user in self.team.items():
            self.client.force_login(user)
            for name, row in self.private.items():
                with self.subTest(who=who, page=name):
                    base = f"/admin/{name}/"
                    self.assertEqual(self.client.post(f"{base}add/", {}).status_code, 403)
                    changed = self.client.post(f"{base}{row.pk}/change/", {"title": "x"})
                    self.assertEqual(changed.status_code, 403)
                    deleted = self.client.post(f"{base}{row.pk}/delete/", {"post": "yes"})
                    self.assertEqual(deleted.status_code, 403)
                    chosen = {"action": "delete_selected", "_selected_action": [row.pk]}
                    chosen["post"] = "yes"
                    self.assertEqual(self.client.post(base, chosen).status_code, 403)
                    self.assertTrue(type(row).objects.filter(pk=row.pk).exists())

    def test_they_are_not_even_listed_for_the_team(self):
        self.client.force_login(self.team["every permission"])
        front = self.client.get("/admin/")
        self.assertEqual(front.status_code, 200)
        for name in self.private:
            with self.subTest(page=name):
                self.assertNotContains(front, f"/admin/{name}/")
        for part in ("guests", "budget", "inquiries"):
            with self.subTest(part=part):
                self.assertEqual(self.client.get(f"/admin/{part}/").status_code, 404)


class TeamGroupsTests(TestCase):
    """Какво отваря всяка група от таблото — и че всичко останало е затворено."""

    @classmethod
    def setUpTestData(cls):
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.billing = make_staff("billing@example.com", "billing")
        cls.nobody = make_staff("nov@example.com")

    def open_lists(self, user) -> set[str]:
        """Списъците в таблото, които този човек отваря — от всички, които съществуват."""
        self.client.force_login(user)
        opened = set()
        for model in admin.site._registry:
            url = f"/admin/{model._meta.app_label}/{model._meta.model_name}/"
            status = self.client.get(url).status_code
            self.assertIn(status, (200, 403), url)
            if status == 200:
                opened.add(model._meta.label_lower)
        return opened

    def test_moderator_opens_only_businesses_cities_and_users(self):
        self.assertEqual(
            self.open_lists(self.moderator),
            {
                "directory.business",
                "directory.pagechange",
                "directory.city",
                "accounts.user",
                "core.report",
            },
        )

    def test_billing_opens_only_plans_entitlements_weddings_and_businesses(self):
        self.assertEqual(
            self.open_lists(self.billing),
            {
                "plans.plan",
                "plans.feature",
                "plans.entitlement",
                "weddings.wedding",
                "directory.business",
                "directory.pagechange",
            },
        )

    def test_staff_member_in_no_group_opens_nothing(self):
        self.assertEqual(self.open_lists(self.nobody), set())

    def test_person_outside_the_team_is_sent_to_the_login_page(self):
        self.client.force_login(make_user("maria@example.com"))
        for url in ("/admin/", "/admin/directory/business/", "/admin/core/adminaction/"):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 302)
                self.assertTrue(response["Location"].startswith("/admin/login/"))


class AdminActionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        owner = make_user("zala@example.com", role=Role.VENUE)
        cls.business = make_business(owner, "Ресторант Бояна")
        cls.row = AdminAction.record(
            actor=cls.boss,
            action=AdminAction.BUSINESS_APPROVED,
            target=cls.business,
            reason="  Проверена по телефона.  ",
        )

    def stored(self):
        rows = AdminAction.objects.values_list("action", "target_text", "reason")
        return rows.get(pk=self.row.pk)

    def test_record_keeps_who_what_on_whom_and_why(self):
        row = AdminAction.objects.get()
        self.assertEqual(row.actor, self.boss)
        self.assertEqual(row.action, "business_approved")
        self.assertEqual(
            (row.target_type, row.target_id, row.target_text),
            ("directory.business", str(self.business.pk), "Ресторант Бояна"),
        )
        self.assertEqual(row.reason, "Проверена по телефона.")
        self.assertIsNotNone(row.created_at)

    def test_record_outlives_the_thing_it_is_about(self):
        self.business.delete()
        row = AdminAction.objects.get()
        self.assertEqual(row.target_text, "Ресторант Бояна")

    def test_record_keeps_the_exact_values_next_to_the_reason(self):
        self.assertEqual(self.row.details, "")
        row = AdminAction.record(
            actor=self.boss,
            action=AdminAction.ENTITLEMENT_CHANGED,
            target=self.business,
            reason="Грешно въведена сума.",
            details="  amount 49.00 EUR; payment ref SV-0001\nchanged: amount: 40.00 → 49.00  ",
        )
        stored = AdminAction.objects.get(pk=row.pk)
        self.assertEqual(
            stored.details, "amount 49.00 EUR; payment ref SV-0001\nchanged: amount: 40.00 → 49.00"
        )
        self.assertEqual(stored.reason, "Грешно въведена сума.")
        # Остава и след като самото нещо го няма.
        self.business.delete()
        self.assertEqual(AdminAction.objects.get(pk=row.pk).details, stored.details)
        # Вижда се в таблото — от главния администратор.
        self.client.force_login(self.boss)
        self.assertContains(self.client.get("/admin/core/adminaction/"), "payment ref SV-0001")
        self.assertContains(
            self.client.get("/admin/core/adminaction/", {"q": "SV-0001"}), "payment ref SV-0001"
        )

    def test_exact_values_cannot_be_changed_either(self):
        row = AdminAction.objects.get()
        row.details = "нещо друго"
        with self.assertRaises(AppendOnlyError):
            row.save()
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.filter(pk=row.pk).update(details="нещо друго")
        self.assertEqual(AdminAction.objects.get().details, "")

    def test_very_long_name_is_cut_to_fit(self):
        class LongNamed:
            _meta = self.business._meta
            pk = self.business.pk

            def __str__(self):
                return "Я" * 500

        row = AdminAction.record(actor=self.boss, action="x", target=LongNamed())
        self.assertEqual(row.target_text, "Я" * 200)

    def test_record_cannot_be_changed(self):
        row = AdminAction.objects.get()
        row.reason = "Друга причина."
        with self.assertRaises(AppendOnlyError):
            row.save()
        with self.assertRaises(AppendOnlyError):
            row.save(update_fields=["reason"])
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.filter(pk=row.pk).update(reason="Друга причина.")
        with self.assertRaises(AppendOnlyError), transaction.atomic():
            AdminAction.objects.bulk_update([row], ["reason"])
        self.assertEqual(
            self.stored(), ("business_approved", "Ресторант Бояна", "Проверена по телефона.")
        )

    def test_record_cannot_be_deleted(self):
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.get().delete()
        with self.assertRaises(AppendOnlyError):
            AdminAction.objects.all().delete()
        self.assertEqual(AdminAction.objects.count(), 1)

    def test_new_record_cannot_take_the_place_of_an_old_one(self):
        copy = AdminAction(
            pk=self.row.pk,
            actor=self.boss,
            action=AdminAction.BUSINESS_HIDDEN,
            target_type="directory.business",
            target_id="1",
            target_text="Друга",
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            copy.save()
        self.assertEqual(self.stored()[0], "business_approved")

    def test_person_with_records_cannot_be_deleted(self):
        with self.assertRaises(ProtectedError):
            self.boss.delete()
        self.assertEqual(AdminAction.objects.count(), 1)

    # --- В таблото ---

    def test_log_is_listed_and_a_record_can_be_opened(self):
        self.client.force_login(self.boss)
        response = self.client.get("/admin/core/adminaction/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Проверена по телефона.")
        opened = self.client.get(f"/admin/core/adminaction/{self.row.pk}/change/")
        self.assertEqual(opened.status_code, 200)
        # Само за четене: в страницата няма нито едно поле за писане.
        self.assertNotContains(opened, 'name="reason"')
        self.assertNotContains(opened, 'name="_save"')

    def test_nobody_adds_changes_or_deletes_a_record_from_the_admin(self):
        base = "/admin/core/adminaction/"
        people = {
            "main administrator": self.boss,
            "every permission": make_staff("vsichko@example.com", every_permission=True),
        }
        for who, user in people.items():
            self.client.force_login(user)
            with self.subTest(who=who):
                self.assertEqual(self.client.get(f"{base}add/").status_code, 403)
                added = self.client.post(
                    f"{base}add/", {"actor": user.pk, "action": "x", "target_text": "x"}
                )
                self.assertEqual(added.status_code, 403)
                changed = self.client.post(
                    f"{base}{self.row.pk}/change/", {"reason": "Друга причина."}
                )
                self.assertEqual(changed.status_code, 403)
                self.assertEqual(self.client.get(f"{base}{self.row.pk}/delete/").status_code, 403)
                deleted = self.client.post(f"{base}{self.row.pk}/delete/", {"post": "yes"})
                self.assertEqual(deleted.status_code, 403)
                # И действието „изтрий избраните“ го няма.
                chosen = {
                    "action": "delete_selected",
                    "_selected_action": [self.row.pk],
                    "post": "yes",
                }
                self.client.post(base, chosen)
                self.assertEqual(AdminAction.objects.count(), 1)
                self.assertEqual(self.stored()[2], "Проверена по телефона.")

    def test_log_is_closed_to_the_groups(self):
        for group in ("moderator", "billing"):
            self.client.force_login(make_staff(f"{group}@example.com", group))
            with self.subTest(group=group):
                self.assertEqual(self.client.get("/admin/core/adminaction/").status_code, 403)


class LoginKeysAdminTests(TestCase):
    """Ключовете за вход на хората не се показват в таблото — на никого."""

    PAGES = ("outstandingtoken", "blacklistedtoken")

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.everything = make_staff("vsichko@example.com", every_permission=True)
        cls.client_user = make_user("maria@example.com", password="Dobra-parola-2026")

    def log_in_as_a_client(self) -> OutstandingToken:
        response = self.client.post(
            "/api/auth/token/",
            {"email": "maria@example.com", "password": "Dobra-parola-2026"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.refresh = response.json()["refresh"]
        return OutstandingToken.objects.get(user=self.client_user)

    def test_login_keys_have_no_pages_in_the_admin(self):
        for model in (OutstandingToken, BlacklistedToken):
            with self.subTest(model=model.__name__):
                self.assertFalse(admin.site.is_registered(model))
        self.assertNotIn("token_blacklist", {m._meta.app_label for m in admin.site._registry})

    def test_nobody_opens_the_login_keys_of_a_client(self):
        issued = self.log_in_as_a_client()
        people = {"main administrator": self.boss, "every permission": self.everything}
        for who, user in people.items():
            self.client.force_login(user)
            for page in self.PAGES:
                base = f"/admin/token_blacklist/{page}/"
                for url in (base, f"{base}{issued.pk}/change/", f"{base}{issued.pk}/delete/"):
                    with self.subTest(who=who, url=url):
                        self.assertEqual(self.client.get(url).status_code, 404)
            with self.subTest(who=who, page="index"):
                index = self.client.get("/admin/")
                self.assertEqual(index.status_code, 200)
                self.assertNotContains(index, "token_blacklist")
                self.assertEqual(self.client.get("/admin/token_blacklist/").status_code, 404)

    def test_login_key_is_not_shown_on_the_page_of_the_person_either(self):
        issued = self.log_in_as_a_client()
        self.client.force_login(self.boss)
        page = self.client.get(f"/admin/accounts/user/{self.client_user.pk}/change/")
        self.assertEqual(page.status_code, 200)
        self.assertNotContains(page, self.refresh)
        self.assertNotContains(page, issued.token)
        self.assertNotContains(page, issued.jti)

    def test_logout_everywhere_still_works_without_the_pages(self):
        self.log_in_as_a_client()
        self.client_user.set_password("Oshte-po-dobra-2027")
        self.client_user.save()
        refused = self.client.post(
            "/api/auth/token/refresh/", {"refresh": self.refresh}, content_type="application/json"
        )
        self.assertEqual(refused.status_code, 401)


class AdminLoginGuardTests(TestCase):
    """Опитите за вход в таблото са броени, както тези за вход през сайта."""

    LOGIN = "/admin/login/"

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="vyarna-parola")

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def limit(self, rate="3/min"):
        patcher = mock.patch.dict(AdminLoginThrottle.THROTTLE_RATES, {"admin_login": rate})
        patcher.start()
        self.addCleanup(patcher.stop)

    def attempt(self, password="greshna-parola", client=None, **headers):
        data = {"username": "boss@example.com", "password": password}
        return (client or self.client).post(self.LOGIN, data, **headers)

    def test_ordinary_tests_are_not_counted(self):
        self.assertIsNone(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["admin_login"])
        for attempt in range(30):
            self.assertEqual(self.attempt().status_code, 200, attempt)
        self.assertEqual(self.attempt("vyarna-parola").status_code, 302)

    def test_guessing_passwords_is_stopped_with_429(self):
        self.limit()
        for attempt in range(3):
            response = self.attempt()
            # Грешна парола: страницата за вход се показва пак.
            self.assertEqual(response.status_code, 200, attempt)
        blocked = self.attempt()
        self.assertEqual(blocked.status_code, 429)
        self.assertTrue(blocked.headers["Retry-After"].isdigit())
        self.assertIn("Too many login attempts", blocked.content.decode())
        # Докато трае спирането, и вярната парола не минава — и никой не е влязъл.
        self.assertEqual(self.attempt("vyarna-parola").status_code, 429)
        self.assertEqual(self.client.get("/admin/").status_code, 302)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_made_up_first_address_does_not_switch_the_counting_off(self):
        # Посетителят пише каквото си иска в началото на X-Forwarded-For;
        # последния адрес го добавя посредникът на хостинга.
        self.limit()
        statuses = [
            self.attempt(HTTP_X_FORWARDED_FOR=f"10.1.2.{number}, 203.0.113.7").status_code
            for number in range(5)
        ]
        self.assertEqual(statuses, [200, 200, 200, 429, 429])
        # Друг истински посетител има свой брояч.
        other = self.attempt(HTTP_X_FORWARDED_FOR="10.1.2.1, 198.51.100.9")
        self.assertEqual(other.status_code, 200)

    def test_only_login_attempts_are_counted(self):
        self.limit("2/min")
        # Отварянето на страницата за вход не е опит.
        for _ in range(5):
            self.assertEqual(self.client.get(self.LOGIN).status_code, 200)
        # Работата на влезлия в таблото също не се брои.
        staff = Client()
        staff.force_login(self.boss)
        setting = Setting.objects.get(key="max_date_changes")
        for _ in range(5):
            saved = staff.post(
                f"/admin/core/setting/{setting.pk}/change/",
                {"value_int": "2", "description": setting.description},
            )
            self.assertEqual(saved.status_code, 302)
        # Входът през сайта има свой брояч.
        for _ in range(5):
            api = self.client.post(
                "/api/auth/token/",
                {"email": "boss@example.com", "password": "greshna-parola"},
                content_type="application/json",
            )
            self.assertEqual(api.status_code, 401)
        # След всичко това опитите за вход в таблото още са точно два.
        self.assertEqual([self.attempt().status_code for _ in range(3)], [200, 200, 429])

    def test_guard_follows_the_admin_to_its_address_from_the_setting(self):
        moved = override_settings(ADMIN_PATH="ekip-9f3a/")

        def reload_urls():
            importlib.reload(config.urls)
            clear_url_caches()

        def put_back():
            moved.disable()
            reload_urls()

        moved.enable()
        self.addCleanup(put_back)
        reload_urls()
        self.limit("2/min")
        data = {"username": "boss@example.com", "password": "greshna-parola"}
        statuses = [self.client.post("/ekip-9f3a/login/", data).status_code for _ in range(3)]
        self.assertEqual(statuses, [200, 200, 429])

    def test_real_rate_is_written_in_the_settings(self):
        # При пробите е изключено, затова тук се гледа самият файл с настройките.
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        self.assertRegex(source, r'"admin_login": None if TESTING else "\d+/(min|hour|day)"')
        self.assertIn("apps.core.middleware.AdminLoginGuardMiddleware", settings.MIDDLEWARE)


class EnvPathTests(SimpleTestCase):
    """Как се чете адрес от средата (ADMIN_PATH)."""

    def read(self, value=None):
        env = {} if value is None else {"ADMIN_PATH": value}
        with mock.patch.dict(os.environ, env):
            if value is None:
                os.environ.pop("ADMIN_PATH", None)
            return env_path("ADMIN_PATH", "admin/")

    def test_missing_or_empty_gives_the_default(self):
        for value in (None, "", "   ", "/", " // "):
            with self.subTest(value=value):
                self.assertEqual(self.read(value), "admin/")

    def test_slashes_and_spaces_around_do_not_matter(self):
        for value in ("ekip-9f3a", "ekip-9f3a/", "/ekip-9f3a", " /ekip-9f3a/ ", "//ekip-9f3a//"):
            with self.subTest(value=value):
                self.assertEqual(self.read(value), "ekip-9f3a/")


class AdminPathTests(TestCase):
    """Таблото отговаря на адреса от ADMIN_PATH — и само на него."""

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")

    def move_admin_to(self, path):
        """Сменя адреса така, както го сменя средата на сървъра: чете се при пускане."""
        moved = override_settings(ADMIN_PATH=path)

        def reload_urls():
            importlib.reload(config.urls)
            clear_url_caches()

        def put_back():
            moved.disable()
            reload_urls()

        moved.enable()
        self.addCleanup(put_back)
        reload_urls()

    def test_without_the_setting_the_admin_is_at_admin(self):
        self.assertEqual(reverse("admin:index"), "/admin/")
        self.assertEqual(self.client.get("/admin/login/").status_code, 200)

    def test_admin_answers_under_the_address_from_the_setting(self):
        self.move_admin_to("ekip-9f3a/")
        self.assertEqual(reverse("admin:index"), "/ekip-9f3a/")
        self.assertEqual(self.client.get("/ekip-9f3a/login/").status_code, 200)
        self.client.force_login(self.boss)
        self.assertEqual(self.client.get("/ekip-9f3a/").status_code, 200)
        self.assertEqual(self.client.get("/ekip-9f3a/core/adminaction/").status_code, 200)
        self.assertEqual(self.client.get("/ekip-9f3a/suggested-firms/").status_code, 200)

    def test_old_address_stops_answering(self):
        self.move_admin_to("ekip-9f3a/")
        self.client.force_login(self.boss)
        old = ("/admin/", "/admin/login/", "/admin/core/adminaction/", "/admin/suggested-firms/")
        for url in old:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_rest_of_the_site_stays_where_it_was(self):
        self.move_admin_to("ekip-9f3a/")
        self.assertEqual(self.client.get("/healthz").status_code, 200)
        self.assertEqual(self.client.get("/api/cities/").status_code, 200)
