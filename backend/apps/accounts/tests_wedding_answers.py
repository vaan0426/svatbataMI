"""Отговорите за сватбата, пратени с регистрацията: кой ги получава и кога стават сватба.

Всичко тук пази едно: чужд човек не може да сложи сватба в чужд профил, а
отговорът на регистрацията не казва дали имейлът е зает.
"""

import json
import threading
from datetime import timedelta
from io import StringIO
from unittest import mock

from django.conf import settings
from django.contrib.auth import hashers
from django.contrib.auth.models import Group
from django.core import mail as django_mail
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.test import TransactionTestCase, skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.core.models import EmailLog
from apps.directory.models import City
from apps.weddings.models import Wedding

from . import answers, services
from .models import User
from .testing import make_staff, make_user
from .tests import (
    ME,
    PASSWORD,
    RESET_CONFIRM,
    VERIFY,
    AuthTestCase,
    set_number,
    token_in,
)
from .tokens import RESET_PASSWORD, make_token

ANSWERS = "/api/auth/wedding-answers/"
REFUSED = {"wedding": ["wedding_answers_refused"]}
EXPIRED = {"expired": True}


def ahead(days=200):
    return (timezone.localdate() + timedelta(days=days)).isoformat()


class AnswersTestCase(AuthTestCase):
    def setUp(self):
        super().setUp()
        self.town, _ = City.objects.get_or_create(
            slug="probno-selo",
            defaults={"name": "Пробно село", "latitude": 42.0, "longitude": 25.0},
        )

    def wedding(self, **more):
        return {
            "title": "Калина и Стоян",
            "city": self.town.slug,
            "guests_from": 80,
            "expected_guests": 120,
            "budget_from": 8000,
            "budget_total": 12000,
            "date": ahead(),
            **more,
        }

    def stored(self, email=None):
        return User.objects.get(email=email or self.EMAIL).wedding_answers

    def confirm(self, email=None, password=PASSWORD):
        token = token_in(self.letters_to(email or self.EMAIL)[-1])
        return self.client.post(VERIFY, {"token": token, "password": password}, format="json")

    def waiting_user(self, email="chaka@example.com", **more):
        now = timezone.now()
        return make_user(
            email,
            password=PASSWORD,
            terms_accepted_at=now,
            wedding_answers=answers.packed(self.wedding(), now),
            **more,
        )

    def signed_in(self, user):
        self.client.force_authenticate(user)


