"""Проби за единствения списък със задачи, готовите набори и сбора за началния екран."""

from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from unittest import mock

from django.core.exceptions import ValidationError
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.directory.models import Business, City, ServiceCategory
from apps.directory.testing import make_business
from apps.guests.models import Guest, GuestPart

from . import ready_set_data, task_kinds
from .models import (
    ORIGIN_COUPLE,
    ORIGIN_READY_SET,
    MemberPreset,
    Side,
    Task,
    TaskStatus,
    TaskTemplate,
    Wedding,
    WeddingMember,
)
from .ready_sets import apply_ready_set
from .task_rows import create_task_row, remove_task, today_for

TODAY = date(2027, 3, 10)
# Сватбата на пробите: достатъчно напред, за да са бъдещи и най-ранните срокове.
DAY = date(2028, 6, 10)
MISSING = 999999


def at_today(testcase):
    """Часовникът на пробата: обяд на TODAY."""
    noon = datetime(TODAY.year, TODAY.month, TODAY.day, 10, tzinfo=dt_timezone.utc)
    patcher = mock.patch.object(timezone, "now", return_value=noon)
    patcher.start()
    testcase.addCleanup(patcher.stop)


def closed_city():
    """Изключен град: фирмите в него не се виждат от младоженците."""
    return City.objects.create(
        slug="zatvoren", name="Затворен", latitude=42, longitude=25, is_active=False
    )


def common_rows():
    return TaskTemplate.objects.filter(set_code="common", condition="always")


class TaskModelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Наша")
        cls.other = Wedding.objects.create(owner=make_user("drug@example.com"), title="Тяхна")

    def add(self, **fields):
        fields.setdefault("title", "Задача")
        return Task.objects.create(wedding=self.wedding, **fields)

    def test_done_follows_the_status_and_cannot_be_set(self):
        task = self.add()
        self.assertEqual((task.status, task.done), (TaskStatus.TODO, False))
        task.status = TaskStatus.DONE
        self.assertTrue(task.done)
        with self.assertRaises(AttributeError):
            task.done = False

    def test_the_time_of_finishing_follows_the_status(self):
        task = self.add()
        task.status = TaskStatus.DONE
        task.save(update_fields=["status"])
        task.refresh_from_db()
        self.assertIsNotNone(task.completed_at)
        task.status = TaskStatus.DOING
        task.completed_by = self.couple
        task.save(update_fields=["status"])
        task.refresh_from_db()
        self.assertIsNone(task.completed_at)
        self.assertIsNone(task.completed_by)

    def test_open_rows_first_then_by_date_then_as_added(self):
        done = self.add(title="свършена", status=TaskStatus.DONE, due_date=date(2027, 1, 1))
        skipped = self.add(title="ненужна", status=TaskStatus.SKIPPED, due_date=date(2027, 1, 2))
        no_date = self.add(title="без срок")
        late = self.add(title="после", due_date=date(2027, 5, 1), status=TaskStatus.WAITING)
        first = self.add(title="първа", due_date=date(2027, 2, 1), status=TaskStatus.DOING)
        second = self.add(title="втора", due_date=date(2027, 2, 1))
        self.assertEqual(
            list(self.wedding.tasks.all()), [first, second, late, no_date, done, skipped]
        )

    def test_the_person_must_be_from_the_same_wedding(self):
        stranger = Guest.objects.create(wedding=self.other, full_name="Чужд")
        with self.assertRaises(ValidationError):
            create_task_row(self.wedding, origin=ORIGIN_COUPLE, title="X", person=stranger)
        self.assertFalse(self.wedding.tasks.exists())

    def test_a_removed_person_and_firm_leave_the_task(self):
        guest = Guest.objects.create(wedding=self.wedding, full_name="Кума")
        firm = make_business(self.couple, "Фирма")
        task = self.add(person=guest, business=firm)
        guest.delete()
        firm.delete()
        task.refresh_from_db()
        self.assertEqual((task.person, task.business), (None, None))


class CreateTaskRowTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.wedding = Wedding.objects.create(owner=make_user("maria@example.com"), title="Наша")

    def test_a_module_adds_its_row_under_its_code(self):
        task = create_task_row(self.wedding, origin="CER", title="Свидетелство", kind="paper")
        self.assertEqual((task.origin, task.kind, task.date_is_manual), ("CER", "paper", False))

    def test_unknown_origin_and_unknown_kind_of_firm_are_refused(self):
        for fields in ({"origin": "XYZ"}, {"origin": "cer"}, {"origin": "CER", "category": "no"}):
            with self.subTest(fields=fields), self.assertRaises(ValidationError):
                create_task_row(self.wedding, title="X", **fields)
        self.assertFalse(Task.objects.exists())

    def test_the_same_template_key_is_one_row(self):
        first = create_task_row(self.wedding, origin="CER", template_key="a", title="Едно")
        again = create_task_row(self.wedding, origin="CER", template_key="a", title="Друго")
        self.assertEqual((again.pk, again.title), (first.pk, "Едно"))
        # Друг модул със същия ключ си има свой ред.
        create_task_row(self.wedding, origin="AP", template_key="a", title="Три")
        self.assertEqual(Task.objects.count(), 2)

    def test_rows_of_a_module_are_skipped_and_never_deleted(self):
        task = create_task_row(self.wedding, origin="CER", template_key="a", title="Документ")
        with self.assertRaisesMessage(Exception, "module_row_stays"):
            remove_task(task)
        self.assertTrue(Task.objects.filter(pk=task.pk).exists())

    def test_a_date_written_by_the_couple_is_marked_as_theirs(self):
        task = create_task_row(self.wedding, origin=ORIGIN_COUPLE, title="X", due_date=TODAY)
        self.assertTrue(task.date_is_manual)


class SeedTests(TestCase):
    def test_three_bulgarian_sets_are_seeded(self):
        for set_code, track in (("common", "both"), ("bride", "bride"), ("groom", "groom")):
            with self.subTest(set_code=set_code):
                rows = TaskTemplate.objects.filter(country="BG", set_code=set_code)
                self.assertGreaterEqual(rows.filter(condition="always").count(), 15)
                self.assertLessEqual(rows.filter(condition="always").count(), 25)
                self.assertEqual(set(rows.values_list("track", flat=True)), {track})

    def test_every_seeded_row_is_valid_and_every_kind_of_firm_exists(self):
        self.assertEqual(TaskTemplate.objects.count(), len(ready_set_data.template_rows()))
        for template in TaskTemplate.objects.all():
            with self.subTest(key=template.key):
                template.full_clean()
        keys = {value for name, value in vars(task_kinds).items() if name.isupper()}
        self.assertEqual(keys - set(ServiceCategory.values), set())

    def test_loading_again_adds_nothing_and_keeps_the_changes_of_the_team(self):
        TaskTemplate.objects.filter(key="common.venue").update(title="Сменено")
        before = TaskTemplate.objects.count()
        ready_set_data.load_templates(TaskTemplate)
        self.assertEqual(TaskTemplate.objects.count(), before)
        self.assertEqual(TaskTemplate.objects.get(key="common.venue").title, "Сменено")


class ReadySetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")

    def setUp(self):
        at_today(self)
        self.wedding = Wedding.objects.create(owner=self.couple, title="Наша", date=DAY)

    def row(self, key):
        return self.wedding.tasks.get(template_key=key)

    def test_the_set_is_added_once_with_dates_counted_from_the_wedding(self):
        added = apply_ready_set(self.wedding, "both")
        self.assertEqual(len(added), common_rows().count())
        venue = self.row("common.venue")
        self.assertEqual(venue.due_date, DAY - timedelta(days=365))
        self.assertEqual(
            (venue.origin, venue.track, venue.kind, venue.category, venue.status),
            (ORIGIN_READY_SET, "both", "firm", "venue", TaskStatus.TODO),
        )
        self.assertFalse(venue.date_is_approximate)
        self.assertEqual(self.row("common.thank_you").due_date, DAY + timedelta(days=7))
        self.assertEqual(apply_ready_set(self.wedding, "both"), [])
        self.assertEqual(apply_ready_set(self.wedding, "common"), [])
        self.assertEqual(self.wedding.tasks.count(), len(added))

    def test_each_partner_has_a_set_of_their_own(self):
        apply_ready_set(self.wedding, "bride")
        self.assertEqual(set(self.wedding.tasks.values_list("track", flat=True)), {"bride"})
        self.assertTrue(self.row("bride.dress_order").is_private)
        apply_ready_set(self.wedding, "groom")
        self.assertEqual(self.wedding.tasks.filter(track="groom", is_private=True).count(), 1)

    def test_an_unknown_set_is_refused(self):
        with self.assertRaises(ValueError):
            apply_ready_set(self.wedding, "guests")

    def test_rows_with_a_condition_come_only_when_it_holds(self):
        apply_ready_set(self.wedding, "both")
        self.assertFalse(self.wedding.tasks.filter(template_key="common.church_candles").exists())
        added = apply_ready_set(self.wedding, "both", conditions=["church"])
        self.assertEqual(
            {task.template_key for task in added},
            {"common.church_documents", "common.church_candles"},
        )

    def test_deleted_and_skipped_rows_do_not_come_back(self):
        apply_ready_set(self.wedding, "both")
        remove_task(self.row("common.venue"))
        Task.objects.filter(template_key="common.dj").update(status=TaskStatus.SKIPPED)
        self.assertEqual(apply_ready_set(self.wedding, "both"), [])
        self.assertFalse(self.wedding.tasks.filter(template_key="common.venue").exists())
        self.assertIsNone(
            create_task_row(
                self.wedding, origin=ORIGIN_READY_SET, template_key="common.venue", title="X"
            )
        )

    def test_an_inactive_row_and_another_country_are_not_added(self):
        TaskTemplate.objects.filter(key="common.venue").update(is_active=False)
        apply_ready_set(self.wedding, "both")
        self.assertFalse(self.wedding.tasks.filter(template_key="common.venue").exists())
        abroad = Wedding.objects.create(owner=self.couple, title="Друга", country="RO")
        self.assertEqual(apply_ready_set(abroad, "both"), [])

    def test_without_a_date_there_are_no_due_dates(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Без дата")
        apply_ready_set(wedding, "both")
        self.assertFalse(wedding.tasks.filter(due_date__isnull=False).exists())

    def test_only_the_month_counts_from_its_last_day_and_is_approximate(self):
        wedding = Wedding.objects.create(
            owner=self.couple, title="Юни", date=date(2028, 6, 1), date_month_only=True
        )
        self.assertEqual(wedding.date, date(2028, 6, 30))
        apply_ready_set(wedding, "both")
        venue = wedding.tasks.get(template_key="common.venue")
        self.assertEqual(venue.due_date, date(2028, 6, 30) - timedelta(days=365))
        self.assertTrue(venue.date_is_approximate)

    def test_a_new_date_moves_only_the_open_rows_with_untouched_dates(self):
        apply_ready_set(self.wedding, "both")
        manual = self.row("common.venue")
        manual.due_date, manual.date_is_manual = date(2027, 4, 1), True
        manual.save()
        Task.objects.filter(template_key="common.dj").update(status=TaskStatus.DONE)
        Task.objects.filter(template_key="common.host").update(status=TaskStatus.SKIPPED)
        Task.objects.filter(template_key="common.photo").update(status=TaskStatus.WAITING)
        own = create_task_row(
            self.wedding, origin=ORIGIN_COUPLE, title="Моя", due_date=date(2027, 5, 5)
        )
        module = create_task_row(
            self.wedding, origin="CER", template_key="common.menu", title="Док", due_date=TODAY
        )
        before = {key: self.row(f"common.{key}").due_date for key in ("dj", "host")}

        new_day = DAY + timedelta(days=30)
        self.wedding.date = new_day
        self.wedding.save()

        self.assertEqual(self.row("common.photo").due_date, new_day - timedelta(days=270))
        self.assertEqual(self.row("common.venue").due_date, date(2027, 4, 1))
        for key, due_date in before.items():
            self.assertEqual(self.row(f"common.{key}").due_date, due_date)
        own.refresh_from_db()
        module.refresh_from_db()
        self.assertEqual((own.due_date, module.due_date), (date(2027, 5, 5), TODAY))

    def test_removing_the_date_or_knowing_only_the_month_is_followed(self):
        apply_ready_set(self.wedding, "both")
        self.wedding.date_month_only = True
        self.wedding.save(update_fields=["date", "date_month_only"])
        venue = self.row("common.venue")
        self.assertEqual(venue.due_date, date(2028, 6, 30) - timedelta(days=365))
        self.assertTrue(venue.date_is_approximate)
        self.wedding.date = None
        self.wedding.save()
        venue.refresh_from_db()
        self.assertEqual((venue.due_date, venue.date_is_approximate), (None, False))
        self.wedding.date = DAY
        self.wedding.save()
        venue.refresh_from_db()
        self.assertEqual(venue.due_date, DAY - timedelta(days=365))


class TaskApiTestCase(APITestCase):
    """Сватба с всички видове хора около нея."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.owner, title="Наша", date=DAY)
        cls.people = {}
        for preset in MemberPreset:
            user = make_user(f"{preset.value}@example.com")
            side = Side.BRIDE if preset == MemberPreset.PARENT else ""
            WeddingMember.objects.create(wedding=cls.wedding, user=user, preset=preset, side=side)
            cls.people[preset] = user
        cls.stranger = make_user("drug@example.com")
        cls.other = Wedding.objects.create(owner=cls.stranger, title="Тяхна")
        cls.guest = Guest.objects.create(wedding=cls.wedding, full_name="Кума Ана")
        cls.foreign_guest = Guest.objects.create(wedding=cls.other, full_name="Чужд")

    def setUp(self):
        at_today(self)
        self.login(self.owner)

    def login(self, user):
        self.client.force_authenticate(user)

    def url(self, pk=None, wedding=None):
        base = f"/api/weddings/{wedding or self.wedding.pk}/tasks/"
        return f"{base}{pk}/" if pk else base

    def home_url(self, wedding=None):
        return f"/api/weddings/{wedding or self.wedding.pk}/home/"

    def add(self, title="Задача", **fields):
        fields.setdefault("wedding", self.wedding)
        return Task.objects.create(title=title, **fields)

    def titles(self, **params):
        response = self.client.get(self.url(), params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row["title"] for row in response.data["results"]]


class TaskApiTests(TaskApiTestCase):
    def test_a_new_task_is_the_couples_own(self):
        response = self.client.post(
            self.url(),
            {
                "title": "Торта",
                "due_date": "2027-04-01",
                "category": "cake",
                "person": self.guest.pk,
                "origin": "CER",
                "template_key": "x",
                "wedding": self.other.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        task = Task.objects.get(pk=response.data["id"])
        self.assertEqual(
            (task.wedding, task.origin, task.template_key, task.created_by),
            (self.wedding, ORIGIN_COUPLE, "", self.owner),
        )
        self.assertTrue(task.date_is_manual)
        self.assertEqual(
            {name: response.data[name] for name in ("status", "done", "person", "track")},
            {"status": "todo", "done": False, "person": self.guest.pk, "track": "both"},
        )

    def test_wrong_values_are_refused(self):
        hidden = make_business(self.stranger, "Скрита", city=closed_city())
        for data in (
            {"status": "finished"},
            {"track": "guests"},
            {"category": "nothing"},
            {"person": self.foreign_guest.pk},
            {"person": MISSING},
            {"business": hidden.pk},
            {"notes": "а" * 2001},
        ):
            with self.subTest(data=data):
                response = self.client.post(self.url(), {"title": "X", **data}, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn(next(iter(data)), response.data)
        self.assertFalse(Task.objects.exists())

    def test_finishing_keeps_done_and_says_who(self):
        task = self.add()
        response = self.client.patch(self.url(task.pk), {"status": "done"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["done"])
        task.refresh_from_db()
        self.assertEqual(task.completed_by, self.owner)
        self.assertIsNotNone(task.completed_at)

    def test_done_is_only_for_reading(self):
        task = self.add()
        response = self.client.patch(self.url(task.pk), {"done": True}, format="json")
        self.assertEqual((response.status_code, response.data["done"]), (200, False))

    def test_only_a_date_changed_by_hand_becomes_manual(self):
        apply_ready_set(self.wedding, "both")
        task = self.wedding.tasks.get(template_key="common.venue")
        same = {"due_date": task.due_date.isoformat(), "title": "Залата"}
        self.assertEqual(
            self.client.patch(self.url(task.pk), same, format="json").data["date_is_manual"], False
        )
        changed = self.client.patch(self.url(task.pk), {"due_date": "2027-05-05"}, format="json")
        self.assertEqual(changed.data["date_is_manual"], True)

    def test_deleting_a_ready_row_is_remembered(self):
        apply_ready_set(self.wedding, "both")
        task = self.wedding.tasks.get(template_key="common.venue")
        self.assertEqual(self.client.delete(self.url(task.pk)).status_code, 204)
        self.assertEqual(apply_ready_set(self.wedding, "both"), [])

    def test_a_row_of_a_module_cannot_be_deleted_but_can_be_skipped(self):
        task = create_task_row(self.wedding, origin="CER", title="Документ")
        response = self.client.delete(self.url(task.pk))
        self.assertEqual((response.status_code, response.data["code"]), (403, "module_row_stays"))
        skipped = self.client.patch(self.url(task.pk), {"status": "skipped"}, format="json")
        self.assertEqual(skipped.status_code, 200)

    def test_a_firm_that_was_hidden_later_stays_on_the_task(self):
        firm = make_business(self.stranger, "Фирма")
        task = self.add(business=firm)
        Business.objects.filter(pk=firm.pk).update(city=closed_city())
        response = self.client.patch(
            self.url(task.pk), {"business": firm.pk, "title": "Ново"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)

    def test_the_task_list_is_free(self):
        self.assertEqual(self.client.post(self.url(), {"title": "X"}).status_code, 201)
        self.assertEqual(self.client.get(self.url()).status_code, 200)

    def test_a_task_added_as_done_says_who(self):
        response = self.client.post(self.url(), {"title": "X", "status": "done"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        task = Task.objects.get(pk=response.data["id"])
        self.assertEqual(task.completed_by, self.owner)
        self.assertIsNotNone(task.completed_at)

    def test_a_reopened_ready_row_follows_the_date_of_the_wedding_now(self):
        apply_ready_set(self.wedding, "both")
        task = self.wedding.tasks.get(template_key="common.venue")
        for closed, new_date in (("skipped", date(2029, 9, 1)), ("done", None)):
            with self.subTest(closed=closed, new_date=new_date):
                self.client.patch(self.url(task.pk), {"status": closed}, format="json")
                self.wedding.date = new_date
                self.wedding.save()
                response = self.client.patch(self.url(task.pk), {"status": "todo"}, format="json")
                self.assertEqual(response.status_code, 200, response.data)
                expected = new_date and (new_date - timedelta(days=365)).isoformat()
                self.assertEqual(
                    (response.data["due_date"], response.data["date_is_manual"]), (expected, False)
                )
                task.refresh_from_db()
                self.assertEqual(task.due_date and task.due_date.isoformat(), expected)

    def test_reopening_keeps_a_date_set_by_hand(self):
        apply_ready_set(self.wedding, "both")
        task = self.wedding.tasks.get(template_key="common.venue")
        self.client.patch(
            self.url(task.pk), {"due_date": "2027-05-05", "status": "done"}, format="json"
        )
        self.wedding.date = date(2029, 9, 1)
        self.wedding.save()
        response = self.client.patch(self.url(task.pk), {"status": "todo"}, format="json")
        self.assertEqual(response.data["due_date"], "2027-05-05")


class TaskFilterTests(TaskApiTestCase):
    def setUp(self):
        super().setUp()
        self.add("закъсняла", due_date=TODAY - timedelta(days=1), track="bride", kind="paper")
        self.add("свършена", due_date=TODAY - timedelta(days=1), status=TaskStatus.DONE)
        self.add("ненужна", due_date=TODAY, status=TaskStatus.SKIPPED)
        self.add("днес", due_date=TODAY, stage="event", origin="CER", person=self.guest)
        self.add("след шест дни", due_date=TODAY + timedelta(days=6), status=TaskStatus.DOING)
        self.add("след седем дни", due_date=TODAY + timedelta(days=7))
        self.add("без срок")
        self.add("чужда", wedding=self.other, due_date=TODAY)

    def test_each_filter(self):
        for params, expected in (
            ({"track": "bride"}, ["закъсняла"]),
            ({"stage": "event"}, ["днес"]),
            ({"kind": "paper"}, ["закъсняла"]),
            ({"origin": "CER"}, ["днес"]),
            ({"status": "doing"}, ["след шест дни"]),
            ({"person": self.guest.pk}, ["днес"]),
            ({"person": self.foreign_guest.pk}, []),
            ({"overdue": "1"}, ["закъсняла"]),
            ({"week": "1"}, ["днес", "след шест дни"]),
            ({"week": "1", "status": "doing"}, ["след шест дни"]),
        ):
            with self.subTest(params=params):
                self.assertEqual(self.titles(**params), expected)

    def test_rows_without_a_person(self):
        self.assertEqual(len(self.titles(person="none")), 6)

    def test_an_unknown_filter_value_is_refused(self):
        for params in (
            {"track": "x"},
            {"stage": "x"},
            {"kind": "x"},
            {"status": "x"},
            {"origin": "x"},
            {"person": "x"},
            {"person": "-1"},
            {"person": "9" * 30},
            {"overdue": "yes"},
            {"week": "2"},
        ):
            with self.subTest(params=params):
                response = self.client.get(self.url(), params)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.data), list(params))

    def test_filters_do_not_hide_a_row_from_its_own_address(self):
        task = self.wedding.tasks.get(title="без срок")
        self.assertEqual(self.client.get(self.url(task.pk), {"overdue": "1"}).status_code, 200)

    def test_today_is_by_the_clock_of_the_country(self):
        late = datetime(2027, 3, 10, 23, 0, tzinfo=dt_timezone.utc)
        with mock.patch.object(timezone, "now", return_value=late):
            self.assertEqual(today_for(self.wedding), date(2027, 3, 11))
            self.assertIn("днес", self.titles(overdue="1"))


class HomeTests(TaskApiTestCase):
    def test_the_summary(self):
        self.add("a", category="venue", status=TaskStatus.DONE)
        self.add("b", category="dress", status=TaskStatus.DONE)
        self.add("c", category="dress", due_date=TODAY - timedelta(days=1))
        self.add("d", category="photo", status=TaskStatus.WAITING, person=self.guest)
        self.add("e", category="video", status=TaskStatus.SKIPPED, due_date=TODAY)
        self.add("f", category="cake", due_date=TODAY + timedelta(days=2))
        self.add("g", wedding=self.other, due_date=TODAY)
        response = self.client.get(self.home_url())
        self.assertEqual(response.status_code, 200)
        summary = dict(response.data)
        kinds = summary.pop("kinds")
        self.assertEqual(
            summary,
            {"total": 5, "done": 2, "overdue": 1, "this_week": 1, "without_person": 2},
        )
        self.assertEqual(
            [(row["category"], row["status"], row["done"], row["total"]) for row in kinds],
            [
                ("venue", "done", 1, 1),
                ("dress", "doing", 1, 2),
                ("photo", "waiting", 0, 1),
                ("video", "skipped", 0, 0),
                ("cake", "todo", 0, 1),
            ],
        )

    def test_an_empty_list(self):
        self.assertEqual(
            self.client.get(self.home_url()).data,
            {
                "total": 0,
                "done": 0,
                "overdue": 0,
                "this_week": 0,
                "without_person": 0,
                "kinds": [],
            },
        )


class TaskAccessTests(TaskApiTestCase):
    def setUp(self):
        super().setUp()
        self.task = self.add("обща", category="cake")
        Guest.objects.create(
            wedding=self.wedding,
            full_name="Мария",
            part=GuestPart.PARTNER,
            side=Side.BRIDE,
            user=self.owner,
        )
        self.secret = self.add("скрита", track="bride", category="dress", is_private=True)

    def test_only_the_owner_of_the_list_sees_the_private_row(self):
        for user, titles in (
            (self.owner, ["обща", "скрита"]),
            (self.people[MemberPreset.PARTNER], ["обща"]),
        ):
            self.login(user)
            self.assertEqual(self.titles(), titles)
            self.assertEqual(self.client.get(self.home_url()).data["total"], len(titles))

    def test_a_helper_never_sees_a_private_row(self):
        missing = self.client.get(self.url(MISSING)).data
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            with self.subTest(preset=preset):
                self.login(self.people[preset])
                self.assertEqual(self.titles(), ["обща"])
                response = self.client.get(self.url(self.secret.pk))
                self.assertEqual((response.status_code, response.data), (404, missing))
                home = self.client.get(self.home_url()).data
                self.assertEqual(home["total"], 1)
                self.assertEqual([row["category"] for row in home["kinds"]], ["cake"])
        self.login(self.people[MemberPreset.KUM])
        for method in ("patch", "delete"):
            response = getattr(self.client, method)(self.url(self.secret.pk), {"title": "Y"})
            self.assertEqual(response.status_code, 404)
        self.assertTrue(Task.objects.filter(pk=self.secret.pk, title="скрита").exists())

    def test_a_helper_cannot_hide_a_row_or_choose_a_firm(self):
        firm = make_business(self.stranger, "Фирма")
        self.login(self.people[MemberPreset.KUM])
        for data in ({"is_private": True}, {"business": firm.pk}):
            with self.subTest(data=data):
                for response in (
                    self.client.post(self.url(), {"title": "X", **data}, format="json"),
                    self.client.patch(self.url(self.task.pk), data, format="json"),
                ):
                    self.assertEqual(
                        (response.status_code, response.data["code"]), (403, "couple_only")
                    )
        # Същите стойности като досегашните не са промяна.
        response = self.client.patch(
            self.url(self.task.pk),
            {"is_private": False, "business": None, "title": "обща"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Task.objects.count(), 2)

    def test_the_kum_writes_the_parent_and_the_viewer_only_read(self):
        self.login(self.people[MemberPreset.KUM])
        self.assertEqual(self.client.post(self.url(), {"title": "X"}).status_code, 201)
        for preset in (MemberPreset.PARENT, MemberPreset.VIEWER):
            with self.subTest(preset=preset):
                self.login(self.people[preset])
                self.assertEqual(self.client.get(self.url()).status_code, 200)
                for response in (
                    self.client.post(self.url(), {"title": "Y"}),
                    self.client.patch(self.url(self.task.pk), {"status": "done"}),
                    self.client.delete(self.url(self.task.pk)),
                ):
                    self.assertEqual(response.status_code, 403)
        self.assertEqual(self.wedding.tasks.count(), 3)

    def test_another_wedding_is_404_everywhere(self):
        self.login(self.stranger)
        missing = self.client.get(self.url(wedding=MISSING))
        for response in (
            self.client.get(self.url()),
            self.client.get(self.url(self.task.pk)),
            self.client.post(self.url(), {"title": "X"}),
            self.client.patch(self.url(self.task.pk), {"title": "X"}),
            self.client.delete(self.url(self.task.pk)),
            self.client.get(self.home_url()),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        # И ред от чужда сватба през своя адрес.
        own = self.url(self.task.pk, wedding=self.other.pk)
        self.assertEqual(self.client.get(own).status_code, 404)

    def test_without_login_there_is_nothing(self):
        self.client.force_authenticate(None)
        for url in (self.url(), self.url(self.task.pk), self.home_url()):
            self.assertEqual(self.client.get(url).status_code, 401)

    def test_an_unconfirmed_email_only_looks(self):
        User.objects.filter(pk=self.owner.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.owner.pk))
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assertEqual(self.client.get(self.home_url()).status_code, 200)
        for response in (
            self.client.post(self.url(), {"title": "X"}),
            self.client.patch(self.url(self.task.pk), {"title": "X"}),
            self.client.delete(self.url(self.task.pk)),
        ):
            self.assertEqual(
                (response.status_code, response.data["code"]), (403, "email_not_verified")
            )


class DemoProfileTests(APITestCase):
    """Пробният профил само гледа — по една проба за всеки нов адрес."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("proba@svatbatami.example")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Пробна")
        cls.task = Task.objects.create(wedding=cls.wedding, title="Торта")

    def setUp(self):
        token = RefreshToken.for_user(self.couple)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        self.base = f"/api/weddings/{self.wedding.pk}/"

    def refused(self, response):
        self.assertEqual((response.status_code, response.json()["code"]), (403, "demo_read_only"))

    def test_task_list_address(self):
        url = f"{self.base}tasks/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.refused(self.client.post(url, {"title": "X"}, format="json"))
        self.assertEqual(Task.objects.count(), 1)

    def test_task_address(self):
        url = f"{self.base}tasks/{self.task.pk}/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.refused(self.client.patch(url, {"status": "done"}, format="json"))
        self.refused(self.client.put(url, {"title": "X"}, format="json"))
        self.refused(self.client.delete(url))
        self.task.refresh_from_db()
        self.assertEqual((self.task.title, self.task.status), ("Торта", "todo"))

    def test_home_address(self):
        url = f"{self.base}home/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.refused(self.client.post(url, {}, format="json"))


