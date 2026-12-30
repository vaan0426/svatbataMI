import json
import os
import re
import time
from contextlib import contextmanager
from datetime import datetime, timedelta
from io import StringIO
from unittest import mock
from urllib.parse import parse_qs, urlsplit

from django.conf import settings
from django.core import mail as django_mail
from django.core.cache import cache
from django.core import signing
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.settings import api_settings
from rest_framework.test import APITestCase
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.core import mail as core_mail
from apps.core.models import EmailLog, EmailStatus, Setting
from apps.core.services import country_time_zone
from apps.directory.models import CategoryPolicy, City
from apps.directory.testing import make_business
from apps.guests.models import Guest, Invitation
from apps.plans.models import EntitlementStatus, Feature, Plan, PlanFeature
from apps.plans.services import access_for, package_cutoff
from apps.plans.testing import switch_on
from apps.weddings.models import MemberPreset, Side, Wedding, WeddingMember
from config.settings import env_int

from . import services
from .models import AccountKind, Role, User, hint_fits_kind
from .testing import make_user
from .tokens import RESET_PASSWORD, VERIFY_EMAIL, BadToken, make_token, read_token

PASSWORD = "Dobra-parola-2026"
NEW_PASSWORD = "Oshte-po-dobra-2027"

REGISTER = "/api/auth/register/"
VERIFY = "/api/auth/verify-email/"
RESEND = "/api/auth/verify-email/resend/"
RESET = "/api/auth/password-reset/"
RESET_CONFIRM = "/api/auth/password-reset/confirm/"
TOKEN = "/api/auth/token/"
REFRESH = "/api/auth/token/refresh/"
LOGOUT_ALL = "/api/auth/logout-all/"
ME = "/api/auth/me/"

ALL_RIGHTS = [
    f"{section}:{verb}"
    for section in ("profile", "budget", "guests", "seating", "invitations", "tasks", "inquiries")
    for verb in ("read", "write")
]


def set_number(key: str, value: int) -> None:
    Setting.objects.update_or_create(key=key, defaults={"value_int": value})


def link_in(letter) -> str:
    """Връзката от писмото."""
    return re.search(r"https?://\S+", letter.body).group(0)


def token_in(letter) -> str:
    """Ключът от връзката в писмото."""
    return parse_qs(urlsplit(link_in(letter)).query)["token"][0]


def tampered(token: str) -> str:
    """Същият ключ с една сменена буква в подписа."""
    return token[:-1] + ("A" if token[-1] != "A" else "B")


@contextmanager
def hours_later(hours: float):
    """Часовникът на подписаните връзки — толкова часа напред."""
    later = time.time() + hours * 3600
    with mock.patch("django.core.signing.time.time", return_value=later):
        yield


class AuthTestCase(APITestCase):
    """Общи помощници за пробите на адресите за вход."""

    EMAIL = "maria@example.com"

    def register(self, **overrides):
        data = {
            "email": self.EMAIL,
            "password": PASSWORD,
            "account_kind": "personal",
            "accept_terms": True,
        }
        data.update(overrides)
        return self.client.post(REGISTER, data, format="json")

    def login(self, email=None, password=PASSWORD):
        data = {"email": email or self.EMAIL, "password": password}
        return self.client.post(TOKEN, data, format="json")

    def refresh(self, token):
        return self.client.post(REFRESH, {"refresh": token}, format="json")

    def use(self, access):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def letters_to(self, email):
        return [letter for letter in django_mail.outbox if letter.to == [email]]


# --- Моделът -----------------------------------------------------------------


class UserModelTests(TestCase):
    def test_login_is_email_and_it_is_stored_lowercase(self):
        user = User.objects.create_user(email=" Maria@Example.COM ", password=PASSWORD)
        self.assertEqual(user.email, "maria@example.com")
        self.assertEqual(user.role, Role.COUPLE)
        self.assertEqual(User.objects.get_by_natural_key("MARIA@example.com"), user)

    def test_superuser_gets_admin_role(self):
        admin = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.assertTrue(admin.is_staff and admin.is_superuser)
        self.assertEqual(admin.role, Role.ADMIN)
        self.assertEqual(admin.account_kind, AccountKind.PERSONAL)

    def test_the_kind_of_account_decides_not_the_role_hint(self):
        self.assertTrue(User(account_kind=AccountKind.BUSINESS).is_business)
        self.assertFalse(User(account_kind=AccountKind.BUSINESS).is_personal)
        self.assertTrue(User(account_kind=AccountKind.PERSONAL).is_personal)
        # Подсказката сама не прави профила служебен.
        self.assertFalse(User(role=Role.VENUE).is_business)
        self.assertTrue(User(role=Role.VENUE).is_personal)

    def test_new_account_is_personal_unless_told_otherwise(self):
        self.assertEqual(User.objects.create_user(email="a@example.com").account_kind, "personal")

    def test_role_hint_never_decides_the_kind_of_account(self):
        # Без изрично казан вид профилът е личен — каквато и да е подсказката.
        for role in Role:
            with self.subTest(role=role.value):
                user = User.objects.create_user(email=f"{role.value}@example.com", role=role)
                self.assertEqual(user.account_kind, "personal")
                self.assertEqual(user.role, role)

    def test_which_hint_goes_with_which_kind_of_account(self):
        fits = {
            ("couple", "personal"),
            ("venue", "business"),
            ("vendor", "business"),
            ("agency", "business"),
        }
        for role in [*Role.values, "", None, "nova-rolya"]:
            for kind in [*AccountKind.values, "", None, "admin"]:
                with self.subTest(role=role, kind=kind):
                    self.assertIs(hint_fits_kind(role, kind), (role, kind) in fits)

    def test_a_kind_that_is_given_wins_over_the_role_hint(self):
        user = User.objects.create_user(
            email="a@example.com", role=Role.VENUE, account_kind=AccountKind.PERSONAL
        )
        self.assertEqual((user.account_kind, user.role), ("personal", "venue"))

    def test_new_account_has_no_verified_email_and_no_consent(self):
        user = User.objects.create_user(email="a@example.com")
        self.assertFalse(user.email_verified)
        self.assertIsNone(user.email_verified_at)
        self.assertIsNone(user.terms_accepted_at)
        self.assertEqual(user.privacy_version, "")

    def test_email_is_marked_verified_once(self):
        user = User.objects.create_user(email="a@example.com")
        user.mark_email_verified()
        first = User.objects.get(pk=user.pk).email_verified_at
        self.assertIsNotNone(first)
        self.assertTrue(user.email_verified)
        user.mark_email_verified()
        self.assertEqual(User.objects.get(pk=user.pk).email_verified_at, first)

    def test_saving_other_fields_asks_nothing_about_the_password(self):
        user = User.objects.create_user(email="a@example.com", password=PASSWORD)
        user.first_name = "Ана"
        with self.assertNumQueries(1):
            user.save(update_fields=["first_name"])