class RegistrationWithAnswersTests(AnswersTestCase):
    def existing_accounts(self):
        """Всеки вид заварен профил, който регистрацията не бива да пипне."""
        agreed = {"terms_accepted_at": timezone.now()}
        make_user("potvarden@example.com", password=PASSWORD, **agreed)
        with_wedding = make_user("sas-svatba@example.com", verified=False, **agreed)
        Wedding.objects.create(owner=with_wedding, title="Наша")
        make_user("spryan@example.com", verified=False, is_active=False, **agreed)
        make_staff("ekip@example.com", **agreed)
        make_user("ot-ekipa@example.com", verified=False)
        make_user("firma@example.com", account_kind="business", **agreed)
        return [
            "potvarden@example.com",
            "sas-svatba@example.com",
            "spryan@example.com",
            "ekip@example.com",
            "ot-ekipa@example.com",
            "firma@example.com",
        ]

    def test_registration_with_answers_stores_them_only_on_the_new_profile(self):
        response = self.register(wedding=self.wedding())
        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.json()), {"detail", "email"})
        stored = self.stored()["wedding"]
        self.assertLessEqual(set(self.wedding()), set(stored))
        self.assertEqual(stored["title"], "Калина и Стоян")
        self.assertFalse(Wedding.objects.exists())

    def test_answers_never_reach_a_profile_that_already_existed(self):
        for email in self.existing_accounts():
            with self.subTest(email=email):
                response = self.register(email=email, wedding=self.wedding())
                self.assertEqual(response.status_code, 201)
                self.assertIsNone(self.stored(email))

    def test_the_answer_is_byte_for_byte_the_same_for_free_and_taken_emails(self):
        taken = self.existing_accounts()
        self.register(email="chaka@example.com")
        seen = set()
        for email in ["nov@example.com", "chaka@example.com", *taken]:
            response = self.register(email=email, wedding=self.wedding())
            seen.add((response.status_code, response.content.replace(email.encode(), b"X")))
        self.assertEqual(len(seen), 1)

    def test_answers_change_neither_the_queries_nor_the_password_work(self):
        def measure(email, data):
            with (
                CaptureQueriesContext(connection) as queries,
                mock.patch(
                    "apps.accounts.services.make_password", wraps=hashers.make_password
                ) as for_taken,
                mock.patch(
                    "django.contrib.auth.base_user.make_password", wraps=hashers.make_password
                ) as for_saved,
            ):
                self.assertEqual(self.register(email=email, **data).status_code, 201)
            return len(queries), for_taken.call_count + for_saved.call_count

        agreed = {"terms_accepted_at": timezone.now()}
        for number in (1, 2):
            make_user(f"potvarden{number}@example.com", **agreed)
            make_user(f"spryan{number}@example.com", verified=False, is_active=False, **agreed)
            self.register(email=f"chaka{number}@example.com")
        # Първото мерене пълни запомнените числа и не се брои.
        measure("zagryavane@example.com", {"wedding": self.wedding()})
        extra = set()
        for kind in ("nov", "potvarden", "spryan", "chaka"):
            with self.subTest(kind=kind):
                without = measure(f"{kind}1@example.com", {})
                with_answers = measure(f"{kind}2@example.com", {"wedding": self.wedding()})
                # Проверката на отговорите струва еднакво за всеки имейл.
                extra.add(with_answers[0] - without[0])
                self.assertEqual((without[1], with_answers[1]), (1, 1))
        self.assertEqual(len(extra), 1, extra)

    def test_a_replacing_registration_replaces_or_removes_the_answers(self):
        self.register(wedding=self.wedding())
        self.register(wedding=self.wedding(title="Втори опит"))
        self.assertEqual(self.stored()["wedding"]["title"], "Втори опит")
        self.register()
        self.assertIsNone(self.stored())

    def test_a_replacement_sets_both_the_kind_of_firm_and_the_answers(self):
        self.register(wedding=self.wedding())
        self.register(account_kind="business", firm_kind="dj")
        user = User.objects.get()
        self.assertEqual((user.account_kind, user.firm_kind, user.role), ("business", "dj", "vendor"))
        self.assertIsNone(user.wedding_answers)
        self.register(wedding=self.wedding())
        user = User.objects.get()
        self.assertEqual((user.account_kind, user.firm_kind, user.role), ("personal", "", "couple"))
        self.assertEqual(user.wedding_answers["wedding"]["title"], "Калина и Стоян")

    def test_two_registrations_in_the_same_second_leave_no_answers_behind(self):
        with mock.patch.object(User.objects, "create_user", side_effect=IntegrityError):
            self.assertEqual(self.register(wedding=self.wedding()).status_code, 201)
        self.assertFalse(User.objects.exists())

    def test_a_business_registration_with_answers_is_refused(self):
        response = self.register(
            account_kind="business", firm_kind="dj", wedding=self.wedding()
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"wedding": ["wedding_answers_personal_only"]})
        self.assertFalse(User.objects.exists())

    def test_a_bad_answer_is_refused_with_a_code_and_makes_no_profile(self):
        make_user("zaet@example.com")
        for bad in (
            {"date": "2001-05-05"},
            {"guests_from": 500},
            {"city": "no-such-town"},
            # PostgreSQL не приема нулев знак; без проверка тук е грешка 500.
            {"city": "a\x00b"},
            {"title": "a\x00b"},
            {"city": ["probno-selo"]},
            {"title": ""},
        ):
            for email in ("nov@example.com", "zaet@example.com"):
                with self.subTest(bad=bad, email=email):
                    response = self.register(email=email, wedding=self.wedding(**bad))
                    self.assertEqual(response.status_code, 400)
                    self.assertEqual(response.json(), REFUSED)
        self.assertFalse(User.objects.filter(email="nov@example.com").exists())

    def test_answers_that_are_not_an_object_are_refused_with_the_same_code(self):
        for bad in ("Калина", ["Калина"], 5, False):
            with self.subTest(bad=bad):
                response = self.register(wedding=bad)
                self.assertEqual((response.status_code, response.json()), (400, REFUSED))
        self.assertFalse(User.objects.exists())

    def test_unknown_and_foreign_fields_are_not_stored(self):
        foreign = {"venue": 1, "owner": 1, "country": "RO", "latitude": 1, "venue_paid": True}
        self.register(wedding=self.wedding(**foreign))
        self.assertFalse(set(foreign) & set(self.stored()["wedding"]))

    def test_the_largest_answer_stays_small(self):
        year = timezone.localdate().year + 1
        seasons = [f"{year}-{name}" for name in ("spring", "summer", "autumn", "winter")]
        data = self.wedding(title="Я" * 160, date=None, date_form="seasons", date_choices=seasons)
        self.register(wedding=data)
        self.assertLess(len(json.dumps(self.stored())), 4096)
        too_long = self.register(wedding=self.wedding(date_choices=["x"] * 1000))
        self.assertEqual(too_long.json(), REFUSED)


