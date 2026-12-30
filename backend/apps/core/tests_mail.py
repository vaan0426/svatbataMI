"""Проби за писмата: apps/core/mail.py и дневникът core.EmailLog."""

import re
from datetime import date
from io import StringIO
from unittest import mock

from django.conf import settings
from django.core import mail as django_mail
from django.core.management import call_command
from django.db import DatabaseError, transaction
from django.template import TemplateDoesNotExist
from django.template.loader import get_template
from django.test import SimpleTestCase, TestCase, override_settings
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
        # Без език на получателя писмото е на езика на сайта — български.
        # (Тази проба по-рано чакаше английски: писмата нямаха превод.)
        self.assertIs(mail.send("verify_email", TO, CONTEXT), True)

        self.assertEqual(len(django_mail.outbox), 1)
        letter = django_mail.outbox[0]
        self.assertEqual(letter.to, [TO])
        self.assertEqual(letter.from_email, settings.DEFAULT_FROM_EMAIL)
        self.assertEqual(letter.subject, "Потвърдете имейла си в svatbataMI")
        self.assertIn("Връзката важи 48 часа.", letter.body)

        log = EmailLog.objects.get()
        self.assertEqual(
            (log.template_key, log.recipient, log.status, log.error),
            ("verify_email", TO, EmailStatus.SENT, ""),
        )
        self.assertIsNotNone(log.created_at)

    def test_nothing_is_written_to_the_trial_accounts(self):
        for to in ("demo@svatbatami.example", " Rest@SVATBATAMI.example "):
            with self.subTest(to=to):
                self.assertIs(mail.send("verify_email", to, CONTEXT), False)
                mail.send_later("verify_email", to, CONTEXT)
                # И на живо: нищо не остава да чака края на операцията.
                with override_settings(MAIL_IN_BACKGROUND=True):
                    with self.captureOnCommitCallbacks() as waiting:
                        mail.send_later("verify_email", to, CONTEXT)
                self.assertEqual(waiting, [])
        self.assertEqual(django_mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())
        # Подобен домейн не е пробен.
        self.assertIs(mail.send("verify_email", "a@xsvatbatami.example", CONTEXT), True)

    def test_link_arrives_exactly_as_it_was_given(self):
        # Писмото е обикновен текст: „&“ във връзката не става „&amp;“.
        for key in WITH_LINK:
            with self.subTest(key=key):
                django_mail.outbox.clear()
                mail.send(key, TO, context_of(key))
                self.assertIn(f"\n{URL}\n", django_mail.outbox[0].body)

    def test_every_letter_is_listed_and_has_both_templates(self):
        self.assertEqual(
            mail.TEMPLATES,
            (
                "verify_email",
                "reset_password",
                "paid_part_on",
                "firm_approved",
                "firm_returned",
                "firm_hidden",
                "firm_change_approved",
                "firm_change_returned",
                "report_received",
                "report_decision",
                "report_decision_firm",
                "inquiry_new",
                "offer_new",
                "offer_decided",
                "business_decision",
                "deal_new",
                "deal_cancelled",
                "deal_cancelled_firm",
                "deal_mark",
                "deal_mark_firm",
                "partner_invitation",
                "partner_joined",
            ),
        )
        for key in mail.TEMPLATES:
            with self.subTest(key=key):
                get_template(f"mail/{key}.subject.txt")
                get_template(f"mail/{key}.body.txt")
                self.assertIs(mail.send(key, TO, context_of(key)), True)
        subjects = [letter.subject for letter in django_mail.outbox]
        self.assertEqual(len(set(subjects)), len(mail.TEMPLATES))
        for subject in subjects:
            self.assertNotIn("\n", subject)
            self.assertTrue(subject)

    def test_one_hour_is_written_in_the_singular(self):
        mail.send("reset_password", TO, {"url": URL, "hours": 1}, language="en")
        self.assertIn("The link works for 1 hour and only once.", django_mail.outbox[0].body)
        mail.send("reset_password", TO, {"url": URL, "hours": 1}, language="bg")
        self.assertIn("Връзката важи 1 час и само веднъж.", django_mail.outbox[1].body)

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

    def test_language_of_the_recipient_is_decided_before_the_thread_starts(self):
        # Решава езикът на получателя, не този на заявката: без език на
        # получателя писмото е на български, дори заявката да е на английски.
        # (По-рано тази проба чакаше езика на заявката — „en“.)
        self.background()
        threads = self.catch_threads()
        with self.captureOnCommitCallbacks(execute=True):
            with translation.override("en"):
                mail.send_later("verify_email", TO, CONTEXT)
            mail.send_later("verify_email", TO, CONTEXT, language="bg")
            with translation.override("bg"):
                mail.send_later("verify_email", TO, CONTEXT, language="en")
        languages = [call.kwargs["args"][3] for call in threads.call_args_list]
        self.assertEqual(languages, ["bg", "bg", "en"])
        # Каквото е подадено за писмото, е копирано: по-късна промяна не го пипа.
        context = dict(CONTEXT)
        with self.captureOnCommitCallbacks(execute=True):
            mail.send_later("verify_email", TO, context)
        context["url"] = "https://drugo.example/"
        self.assertEqual(threads.call_args_list[3].kwargs["args"][2], CONTEXT)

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


