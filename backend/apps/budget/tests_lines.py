"""Проби за редовете в разходите, вписани на ръка, и за промяната и триенето на ред.

    weddings/<id>/budget/lines/        добавяне
    weddings/<id>/budget/lines/<id>/   промяна и триене

Кой какво вижда, решава weddings/privacy.py; тук се проверява, че новите
адреси и новите числа в сметката минават през него.
"""

from datetime import date
from decimal import Decimal

from django.urls import reverse
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.testing import make_user
from apps.deals.models import Deal
from apps.deals.tests_tracks import TrackCase
from apps.directory.models import ServiceCategory
from apps.weddings.models import Task, TaskStatus, Wedding
from apps.weddings.tests_agreements import AgreementTestCase

from .models import BudgetLine

# Ред, какъвто го няма: отговорът за скрит и за чужд ред трябва да е същият.
MISSING = 10**9


class LineCase(AgreementTestCase):
    """Булката и младоженецът имат личен списък; помощници, чужд човек и чужда сватба."""

    def lines_url(self, pk=None, wedding=None):
        return self.url(f"budget/lines/{pk}/" if pk else "budget/lines/", wedding)

    def add(self, **data):
        data.setdefault("title", "Цветя")
        data.setdefault("category", ServiceCategory.FLOWERS)
        return self.client.post(self.lines_url(), data, format="json")

    def added(self, **data) -> BudgetLine:
        response = self.add(**data)
        self.assertEqual(response.status_code, 201, response.data)
        return BudgetLine.objects.get(pk=response.data["id"])

    def change(self, line, **data):
        return self.client.patch(self.lines_url(line.pk), data, format="json")

    def delete(self, line):
        return self.client.delete(self.lines_url(line.pk))

    def rows(self):
        return list(BudgetLine.objects.order_by("pk").values())

    def read(self, user) -> dict:
        """Отговорът на GET …/budget/ точно както го получава този човек."""
        self.login(user)
        response = self.client.get(self.url("budget/"))
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def task_line(self, title="Фотограф", **amounts) -> tuple[Task, BudgetLine]:
        task = Task.objects.create(
            wedding=self.wedding, title=title, category=ServiceCategory.PHOTO
        )
        amounts.setdefault("agreed", "800")
        self.ok(self.agree(task, **amounts))
        return task, BudgetLine.objects.get(task=task)


