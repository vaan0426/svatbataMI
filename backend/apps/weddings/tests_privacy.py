"""Проби за личните списъци и проверката „скрито или споделено“.

По една проба на отказ за всяка гледна точка: другият от двойката, помощник,
човек от чужда сватба, пробният профил и невлязъл посетител — за списъка, за
отделния ред, за бройките в /home/ и за превключването „скрито“.
"""

from datetime import timedelta
from unittest import mock

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone, translation
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.budget.services import summarize
from apps.core.models import Setting
from apps.guests.models import Guest, GuestPart
from apps.plans.services import usage_for

from .admin import number_of
from .models import (
    ORIGIN_READY_SET,
    MemberPreset,
    Side,
    Task,
    TaskTemplate,
    Wedding,
    WeddingMember,
)
from .privacy import filter_visible, notice_title, track_of, visible_to
from .rights import NO_RIGHTS, rights_for
from .task_rows import create_task_row
from .tests_tasks import DAY, MISSING, at_today
from .tracks import TrackCoupleOnly, start_track

HELPERS = (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER)


def keys(set_code, **filters):
    rows = TaskTemplate.objects.filter(set_code=set_code, condition="always", **filters)
    return set(rows.values_list("key", flat=True))


class TrackTestCase(APITestCase):
    """Сватба с булка (собственикът), младоженец (другият вход) и помощници."""

    with_partner = True

    @classmethod
    def setUpTestData(cls):
        cls.bride = make_user("maria@example.com", first_name="Мария")
        cls.wedding = Wedding.objects.create(owner=cls.bride, title="Наша", date=DAY)
        cls.groom = make_user("ivan@example.com", first_name="Иван")
        if cls.with_partner:
            WeddingMember.objects.create(
                wedding=cls.wedding, user=cls.groom, preset=MemberPreset.PARTNER
            )
        cls.helpers = {}
        for preset in HELPERS:
            user = make_user(f"{preset.value}@example.com")
            side = Side.BRIDE if preset == MemberPreset.PARENT else ""
            WeddingMember.objects.create(wedding=cls.wedding, user=user, preset=preset, side=side)
            cls.helpers[preset] = user
        cls.stranger = make_user("drug@example.com")
        cls.other = Wedding.objects.create(owner=cls.stranger, title="Тяхна")

    def setUp(self):
        at_today(self)
        self.login(self.bride)

    def login(self, user):
        self.client.force_authenticate(user)

    def url(self, path, wedding=None):
        return f"/api/weddings/{wedding or self.wedding.pk}/{path}"

    def task_url(self, pk=None, wedding=None):
        return self.url(f"tasks/{pk}/" if pk else "tasks/", wedding)

    def start_url(self, track, wedding=None):
        return self.url(f"tracks/{track}/start/", wedding)

    def start(self, user, track, private=False, **answers):
        self.login(user)
        return self.client.post(
            self.start_url(track), {"default_private": private, **answers}, format="json"
        )

    def started(self, user, track, **answers):
        response = self.start(user, track, **answers)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def listed(self, **params):
        response = self.client.get(self.task_url(), params)
        self.assertEqual(response.status_code, 200, response.data)
        rows = list(response.data["results"])
        while response.data["next"]:
            response = self.client.get(response.data["next"])
            rows += response.data["results"]
        return rows

    def titles(self):
        return {row["title"] for row in self.listed()}

    def total(self):
        return self.client.get(self.url("home/")).data["total"]

    def add(self, title, **fields):
        fields.setdefault("wedding", self.wedding)
        return Task.objects.create(title=title, **fields)

    def opened_at(self):
        return Wedding.objects.get(pk=self.wedding.pk).common_opened_at

    def common_rows(self):
        return self.wedding.tasks.filter(origin=ORIGIN_READY_SET, track="both")


class SecretTestCase(TrackTestCase):
    """Двамата са подредили списъците си; булката има скрита задача."""

    def setUp(self):
        super().setUp()
        self.started(self.bride, "bride")
        self.started(self.groom, "groom")
        # Готовите набори пречат на бройките: остават само редовете на пробата.
        Task.objects.all().delete()
        self.secret = self.add("скрита", track="bride", category="dress", is_private=True)
        self.shared = self.add("споделена", track="bride", category="cake")
        self.login(self.bride)