# --- Езикът на писмата ------------------------------------------------------------------

# Изреченията на писмата на английски (изворът на превода).
ENGLISH = {
    "verify_email": (
        "Confirm your e-mail address for svatbataMI",
        "Hello,",
        "Please confirm your e-mail address for svatbataMI by opening this link:",
        "The link works for 48 hours.",
        "Until you confirm the address, you can only look around the site.",
        "If you did not create an account at svatbataMI, you can ignore this letter.",
    ),
    "reset_password": (
        "A new password for svatbataMI",
        "Hello,",
        "Someone asked for a new password for your svatbataMI account.",
        "The link works for 48 hours and only once.",
        "If it was not you, ignore this letter: your password stays the same.",
    ),
    "paid_part_on": (
        "The paid part of svatbataMI is switched on",
        "Hello,",
        "The paid part of svatbataMI is now switched on for you.",
        "Thank you!",
    ),
    "firm_approved": (
        "Your firm page on svatbataMI is approved",
        "Hello,",
        "The team approved the page of your firm",
        "Couples can see it now.",
        "What the team wrote:",
    ),
    "firm_returned": (
        "Your firm page on svatbataMI needs corrections",
        "Hello,",
        "for corrections.",
        "Couples do not see it until it is approved.",
        "What needs to be corrected:",
    ),
    "firm_hidden": (
        "Your firm page on svatbataMI is hidden",
        "Hello,",
        "The team hid the page of your firm",
        "Couples do not see it.",
        "Why:",
    ),
    "firm_change_approved": (
        "The new details of your firm on svatbataMI are approved",
        "Hello,",
        "The team approved the new details of your firm",
        "Couples will see them on the site. If the page still shows the old ones, open it again a little later.",
        "What the team wrote:",
    ),
    "firm_change_returned": (
        "The change of your firm on svatbataMI was not accepted",
        "Hello,",
        "The team did not accept the change of the name, town or address",
        "Your page stays as it was, with the details approved earlier.",
        "You can change them again in “My firm” on the site.",
    ),
    "report_received": (
        "We received your report to svatbataMI",
        "Hello,",
        "We received your report number 7.",
        "We will answer by",
    ),
    "report_decision": (
        "A decision on your report to svatbataMI",
        "Hello,",
        "The team decided on your report number 7.",
        "The team agrees with the report.",
        "The reasons:",
    ),
    "report_decision_firm": (
        "A decision on a report about your firm on svatbataMI",
        "Hello,",
        "The team looked at a report about the page of your firm",
        "The team agrees with the report.",
        "The reasons:",
    ),
    "inquiry_new": (
        "A new inquiry for your firm on svatbataMI",
        "Hello,",
        "A couple sent an inquiry to your firm",
        "Open the site to see it and to answer:",
    ),
    "offer_new": (
        "You have an offer on svatbataMI",
        "Hello,",
        "sent you an offer.",
        "Open the site to see it and to answer:",
    ),
    "offer_decided": (
        "Your offer on svatbataMI has an answer",
        "Hello,",
        "The couple accepted the offer of your firm",
        "The accepted offer is now a deal with a locked text",
        "Open the site to see it:",
    ),
    "business_decision": (
        "A firm declined your inquiry on svatbataMI",
        "Hello,",
        "declined your inquiry.",
        "You can ask another firm.",
    ),
    "deal_new": (
        "You have a deal on svatbataMI",
        "You have a deal with the firm “Зала Липа”.",
        "Open the site to see it:",
    ),
    "deal_cancelled": (
        "A deal of yours on svatbataMI is cancelled",
        "The firm “Зала Липа” cancelled your deal.",
    ),
    "deal_cancelled_firm": (
        "A deal of your firm on svatbataMI is cancelled",
        "The couple cancelled the deal with your firm “Зала Липа”.",
    ),
    "deal_mark": (
        "A sum on your deal waits for your confirmation on svatbataMI",
        "The firm “Зала Липа” marked a sum on your deal.",
        "Open the site to confirm it:",
    ),
    "deal_mark_firm": (
        "A sum waits for the confirmation of your firm on svatbataMI",
        "The couple marked a sum on the deal with your firm “Зала Липа”.",
    ),
    "partner_invitation": (
        "An invitation to plan a wedding together",
        "Hello,",
        "Someone invites you to plan your wedding together at svatbataMI.",
        "You need a profile with this same e-mail address.",
        "The invitation can be accepted until 13.01.2027 at the latest, that day included.",
        "Nothing happens unless you accept.",
    ),
    "partner_joined": (
        "Your invitation was accepted",
        "Hello,",
        "The person you invited accepted your invitation",
        "you can end the access there at any time.",
    ),
}
BULGARIAN = {
    "verify_email": (
        "Потвърдете имейла си в svatbataMI",
        "Здравейте,",
        "Моля, потвърдете имейла си в svatbataMI, като отворите тази връзка:",
        "Връзката важи 48 часа.",
        "Докато не потвърдите имейла, можете само да разглеждате сайта.",
        "Ако не сте правили профил в svatbataMI, просто не обръщайте внимание на това писмо.",
    ),
    "reset_password": (
        "Нова парола за svatbataMI",
        "Здравейте,",
        "Някой поиска нова парола за Вашия профил в svatbataMI.",
        "Връзката важи 48 часа и само веднъж.",
        "паролата Ви остава същата.",
    ),
    "paid_part_on": (
        "Платената част на svatbataMI е включена",
        "Здравейте,",
        "Платената част на svatbataMI вече е включена за Вас.",
        "Благодарим Ви!",
    ),
    "firm_approved": (
        "Страницата на фирмата Ви в svatbataMI е одобрена",
        "Здравейте,",
        "Екипът одобри страницата на фирмата Ви „Зала Липа“.",
        "Младоженците вече могат да я виждат.",
        "Какво написа екипът:",
    ),
    "firm_returned": (
        "Страницата на фирмата Ви в svatbataMI има нужда от поправка",
        "Здравейте,",
        "Екипът върна за поправка страницата на фирмата Ви „Зала Липа“.",
        "Младоженците не я виждат, докато не бъде одобрена.",
        "Какво трябва да се поправи:",
    ),
    "firm_hidden": (
        "Страницата на фирмата Ви в svatbataMI е скрита",
        "Здравейте,",
        "Екипът скри страницата на фирмата Ви „Зала Липа“.",
        "Младоженците не я виждат.",
        "Защо:",
    ),
    "firm_change_approved": (
        "Новите данни на фирмата Ви в svatbataMI са одобрени",
        "Здравейте,",
        "Екипът одобри новите данни на фирмата Ви „Зала Липа“.",
        "Младоженците ще ги виждат на сайта. Ако на страницата още виждате старите данни, отворете я отново малко по-късно.",
        "Какво написа екипът:",
    ),
    "firm_change_returned": (
        "Промяната за фирмата Ви в svatbataMI не е приета",
        "Здравейте,",
        "Екипът не прие промяната на името, града или адреса на фирмата Ви „Зала Липа“.",
        "Страницата Ви остава каквато беше, с одобрените по-рано данни.",
        "Може да ги промените отново в „Моята фирма“ на сайта.",
    ),
    "report_received": (
        "Получихме сигнала Ви до svatbataMI",
        "Здравейте,",
        "Получихме сигнала Ви с номер 7.",
        "Ще отговорим до",
    ),
    "report_decision": (
        "Решение по сигнала Ви до svatbataMI",
        "Здравейте,",
        "Екипът взе решение по сигнала Ви с номер 7.",
        "Екипът приема сигнала.",
        "Мотиви:",
    ),
    "report_decision_firm": (
        "Решение по сигнал за фирмата Ви в svatbataMI",
        "Здравейте,",
        "Екипът разгледа сигнал за страницата на фирмата Ви „Зала Липа“.",
        "Екипът приема сигнала.",
        "Мотиви:",
    ),
    "inquiry_new": (
        "Ново запитване към фирмата Ви в svatbataMI",
        "Здравейте,",
        "Младоженци изпратиха запитване до фирмата Ви „Зала Липа“.",
        "Отворете сайта, за да го видите и да отговорите:",
    ),
    "offer_new": (
        "Имате оферта в svatbataMI",
        "Здравейте,",
        "Фирма „Зала Липа“ Ви изпрати оферта.",
        "Отворете сайта, за да го видите и да отговорите:",
    ),
    "offer_decided": (
        "Има отговор по офертата Ви в svatbataMI",
        "Здравейте,",
        "Младоженците приеха офертата на фирмата Ви „Зала Липа“.",
        "Приетата оферта вече е сделка със заключен текст",
        "Отворете сайта, за да видите:",
    ),
    "business_decision": (
        "Фирма отказа запитването Ви в svatbataMI",
        "Здравейте,",
        "Фирма „Зала Липа“ отказа запитването Ви.",
        "Можете да попитате друга фирма.",
    ),
    "deal_new": (
        "Имате сделка в svatbataMI",
        "Здравейте,",
        "Имате сделка с фирма „Зала Липа“.",
        "Отворете сайта, за да видите:",
    ),
    "deal_cancelled": (
        "Ваша сделка в svatbataMI е отменена",
        "Здравейте,",
        "Фирма „Зала Липа“ отмени сделката ви.",
    ),
    "deal_cancelled_firm": (
        "Сделка на вашата фирма в svatbataMI е отменена",
        "Здравейте,",
        "Младоженците отмениха сделката с вашата фирма „Зала Липа“.",
    ),
    "deal_mark": (
        "Отбелязана сума по сделката ви чака потвърждение в svatbataMI",
        "Здравейте,",
        "Фирма „Зала Липа“ отбеляза сума по сделката ви.",
        "Отворете сайта, за да потвърдите:",
    ),
    "deal_mark_firm": (
        "Отбелязана сума чака потвърждение от вашата фирма в svatbataMI",
        "Здравейте,",
        "Младоженците отбелязаха сума по сделката с вашата фирма „Зала Липа“.",
    ),
    "partner_invitation": (
        "Покана да планирате сватба заедно",
        "Здравейте,",
        "Човек, с когото се жените, ви кани да планирате сватбата си заедно в svatbataMI.",
        "Нужен е профил със същия този имейл адрес.",
        "Поканата може да се приеме най-късно до 13.01.2027 г. включително.",
        "Нищо не се случва, ако не приемете.",
    ),
    "partner_joined": (
        "Поканата ви е приета",
        "Здравейте,",
        "Човекът, когото поканихте, прие поканата и вече планира сватбата заедно с вас.",
        "там може да премахнете достъпа му по всяко време.",
    ),
}
# С какво се пълни всяко писмо и кои писма носят връзка.
LETTER_CONTEXT = {
    "firm": "Зала Липа",
    "reason": "Прегледано е.",
    "listed": True,
    "number": 7,
    "due_on": date(2027, 1, 4),
    "upheld": True,
    "accepted": True,
}
WITH_LINK = (
    "verify_email",
    "reset_password",
    "paid_part_on",
    "inquiry_new",
    "offer_new",
    "offer_decided",
    "business_decision",
    "deal_new",
    "deal_cancelled",
    "deal_cancelled_firm",
    "deal_mark",
    "deal_mark_firm",
    "partner_invitation",
    "partner_joined",
)
# Писмата за запитванията и сделките носят и връзка, и името на фирмата.
INQUIRY_LETTERS = (
    "inquiry_new",
    "offer_new",
    "offer_decided",
    "business_decision",
    "deal_new",
    "deal_cancelled",
    "deal_cancelled_firm",
    "deal_mark",
    "deal_mark_firm",
)