class WeddingMonthOnlyApiTests(TaskApiTestCase):
    def patch(self, **data):
        return self.client.patch(f"/api/weddings/{self.wedding.pk}/", data, format="json")

    def test_only_the_month_is_kept_as_its_last_day(self):
        response = self.patch(date="2028-07-01", date_month_only=True)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            (response.data["date"], response.data["date_month_only"]), ("2028-07-31", True)
        )

    def test_another_date_without_the_flag_is_an_exact_one(self):
        self.patch(date="2028-07-01", date_month_only=True)
        same = self.patch(date="2028-07-31", title="Ново")
        self.assertTrue(same.data["date_month_only"])
        exact = self.patch(date="2028-07-15")
        self.assertEqual(
            (exact.data["date"], exact.data["date_month_only"]), ("2028-07-15", False)
        )

    def test_the_current_month_counts_as_a_wedding_that_has_not_passed(self):
        user = make_user("nova@example.com")
        self.login(user)
        first = self.client.post(
            "/api/weddings/",
            {"title": "Март", "date": "2027-03-01", "date_month_only": True},
            format="json",
        )
        self.assertEqual(first.data["date"], "2027-03-31")
        second = self.client.post("/api/weddings/", {"title": "Втора"}, format="json")
        self.assertEqual(second.data["code"], "active_wedding_exists")

    def test_a_date_at_the_edge_of_the_calendar_leaves_out_impossible_due_dates(self):
        apply_ready_set(self.wedding, "both")
        # Ред, чийто срок излиза извън календара, остава без срок; другите си го имат.
        for day, without, with_date in (
            ("9999-12-31", "common.thank_you", "common.venue"),
            ("0001-06-01", "common.venue", "common.thank_you"),
        ):
            with self.subTest(day=day):
                response = self.patch(date=day)
                self.assertEqual(response.status_code, 200, response.data)
                rows = self.wedding.tasks
                self.assertIsNone(rows.get(template_key=without).due_date)
                self.assertIsNotNone(rows.get(template_key=with_date).due_date)