class AccountKindMigrationTests(TransactionTestCase):
    """Заварените профили получават вид според старата си роля."""

    BEFORE = [("accounts", "0001_initial")]
    AFTER = [("accounts", "0003_fill_account_kind")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_accounts_get_a_kind_from_their_role(self):
        self.addCleanup(self.to_latest)
        OldUser = self.migrate(self.BEFORE).get_model("accounts", "User")
        self.assertFalse(hasattr(OldUser, "account_kind"))

        expected = {
            "couple": "personal",
            "admin": "personal",
            "venue": "business",
            "vendor": "business",
            "agency": "business",
        }
        ids = {
            role: OldUser.objects.create(email=f"{role}@example.com", role=role).pk
            for role in expected
        }

        # Моделът е този от самата стъпка: по-късните полета още ги няма в базата.
        NewUser = self.migrate(self.AFTER).get_model("accounts", "User")
        for role, kind in expected.items():
            with self.subTest(role=role):
                user = NewUser.objects.get(pk=ids[role])
                # Ролята остава като подсказка; видът идва от нея.
                self.assertEqual((user.role, user.account_kind), (role, kind))
                # Никой не става „потвърден“ или „приел условията“ със задна дата.
                self.assertIsNone(user.email_verified_at)
                self.assertIsNone(user.terms_accepted_at)
                self.assertEqual(user.privacy_version, "")


class WeddingAnswersMigrationTests(TransactionTestCase):
    """Колоната за чакащите отговори идва след вида фирма и е празна за заварените."""

    BEFORE = [("accounts", "0005_user_firm_kind")]
    AFTER = [("accounts", "0006_user_wedding_answers")]

    migrate = AccountKindMigrationTests.migrate
    to_latest = AccountKindMigrationTests.to_latest

    def test_existing_accounts_have_no_waiting_answers(self):
        self.addCleanup(self.to_latest)
        OldUser = self.migrate(self.BEFORE).get_model("accounts", "User")
        self.assertFalse(hasattr(OldUser, "wedding_answers"))
        old = OldUser.objects.create(
            email="dj@example.com", account_kind="business", role="vendor", firm_kind="dj"
        )

        user = self.migrate(self.AFTER).get_model("accounts", "User").objects.get(pk=old.pk)
        self.assertIsNone(user.wedding_answers)
        self.assertEqual((user.account_kind, user.firm_kind), ("business", "dj"))


# --- Регистрация -------------------------------------------------------------


class RegistrationTests(AuthTestCase):
    def test_an_address_that_grows_when_cleaned(self):
        """„İ“ става два знака: в базата влиза изчистеният имейл и той се мери."""
        long = "a@" + "İ." * 124 + "bg"
        self.assertLessEqual(len(long), 254)
        for address in (REGISTER, RESEND, RESET):
            with self.subTest(address=address):
                data = {"email": long, "password": PASSWORD, "account_kind": "personal"}
                response = self.client.post(address, {**data, "accept_terms": True}, format="json")
                self.assertEqual((response.status_code, list(response.json())), (400, ["email"]))
        self.assertFalse(User.objects.exists())

    def test_registration_makes_an_unverified_personal_account_and_sends_the_letter(self):
        response = self.register(email=" Maria@Example.COM ", first_name="Мария")
        self.assertEqual(response.status_code, 201, response.data)
        # Отговорът не носи нищо за профила: нито номер, нито парола.
        self.assertEqual(set(response.data), {"detail", "email"})
        self.assertEqual(response.data["email"], "maria@example.com")

        user = User.objects.get()
        self.assertEqual(user.email, "maria@example.com")
        self.assertEqual((user.account_kind, user.role), ("personal", "couple"))
        self.assertEqual(user.first_name, "Мария")
        self.assertTrue(user.check_password(PASSWORD))
        self.assertFalse(user.email_verified)
        self.assertFalse(user.is_staff or user.is_superuser)

        letter = django_mail.outbox[0]
        self.assertEqual(letter.to, ["maria@example.com"])
        self.assertTrue(link_in(letter).startswith(f"{settings.FRONTEND_URL}/verify-email?token="))
        log = EmailLog.objects.get()
        self.assertEqual(
            (log.template_key, log.recipient, log.status),
            ("verify_email", "maria@example.com", EmailStatus.SENT),
        )

    def test_consent_is_recorded_with_the_version_of_the_terms(self):
        before = timezone.now()
        self.register()
        user = User.objects.get()
        self.assertGreaterEqual(user.terms_accepted_at, before)
        self.assertEqual(user.privacy_version, settings.PRIVACY_VERSION)
        self.assertTrue(settings.PRIVACY_VERSION)

    def test_terms_must_be_accepted(self):
        for answer in ({"accept_terms": False}, {"accept_terms": None}, {"accept_terms": "no"}):
            with self.subTest(answer=answer):
                response = self.register(**answer)
                self.assertEqual(response.status_code, 400)
                self.assertIn("accept_terms", response.data)
        missing = self.client.post(
            REGISTER, {"email": self.EMAIL, "password": PASSWORD}, format="json"
        )
        self.assertEqual(missing.status_code, 400)
        self.assertIn("accept_terms", missing.data)
        self.assertFalse(User.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_business_account_with_and_without_a_hint(self):
        cases = [
            # (изпратено, записано: вид и подсказка)
            ({"account_kind": "business"}, ("business", "")),
            ({"account_kind": "business", "role": "venue"}, ("business", "venue")),
            ({"account_kind": "business", "role": "vendor"}, ("business", "vendor")),
            ({"account_kind": "business", "role": "agency"}, ("business", "agency")),
            ({"account_kind": "personal"}, ("personal", "couple")),
            ({"account_kind": "personal", "role": "couple"}, ("personal", "couple")),
        ]
        for number, (sent, stored) in enumerate(cases):
            with self.subTest(sent=sent):
                response = self.register(email=f"n{number}@example.com", **sent)
                self.assertEqual(response.status_code, 201, response.data)
                user = User.objects.get(email=f"n{number}@example.com")
                self.assertEqual((user.account_kind, user.role), stored)

    def test_kind_of_account_must_be_said_and_is_never_taken_from_the_hint(self):
        base = {"email": self.EMAIL, "password": PASSWORD, "accept_terms": True}
        for role in (None, "venue", "vendor", "agency", "couple"):
            hint = {"role": role} if role else {}
            with self.subTest(hint=hint):
                response = self.client.post(REGISTER, base | hint, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.data), ["account_kind"])
        for empty in ("", None):
            with self.subTest(account_kind=empty):
                response = self.register(account_kind=empty, role="venue")
                self.assertEqual(response.status_code, 400)
                self.assertIn("account_kind", response.data)
        self.assertFalse(User.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_hint_that_contradicts_the_kind_is_refused(self):
        for sent in (
            {"account_kind": "personal", "role": "venue"},
            {"account_kind": "personal", "role": "agency"},
            {"account_kind": "business", "role": "couple"},
        ):
            with self.subTest(sent=sent):
                response = self.register(**sent)
                self.assertEqual(response.status_code, 400)
                self.assertIn("role", response.data)
        self.assertFalse(User.objects.exists())

    def test_nobody_registers_as_admin_or_as_an_unknown_kind(self):
        for sent, refused in (
            ({"role": "admin"}, "role"),
            ({"role": "staff"}, "role"),
            ({"role": "superuser"}, "role"),
            ({"account_kind": "admin"}, "account_kind"),
            ({"account_kind": "staff"}, "account_kind"),
            ({"account_kind": "business", "role": "admin"}, "role"),
        ):
            with self.subTest(sent=sent):
                response = self.register(**sent)
                self.assertEqual(response.status_code, 400)
                # Отказът е заради самото поле, не заради нещо друго в заявката.
                self.assertEqual(list(response.data), [refused])
        self.assertFalse(User.objects.exists())

    def test_nobody_gives_themselves_staff_superuser_or_a_verified_email(self):
        response = self.register(
            is_staff=True,
            is_superuser=True,
            is_active=False,
            email_verified_at="2020-01-01T00:00:00Z",
            email_verified=True,
            terms_accepted_at="2020-01-01T00:00:00Z",
            privacy_version="moya",
            groups=[1],
            user_permissions=[1],
            id=999,
        )
        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get()
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.is_active)
        self.assertIsNone(user.email_verified_at)
        self.assertEqual(user.privacy_version, settings.PRIVACY_VERSION)
        self.assertGreater(user.terms_accepted_at.year, 2020)
        self.assertNotEqual(user.pk, 999)
        self.assertFalse(user.groups.exists() or user.user_permissions.exists())

    def test_weak_password_is_rejected(self):
        for password in ("12345678", "parola", "maria@example.com", ""):
            with self.subTest(password=password):
                response = self.register(password=password)
                self.assertEqual(response.status_code, 400)
                self.assertIn("password", response.data)
        self.assertFalse(User.objects.exists())

    def test_wrong_email_or_country_is_rejected(self):
        self.assertEqual(self.register(email="not-an-address").status_code, 400)
        self.assertEqual(self.register(country="bulgaria").status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_answer_is_the_same_for_a_free_and_for_a_taken_email(self):
        make_user("zaet@example.com", password=PASSWORD)
        make_user("chaka@example.com", verified=False, password=PASSWORD)
        answers = [
            self.register(email=email, password=NEW_PASSWORD)
            for email in ("nov@example.com", "zaet@example.com", "chaka@example.com")
        ]
        for answer in answers:
            self.assertEqual(answer.status_code, 201)
            self.assertEqual(set(answer.data), {"detail", "email"})
        # Едно и също до последната буква, освен самия имейл, който човекът е написал.
        self.assertEqual(len({answer.data["detail"] for answer in answers}), 1)
        self.assertEqual(len({answer.headers["Content-Type"] for answer in answers}), 1)
        self.assertEqual(User.objects.count(), 3)

    def second_registration(self, email):
        return self.register(
            email=email.upper(), password=NEW_PASSWORD, first_name="Чужда", account_kind="business"
        )

    def assert_untouched(self, existing, *, verified):
        existing.refresh_from_db()
        self.assertTrue(existing.check_password(PASSWORD))
        self.assertFalse(existing.check_password(NEW_PASSWORD))
        self.assertEqual(existing.first_name, "Истинска")
        self.assertEqual(existing.account_kind, "personal")
        self.assertEqual(existing.email_verified, verified)
        self.assertEqual(User.objects.filter(email=existing.email).count(), 1)
        # С паролата от втората регистрация не се влиза.
        self.assertEqual(self.login(existing.email, NEW_PASSWORD).status_code, 401)
        self.assertEqual(self.login(existing.email, PASSWORD).status_code, 200)

    def test_registration_never_changes_a_confirmed_account(self):
        existing = make_user("ima@example.com", password=PASSWORD, first_name="Истинска")
        self.assertEqual(self.second_registration("ima@example.com").status_code, 201)
        self.assert_untouched(existing, verified=True)
        self.assertEqual(django_mail.outbox, [])

    def test_registration_never_changes_an_account_that_already_has_something(self):
        # Регистрации с непотвърден имейл, към които вече има записано нещо.
        registered = {"verified": False, "password": PASSWORD, "terms_accepted_at": timezone.now()}
        owner = make_user("s-svatba@example.com", **registered)
        venue = make_user("s-firma@example.com", **registered)
        helper = make_user("s-dostap@example.com", **registered)
        stopped = make_user("spryan@example.com", is_active=False, **registered)
        wedding = Wedding.objects.create(owner=owner, title="Наша")
        make_business(venue, "Ресторант")
        WeddingMember.objects.create(wedding=wedding, user=helper, preset=MemberPreset.KUM)
        User.objects.all().update(first_name="Истинска")
        for existing in (owner, venue, helper):
            with self.subTest(email=existing.email):
                self.assertEqual(self.second_registration(existing.email).status_code, 201)
                self.assert_untouched(existing, verified=False)
        # Спреният профил също не се заменя — и остава спрян.
        self.assertEqual(self.second_registration(stopped.email).status_code, 201)
        stopped.refresh_from_db()
        self.assertTrue(stopped.check_password(PASSWORD))
        self.assertEqual((stopped.is_active, stopped.account_kind), (False, "personal"))
        self.assertEqual(Wedding.objects.get().owner, owner)

    def test_registration_never_changes_an_account_that_did_not_come_from_registration(self):
        # Профил, направен от екипа в таблото или заварен отпреди имейлът да
        # се потвърждава: няма записано съгласие с условията. Не е „чакаща
        # регистрация“ и чужд човек не може да му смени паролата и вида.
        for email in ("ot-ekipa@example.com", "zavaren@example.com"):
            with self.subTest(email=email):
                existing = make_user(
                    email, verified=False, password=PASSWORD, first_name="Истинска"
                )
                self.assertIsNone(existing.terms_accepted_at)
                self.assertEqual(self.second_registration(email).status_code, 201)
                self.assert_untouched(existing, verified=False)
                self.assertIsNone(User.objects.get(pk=existing.pk).terms_accepted_at)
                # Писмото за потвърждаване тръгва пак — към собственика на пощата.
                self.assertEqual(len(self.letters_to(email)), 1)

    def test_registration_that_nobody_confirmed_is_replaced_by_the_next_one(self):
        # Чужд човек „запазва“ имейла на Мария със своя парола и като фирма.
        self.register(password=NEW_PASSWORD, account_kind="business", first_name="Чужд")
        squat = User.objects.get(email=self.EMAIL)
        squat_login = self.login(password=NEW_PASSWORD).data
        old_joined = timezone.now() - timedelta(days=6)
        User.objects.filter(pk=squat.pk).update(
            date_joined=old_joined, phone="0888 000 000", country="BG", language="en"
        )
        django_mail.outbox.clear()

        # После Мария се регистрира сама — със своята парола и като личен профил.
        response = self.register(first_name="Мария")
        self.assertEqual(response.status_code, 201)
        user = User.objects.get()  # все същият един профил
        self.assertEqual(user.pk, squat.pk)
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual((user.account_kind, user.role), ("personal", "couple"))
        # От първата регистрация не остава нищо, и неподаденото е празно.
        self.assertEqual(
            (user.first_name, user.last_name, user.phone, user.country, user.language),
            ("Мария", "", "", "", ""),
        )
        self.assertFalse(user.email_verified)
        self.assertEqual(user.privacy_version, settings.PRIVACY_VERSION)
        self.assertGreater(user.terms_accepted_at, old_joined)
        # Срокът за потвърждаване тече от новата регистрация.
        self.assertGreater(user.date_joined, old_joined + timedelta(days=5))

        # С паролата на чуждия човек вече не се влиза, а отвореният му вход спира.
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 401)
        self.assertEqual(self.refresh(squat_login["refresh"]).status_code, 401)
        self.use(squat_login["access"])
        self.assertEqual(self.client.get(ME).status_code, 401)
        self.client.credentials()
        self.assertEqual(self.login().status_code, 200)

        # Мария получава писмото и потвърждава със своята парола.
        (letter,) = self.letters_to(self.EMAIL)
        confirmed = self.client.post(
            VERIFY, {"token": token_in(letter), "password": PASSWORD}, format="json"
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        self.assertEqual(user.account_kind, "personal")
        # След потвърждаването профилът вече не се заменя от никого.
        self.register(password=NEW_PASSWORD, account_kind="business")
        user.refresh_from_db()
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(user.account_kind, "personal")

    def test_stranger_cannot_get_a_confirmed_account_with_someone_elses_email(self):
        # Мария се регистрира; преди да потвърди, чужд човек записва същия
        # имейл със своя парола (и така заменя нейната регистрация).
        self.register()
        hers = token_in(self.letters_to(self.EMAIL)[0])
        self.register(password=NEW_PASSWORD)
        his = token_in(self.letters_to(self.EMAIL)[1])
        user = User.objects.get()
        # Писмата стигат само до Мария. Каквато и връзка да отвори, с нейната
        # парола профилът с чуждата парола не се потвърждава…
        for token in (hers, his):
            response = self.client.post(
                VERIFY, {"token": token, "password": PASSWORD}, format="json"
            )
            self.assertEqual(response.status_code, 400)
            self.assertEqual(list(response.data), ["password"])
            self.assertEqual(response.data["password"][0].code, "wrong_password")
        user.refresh_from_db()
        self.assertFalse(user.email_verified)
        # …а чуждият човек няма връзката. Тя сама, без парола, не върши нищо.
        self.assertEqual(self.client.post(VERIFY, {"token": his}, format="json").status_code, 400)
        user.refresh_from_db()
        self.assertFalse(user.email_verified)
        # Мария се регистрира пак и потвърждава: профилът е неин.
        self.register()
        latest = token_in(self.letters_to(self.EMAIL)[2])
        response = self.client.post(VERIFY, {"token": latest, "password": PASSWORD}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 401)
        self.assertEqual(self.login().status_code, 200)

    def test_registration_does_not_take_over_a_staff_account(self):
        boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.assertEqual(
            self.register(email="boss@example.com", password=NEW_PASSWORD).status_code, 201
        )
        boss.refresh_from_db()
        self.assertTrue(boss.check_password(PASSWORD))
        self.assertTrue(boss.is_staff and boss.is_superuser)
        self.assertEqual(self.login("boss@example.com", NEW_PASSWORD).status_code, 401)

        # И човек от екипа, който се е регистрирал сам и още не е потвърдил имейла.
        for rights in ({"is_staff": True}, {"is_superuser": True}):
            with self.subTest(rights=rights):
                email = f"ekip-{len(rights)}-{next(iter(rights))}@example.com"
                member = make_user(
                    email,
                    verified=False,
                    password=PASSWORD,
                    terms_accepted_at=timezone.now(),
                    **rights,
                )
                self.register(email=email, password=NEW_PASSWORD, account_kind="business")
                member.refresh_from_db()
                self.assertTrue(member.check_password(PASSWORD))
                self.assertEqual(member.account_kind, "personal")
                self.assertTrue(member.is_staff or member.is_superuser)

    def test_taken_email_gets_a_letter_only_while_it_waits_for_confirmation(self):
        make_user("zaet@example.com")
        make_user("chaka@example.com", verified=False)
        make_user("spryan@example.com", verified=False, is_active=False)
        owner = make_user("s-svatba@example.com", verified=False)
        Wedding.objects.create(owner=owner, title="Наша")
        for email in (
            "zaet@example.com",
            "chaka@example.com",
            "spryan@example.com",
            "s-svatba@example.com",
        ):
            self.register(email=email)
        self.assertEqual(self.letters_to("zaet@example.com"), [])
        self.assertEqual(self.letters_to("spryan@example.com"), [])
        for waiting in ("chaka@example.com", "s-svatba@example.com"):
            again = self.letters_to(waiting)
            self.assertEqual(len(again), 1)
            self.assertIn("/verify-email?token=", again[0].body)

    def test_registration_answers_the_same_when_the_letter_cannot_be_sent(self):
        with mock.patch.object(services.mail, "send", return_value=False):
            response = self.register()
        self.assertEqual(response.status_code, 201)
        self.assertTrue(User.objects.filter(email=self.EMAIL).exists())

    def test_register_login_and_read_own_profile(self):
        response = self.register(email="Zala@Example.com", account_kind="business", role="venue")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["email"], "zala@example.com")
        self.assertNotIn("password", response.data)

        response = self.login("ZALA@example.com")
        self.assertEqual(response.status_code, 200, response.data)
        self.use(response.data["access"])

        response = self.client.get(ME)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["user"]["email"], "zala@example.com")
        self.assertIs(response.data["user"]["email_verified"], False)


