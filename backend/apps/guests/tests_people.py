"""Проби за списъка с хора: weddings/<id>/people/ (views.py и services.py)."""

from unittest import mock

from django.contrib import admin
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import RequestFactory, TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.accounts.testing import make_user
from apps.core.models import Setting
from apps.directory.testing import make_business
from apps.inquiries.testing import make_inquiry
from apps.plans.services import usage_for
from apps.weddings.models import Task, Wedding, WeddingMember

from . import services
from .demo import SAMPLE_PEOPLE, add_sample_people
from .models import Guest, Household, RsvpStatus
from .services import add_people, headcount


def set_size(number: int) -> None:
    Setting.objects.update_or_create(key="guests_per_wedding", defaults={"value_int": number})


class PeopleCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(
            owner=cls.owner, title="Мария и Иван", expected_guests=100
        )
        cls.partner = cls.member("ivan@example.com", "partner")
        cls.kum = cls.member("kum@example.com", "kum")
        cls.mother = cls.member("maika@example.com", "parent", side="bride")
        cls.viewer = cls.member("viewer@example.com", "viewer")
        cls.stranger = make_user("chuzhd@example.com")
        cls.other = Wedding.objects.create(owner=cls.stranger, title="Друга сватба")
        cls.url = f"/api/weddings/{cls.wedding.pk}/people/"

    @classmethod
    def member(cls, email, preset, **extra):
        user = make_user(email)
        WeddingMember.objects.create(wedding=cls.wedding, user=user, preset=preset, **extra)
        return user

    def setUp(self):
        self.enter(self.owner)

    def enter(self, user):
        self.client.force_authenticate(user)

    def add(self, *names, side="bride", **extra):
        return self.client.post(self.url, {"names": names, "side": side, **extra}, format="json")

    def added(self, *names, **extra):
        response = self.add(*names, **extra)
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()["added"]

    def read(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def person(self, name) -> Guest:
        return Guest.objects.get(wedding=self.wedding, full_name=name)

    def one(self, name) -> str:
        return f"{self.url}{self.person(name).pk}/"

    def change(self, name, **body):
        return self.client.patch(self.one(name), body, format="json")

    def family_of(self, name) -> str | None:
        household = self.person(name).household
        return household.name if household else None


class AddingTests(PeopleCase):
    def test_one_person(self):
        self.assertEqual(self.added("Ана Петрова"), 1)
        data = self.read()
        person = self.person("Ана Петрова")
        self.assertEqual(
            data["people"],
            [{"id": person.pk, "full_name": "Ана Петрова", "side": "bride", "family": None}],
        )
        self.assertEqual(data["families"], [])
        self.assertEqual((data["limit"], data["my_side"], data["expected_guests"]), (300, None, 100))
        self.assertEqual(
            data["counts"],
            {"total": 1, "bride": 1, "groom": 0, "both": 0, "unset": 0, "families": 0},
        )

    def test_a_pasted_list_drops_blank_lines_and_spare_spaces(self):
        count = self.added("  Ана  ", "", "   ", "Борис\t  Колев", side="groom")
        self.assertEqual(count, 2)
        self.assertEqual(
            list(Guest.objects.values_list("full_name", "side")),
            [("Ана", "groom"), ("Борис Колев", "groom")],
        )

    def test_counts_by_side(self):
        self.added("Ана", "Асен")
        self.added("Борис", side="groom")
        self.added("Вили", side="both")
        Guest.objects.create(wedding=self.wedding, full_name="Заварен")
        self.assertEqual(
            self.read()["counts"],
            {"total": 5, "bride": 2, "groom": 1, "both": 1, "unset": 1, "families": 0},
        )

    def assertRefused(self, field, **body):
        response = self.client.post(self.url, body, format="json")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(list(response.json()), [field], response.content)
        self.assertEqual((Guest.objects.count(), Household.objects.count()), (0, 0))
        return response.json()[field]

    def test_no_names(self):
        for names in ([], ["", "  "]):
            with self.subTest(names=names):
                self.assertRefused("names", names=names, side="bride")
        self.assertRefused("names", side="bride")

    def test_a_name_that_is_too_long_saves_nobody(self):
        self.assertRefused("names", names=["Ана", "Б" * 161], side="bride", new_family="Петрови")
        self.assertEqual(self.added("Б" * 160), 1)

    def test_the_side_is_required(self):
        self.assertRefused("side", names=["Ана"])
        self.assertRefused("side", names=["Ана"], side="")
        self.assertRefused("side", names=["Ана"], side="друга")

    def test_the_family_name_is_not_endless(self):
        self.assertRefused("new_family", names=["Ана"], side="bride", new_family="П" * 161)

    def test_messages_are_in_bulgarian(self):
        response = self.client.post(
            self.url, {"names": ["Ана"]}, format="json", HTTP_ACCEPT_LANGUAGE="bg"
        )
        self.assertEqual(
            response.json()["side"], ["Изберете страната: на булката, на младоженеца или общ."]
        )

    def test_nothing_paid_is_written(self):
        extra = {
            "phone": "0888",
            "email": "a@example.com",
            "rsvp": "yes",
            "part": "partner",
            "table": 1,
            "menu_choice": 1,
            "dietary_note": "без ядки",
            "household": 1,
        }
        self.added("Ана", **extra)
        person = self.person("Ана")
        self.assertEqual(
            (person.phone, person.email, person.rsvp, person.part, person.dietary_note),
            ("", "", RsvpStatus.PENDING, "", ""),
        )
        self.assertIsNone(person.table)
        self.assertIsNone(person.menu_choice)
        self.assertEqual(self.change("Ана", full_name="Ани", **extra).status_code, 200)
        person.refresh_from_db()
        self.assertEqual((person.phone, person.part, person.rsvp), ("", "", RsvpStatus.PENDING))
        self.assertEqual(usage_for("guest_details", wedding=self.wedding), 0)


class FamilyTests(PeopleCase):
    def test_a_new_family_and_then_an_existing_one(self):
        self.added("Ана", "Асен", new_family=" Семейство   Петрови ")
        family = Household.objects.get()
        self.assertEqual(family.name, "Семейство Петрови")
        self.added("Борис", family=family.pk)
        data = self.read()
        self.assertEqual(
            data["families"], [{"id": family.pk, "name": "Семейство Петрови", "people": 3}]
        )
        self.assertEqual({row["family"] for row in data["people"]}, {family.pk})
        self.assertEqual(data["counts"]["families"], 1)

    def test_the_same_name_on_the_same_side_joins_it(self):
        self.added("Ана", new_family="Петрови")
        self.added("Асен", new_family="пЕТРОВИ")
        self.assertEqual([row.name for row in Household.objects.all()], ["Петрови"])

    def test_the_same_name_on_the_other_side_is_another_family(self):
        self.added("Ана", new_family="Петрови")
        self.added("Борис", new_family="Петрови", side="groom")
        self.assertEqual(Household.objects.count(), 2)
        self.assertNotEqual(self.person("Ана").household_id, self.person("Борис").household_id)

    def test_the_list_is_in_order_of_family_then_name_with_the_rest_last(self):
        self.added("Яна", "Ана")
        self.added("Петър", "Борис", new_family="Петрови")
        self.added("Васил", new_family="Асенови")
        data = self.read()
        self.assertEqual(
            [row["full_name"] for row in data["people"]],
            ["Васил", "Борис", "Петър", "Ана", "Яна"],
        )
        self.assertEqual([row["name"] for row in data["families"]], ["Асенови", "Петрови"])

    def test_a_family_of_another_wedding_is_refused(self):
        foreign = Household.objects.create(wedding=self.other, name="Чужди")
        self.added("Ана")
        for number in (foreign.pk, 999999):
            with self.subTest(number=number):
                response = self.add("Борис", family=number)
                self.assertEqual(list(response.json()), ["family"])
                self.assertEqual(self.change("Ана", family=number).status_code, 400)
        self.assertIsNone(self.person("Ана").household)
        self.assertEqual(Guest.objects.count(), 1)

    def test_an_existing_and_a_new_family_together_are_refused(self):
        self.added("Ана", new_family="Петрови")
        family = Household.objects.get()
        response = self.add("Борис", family=family.pk, new_family="Иванови")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ["family"])
        response = self.change("Ана", family=family.pk, new_family="Иванови")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Household.objects.count(), 1)

    def test_the_last_person_takes_the_family_along(self):
        self.added("Ана", "Асен", new_family="Петрови")
        self.assertEqual(self.change("Ана", family=None).status_code, 200)
        self.assertEqual(Household.objects.count(), 1)
        self.assertEqual(self.client.delete(self.one("Асен")).status_code, 204)
        self.assertFalse(Household.objects.exists())

    def test_moving_to_another_family(self):
        self.added("Ана", new_family="Петрови")
        self.added("Борис", new_family="Иванови")
        response = self.change("Ана", family=self.person("Борис").household_id)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.family_of("Ана"), "Иванови")
        self.assertEqual(Household.objects.count(), 1)

    def test_a_misspelt_family_is_corrected_through_its_person(self):
        self.added("Ана", new_family="петрови")
        self.assertEqual(self.change("Ана", new_family="Петрови").status_code, 200)
        self.assertEqual([row.name for row in Household.objects.all()], ["Петрови"])
        self.assertEqual(self.change("Ана", new_family="Петкови").status_code, 200)
        self.assertEqual([row.name for row in Household.objects.all()], ["Петкови"])

    def test_the_family_of_two_keeps_its_letters(self):
        self.added("Ана", "Асен", new_family="Петрови")
        self.assertEqual(self.change("Ана", new_family="ПЕТРОВИ").status_code, 200)
        self.assertEqual([row.name for row in Household.objects.all()], ["Петрови"])
        self.assertEqual(self.family_of("Ана"), "Петрови")


