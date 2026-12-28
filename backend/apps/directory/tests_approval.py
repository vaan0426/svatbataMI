"""Проби за състоянията на фирмата: кой ход е позволен, писмата и списъкът за проверка."""

from django.contrib import messages
from django.core import mail as django_mail
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff, make_user
from apps.core.models import AdminAction, EmailLog, EmailStatus

from .models import Business, BusinessStatus, CategoryPolicy
from .testing import make_business

LIST = "/admin/directory/business/"
REASON = "Липсва адресът на залата."
ALL = ["draft", "pending", "approved", "returned", "hidden"]
# действие -> (новото състояние, от кои е позволено)
MOVES = {
    "approve": ("approved", {"draft", "pending", "returned", "hidden"}),
    "return_for_corrections": ("returned", {"pending", "approved"}),
    "hide": ("hidden", {"draft", "pending", "approved", "returned"}),
}
SUBJECTS = {
    "approve": "Страницата на фирмата Ви в svatbataMI е одобрена",
    "return_for_corrections": "Страницата на фирмата Ви в svatbataMI има нужда от поправка",
    "hide": "Страницата на фирмата Ви в svatbataMI е скрита",
}
LOGGED = {
    "approve": "business_approved",
    "return_for_corrections": "business_returned",
    "hide": "business_hidden",
}


class ModelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)

    def test_a_new_firm_waits_for_the_team(self):
        firm = make_business(self.owner, "Нова", is_approved=False)
        self.assertEqual(firm.status, BusinessStatus.PENDING)
        self.assertEqual(Business._meta.get_field("status").default, BusinessStatus.PENDING)

    def test_only_an_approved_firm_is_seen_by_couples(self):
        for status in ALL:
            with self.subTest(status=status):
                firm = make_business(self.owner, status, status=status)
                self.assertIs(firm.is_approved, status == "approved")
                self.assertIs(
                    Business.objects.approved().filter(pk=firm.pk).exists(), status == "approved"
                )
                code = APIClient().get(f"/api/businesses/{firm.pk}/").status_code
                self.assertEqual(code, 200 if status == "approved" else 404)

    def test_the_city_counts_only_approved_firms(self):
        for status in ALL:
            make_business(self.owner, status, status=status)
        cities = APIClient().get("/api/cities/").json()
        sofia = next(city for city in cities if city["slug"] == "sofia")
        self.assertEqual(sofia["business_count"], 1)

    def test_the_owner_is_told_the_real_status(self):
        for status in ALL:
            make_business(self.owner, status, status=status)
        client = APIClient()
        client.force_authenticate(self.owner)
        businesses = client.get("/api/auth/me/").json()["businesses"]
        self.assertEqual({b["name"]: b["status"] for b in businesses}, {s: s for s in ALL})
        self.assertEqual([b["name"] for b in businesses if b["is_listed"]], ["approved"])


