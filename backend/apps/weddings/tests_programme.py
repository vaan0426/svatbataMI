"""Проби за програмата на деня: части, редове, „Изненада“, местене и листът за печат.

Отказите са за всяка гледна точка: половинката, от която редът е скрит,
помощниците, човек от чужда сватба, невлязъл, непотвърден имейл и пробният
профил.
"""

from datetime import date, time

from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.directory.models import Business, ServiceCategory
from apps.directory.testing import make_business
from apps.guests.models import Guest, GuestPart

from .models import (
    MemberPreset,
    OutsideFirm,
    ScenarioBlock,
    Task,
    Wedding,
    WeddingEvent,
    WeddingMember,
)
from .tests_privacy import HELPERS, TrackTestCase
from .tests_tasks import DAY, MISSING, closed_city

# Ключовете на ред, за който човекът не бива да научава нищо повече от часа.
BLANK = {
    "place_note": "",
    "lead_name": "",
    "lead_business": None,
    "lead_outside_firm": None,
    "lead": None,
    "for_guests": None,
    "is_fixed_time": None,
    "hidden_from": "",
}


class ProgrammeTestCase(TrackTestCase):
    """Сватба с булка и младоженец, всеки със свой личен списък, и вечеря."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        for user, side in ((cls.bride, "bride"), (cls.groom, "groom")):
            Guest.objects.create(
                wedding=cls.wedding,
                full_name=user.first_name,
                part=GuestPart.PARTNER,
                side=side,
                user=user,
            )
        cls.vendor = make_user("firma@example.com")
        cls.dj = make_business(cls.vendor, "Студио", ServiceCategory.PHOTO, phone="0888111")
        cls.dinner = WeddingEvent.objects.create(
            wedding=cls.wedding, kind="venue", event_time=time(19), place_name="Ресторантът"
        )
        cls.foreign_event = WeddingEvent.objects.create(wedding=cls.other, kind="civil")
        cls.foreign_block = ScenarioBlock.objects.create(
            wedding=cls.other, event=cls.foreign_event, title="Чуждо", planned_start=time(12)
        )

    def programme_url(self, path="", wedding=None):
        return self.url(f"programme/{path}", wedding)

    def event_url(self, pk=None, wedding=None):
        pk = getattr(pk, "pk", pk)
        return self.programme_url(f"events/{pk}/" if pk else "events/", wedding)

    def block_url(self, pk=None, wedding=None):
        pk = getattr(pk, "pk", pk)
        return self.programme_url(f"blocks/{pk}/" if pk else "blocks/", wedding)

    def move_url(self, block, wedding=None):
        return self.programme_url(f"blocks/{getattr(block, 'pk', block)}/move/", wedding)

    def block(self, title, start, minutes=30, event=None, **fields):
        return ScenarioBlock.objects.create(
            wedding=self.wedding,
            event=event or self.dinner,
            title=title,
            planned_start=time.fromisoformat(start),
            duration_min=minutes,
            **fields,
        )

    def fresh(self, row):
        return type(row).objects.get(pk=row.pk)

    def ok(self, response, status=200):
        self.assertEqual(response.status_code, status, getattr(response, "data", None))
        return response.data

    def refused(self, response, field):
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn(field, response.data)

    def code(self, response, code):
        self.assertEqual((response.status_code, response.data.get("code")), (403, code))

    def events(self):
        return self.ok(self.client.get(self.programme_url()))["events"]

    def rows(self):
        return [row for event in self.events() for row in event["blocks"]]

    def row(self, block):
        return next(row for row in self.rows() if row["id"] == block.pk)

    def printed(self, **params):
        return self.ok(self.client.get(self.programme_url("print/"), params))

    def post_block(self, **data):
        data.setdefault("event", self.dinner.pk)
        data.setdefault("title", "Торта")
        data.setdefault("planned_start", "22:00")
        return self.client.post(self.block_url(), data, format="json")

    def patch_block(self, block, **data):
        return self.client.patch(self.block_url(block), data, format="json")

    def move(self, block, **data):
        return self.client.post(self.move_url(block), data, format="json")


class EventTests(ProgrammeTestCase):
    def test_the_couple_creates_changes_and_deletes(self):
        made = self.ok(
            self.client.post(
                self.event_url(),
                {
                    "kind": "civil",
                    "event_time": "11:30",
                    "place_name": "Общината",
                    "address": "пл. „Независимост“ 1",
                },
                format="json",
            ),
            201,
        )
        self.assertEqual(
            (made["kind"], made["event_time"], made["event_date"], made["date"], made["blocks"]),
            ("civil", "11:30:00", None, DAY.isoformat(), []),
        )
        changed = self.ok(
            self.client.patch(self.event_url(made["id"]), {"kind": "church"}, format="json")
        )
        self.assertEqual((changed["kind"], changed["place_name"]), ("church", "Общината"))
        self.assertEqual(self.ok(self.client.get(self.event_url(made["id"])))["kind"], "church")
        self.ok(self.client.delete(self.event_url(made["id"])), 204)
        self.assertFalse(WeddingEvent.objects.filter(pk=made["id"]).exists())

    def test_the_kind_is_needed_and_known(self):
        for data in ({}, {"kind": "party"}):
            self.refused(self.client.post(self.event_url(), data, format="json"), "kind")

    def test_the_name_of_the_kind_follows_the_language(self):
        for language, name in (("bg", "Ресторант"), ("en", "Restaurant")):
            response = self.client.get(self.programme_url(), HTTP_ACCEPT_LANGUAGE=language)
            self.assertEqual(response.data["events"][0]["kind_label"], name)

    def test_the_parts_of_the_day_are_in_time_order(self):
        for kind, at, day in (
            ("other", None, None),
            ("church", time(13), None),
            ("civil", time(11), None),
            ("photos", time(18), date(2028, 6, 9)),
            ("pickup", time(9), date(2028, 6, 11)),
        ):
            WeddingEvent.objects.create(
                wedding=self.wedding, kind=kind, event_time=at, event_date=day
            )
        self.assertEqual(
            [event["kind"] for event in self.events()],
            ["photos", "civil", "church", "venue", "other", "pickup"],
        )

    def test_a_part_without_an_hour_stands_by_its_first_block(self):
        # Правени в обратен ред; вечерята (19:00) е от подготовката и има свой час.
        for kind, hours in (
            ("photos", ()),
            ("church", ("00:30",)),
            ("other", ("21:00",)),
            ("civil", ("23:00", "11:00")),
            ("pickup", ("08:00",)),
        ):
            event = WeddingEvent.objects.create(wedding=self.wedding, kind=kind)
            for hour in hours:
                self.block(hour, hour, event=event)
        expected = ["pickup", "civil", "venue", "other", "church", "photos"]
        self.assertEqual([event["kind"] for event in self.events()], expected)
        # Листът за печат показва и частите без редове, в същия ред.
        self.assertEqual([event["kind"] for event in self.printed()["events"]], expected)

    def test_without_a_known_day_there_is_no_day(self):
        for changes in ({"date": None}, {"date": DAY, "date_month_only": True}):
            with self.subTest(changes=changes):
                wedding = self.fresh(self.wedding)
                for name, value in changes.items():
                    setattr(wedding, name, value)
                wedding.save()
                self.assertIsNone(self.events()[0]["date"])
                self.assertIsNone(self.printed()["date"])

    def test_a_part_of_the_day_takes_its_blocks_with_it(self):
        self.block("Торта", "22:00")
        self.ok(self.client.delete(self.event_url(self.dinner)), 204)
        self.assertFalse(ScenarioBlock.objects.filter(wedding=self.wedding).exists())


class BlockTests(ProgrammeTestCase):
    def test_the_couple_creates_changes_and_deletes(self):
        made = self.ok(
            self.post_block(
                duration_min=15, place_note="Градината", lead_name="Кумът", for_guests=True
            ),
            201,
        )
        self.assertEqual(
            (made["title"], made["planned_start"], made["ends_at"], made["duration_min"]),
            ("Торта", "22:00:00", "22:15:00", 15),
        )
        self.assertEqual(made["lead"], {"name": "Кумът", "phone": ""})
        self.assertEqual(
            (made["for_guests"], made["is_fixed_time"], made["hidden_from"], made["is_surprise"]),
            (True, False, "", False),
        )
        changed = self.ok(self.patch_block(made["id"], title="Тортата"))
        self.assertEqual((changed["title"], changed["place_note"]), ("Тортата", "Градината"))
        self.assertEqual(self.ok(self.client.get(self.block_url(made["id"])))["title"], "Тортата")
        self.ok(self.client.delete(self.block_url(made["id"])), 204)
        self.assertFalse(ScenarioBlock.objects.filter(pk=made["id"]).exists())

    def test_the_groom_edits_too(self):
        self.login(self.groom)
        made = self.ok(self.post_block(), 201)
        self.ok(self.patch_block(made["id"], duration_min=5))

    def test_what_a_block_needs(self):
        response = self.client.post(self.block_url(), {}, format="json")
        for field in ("event", "title", "planned_start"):
            self.refused(response, field)
        self.refused(self.post_block(duration_min=-1), "duration_min")
        self.refused(self.post_block(duration_min=1441), "duration_min")
        self.refused(self.post_block(hidden_from="both"), "hidden_from")

    def test_a_part_of_another_wedding_is_refused(self):
        block = self.block("Торта", "22:00")
        for event in (self.foreign_event.pk, MISSING):
            self.refused(self.post_block(event=event), "event")
            self.refused(self.patch_block(block, event=event), "event")
        self.assertEqual(self.fresh(block).event, self.dinner)

    def test_after_midnight_is_still_the_same_evening(self):
        self.block("Заря", "00:30")
        self.block("Вечеря", "19:30")
        self.block("Торта", "23:00")
        self.assertEqual([row["title"] for row in self.rows()], ["Вечеря", "Торта", "Заря"])

    def test_the_lead_is_one_of_three(self):
        firm = self.typed_in("Оркестър Ники", phone="0877")
        made = self.ok(self.post_block(lead_business=self.dj.pk), 201)
        self.assertEqual(made["lead"], {"name": "Студио", "phone": "0888111"})
        changed = self.ok(self.patch_block(made["id"], lead_outside_firm=firm.pk))
        self.assertEqual(changed["lead"], {"name": "Оркестър Ники", "phone": "0877"})
        self.assertEqual((changed["lead_business"], changed["lead_name"]), (None, ""))
        changed = self.ok(self.patch_block(made["id"], lead_name="Леля Мими"))
        self.assertEqual((changed["lead_outside_firm"], changed["lead_name"]), (None, "Леля Мими"))
        cleared = self.ok(self.patch_block(made["id"], lead_name=""))
        self.assertIsNone(cleared["lead"])
        for data in (
            {"lead_name": "X", "lead_business": self.dj.pk},
            {"lead_business": self.dj.pk, "lead_outside_firm": firm.pk},
        ):
            self.assertEqual(self.patch_block(made["id"], **data).status_code, 400)

    def test_only_a_firm_the_couple_sees_can_lead(self):
        hidden = make_business(
            self.vendor, "Скрита", ServiceCategory.PHOTO, city=closed_city()
        )
        self.refused(self.post_block(lead_business=hidden.pk), "lead_business")
        foreign = OutsideFirm.objects.create(wedding=self.other, name="Чужда", city="София")
        Task.objects.create(wedding=self.other, title="t", outside_firm=foreign)
        self.refused(self.post_block(lead_outside_firm=foreign.pk), "lead_outside_firm")

    def test_a_chosen_firm_that_is_hidden_later_keeps_only_its_number(self):
        block = self.block("Снимки", "20:00", lead_business=self.dj)
        Business.objects.filter(pk=self.dj.pk).update(city=closed_city())
        row = self.row(block)
        self.assertEqual((row["lead_business"], row["lead"]), (self.dj.pk, None))
        self.ok(self.patch_block(block, lead_business=self.dj.pk, title="Снимките"))

    def test_the_firm_of_a_private_task_stays_hidden(self):
        firm = self.typed_in("Певицата", phone="0899", track="bride", is_private=True)
        made = self.ok(self.post_block(lead_outside_firm=firm.pk), 201)
        self.assertEqual(made["lead"]["name"], "Певицата")
        for user in (self.groom, *self.helpers.values()):
            self.login(user)
            row = self.row(ScenarioBlock.objects.get(pk=made["id"]))
            self.assertEqual((row["lead_outside_firm"], row["lead"]), (None, None))
            self.assertNotIn("Певицата", str(self.events()) + str(self.printed()))
            self.assertNotIn("0899", str(self.events()) + str(self.printed()))
        self.login(self.groom)
        self.refused(self.post_block(lead_outside_firm=firm.pk), "lead_outside_firm")
        # Изтритата задача не прави фирмата видима.
        Task.objects.filter(outside_firm=firm).delete()
        self.assertNotIn("Певицата", str(self.events()))

    def test_saving_the_form_does_not_remove_a_firm_one_cannot_see(self):
        firm = self.typed_in("Певицата", track="bride", is_private=True)
        block = self.block("Песен", "20:00", lead_outside_firm=firm)
        self.login(self.groom)
        # Формата на другия връща „без фирма“, защото не я вижда.
        self.ok(self.patch_block(block, title="Песента", lead_outside_firm=None, lead_name=""))
        self.assertEqual(self.fresh(block).lead_outside_firm, firm)
        # Нов водещ обаче сменя досегашния.
        self.ok(self.patch_block(block, lead_name="Кумът"))
        self.assertIsNone(self.fresh(block).lead_outside_firm)
        self.login(self.bride)
        self.ok(self.patch_block(block, lead_outside_firm=firm.pk))
        self.ok(self.patch_block(block, lead_outside_firm=None))
        self.assertIsNone(self.fresh(block).lead_outside_firm)

    def typed_in(self, name, phone="", **task):
        firm = OutsideFirm.objects.create(
            wedding=self.wedding, name=name, city="София", phone=phone
        )
        self.add(f"задача за {name}", outside_firm=firm, **task)
        return firm


class OverlapTests(ProgrammeTestCase):
    def overlaps(self):
        return {row["title"]: row["overlaps"] for row in self.rows()}

    def test_overlapping_blocks_are_allowed_and_marked(self):
        first = self.block("а", "19:00", 60)
        second = self.block("б", "19:30", 60)
        self.block("в", "20:30", 30)
        self.assertEqual(self.overlaps(), {"а": [second.pk], "б": [first.pk], "в": []})
        made = self.ok(self.post_block(title="г", planned_start="20:45", duration_min=30), 201)
        self.assertEqual(len(made["overlaps"]), 1)

    def test_a_moment_and_another_part_of_the_day_do_not_overlap(self):
        civil = WeddingEvent.objects.create(wedding=self.wedding, kind="civil")
        self.block("а", "19:00", 60)
        self.block("миг", "19:30", 0)
        self.block("другаде", "19:00", 60, event=civil)
        self.assertEqual(set(map(tuple, self.overlaps().values())), {()})

    def test_over_midnight(self):
        first = self.block("а", "23:30", 60)
        second = self.block("б", "00:00", 30)
        self.assertEqual(self.overlaps(), {"а": [second.pk], "б": [first.pk]})


class MoveTests(ProgrammeTestCase):
    def setUp(self):
        super().setUp()
        self.a = self.block("а", "19:00", 30)
        self.b = self.block("б", "19:30", 60)
        self.c = self.block("в", "21:00", 15)

    def starts(self):
        return {
            row.title: row.planned_start.strftime("%H:%M")
            for row in ScenarioBlock.objects.filter(wedding=self.wedding)
        }

    def titles(self):
        return [row["title"] for row in self.rows()]

    def test_after_another_block(self):
        data = self.ok(self.move(self.a, after=self.b.pk))
        self.assertEqual((data["planned_start"], data["ends_at"]), ("20:30:00", "21:00:00"))
        self.assertEqual(self.starts(), {"а": "20:30", "б": "19:30", "в": "21:00"})
        self.assertEqual(self.titles(), ["б", "а", "в"])

    def test_before_another_block(self):
        self.ok(self.move(self.c, before=self.a.pk))
        self.assertEqual(self.starts(), {"а": "19:00", "б": "19:30", "в": "18:45"})
        self.assertEqual(self.titles(), ["в", "а", "б"])

    def test_after_a_moment_stands_after_it(self):
        moment = self.block("миг", "22:00", 0)
        later = self.block("после", "22:00", 0)
        self.ok(self.move(self.a, after=moment.pk))
        self.assertEqual(self.titles(), ["б", "в", "миг", "а", "после"])
        self.assertEqual(self.fresh(later).planned_start, time(22))
        self.ok(self.move(self.b, before=later.pk))
        self.assertEqual(self.starts()["б"], "21:00")
        self.ok(self.move(self.b, after=moment.pk))
        self.ok(self.move(self.c, after=moment.pk))
        self.assertEqual(self.titles(), ["миг", "в", "б", "а", "после"])

    def test_to_another_hour_and_part_of_the_day(self):
        civil = WeddingEvent.objects.create(wedding=self.wedding, kind="civil")
        self.ok(self.move(self.a, planned_start="12:10"))
        self.assertEqual(self.starts()["а"], "12:10")
        self.ok(self.move(self.a, event=civil.pk))
        self.assertEqual((self.fresh(self.a).event, self.starts()["а"]), (civil, "12:10"))
        other = self.ok(self.move(self.b, after=self.a.pk))
        self.assertEqual((other["event"], other["planned_start"]), (civil.pk, "12:40:00"))

    def test_a_fixed_block_is_never_moved(self):
        fixed = self.block("заря", "22:00", 10, is_fixed_time=True)
        civil = WeddingEvent.objects.create(wedding=self.wedding, kind="civil")
        for data in (
            {"planned_start": "23:00"},
            {"after": self.c.pk},
            {"before": self.a.pk},
            {"event": civil.pk},
        ):
            self.code(self.move(fixed, **data), "fixed_time")
        self.assertEqual(
            (self.fresh(fixed).planned_start, self.fresh(fixed).event), (time(22), self.dinner)
        )
        # Другите се местят около него, а той остава.
        self.ok(self.move(self.a, after=fixed.pk))
        self.ok(self.move(self.b, before=fixed.pk))
        self.assertEqual(self.starts()["заря"], "22:00")
        # Човек сменя часа му нарочно, с обикновената промяна.
        self.ok(self.patch_block(fixed, planned_start="22:30"))

    def test_what_a_move_needs(self):
        self.assertEqual(self.move(self.a).status_code, 400)
        self.assertEqual(self.move(self.a, after=self.b.pk, before=self.c.pk).status_code, 400)
        self.assertEqual(
            self.move(self.a, after=self.b.pk, planned_start="20:00").status_code, 400
        )
        for target in (self.a.pk, self.foreign_block.pk, MISSING):
            self.refused(self.move(self.a, after=target), "after")
            self.refused(self.move(self.a, before=target), "before")
        self.refused(self.move(self.a, event=self.foreign_event.pk), "event")
        civil = WeddingEvent.objects.create(wedding=self.wedding, kind="civil")
        self.refused(self.move(self.a, after=self.b.pk, event=civil.pk), "event")
        self.assertEqual(self.starts(), {"а": "19:00", "б": "19:30", "в": "21:00"})

    def test_not_past_the_ends_of_the_day(self):
        early = self.block("рано", "05:10", 0)
        late = self.block("късно", "04:30", 30)
        self.refused(self.move(self.a, before=early.pk), "before")
        self.refused(self.move(self.a, after=late.pk), "after")


class SurpriseTests(ProgrammeTestCase):
    """Булката крие танц от младоженеца."""

    def setUp(self):
        super().setUp()
        self.secret = self.block(
            "Танцът",
            "21:00",
            20,
            place_note="Терасата",
            lead_name="Учителката",
            for_guests=True,
            is_fixed_time=True,
            hidden_from="groom",
        )
        self.open = self.block("Торта", "21:10", 20, for_guests=True)

    def denied_views(self):
        return (self.groom, *self.helpers.values())

    def test_the_bride_sees_and_changes_it(self):
        row = self.row(self.secret)
        self.assertEqual(
            (row["title"], row["place_note"], row["hidden_from"], row["is_surprise"]),
            ("Танцът", "Терасата", "groom", False),
        )
        self.ok(self.client.get(self.block_url(self.secret)))
        self.ok(self.patch_block(self.secret, title="Нашият танц"))
        self.ok(self.patch_block(self.secret, hidden_from=""))

    def test_the_others_see_only_the_hour_and_how_long(self):
        for user in self.denied_views():
            with self.subTest(user=user.email):
                self.login(user)
                row = self.row(self.secret)
                self.assertEqual(
                    row,
                    {
                        "id": self.secret.pk,
                        "event": self.dinner.pk,
                        "title": "Изненада",
                        "planned_start": "21:00:00",
                        "ends_at": "21:20:00",
                        "duration_min": 20,
                        "order": row["order"],
                        "is_surprise": True,
                        "overlaps": [self.open.pk],
                        **BLANK,
                    },
                )
                self.assertEqual(self.row(self.open)["overlaps"], [self.secret.pk])
                whole = str(self.events()) + str(self.printed())
                for word in ("Танцът", "Терасата", "Учителката"):
                    self.assertNotIn(word, whole)
                event = self.ok(self.client.get(self.event_url(self.dinner)))
                self.assertNotIn("Танцът", str(event))

    def test_the_neutral_title_is_translated(self):
        self.login(self.groom)
        response = self.client.get(self.programme_url("print/"), HTTP_ACCEPT_LANGUAGE="en")
        titles = [row["title"] for row in response.data["events"][0]["blocks"]]
        self.assertEqual(titles, ["Surprise", "Торта"])

    def test_the_partner_cannot_open_or_change_it(self):
        self.login(self.groom)
        url = self.block_url(self.secret)
        body = {"event": self.dinner.pk, "title": "X", "planned_start": "20:00"}
        for response in (
            self.client.get(url),
            self.client.put(url, body, format="json"),
            self.patch_block(self.secret, title="X"),
            self.patch_block(self.secret, hidden_from=""),
            self.client.delete(url),
            self.move(self.secret, planned_start="20:00"),
            self.client.delete(self.event_url(self.dinner)),
        ):
            self.code(response, "surprise")
        row = self.fresh(self.secret)
        self.assertEqual(
            (row.title, row.planned_start, row.hidden_from), ("Танцът", time(21), "groom")
        )

    def test_helpers_cannot_open_or_change_it(self):
        for user in self.helpers.values():
            with self.subTest(user=user.email):
                self.login(user)
                self.code(self.client.get(self.block_url(self.secret)), "surprise")
                for response in (
                    self.patch_block(self.secret, title="X"),
                    self.client.delete(self.block_url(self.secret)),
                    self.move(self.secret, planned_start="20:00"),
                    self.client.delete(self.event_url(self.dinner)),
                ):
                    self.assertEqual(response.status_code, 403)
        self.assertEqual(self.fresh(self.secret).title, "Танцът")

    def test_the_partner_still_moves_the_open_blocks_around_it(self):
        self.login(self.groom)
        data = self.ok(self.move(self.open, after=self.secret.pk))
        self.assertEqual(data["planned_start"], "21:20:00")
        self.assertEqual(self.fresh(self.secret).planned_start, time(21))

    def test_a_surprise_is_only_for_the_other_partner(self):
        self.refused(self.post_block(hidden_from="bride"), "hidden_from")
        self.refused(self.patch_block(self.open, hidden_from="bride"), "hidden_from")
        self.login(self.groom)
        made = self.ok(self.post_block(hidden_from="bride"), 201)
        self.assertEqual((made["title"], made["is_surprise"]), ("Торта", False))
        self.login(self.bride)
        self.assertEqual(self.row(ScenarioBlock.objects.get(pk=made["id"]))["title"], "Изненада")

    def test_without_a_personal_list_nothing_is_hidden_and_nothing_is_shown(self):
        Guest.objects.filter(wedding=self.wedding, side="groom").delete()
        self.login(self.groom)
        # Кой от двамата е, не се знае — по-сигурното е да не вижда.
        self.assertEqual(self.row(self.secret)["title"], "Изненада")
        self.refused(self.post_block(hidden_from="bride"), "hidden_from")
        self.refused(self.patch_block(self.open, hidden_from="bride"), "hidden_from")


class RightsTests(ProgrammeTestCase):
    def setUp(self):
        super().setUp()
        self.block_row = self.block("Торта", "22:00")

    def writes(self, wedding=None, event=None, block=None):
        event = event or self.dinner.pk
        block = block or self.block_row.pk
        post, patch = self.client.post, self.client.patch
        put, delete = self.client.put, self.client.delete
        data = {"event": event, "title": "X", "planned_start": "20:00", "kind": "civil"}
        return (
            post(self.event_url(wedding=wedding), data, format="json"),
            put(self.event_url(event, wedding), data, format="json"),
            patch(self.event_url(event, wedding), data, format="json"),
            delete(self.event_url(event, wedding)),
            post(self.block_url(wedding=wedding), data, format="json"),
            put(self.block_url(block, wedding), data, format="json"),
            patch(self.block_url(block, wedding), data, format="json"),
            delete(self.block_url(block, wedding)),
            post(self.move_url(block, wedding), {"planned_start": "20:00"}, format="json"),
        )

    def reads(self, wedding=None):
        return (
            self.client.get(self.programme_url(wedding=wedding)),
            self.client.get(self.programme_url("print/", wedding)),
            self.client.get(self.programme_url("print/?for=guests", wedding)),
            self.client.get(self.event_url(self.dinner, wedding)),
            self.client.get(self.block_url(self.block_row, wedding)),
        )

    def assert_unchanged(self):
        self.assertEqual(WeddingEvent.objects.filter(wedding=self.wedding).count(), 1)
        self.assertEqual(
            list(ScenarioBlock.objects.filter(wedding=self.wedding).values_list("title")),
            [("Торта",)],
        )
        row = self.fresh(self.block_row)
        self.assertEqual(row.planned_start, time(22))
        self.assertEqual(self.fresh(self.dinner).kind, "venue")

    def test_helpers_read_and_do_not_write(self):
        for preset in HELPERS:
            with self.subTest(preset=preset):
                self.login(self.helpers[preset])
                self.assertEqual({response.status_code for response in self.reads()}, {200})
                self.assertEqual({response.status_code for response in self.writes()}, {403})
        self.assert_unchanged()

    def test_the_best_man_is_told_why(self):
        self.login(self.helpers[MemberPreset.KUM])
        self.code(self.post_block(), "couple_only")

    def test_another_wedding_is_missing(self):
        self.login(self.stranger)
        for response in (*self.reads(), *self.writes()):
            self.assertEqual(response.status_code, 404)
        self.assert_unchanged()

    def test_rows_of_another_wedding_are_missing(self):
        missing = self.client.get(self.block_url(MISSING))
        self.assertEqual(missing.status_code, 404)
        for response in (
            self.client.get(self.block_url(self.foreign_block)),
            self.client.patch(self.block_url(self.foreign_block), {}, format="json"),
            self.client.delete(self.block_url(self.foreign_block)),
            self.move(self.foreign_block, planned_start="10:00"),
            self.client.get(self.event_url(self.foreign_event)),
            self.client.delete(self.event_url(self.foreign_event)),
        ):
            self.assertEqual((response.status_code, response.data), (404, missing.data))
        self.assertTrue(ScenarioBlock.objects.filter(pk=self.foreign_block.pk).exists())
        self.assertNotIn("Чуждо", str(self.events()))

    def test_without_login(self):
        self.client.force_authenticate(None)
        for response in (*self.reads(), *self.writes()):
            self.assertEqual(response.status_code, 401)
        self.assert_unchanged()

    def test_without_a_confirmed_email(self):
        User.objects.filter(pk=self.bride.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.bride.pk))
        self.assertEqual({response.status_code for response in self.reads()}, {200})
        for response in self.writes():
            self.code(response, "email_not_verified")
        self.assert_unchanged()


class PrintTests(ProgrammeTestCase):
    def setUp(self):
        super().setUp()
        civil = WeddingEvent.objects.create(wedding=self.wedding, kind="civil", event_time=time(11))
        self.block("Подписи", "11:00", 20, event=civil, lead_business=self.dj, for_guests=True)
        self.block("Вечеря", "19:30", 90, place_note="Залата", for_guests=True, lead_name="Ники")
        self.block("Плащане на музиката", "19:00", 5, lead_business=self.dj)
        self.block("Танцът", "21:00", hidden_from="groom", for_guests=True)
        pickup = WeddingEvent.objects.create(wedding=self.wedding, kind="pickup")
        self.block("Прическа", "08:00", event=pickup)

    def test_the_whole_day_in_order(self):
        data = self.printed()
        self.assertEqual(
            (data["for"], data["title"], data["date"]), ("couple", "Наша", DAY.isoformat())
        )
        self.assertEqual(
            [(event["kind"], [row["title"] for row in event["blocks"]]) for event in data["events"]],
            [
                ("pickup", ["Прическа"]),
                ("civil", ["Подписи"]),
                ("venue", ["Плащане на музиката", "Вечеря", "Танцът"]),
            ],
        )
        self.assertEqual(
            data["events"][1]["blocks"][0]["lead"], {"name": "Студио", "phone": "0888111"}
        )

    def test_the_version_for_guests(self):
        for user in (self.bride, self.groom, self.helpers[MemberPreset.VIEWER]):
            with self.subTest(user=user.email):
                self.login(user)
                data = self.printed(**{"for": "guests"})
                self.assertEqual(data["for"], "guests")
                self.assertEqual(
                    [event["kind"] for event in data["events"]], ["civil", "venue"]
                )
                rows = [row for event in data["events"] for row in event["blocks"]]
                self.assertEqual([row["title"] for row in rows], ["Подписи", "Вечеря"])
                for row in rows:
                    self.assertEqual(
                        set(row),
                        {"title", "planned_start", "ends_at", "duration_min", "place_note"},
                    )
                for word in ("0888111", "Студио", "Ники", "Танцът", "Изненада"):
                    self.assertNotIn(word, str(data))

    def test_for_guests_a_part_without_an_hour_stands_by_what_they_see(self):
        photos = WeddingEvent.objects.create(wedding=self.wedding, kind="photos")
        self.block("Изнасяне на багажа", "06:00", event=photos)
        self.block("Тайна снимка", "07:00", event=photos, hidden_from="groom", for_guests=True)
        self.block("Обща снимка", "20:00", event=photos, for_guests=True)
        for params, kinds in (
            ({}, ["photos", "pickup", "civil", "venue"]),
            # За гостите частта започва в 20:00: след вечерята от 19:00.
            ({"for": "guests"}, ["civil", "venue", "photos"]),
        ):
            with self.subTest(params=params):
                self.assertEqual(
                    [event["kind"] for event in self.printed(**params)["events"]], kinds
                )

    def test_an_unknown_version(self):
        self.refused(self.client.get(self.programme_url("print/"), {"for": "dj"}), "for")


class DemoProgrammeTests(APITestCase):
    """Пробният профил само гледа — по една проба за всеки нов адрес."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("proba@svatbatami.example")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Пробна")
        cls.event = WeddingEvent.objects.create(wedding=cls.wedding, kind="civil")
        cls.block = ScenarioBlock.objects.create(
            wedding=cls.wedding, event=cls.event, title="Подписи", planned_start=time(11)
        )

    def setUp(self):
        token = RefreshToken.for_user(self.couple)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        self.base = f"/api/weddings/{self.wedding.pk}/programme/"

    def refused(self, method, path, data=None):
        response = getattr(self.client, method)(self.base + path, data or {}, format="json")
        self.assertEqual((response.status_code, response.json()["code"]), (403, "demo_read_only"))
        self.assertEqual((WeddingEvent.objects.count(), ScenarioBlock.objects.count()), (1, 1))

    def looked_at(self, path):
        self.assertEqual(self.client.get(self.base + path).status_code, 200)

    def test_programme_address(self):
        self.looked_at("")
        self.refused("post", "")

    def test_print_address(self):
        self.looked_at("print/")
        self.refused("post", "print/")

    def test_events_address(self):
        self.refused("post", "events/", {"kind": "venue"})

    def test_event_address(self):
        path = f"events/{self.event.pk}/"
        self.looked_at(path)
        for method in ("put", "patch", "delete"):
            self.refused(method, path, {"kind": "venue"})

    def test_blocks_address(self):
        self.refused(
            "post", "blocks/", {"event": self.event.pk, "title": "X", "planned_start": "12:00"}
        )

    def test_block_address(self):
        path = f"blocks/{self.block.pk}/"
        self.looked_at(path)
        for method in ("put", "patch", "delete"):
            self.refused(method, path, {"title": "X"})

    def test_move_address(self):
        self.refused("post", f"blocks/{self.block.pk}/move/", {"planned_start": "12:00"})