class ChangingTests(PeopleCase):
    def test_name_and_side(self):
        self.added("Ана", new_family="Петрови")
        response = self.change("Ана", full_name="  Анна  Петрова ", side="both")
        person = self.person("Анна Петрова")
        self.assertEqual(
            response.json(),
            {
                "id": person.pk,
                "full_name": "Анна Петрова",
                "side": "both",
                "family": person.household_id,
            },
        )
        # Неказаното остава.
        self.assertEqual(self.family_of("Анна Петрова"), "Петрови")

    def test_refusals(self):
        self.added("Ана")
        for body, field in (
            ({"full_name": ""}, "full_name"),
            ({"full_name": "   "}, "full_name"),
            ({"full_name": "А" * 161}, "full_name"),
            ({"side": ""}, "side"),
            ({"side": None}, "side"),
        ):
            with self.subTest(body=body):
                response = self.client.patch(self.one("Ана"), body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.json()), [field])
        self.assertEqual(self.person("Ана").side, "bride")

    def test_delete_really_deletes_and_the_task_stays(self):
        self.added("Ана")
        task = Task.objects.create(
            wedding=self.wedding, title="Да вземе тортата", person=self.person("Ана")
        )
        self.assertEqual(self.client.delete(self.one("Ана")).status_code, 204)
        self.assertFalse(Guest.objects.exists())
        task.refresh_from_db()
        self.assertIsNone(task.person)

    def test_the_couple_themselves_are_not_in_the_list(self):
        set_size(1)
        bride = Guest.objects.create(
            wedding=self.wedding, full_name="Мария", part="partner", side="bride"
        )
        Guest.objects.create(wedding=self.wedding, full_name="Иван", part="partner", side="groom")
        data = self.read()
        self.assertEqual((data["people"], data["counts"]["total"]), ([], 0))
        url = f"{self.url}{bride.pk}/"
        self.assertEqual(self.client.patch(url, {"full_name": "Друга"}).status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        bride.refresh_from_db()
        self.assertEqual(bride.full_name, "Мария")
        # Редовете им не заемат място.
        self.assertEqual(self.added("Ана"), 1)

    def test_a_missing_person_and_one_of_another_wedding_are_the_same(self):
        foreign = Guest.objects.create(wedding=self.other, full_name="Чужд", side="bride")
        answers = []
        for number in (foreign.pk, 999999):
            url = f"{self.url}{number}/"
            for response in (self.client.patch(url, {"full_name": "Х"}), self.client.delete(url)):
                self.assertEqual(response.status_code, 404)
                answers.append(response.json())
        self.assertEqual(len({str(answer) for answer in answers}), 1)
        foreign.refresh_from_db()
        self.assertEqual(foreign.full_name, "Чужд")

    def test_no_reading_or_replacing_of_one_person(self):
        self.added("Ана")
        self.assertEqual(self.client.get(self.one("Ана")).status_code, 405)
        self.assertEqual(self.client.put(self.one("Ана"), {}).status_code, 405)


class ListSizeTests(PeopleCase):
    def test_the_list_takes_as_many_as_the_setting_says(self):
        set_size(3)
        self.added("Ана", "Асен", "Ани")
        response = self.add("Борис")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "guest_list_full")
        self.assertEqual(str(response.json()["limit"]), "3")
        self.assertEqual(Guest.objects.count(), 3)
        self.assertEqual(self.read()["limit"], 3)
        # Промяна и триене остават.
        self.assertEqual(self.change("Ана", full_name="Анна").status_code, 200)
        self.assertEqual(self.client.delete(self.one("Анна")).status_code, 204)
        self.assertEqual(self.added("Борис"), 1)

    def test_a_pasted_list_that_does_not_fit_saves_nobody(self):
        set_size(3)
        self.added("Ана")
        response = self.add("Борис", "Васил", "Гергана", new_family="Петрови")
        self.assertEqual(response.json()["code"], "guest_list_full")
        self.assertEqual((Guest.objects.count(), Household.objects.count()), (1, 0))

    def test_without_the_setting_there_is_no_limit(self):
        Setting.objects.filter(key="guests_per_wedding").delete()
        self.assertIsNone(self.read()["limit"])
        self.assertEqual(self.added(*[f"Гост {number}" for number in range(301)]), 301)