class OwnerOfTheListTests(SecretTestCase):
    def test_the_owner_sees_her_private_rows(self):
        self.assertEqual(self.titles(), {"скрита", "споделена"})
        self.assertEqual(self.client.get(self.task_url(self.secret.pk)).status_code, 200)
        self.assertEqual(self.total(), 2)

    def test_the_owner_hides_and_shows_a_row(self):
        for private in (True, False):
            response = self.client.patch(
                self.task_url(self.shared.pk), {"is_private": private}, format="json"
            )
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data["is_private"], private)

    def test_a_shared_row_cannot_be_private(self):
        common = self.add("обща")
        responses = (
            self.client.patch(self.task_url(common.pk), {"is_private": True}, format="json"),
            self.client.post(self.task_url(), {"title": "X", "is_private": True}, format="json"),
            self.client.patch(self.task_url(self.secret.pk), {"track": "both"}, format="json"),
        )
        for response in responses:
            self.assertEqual(response.status_code, 400, response.data)
            self.assertIn("is_private", response.data)
        self.assertFalse(Task.objects.filter(track="both", is_private=True).exists())
        shown = self.client.patch(
            self.task_url(self.secret.pk), {"track": "both", "is_private": False}, format="json"
        )
        self.assertEqual(shown.status_code, 200, shown.data)

    def test_no_module_can_add_a_private_shared_row(self):
        with self.assertRaises(ValidationError):
            create_task_row(self.wedding, origin="CER", title="X", is_private=True)

    def test_a_private_row_does_not_move_to_the_partners_list(self):
        response = self.client.patch(
            self.task_url(self.secret.pk), {"track": "groom"}, format="json"
        )
        self.assertEqual((response.status_code, response.data["code"]), (403, "not_track_owner"))


