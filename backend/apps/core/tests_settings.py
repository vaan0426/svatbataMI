"""Стойностите, които човек поставя на ръка в настройките на Render.

Празно място, нов ред или кавички около поставена стойност не бива да развалят
работещ сайт мълчаливо: или се изчистват, или качването спира с ясно обяснение
(и на живо остава предишната версия).
"""

import json
import os
import subprocess
import sys
from io import StringIO
from unittest import mock

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.db import connection
from django.test import SimpleTestCase, TestCase

from config.settings import env_database_url, env_text, without_quotes

URL = "postgresql://user:p4ss-w0rd@ep-test-pooler.example.com/db?sslmode=require"


class EnvTextTests(SimpleTestCase):
    def value(self, raw):
        with mock.patch.dict(os.environ, {"SOME_TEXT": raw}):
            return env_text("SOME_TEXT", "default")

    def test_spaces_new_lines_and_quotes_around_the_value_are_dropped(self):
        for raw in ("key-123", " key-123 ", "key-123\n", "\tkey-123\r\n", '"key-123"', "'key-123'",
                    ' "key-123" \n', '" key-123 "'):
            with self.subTest(raw=raw):
                self.assertEqual(self.value(raw), "key-123")

    def test_signs_inside_the_value_stay(self):
        self.assertEqual(self.value("a b"), "a b")
        self.assertEqual(self.value('svatbataMI "x" <a@example.com>'), 'svatbataMI "x" <a@example.com>')
        # Кавичка само от едната страна е част от стойността.
        self.assertEqual(self.value('"key-123'), '"key-123')
        self.assertEqual(self.value("\"key-123'"), "\"key-123'")

    def test_empty_means_the_default(self):
        for raw in ("", "   ", "\n", '""', "' '"):
            with self.subTest(raw=raw):
                self.assertEqual(self.value(raw), "default")
        with mock.patch.dict(os.environ):
            os.environ.pop("SOME_TEXT", None)
            self.assertEqual(env_text("SOME_TEXT"), "")

    def test_without_quotes_takes_one_pair_only(self):
        self.assertEqual(without_quotes("''a''"), "'a'")
        self.assertEqual(without_quotes('"'), '"')


class DatabaseUrlTests(SimpleTestCase):
    def value(self, raw):
        with mock.patch.dict(os.environ, {"DATABASE_URL": raw}):
            return env_database_url()

    def test_the_link_is_taken_however_it_was_pasted(self):
        for raw in (
            URL,
            f"  {URL}  ",
            f"{URL}\n",
            f'"{URL}"',
            f"'{URL}'",
            # Така го показва Neon в „Connect“, ако е избрано psql.
            f"psql '{URL}'",
            f'psql "{URL}"',
            f" psql   '{URL}' \n",
            f"PSQL {URL}",
        ):
            with self.subTest(raw=raw.replace(URL, "<url>")):
                self.assertEqual(self.value(raw), URL)
        self.assertEqual(self.value(URL.replace("postgresql://", "postgres://")),
                         URL.replace("postgresql://", "postgres://"))

    def test_empty_means_no_database_link(self):
        for raw in ("", "   ", "\n", '""'):
            with self.subTest(raw=raw):
                self.assertEqual(self.value(raw), "")

    def test_something_else_stops_with_a_reason_that_does_not_show_the_value(self):
        secret = "p4ss-w0rd"
        for raw in (
            "ep-test-pooler.example.com",
            f"user:{secret}@ep-test-pooler.example.com/db",
            f"mysql://user:{secret}@example.com/db",
            f"https://user:{secret}@example.com/db",
            # На два реда или с празно място по средата.
            URL.replace("/db", "/db\n"),
            URL.replace("@", " @"),
            f"DATABASE_URL={URL}",
            # Поставена е само командата, без самата връзка.
            "psql ",
            "psql ''",
        ):
            with self.subTest(raw=raw.replace(secret, "<secret>")):
                with self.assertRaises(ImproperlyConfigured) as raised:
                    self.value(raw)
                message = str(raised.exception)
                self.assertNotIn(secret, message)
                self.assertNotIn("example.com", message)
                self.assertIn("DATABASE_URL", message)
                self.assertIn("postgresql://", message)


