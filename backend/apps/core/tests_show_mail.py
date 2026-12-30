"""Командата show_mail: казва кое липсва за писмата и никога не показва стойност."""

from io import StringIO

from django.core.management import call_command
from django.test import SimpleTestCase, override_settings

SMTP = "django.core.mail.backends.smtp.EmailBackend"
LOGIN = "login-9f3a71@smtp-service.test"
KEY = "key-4c1d8e52b7a0f6e3"
SENDER = "hello@weddings-site.test"


def said(**settings):
    out = StringIO()
    with override_settings(EMAIL_BACKEND=SMTP, **settings):
        call_command("show_mail", stdout=out)
    return out.getvalue()


class ShowMailTests(SimpleTestCase):
    def test_everything_filled_says_on_and_shows_no_value(self):
        text = said(
            EMAIL_HOST="smtp.mail-service.test",
            EMAIL_HOST_USER=LOGIN,
            EMAIL_HOST_PASSWORD=KEY,
            DEFAULT_FROM_EMAIL=f"svatbataMI <{SENDER}>",
        )
        self.assertIn("letters are ON", text)
        self.assertNotIn("MISSING", text)
        # Имената — да; стойностите — никога.
        for secret in (LOGIN, KEY, SENDER, "smtp.mail-service.test"):
            self.assertNotIn(secret, text)

    def test_each_missing_setting_is_named(self):
        full = {
            "EMAIL_HOST": "smtp.mail-service.test",
            "EMAIL_HOST_USER": LOGIN,
            "EMAIL_HOST_PASSWORD": KEY,
            "DEFAULT_FROM_EMAIL": SENDER,
        }
        for name in ("EMAIL_HOST", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD"):
            with self.subTest(name=name):
                text = said(**{**full, name: "  "})
                self.assertIn(f"{name} is MISSING", text)
                self.assertIn("letters are OFF", text)
                self.assertEqual(text.count("is MISSING"), 1)

    def test_a_sender_that_is_not_an_address_is_said(self):
        for sender in ("svatbataMI", "svatbataMI <no-reply@localhost>", ""):
            with self.subTest(sender=sender):
                text = said(
                    EMAIL_HOST="smtp.mail-service.test",
                    EMAIL_HOST_USER=LOGIN,
                    EMAIL_HOST_PASSWORD=KEY,
                    DEFAULT_FROM_EMAIL=sender,
                )
                self.assertIn("DEFAULT_FROM_EMAIL is MISSING or is not an e-mail address", text)
                self.assertIn("letters are OFF", text)

    def test_a_server_without_a_mail_service_says_so(self):
        out = StringIO()
        with override_settings(EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend"):
            call_command("show_mail", stdout=out)
        self.assertIn("does not send through a mail service", out.getvalue())
        self.assertNotIn("letters are", out.getvalue())