class AddLineTests(LineCase):
    def test_the_owner_and_the_partner_add_a_cost(self):
        for user in (self.bride, self.groom):
            with self.subTest(user=user.email):
                self.login(user)
                response = self.add(title="  Букет  ")
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(
                    {key: value for key, value in response.data.items() if key != "id"},
                    {
                        "category": "flowers",
                        "title": "Букет",
                        "planned": "0.00",
                        "agreed": "0.00",
                        "paid": "0.00",
                        "due_date": None,
                        "task": None,
                        "is_private": False,
                    },
                )
        self.assertEqual(self.read(self.bride)["services"], "0.00")
        self.assertEqual(len(self.read(self.bride)["lines"]), 2)

    def test_the_sums_are_kept_with_two_digits_and_counted(self):
        line = self.added(planned="1200.5", agreed=0, paid="0.1", due_date="2030-05-01")
        self.assertEqual(
            (line.planned, line.agreed, line.paid, line.due_date),
            (Decimal("1200.50"), Decimal("0"), Decimal("0.10"), date(2030, 5, 1)),
        )
        budget = self.budget()
        self.assertEqual(
            (budget["services"], budget["services_planned"], budget["paid"]),
            ("1200.50", "1200.50", "0.10"),
        )
        self.assertEqual(budget["groups"], [{"category": "flowers", "amount": "1200.50"}])

    def test_the_kind_other_is_allowed(self):
        self.assertEqual(self.added(category=ServiceCategory.OTHER).category, "other")

    def test_what_is_refused_field_by_field(self):
        for field, value in (
            ("title", ""),
            ("title", "   "),
            ("title", "я" * 161),
            ("category", ""),
            ("category", "nothing"),
            ("category", ServiceCategory.VENUE),
            ("planned", "-1"),
            ("agreed", "-0.01"),
            ("paid", "1.001"),
            ("planned", "10000000000"),
            ("planned", "much"),
            ("due_date", "31.12.2030"),
        ):
            with self.subTest(field=field, value=value):
                response = self.add(**{field: value})
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(list(response.data), [field])
        for missing in ("title", "category"):
            with self.subTest(missing=missing):
                body = {"title": "Цветя", "category": "flowers"}
                del body[missing]
                response = self.client.post(self.lines_url(), body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.data), [missing])
        self.assertEqual(self.rows(), [])

    def test_the_task_and_the_owner_of_a_hidden_row_are_never_taken_from_the_body(self):
        task = Task.objects.create(wedding=self.wedding, title="Задача")
        line = self.added(task=task.pk, private_of="groom", offer=1, wedding=self.other.pk)
        self.assertEqual(
            (line.task_id, line.private_of, line.offer_id, line.wedding_id),
            (None, "", None, self.wedding.pk),
        )

    def test_a_hidden_cost_goes_to_the_list_of_its_author(self):
        for user, side in ((self.bride, "bride"), (self.groom, "groom")):
            with self.subTest(side=side):
                self.login(user)
                response = self.add(title=side, is_private=True)
                self.assertEqual(response.status_code, 201, response.data)
                self.assertIs(response.data["is_private"], True)
                self.assertEqual(BudgetLine.objects.get(title=side).private_of, side)

    def test_without_a_personal_list_nothing_is_hidden(self):
        owner = make_user("nova@example.com")
        wedding = Wedding.objects.create(owner=owner, title="Без списък")
        self.login(owner)
        response = self.client.post(
            self.lines_url(wedding=wedding.pk),
            {"title": "Подарък", "category": "gifts", "is_private": True},
            format="json",
        )
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data["code"], "no_personal_list")
        self.assertFalse(BudgetLine.objects.exists())


class ChangeAndDeleteTests(LineCase):
    def test_every_field_of_a_hand_made_cost(self):
        line = self.added(planned="100", due_date="2030-05-01")
        response = self.change(
            line,
            title="Букет и украса",
            category="decor",
            planned="0",
            agreed="450",
            paid="50",
            due_date=None,
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            (response.data["title"], response.data["category"], response.data["agreed"]),
            ("Букет и украса", "decor", "450.00"),
        )
        line.refresh_from_db()
        self.assertEqual(
            (line.planned, line.paid, line.due_date), (Decimal("0"), Decimal("50"), None)
        )
        self.assertEqual(self.budget()["services_agreed"], "450.00")

    def test_only_the_sent_fields_change(self):
        line = self.added(planned="100", paid="20", due_date="2030-05-01")
        self.login(self.groom)
        self.assertEqual(self.change(line, paid="30").status_code, 200)
        line.refresh_from_db()
        self.assertEqual(
            (line.title, line.planned, line.paid, line.due_date),
            ("Цветя", Decimal("100"), Decimal("30"), date(2030, 5, 1)),
        )
        self.assertEqual(self.change(line).status_code, 200)

    def test_a_wrong_change_writes_nothing(self):
        line = self.added(planned="100")
        before = self.rows()
        for field, value in (
            ("title", ""),
            ("category", ServiceCategory.VENUE),
            ("planned", "-1"),
            ("is_private", True),
        ):
            with self.subTest(field=field):
                response = self.change(line, **{field: value})
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
        self.assertEqual(self.rows(), before)

    def test_either_of_the_two_deletes(self):
        for user in (self.bride, self.groom):
            line = self.added()
            self.login(user)
            self.assertEqual(self.delete(line).status_code, 204)
            self.assertFalse(BudgetLine.objects.exists())
            self.assertEqual(self.delete(line).status_code, 404)

    def test_there_is_no_reading_and_no_replacing(self):
        line = self.added()
        for method, url in (
            ("get", self.lines_url()),
            ("get", self.lines_url(line.pk)),
            ("put", self.lines_url(line.pk)),
            ("delete", self.lines_url()),
            ("post", self.lines_url(line.pk)),
        ):
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 405)