# --- Потвърждаване на имейла -------------------------------------------------


class VerifyEmailTests(AuthTestCase):
    def setUp(self):
        self.register()
        self.user = User.objects.get(email=self.EMAIL)
        self.token = token_in(django_mail.outbox[0])

    def verify(self, token, password=PASSWORD):
        return self.client.post(VERIFY, {"token": token, "password": password}, format="json")

    def assert_refused(self, token):
        response = self.verify(token)
        self.assertEqual(response.status_code, 400)
        # Отказът е заради връзката; за паролата не се казва нищо.
        self.assertEqual(list(response.data), ["token"])
        self.user.refresh_from_db()
        self.assertFalse(self.user.email_verified)

    def assert_not_confirmed(self, user=None):
        user = user or self.user
        user.refresh_from_db()
        self.assertFalse(user.email_verified)

    def test_link_from_the_letter_confirms_the_email(self):
        response = self.verify(self.token)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(response.data), {"detail"})
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_verified)

    def test_opening_the_link_twice_is_harmless(self):
        self.assertEqual(self.verify(self.token).status_code, 200)
        first = User.objects.get(pk=self.user.pk).email_verified_at
        self.assertEqual(self.verify(self.token).status_code, 200)
        self.assertEqual(User.objects.get(pk=self.user.pk).email_verified_at, first)

    def test_tampered_link_is_refused(self):
        self.assert_refused(tampered(self.token))
        payload, stamp, signature = self.token.split(":")
        self.assert_refused(f"{payload}:{stamp}:{'x' * len(signature)}")
        self.assert_refused(f"{payload[:-2]}AA:{stamp}:{signature}")
        for junk in ("", "abc", "a:b:c", "x" * 600, str(self.user.pk)):
            with self.subTest(junk=junk[:10]):
                self.assert_refused(junk)

    # --- Връзката сама не стига: иска се и паролата на профила ---

    def test_link_alone_without_the_password_confirms_nothing(self):
        response = self.client.post(VERIFY, {"token": self.token}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.data), ["password"])
        self.assert_not_confirmed()
        for empty in ("", None):
            with self.subTest(password=empty):
                self.assertEqual(self.verify(self.token, empty).status_code, 400)
                self.assert_not_confirmed()

    def test_wrong_password_confirms_nothing(self):
        response = self.verify(self.token, NEW_PASSWORD)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.data), ["password"])
        self.assertEqual(response.data["password"][0].code, "wrong_password")
        self.assert_not_confirmed()
        # Паролата се сравнява буква по буква, и с интервалите.
        for near in (PASSWORD.lower(), PASSWORD + " ", " " + PASSWORD):
            with self.subTest(password=near):
                self.assertEqual(self.verify(self.token, near).status_code, 400)
                self.assert_not_confirmed()
        # След грешните опити вярната парола пак потвърждава.
        self.assertEqual(self.verify(self.token).status_code, 200)

    def test_bad_link_is_reported_before_anything_about_the_password(self):
        # На чужд човек с подправена връзка не се казва позната ли е паролата.
        for password in (PASSWORD, NEW_PASSWORD):
            response = self.verify(tampered(self.token), password)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(list(response.data), ["token"])

    def test_account_without_a_password_is_not_confirmed_by_the_link(self):
        nobody = make_user("bez-parola@example.com", verified=False)
        self.assertFalse(nobody.has_usable_password())
        token = make_token(nobody, VERIFY_EMAIL)
        for password in ("", PASSWORD, "!"):
            with self.subTest(password=password):
                self.assertEqual(self.verify(token, password).status_code, 400)
                self.assert_not_confirmed(nobody)

    def test_attempts_to_confirm_are_counted_like_logins(self):
        cache.clear()
        self.addCleanup(cache.clear)
        patcher = mock.patch.dict(ScopedRateThrottle.THROTTLE_RATES, {"auth_token": "3/min"})
        patcher.start()
        self.addCleanup(patcher.stop)
        for attempt in range(3):
            self.assertEqual(self.verify(self.token, NEW_PASSWORD).status_code, 400, attempt)
        self.assertEqual(self.verify(self.token).status_code, 429)
        self.assert_not_confirmed()

    # --- Подправена връзка ---

    def forged(self, token, payload: dict) -> str:
        """Същият ключ с друго съдържание — времето и подписът остават."""
        _, stamp, signature = token.split(":")
        content = json.dumps(payload, separators=(",", ":")).encode()
        return f"{signing.b64_encode(content).decode()}:{stamp}:{signature}"

    def test_link_for_another_account_cannot_be_forged_from_ones_own(self):
        other = make_user("drug@example.com", verified=False, password=PASSWORD)
        mine = make_token(self.user, VERIFY_EMAIL)
        content = signing.loads(mine, salt="accounts.tokens.verify-email")
        self.assertEqual(content["u"], self.user.pk)

        # Собственият ключ с номера на другия профил вътре, със същия подпис.
        swapped = self.forged(mine, content | {"u": other.pk})
        self.assertNotEqual(swapped, mine)
        with self.assertRaises(BadToken):
            read_token(swapped, VERIFY_EMAIL)
        self.assertEqual(self.verify(swapped).status_code, 400)
        self.assert_not_confirmed(other)

        # Ключ с истински подпис, но с номера на другия профил и със своя
        # отпечатък вътре: отказва се, защото отпечатъкът е вързан за профила
        # и за имейла му. Ако някой махне тази проверка, пробата пада.
        signed = signing.dumps(content | {"u": other.pk}, salt="accounts.tokens.verify-email")
        with self.assertRaises(BadToken):
            read_token(signed, VERIFY_EMAIL)
        response = self.verify(signed)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.data), ["token"])
        self.assert_not_confirmed(other)

        # Истинските ключове работят — всеки само за своя профил.
        self.assertEqual(read_token(mine, VERIFY_EMAIL), self.user)
        self.assertEqual(read_token(make_token(other, VERIFY_EMAIL), VERIFY_EMAIL), other)
        self.assert_not_confirmed()

    def test_expired_link_is_refused(self):
        hours = Setting.objects.get(key="verify_email_link_hours").value_int
        with hours_later(hours - 1):
            self.assertEqual(read_token(self.token, VERIFY_EMAIL), self.user)
        with hours_later(hours + 1):
            self.assert_refused(self.token)

    def test_lifetime_of_the_link_comes_from_the_settings(self):
        set_number("verify_email_link_hours", 1)
        with hours_later(2):
            self.assert_refused(self.token)
        set_number("verify_email_link_hours", 100)
        with hours_later(99):
            self.assertEqual(self.verify(self.token).status_code, 200)

    def test_without_a_number_in_the_settings_no_link_is_accepted(self):
        Setting.objects.filter(key="verify_email_link_hours").delete()
        self.assert_refused(self.token)
        set_number("verify_email_link_hours", 0)
        self.assert_refused(self.token)

    def test_link_for_a_new_password_does_not_confirm_the_email(self):
        self.assert_refused(make_token(self.user, RESET_PASSWORD))

    def test_link_of_a_stopped_or_deleted_account_is_refused(self):
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        self.assert_refused(self.token)
        self.user.delete()
        self.assertEqual(self.verify(self.token).status_code, 400)

    def test_link_stops_working_when_the_account_gets_another_email(self):
        User.objects.filter(pk=self.user.pk).update(email="drug@example.com")
        self.assert_refused(self.token)

    def test_link_does_not_log_anyone_in(self):
        response = self.verify(self.token)
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)

    def test_from_registration_to_the_first_wedding(self):
        self.use(self.login().data["access"])
        wedding = {"title": "Мария и Иван"}
        refused = self.client.post("/api/weddings/", wedding, format="json")
        self.assertEqual(refused.status_code, 403)
        self.assertEqual(refused.data["code"], "email_not_verified")
        self.assertEqual(self.verify(self.token).status_code, 200)
        created = self.client.post("/api/weddings/", wedding, format="json")
        self.assertEqual(created.status_code, 201)


class ResendVerificationTests(AuthTestCase):
    def resend(self, email):
        return self.client.post(RESEND, {"email": email}, format="json")

    def test_account_that_waits_gets_the_letter_again(self):
        user = make_user(self.EMAIL, verified=False)
        response = self.resend(" MARIA@example.com ")
        self.assertEqual(response.status_code, 200)
        letter = self.letters_to(self.EMAIL)[0]
        self.assertEqual(read_token(token_in(letter), VERIFY_EMAIL), user)

    def test_answer_is_the_same_for_known_and_unknown_emails(self):
        make_user("chaka@example.com", verified=False)
        make_user("gotov@example.com")
        make_user("spryan@example.com", verified=False, is_active=False)
        answers = [
            self.resend(email)
            for email in (
                "chaka@example.com",
                "gotov@example.com",
                "spryan@example.com",
                "nyama@example.com",
            )
        ]
        self.assertEqual({answer.status_code for answer in answers}, {200})
        self.assertEqual(len({answer.content for answer in answers}), 1)
        # Писмо получава само профилът, който наистина чака потвърждение.
        self.assertEqual([letter.to for letter in django_mail.outbox], [["chaka@example.com"]])

    def test_wrong_address_is_a_plain_mistake(self):
        self.assertEqual(self.resend("not-an-address").status_code, 400)
        self.assertEqual(self.client.post(RESEND, {}, format="json").status_code, 400)


# --- Нова парола --------------------------------------------------------------