class OtherPartnerDenialTests(SecretTestCase):
    def setUp(self):
        super().setUp()
        self.login(self.groom)

    def test_the_list(self):
        self.assertEqual(self.titles(), {"споделена"})
        self.assertEqual(self.client.get(self.task_url(), {"track": "bride"}).data["count"], 1)

    def test_the_row_is_as_if_missing(self):
        missing = self.client.get(self.task_url(MISSING))
        for response in (
            self.client.get(self.task_url(self.secret.pk)),
            self.client.patch(self.task_url(self.secret.pk), {"title": "Y"}, format="json"),
            self.client.delete(self.task_url(self.secret.pk)),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        self.assertTrue(Task.objects.filter(pk=self.secret.pk, title="скрита").exists())

    def test_the_counts(self):
        home = self.client.get(self.url("home/")).data
        self.assertEqual((home["total"], home["without_person"]), (1, 1))
        self.assertEqual([row["category"] for row in home["kinds"]], ["cake"])

    def test_he_cannot_hide_a_row_of_her_list(self):
        for response in (
            self.client.patch(self.task_url(self.shared.pk), {"is_private": True}, format="json"),
            self.client.post(
                self.task_url(),
                {"title": "X", "track": "bride", "is_private": True},
                format="json",
            ),
            # Нито с преместване в неговия списък, където би могъл да го скрие.
            self.client.patch(self.task_url(self.shared.pk), {"track": "groom"}, format="json"),
        ):
            self.assertEqual(
                (response.status_code, response.data["code"]), (403, "not_track_owner")
            )
        self.shared.refresh_from_db()
        self.assertEqual((self.shared.track, self.shared.is_private), ("bride", False))
        self.assertEqual(Task.objects.count(), 2)

    def test_the_same_value_is_not_a_change(self):
        response = self.client.patch(
            self.task_url(self.shared.pk), {"is_private": False, "status": "done"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)


class HelperDenialTests(SecretTestCase):
    def test_the_list_the_row_and_the_counts(self):
        missing = self.client.get(self.task_url(MISSING)).data
        for preset, user in self.helpers.items():
            with self.subTest(preset=preset):
                self.login(user)
                self.assertEqual(self.titles(), {"споделена"})
                response = self.client.get(self.task_url(self.secret.pk))
                self.assertEqual((response.status_code, response.data), (404, missing))
                self.assertEqual(self.total(), 1)

    def test_the_toggle(self):
        self.login(self.helpers[MemberPreset.KUM])
        response = self.client.patch(
            self.task_url(self.shared.pk), {"is_private": True}, format="json"
        )
        self.assertEqual((response.status_code, response.data["code"]), (403, "couple_only"))
        hidden = self.client.patch(
            self.task_url(self.secret.pk), {"is_private": False}, format="json"
        )
        self.assertEqual(hidden.status_code, 404)

    def test_a_partner_who_became_a_helper_sees_nothing_hidden(self):
        his = self.add("негова", track="groom", is_private=True)
        WeddingMember.objects.filter(user=self.groom).update(role="helper", preset="viewer")
        self.assertFalse(visible_to(self.groom, his))
        self.login(self.groom)
        self.assertEqual(self.titles(), {"споделена"})


class OtherWeddingDenialTests(SecretTestCase):
    def test_everything_is_404(self):
        self.login(self.stranger)
        missing = self.client.get(self.task_url(wedding=MISSING))
        for response in (
            self.client.get(self.task_url()),
            self.client.get(self.task_url(self.secret.pk)),
            self.client.get(self.url("home/")),
            self.client.patch(self.task_url(self.secret.pk), {"is_private": False}, format="json"),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        # И през адреса на своята сватба.
        own = self.task_url(self.secret.pk, wedding=self.other.pk)
        self.assertEqual(self.client.get(own).status_code, 404)

    def test_the_check_itself_says_no(self):
        self.assertFalse(visible_to(self.stranger, self.secret))
        self.assertFalse(visible_to(self.stranger, self.shared))
        self.assertEqual(list(filter_visible(self.stranger, Task.objects.all())), [])


class AnonymousDenialTests(SecretTestCase):
    def test_nothing_without_login(self):
        self.client.force_authenticate(None)
        for response in (
            self.client.get(self.task_url()),
            self.client.get(self.task_url(self.secret.pk)),
            self.client.get(self.url("home/")),
            self.client.patch(self.task_url(self.secret.pk), {"is_private": False}, format="json"),
        ):
            self.assertEqual(response.status_code, 401)
        self.assertFalse(visible_to(None, self.shared))
        self.assertEqual(list(filter_visible(None, Task.objects.all())), [])


class OneCheckTests(SecretTestCase):
    def test_the_list_helper_and_the_check_agree(self):
        common = self.add("обща")
        his = self.add("негова", track="groom", is_private=True)
        # Сгрешен ред, записан покрай проверките: помощник не го вижда и той.
        wrong = self.add("обща и скрита", is_private=True)
        rows = (self.secret, self.shared, common, his, wrong)
        for user, count in (
            (self.bride, 4),
            (self.groom, 4),
            *((helper, 2) for helper in self.helpers.values()),
            (self.stranger, 0),
        ):
            with self.subTest(user=user.email):
                expected = {row for row in rows if visible_to(user, row)}
                self.assertEqual(len(expected), count)
                self.assertEqual(set(filter_visible(user, Task.objects.all())), expected)

    def test_a_list_nobody_holds_shows_nothing_hidden(self):
        Guest.objects.filter(part=GuestPart.PARTNER, side="bride").delete()
        for user in (self.bride, self.groom):
            self.assertFalse(visible_to(user, self.secret))

    def test_a_notice_carries_no_title_of_a_hidden_row(self):
        self.assertEqual(notice_title(self.bride, self.secret), "скрита")
        self.assertEqual(notice_title(self.groom, self.shared), "споделена")
        with translation.override("en"):
            self.assertEqual(notice_title(self.groom, self.secret), "A private task")
        with translation.override("bg"):
            self.assertEqual(notice_title(self.groom, self.secret), "Скрита задача")

    def test_the_admin_and_the_team_are_not_members(self):
        admin = User.objects.create_superuser("shef@example.com", "x")
        self.assertFalse(visible_to(admin, self.secret))
        self.assertFalse(visible_to(admin, self.shared))


class StartTests(TrackTestCase):
    def test_the_login_gets_its_row_and_its_ready_set(self):
        data = self.started(self.bride, "bride")
        self.assertEqual(data["my_track"], "bride")
        self.assertFalse(data["default_private"])
        row = Guest.objects.get(wedding=self.wedding, part=GuestPart.PARTNER)
        self.assertEqual(
            (row.side, row.user, row.full_name, row.track_ready_at),
            ("bride", self.bride, "Мария", timezone.now()),
        )
        self.assertEqual(track_of(self.wedding, self.bride), "bride")
        rows = self.wedding.tasks.filter(track="bride")
        self.assertEqual(set(rows.values_list("template_key", flat=True)), keys("bride"))
        self.assertEqual(
            set(rows.filter(is_private=True).values_list("template_key", flat=True)),
            keys("bride", default_private=True),
        )
        self.assertFalse(self.wedding.tasks.exclude(track="bride").exists())

    def test_private_by_default_hides_the_whole_set_and_the_new_rows(self):
        self.started(self.bride, "bride", private=True)
        self.assertFalse(self.wedding.tasks.filter(track="bride", is_private=False).exists())
        for send in ("json", "multipart"):
            with self.subTest(send=send):
                response = self.client.post(
                    self.task_url(), {"title": "Моя", "track": "bride"}, format=send
                )
                self.assertEqual(response.status_code, 201, response.data)
                self.assertTrue(response.data["is_private"])
        said = self.client.post(
            self.task_url(), {"title": "Х", "track": "bride", "is_private": False}, format="json"
        )
        self.assertFalse(said.data["is_private"])
        self.assertFalse(self.client.post(self.task_url(), {"title": "Обща"}).data["is_private"])
        # Ред от друг модул също е скрит; ред, добавен от другия, не е.
        self.assertTrue(
            create_task_row(self.wedding, origin="CER", title="М", track="bride").is_private
        )
        self.login(self.groom)
        his = self.client.post(self.task_url(), {"title": "Й", "track": "bride"}, format="json")
        self.assertEqual((his.status_code, his.data["is_private"]), (201, False))

    def test_the_answers_choose_the_rows_with_a_condition(self):
        self.started(self.bride, "bride", rented_dress=True, has_bridesmaids=True)
        for key in ("bride.return_dress", "bride.bridesmaids_dresses"):
            self.assertTrue(self.wedding.tasks.filter(template_key=key).exists(), key)
        self.started(self.groom, "groom")
        self.assertFalse(self.wedding.tasks.filter(template_key="groom.return_suit").exists())

    def test_the_second_time_nothing_changes(self):
        first = self.started(self.bride, "bride")
        before = list(self.wedding.tasks.values_list("pk", "is_private", "updated_at"))
        self.wedding.tasks.filter(template_key="bride.shoes").delete()
        again = self.start(self.bride, "bride", private=True, rented_dress=True)
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data, first)
        after = list(self.wedding.tasks.values_list("pk", "is_private", "updated_at"))
        self.assertEqual(len(after), len(before) - 1)
        self.assertLessEqual(set(after), set(before))
        self.assertEqual(Guest.objects.filter(part=GuestPart.PARTNER).count(), 1)

    def test_the_answer_about_privacy_is_required(self):
        for send in ("json", "multipart"):
            with self.subTest(send=send):
                response = self.client.post(self.start_url("bride"), {}, format=send)
                self.assertEqual(response.status_code, 400)
                self.assertIn("default_private", response.data)
        self.assertFalse(Guest.objects.filter(part=GuestPart.PARTNER).exists())

    def test_the_partners_list_and_a_second_list_are_refused(self):
        self.started(self.bride, "bride")
        response = self.start(self.groom, "bride")
        self.assertEqual((response.status_code, response.data["code"]), (403, "track_taken"))
        response = self.start(self.bride, "groom")
        self.assertEqual(
            (response.status_code, response.data["code"]), (403, "other_track_is_yours")
        )
        self.assertEqual(Guest.objects.filter(part=GuestPart.PARTNER).count(), 1)
        self.assertFalse(self.wedding.tasks.filter(track="groom").exists())

    def test_a_very_long_name_fits_in_the_row(self):
        # SQLite приема и по-дълъг текст, PostgreSQL — не: дължината се проверява тук.
        User.objects.filter(pk=self.bride.pk).update(first_name="А" * 150, last_name="Б" * 150)
        self.started(User.objects.get(pk=self.bride.pk), "bride")
        row = Guest.objects.get(wedding=self.wedding, part=GuestPart.PARTNER)
        limit = Guest._meta.get_field("full_name").max_length
        self.assertEqual(row.full_name, ("А" * 150 + " " + "Б" * 150)[:limit])

    def test_the_saved_side_of_the_partner_says_whose_list_is_whose(self):
        for his, hers in (("groom", "bride"), ("bride", "groom")):
            with self.subTest(partner_side=his), transaction.atomic():
                WeddingMember.objects.filter(user=self.groom).update(side=his)
                # Преди някой да е взел списък: нито другият взима чуждия, нито
                # собственикът на сватбата — този на партньора.
                for user, track in ((self.groom, hers), (self.bride, his)):
                    response = self.start(user, track)
                    self.assertEqual(response.status_code, 403, response.data)
                    self.assertEqual(response.data["code"], "track_taken")
                self.assertFalse(Guest.objects.exists())
                self.assertFalse(Task.objects.exists())
                self.assertEqual(self.started(self.groom, his)["my_track"], his)
                self.assertEqual(self.started(self.bride, hers)["my_track"], hers)
                transaction.set_rollback(True)

    def test_a_side_saved_later_does_not_take_a_held_list_away(self):
        self.started(self.groom, "bride")
        WeddingMember.objects.filter(user=self.groom).update(side="groom")
        self.assertEqual(self.started(self.groom, "bride")["my_track"], "bride")

    def test_a_list_stays_with_its_login_after_the_access_is_taken_away(self):
        self.started(self.groom, "groom", private=True)
        WeddingMember.objects.filter(user=self.groom).delete()
        newcomer = make_user("nov@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=newcomer, preset="partner")
        response = self.start(newcomer, "groom")
        self.assertEqual((response.status_code, response.data["code"]), (403, "track_taken"))
        self.assertEqual(self.titles(), set())
        hidden = self.wedding.tasks.filter(track="groom").first()
        self.assertFalse(visible_to(self.groom, hidden))

    def test_a_list_whose_profile_is_deleted_is_given_to_nobody(self):
        self.started(self.groom, "groom", private=True)
        hidden = self.wedding.tasks.filter(track="groom").first()
        self.groom.delete()
        newcomer = make_user("nov@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=newcomer, preset="partner")
        for user in (self.bride, newcomer):
            with self.subTest(user=user.email):
                response = self.start(user, "groom")
                self.assertEqual(
                    (response.status_code, response.data["code"]), (403, "track_taken")
                )
                self.assertNotIn("groom", self.client.get(self.url("tracks/")).data["can_start"])
                self.assertFalse(visible_to(user, hidden))
        # Другият, никога незапочнат списък си е свободен.
        self.started(newcomer, "bride")

    def test_the_access_is_asked_again_under_the_lock(self):
        couple = rights_for(self.wedding, self.groom)
        with mock.patch("apps.weddings.tracks.rights_for", side_effect=[couple, NO_RIGHTS]):
            with self.assertRaises(TrackCoupleOnly):
                start_track(self.wedding, self.groom, "groom", default_private=False)
        self.assertFalse(Guest.objects.filter(user=self.groom).exists())

    def test_the_database_keeps_one_owner_per_list(self):
        def row(**fields):
            fields = {"part": GuestPart.PARTNER, "side": "bride", "user": None, **fields}
            with transaction.atomic():
                return Guest.objects.create(wedding=self.wedding, full_name="Х", **fields)

        row(user=self.bride)
        for fields in ({}, {"side": "groom", "user": self.bride}, {"side": "both"}, {"side": ""}):
            with self.subTest(fields=fields), self.assertRaises(IntegrityError):
                row(**fields)

    def test_the_two_are_not_guests(self):
        self.wedding.expected_guests = 80
        self.wedding.save()
        self.started(self.bride, "bride")
        self.started(self.groom, "groom")
        Guest.objects.filter(part=GuestPart.PARTNER).update(phone="0888")
        self.assertEqual(summarize(self.wedding).guest_count, 80)
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), 0)
        counted = Wedding.objects.annotate(guest_count=number_of("guests"))
        self.assertEqual(counted.get(pk=self.wedding.pk).guest_count, 0)

    def test_there_is_no_such_list(self):
        for track in ("both", "common", "x"):
            with self.subTest(track=track):
                self.assertEqual(self.start(self.bride, track).status_code, 404)

    def test_only_the_couple_starts_a_list(self):
        for preset, user in self.helpers.items():
            with self.subTest(preset=preset):
                response = self.start(user, "bride")
                self.assertEqual(response.status_code, 403)
        kum = self.start(self.helpers[MemberPreset.KUM], "bride")
        self.assertEqual(kum.data["code"], "couple_only")
        self.assertEqual(self.start(self.stranger, "bride").status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(self.start_url("bride"), {}).status_code, 401)
        self.assertEqual(self.client.get(self.url("tracks/")).status_code, 401)
        self.assertFalse(Guest.objects.exists())
        self.assertFalse(Task.objects.exists())

    def test_an_unconfirmed_email_only_looks(self):
        User.objects.filter(pk=self.bride.pk).update(email_verified_at=None)
        bride = User.objects.get(pk=self.bride.pk)
        response = self.start(bride, "bride")
        self.assertEqual((response.status_code, response.data["code"]), (403, "email_not_verified"))
        self.assertEqual(self.client.get(self.url("tracks/")).status_code, 200)

    def test_the_state_of_the_lists(self):
        data = self.client.get(self.url("tracks/")).data
        self.assertEqual(
            data,
            {
                "my_track": None,
                "default_private": None,
                "two_logins": True,
                "common_opened_at": None,
                "common_opens_at": None,
                "can_start": ["bride", "groom"],
                "tracks": [
                    {"track": "bride", "ready_at": None, "mine": False},
                    {"track": "groom", "ready_at": None, "mine": False},
                ],
            },
        )
        self.started(self.bride, "bride", private=True)
        self.login(self.groom)
        data = self.client.get(self.url("tracks/")).data
        # Изборът на другия за скриване не се казва.
        self.assertEqual((data["my_track"], data["default_private"]), (None, None))
        self.assertEqual([row["mine"] for row in data["tracks"]], [False, False])
        self.assertIsNotNone(data["tracks"][0]["ready_at"])
        self.login(self.stranger)
        self.assertEqual(self.client.get(self.url("tracks/")).status_code, 404)


class StartScreenStateTests(TrackTestCase):
    """Какво казва адресът на екрана: кой списък може да се започне и кога се отваря общият."""

    def state(self, user):
        self.login(user)
        response = self.client.get(self.url("tracks/"))
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_a_taken_list_is_not_offered_to_the_other(self):
        self.assertEqual(self.started(self.bride, "bride")["can_start"], [])
        self.assertEqual(self.state(self.groom)["can_start"], ["groom"])

    def test_the_saved_side_says_which_list_is_offered(self):
        WeddingMember.objects.filter(user=self.groom).update(side="bride")
        self.assertEqual(self.state(self.groom)["can_start"], ["bride"])
        self.assertEqual(self.state(self.bride)["can_start"], ["groom"])

    def test_a_login_already_on_a_row_is_offered_only_that_list(self):
        Guest.objects.create(
            wedding=self.wedding, full_name="И", part=GuestPart.PARTNER, side="groom",
            user=self.groom,
        )
        data = self.state(self.groom)
        self.assertEqual((data["my_track"], data["can_start"]), ("groom", ["groom"]))
        self.assertEqual(self.state(self.bride)["can_start"], ["bride"])

    def test_helpers_are_offered_nothing(self):
        for preset, user in self.helpers.items():
            with self.subTest(preset=preset):
                self.assertEqual(self.state(user)["can_start"], [])

    def test_the_day_the_common_part_opens_by_itself(self):
        self.assertIsNone(self.state(self.bride)["common_opens_at"])
        first = timezone.now()
        data = self.started(self.bride, "bride")
        self.assertEqual(data["common_opens_at"], first + timedelta(days=7))
        self.assertEqual(self.state(self.groom)["common_opens_at"], first + timedelta(days=7))
        data = self.started(self.groom, "groom")
        self.assertIsNotNone(data["common_opened_at"])
        self.assertIsNone(data["common_opens_at"])

    def test_no_day_without_the_setting(self):
        Setting.objects.filter(key="common_part_wait_days").delete()
        self.assertIsNone(self.started(self.bride, "bride")["common_opens_at"])
        self.assertIsNone(self.opened_at())


class CommonPartTests(TrackTestCase):
    def test_it_opens_when_both_are_ready_and_only_once(self):
        data = self.started(self.bride, "bride")
        self.assertIsNone(data["common_opened_at"])
        self.assertIsNone(self.opened_at())
        self.assertFalse(self.common_rows().exists())
        data = self.started(self.groom, "groom", private=True)
        self.assertIsNotNone(data["common_opened_at"])
        opened = self.opened_at()
        self.assertEqual(
            set(self.common_rows().values_list("template_key", flat=True)), keys("common")
        )
        self.assertFalse(self.common_rows().filter(is_private=True).exists())
        self.common_rows().filter(template_key="common.venue").delete()
        for path in ("tasks/", "home/", "tracks/"):
            self.assertEqual(self.client.get(self.url(path)).status_code, 200)
        self.assertEqual(self.opened_at(), opened)
        self.assertFalse(self.common_rows().filter(template_key="common.venue").exists())

    def test_it_opens_after_the_wait_when_someone_reads(self):
        self.started(self.bride, "bride")
        first = timezone.now()
        self.assertEqual(Setting.objects.get(key="common_part_wait_days").value_int, 7)
        for path in ("tasks/", "home/", "tracks/"):
            with self.subTest(path=path):
                Wedding.objects.filter(pk=self.wedding.pk).update(common_opened_at=None)
                self.common_rows().delete()
                timezone.now.return_value = first + timedelta(days=7, seconds=-1)
                self.client.get(self.url(path))
                self.assertIsNone(self.opened_at())
                timezone.now.return_value = first + timedelta(days=7)
                self.assertEqual(self.client.get(self.url(path)).status_code, 200)
                self.assertEqual(self.opened_at(), first + timedelta(days=7))
                self.assertTrue(self.common_rows().exists())

    def test_the_team_can_change_the_wait(self):
        self.started(self.bride, "bride")
        Setting.objects.update_or_create(key="common_part_wait_days", defaults={"value_int": 0})
        self.assertIn("Уточнете общата сума за сватбата и кой какво поема", self.titles())

    def test_nothing_opens_before_anyone_is_ready(self):
        timezone.now.return_value += timedelta(days=30)
        self.assertEqual(self.titles(), set())
        self.assertIsNone(self.opened_at())


class SingleLoginTests(TrackTestCase):
    with_partner = False

    def test_the_common_part_opens_at_once(self):
        data = self.started(self.bride, "bride")
        self.assertIsNotNone(data["common_opened_at"])
        self.assertFalse(data["two_logins"])
        self.assertTrue(self.common_rows().exists())

    def test_a_single_login_that_is_not_ready_waits(self):
        data = self.client.get(self.url("tracks/")).data
        self.assertEqual((data["two_logins"], data["common_opened_at"]), (False, None))


class DemoTrackTests(APITestCase):
    """Пробният профил само гледа."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("proba@svatbatami.example")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Пробна")
        other = make_user("drug@example.com")
        WeddingMember.objects.create(wedding=cls.wedding, user=other, preset="partner")
        Guest.objects.create(
            wedding=cls.wedding, full_name="Д", part=GuestPart.PARTNER, side="groom", user=other
        )
        cls.secret = Task.objects.create(
            wedding=cls.wedding, title="Скрита", track="groom", is_private=True
        )

    def setUp(self):
        token = RefreshToken.for_user(self.couple)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        self.base = f"/api/weddings/{self.wedding.pk}/"

    def refused(self, response):
        self.assertEqual((response.status_code, response.json()["code"]), (403, "demo_read_only"))

    def test_tracks_address(self):
        url = f"{self.base}tracks/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.refused(self.client.post(url, {}, format="json"))

    def test_start_address(self):
        url = f"{self.base}tracks/bride/start/"
        self.refused(self.client.post(url, {"default_private": True}, format="json"))
        self.assertEqual(Guest.objects.count(), 1)
        self.assertEqual(Task.objects.count(), 1)

    def test_the_hidden_row_of_the_partner(self):
        self.assertEqual(self.client.get(f"{self.base}tasks/").json()["count"], 0)
        self.assertEqual(self.client.get(f"{self.base}home/").json()["total"], 0)
        url = f"{self.base}tasks/{self.secret.pk}/"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.refused(self.client.patch(url, {"is_private": False}, format="json"))
        self.secret.refresh_from_db()
        self.assertTrue(self.secret.is_private)