class RightsTests(PeopleCase):
    def assertAllWrites(self, status_code):
        response = self.add("Нов")
        self.assertEqual(response.status_code, status_code, response.content)
        url = self.one("Ана")
        self.assertEqual(self.client.patch(url, {"full_name": "Х"}).status_code, status_code)
        self.assertEqual(self.client.delete(url).status_code, status_code)

    def test_the_couple_and_the_kum_read_and_write(self):
        for number, user in enumerate((self.owner, self.partner, self.kum)):
            with self.subTest(user=user.email):
                self.enter(user)
                self.added(f"Човек {number}")
                self.assertEqual(self.read()["expected_guests"], 100)
                self.assertEqual(
                    self.change(f"Човек {number}", full_name=f"Гост {number}").status_code, 200
                )
                self.assertEqual(self.client.delete(self.one(f"Гост {number}")).status_code, 204)

    def test_the_viewer_sees_and_changes_nothing(self):
        self.added("Ана")
        self.enter(self.viewer)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertAllWrites(403)
        self.assertEqual(Guest.objects.get().full_name, "Ана")

    def test_a_stranger_finds_no_wedding(self):
        self.added("Ана")
        self.enter(self.stranger)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertAllWrites(404)
        self.assertEqual(Guest.objects.get().full_name, "Ана")

    def test_without_login(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.add("Ана").status_code, 401)

    def test_an_unconfirmed_email_reads_but_does_not_write(self):
        self.added("Ана")
        user = make_user("nov@example.com", verified=False)
        WeddingMember.objects.create(wedding=self.wedding, user=user, preset="kum")
        self.enter(user)
        self.assertEqual(len(self.read()["people"]), 1)
        response = self.add("Борис")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertEqual(self.client.delete(self.one("Ана")).status_code, 403)
        self.assertEqual(Guest.objects.count(), 1)