class DoneToStatusMigrationTests(TransactionTestCase):
    """Заварените задачи получават състояние според отметката си."""

    BEFORE = [("weddings", "0005_task_final_shape")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_tasks_keep_what_was_ticked(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        owner = old.get_model("accounts", "User").objects.create(email="maria@example.com")
        wedding = old.get_model("weddings", "Wedding").objects.create(owner=owner, title="Наша")
        OldTask = old.get_model("weddings", "Task")
        done = OldTask.objects.create(wedding=wedding, title="а", done=True, due_date=TODAY).pk
        undone = OldTask.objects.create(wedding=wedding, title="б").pk

        self.to_latest()

        done, undone = Task.objects.get(pk=done), Task.objects.get(pk=undone)
        self.assertEqual((done.status, done.done, done.date_is_manual), ("done", True, True))
        self.assertEqual(done.completed_at, done.updated_at)
        self.assertEqual(
            (undone.status, undone.done, undone.date_is_manual, undone.completed_at),
            ("todo", False, False, None),
        )
        defaults = (done.origin, done.track, done.kind, done.stage)
        self.assertEqual(defaults, ("couple", "both", "todo", "pre_event"))

        # И назад: отметката се връща.
        old = self.migrate(self.BEFORE)
        self.assertEqual(
            list(old.get_model("weddings", "Task").objects.order_by("id").values_list("done")),
            [(True,), (False,)],
        )
