"""Проби за писмата: apps/core/mail.py и дневникът core.EmailLog."""

from unittest import mock

from django.conf import settings
from django.core import mail as django_mail
from django.db import DatabaseError, transaction
from django.template import TemplateDoesNotExist
from django.template.loader import get_template
from django.test import TestCase, override_settings
from django.utils import translation

from apps.accounts.models import User

from . import mail
from .models import EmailLog, EmailStatus

TOKEN = "tayna-ot-vrazkata-1234567890"
URL = f"https://svatbatami.example/verify-email?token={TOKEN}&next=home"
CONTEXT = {"url": URL, "hours": 48}
TO = "maria@example.com"

BROKEN_BACKEND = "apps.core.tests_mail.BrokenBackend"


class BrokenBackend:
    """Пощенска услуга, която отказва и в грешката си повтаря писмото."""

    def __init__(self, *args, **kwargs):
        pass

    def send_messages(self, messages):
        raise ConnectionError(f"the server refused the message with {messages[0].body}")


class SendTests(TestCase):
    def test_letter_is_rendered_sent_and_logged(self):
        self.assertIs(mail.send("verify_email", TO, CONTEXT), True)

        self.assertEqual(len(django_mail.outbox), 1)
        letter = django_mail.outbox[0]
        self.assertEqual(letter.to, [TO])
        self.assertEqual(letter.from_email, settings.DEFAULT_FROM_EMAIL)
        self.assertEqual(letter.subject, "Confirm your e-mail address for svatbataMI")
        self.assertIn("The link works for 48 hours.", letter.body)

        log = EmailLog.objects.get()
        self.assertEqual(
            (log.template_key, log.recipient, log.status, log.error),
            ("verify_email", TO, EmailStatus.SENT, ""),
        )
        self.assertIsNotNone(log.created_at)

    def test_link_arrives_exactly_as_it_was_given(self):
        # Писмото е обикновен текст: „&“ във връзката не става „&amp;“.
        for key in mail.TEMPLATES:
            with self.subTest(key=key):
                django_mail.outbox.clear()
                mail.send(key, TO, CONTEXT)
                self.assertIn(f"\n{URL}\n", django_mail.outbox[0].body)

    def test_there_are_exactly_three_letters_and_each_has_both_templates(self):
        self.assertEqual(mail.TEMPLATES, ("verify_email", "reset_password", "paid_part_on"))
        for key in mail.TEMPLATES:
            with self.subTest(key=key):
                get_template(f"mail/{key}.subject.txt")
                get_template(f"mail/{key}.body.txt")
                self.assertIs(mail.send(key, TO, CONTEXT), True)
        subjects = [letter.subject for letter in django_mail.outbox]
        self.assertEqual(len(set(subjects)), 3)
        for subject in subjects:
            self.assertNotIn("\n", subject)
            self.assertTrue(subject)

    def test_one_hour_is_written_in_the_singular(self):
        mail.send("reset_password", TO, {"url": URL, "hours": 1})
        self.assertIn("The link works for 1 hour and only once.", django_mail.outbox[0].body)

    def test_log_keeps_neither_the_body_nor_the_link(self):
        mail.send("reset_password", TO, CONTEXT)
        columns = {field.name for field in EmailLog._meta.get_fields()}
        self.assertEqual(
            columns, {"id", "template_key", "recipient", "status", "error", "created_at"}
        )
        stored = " ".join(str(value) for value in EmailLog.objects.values_list().get())
        self.assertNotIn(TOKEN, stored)
        self.assertNotIn("https://", stored)

    def test_unknown_letter_is_not_sent_and_is_logged_as_failed(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            self.assertIs(mail.send("no_such_letter", TO, CONTEXT), False)
        self.assertEqual(django_mail.outbox, [])
        log = EmailLog.objects.get()
        self.assertEqual((log.status, log.error), (EmailStatus.FAILED, "unknown template"))

    @override_settings(EMAIL_BACKEND=BROKEN_BACKEND)
    def test_failure_of_the_mail_service_never_reaches_the_caller(self):
        with self.assertLogs("apps.core.mail", level="WARNING") as logged:
            self.assertIs(mail.send("verify_email", TO, CONTEXT), False)
        log = EmailLog.objects.get()
        self.assertEqual((log.template_key, log.recipient), ("verify_email", TO))
        self.assertEqual(log.status, EmailStatus.FAILED)
        self.assertIn("ConnectionError", log.error)
        # Услугата е повторила писмото в грешката си; връзката пак не е записана.
        self.assertNotIn(TOKEN, log.error)
        self.assertNotIn(TOKEN, " ".join(logged.output))

    def test_failure_to_render_never_reaches_the_caller_and_leaks_nothing(self):
        broken = TemplateDoesNotExist(f"cannot render {URL}")
        with mock.patch.object(mail, "render_to_string", side_effect=broken):
            with self.assertLogs("apps.core.mail", level="WARNING") as logged:
                self.assertIs(mail.send("verify_email", TO, CONTEXT), False)
        self.assertEqual(django_mail.outbox, [])
        log = EmailLog.objects.get()
        self.assertEqual((log.status, log.error), ("failed", "render: TemplateDoesNotExist"))
        self.assertNotIn(TOKEN, " ".join(logged.output))

    def test_missing_number_of_hours_does_not_break_the_caller(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            self.assertIs(mail.send("verify_email", TO, {"url": URL}), False)
        self.assertEqual(EmailLog.objects.get().status, EmailStatus.FAILED)

    def test_failure_to_write_the_log_never_reaches_the_caller(self):
        with mock.patch.object(EmailLog.objects, "create", side_effect=DatabaseError("down")):
            with self.assertLogs("apps.core.mail", level="ERROR"):
                self.assertIs(mail.send("verify_email", TO, CONTEXT), True)
        self.assertEqual(len(django_mail.outbox), 1)
        self.assertFalse(EmailLog.objects.exists())

    def test_strange_recipient_does_not_break_the_caller(self):
        for to in ("", "not-an-address\nBcc: x@example.com", None):
            with self.subTest(to=to), self.assertLogs("apps.core.mail", level="WARNING"):
                self.assertIs(mail.send("verify_email", to, CONTEXT), False)
        self.assertEqual(django_mail.outbox, [])

    def test_language_of_the_recipient_is_accepted_and_an_unknown_one_is_ignored(self):
        for language in ("bg", "en", "xx", ""):
            with self.subTest(language=language):
                self.assertIs(mail.send("verify_email", TO, CONTEXT, language=language), True)

    def test_tests_send_nothing_outside(self):
        self.assertEqual(settings.EMAIL_BACKEND, "django.core.mail.backends.locmem.EmailBackend")


class SendLaterTests(TestCase):
    """Писмо, което заявката не чака: тръгва след нея, в отделна нишка."""

    def background(self):
        """Както е на сървъра: писмата тръгват извън заявката."""
        switched = override_settings(MAIL_IN_BACKGROUND=True)
        switched.enable()
        self.addCleanup(switched.disable)

    def catch_threads(self):
        """Нишките не се пускат наистина: връща списъка с приготвените."""
        patcher = mock.patch.object(mail.threading, "Thread")
        thread_class = patcher.start()
        self.addCleanup(patcher.stop)
        return thread_class

    def run_thread(self, thread_class, index=0):
        kwargs = thread_class.call_args_list[index].kwargs
        kwargs["target"](*kwargs["args"])

    def test_in_tests_the_letter_goes_at_once(self):
        self.assertIs(settings.MAIL_IN_BACKGROUND, False)
        self.assertIsNone(mail.send_later("verify_email", TO, CONTEXT))
        self.assertEqual(len(django_mail.outbox), 1)
        self.assertEqual(EmailLog.objects.get().status, EmailStatus.SENT)

    def test_real_setting_sends_outside_the_request(self):
        # При пробите е изключено, затова тук се гледа самият файл с настройките.
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        self.assertIn("MAIL_IN_BACKGROUND = not TESTING", source)

    def test_caller_does_not_wait_for_the_letter(self):
        self.background()
        threads = self.catch_threads()
        with mock.patch.object(mail, "send") as send:
            with self.captureOnCommitCallbacks(execute=True) as callbacks:
                self.assertIsNone(mail.send_later("verify_email", TO, CONTEXT, language="en"))
                # Докато операцията не е приключила, нищо не е тръгнало.
                threads.assert_not_called()
            self.assertEqual(len(callbacks), 1)
            # След нея е пусната нишка — а самото пращане още не е станало.
            threads.assert_called_once()
            threads.return_value.start.assert_called_once_with()
            send.assert_not_called()
        self.assertEqual(django_mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())

        # Нишката праща писмото и оставя ред в дневника, както обикновено.
        with mock.patch.object(mail.connections, "close_all"):
            self.run_thread(threads)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, [TO])
        self.assertIn(URL, letter.body)
        log = EmailLog.objects.get()
        self.assertEqual((log.template_key, log.recipient, log.status), ("verify_email", TO, "sent"))

    def test_no_letter_when_the_work_is_rolled_back(self):
        self.background()
        threads = self.catch_threads()
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            try:
                with transaction.atomic():
                    mail.send_later("verify_email", TO, CONTEXT)
                    raise RuntimeError("the request failed")
            except RuntimeError:
                pass
        self.assertEqual(callbacks, [])
        threads.assert_not_called()
        self.assertEqual(django_mail.outbox, [])

    def test_language_of_the_request_is_taken_before_the_thread_starts(self):
        self.background()
        threads = self.catch_threads()
        with self.captureOnCommitCallbacks(execute=True):
            with translation.override("en"):
                mail.send_later("verify_email", TO, CONTEXT)
            mail.send_later("verify_email", TO, CONTEXT, language="bg")
        languages = [call.kwargs["args"][3] for call in threads.call_args_list]
        self.assertEqual(languages, ["en", "bg"])
        # Каквото е подадено за писмото, е копирано: по-късна промяна не го пипа.
        context = dict(CONTEXT)
        with self.captureOnCommitCallbacks(execute=True):
            mail.send_later("verify_email", TO, context)
        context["url"] = "https://drugo.example/"
        self.assertEqual(threads.call_args_list[2].kwargs["args"][2], CONTEXT)

    def test_thread_closes_its_database_connection_and_never_dies_loudly(self):
        with mock.patch.object(mail.connections, "close_all") as close_all:
            mail._send_and_close("verify_email", TO, dict(CONTEXT), "en")
            close_all.assert_called_once_with()
            self.assertEqual(len(django_mail.outbox), 1)

            close_all.reset_mock()
            with mock.patch.object(mail, "send", side_effect=RuntimeError("boom")):
                with self.assertLogs("apps.core.mail", level="ERROR"):
                    mail._send_and_close("verify_email", TO, dict(CONTEXT), "en")
            close_all.assert_called_once_with()

    def test_failure_of_the_mail_service_stays_in_the_log(self):
        self.background()
        threads = self.catch_threads()
        with self.captureOnCommitCallbacks(execute=True):
            mail.send_later("reset_password", TO, CONTEXT)
        with override_settings(EMAIL_BACKEND=BROKEN_BACKEND):
            with mock.patch.object(mail.connections, "close_all"):
                with self.assertLogs("apps.core.mail", level="WARNING"):
                    self.run_thread(threads)
        log = EmailLog.objects.get()
        self.assertEqual((log.template_key, log.status), ("reset_password", EmailStatus.FAILED))
        self.assertNotIn(TOKEN, log.error)


class EmailLogAdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.log = EmailLog.objects.create(
            template_key="verify_email", recipient=TO, status=EmailStatus.SENT
        )

    def setUp(self):
        self.client.force_login(self.boss)

    def test_log_is_listed(self):
        response = self.client.get("/admin/core/emaillog/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, TO)

    def test_log_is_read_only_even_for_the_main_administrator(self):
        base = "/admin/core/emaillog/"
        self.assertEqual(self.client.get(f"{base}add/").status_code, 403)
        changed = self.client.post(
            f"{base}{self.log.pk}/change/",
            {"template_key": "x", "recipient": "x@example.com", "status": "failed"},
        )
        self.assertEqual(changed.status_code, 403)
        deleted = self.client.post(f"{base}{self.log.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        self.log.refresh_from_db()
        self.assertEqual((self.log.template_key, self.log.recipient), ("verify_email", TO))