class ParentTests(PeopleCase):
    """Родител гледа и променя гостите само от своята страна."""

    def setUp(self):
        self.enter(self.owner)
        self.added("Ана", new_family="Петрови")
        self.added("Борис", new_family="Колеви", side="groom")
        self.added("Вили", side="both")
        # Семейство с хора и от двете страни.
        self.added("Гергана", new_family="Общи приятели")
        self.added("Деян", side="groom", family=self.person("Гергана").household_id)
        self.enter(self.mother)

    def test_sees_and_counts_only_the_own_side(self):
        data = self.read()
        self.assertEqual(sorted(row["full_name"] for row in data["people"]), ["Ана", "Гергана"])
        self.assertEqual((data["my_side"], data["expected_guests"]), ("bride", None))
        self.assertEqual(
            data["counts"],
            {"total": 2, "bride": 2, "groom": 0, "both": 0, "unset": 0, "families": 2},
        )
        self.assertEqual(
            [(row["name"], row["people"]) for row in data["families"]],
            [("Общи приятели", 1), ("Петрови", 1)],
        )

    def test_adds_only_on_the_own_side(self):
        for side in ("groom", "both"):
            with self.subTest(side=side):
                response = self.add("Нов", side=side)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.json()), ["side"])
        self.assertEqual(Guest.objects.count(), 5)
        self.assertEqual(self.added("Нов"), 1)

    def test_cannot_move_a_person_to_another_side(self):
        response = self.change("Ана", side="groom")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ["side"])
        self.assertEqual(self.person("Ана").side, "bride")
        self.assertEqual(self.change("Ана", side="bride", full_name="Анна").status_code, 200)

    def test_people_of_the_other_side_are_not_found(self):
        for name in ("Борис", "Вили", "Деян"):
            with self.subTest(name=name):
                url = self.one(name)
                self.assertEqual(self.client.patch(url, {"full_name": "Х"}).status_code, 404)
                self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(Guest.objects.count(), 5)

    def test_a_family_of_the_other_side_is_not_offered_and_not_taken(self):
        family = self.person("Борис").household_id
        response = self.add("Нов", family=family)
        self.assertEqual(list(response.json()), ["family"])
        self.assertEqual(self.change("Ана", family=family).status_code, 400)
        # Същото име по своята страна прави отделно семейство.
        self.added("Нов", new_family="Колеви")
        self.assertNotEqual(self.person("Нов").household_id, family)

    def test_deleting_keeps_a_family_that_has_people_on_the_other_side(self):
        self.assertEqual(self.client.delete(self.one("Гергана")).status_code, 204)
        self.assertEqual(self.family_of("Деян"), "Общи приятели")

    def test_a_parent_without_a_clear_side_sees_no_guests(self):
        user = self.member("bashta@example.com", "parent", side="")
        self.enter(user)
        self.assertEqual(self.client.get(self.url).status_code, 403)