class LineRightsTests(LineCase):
    def writes(self, line, wedding=None):
        return (
            ("post", self.lines_url(wedding=wedding)),
            ("patch", self.lines_url(line.pk, wedding)),
            ("delete", self.lines_url(line.pk, wedding)),
        )

    def assert_refused(self, line, status, code=None, wedding=None):
        before = self.rows()
        for method, url in self.writes(line, wedding):
            with self.subTest(method=method):
                body = {"title": "Чужд", "category": "other"}
                response = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(response.status_code, status, response.content)
                if code:
                    self.assertEqual(response.json()["code"], code)
        self.assertEqual(self.rows(), before)

    def test_no_helper_touches_the_costs(self):
        line = self.added()
        for preset, user in self.helpers.items():
            with self.subTest(preset=preset.value):
                self.login(user)
                self.assert_refused(line, 403)

    def test_a_stranger_finds_no_wedding(self):
        line = self.added()
        self.login(self.stranger)
        self.assert_refused(line, 404)

    def test_without_a_login_nothing(self):
        line = self.added()
        self.client.force_authenticate(None)
        self.assert_refused(line, 401)

    def test_an_unconfirmed_e_mail_only_looks(self):
        line = self.added()
        self.bride.email_verified_at = None
        self.bride.save(update_fields=["email_verified_at"])
        self.login(self.bride)
        self.assert_refused(line, 403, "email_not_verified")

    def test_an_account_of_the_trial_domain_only_looks(self):
        couple = make_user("dvama@svatbatami.example")
        wedding = Wedding.objects.create(owner=couple, title="Пробна")
        line = BudgetLine.objects.create(wedding=wedding, category="dj", title="Диджей")
        self.client.force_authenticate(None)
        token = RefreshToken.for_user(couple).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assert_refused(line, 403, "demo_read_only", wedding.pk)

    def test_a_cost_of_another_wedding_is_like_a_missing_one(self):
        foreign = BudgetLine.objects.create(wedding=self.other, category="dj", title="Тяхно")
        missing = self.client.delete(self.lines_url(MISSING))
        for response in (self.change(foreign, title="Мое"), self.delete(foreign)):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        self.assertEqual(BudgetLine.objects.get(pk=foreign.pk).title, "Тяхно")

    def test_the_names_of_the_addresses(self):
        self.assertEqual(
            reverse("wedding-budget-line-list", args=[5]), "/api/weddings/5/budget/lines/"
        )
        self.assertEqual(
            reverse("wedding-budget-line-detail", args=[5, 8]), "/api/weddings/5/budget/lines/8/"
        )


