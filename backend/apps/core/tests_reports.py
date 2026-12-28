"""Проби за сигналите: кой може да подаде, какво се пази, кой решава и какви писма тръгват."""

from datetime import timedelta
from unittest import mock

from django.core import mail as django_mail
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts import demo
from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff, make_user
from apps.directory.models import Business, CategoryPolicy
from apps.directory.testing import make_business
from apps.guests.models import Invitation
from apps.weddings.models import Wedding

from .models import AdminAction, EmailLog, EmailStatus, Report, Setting

URL = "/api/reports/"
LIST = "/admin/core/report/"
TEXT = "Снимките са мои, а телефонът е грешен: 0888 123 456."
REASON = "Проверихме снимките."
BROKEN = "apps.core.tests_mail.BrokenBackend"


class ReportData:
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")
        cls.other = make_user("drug@example.com")
        cls.vendor = make_user("zala@example.com", role=Role.VENUE)
        cls.firm = make_business(cls.vendor, "Зала Липа")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Мария и Иван")
        cls.invitation = Invitation.objects.create(
            wedding=cls.wedding, recipient_name="Семейство Петрови", email="gost@example.com"
        )

    def about_firm(self, **extra):
        return {"target_type": "business", "target_id": self.firm.pk, "text": TEXT} | extra

    def about_couple(self, **extra):
        return {"target_type": "wedding", "target_id": self.wedding.pk, "text": TEXT} | extra