class MeanwhileTests(PeopleCase):
    """Двама пишат почти в един миг: редът се чете наново, вече със заключена сватба."""

    def setUp(self):
        self.enter(self.owner)
        self.added("Ана")
        self.url_of_person = self.one("Ана")
        self.row = Guest.objects.filter(pk=self.person("Ана").pk)

    def meanwhile(self, change):
        """Другият запис минава след проверката в изгледа и преди заключването."""
        lock = services._lock

        def locked(wedding):
            change()
            return lock(wedding)

        return mock.patch.object(services, "_lock", locked)

    def test_a_person_deleted_by_the_other_one_is_not_found(self):
        with self.meanwhile(lambda: self.row.delete()):
            response = self.client.patch(self.url_of_person, {"full_name": "Анна"})
        # Другият запис в пробата е в същата операция и се връща с нея: гледа се само отговорът.
        self.assertEqual(response.status_code, 404, response.content)

    def test_a_second_deletion_is_not_found(self):
        with self.meanwhile(lambda: self.row.delete()):
            response = self.client.delete(self.url_of_person)
        self.assertEqual(response.status_code, 404, response.content)

    def test_a_parent_does_not_change_a_person_just_moved_to_the_other_side(self):
        self.enter(self.mother)
        with self.meanwhile(lambda: self.row.update(side="groom")):
            response = self.client.patch(self.url_of_person, {"full_name": "Друго"})
        self.assertEqual(response.status_code, 404, response.content)
        self.assertEqual(self.row.get().full_name, "Ана")

    def test_a_parent_does_not_delete_a_person_just_moved_to_the_other_side(self):
        self.enter(self.mother)
        with self.meanwhile(lambda: self.row.update(side="groom")):
            response = self.client.delete(self.url_of_person)
        self.assertEqual(response.status_code, 404, response.content)
        self.assertTrue(self.row.exists())


class QueryCountTests(PeopleCase):
    def count(self) -> int:
        with CaptureQueriesContext(connection) as queries:
            self.read()
        return len(queries)

    def test_the_list_does_not_ask_once_per_person(self):
        add_people(self.wedding, ["Ана", "Асен", "Ани"], "bride", new_family="Петрови")
        few = self.count()
        for number in range(19):
            names = [f"Гост {number}-{index}" for index in range(3)]
            add_people(self.wedding, names, "groom", new_family=f"Семейство {number}")
        self.assertEqual(self.count(), few)