class PasswordResetTests(AuthTestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = make_user(cls.EMAIL, password=PASSWORD)

    def ask(self, email):
        return self.client.post(RESET, {"email": email}, format="json")

    def confirm(self, token, password=NEW_PASSWORD):
        data = {"token": token, "password": password}
        return self.client.post(RESET_CONFIRM, data, format="json")

    def asked_token(self):
        self.assertEqual(self.ask(self.EMAIL).status_code, 200)
        return token_in(self.letters_to(self.EMAIL)[-1])

    def assert_password_unchanged(self):
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(PASSWORD))

    def test_answer_is_the_same_for_known_and_unknown_emails(self):
        make_user("spryan@example.com", is_active=False, password=PASSWORD)
        make_user("bez-parola@example.com")  # без парола — не може и да си я смени
        answers = [
            self.ask(email)
            for email in (
                self.EMAIL,
                "nyama@example.com",
                "spryan@example.com",
                "bez-parola@example.com",
            )
        ]
        self.assertEqual({answer.status_code for answer in answers}, {200})
        self.assertEqual(len({answer.content for answer in answers}), 1)
        self.assertEqual([letter.to for letter in django_mail.outbox], [[self.EMAIL]])
        log = EmailLog.objects.get()
        self.assertEqual((log.template_key, log.recipient), ("reset_password", self.EMAIL))

    def test_letter_leads_to_the_page_for_a_new_password(self):
        self.ask("MARIA@example.com")
        link = link_in(django_mail.outbox[0])
        self.assertTrue(link.startswith(f"{settings.FRONTEND_URL}/reset-password?token="))

    def test_link_sets_the_new_password(self):
        response = self.confirm(self.asked_token())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(response.data), {"detail"})
        self.assertEqual(self.login(password=PASSWORD).status_code, 401)
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 200)

    def test_link_works_only_once(self):
        token = self.asked_token()
        self.assertEqual(self.confirm(token).status_code, 200)
        again = self.confirm(token, "Treta-parola-2028")
        self.assertEqual(again.status_code, 400)
        self.assertIn("token", again.data)
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 200)

    def test_older_link_dies_when_a_newer_one_is_used(self):
        older, newer = self.asked_token(), self.asked_token()
        self.assertEqual(self.confirm(newer).status_code, 200)
        self.assertEqual(self.confirm(older, "Treta-parola-2028").status_code, 400)

    def test_tampered_link_is_refused(self):
        token = self.asked_token()
        payload, stamp, signature = token.split(":")
        for bad in (tampered(token), f"{payload}:{stamp}:", "abc", "", f"x{token}"):
            with self.subTest(bad=bad[:12]):
                response = self.confirm(bad)
                self.assertEqual(response.status_code, 400)
                self.assertIn("token", response.data)
        self.assert_password_unchanged()

    def test_expired_link_is_refused(self):
        token = self.asked_token()
        hours = Setting.objects.get(key="password_reset_link_hours").value_int
        with hours_later(hours + 1):
            self.assertEqual(self.confirm(token).status_code, 400)
        self.assert_password_unchanged()
        with hours_later(hours - 1):
            self.assertEqual(self.confirm(token).status_code, 200)

    def test_lifetime_of_the_link_comes_from_the_settings(self):
        token = self.asked_token()
        set_number("password_reset_link_hours", 1)
        with hours_later(1.5):
            self.assertEqual(self.confirm(token).status_code, 400)
        set_number("password_reset_link_hours", 30)
        with hours_later(29):
            self.assertEqual(self.confirm(token).status_code, 200)

    def test_link_for_confirming_the_email_does_not_change_the_password(self):
        response = self.confirm(make_token(self.user, VERIFY_EMAIL))
        self.assertEqual(response.status_code, 400)
        self.assert_password_unchanged()

    def test_link_of_another_person_changes_only_their_password(self):
        other = make_user("drug@example.com", password=PASSWORD)
        self.assertEqual(self.confirm(make_token(other, RESET_PASSWORD)).status_code, 200)
        self.assert_password_unchanged()
        other.refresh_from_db()
        self.assertTrue(other.check_password(NEW_PASSWORD))

    def test_weak_new_password_is_refused_and_the_link_stays_good(self):
        token = self.asked_token()
        for weak in ("12345678", "maria@example.com", ""):
            with self.subTest(weak=weak):
                response = self.confirm(token, weak)
                self.assertEqual(response.status_code, 400)
                self.assertIn("password", response.data)
        self.assert_password_unchanged()
        self.assertEqual(self.confirm(token).status_code, 200)

    def test_bad_link_is_reported_before_anything_about_the_password(self):
        response = self.confirm("abc", "12345678")
        self.assertEqual(set(response.data), {"token"})

    def test_new_password_through_the_letter_also_confirms_the_email(self):
        waiting = make_user("chaka@example.com", verified=False, password=PASSWORD)
        self.assertEqual(self.confirm(make_token(waiting, RESET_PASSWORD)).status_code, 200)
        waiting.refresh_from_db()
        self.assertTrue(waiting.email_verified)
        # На вече потвърден профил датата не се пипа.
        before = self.user.email_verified_at
        self.confirm(self.asked_token())
        self.user.refresh_from_db()
        self.assertEqual(self.user.email_verified_at, before)

    def test_new_password_ends_every_open_login(self):
        tokens = self.login().data
        other_device = self.login().data
        self.assertEqual(self.confirm(self.asked_token()).status_code, 200)
        for device in (tokens, other_device):
            self.assertEqual(self.refresh(device["refresh"]).status_code, 401)
            self.use(device["access"])
            self.assertEqual(self.client.get(ME).status_code, 401)


# --- Писмата тръгват след заявката ------------------------------------------------


class LettersOutsideTheRequestTests(AuthTestCase):
    """Както е на сървъра: писмото тръгва след заявката и тя не го чака.

    Така времето за отговор е едно и също, има ли профил с този имейл или не.
    """

    @classmethod
    def setUpTestData(cls):
        cls.confirmed = make_user("zaet@example.com", password=PASSWORD)
        cls.waiting = make_user("chaka@example.com", verified=False, password=PASSWORD)

    def setUp(self):
        switched = override_settings(MAIL_IN_BACKGROUND=True)
        switched.enable()
        self.addCleanup(switched.disable)
        # Заявката само предава писмото нататък; нишката тук не се пуска.
        self.started = self.enterContext(mock.patch.object(core_mail, "_start"))
        # Ако заявката сама прати писмо, пробата пада.
        waited = AssertionError("the request waited for the letter")
        self.sent = self.enterContext(mock.patch.object(core_mail, "send", side_effect=waited))

    def ask(self, url, **data):
        """Отговорът и писмата, оставени за след заявката."""
        with self.captureOnCommitCallbacks() as left_for_later:
            response = self.client.post(url, data, format="json")
        self.sent.assert_not_called()
        self.started.assert_not_called()
        return response, left_for_later

    def new_account(self, email):
        return {
            "email": email,
            "password": NEW_PASSWORD,
            "account_kind": "personal",
            "accept_terms": True,
        }

    def test_no_request_sends_a_letter_itself(self):
        cases = [
            # (адрес, данни, отговор, писмо след заявката)
            (REGISTER, self.new_account("nov@example.com"), 201, "verify_email"),
            (REGISTER, self.new_account("chaka@example.com"), 201, "verify_email"),
            (REGISTER, self.new_account("zaet@example.com"), 201, None),
            (RESEND, {"email": "chaka@example.com"}, 200, "verify_email"),
            (RESEND, {"email": "zaet@example.com"}, 200, None),
            (RESEND, {"email": "nyama@example.com"}, 200, None),
            (RESET, {"email": "zaet@example.com"}, 200, "reset_password"),
            (RESET, {"email": "nyama@example.com"}, 200, None),
        ]
        for url, data, status, letter in cases:
            with self.subTest(url=url, email=data["email"]):
                response, left_for_later = self.ask(url, **data)
                self.assertEqual(response.status_code, status)
                self.assertEqual(len(left_for_later), 1 if letter else 0)
                # Нищо не е пратено и нищо не е записано в дневника на писмата.
                self.assertEqual(django_mail.outbox, [])
                self.assertFalse(EmailLog.objects.exists())
                if letter:
                    left_for_later[0]()
                    (template, to, context, _language), _ = self.started.call_args
                    self.assertEqual((template, to), (letter, data["email"]))
                    self.assertIn("token=", context["url"])
                    self.started.reset_mock()

    def test_letter_left_for_later_is_the_one_that_arrives(self):
        _response, left_for_later = self.ask(RESET, email="zaet@example.com")
        self.sent.side_effect = None
        self.sent.return_value = True
        for start_thread in left_for_later:
            start_thread()
        (template, to, context, language), _ = self.started.call_args
        # Нишката вика същото пращане, с което писмата тръгват и в пробите.
        with mock.patch.object(core_mail.connections, "close_all"):
            core_mail._send_and_close(template, to, context, language)
        self.sent.assert_called_once_with(template, to, context, language=language)

    def test_answers_are_the_same_whether_a_letter_follows_or_not(self):
        with_letter, _ = self.ask(RESET, email="zaet@example.com")
        without, _ = self.ask(RESET, email="nyama@example.com")
        self.assertEqual(with_letter.content, without.content)
        new, _ = self.ask(REGISTER, **self.new_account("nov@example.com"))
        taken, _ = self.ask(REGISTER, **self.new_account("zaet@example.com"))
        self.assertEqual(new.data["detail"], taken.data["detail"])


# --- Вход, подновяване, изход отвсякъде -----------------------------------------