class ProgrammeModelTests(TestCase):
    """Правилата пазени и от базата: за запис, който не минава през адресите."""

    @classmethod
    def setUpTestData(cls):
        cls.wedding = Wedding.objects.create(owner=make_user("maria@example.com"), title="Наша")
        cls.event = WeddingEvent.objects.create(wedding=cls.wedding, kind="civil")
        cls.created = timezone.now()

    def add(self, **fields):
        return ScenarioBlock.objects.create(
            wedding=self.wedding,
            event=self.event,
            title="X",
            planned_start=time(11),
            **fields,
        )

    def test_the_database_refuses(self):
        firm = OutsideFirm.objects.create(wedding=self.wedding, name="Ф", city="София")
        for fields in (
            {"hidden_from": "both"},
            {"duration_min": 1441},
            {"lead_name": "X", "lead_outside_firm": firm},
        ):
            with self.subTest(fields=fields), self.assertRaises(IntegrityError):
                with transaction.atomic():
                    self.add(**fields)

    def test_a_removed_firm_leaves_the_block(self):
        firm = OutsideFirm.objects.create(wedding=self.wedding, name="Ф", city="София")
        block = self.add(lead_outside_firm=firm)
        firm.delete()
        block.refresh_from_db()
        self.assertIsNone(block.lead_outside_firm)

    def test_the_wedding_takes_its_programme_with_it(self):
        self.add()
        self.wedding.delete()
        self.assertFalse(WeddingEvent.objects.exists())
        self.assertFalse(ScenarioBlock.objects.exists())