def settings_with(**env) -> subprocess.CompletedProcess:
    """Зарежда настройките наново, в отделен процес, с дадените стойности от средата."""
    names = ("EMAIL_HOST", "EMAIL_PORT", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD",
             "DEFAULT_FROM_EMAIL", "FRONTEND_URL", "DATABASE_URL")
    script = (
        "import json; from config import settings as s; "
        f"print(json.dumps({{n: getattr(s, n) for n in {names!r} if n != 'DATABASE_URL'}}))"
    )
    base = {key: value for key, value in os.environ.items() if key not in names}
    # Празна стойност в средата пази backend/.env да не се намеси в пробата.
    # PYTHONIOENCODING: на Windows детето иначе пише кирилицата с буквите на
    # системата и изходът му не може да се прочете като UTF-8.
    full = {
        **base,
        **{name: "" for name in names},
        "DEBUG": "true",
        "PYTHONIOENCODING": "utf-8",
        **env,
    }
    return subprocess.run(
        [sys.executable, "-c", script],
        cwd=settings.BASE_DIR, env=full, capture_output=True, text=True, encoding="utf-8",
        timeout=60,
    )


class PastedSettingsTests(SimpleTestCase):
    def test_mail_values_are_cleaned_before_they_reach_the_mail_service(self):
        done = settings_with(
            EMAIL_HOST=" smtp.example.com \n",
            EMAIL_PORT=' "2525" ',
            EMAIL_HOST_USER='"login@example.com"',
            EMAIL_HOST_PASSWORD="a-long-test-key\n",
            DEFAULT_FROM_EMAIL=" hello@example.com ",
            FRONTEND_URL=' "https://site.example.com/" ',
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        values = json.loads(done.stdout)
        self.assertEqual(values["EMAIL_HOST"], "smtp.example.com")
        self.assertEqual(values["EMAIL_PORT"], 2525)
        self.assertEqual(values["EMAIL_HOST_USER"], "login@example.com")
        self.assertEqual(values["EMAIL_HOST_PASSWORD"], "a-long-test-key")
        # Гол адрес получава името на сайта отпред.
        self.assertEqual(values["DEFAULT_FROM_EMAIL"], "svatbataMI <hello@example.com>")
        self.assertEqual(values["FRONTEND_URL"], "https://site.example.com")

    def test_the_site_address_may_start_with_capital_letters(self):
        done = settings_with(FRONTEND_URL="HTTPS://Site.Example.com/")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout)["FRONTEND_URL"], "HTTPS://Site.Example.com")

    def test_a_sender_with_a_name_is_left_as_written(self):
        done = settings_with(DEFAULT_FROM_EMAIL="Сватбата ми <hello@example.com>")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(
            json.loads(done.stdout)["DEFAULT_FROM_EMAIL"], "Сватбата ми <hello@example.com>"
        )

    def test_without_values_the_fallbacks_stay(self):
        done = settings_with()
        self.assertEqual(done.returncode, 0, done.stderr)
        values = json.loads(done.stdout)
        self.assertEqual(values["EMAIL_PORT"], 587)
        self.assertEqual(values["DEFAULT_FROM_EMAIL"], "svatbataMI <no-reply@localhost>")
        self.assertTrue(values["FRONTEND_URL"].startswith("http"))

    def test_a_site_address_without_https_stops_the_start(self):
        for raw in ("site.example.com", "https://site.example .com", "www.site.example.com/",
                    "ftp://site.example.com"):
            with self.subTest(raw=raw):
                done = settings_with(FRONTEND_URL=raw)
                self.assertNotEqual(done.returncode, 0)
                self.assertIn("FRONTEND_URL", done.stderr)

    def test_a_wrong_database_link_stops_the_start_without_showing_it(self):
        done = settings_with(DATABASE_URL="user:p4ss-w0rd@ep-test.example.com/db")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("DATABASE_URL", done.stderr)
        self.assertNotIn("p4ss-w0rd", done.stderr + done.stdout)


class ShowDatabaseTests(TestCase):
    def test_it_names_the_kind_of_database_and_nothing_else(self):
        out = StringIO()
        call_command("show_database", stdout=out)
        text = out.getvalue()
        expected = "PostgreSQL" if connection.vendor == "postgresql" else "temporary file"
        self.assertIn(expected, text)
        self.assertEqual(len(text.strip().splitlines()), 1)
        name = str(settings.DATABASES["default"].get("NAME", ""))
        for hidden in (settings.DATABASES["default"].get("PASSWORD"),
                       settings.DATABASES["default"].get("HOST"), name):
            if hidden:
                self.assertNotIn(str(hidden), text)