class LoginProtectionTests(AuthTestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = make_user(cls.EMAIL, password=PASSWORD)
        cls.other = make_user("drug@example.com", password=PASSWORD)

    def test_login_gives_a_short_and_a_long_key(self):
        response = self.login("MARIA@example.com")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"access", "refresh"})
        self.use(response.data["access"])
        self.assertEqual(self.client.get(ME).status_code, 200)

    def test_wrong_password_and_unknown_email_get_the_same_answer(self):
        wrong = self.login(password="greshna-parola")
        unknown = self.login("nyama@example.com")
        self.assertEqual((wrong.status_code, unknown.status_code), (401, 401))
        self.assertEqual(wrong.content, unknown.content)

    def test_unverified_account_logs_in_to_look_around(self):
        make_user("nov@example.com", verified=False, password=PASSWORD)
        self.assertEqual(self.login("nov@example.com").status_code, 200)

    def test_refresh_gives_a_new_long_key_and_the_old_one_stops_working(self):
        first = self.login().data["refresh"]
        renewed = self.refresh(first)
        self.assertEqual(renewed.status_code, 200)
        self.assertEqual(set(renewed.data), {"access", "refresh"})
        second = renewed.data["refresh"]
        self.assertNotEqual(first, second)

        # Старият ключ е отказан — и за този, който го е откраднал.
        self.assertEqual(self.refresh(first).status_code, 401)
        self.assertEqual(self.refresh(first).status_code, 401)
        # Новият работи, и то също само веднъж.
        self.assertEqual(self.refresh(second).status_code, 200)
        self.assertEqual(self.refresh(second).status_code, 401)

    def test_short_key_from_a_refresh_opens_the_profile(self):
        renewed = self.refresh(self.login().data["refresh"])
        self.use(renewed.data["access"])
        self.assertEqual(self.client.get(ME).data["user"]["email"], self.EMAIL)

    def test_short_key_cannot_be_used_as_a_long_one(self):
        tokens = self.login().data
        self.assertEqual(self.refresh(tokens["access"]).status_code, 401)
        self.assertEqual(self.refresh("abc").status_code, 401)
        self.use(tokens["refresh"])
        self.assertEqual(self.client.get(ME).status_code, 401)

    def test_changing_the_password_ends_every_open_login(self):
        tokens = self.login().data
        renewed = self.refresh(self.login().data["refresh"]).data
        theirs = self.login("drug@example.com").data

        user = User.objects.get(pk=self.user.pk)
        user.set_password(NEW_PASSWORD)
        user.save()

        # Дългите ключове — и първият, и вече подновеният — не важат.
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)
        self.assertEqual(self.refresh(renewed["refresh"]).status_code, 401)
        # Късите спират веднага, не след половин час.
        for access in (tokens["access"], renewed["access"]):
            self.use(access)
            self.assertEqual(self.client.get(ME).status_code, 401)
        # Другите хора не усещат нищо.
        self.assertEqual(self.refresh(theirs["refresh"]).status_code, 200)
        # С новата парола се влиза наново.
        self.client.credentials()
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 200)

    def test_password_changed_from_the_admin_ends_every_open_login_too(self):
        tokens = self.login().data
        boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.client.force_login(boss)
        response = self.client.post(
            f"/admin/accounts/user/{self.user.pk}/password/",
            {"password1": NEW_PASSWORD, "password2": NEW_PASSWORD, "usable_password": "true"},
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.client.logout()
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 200)

    def test_taking_the_password_away_ends_every_open_login(self):
        tokens = self.login().data
        user = User.objects.get(pk=self.user.pk)
        user.set_unusable_password()
        user.save()
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)

    def test_stopping_the_account_ends_every_open_login_for_good(self):
        tokens = self.login().data
        user = User.objects.get(pk=self.user.pk)
        user.is_active = False
        user.save()
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)
        self.use(tokens["access"])
        self.assertEqual(self.client.get(ME).status_code, 401)
        self.client.credentials()
        self.assertEqual(self.login().status_code, 401)
        # И да бъде пуснат пак, старите ключове не се връщат.
        user.is_active = True
        user.save()
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)
        self.assertEqual(self.login().status_code, 200)

    def test_editing_the_profile_does_not_log_anyone_out(self):
        tokens = self.login().data
        self.use(tokens["access"])
        edited = self.client.patch(ME, {"first_name": "Мария"}, format="json")
        self.assertEqual(edited.status_code, 200)
        user = User.objects.get(pk=self.user.pk)
        user.last_name = "Петрова"
        user.save()
        user.mark_email_verified()
        self.assertEqual(self.client.get(ME).status_code, 200)
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 200)

    def test_logout_all_refuses_every_long_key_of_the_person(self):
        phone = self.login().data
        laptop = self.refresh(self.login().data["refresh"]).data
        theirs = self.login("drug@example.com").data

        self.use(phone["access"])
        response = self.client.post(LOGOUT_ALL)
        self.assertEqual(response.status_code, 204)
        self.client.credentials()

        self.assertEqual(self.refresh(phone["refresh"]).status_code, 401)
        self.assertEqual(self.refresh(laptop["refresh"]).status_code, 401)
        self.assertEqual(self.refresh(theirs["refresh"]).status_code, 200)
        # След това се влиза наново с паролата.
        again = self.login().data
        self.assertEqual(self.refresh(again["refresh"]).status_code, 200)

    def test_logout_all_twice_is_harmless(self):
        self.use(self.login().data["access"])
        self.assertEqual(self.client.post(LOGOUT_ALL).status_code, 204)
        self.assertEqual(self.client.post(LOGOUT_ALL).status_code, 204)
        issued = OutstandingToken.objects.filter(user=self.user).count()
        refused = BlacklistedToken.objects.filter(token__user=self.user).count()
        self.assertEqual((issued, refused), (1, 1))

    def test_logout_all_needs_login_and_only_post(self):
        tokens = self.login().data
        self.assertEqual(self.client.post(LOGOUT_ALL).status_code, 401)
        # Самият дълъг ключ не е достатъчен, за да изхвърли човека отвсякъде.
        self.assertEqual(
            self.client.post(LOGOUT_ALL, {"refresh": tokens["refresh"]}, format="json").status_code,
            401,
        )
        self.use(tokens["access"])
        self.assertEqual(self.client.get(LOGOUT_ALL).status_code, 405)
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 200)

    def test_long_key_of_a_deleted_account_is_just_an_invalid_key(self):
        gone = make_user("nov@example.com", password=PASSWORD)
        tokens = self.login("nov@example.com").data
        gone.delete()
        self.assertEqual(self.refresh(tokens["refresh"]).status_code, 401)
        self.use(tokens["access"])
        self.assertEqual(self.client.get(ME).status_code, 401)


class ThrottleTests(AuthTestCase):
    """Броените опити. В пробите броенето е изключено; тук се включва нарочно."""

    @classmethod
    def setUpTestData(cls):
        cls.user = make_user(cls.EMAIL, password=PASSWORD)

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def limit(self, **rates):
        patcher = mock.patch.dict(ScopedRateThrottle.THROTTLE_RATES, rates)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_ordinary_tests_are_not_throttled(self):
        rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        self.assertIsNone(rates["auth_token"])
        self.assertIsNone(rates["auth_register"])
        for attempt in range(30):
            self.assertEqual(self.login(password="greshna-parola").status_code, 401, attempt)
            self.assertEqual(self.client.post(RESET, {"email": "x@example.com"}).status_code, 200)

    def test_login_attempts_are_counted_and_then_answered_with_429(self):
        self.limit(auth_token="3/min")
        for attempt in range(3):
            self.assertEqual(self.login(password="greshna-parola").status_code, 401, attempt)
        blocked = self.login(password="greshna-parola")
        self.assertEqual(blocked.status_code, 429)
        self.assertTrue(blocked.headers["Retry-After"].isdigit())
        # Докато трае спирането, и вярната парола не минава.
        self.assertEqual(self.login().status_code, 429)
        # Броячът за входа е отделен от този за регистрацията.
        self.assertEqual(self.register(email="nov@example.com").status_code, 201)

    def test_registration_reset_and_resend_share_one_counter(self):
        self.limit(auth_register="3/hour")
        self.assertEqual(self.register(email="nov@example.com").status_code, 201)
        self.assertEqual(self.client.post(RESET, {"email": self.EMAIL}).status_code, 200)
        self.assertEqual(self.client.post(RESEND, {"email": self.EMAIL}).status_code, 200)
        letters = len(django_mail.outbox)

        for url, data in (
            (REGISTER, {"email": "oshte@example.com", "password": PASSWORD, "accept_terms": True}),
            (RESET, {"email": self.EMAIL}),
            (RESEND, {"email": "nov@example.com"}),
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.post(url, data, format="json").status_code, 429)
        # Спрените опити не правят профили и не пращат писма.
        self.assertFalse(User.objects.filter(email="oshte@example.com").exists())
        self.assertEqual(len(django_mail.outbox), letters)
        # Входът има свой брояч и не е засегнат.
        self.assertEqual(self.login().status_code, 200)

    def test_real_rates_are_written_in_the_settings(self):
        # При пробите са изключени, затова тук се гледа самият файл с настройките.
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        for scope in ("auth_token", "auth_register"):
            self.assertRegex(source, rf'"{scope}": None if TESTING else "\d+/(min|hour|day)"')

    # --- Кой е посетителят: адресът не се взима от това, което сам е написал ---

    PROXY = "203.0.113.7"  # истинският адрес, добавен от посредника на хостинга

    def login_from(self, forwarded, password="greshna-parola"):
        data = {"email": self.EMAIL, "password": password}
        return self.client.post(TOKEN, data, format="json", HTTP_X_FORWARDED_FOR=forwarded)

    def test_made_up_address_in_the_header_does_not_switch_the_login_limit_off(self):
        self.limit(auth_token="3/min")
        # Всяка заявка идва с нов измислен адрес отпред; истинският е накрая.
        statuses = [
            self.login_from(f"1.2.3.{number}, {self.PROXY}").status_code for number in range(8)
        ]
        self.assertEqual(statuses, [401, 401, 401, 429, 429, 429, 429, 429])
        # И вярната парола не минава, докато трае спирането.
        self.assertEqual(self.login_from(f"9.9.9.9, {self.PROXY}", PASSWORD).status_code, 429)
        # Няколко измислени адреса един след друг също не помагат.
        self.assertEqual(self.login_from(f"7.7.7.7, 8.8.8.8, {self.PROXY}").status_code, 429)

    def test_made_up_address_does_not_switch_the_letters_limit_off(self):
        self.limit(auth_register="3/hour")
        answers = []
        for number in range(6):
            forwarded = f"1.2.3.{number}, {self.PROXY}"
            answers.append(
                self.client.post(
                    RESET, {"email": self.EMAIL}, format="json", HTTP_X_FORWARDED_FOR=forwarded
                ).status_code
            )
        self.assertEqual(answers, [200, 200, 200, 429, 429, 429])
        # Пощата на човека не е залята: само позволените писма са тръгнали.
        self.assertEqual(len(self.letters_to(self.EMAIL)), 3)
        blocked = self.client.post(
            REGISTER,
            {
                "email": "nov@example.com",
                "password": PASSWORD,
                "account_kind": "personal",
                "accept_terms": True,
            },
            format="json",
            HTTP_X_FORWARDED_FOR=f"5.5.5.5, {self.PROXY}",
        )
        self.assertEqual(blocked.status_code, 429)
        self.assertFalse(User.objects.filter(email="nov@example.com").exists())

    def test_each_real_visitor_has_their_own_counter(self):
        self.limit(auth_token="2/min")
        # Един и същ измислен адрес отпред, различни истински посетители.
        for visitor in ("203.0.113.7", "203.0.113.8"):
            statuses = [self.login_from(f"1.2.3.4, {visitor}").status_code for _ in range(3)]
            self.assertEqual(statuses, [401, 401, 429], visitor)

    def test_number_of_proxies_is_set_and_comes_from_the_environment(self):
        # Без това число DRF брои по целия ред X-Forwarded-For — тоест по
        # това, което посетителят сам е написал.
        self.assertEqual(settings.REST_FRAMEWORK["NUM_PROXIES"], settings.NUM_PROXIES)
        self.assertEqual(settings.NUM_PROXIES, 1)
        self.assertEqual(api_settings.NUM_PROXIES, 1)
        cases = {None: 1, "": 1, "  ": 1, "2": 2, " 3 ": 3, "0": 0, "-1": 1, "two": 1, "1.5": 1}
        for value, expected in cases.items():
            with self.subTest(value=value):
                env = {} if value is None else {"NUM_PROXIES": value}
                with mock.patch.dict(os.environ, env):
                    if value is None:
                        os.environ.pop("NUM_PROXIES", None)
                    self.assertEqual(env_int("NUM_PROXIES", 1), expected)


# --- „Кой съм аз“ ----------------------------------------------------------------