class HiddenLineTests(LineCase):
    """Чуждият скрит разход: нито ред, нито число, нито следа."""

    def setUp(self):
        super().setUp()
        self.wedding.budget_total = Decimal("5000")
        self.wedding.reserve_percent = Decimal("10")
        self.wedding.save()
        self.shared = self.added(title="Украса", category="decor", planned="700", paid="100")

    def assert_adds_up(self, budget):
        self.assertEqual(
            Decimal(budget["services"]),
            Decimal(budget["services_agreed"]) + Decimal(budget["services_planned"]),
        )
        self.assertEqual(
            Decimal(budget["services"]),
            sum((Decimal(group["amount"]) for group in budget["groups"]), Decimal("0")),
        )
        self.assertEqual(
            Decimal(budget["budget_left"]),
            Decimal(budget["budget_total"]) - Decimal(budget["total"]),
        )

    def test_the_other_learns_nothing_from_adding_changing_or_deleting(self):
        for hider, other in ((self.bride, self.groom), (self.groom, self.bride)):
            with self.subTest(hider=hider.email):
                before = self.read(other)
                self.login(hider)
                secret = self.added(
                    title="Изненада", category="gifts", planned="300", paid="40", is_private=True
                )
                self.assertEqual(self.read(other), before)
                mine = self.read(hider)
                self.assertIn(secret.pk, [line["id"] for line in mine["lines"]])
                self.assertIn({"category": "gifts", "amount": "300.00"}, mine["groups"])
                self.assertEqual(Decimal(mine["services"]), Decimal(before["services"]) + 300)
                self.assert_adds_up(mine)
                self.assert_adds_up(before)

                self.login(hider)
                changed = self.change(secret, agreed="4600", category="flowers")
                self.assertEqual(changed.status_code, 200, changed.data)
                self.assertEqual(self.read(other), before)
                mine = self.read(hider)
                self.assertIs(mine["over_budget"], True)
                self.assertIs(before["over_budget"], False)
                self.assertLess(Decimal(mine["budget_left"]), 0)
                self.assert_adds_up(mine)

                self.login(hider)
                self.assertEqual(self.delete(secret).status_code, 204)
                self.assertEqual(self.read(other), before)

    def test_for_the_other_it_is_like_a_missing_one(self):
        self.login(self.bride)
        secret = self.added(title="Изненада", is_private=True)
        self.login(self.groom)
        missing = self.client.patch(self.lines_url(MISSING), {"title": "Х"}, format="json")
        before = self.rows()
        for response in (
            self.change(secret, title="Х"),
            self.change(secret, is_private=False),
            self.change(secret, planned="-1"),
            self.delete(secret),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        self.assertEqual(self.rows(), before)

    def test_a_hidden_one_may_become_shared_and_never_back(self):
        self.login(self.bride)
        secret = self.added(title="Изненада", planned="300", is_private=True)
        self.assertEqual(self.change(secret, is_private=True).status_code, 200)
        self.assertEqual(BudgetLine.objects.get(pk=secret.pk).private_of, "bride")
        self.assertEqual(self.change(secret, is_private=False).status_code, 200)
        self.assertEqual(BudgetLine.objects.get(pk=secret.pk).private_of, "")
        self.assertIn(secret.pk, [line["id"] for line in self.read(self.groom)["lines"]])
        for user in (self.bride, self.groom):
            self.login(user)
            response = self.change(secret, is_private=True)
            self.assertEqual(response.status_code, 400, response.data)
            self.assertIn("is_private", response.data)


class TaskLineTests(LineCase):
    def test_planned_paid_and_the_date_change_here(self):
        task, line = self.task_line(paid="100", due_date="2030-05-01")
        response = self.change(line, planned="900", paid="200", due_date=None)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            (response.data["planned"], response.data["agreed"], response.data["paid"]),
            ("900.00", "800.00", "200.00"),
        )
        self.assertEqual((response.data["due_date"], response.data["task"]), (None, task.pk))
        task.refresh_from_db()
        self.assertEqual(task.status, TaskStatus.DONE)
        # Договорената цена остава сметнатата сума на реда.
        self.assertEqual(self.budget()["services"], "800.00")

    def test_the_rest_comes_from_the_task(self):
        _task, line = self.task_line()
        before = self.rows()
        for field, value in (
            ("title", "Друго"),
            ("category", "dj"),
            ("agreed", "1"),
            ("agreed", "800"),
            ("is_private", True),
            ("is_private", False),
        ):
            with self.subTest(field=field, value=value):
                response = self.change(line, planned="5", **{field: value})
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(list(response.data), [field])
        self.assertEqual(self.rows(), before)

    def test_the_task_still_names_and_hides_the_line(self):
        task, line = self.task_line()
        self.assertEqual(self.change(line, planned="900").status_code, 200)
        response = self.client.patch(
            self.task_url(task.pk),
            {"title": "Снимки и албум", "track": "bride", "is_private": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        line.refresh_from_db()
        self.assertEqual(
            (line.title, line.private_of, line.planned),
            ("Снимки и албум", "bride", Decimal("900")),
        )
        self.login(self.groom)
        self.assertEqual(self.change(line, planned="1").status_code, 404)
        self.assertEqual(self.delete(line).status_code, 404)
        self.login(self.bride)
        self.assertEqual(self.change(line, paid="5").status_code, 200)
        self.assertEqual(BudgetLine.objects.get(pk=line.pk).private_of, "bride")

    def test_a_task_with_a_new_kind_takes_its_line_there(self):
        task, line = self.task_line()
        Task.objects.filter(pk=task.pk).update(category=ServiceCategory.VIDEO)
        response = self.change(line, planned="1")
        self.assertEqual(response.data["category"], "video")

    def test_deleting_keeps_the_task_and_its_firm(self):
        task, line = self.task_line()
        self.assertEqual(self.delete(line).status_code, 204)
        task.refresh_from_db()
        self.assertEqual((task.status, task.business_id), (TaskStatus.DONE, self.photo.pk))
        self.assertFalse(BudgetLine.objects.exists())

    def test_a_line_left_by_a_deleted_task_is_like_a_hand_made_one(self):
        task, line = self.task_line()
        task.delete()
        response = self.change(line, title="Фотограф Ники", category="video", agreed="750")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            (response.data["title"], response.data["agreed"], response.data["task"]),
            ("Фотограф Ники", "750.00", None),
        )
        self.assertEqual(self.delete(line).status_code, 204)

    def test_a_task_that_became_the_venue_keeps_its_paid_line_as_it_is(self):
        task, line = self.task_line(paid="100")
        Task.objects.filter(pk=task.pk).update(category=ServiceCategory.VENUE)
        before = self.rows()
        response = self.change(line, paid="0")
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data["code"], "venue_not_a_row")
        self.assertEqual(self.rows(), before)
        self.assertEqual(self.delete(line).status_code, 204)