class ConfirmingTests(AnswersTestCase):
    def test_nothing_becomes_a_wedding_before_the_email_is_confirmed(self):
        self.register(wedding=self.wedding())
        self.login()
        self.assertFalse(Wedding.objects.exists())

    def test_confirming_makes_the_wedding_with_every_form_of_when(self):
        year = timezone.localdate().year + 1
        forms = {
            "exact": {"date": ahead()},
            "month": {"date": ahead(), "date_month_only": True},
            "dates": {"date": None, "date_form": "dates", "date_choices": [ahead(), ahead(210)]},
            "period": {"date": None, "date_form": "period", "date_from": ahead(), "date_to": ahead(230)},
            "seasons": {"date": None, "date_form": "seasons", "date_choices": [f"{year}-summer"]},
            "unknown": {"date": None},
        }
        for number, (name, when) in enumerate(forms.items()):
            with self.subTest(form=name):
                email = f"{name}@example.com"
                self.register(email=email, wedding=self.wedding(**when))
                response = self.confirm(email)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["wedding"], "saved")
                wedding = Wedding.objects.get(owner__email=email)
                self.assertEqual(wedding.title, "Калина и Стоян")
                self.assertEqual(wedding.city, self.town)
                self.assertEqual((wedding.guests_from, wedding.expected_guests), (80, 120))
                self.assertEqual((wedding.budget_from, wedding.budget_total), (8000, 12000))
                self.assertEqual(wedding.date_form, when.get("date_form", ""))
                self.assertEqual(self.stored(email), {"saved": True})

    def test_confirming_without_answers_says_nothing_new(self):
        self.register()
        self.assertEqual(set(self.confirm().json()), {"detail"})

    def test_confirming_twice_makes_one_wedding(self):
        self.register(wedding=self.wedding())
        self.confirm()
        self.confirm()
        self.assertEqual(Wedding.objects.count(), 1)

    def test_a_wrong_password_makes_nothing(self):
        self.register(wedding=self.wedding())
        self.assertEqual(self.confirm(password="Sasvsem-druga-parola").status_code, 400)
        self.assertFalse(Wedding.objects.exists())
        self.assertIn("wedding", self.stored())

    def test_a_registration_replaced_while_confirming_confirms_nothing(self):
        self.register(wedding=self.wedding())
        real = User.check_password

        def replaced_meanwhile(user, password):
            answer = real(user, password)
            User.objects.filter(pk=user.pk).update(password=hashers.make_password("chuzhda"))
            return answer

        with mock.patch.object(User, "check_password", replaced_meanwhile):
            response = self.confirm()
        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())
        # Същият отказ като при грешна парола — и по кода.
        self.assertEqual(response.data["password"][0].code, "wrong_password")
        self.assertFalse(User.objects.get().email_verified)
        self.assertFalse(Wedding.objects.exists())

    def replaced_by_old_code(self, password):
        """Замяна от код, който не знае за отговорите: те остават в реда."""
        User.objects.update(
            password=hashers.make_password(password),
            terms_accepted_at=timezone.now(),
            date_joined=timezone.now(),
        )

    def test_answers_of_a_registration_replaced_by_the_old_code_are_not_the_owners(self):
        self.register(password="parola-na-chuzhd-1", wedding=self.wedding(title="Чужда"))
        self.replaced_by_old_code(PASSWORD)
        self.assertIn("wedding", self.stored())
        user = User.objects.get()
        self.assertEqual((answers.waiting(user), answers.state(user)), (None, ""))
        # Собственикът не е пращал отговори: не му се казва нищо за тях.
        self.assertEqual(set(self.confirm().json()), {"detail"})
        self.assertFalse(Wedding.objects.exists())
        self.assertIsNone(self.stored())

    def test_a_joined_date_changed_by_the_team_does_not_drop_the_answers(self):
        self.register(wedding=self.wedding())
        User.objects.update(date_joined=timezone.now() - timedelta(days=1))
        self.assertEqual(self.confirm().json()["wedding"], "saved")

    def test_a_rehashed_password_still_confirms(self):
        self.register(wedding=self.wedding())
        user = User.objects.get()
        old = hashers.PBKDF2PasswordHasher().encode(PASSWORD, "starasol123456789", iterations=1)
        User.objects.filter(pk=user.pk).update(password=old)
        with self.settings(
            PASSWORD_HASHERS=["django.contrib.auth.hashers.PBKDF2PasswordHasher"]
        ):
            self.assertEqual(self.confirm().json()["wedding"], "saved")

    def test_a_rehash_does_not_bring_the_old_password_back_over_a_new_registration(self):
        first = "parola-na-parviya-1"
        self.register(password=first, wedding=self.wedding(title="Първи човек"))
        old = hashers.PBKDF2PasswordHasher().encode(first, "starasol123456789", iterations=1)
        User.objects.update(password=old)
        real = User.set_password
        done = []

        def registered_meanwhile(user, raw):
            # Точно преди да се запише подновеният отпечатък на старата парола.
            if not done:
                done.append(True)
                self.register(wedding=self.wedding(title="Втори човек"))
            real(user, raw)

        with (
            self.settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.PBKDF2PasswordHasher"]),
            mock.patch.object(User, "set_password", registered_meanwhile),
        ):
            # И второто натискане на същата връзка не минава.
            for _ in range(2):
                self.assertEqual(self.confirm(password=first).status_code, 400)
            self.assertTrue(done)
            user = User.objects.get()
            self.assertFalse(user.email_verified)
            self.assertFalse(Wedding.objects.exists())
            self.assertTrue(user.check_password(PASSWORD))
            self.assertEqual(self.confirm().json()["wedding"], "saved")
        self.assertEqual(Wedding.objects.get().title, "Втори човек")

    def test_a_registration_with_another_consent_is_not_confirmed(self):
        # Същият отпечатък на паролата, но съгласието е на друга регистрация.
        self.register(wedding=self.wedding())
        read = User.objects.get()
        User.objects.update(terms_accepted_at=timezone.now() + timedelta(seconds=1))
        with self.assertRaises(services.ChangedMeanwhile):
            services.confirm_email(read)
        self.assertFalse(User.objects.get().email_verified)

    def test_a_day_that_passed_meanwhile_keeps_the_answers_and_confirms_the_email(self):
        self.register(wedding=self.wedding())
        user = User.objects.get()
        user.wedding_answers["wedding"]["date"] = "2001-05-05"
        user.save(update_fields=["wedding_answers"])
        response = self.confirm()
        self.assertEqual(response.json()["wedding"], "kept")
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        # Остават с белега на регистрацията си: профилът още ги чете като свои.
        self.assertEqual(answers.state(user), "waiting")
        self.assertFalse(Wedding.objects.exists())

    def test_a_closed_town_keeps_the_answers(self):
        self.register(wedding=self.wedding())
        City.objects.filter(pk=self.town.pk).update(is_active=False)
        self.assertEqual(self.confirm().json()["wedding"], "kept")
        self.assertIn("wedding", self.stored())

    def test_an_unexpected_failure_still_confirms_and_logs_only_the_name_of_the_error(self):
        self.register(wedding=self.wedding())
        broken = IntegrityError("Калина и Стоян 12000")
        with (
            mock.patch("apps.weddings.from_answers.create_wedding", side_effect=broken),
            self.assertLogs("apps.accounts.answers", "ERROR") as logs,
        ):
            self.assertEqual(self.confirm().json()["wedding"], "kept")
        self.assertEqual(
            logs.output,
            ["ERROR:apps.accounts.answers:Wedding from answers was not made: IntegrityError"],
        )
        self.assertTrue(User.objects.get().email_verified)
        self.assertIn("wedding", self.stored())

    def set_password_by_letter(self, user):
        data = {"token": make_token(user, RESET_PASSWORD), "password": "Nova-parola-2027"}
        response = self.client.post(RESET_CONFIRM, data, format="json")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_a_new_password_through_the_letter_throws_waiting_answers_away_and_says_so(self):
        # Чужд човек се регистрира с чужд имейл и „подхвърля“ сватба — или самият човек
        # е забравил паролата си: и в двата случая чува, че отговорите ги няма.
        self.register(wedding=self.wedding())
        body = self.set_password_by_letter(User.objects.get())
        self.assertEqual(set(body), {"detail", "wedding"})
        self.assertEqual(body["wedding"], "expired")
        self.assertTrue(User.objects.get().email_verified)
        self.assertIsNone(self.stored())
        self.assertFalse(Wedding.objects.exists())
        # Казва се веднъж.
        self.assertEqual(set(self.set_password_by_letter(User.objects.get())), {"detail"})

    def test_a_new_password_through_the_letter_says_when_only_the_mark_is_left(self):
        self.register(wedding=self.wedding())
        User.objects.update(wedding_answers=EXPIRED)
        self.assertEqual(self.set_password_by_letter(User.objects.get())["wedding"], "expired")
        self.assertIsNone(self.stored())

    def test_a_new_password_through_the_letter_says_nothing_without_own_answers(self):
        self.register()
        self.assertEqual(set(self.set_password_by_letter(User.objects.get())), {"detail"})
        # Стар код е заменил регистрацията, без да махне отговорите от предишната.
        self.register(email="chuzhdi@example.com", wedding=self.wedding())
        foreign = User.objects.get(email="chuzhdi@example.com")
        foreign.terms_accepted_at += timedelta(minutes=1)
        foreign.save(update_fields=["terms_accepted_at"])
        self.assertEqual(set(self.set_password_by_letter(foreign)), {"detail"})
        self.assertIsNone(self.stored(foreign.email))
        # Екипът е направил профила фирмен: за него сватба няма (както при потвърждаването).
        self.register(email="firma@example.com", wedding=self.wedding())
        User.objects.filter(email="firma@example.com").update(account_kind="business")
        firm = User.objects.get(email="firma@example.com")
        self.assertEqual(set(self.set_password_by_letter(firm)), {"detail"})
        self.assertIsNone(self.stored(firm.email))

    def set_password_in_the_admin(self, user):
        boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.client.force_login(boss)
        new = "Nova-parola-2027"
        data = {"password1": new, "password2": new, "usable_password": "true"}
        page = self.client.post(f"/admin/accounts/user/{user.pk}/password/", data)
        self.assertEqual(page.status_code, 302)
        self.client.logout()
        return new

    def test_a_password_set_by_the_team_throws_waiting_answers_away(self):
        # Чужд човек „подхвърля“ сватба, а екипът дава на собственика нова парола.
        self.register(wedding=self.wedding())
        new = self.set_password_in_the_admin(User.objects.get())
        # Само отметка: човекът чува, че ги няма, вместо да изчезнат мълчаливо.
        self.assertEqual(self.stored(), EXPIRED)
        self.assertEqual(self.confirm(password=new).json()["wedding"], "expired")
        self.assertIsNone(self.stored())
        self.assertFalse(Wedding.objects.exists())

    def test_a_second_password_set_by_the_team_still_says_the_answers_are_gone(self):
        self.register(wedding=self.wedding())
        User.objects.update(wedding_answers=EXPIRED)
        new = self.set_password_in_the_admin(User.objects.get())
        self.assertEqual(self.confirm(password=new).json()["wedding"], "expired")

    def test_a_password_set_by_the_team_says_nothing_when_there_were_no_answers(self):
        self.register()
        new = self.set_password_in_the_admin(User.objects.get())
        self.assertIsNone(self.stored())
        self.assertEqual(set(self.confirm(password=new).json()), {"detail"})

    def test_a_password_set_by_the_team_says_nothing_about_foreign_answers(self):
        # Стар код е заменил регистрацията, без да махне отговорите от предишната.
        self.register(wedding=self.wedding())
        User.objects.update(terms_accepted_at=timezone.now() + timedelta(minutes=1))
        self.set_password_in_the_admin(User.objects.get())
        self.assertIsNone(self.stored())

    def save_in_the_admin(self, user, **changes):
        """Записва формата на профила в таблото, както е показана, с тези промени."""
        boss = User.objects.create_superuser(email="glaven@example.com", password=PASSWORD)
        self.client.force_login(boss)
        address = f"/admin/accounts/user/{user.pk}/change/"
        form = self.client.get(address).context["adminform"].form
        data = {}
        for name in form.fields:
            shown = form[name].value()
            if shown is None or shown is False or name == "password":
                continue
            if name in {"email_verified_at", "last_login", "date_joined"}:
                shown = timezone.localtime(shown)
                data[f"{name}_0"] = shown.strftime("%Y-%m-%d")
                data[f"{name}_1"] = shown.strftime("%H:%M:%S")
            else:
                data[name] = shown
        page = self.client.post(address, {**data, **changes})
        self.assertEqual(page.status_code, 302)
        self.client.logout()

    def test_an_email_confirmed_by_hand_throws_waiting_answers_away(self):
        # Екипът първо потвърждава имейла на ръка, после дава парола: „подхвърлените“
        # отговори не остават за собственика на пощата.
        self.register(wedding=self.wedding(title="Подхвърлена"))
        now = timezone.localtime()
        self.save_in_the_admin(
            User.objects.get(),
            email_verified_at_0=now.strftime("%Y-%m-%d"),
            email_verified_at_1=now.strftime("%H:%M:%S"),
        )
        user = User.objects.get(email=self.EMAIL)
        self.assertTrue(user.email_verified)
        self.assertIsNone(user.wedding_answers)
        self.set_password_in_the_admin(user)
        self.signed_in(User.objects.get(email=self.EMAIL))
        self.assertEqual(self.client.get(ME).json()["user"]["wedding_answers"], "")
        self.assertEqual(self.client.get(ANSWERS).json(), {"wedding": None, "problems": {}})

    def test_another_change_by_the_team_keeps_the_answers(self):
        self.register(wedding=self.wedding())
        self.save_in_the_admin(User.objects.get(), first_name="Калина")
        user = User.objects.get(email=self.EMAIL)
        self.assertEqual(user.first_name, "Калина")
        self.assertIn("wedding", user.wedding_answers)
        confirmed = self.waiting_user()
        User.objects.filter(email="glaven@example.com").delete()
        self.save_in_the_admin(confirmed, first_name="Стоян")
        self.assertIn("wedding", self.stored(confirmed.email))

    def test_a_password_set_by_the_team_keeps_the_answers_of_a_confirmed_profile(self):
        user = self.waiting_user()
        self.set_password_in_the_admin(user)
        self.assertIn("wedding", self.stored(user.email))

    def test_a_new_password_keeps_the_answers_of_a_confirmed_profile(self):
        user = self.waiting_user()
        self.assertEqual(set(self.set_password_by_letter(user)), {"detail"})
        self.assertIn("wedding", self.stored(user.email))