class FirmKindTests(AuthTestCase):
    """Точният вид фирма от регистрацията: само подсказка."""

    def firm(self, number: int, **sent):
        email = f"f{number}@example.com"
        return email, self.register(email=email, account_kind="business", **sent)

    def test_the_kind_is_stored_and_gives_the_general_hint(self):
        cases = [
            ("venue", "venue"),
            ("agency", "agency"),
            ("dj", "vendor"),
            ("singer", "vendor"),
            ("orchestra", "vendor"),
            ("photo", "vendor"),
            ("other", "vendor"),
        ]
        for number, (firm_kind, role) in enumerate(cases):
            with self.subTest(firm_kind=firm_kind):
                email, response = self.firm(number, firm_kind=firm_kind)
                self.assertEqual(response.status_code, 201, response.data)
                user = User.objects.get(email=email)
                self.assertEqual((user.firm_kind, user.role), (firm_kind, role))

    def test_the_kind_wins_over_the_general_hint(self):
        email, response = self.firm(1, firm_kind="dj", role="venue")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(User.objects.get(email=email).role, "vendor")

    def test_only_the_general_hint_still_works(self):
        for number, sent in enumerate(({"role": "vendor"}, {"role": "venue", "firm_kind": ""})):
            email, response = self.firm(number, **sent)
            self.assertEqual(response.status_code, 201, response.data)
            user = User.objects.get(email=email)
            self.assertEqual((user.firm_kind, user.role), ("", sent["role"]))

    def test_a_kind_that_is_not_offered_is_refused(self):
        CategoryPolicy.objects.filter(category="photo").update(is_open=False)
        # Отворен вид на изключен модул също не се предлага.
        set_number("module_on_muz", 0)
        for firm_kind in ("photo", "dj", "winery", "spaceship", "x" * 300):
            with self.subTest(firm_kind=firm_kind[:20]):
                _email, response = self.firm(1, firm_kind=firm_kind)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data, {"firm_kind": ["firm_kind_not_offered"]})
        self.assertFalse(User.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_a_personal_account_has_no_kind_of_firm(self):
        response = self.register(firm_kind="dj")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"firm_kind": ["firm_kind_business_only"]})
        self.assertFalse(User.objects.exists())

    def test_a_taken_email_gets_the_same_answer(self):
        make_user(self.EMAIL)
        free = self.register(email="free@example.com", account_kind="business", firm_kind="dj")
        taken = self.register(account_kind="business", firm_kind="dj")
        self.assertEqual(taken.status_code, free.status_code)
        self.assertEqual(taken.data, {**free.data, "email": self.EMAIL})
        self.assertEqual(User.objects.get(email=self.EMAIL).firm_kind, "")

    def test_a_new_registration_replaces_the_kind_of_an_unconfirmed_one(self):
        self.register(account_kind="business", firm_kind="dj")
        self.register(account_kind="personal")
        self.assertEqual(User.objects.get(email=self.EMAIL).firm_kind, "")

    def test_me_returns_the_hint_and_it_gives_no_rights(self):
        user = make_user(
            self.EMAIL, account_kind=AccountKind.PERSONAL, firm_kind="venue", verified=True
        )
        self.client.force_authenticate(user)
        shown = self.client.get(ME).data
        self.assertEqual(shown["user"]["firm_kind"], "venue")
        self.assertEqual(shown["businesses"], [])
        # Личен профил не вписва фирма, каквото и да пише в подсказката.
        city = City.objects.filter(is_active=True).first()
        data = {"name": "Зала", "category": "venue", "city": city.slug}
        response = self.client.post("/api/my/businesses/", data, format="json")
        self.assertEqual(response.status_code, 403, response.data)
        # И не се сменя през профила.
        self.client.patch(ME, {"firm_kind": "dj"}, format="json")
        user.refresh_from_db()
        self.assertEqual(user.firm_kind, "venue")


# Полетата на човека в „кой съм аз“.
USER_FIELDS = {
    "wedding_answers",
    "id",
    "email",
    "names",
    "is_staff",
    "email_verified",
    "account_kind",
    "role",
    "firm_kind",
    "phone",
    "country",
    "language",
    # Договорът със сайта (C2): пробният профил само гледа.
    "is_demo",
}