def context_of(key):
    if key == "partner_invitation":
        return {**CONTEXT, "until": date(2027, 1, 13)}
    if key in INQUIRY_LETTERS:
        return {**LETTER_CONTEXT, **CONTEXT}
    return CONTEXT if key in WITH_LINK else LETTER_CONTEXT


# Две латински думи една до друга — английско изречение (името svatbataMI е само).
LATIN_WORDS = re.compile(r"[A-Za-z]+[ ,.:!']+[A-Za-z]+")


class LetterLanguageTests(TestCase):
    def letter(self, key, language):
        django_mail.outbox.clear()
        self.assertIs(mail.send(key, TO, context_of(key), language=language), True)
        (letter,) = django_mail.outbox
        return letter

    def test_bulgarian_for_bg_and_for_no_language(self):
        for key in mail.TEMPLATES:
            for language in ("bg", "", "xx"):
                with self.subTest(key=key, language=language):
                    letter = self.letter(key, language)
                    whole = " ".join(f"{letter.subject}\n{letter.body}".split())
                    for sentence in BULGARIAN[key]:
                        self.assertIn(sentence, whole)
                    if key in WITH_LINK:
                        self.assertIn(f"\n{URL}\n", letter.body)
                    without_link = whole.replace(URL, "")
                    self.assertIsNone(LATIN_WORDS.search(without_link), without_link)
                    for sentence in ENGLISH[key]:
                        self.assertNotIn(sentence, whole)

    def test_english_only_for_en(self):
        for key in mail.TEMPLATES:
            with self.subTest(key=key):
                letter = self.letter(key, "en")
                whole = " ".join(f"{letter.subject}\n{letter.body}".split())
                for sentence in ENGLISH[key]:
                    self.assertIn(sentence, whole)
                if key in WITH_LINK:
                    self.assertIn(f"\n{URL}\n", letter.body)
                # Името на фирмата и мотивите са както са написани.
                ours = whole.replace("Зала Липа", "").replace("Прегледано е.", "")
                self.assertNotRegex(ours, r"[а-яА-Я]")

    def test_the_language_of_the_request_does_not_decide(self):
        with translation.override("en"):
            letter = self.letter("verify_email", "")
        self.assertEqual(letter.subject, BULGARIAN["verify_email"][0])
        with translation.override("bg"):
            letter = self.letter("verify_email", "en")
        self.assertEqual(letter.subject, ENGLISH["verify_email"][0])

    def test_registration_letter_reaches_a_bulgarian_couple_in_bulgarian(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "nova@example.com",
                "password": "Dulga-Parola-2026!",
                "account_kind": "personal",
                "language": "bg",
                "accept_terms": True,
            },
            content_type="application/json",
            HTTP_ACCEPT_LANGUAGE="en",
        )
        self.assertEqual(response.status_code, 201)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.subject, BULGARIAN["verify_email"][0])

    def test_translations_are_set_up(self):
        self.assertEqual(
            [str(path) for path in settings.LOCALE_PATHS], [str(settings.BASE_DIR / "locale")]
        )
        po = settings.BASE_DIR / "locale" / "bg" / "LC_MESSAGES" / "django.po"
        mo = po.with_suffix(".mo")
        self.assertTrue(po.exists())
        self.assertTrue(mo.exists())

    def test_the_compiled_file_matches_the_translations(self):
        # django.mo се качва в GitHub; след промяна в django.po —
        # „manage.py compile_translations“. Без това писмата биха били стари.
        from .management.commands import compile_translations

        po = settings.BASE_DIR / "locale" / "bg" / "LC_MESSAGES" / "django.po"
        catalog = compile_translations.parse_po(po.read_text(encoding="utf-8"))
        self.assertEqual(
            po.with_suffix(".mo").read_bytes(), compile_translations.build_mo(catalog)
        )
        call_command("compile_translations", "--check", stdout=StringIO())

    def test_every_sentence_of_the_letters_has_a_translation(self):
        from .management.commands import compile_translations

        po = settings.BASE_DIR / "locale" / "bg" / "LC_MESSAGES" / "django.po"
        catalog = compile_translations.parse_po(po.read_text(encoding="utf-8"))
        folder = settings.BASE_DIR / "apps" / "core" / "templates" / "mail"
        found = set()
        for path in folder.glob("*.txt"):
            text = path.read_text(encoding="utf-8")
            found.update(re.findall(r'{% translate "([^"]+)" %}', text))
            for single, plural in re.findall(
                r"{% blocktranslate count hours=hours %}(.*?){% plural %}(.*?){% endblocktranslate %}",
                text,
            ):
                found.add(f"{single}\0{plural}".replace("{{ hours }}", "%(hours)s"))
            for plain in re.findall(
                r"{% blocktranslate(?: with [^%]+)? %}(.*?){% endblocktranslate %}", text
            ):
                found.add(re.sub(r"{{ (\w+) }}", r"%(\1)s", plain))
        self.assertTrue(found)
        self.assertEqual(found - set(catalog), set())