class MoveTests(TestCase):
    """Трите решения на екипа: от кои състояния стават и какво оставят след себе си."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("zala@example.com", role=Role.VENUE)
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.billing = make_staff("billing@example.com", "billing")
        cls.firm = make_business(cls.owner, "Зала Липа", is_approved=False)

    def setUp(self):
        self.client.force_login(self.moderator)

    def choose(self, action, reason=REASON):
        data = {"action": action, "_selected_action": [self.firm.pk]}
        if reason is not None:
            data |= {"apply": "Confirm", "reason": reason}
        return self.client.post(LIST, data, follow=True)

    def put(self, status):
        Business.objects.filter(pk=self.firm.pk).update(status=status)
        count = AdminAction.objects.count()
        django_mail.outbox.clear()
        return count

    def status(self):
        return Business.objects.get(pk=self.firm.pk).status

    def test_every_move(self):
        for action, (to, allowed) in MOVES.items():
            for start in ALL:
                with self.subTest(action=action, start=start):
                    before = self.put(start)
                    response = self.choose(action)
                    self.assertEqual(response.status_code, 200)
                    if start not in allowed:
                        self.assertEqual(self.status(), start)
                        self.assertEqual(AdminAction.objects.count(), before)
                        self.assertEqual(django_mail.outbox, [])
                        levels = [m.level for m in response.context["messages"]]
                        self.assertIn(messages.WARNING, levels)
                        continue
                    self.assertEqual(self.status(), to)
                    self.assertEqual(AdminAction.objects.count(), before + 1)
                    row = AdminAction.objects.first()
                    self.assertEqual(
                        (row.actor, row.action, row.reason, row.details),
                        (self.moderator, LOGGED[action], REASON, f"status: {start} → {to}"),
                    )
                    (letter,) = django_mail.outbox
                    self.assertEqual(letter.to, ["zala@example.com"])
                    self.assertEqual(letter.subject, SUBJECTS[action])
                    self.assertIn(REASON, letter.body)
                    self.assertIn("Зала Липа", letter.body)

    def test_each_move_first_asks_for_a_reason_and_says_it_is_sent(self):
        for action in MOVES:
            with self.subTest(action=action):
                before = self.put("pending")
                for reason in (None, "   "):
                    response = self.choose(action, reason)
                    self.assertTemplateUsed(response, "admin/action_with_reason.html")
                self.assertContains(response, "писмо")
                self.assertEqual(self.status(), "pending")
                self.assertEqual(AdminAction.objects.count(), before)
                self.assertEqual(django_mail.outbox, [])

    def test_without_the_right_nothing_happens(self):
        self.client.force_login(self.billing)
        for action in MOVES:
            with self.subTest(action=action):
                self.put("pending")
                self.choose(action)
                self.assertEqual(self.status(), "pending")
                self.assertEqual(django_mail.outbox, [])

    def test_the_letter_does_not_promise_that_a_hidden_kind_is_seen(self):
        CategoryPolicy.objects.filter(category="venue").update(is_open=False)
        self.choose("approve")
        (letter,) = django_mail.outbox
        self.assertNotIn("вече могат да я виждат", letter.body)
        self.assertIn("още не я виждат", letter.body)

    def test_a_sample_firm_gets_no_letter(self):
        Business.objects.filter(pk=self.firm.pk).update(is_demo=True)
        self.choose("approve")
        self.assertEqual(self.status(), "approved")
        self.assertEqual(django_mail.outbox, [])

    @override_settings(EMAIL_BACKEND="apps.core.tests_mail.BrokenBackend")
    def test_a_failing_mail_server_does_not_undo_the_decision(self):
        with self.assertLogs("apps.core.mail", level="WARNING"):
            self.choose("approve")
        self.assertEqual(self.status(), "approved")
        self.assertEqual(AdminAction.objects.count(), 1)
        log = EmailLog.objects.get()
        self.assertEqual((log.template_key, log.status), ("firm_approved", EmailStatus.FAILED))
        self.assertNotIn(REASON, log.error)


class ChecklistTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("zala@example.com", role=Role.VENUE)
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.firm = make_business(cls.owner, "Зала Липа", is_approved=False)

    def setUp(self):
        self.client.force_login(self.moderator)

    def test_the_page_of_the_firm_shows_the_list_of_its_kind(self):
        CategoryPolicy.objects.filter(category="venue").update(
            approval_checklist="Обади се на залата.\n<b>ЕИК</b>"
        )
        CategoryPolicy.objects.filter(category="photo").update(approval_checklist="Само за фото")
        page = self.client.get(f"{LIST}{self.firm.pk}/change/")
        self.assertContains(page, "Обади се на залата.<br>&lt;b&gt;ЕИК&lt;/b&gt;")
        self.assertNotContains(page, "Само за фото")
        self.assertNotContains(page, 'name="checklist"')

    def test_a_kind_without_a_list_says_so(self):
        CategoryPolicy.objects.filter(category="venue").update(approval_checklist="")
        page = self.client.get(f"{LIST}{self.firm.pk}/change/")
        self.assertContains(page, "Още няма написан списък за този вид фирма.")


class StatusMigrationTests(TransactionTestCase):
    """Отметката „одобрена“ става състояние — и обратно — без да се губи ред."""

    BEFORE = [("directory", "0006_seed_category_policies")]
    AFTER = [("directory", "0009_remove_business_is_approved")]
    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_approved_stays_approved_and_the_rest_wait(self):
        self.addCleanup(self.to_latest)
        owner = User.objects.create_user(email="zala@example.com")
        apps = self.migrate(self.BEFORE)
        old = apps.get_model("directory", "Business")
        # Заредените с миграция градове може вече да са изчистени от друга такава проба.
        city, _created = apps.get_model("directory", "City").objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        for name, approved in (("да", True), ("не", False)):
            old.objects.create(
                owner_id=owner.pk, category="venue", name=name, city=city, is_approved=approved
            )

        new = self.migrate(self.AFTER).get_model("directory", "Business")
        self.assertEqual(
            dict(new.objects.values_list("name", "status")), {"да": "approved", "не": "pending"}
        )

        back = self.migrate(self.BEFORE).get_model("directory", "Business")
        self.assertEqual(
            dict(back.objects.values_list("name", "is_approved")), {"да": True, "не": False}
        )