class OwnAnswersTests(AnswersTestCase):
    def test_waiting_answers_are_read_and_deleted_only_by_their_owner(self):
        owner = self.waiting_user()
        other = make_user("drug@example.com")
        self.assertEqual(self.client.get(ANSWERS).status_code, 401)
        self.assertEqual(self.client.delete(ANSWERS).status_code, 401)

        self.signed_in(other)
        self.assertEqual(self.client.get(ANSWERS).json(), {"wedding": None, "problems": {}})
        self.client.delete(ANSWERS)
        self.assertIn("wedding", self.stored(owner.email))

        self.signed_in(owner)
        shown = self.client.get(ANSWERS).json()
        self.assertEqual(shown["wedding"]["title"], "Калина и Стоян")
        self.assertEqual(shown["problems"], {})
        self.assertEqual(self.client.delete(ANSWERS).status_code, 204)
        self.assertIsNone(self.stored(owner.email))

    def test_problems_are_computed_today(self):
        owner = self.waiting_user()
        City.objects.filter(pk=self.town.pk).update(is_active=False)
        self.signed_in(owner)
        self.assertEqual(set(self.client.get(ANSWERS).json()["problems"]), {"city"})

    def test_me_says_only_the_state(self):
        owner = self.waiting_user()
        self.signed_in(owner)
        shown = self.client.get(ME)
        self.assertEqual(shown.json()["user"]["wedding_answers"], "waiting")
        self.assertNotIn("Калина", shown.content.decode())
        User.objects.filter(pk=owner.pk).update(wedding_answers={"saved": True})
        owner.refresh_from_db()
        self.signed_in(owner)
        self.assertEqual(self.client.get(ME).json()["user"]["wedding_answers"], "saved")
        self.client.delete(ANSWERS)
        self.assertEqual(self.client.get(ME).json()["user"]["wedding_answers"], "")

    def test_a_profile_changed_to_business_by_the_team_shows_no_answers(self):
        self.register(wedding=self.wedding())
        User.objects.update(account_kind="business", role="vendor")
        for confirmed in (False, True):
            with self.subTest(confirmed=confirmed):
                if confirmed:
                    self.assertEqual(set(self.confirm().json()), {"detail"})
                self.signed_in(User.objects.get())
                self.assertEqual(self.client.get(ANSWERS).json(), {"wedding": None, "problems": {}})
                self.assertEqual(self.client.get(ME).json()["user"]["wedding_answers"], "")
                self.client.force_authenticate(None)
        self.assertFalse(Wedding.objects.exists())
        # И бележката „запазихме отговорите ви“ не е за профил на фирма.
        User.objects.update(wedding_answers={"saved": True})
        self.signed_in(User.objects.get())
        self.assertEqual(self.client.get(ME).json()["user"]["wedding_answers"], "")

    def test_a_wedding_made_by_hand_clears_the_waiting_answers(self):
        owner = self.waiting_user()
        self.signed_in(owner)
        response = self.client.post("/api/weddings/", {"title": "Ръчна"}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(self.stored(owner.email))


class ConfirmedWhileRegisteringTests(AnswersTestCase):
    def test_a_confirmation_between_the_read_and_the_write_is_not_overwritten(self):
        self.register(wedding=self.wedding())
        stranger = self.wedding(title="Чужд и Чужда")
        real = services.is_unclaimed_registration
        confirmed = []

        def confirmed_meanwhile(user):
            answer = real(user)
            if not confirmed:
                confirmed.append(self.confirm().json()["wedding"])
            return answer

        with mock.patch.object(services, "is_unclaimed_registration", confirmed_meanwhile):
            response = self.register(password="druga-parola-99", wedding=stranger)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(confirmed, ["saved"])
        user = User.objects.get()
        self.assertTrue(user.email_verified)
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(self.stored(), {"saved": True})
        self.assertEqual(Wedding.objects.get().title, "Калина и Стоян")


class NewPasswordMeanwhileTests(AnswersTestCase):
    """„Нова парола“ чете реда наново под заключване, както register и confirm_email."""

    NEW = "nova-parola-po-pismo-7"

    def reset_after(self, meanwhile):
        """Заявка за нова парола; `meanwhile` се случва след проверката на връзката."""
        token = make_token(User.objects.get(), RESET_PASSWORD)
        done = []

        def rules(password, user):
            if not done:
                done.append(True)
                meanwhile()

        with mock.patch("apps.accounts.serializers.check_password_rules", rules):
            response = self.client.post(
                RESET_CONFIRM, {"token": token, "password": self.NEW}, format="json"
            )
        self.assertTrue(done)
        return response

    def test_answers_that_just_became_a_wedding_are_neither_called_expired_nor_dropped(self):
        self.register(wedding=self.wedding())
        confirmed = []

        def confirm():
            confirmed.append(services.confirm_email(User.objects.get()))
            confirmed.append(User.objects.get().email_verified_at)

        response = self.reset_after(confirm)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("wedding", response.json())
        self.assertEqual(confirmed[0], "saved")
        user = User.objects.get()
        self.assertEqual(user.wedding_answers, {"saved": True})
        self.assertEqual(user.email_verified_at, confirmed[1])
        self.assertTrue(user.check_password(self.NEW))
        self.assertEqual(Wedding.objects.get().title, "Калина и Стоян")

    def test_a_registration_made_meanwhile_is_not_overwritten(self):
        self.register(wedding=self.wedding())
        second = self.wedding(title="Втора регистрация")

        response = self.reset_after(
            lambda: self.register(password="druga-parola-99", wedding=second)
        )
        # Връзката беше за старата парола: вече не важи и нищо не е пипнато.
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ["token"])
        user = User.objects.get()
        self.assertFalse(user.email_verified)
        self.assertTrue(user.check_password("druga-parola-99"))
        self.assertEqual(user.wedding_answers["wedding"]["title"], "Втора регистрация")