class CanSendTests(SimpleTestCase):
    def test_in_tests_letters_stay_in_memory_and_count_as_sent(self):
        self.assertIs(mail.can_send(), True)

    def test_a_service_that_sends_to_no_one_does_not_count(self):
        for backend in (
            "django.core.mail.backends.console.EmailBackend",
            "django.core.mail.backends.filebased.EmailBackend",
            "django.core.mail.backends.dummy.EmailBackend",
        ):
            with self.subTest(backend=backend), override_settings(EMAIL_BACKEND=backend):
                self.assertIs(mail.can_send(), False)

    def test_smtp_needs_the_address_the_sign_in_and_a_real_sender(self):
        smtp = "django.core.mail.backends.smtp.EmailBackend"
        ready = {
            "EMAIL_BACKEND": smtp,
            "EMAIL_HOST": "smtp.example.com",
            "EMAIL_HOST_USER": "login@example.com",
            "EMAIL_HOST_PASSWORD": "a-long-test-key",
            "DEFAULT_FROM_EMAIL": "svatbataMI <hello@example.com>",
        }
        with override_settings(**ready):
            self.assertIs(mail.can_send(), True)
        # Липсва ли едно от нужните — сайтът не обещава писма.
        for name in ("EMAIL_HOST", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD"):
            for empty in ("", "   "):
                with self.subTest(name=name, empty=empty), override_settings(**{**ready, name: empty}):
                    self.assertIs(mail.can_send(), False)
        # Резервният подател на „localhost“ не стига до никого.
        for sender in ("", "svatbataMI <no-reply@localhost>", "no-reply@localhost"):
            with self.subTest(sender=sender), override_settings(**{**ready, "DEFAULT_FROM_EMAIL": sender}):
                self.assertIs(mail.can_send(), False)

    def test_the_sender_has_to_be_a_real_address(self):
        good = (
            "hello@example.com",
            " hello@example.com ",
            "svatbataMI <hello@example.com>",
            "Сватбата ми <hello@mail.example.com>",
            '"Сватбата ми" <hello@example.com>',
            '"Иванови, сватби" <hello+site@example.com>',
        )
        # Сгрешено поставен подател: с него всяко писмо би се провалило, а
        # сайтът би казвал „проверете пощата си“.
        bad = (
            "",
            "   ",
            "svatbataMI",
            "hello@",
            "@example.com",
            "hello@example",
            "hello@localhost",
            "svatbataMI <no-reply@LOCALHOST>",
            "hello@example.com\nhello@example.com",
            '"svatbataMI <hello@example.com>"',
            "'hello@example.com'",
            "svatbataMI <hello @example.com>",
            "hello@exa mple.com",
            "svatbataMI <>",
            "<hello@example.com",
            "svatbataMI <hello@example.com> x",
            "a <b@example.com> <c@example.com>",
            # Име, с което самата поща не може да сглоби писмото.
            "Иванови, сватби <hello@example.com>",
            "Сватби: Иванови <hello@example.com>",
            "hello@example.com <hello@example.com>",
        )
        for sender in good:
            with self.subTest(good=sender), override_settings(DEFAULT_FROM_EMAIL=sender):
                self.assertIs(mail.has_real_sender(), True)
        for sender in bad:
            with self.subTest(bad=sender), override_settings(DEFAULT_FROM_EMAIL=sender):
                self.assertIs(mail.has_real_sender(), False)

    def test_the_address_alone_can_be_set_ahead_without_promising_letters(self):
        smtp = "django.core.mail.backends.smtp.EmailBackend"
        with override_settings(
            EMAIL_BACKEND=smtp,
            EMAIL_HOST="smtp.example.com",
            EMAIL_HOST_USER="",
            EMAIL_HOST_PASSWORD="",
        ):
            self.assertIs(mail.can_send(), False)