class WhoMayReportTests(ReportData, APITestCase):
    def send(self, data, user=None):
        if user:
            self.client.force_authenticate(user)
        return self.client.post(URL, data, format="json")

    def assertRefused(self, response, code, error=None):
        self.assertEqual(response.status_code, code, response.content)
        if error:
            self.assertEqual(response.json()["code"], error)
        self.assertFalse(Report.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_without_login_or_invitation(self):
        self.assertRefused(self.send(self.about_firm()), 401)

    def test_unconfirmed_email(self):
        new = make_user("nov@example.com", verified=False)
        self.assertRefused(self.send(self.about_firm(), new), 403, "email_not_verified")

    def test_wrong_invitation_link(self):
        for token in ("abc", "00000000-0000-0000-0000-000000000000"):
            with self.subTest(token=token):
                response = self.send(self.about_firm(invitation_token=token))
                self.assertRefused(response, 403, "invitation_not_found")

    def test_the_demo_profile_only_looks(self):
        demo.seed()
        user = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        token = RefreshToken.for_user(user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertRefused(self.send(self.about_firm()), 403, "demo_read_only")

    def test_signed_in_person_with_confirmed_email(self):
        response = self.send(self.about_firm(kind="rights", email="x@example.com"), self.other)
        self.assertEqual(response.status_code, 201, response.content)
        report = Report.objects.get()
        self.assertEqual(response.json()["id"], report.pk)
        self.assertEqual(
            (report.reporter, report.reporter_email, report.kind, report.status),
            (self.other, "drug@example.com", "rights", "new"),
        )
        self.assertFalse(report.against_couple)
        self.assertIsNotNone(report.acknowledged_at)
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, ["drug@example.com"])
        self.assertIn(str(report.pk), letter.body)
        self.assertNotIn("0888", letter.body)
        self.assertNotIn("Зала Липа", letter.body)

    def test_guest_with_the_invitation_link(self):
        token = str(self.invitation.token)
        response = self.send(self.about_firm(invitation_token=token))
        self.assertEqual(response.status_code, 201, response.content)
        report = Report.objects.get()
        self.assertIsNone(report.reporter)
        self.assertEqual(report.reporter_email, "gost@example.com")
        # Личната връзка не остава в записа и не тръгва с писмото.
        stored = " ".join(str(value) for value in Report.objects.values_list().get())
        (letter,) = django_mail.outbox
        for written in (token, self.invitation.token.hex):
            self.assertNotIn(written, stored)
            self.assertNotIn(written, letter.body)
            self.assertNotIn(written, response.content.decode())
        self.assertNotIn("Петрови", letter.body)

    def test_guest_without_any_email_gets_no_letter(self):
        Invitation.objects.update(email="")
        token = str(self.invitation.token)
        self.assertEqual(self.send(self.about_firm(invitation_token=token)).status_code, 201)
        self.assertIsNone(Report.objects.get().acknowledged_at)
        self.assertEqual(django_mail.outbox, [])

    def test_guest_email_longer_than_the_column_is_refused(self):
        # SQLite го записва, но PostgreSQL не: отвореният адрес би отговорил с 500.
        long = f"{'a' * 64}@{'.'.join(['b' * 60] * 4)}.com"
        data = self.about_firm(email=long, invitation_token=str(self.invitation.token))
        response = self.send(data)
        self.assertRefused(response, 400)
        self.assertIn("email", response.content.decode())

    def test_a_firm_couples_do_not_see_is_like_a_missing_one(self):
        missing = self.send(self.about_firm(target_id=999999), self.other)
        self.assertRefused(missing, 404)
        for status in ("draft", "pending", "returned", "hidden"):
            with self.subTest(status=status):
                Business.objects.update(status=status)
                response = self.send(self.about_firm(), self.other)
                self.assertRefused(response, 404)
                self.assertEqual(response.json(), missing.json())
        Business.objects.update(status="approved")
        CategoryPolicy.objects.filter(category="venue").update(is_open=False)
        self.assertRefused(self.send(self.about_firm(), self.other), 404)

    def test_a_couple_can_be_reported_only_by_someone_who_sees_the_wedding(self):
        stranger = self.send(self.about_couple(), self.other)
        self.assertRefused(stranger, 404)
        missing = self.send(self.about_couple(target_id=999999), self.other)
        self.assertEqual(stranger.json(), missing.json())
        # Гост на друга сватба също не.
        foreign = Wedding.objects.create(owner=self.other, title="Друга")
        self.client.force_authenticate(None)
        data = self.about_couple(target_id=foreign.pk, invitation_token=str(self.invitation.token))
        self.assertRefused(self.send(data), 404)

    def test_report_against_a_couple_only_raises_a_flag(self):
        before = Wedding.objects.values().get(pk=self.wedding.pk)
        data = self.about_couple(kind="not_for_me", invitation_token=str(self.invitation.token))
        del data["target_id"]
        self.assertEqual(self.send(data).status_code, 201)
        report = Report.objects.get()
        self.assertTrue(report.against_couple)
        self.assertEqual((report.target_type, report.target_id), ("wedding", self.wedding.pk))
        self.assertEqual(Wedding.objects.values().get(pk=self.wedding.pk), before)
        # Писмото е само до подалия: на двойката не тръгва нищо.
        self.assertEqual([letter.to for letter in django_mail.outbox], [["gost@example.com"]])

    def test_missing_or_bad_fields(self):
        for data in (
            {},
            self.about_firm(text="  "),
            self.about_firm(text="я" * 2001),
            self.about_firm(target_type="photo"),
            self.about_firm(target_id=2**70),
            self.about_couple(target_id=None),
        ):
            with self.subTest(data=str(data)[:80]):
                self.assertRefused(self.send(data, self.other), 400)

    @override_settings(EMAIL_BACKEND=BROKEN)
    def test_a_failing_mail_server_does_not_lose_the_report(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            self.assertEqual(self.send(self.about_firm(), self.other).status_code, 201)
        self.assertEqual(Report.objects.count(), 1)
        self.assertEqual(EmailLog.objects.get().status, EmailStatus.FAILED)

    def test_the_date_to_answer_comes_from_the_settings(self):
        self.assertEqual(Setting.objects.get(key="report_answer_days").value_int, 3)
        for days in (3, 10):
            with self.subTest(days=days):
                Setting.objects.filter(key="report_answer_days").update(value_int=days)
                before = timezone.now()
                response = self.send(self.about_firm(), self.other)
                report = Report.objects.get(pk=response.json()["id"])
                self.assertGreaterEqual(report.due_at, before + timedelta(days=days))
                self.assertLessEqual(report.due_at, timezone.now() + timedelta(days=days))

    def test_attempts_are_counted_for_each_visitor(self):
        rates = mock.patch.dict(ScopedRateThrottle.THROTTLE_RATES, {"report": "2/min"})
        with rates, override_settings(FRONTEND_PROXY_KEY="klyuch"):

            def guest(address, **extra):
                data = self.about_firm(invitation_token=str(self.invitation.token), **extra)
                return self.client.post(
                    URL,
                    data,
                    format="json",
                    HTTP_X_FRONTEND_KEY="klyuch",
                    HTTP_X_CLIENT_IP=address,
                ).status_code

            self.assertEqual([guest("203.0.113.5") for _ in range(3)], [201, 201, 429])
            self.assertEqual(guest("203.0.113.6"), 201)
        self.assertEqual(Report.objects.count(), 3)


class QueueTests(ReportData, TestCase):
    """Опашката в таблото и решенията по нея."""

    def setUp(self):
        self.moderator = make_staff("moderator@example.com", "moderator")
        self.now = timezone.now()
        self.report = self.make(reporter=self.other, reporter_email="drug@example.com")
        self.client.force_login(self.moderator)

    def make(self, days=2, **extra):
        values = {
            "target_type": "business",
            "target_id": self.firm.pk,
            "text": TEXT,
            "due_at": self.now + timedelta(days=days),
        }
        return Report.objects.create(**values | extra)

    def choose(self, action, *reports, reason=REASON):
        data = {"action": action, "_selected_action": [report.pk for report in reports]}
        if reason is not None:
            data |= {"apply": "Confirm", "reason": reason}
        return self.client.post(LIST, data, follow=True)

    def listed(self, query=""):
        page = self.client.get(LIST + query)
        self.assertEqual(page.status_code, 200)
        return [report.pk for report in page.context["cl"].result_list]

    def test_waiting_first_by_the_date_to_answer_with_overdue_marked(self):
        late = self.make(days=-1)
        later = self.make(days=9)
        closed = self.make(days=-5, status="rejected")
        # Решеният е с най-стар срок, но не стои пред чакащите.
        self.assertEqual(self.listed(), [late.pk, self.report.pk, later.pk, closed.pk])
        self.assertEqual(self.listed("?state=open"), [late.pk, self.report.pk, later.pk])
        self.assertEqual(self.listed("?state=overdue"), [late.pk])
        self.assertEqual(self.listed("?state=closed"), [closed.pk])
        self.assertContains(self.client.get(LIST + "?state=overdue"), "<strong>Просрочен")
        self.assertNotContains(self.client.get(LIST + "?state=closed"), "<strong>Просрочен")

    def test_only_moderators_and_the_main_administrator_see_reports(self):
        boss = User.objects.create_superuser(email="boss@example.com", password="x")
        nobody = make_staff("nov@example.com")
        billing = make_staff("billing@example.com", "billing")
        for who, code in ((boss, 200), (self.moderator, 200), (billing, 403), (nobody, 403)):
            with self.subTest(who=who.email):
                self.client.force_login(who)
                self.assertEqual(self.client.get(LIST).status_code, code)
                page = self.client.get(f"{LIST}{self.report.pk}/change/")
                self.assertEqual(page.status_code, code)
        self.client.force_login(billing)
        self.choose("uphold", self.report)
        self.assertTrue(Report.objects.get().is_open)

    def test_the_page_shows_the_reported_thing_and_nothing_can_be_edited(self):
        couple = self.make(
            target_type="wedding", target_id=self.wedding.pk, against_couple=True
        )
        page = self.client.get(f"{LIST}{couple.pk}/change/")
        self.assertContains(page, "Мария и Иван")
        self.assertNotContains(page, "Петрови")
        self.assertNotContains(page, 'name="text"')
        self.assertNotContains(page, 'name="status"')
        self.assertEqual(self.client.get(f"{LIST}add/").status_code, 403)
        deleted = self.client.post(f"{LIST}{couple.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)

    def test_a_report_about_a_deleted_thing_still_opens(self):
        gone = self.make(target_id=999999)
        self.assertEqual(self.client.get(f"{LIST}{gone.pk}/change/").status_code, 200)
        self.choose("uphold", gone)
        self.assertEqual([letter.to for letter in django_mail.outbox], [])

    def test_a_decision_needs_a_reason(self):
        for action in ("uphold", "reject"):
            for reason in (None, "  "):
                with self.subTest(action=action, reason=reason):
                    response = self.choose(action, self.report, reason=reason)
                    self.assertTemplateUsed(response, "admin/action_with_reason.html")
        self.assertTrue(Report.objects.get().is_open)
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_decision_is_logged_and_sent_to_both_sides(self):
        agrees, disagrees = "Екипът приема сигнала.", "Екипът не приема сигнала."
        cases = (
            ("uphold", "decided", "upheld", agrees, disagrees),
            ("reject", "rejected", "rejected", disagrees, agrees),
        )
        for action, status, decision, outcome, opposite in cases:
            with self.subTest(action=action):
                report = self.make(reporter=self.other, reporter_email="drug@example.com")
                django_mail.outbox.clear()
                self.choose(action, report)
                report.refresh_from_db()
                self.assertEqual(
                    (report.status, report.decision, report.statement_of_reasons),
                    (status, decision, REASON),
                )
                self.assertIsNotNone(report.decided_at)
                row = AdminAction.objects.first()
                self.assertEqual(
                    (row.actor, row.action, row.target_id, row.reason),
                    (self.moderator, f"report_{decision}", str(report.pk), REASON),
                )
                self.assertNotIn("drug@example.com", row.target_text + row.details)
                to_reporter, to_firm = django_mail.outbox
                self.assertEqual(to_reporter.to, ["drug@example.com"])
                self.assertEqual(to_firm.to, ["zala@example.com"])
                for letter in (to_reporter, to_firm):
                    self.assertIn(outcome, letter.body)
                    self.assertNotIn(opposite, letter.body)
                    self.assertIn(REASON, letter.body)
                    self.assertNotIn("0888", letter.body)
                self.assertNotIn("drug@example.com", to_firm.subject + to_firm.body)
                self.assertNotIn(str(report.pk), to_firm.body)
        # Решението само по себе си не скрива фирмата.
        self.assertIn(self.firm, Business.objects.approved())

    def test_a_decided_report_is_not_decided_twice(self):
        self.choose("uphold", self.report)
        django_mail.outbox.clear()
        response = self.choose("reject", self.report, reason="Друго.")
        self.assertEqual(Report.objects.get().decision, "upheld")
        self.assertEqual(AdminAction.objects.count(), 1)
        self.assertEqual(django_mail.outbox, [])
        self.assertContains(response, "вече беше решен")

    def test_decision_against_a_couple_sends_nothing_to_them(self):
        report = self.make(
            target_type="wedding",
            target_id=self.wedding.pk,
            against_couple=True,
            reporter_email="gost@example.com",
        )
        self.choose("uphold", report)
        self.assertEqual([letter.to for letter in django_mail.outbox], [["gost@example.com"]])

    @override_settings(EMAIL_BACKEND=BROKEN)
    def test_a_failing_mail_server_does_not_undo_the_decision(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            self.choose("uphold", self.report)
        self.assertEqual(Report.objects.get().status, "decided")
        self.assertEqual(EmailLog.objects.filter(status=EmailStatus.FAILED).count(), 2)