class NothingForFirmsTests(PeopleCase):
    def test_no_name_and_no_family_reaches_a_firm(self):
        self.added("Ана Петрова", "Асен Петров", new_family="Семейство Петрови")
        manager = make_user("studio@example.com")
        firm = make_business(manager, "Фото студио", "photo")
        # Фирмата отваря разговора по номера на получателя, не на запитването: двата
        # съвпадат само в празна база (в PostgreSQL броячите не се връщат между пробите).
        recipient = make_inquiry(self.wedding, firm).recipients.get()
        self.enter(manager)
        base = f"/api/businesses/{firm.pk}/"
        for url in (f"{base}inquiries/", f"{base}inquiries/{recipient.pk}/", f"{base}deals/"):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 200)
                for word in ("Ана", "Петров", "Семейство"):
                    self.assertNotIn(word, response.content.decode())
        self.assertEqual(self.client.get(self.url).status_code, 404)


class HeadcountTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=owner, title="Сватба", expected_guests=2)

    def test_the_larger_of_expected_and_listed_who_have_not_declined(self):
        self.assertEqual(headcount(self.wedding), 2)
        for name in ("Ана", "Борис", "Васил"):
            Guest.objects.create(wedding=self.wedding, full_name=name)
        Guest.objects.create(wedding=self.wedding, full_name="Не идва", rsvp=RsvpStatus.NO)
        Guest.objects.create(wedding=self.wedding, full_name="Мария", part="partner", side="bride")
        self.assertEqual(headcount(self.wedding), 3)
        rows = list(self.wedding.guests.without_partners())
        self.assertEqual(headcount(self.wedding, rows), 3)

    def test_the_paid_plan_is_not_asked(self):
        with CaptureQueriesContext(connection) as queries:
            headcount(self.wedding)
        self.assertEqual(len(queries), 1)


class ModelAndAdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=owner, title="Сватба")
        cls.other = Wedding.objects.create(owner=owner, title="Друга")
        cls.family = Household.objects.create(wedding=cls.wedding, name="Петрови")
        cls.guest = Guest.objects.create(
            wedding=cls.wedding, household=cls.family, full_name="Ана"
        )

    def test_the_family_must_be_from_the_same_wedding(self):
        guest = Guest(wedding=self.other, household=self.family, full_name="Борис")
        with self.assertRaises(ValidationError) as caught:
            guest.full_clean()
        self.assertIn("household", caught.exception.message_dict)

    def test_a_deleted_wedding_takes_its_families_along(self):
        self.wedding.delete()
        self.assertFalse(Household.objects.exists())

    def test_families_are_not_shown_to_the_team(self):
        self.assertNotIn(Household, admin.site._registry)
        self.assertNotIn("Петрови", str(self.family))
        request = RequestFactory().get("/")
        request.user = make_user("boss@example.com", is_staff=True, is_superuser=True)
        page = admin.site._registry[Guest]
        form = page.get_form(request, self.guest, change=True)
        self.assertNotIn("household", form.base_fields)
        # Сватбата на човек със семейство не се сменя оттам.
        self.assertNotIn("wedding", form.base_fields)
        self.client.force_login(request.user)
        response = self.client.get(f"/admin/guests/guest/{self.guest.pk}/change/")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("Петрови", response.content.decode())


class SamplePeopleTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=owner, title="Сватба", expected_guests=120)

    def test_added_once_and_never_over_somebody_elses_list(self):
        add_sample_people(self.wedding)
        total = sum(len(names) for _side, _family, names in SAMPLE_PEOPLE)
        self.assertEqual(Guest.objects.count(), total)
        add_sample_people(self.wedding)
        self.assertEqual(Guest.objects.count(), total)
        Guest.objects.all().delete()
        Guest.objects.create(wedding=self.wedding, full_name="Наш човек")
        add_sample_people(self.wedding)
        self.assertEqual(Guest.objects.count(), 1)

    def test_a_smaller_list_set_by_the_team_does_not_stop_the_seed(self):
        set_size(7)
        add_sample_people(self.wedding)
        self.assertEqual(Guest.objects.count(), 6)