class MeTestCase(AuthTestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user(cls.EMAIL, first_name="Мария", last_name="Петрова")
        cls.partner = make_user("ivan@example.com")
        cls.venue_owner = make_user("zala@example.com", role=Role.VENUE)

    def me(self, user):
        self.client.force_authenticate(user)
        response = self.client.get(ME)
        self.assertEqual(response.status_code, 200, response.data)
        return response.json()

    def wedding_ahead(self, days=200, **extra):
        """Сватба на двойката след толкова дни (по българския часовник)."""
        today = timezone.now().astimezone(country_time_zone("BG")).date()
        extra.setdefault("title", "Мария и Иван")
        return Wedding.objects.create(
            owner=self.couple, date=today + timedelta(days=days), **extra
        )


class MeTests(MeTestCase):
    FREE_FEATURES = {
        "ai_hall_decor": {"mode": "off", "limit": 0, "used": None},
        "ai_tryon": {"mode": "off", "limit": 0, "used": None},
        "budget_detailed": {"mode": "off", "limit": 0, "used": None},
        "guest_details": {"mode": "full", "limit": 10, "used": 0},
        "helpers": {"mode": "off", "limit": 0, "used": 0},
        "invitations": {"mode": "full", "limit": 10, "used": 0},
        "seating": {"mode": "full", "limit": 2, "used": 0},
    }
    FREE_BUSINESS_FEATURES = {
        "ads_external": {"mode": "off", "limit": 0, "used": None},
        "ads_site": {"mode": "off", "limit": 0, "used": None},
        "client_manager": {"mode": "off", "limit": 0, "used": None},
        "industry_module": {"mode": "off", "limit": 0, "used": None},
        "shop_products": {"mode": "off", "limit": 0, "used": None},
    }

    def test_needs_login(self):
        self.assertEqual(self.client.get(ME).status_code, 401)
        self.assertEqual(self.client.patch(ME, {"first_name": "Ана"}).status_code, 401)

    def test_new_personal_account_has_no_weddings_and_no_businesses(self):
        self.assertEqual(
            self.me(self.couple),
            {
                "user": {
                    "id": self.couple.pk,
                    "email": "maria@example.com",
                    "names": {"first_name": "Мария", "last_name": "Петрова"},
                    "is_staff": False,
                    "email_verified": True,
                    "account_kind": "personal",
                    "role": "couple",
                    "firm_kind": "",
                    "phone": "",
                    "country": "",
                    "language": "",
                    "is_demo": False,
                    "wedding_answers": "",
                },
                "weddings": [],
                "businesses": [],
            },
        )

    def test_user_part_says_who_is_staff_and_whose_email_waits(self):
        waiting = make_user("nov@example.com", verified=False)
        boss = User.objects.create_superuser(email="boss@example.com")
        self.assertEqual(
            self.me(waiting)["user"],
            {
                "id": waiting.pk,
                "email": "nov@example.com",
                "names": {"first_name": "", "last_name": ""},
                "is_staff": False,
                "email_verified": False,
                "account_kind": "personal",
                "role": "couple",
                "firm_kind": "",
                "phone": "",
                "country": "",
                "language": "",
                "is_demo": False,
                "wedding_answers": "",
            },
        )
        shown = self.me(boss)["user"]
        self.assertIs(shown["is_staff"], True)
        self.assertEqual(set(shown), USER_FIELDS)
        self.assertEqual(shown["role"], "admin")

    def test_personal_account_with_a_free_wedding(self):
        wedding = self.wedding_ahead()
        # Дванайсет гости само по име: списъкът с имена е безплатен и не се брои.
        for number in range(12):
            Guest.objects.create(wedding=wedding, full_name=f"Гост {number}")
        # Трима с подробности — те се броят.
        Guest.objects.create(wedding=wedding, full_name="Ана", phone="0888 123 456")
        Guest.objects.create(wedding=wedding, full_name="Борис", email="boris@example.com")
        Guest.objects.create(wedding=wedding, full_name="Васил", dietary_note="без глутен")
        # Една покана за четирима е четирима гости с покана.
        family = Invitation.objects.create(wedding=wedding, recipient_name="Семейство Петрови")
        Guest.objects.filter(wedding=wedding, full_name__in=[f"Гост {n}" for n in range(4)]).update(
            invitation=family
        )
        WeddingMember.objects.create(wedding=wedding, user=self.partner, preset="partner")
        helper = make_user("kum@example.com")
        WeddingMember.objects.create(wedding=wedding, user=helper, preset=MemberPreset.KUM)

        shown = self.me(self.couple)
        self.assertEqual(shown["businesses"], [])
        self.assertEqual(
            shown["weddings"],
            [
                {
                    "id": wedding.pk,
                    "title": "Мария и Иван",
                    "date": wedding.date.isoformat(),
                    "my_role": "owner",
                    "rights": ALL_RIGHTS,
                    "plan": {"code": "wedding_free", "state": "none", "valid_until": None},
                    "features": {
                        **self.FREE_FEATURES,
                        "guest_details": {"mode": "full", "limit": 10, "used": 3},
                        "invitations": {"mode": "full", "limit": 10, "used": 4},
                        # Другият от двойката не се брои за помощник.
                        "helpers": {"mode": "off", "limit": 0, "used": 1},
                    },
                }
            ],
        )

    def test_personal_account_with_a_paid_wedding(self):
        wedding = self.wedding_ahead()
        Guest.objects.create(wedding=wedding, full_name="Ана", phone="0888 123 456")
        Guest.objects.create(wedding=wedding, full_name="Само име")
        switch_on("wedding_package", wedding=wedding)
        closes = package_cutoff(wedding.date, "BG", 1, 12)

        (shown,) = self.me(self.couple)["weddings"]
        plan = shown["plan"]
        self.assertEqual((plan["code"], plan["state"]), ("wedding_package", "active"))
        self.assertEqual(datetime.fromisoformat(plan["valid_until"]), closes)
        self.assertEqual(
            shown["features"],
            {
                "ai_hall_decor": {"mode": "full", "limit": 10, "used": None},
                "ai_tryon": {"mode": "full", "limit": 20, "used": None},
                "budget_detailed": {"mode": "full", "limit": None, "used": None},
                "guest_details": {"mode": "full", "limit": 300, "used": 1},
                "helpers": {"mode": "full", "limit": 5, "used": 0},
                "invitations": {"mode": "full", "limit": 300, "used": 0},
                "seating": {"mode": "full", "limit": None, "used": 0},
            },
        )
        self.assertEqual(shown["my_role"], "owner")

    def test_provisional_and_ended_packages_are_told_apart(self):
        wedding = self.wedding_ahead()
        package = switch_on(
            "wedding_package", wedding=wedding, status=EntitlementStatus.PROVISIONAL
        )
        self.assertEqual(self.me(self.couple)["weddings"][0]["plan"]["state"], "provisional")
        package.status = EntitlementStatus.ACTIVE
        package.save()
        self.assertEqual(self.me(self.couple)["weddings"][0]["plan"]["state"], "active")
        # Платен пакет, спрян преди сватбата: само за гледане, но не по-малко
        # от безплатния план.
        package.status = EntitlementStatus.ENDED
        package.save()
        (shown,) = self.me(self.couple)["weddings"]
        plan = shown["plan"]
        self.assertEqual((plan["code"], plan["state"]), ("wedding_package", "read_only"))
        self.assertEqual(shown["features"]["budget_detailed"]["mode"], "read")
        self.assertEqual(
            shown["features"]["guest_details"], {"mode": "full", "limit": 10, "used": 0}
        )

    def test_unpaid_provisional_that_was_stopped_is_shown_as_nothing_paid(self):
        wedding = self.wedding_ahead()
        package = switch_on(
            "wedding_package", wedding=wedding, status=EntitlementStatus.PROVISIONAL
        )
        for status in (EntitlementStatus.ENDED, EntitlementStatus.REFUNDED):
            with self.subTest(status=status):
                package.status = status
                package.save()
                (shown,) = self.me(self.couple)["weddings"]
                self.assertEqual(
                    shown["plan"], {"code": "wedding_free", "state": "none", "valid_until": None}
                )
                self.assertEqual(shown["features"], self.FREE_FEATURES)

    SHOWN_STATES = {"none", "provisional", "active", "read_only"}

    def test_plan_state_is_always_one_of_the_four_agreed_values(self):
        # Сватба, минала преди година: и пакетът, и времето за гледане са свършили.
        wedding = self.wedding_ahead(days=-365)
        package = switch_on(
            "wedding_package", wedding=wedding, starts_at=timezone.now() - timedelta(days=500)
        )
        access = access_for(wedding=wedding)
        self.assertEqual(access.state, "expired")  # вътре в платеното остава отделно положение
        (shown,) = self.me(self.couple)["weddings"]
        # За екраните това е „няма платено“; кодът казва кой пакет е свършил.
        self.assertEqual(
            shown["plan"], {"code": "wedding_package", "state": "none", "valid_until": None}
        )
        self.assertEqual(shown["features"]["guest_details"]["mode"], "off")

        # Всяко положение на записа, във всеки момент от живота на пакета.
        day = timedelta(days=1)
        for status in EntitlementStatus.values:
            for starts_ago, wedding_in in ((1, 200), (1, -1), (300, -200), (900, 200)):
                with self.subTest(status=status, starts_ago=starts_ago, wedding_in=wedding_in):
                    today = timezone.now().astimezone(country_time_zone("BG")).date()
                    Wedding.objects.filter(pk=wedding.pk).update(date=today + wedding_in * day)
                    package.status = status
                    package.starts_at = timezone.now() - starts_ago * day
                    package.covered_date = today + wedding_in * day
                    package.activated_at = (
                        package.starts_at if status in ("active", "ended", "refunded") else None
                    )
                    package.save()
                    (shown,) = self.me(self.couple)["weddings"]
                    self.assertIn(shown["plan"]["state"], self.SHOWN_STATES)

    def test_state_of_a_business_plan_is_one_of_the_agreed_values_too(self):
        venue = make_business(self.venue_owner, "Ресторант")
        for status in EntitlementStatus.values:
            switch_on("business_ads", business=venue, status=status)
            # Сгрешен запис: пакет за сватба, включен на фирма.
            switch_on("wedding_package", business=venue, status=status)
        (shown,) = self.me(self.venue_owner)["businesses"]
        states = {row["state"] for row in shown["entitlements"]}
        self.assertTrue(states)
        self.assertLessEqual(states, self.SHOWN_STATES)

    def test_partner_and_helpers_see_the_wedding_with_their_own_rights(self):
        wedding = self.wedding_ahead()
        WeddingMember.objects.create(wedding=wedding, user=self.partner, preset="partner")
        parent = make_user("mama@example.com")
        WeddingMember.objects.create(
            wedding=wedding, user=parent, preset=MemberPreset.PARENT, side=Side.BRIDE
        )
        viewer = make_user("gleda@example.com")
        WeddingMember.objects.create(wedding=wedding, user=viewer, preset=MemberPreset.VIEWER)

        expected = {
            self.partner: ("partner", ALL_RIGHTS),
            parent: ("helper", ["profile:read", "guests:read", "guests:write", "tasks:read"]),
            viewer: ("helper", ["profile:read", "tasks:read"]),
        }
        for user, (my_role, rights) in expected.items():
            with self.subTest(user=user.email):
                (shown,) = self.me(user)["weddings"]
                self.assertEqual(shown["id"], wedding.pk)
                self.assertEqual((shown["my_role"], shown["rights"]), (my_role, rights))
                self.assertEqual(shown["plan"]["code"], "wedding_free")

    def test_own_wedding_and_a_wedding_one_helps_with_are_both_listed(self):
        theirs = Wedding.objects.create(owner=self.partner, title="Тяхна")
        WeddingMember.objects.create(wedding=theirs, user=self.couple, preset=MemberPreset.KUM)
        mine = self.wedding_ahead()
        Guest.objects.create(wedding=theirs, full_name="Техен гост", phone="0888 123 456")
        shown = {wedding["id"]: wedding for wedding in self.me(self.couple)["weddings"]}
        self.assertEqual(set(shown), {mine.pk, theirs.pk})
        self.assertEqual(shown[mine.pk]["my_role"], "owner")
        self.assertEqual(shown[theirs.pk]["my_role"], "helper")
        # Броячите не се смесват между сватбите.
        self.assertEqual(shown[mine.pk]["features"]["guest_details"]["used"], 0)
        self.assertEqual(shown[theirs.pk]["features"]["guest_details"]["used"], 1)
        self.assertEqual(shown[theirs.pk]["date"], None)

    def test_business_account(self):
        venue = make_business(self.venue_owner, "Ресторант")
        hidden = make_business(self.venue_owner, "Втори ресторант", is_approved=False)
        starts = timezone.now() - timedelta(days=1)
        ends = timezone.now() + timedelta(days=30)
        switch_on("business_ads", business=venue, starts_at=starts, ends_at=ends)
        switch_on("business_shop", business=venue, starts_at=starts)
        switch_on("business_workplace", business=venue, status=EntitlementStatus.REQUESTED)

        shown = self.me(self.venue_owner)
        self.assertEqual(shown["weddings"], [])
        self.assertEqual(shown["user"]["email"], "zala@example.com")
        second, first = shown["businesses"]  # наредени по име
        self.assertEqual(
            {key: first[key] for key in ("id", "name", "category", "status", "my_role")},
            {
                "id": venue.pk,
                "name": "Ресторант",
                "category": "venue",
                "status": "approved",
                "my_role": "owner",
            },
        )
        self.assertEqual(
            set(first),
            {
                "id",
                "name",
                "category",
                "status",
                "my_role",
                "is_listed",
                "change_state",
                "entitlements",
                "features",
                "modules",
            },
        )
        self.assertEqual(first["modules"], [])
        # Само заявеното още не е включено и не се показва като включено.
        entitlements = {row["code"]: row for row in first["entitlements"]}
        self.assertEqual(set(entitlements), {"business_ads", "business_shop"})
        self.assertEqual(entitlements["business_ads"]["state"], "active")
        self.assertEqual(datetime.fromisoformat(entitlements["business_ads"]["valid_until"]), ends)
        self.assertEqual(
            entitlements["business_shop"],
            {"code": "business_shop", "state": "active", "valid_until": None},
        )
        self.assertEqual(
            first["features"],
            {
                "ads_external": {"mode": "full", "limit": None, "used": None},
                "ads_site": {"mode": "full", "limit": 2, "used": None},
                "client_manager": {"mode": "off", "limit": 0, "used": None},
                "industry_module": {"mode": "off", "limit": 0, "used": None},
                "shop_products": {"mode": "full", "limit": 100, "used": None},
            },
        )
        # Втората фирма още чака одобрение и няма нищо платено.
        self.assertEqual((second["id"], second["status"]), (hidden.pk, "pending"))
        self.assertEqual(second["entitlements"], [])
        self.assertEqual(second["features"], self.FREE_BUSINESS_FEATURES)

    def test_a_business_says_whether_couples_see_it(self):
        # „Одобрена“ още не значи „видима“: видът, модулът или градът може да са спрени.
        venue = make_business(self.venue_owner, "А ресторант")
        make_business(self.venue_owner, "Б пиро", "pyro")
        make_business(self.venue_owner, "В фото", "photo")
        make_business(self.venue_owner, "Г чакаща", is_approved=False)

        def shown():
            rows = self.me(self.venue_owner)["businesses"]
            return [(row["status"], row["is_listed"]) for row in rows]

        waiting = ("pending", False)
        self.assertEqual(
            shown(), [("approved", True), ("approved", False), ("approved", True), waiting]
        )
        Setting.objects.update_or_create(key="module_on_fv", defaults={"value_int": 0})
        self.assertEqual(
            shown(), [("approved", True), ("approved", False), ("approved", False), waiting]
        )
        City.objects.filter(pk=venue.city_id).update(is_active=False)
        self.assertEqual(
            shown(), [("approved", False), ("approved", False), ("approved", False), waiting]
        )

    def test_stopped_paid_plan_of_a_business_is_shown_as_read_only(self):
        venue = make_business(self.venue_owner, "Ресторант")
        switch_on("business_workplace", business=venue, status=EntitlementStatus.ENDED)
        (shown,) = self.me(self.venue_owner)["businesses"]
        self.assertEqual(
            shown["entitlements"],
            [{"code": "business_workplace", "state": "read_only", "valid_until": None}],
        )
        self.assertEqual(shown["features"]["client_manager"]["mode"], "read")

    def test_nothing_of_other_people_is_listed(self):
        wedding = self.wedding_ahead(venue=make_business(self.venue_owner, "Ресторант"))
        stranger = make_user("chuzhd@example.com")
        boss = User.objects.create_superuser(email="boss@example.com")
        for user in (stranger, boss):
            with self.subTest(user=user.email):
                shown = self.me(user)
                self.assertEqual((shown["weddings"], shown["businesses"]), ([], []))
        # Сватбата е в ресторанта на този собственик — това не му я показва.
        owner_view = self.me(self.venue_owner)
        self.assertEqual(owner_view["weddings"], [])
        self.assertEqual(len(owner_view["businesses"]), 1)
        # И обратно: двойката не вижда фирмата като своя.
        couple_view = self.me(self.couple)
        self.assertEqual(couple_view["businesses"], [])
        self.assertEqual(couple_view["weddings"][0]["id"], wedding.pk)

    def test_one_login_can_have_both_a_wedding_and_a_business(self):
        wedding = self.wedding_ahead()
        business = make_business(self.couple, "Ателие")
        shown = self.me(self.couple)
        self.assertEqual([row["id"] for row in shown["weddings"]], [wedding.pk])
        self.assertEqual([row["id"] for row in shown["businesses"]], [business.pk])

    def test_top_level_shape_is_exactly_the_agreed_one(self):
        wedding = self.wedding_ahead()
        shown = self.me(self.couple)
        self.assertEqual(set(shown), {"user", "weddings", "businesses"})
        self.assertEqual(set(shown["user"]), USER_FIELDS)
        self.assertEqual(
            set(shown["weddings"][0]),
            {"id", "title", "date", "my_role", "rights", "plan", "features"},
        )
        self.assertEqual(set(shown["weddings"][0]["plan"]), {"code", "state", "valid_until"})
        for part in shown["weddings"][0]["features"].values():
            self.assertEqual(set(part), {"mode", "limit", "used"})
        self.assertEqual(shown["weddings"][0]["id"], wedding.pk)


class MeQueryTests(MeTestCase):
    """Заявките към базата не растат с броя на частите."""

    def queries_for(self, user):
        self.client.force_authenticate(user)
        with CaptureQueriesContext(connection) as queries:
            response = self.client.get(ME)
        self.assertEqual(response.status_code, 200)
        return len(queries), response.json()

    def add_features(self, audience, plan_code, count):
        plan = Plan.objects.get(code=plan_code)
        for number in range(count):
            feature = Feature.objects.create(
                key=f"extra_{audience}_{number}", audience=audience, kind="limit", title="Extra"
            )
            PlanFeature.objects.create(plan=plan, feature=feature, enabled=True, limit=number + 1)

    def test_more_features_cost_no_more_queries(self):
        wedding = self.wedding_ahead()
        business = make_business(self.couple, "Ателие")
        switch_on("wedding_package", wedding=wedding)
        switch_on("business_ads", business=business)
        before, shown = self.queries_for(self.couple)
        self.assertEqual(len(shown["weddings"][0]["features"]), 7)

        self.add_features("wedding", "wedding_free", 5)
        self.add_features("wedding", "wedding_package", 0)
        self.add_features("business", "business_free", 5)
        for number in range(20):
            invitation = Invitation.objects.create(
                wedding=wedding, recipient_name=f"Покана {number}"
            )
            Guest.objects.create(
                wedding=wedding, full_name=f"Гост {number}", phone="0888", invitation=invitation
            )
            Guest.objects.create(wedding=wedding, full_name=f"Само име {number}")

        after, shown = self.queries_for(self.couple)
        self.assertEqual(len(shown["weddings"][0]["features"]), 12)
        self.assertEqual(len(shown["businesses"][0]["features"]), 10)
        self.assertEqual(shown["weddings"][0]["features"]["guest_details"]["used"], 20)
        self.assertEqual(shown["weddings"][0]["features"]["invitations"]["used"], 20)
        self.assertEqual(after, before)

    def test_the_whole_answer_is_a_handful_of_queries(self):
        # Нищо свое: сватбите и фирмите — по една заявка, без нищо повече.
        nothing, _shown = self.queries_for(self.couple)
        self.assertEqual(nothing, 2)

        wedding = self.wedding_ahead()
        Guest.objects.create(wedding=wedding, full_name="Ана")
        # Една сватба: + броячите (1) + платеното (включено, план × част, числата).
        one_wedding, _shown = self.queries_for(self.couple)
        self.assertEqual(one_wedding, nothing + 4)

        make_business(self.couple, "Ателие")
        # Една фирма: + платеното ѝ (3); броячи фирмите още нямат.
        with_business, _shown = self.queries_for(self.couple)
        self.assertEqual(with_business, one_wedding + 3)

    def test_counters_for_all_weddings_come_in_one_query(self):
        self.wedding_ahead()
        for number in range(3):
            theirs = Wedding.objects.create(owner=self.partner, title=f"Тяхна {number}")
            WeddingMember.objects.create(wedding=theirs, user=self.couple, preset="kum")
        count, shown = self.queries_for(self.couple)
        self.assertEqual(len(shown["weddings"]), 4)
        # сватбите (1) + броячите за всички (1) + фирмите (1)
        # + за всяка сватба платеното (3) + за чуждите три — и правото (1).
        self.assertEqual(count, 3 + 4 * 3 + 3)


class ProfileEditTests(MeTestCase):
    def edit(self, user, method="patch", **data):
        self.client.force_authenticate(user)
        return getattr(self.client, method)(ME, data, format="json")

    def test_names_phone_country_and_language_are_edited(self):
        response = self.edit(
            self.couple,
            first_name="Мария",
            last_name="Иванова",
            phone="+359 88 123 4567",
            country="BG",
            language="bg",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                "id": self.couple.pk,
                "email": "maria@example.com",
                "account_kind": "personal",
                "role": "couple",
                "firm_kind": "",
                "first_name": "Мария",
                "last_name": "Иванова",
                "phone": "+359 88 123 4567",
                "country": "BG",
                "language": "bg",
            },
        )
        self.couple.refresh_from_db()
        self.assertEqual((self.couple.last_name, self.couple.language), ("Иванова", "bg"))
        # „Кой съм аз“ показва новите имена.
        self.assertEqual(
            self.me(self.couple)["user"]["names"],
            {"first_name": "Мария", "last_name": "Иванова"},
        )

    def test_put_works_like_patch(self):
        response = self.edit(self.couple, method="put", first_name="Мими")
        self.assertEqual(response.status_code, 200, response.data)
        self.couple.refresh_from_db()
        self.assertEqual((self.couple.first_name, self.couple.last_name), ("Мими", "Петрова"))

    def test_role_cannot_be_changed_through_profile(self):
        user = User.objects.create_user(email="a@example.com", password=PASSWORD)
        self.client.force_authenticate(user)
        response = self.client.patch(ME, {"role": "admin", "first_name": "Ана"}, format="json")
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.role, Role.COUPLE)
        self.assertEqual(user.first_name, "Ана")

    def test_nothing_that_gives_power_is_changed_through_the_profile(self):
        user = make_user("nov@example.com", verified=False, password=PASSWORD)
        for method in ("patch", "put"):
            with self.subTest(method=method):
                response = self.edit(
                    user,
                    method=method,
                    role="admin",
                    account_kind="business",
                    is_staff=True,
                    is_superuser=True,
                    is_active=False,
                    email="drug-adres@example.com",
                    email_verified=True,
                    email_verified_at="2020-01-01T00:00:00Z",
                    terms_accepted_at="2020-01-01T00:00:00Z",
                    privacy_version="moya",
                    password=NEW_PASSWORD,
                    names={"first_name": "Хак"},
                    first_name="Ана",
                )
                self.assertEqual(response.status_code, 200, response.data)
                user.refresh_from_db()
                self.assertEqual((user.role, user.account_kind), ("couple", "personal"))
                self.assertFalse(user.is_staff or user.is_superuser)
                self.assertTrue(user.is_active)
                self.assertEqual(user.email, "nov@example.com")
                self.assertIsNone(user.email_verified_at)
                self.assertIsNone(user.terms_accepted_at)
                self.assertEqual(user.privacy_version, "")
                self.assertTrue(user.check_password(PASSWORD))
                self.assertEqual(user.first_name, "Ана")

    def test_unverified_account_still_edits_its_own_names(self):
        user = make_user("nov@example.com", verified=False)
        self.assertEqual(self.edit(user, first_name="Нова").status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.first_name, "Нова")

    def test_wrong_country_is_rejected(self):
        self.assertEqual(self.edit(self.couple, country="bulgaria").status_code, 400)

    def test_editing_touches_only_the_own_account(self):
        self.edit(self.couple, first_name="Друга", id=self.partner.pk, email=self.partner.email)
        self.partner.refresh_from_db()
        self.assertEqual(self.partner.first_name, "")

    def test_editing_the_names_does_not_put_back_an_old_password(self):
        # Човекът е влязъл; междувременно паролата му е сменена от друго място.
        self.client.force_authenticate(self.couple)
        User.objects.get(pk=self.couple.pk).set_password(PASSWORD)
        fresh = User.objects.get(pk=self.couple.pk)
        fresh.set_password(NEW_PASSWORD)
        fresh.save()
        self.assertEqual(self.client.patch(ME, {"first_name": "Мими"}).status_code, 200)
        fresh.refresh_from_db()
        self.assertTrue(fresh.check_password(NEW_PASSWORD))
        self.assertEqual(fresh.first_name, "Мими")

    def test_account_cannot_be_deleted_or_created_through_the_profile(self):
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.client.delete(ME).status_code, 405)
        self.assertEqual(self.client.post(ME, {"first_name": "Ана"}).status_code, 405)