@skipUnlessDBFeature("has_select_for_update")
class NewPasswordWaitsForTheRowTests(TransactionTestCase):
    """Само при PostgreSQL: редът е заключен, докато потвърждаването тече."""

    serialized_rollback = True

    def test_new_password_waits_for_a_running_confirmation(self):
        town, _ = City.objects.get_or_create(
            slug="probno-selo",
            defaults={"name": "Пробно село", "latitude": 42.0, "longitude": 25.0},
        )
        now = timezone.now()
        data = {"title": "Калина и Стоян", "city": town.slug, "date": ahead()}
        make_user(
            "chaka@example.com",
            password=PASSWORD,
            terms_accepted_at=now,
            wedding_answers=answers.packed(data, now),
            email_verified_at=None,
        )
        stale = User.objects.get()
        outcome = []

        def reset():
            try:
                outcome.append(services.set_new_password(stale, "nova-parola-po-pismo-7"))
            except Exception as error:  # пробата го вижда в outcome
                outcome.append(error)
            finally:
                connection.close()

        thread = threading.Thread(target=reset)
        with transaction.atomic():
            locked = User.objects.select_for_update().get()
            thread.start()
            thread.join(1.5)
            self.assertTrue(thread.is_alive())
            locked.mark_email_verified()
            self.assertEqual(answers.make_wedding(locked), "saved")
        thread.join(30)
        self.assertEqual(outcome, [None])
        self.assertEqual(User.objects.get().wedding_answers, {"saved": True})
        self.assertEqual(Wedding.objects.count(), 1)