class DealAfterTheCostsTests(TrackCase):
    """Приетата оферта след промяна или триене на реда от „Разходи“."""

    def line_url(self, line):
        return f"/api/weddings/{self.wedding.pk}/budget/lines/{line.pk}/"

    def setUp(self):
        super().setUp()
        self.task = Task.objects.create(wedding=self.wedding, title="Снимки")
        self.recipient_one = self.recipient(task=self.task)
        self.deal_from(self.recipient_one, final_price="1000.00")
        self.line = BudgetLine.objects.get(task=self.task)

    def test_a_new_offer_changes_only_the_agreed_price(self):
        self.login(self.couple)
        response = self.client.patch(
            self.line_url(self.line),
            {"planned": "900", "paid": "150", "due_date": "2030-05-01"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.deal_from(self.recipient_one, final_price="1100.00")
        line = BudgetLine.objects.get()
        self.assertEqual(
            (line.pk, line.agreed, line.planned, line.paid, line.due_date),
            (self.line.pk, Decimal("1100"), Decimal("900"), Decimal("150"), date(2030, 5, 1)),
        )

    def test_after_deleting_the_line_the_next_offer_writes_one(self):
        self.login(self.couple)
        self.assertEqual(self.client.delete(self.line_url(self.line)).status_code, 204)
        self.task.refresh_from_db()
        self.assertEqual(self.task.business, self.firm_a)
        # Сделката не се пипа.
        self.assertEqual(Deal.objects.get().versions.count(), 1)
        self.deal_from(self.recipient_one, final_price="1100.00")
        line = BudgetLine.objects.get()
        self.assertEqual((line.task, line.agreed), (self.task, Decimal("1100")))