# --- Изтриване на непотвърдените профили ---------------------------------------


class PurgeUnverifiedAccountsTests(TestCase):
    def aged(self, email, days, **extra):
        """Профил, направен преди толкова дни."""
        extra.setdefault("verified", False)
        return make_user(email, date_joined=timezone.now() - timedelta(days=days), **extra)

    def purge(self, *args):
        out = StringIO()
        call_command("purge_unverified_accounts", *args, stdout=out)
        return out.getvalue()

    def emails(self):
        return set(User.objects.values_list("email", flat=True))

    def test_old_unverified_accounts_are_deleted_and_the_rest_stay(self):
        self.aged("star@example.com", 8)
        self.aged("mnogo-star@example.com", 400)
        self.aged("presen@example.com", 6)
        self.aged("potvarden@example.com", 400, verified=True)
        self.aged("ekip@example.com", 400, is_staff=True)
        self.aged("glaven@example.com", 400, is_superuser=True)
        User.objects.create_superuser(
            email="boss@example.com", date_joined=timezone.now() - timedelta(days=400)
        )

        output = self.purge()

        self.assertEqual(
            self.emails(),
            {
                "presen@example.com",
                "potvarden@example.com",
                "ekip@example.com",
                "glaven@example.com",
                "boss@example.com",
            },
        )
        self.assertIn("Deleted 2 unverified accounts older than 7 days", output)
        # В изхода няма имейли — само бройки.
        self.assertNotIn("@", output)

    def test_number_of_days_comes_from_the_settings(self):
        self.aged("a@example.com", 3)
        self.purge()
        self.assertEqual(self.emails(), {"a@example.com"})
        set_number("unverified_account_delete_days", 2)
        self.assertIn("older than 2 days", self.purge())
        self.assertEqual(self.emails(), set())

    def test_without_a_number_nothing_is_deleted(self):
        self.aged("a@example.com", 400)
        for value in (0, None):
            with self.subTest(value=value):
                if value is None:
                    Setting.objects.filter(key="unverified_account_delete_days").delete()
                else:
                    set_number("unverified_account_delete_days", value)
                self.assertIn("Nothing is deleted", self.purge())
                self.assertEqual(self.emails(), {"a@example.com"})

    def test_dry_run_only_counts(self):
        self.aged("a@example.com", 400)
        self.aged("b@example.com", 400)
        self.assertIn("Would delete 2 unverified accounts", self.purge("--dry-run"))
        self.assertEqual(User.objects.count(), 2)

    def test_account_that_owns_a_wedding_or_a_business_is_kept(self):
        couple = self.aged("maria@example.com", 400)
        Wedding.objects.create(owner=couple, title="Записана от екипа")
        make_business(self.aged("zala@example.com", 400), "Ресторант")
        self.aged("nishto@example.com", 400)

        output = self.purge()

        self.assertEqual(self.emails(), {"maria@example.com", "zala@example.com"})
        self.assertIn("Deleted 1 unverified accounts", output)
        self.assertIn("Kept 2 overdue accounts", output)
        self.assertTrue(Wedding.objects.filter(owner=couple).exists())

    def test_invitation_to_a_wedding_leaves_with_the_deleted_account(self):
        owner = make_user("maria@example.com")
        wedding = Wedding.objects.create(owner=owner, title="Наша")
        helper = self.aged("kum@example.com", 400)
        WeddingMember.objects.create(wedding=wedding, user=helper, preset=MemberPreset.KUM)
        self.purge()
        self.assertEqual(self.emails(), {"maria@example.com"})
        self.assertFalse(wedding.members.exists())
        self.assertTrue(Wedding.objects.filter(pk=wedding.pk).exists())

    def test_running_it_again_changes_nothing(self):
        self.aged("a@example.com", 400)
        self.purge()
        self.assertIn("Deleted 0 unverified accounts", self.purge())


# --- Връзките от писмата (apps/accounts/tokens.py) ------------------------------


class TokenTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = make_user("maria@example.com", verified=False, password=PASSWORD)

    def test_token_is_not_stored_anywhere(self):
        with self.assertNumQueries(0):
            token = make_token(self.user, VERIFY_EMAIL)
        self.assertNotIn(self.user.email, token)
        self.assertNotIn(self.user.password, token)

    def test_each_purpose_has_its_own_tokens(self):
        verify = make_token(self.user, VERIFY_EMAIL)
        reset = make_token(self.user, RESET_PASSWORD)
        self.assertEqual(read_token(verify, VERIFY_EMAIL), self.user)
        self.assertEqual(read_token(reset, RESET_PASSWORD), self.user)
        for token, purpose in ((verify, RESET_PASSWORD), (reset, VERIFY_EMAIL)):
            with self.assertRaises(BadToken):
                read_token(token, purpose)

    def test_token_signed_with_another_secret_is_refused(self):
        with override_settings(SECRET_KEY="drug-klyuch-" * 5):
            foreign = make_token(self.user, RESET_PASSWORD)
        with self.assertRaises(BadToken):
            read_token(foreign, RESET_PASSWORD)

    def test_reset_token_dies_with_the_old_password_and_verify_token_does_not(self):
        verify = make_token(self.user, VERIFY_EMAIL)
        reset = make_token(self.user, RESET_PASSWORD)
        self.user.set_password(NEW_PASSWORD)
        self.user.save()
        with self.assertRaises(BadToken):
            read_token(reset, RESET_PASSWORD)
        self.assertEqual(read_token(verify, VERIFY_EMAIL), self.user)

    def test_link_points_to_the_site_from_the_settings(self):
        with override_settings(FRONTEND_URL="https://svatbatami.example"):
            link = services.link_for(self.user, VERIFY_EMAIL)
        self.assertTrue(link.startswith("https://svatbatami.example/verify-email?token="))
        token = parse_qs(urlsplit(link).query)["token"][0]
        self.assertEqual(read_token(token, VERIFY_EMAIL), self.user)


# --- Таблото -------------------------------------------------------------------


class AdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)

    def setUp(self):
        self.client.force_login(self.admin)

    def test_admin_can_open_add_user_page(self):
        self.assertEqual(self.client.get("/admin/accounts/user/add/").status_code, 200)
        self.assertEqual(self.client.get("/admin/accounts/user/").status_code, 200)

    def test_user_page_shows_the_kind_the_email_state_and_the_consent(self):
        user = make_user("maria@example.com", verified=False)
        response = self.client.get(f"/admin/accounts/user/{user.pk}/change/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'name="account_kind"')
        self.assertContains(response, 'name="email_verified_at_0"')
        # Какво е приел човекът и кога — само се чете.
        self.assertNotContains(response, 'name="terms_accepted_at_0"')
        self.assertNotContains(response, 'name="privacy_version"')

    def test_team_adds_a_business_account(self):
        response = self.client.post(
            "/admin/accounts/user/add/",
            {
                "email": "zala@example.com",
                "account_kind": "business",
                "role": "venue",
                "usable_password": "true",
                "password1": PASSWORD,
                "password2": PASSWORD,
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        user = User.objects.get(email="zala@example.com")
        self.assertEqual((user.account_kind, user.role), ("business", "venue"))
        self.assertFalse(user.email_verified)