class KeepingTests(AnswersTestCase):
    def aged(self, email, days, **more):
        joined = timezone.now() - timedelta(days=days)
        return self.waiting_user(email, date_joined=joined, **{"verified": False, **more})

    def test_old_answers_are_ignored_and_deleted_by_the_next_registration(self):
        old = self.aged("star@example.com", 31)
        fresh = self.aged("presen@example.com", 29)
        self.assertEqual(answers.state(old), "")
        self.assertIsNone(answers.waiting(old))
        self.register(email="nov@example.com")
        self.assertEqual(self.stored(old.email), EXPIRED)
        self.assertIsNotNone(self.stored(fresh.email))

    def test_days_come_from_the_settings_and_zero_keeps_nothing(self):
        user = self.aged("a@example.com", 3)
        set_number("wedding_answers_keep_days", 2)
        self.assertIsNone(answers.waiting(user))
        set_number("wedding_answers_keep_days", 0)
        self.register(wedding=self.wedding())
        # Само отметката, без лични данни: потвърждаването казва, че не се пазят.
        self.assertEqual(self.stored(), EXPIRED)
        self.assertEqual(self.stored(user.email), EXPIRED)
        self.assertEqual(answers.state(User.objects.get(email=self.EMAIL)), "")
        self.assert_said_expired()
        self.register(email="bez@example.com")
        self.assertIsNone(self.stored("bez@example.com"))

    def test_a_confirmed_profile_is_left_without_a_mark(self):
        # Отметката е за потвърждаването; след него никой не я чете и не я маха.
        kept = self.aged("potvarden@example.com", 31, verified=True)
        waiting = self.aged("chakasht@example.com", 31)
        self.assertEqual(answers.sweep(), 2)
        self.assertIsNone(self.stored(kept.email))
        self.assertEqual(self.stored(waiting.email), EXPIRED)

    def test_a_far_too_large_number_of_days_stops_nothing(self):
        user = self.waiting_user()
        for days in (740_000, 1_000_000, 2_147_483_647):
            with self.subTest(days=days):
                set_number("wedding_answers_keep_days", days)
                email = f"nov{days}@example.com"
                self.assertEqual(self.register(email=email).status_code, 201)
                self.signed_in(User.objects.get(pk=user.pk))
                shown = self.client.get(ME)
                self.assertEqual(shown.json()["user"]["wedding_answers"], "waiting")
                self.client.force_authenticate(None)

    def late(self):
        self.register(wedding=self.wedding())
        User.objects.update(date_joined=timezone.now() - timedelta(days=31))

    def assert_said_expired(self):
        self.assertEqual(self.confirm().json()["wedding"], "expired")
        self.assertTrue(User.objects.get(email=self.EMAIL).email_verified)
        self.assertIsNone(self.stored())
        self.assertFalse(Wedding.objects.exists())

    def test_confirming_too_late_says_so_and_deletes_the_answers(self):
        self.late()
        self.assert_said_expired()

    def test_confirming_after_the_sweep_still_says_so(self):
        self.late()
        out = StringIO()
        call_command("sweep_wedding_answers", stdout=out)
        self.assertIn("deleted: 1", out.getvalue())
        self.assertEqual(self.stored(), EXPIRED)
        # Само отметка, без лични данни, и не се брои втори път.
        self.assertEqual(answers.sweep(), 0)
        set_number("wedding_answers_keep_days", 60)
        self.assertEqual(answers.state(User.objects.get()), "")
        self.assert_said_expired()

    def test_the_sweep_command_deletes_no_account_and_the_deploy_runs_it(self):
        set_number("unverified_account_delete_days", 1)
        old = self.aged("star@example.com", 31)
        call_command("sweep_wedding_answers", stdout=StringIO())
        self.assertTrue(User.objects.filter(pk=old.pk).exists())
        build = (settings.BASE_DIR / "build.sh").read_text(encoding="utf-8")
        self.assertIn("python manage.py sweep_wedding_answers || echo", build)

    def test_purge_command_deletes_old_answers_and_dry_run_only_counts(self):
        set_number("unverified_account_delete_days", 0)
        old = self.aged("star@example.com", 31)
        out = StringIO()
        call_command("purge_unverified_accounts", "--dry-run", stdout=out)
        self.assertIn("Would delete the wedding answers of 1 accounts", out.getvalue())
        self.assertIsNotNone(self.stored(old.email))
        out = StringIO()
        call_command("purge_unverified_accounts", stdout=out)
        self.assertIn("Deleted the wedding answers of 1 accounts", out.getvalue())
        self.assertNotIn("@", out.getvalue())
        self.assertEqual(self.stored(old.email), EXPIRED)

    def test_nobody_on_the_team_filters_by_the_answers_through_the_address(self):
        self.register(wedding=self.wedding())
        moderator = make_staff("moderator@example.com")
        moderator.groups.add(Group.objects.get(name="moderator"))
        boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        for person in (moderator, boss):
            self.client.force_login(person)
            self.assertEqual(self.client.get("/admin/accounts/user/").status_code, 200)
            for lookup in (
                "wedding_answers__wedding__title__startswith=К",
                "wedding_answers__wedding__budget_total__startswith=12",
                "wedding_answers__has_key=wedding",
                "wedding_answers__icontains=К",
                "wedding_answers__isnull=False",
            ):
                with self.subTest(person=person.email, lookup=lookup):
                    page = self.client.get(f"/admin/accounts/user/?{lookup}")
                    self.assertEqual(page.status_code, 400)

    def test_answers_are_not_in_the_admin_letters_or_email_log(self):
        self.register(wedding=self.wedding())
        user = User.objects.get()
        boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.client.force_login(boss)
        for address in ("/admin/accounts/user/", f"/admin/accounts/user/{user.pk}/change/"):
            page = self.client.get(address)
            self.assertEqual(page.status_code, 200)
            self.assertNotContains(page, "Калина")
            self.assertNotContains(page, "wedding_answers")
        letters = [f"{letter.subject} {letter.body}" for letter in django_mail.outbox]
        logged = [f"{row.template_key} {row.error}" for row in EmailLog.objects.all()]
        self.assertNotIn("Калина", " ".join(letters + logged))
