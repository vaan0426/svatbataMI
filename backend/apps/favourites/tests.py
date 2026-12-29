"""„Любими“: какво може двойката, какво не личи на другия от двамата и на фирмата."""

from unittest import mock

from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Role
from apps.accounts.testing import make_user
from apps.core.models import Setting
from apps.directory.models import Business, CategoryPolicy, City, ServiceCategory
from apps.directory.testing import city, hide_business, make_business
from apps.guests.models import Guest, GuestPart
from apps.inquiries.testing import make_inquiry
from apps.weddings.models import MemberPreset, Task, Wedding, WeddingMember

from .models import Favourite
from .views import FavouriteViewSet


class FavouriteCase(APITestCase):
    """Булката (couple) и младоженецът (partner) с лични списъци и три фирми."""

    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("maria@example.com")
        cls.partner = make_user("ivan@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Мария и Иван")
        WeddingMember.objects.create(
            wedding=cls.wedding, user=cls.partner, preset=MemberPreset.PARTNER
        )
        for user, side, name in (
            (cls.couple, "bride", "Мария"),
            (cls.partner, "groom", "Иван"),
        ):
            Guest.objects.create(
                wedding=cls.wedding, full_name=name, part=GuestPart.PARTNER, side=side, user=user
            )
        cls.vendor = make_user("foto@example.com", role=Role.VENDOR)
        cls.photo, cls.hall, cls.dress = (
            make_business(cls.vendor, name, category)
            for name, category in (
                ("Студио", ServiceCategory.PHOTO),
                ("Зала", ServiceCategory.VENUE),
                ("Салон", ServiceCategory.DRESS),
            )
        )

    def login(self, user):
        token = RefreshToken.for_user(user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def url(self, *parts, wedding=None):
        wedding = wedding or self.wedding
        tail = "".join(f"{part}/" for part in parts)
        return f"/api/weddings/{wedding.pk}/favourites/{tail}"

    def add(self, firm, user=None, **body):
        self.login(user or self.couple)
        return self.client.post(self.url(), {"business": firm.pk, **body}, format="json")

    def added(self, firm, user=None, **body) -> int:
        response = self.add(firm, user, **body)
        self.assertIn(response.status_code, (200, 201), response.data)
        return response.data["id"]

    def listed(self, user=None) -> list:
        self.login(user or self.couple)
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def marks(self, user=None) -> list:
        self.login(user or self.couple)
        response = self.client.get(self.url("marks"))
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def names(self, user=None) -> list:
        return [row["business"]["name"] for row in self.listed(user)]

    def change(self, pk, user=None, **body):
        self.login(user or self.couple)
        return self.client.patch(self.url(pk), body, format="json")

    def drop(self, pk, user=None):
        self.login(user or self.couple)
        return self.client.delete(self.url(pk))

    def hidden(self, firm, user=None) -> int:
        """Скрит ред на човека за фирмата."""
        pk = self.added(firm, user)
        response = self.change(pk, user, is_private=True)
        self.assertEqual(response.status_code, 200, response.data)
        return pk

    def secret_task(self, track, title="Изненада") -> Task:
        return Task.objects.create(
            wedding=self.wedding, title=title, track=track, is_private=True
        )


class AddingTests(FavouriteCase):
    def test_add_read_change_and_remove(self):
        response = self.add(self.photo)
        self.assertEqual(response.status_code, 201, response.data)
        row = response.data
        self.assertEqual(
            set(row), {"id", "business", "note", "is_private", "can_hide", "asked", "created_at"}
        )
        self.assertEqual(row["business"]["name"], "Студио")
        self.assertEqual(row["business"]["id"], self.photo.pk)
        self.assertEqual((row["note"], row["is_private"], row["can_hide"]), ("", False, True))
        self.assertIsNone(row["asked"])
        self.assertEqual(
            self.marks(),
            [{"id": row["id"], "business": self.photo.pk, "is_private": False, "has_note": False}],
        )

        changed = self.change(row["id"], note="  Да питаме за албум.  ")
        self.assertEqual(changed.status_code, 200, changed.data)
        self.assertEqual(changed.data["note"], "Да питаме за албум.")
        self.assertTrue(self.marks()[0]["has_note"])
        # Бележката се чисти и с празен текст.
        self.assertEqual(self.change(row["id"], note="").data["note"], "")

        self.assertEqual(self.drop(row["id"]).status_code, 204)
        self.assertEqual(self.listed(), [])
        self.assertEqual(self.drop(row["id"]).status_code, 404)

    def test_the_second_press_gives_the_same_row(self):
        first = self.add(self.photo)
        second = self.add(self.photo)
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(first.data["id"], second.data["id"])
        self.assertEqual(Favourite.objects.count(), 1)

    def test_the_two_share_one_list(self):
        pk = self.added(self.photo)
        response = self.add(self.photo, self.partner)
        self.assertEqual((response.status_code, response.data["id"]), (200, pk))
        self.assertEqual(self.names(self.partner), ["Студио"])
        # Само който я е добавил, може да я скрие.
        self.assertFalse(response.data["can_hide"])
        # Бележка пише всеки от двамата, и всеки я маха.
        self.assertEqual(self.change(pk, self.partner, note="Звъннах им.").status_code, 200)
        self.assertEqual(self.listed()[0]["note"], "Звъннах им.")
        self.assertEqual(self.drop(pk, self.partner).status_code, 204)
        self.assertEqual(self.listed(), [])

    def test_the_newest_is_first(self):
        for firm in (self.photo, self.hall, self.dress):
            self.added(firm)
        self.assertEqual(self.names(), ["Салон", "Зала", "Студио"])

    def test_what_is_not_accepted(self):
        for body in ({}, {"business": "abc"}, {"business": 0}, {"business": 10**20}):
            with self.subTest(body=body):
                self.login(self.couple)
                response = self.client.post(self.url(), body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("business", response.data)
        response = self.add(self.photo)
        self.assertEqual(response.status_code, 201)
        long = self.change(response.data["id"], note="а" * 501)
        self.assertEqual(long.status_code, 400)
        self.assertIn("note", long.data)
        self.assertEqual(self.change(response.data["id"], note="а" * 500).status_code, 200)

    def test_the_database_keeps_the_rules(self):
        fields = {"wedding": self.wedding, "business": self.photo}
        Favourite.objects.create(**fields)
        for extra in (
            {},
            {"is_private": True},
            {"track": "bride"},
        ):
            with self.subTest(extra=extra), self.assertRaises(IntegrityError), transaction.atomic():
                Favourite.objects.create(**fields, **extra)
        Favourite.objects.create(**fields, track="bride", is_private=True)
        Favourite.objects.create(**fields, track="groom", is_private=True)

    def test_deleting_the_firm_or_the_wedding_takes_the_rows(self):
        self.added(self.photo)
        self.photo.delete()
        self.assertFalse(Favourite.objects.exists())
        self.added(self.hall)
        self.wedding.delete()
        self.assertFalse(Favourite.objects.exists())


class RightsTests(FavouriteCase):
    def every_address(self, pk):
        return (
            ("get", self.url()),
            ("get", self.url("marks")),
            ("post", self.url()),
            ("patch", self.url(pk)),
            ("delete", self.url(pk)),
        )

    def assertStatus(self, user, expected):
        pk = self.added(self.photo)
        self.login(user)
        for method, url in self.every_address(pk):
            with self.subTest(user=user.email, method=method, url=url):
                response = getattr(self.client, method)(
                    url, {"business": self.hall.pk, "note": "x"}, format="json"
                )
                self.assertEqual(response.status_code, expected)
        self.assertEqual([(row.business_id, row.note) for row in Favourite.objects.all()],
                         [(self.photo.pk, "")])

    def test_a_stranger_and_the_firm_find_no_wedding(self):
        for user in (make_user("chuzhd@example.com"), self.vendor):
            self.assertStatus(user, 404)

    def test_helpers_have_no_favourites(self):
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            helper = make_user(f"{preset}@example.com")
            WeddingMember.objects.create(
                wedding=self.wedding, user=helper, preset=preset, side="bride"
            )
            self.assertStatus(helper, 403)

    def test_without_a_login(self):
        self.client.credentials()
        self.assertEqual(self.client.get(self.url()).status_code, 401)
        response = self.client.post(self.url(), {"business": self.photo.pk}, format="json")
        self.assertEqual(response.status_code, 401)

    def test_an_unverified_email_only_reads(self):
        pk = self.added(self.photo)
        self.couple.email_verified_at = None
        self.couple.save(update_fields=["email_verified_at"])
        self.login(self.couple)
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assertEqual(self.client.get(self.url("marks")).status_code, 200)
        for method, url in self.every_address(pk)[2:]:
            response = getattr(self.client, method)(url, {"business": self.hall.pk}, format="json")
            with self.subTest(method=method):
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data["code"], "email_not_verified")
        self.assertEqual(Favourite.objects.count(), 1)

    def test_a_row_of_another_wedding_is_not_found(self):
        other = make_user("drugi@example.com")
        theirs = Wedding.objects.create(owner=other, title="Друга")
        row = Favourite.objects.create(wedding=theirs, business=self.photo, added_by=other)
        for response in (self.change(row.pk, note="x"), self.drop(row.pk)):
            self.assertEqual(response.status_code, 404)
        self.assertEqual(self.listed(), [])
        self.assertTrue(Favourite.objects.filter(pk=row.pk, note="").exists())


class HiddenTests(FavouriteCase):
    def test_the_other_one_learns_nothing(self):
        pk = self.hidden(self.dress)
        self.assertEqual(self.names(), ["Салон"])
        self.assertTrue(self.listed()[0]["is_private"])
        self.assertTrue(self.marks()[0]["is_private"])
        self.assertEqual(self.listed(self.partner), [])
        self.assertEqual(self.marks(self.partner), [])
        self.assertEqual(self.change(pk, self.partner, note="x").status_code, 404)
        self.assertEqual(self.change(pk, self.partner, is_private=False).status_code, 404)
        self.assertEqual(self.drop(pk, self.partner).status_code, 404)
        self.assertEqual(Favourite.objects.get(pk=pk).note, "")

    def test_adding_the_same_firm_answers_as_if_it_were_new(self):
        hidden = self.hidden(self.dress)
        fresh = self.add(self.hall, self.partner)
        same = self.add(self.dress, self.partner)
        self.assertEqual((fresh.status_code, same.status_code), (201, 201))
        for name in ("note", "is_private", "can_hide", "asked"):
            self.assertEqual(same.data[name], fresh.data[name], name)
        self.assertNotEqual(same.data["id"], hidden)
        self.assertEqual(self.names(self.partner), ["Салон", "Зала"])
        # Тя вижда и своя скрит, и общия; общият вече го има, затова скритият не се показва.
        self.assertEqual(sorted(row["is_private"] for row in self.listed() if
                                row["business"]["id"] == self.dress.pk), [False, True])
        refused = self.change(hidden, is_private=False, note="Ново")
        self.assertEqual(refused.status_code, 400)
        self.assertEqual(refused.data["code"], "already_in_list")
        # Отказаната заявка не е записала нищо.
        self.assertEqual(Favourite.objects.get(pk=hidden).note, "")
        # Той вижда един ред за фирмата, тя — два.
        self.assertEqual(len(self.marks(self.partner)), 2)
        self.assertEqual(len(self.marks()), 3)

    def test_showing_it_again(self):
        pk = self.hidden(self.dress)
        response = self.change(pk, is_private=False)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data["is_private"])
        self.assertEqual(self.names(self.partner), ["Салон"])

    def test_only_the_one_who_added_hides(self):
        pk = self.added(self.photo)
        response = self.change(pk, self.partner, is_private=True, note="x")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "cannot_hide")
        self.assertEqual(Favourite.objects.get(pk=pk).note, "")
        self.assertEqual(self.names(), ["Студио"])

    def test_without_a_plan_of_ones_own_nothing_is_hidden(self):
        Guest.objects.filter(wedding=self.wedding, user=self.couple).delete()
        response = self.add(self.photo)
        self.assertFalse(response.data["can_hide"])
        refused = self.change(response.data["id"], is_private=True)
        self.assertEqual((refused.status_code, refused.data["code"]), (400, "cannot_hide"))
        self.assertEqual(self.names(self.partner), ["Студио"])

    def test_a_search_from_a_hidden_task_hides_the_heart(self):
        task = self.secret_task("bride")
        response = self.add(self.dress, task=task.pk)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data["is_private"])
        self.assertEqual(self.listed(self.partner), [])
        self.assertEqual(Favourite.objects.get().track, "bride")

    def test_a_shared_task_and_no_task_give_a_shared_row(self):
        task = Task.objects.create(wedding=self.wedding, title="Фотограф")
        self.assertFalse(self.add(self.photo, task=task.pk).data["is_private"])
        self.assertFalse(self.add(self.hall, task=None).data["is_private"])

    def test_a_task_the_person_does_not_see_is_refused(self):
        his = self.secret_task("groom")
        other = make_user("drugi@example.com")
        foreign = Task.objects.create(
            wedding=Wedding.objects.create(owner=other, title="Друга"), title="Чужда"
        )
        answers = []
        for number in (his.pk, foreign.pk, 999_999, 0):
            with self.subTest(task=number):
                response = self.add(self.photo, task=number)
                self.assertEqual(response.status_code, 400)
                answers.append(response.data)
        self.assertEqual(len({str(answer) for answer in answers}), 1)
        self.assertFalse(Favourite.objects.exists())

    def test_the_two_hidden_rows_stay_apart(self):
        self.hidden(self.dress)
        self.hidden(self.dress, self.partner)
        self.assertEqual(len(self.listed()), 1)
        self.assertEqual(len(self.listed(self.partner)), 1)
        self.assertEqual(Favourite.objects.count(), 2)

    def test_an_account_that_left_shows_its_hidden_rows_to_nobody(self):
        self.hidden(self.dress, self.partner)
        self.partner.delete()
        self.assertEqual(self.listed(), [])


class LimitTests(FavouriteCase):
    def limit(self, number):
        Setting.objects.update_or_create(
            key="favourites_per_wedding", defaults={"value_int": number}
        )

    def test_the_number_is_in_the_settings(self):
        self.assertEqual(Setting.objects.get(key="favourites_per_wedding").value_int, 200)

    def test_refused_at_the_number(self):
        self.limit(2)
        pk = self.added(self.photo)
        self.added(self.hall)
        response = self.add(self.dress)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "favourites_full")
        # Вече добавената си стои и при пълен списък.
        self.assertEqual(self.add(self.photo).status_code, 200)
        self.drop(pk)
        self.assertEqual(self.add(self.dress).status_code, 201)

    def test_the_hidden_rows_of_the_other_one_are_not_counted(self):
        self.limit(2)
        self.hidden(self.photo, self.partner)
        self.hidden(self.hall, self.partner)
        self.assertEqual(self.add(self.photo).status_code, 201)
        self.assertEqual(self.add(self.hall).status_code, 201)
        self.assertEqual(self.add(self.dress).data["code"], "favourites_full")

    def test_a_firm_that_is_not_shown_is_not_counted(self):
        self.limit(2)
        self.added(self.photo)
        self.added(self.hall)
        hide_business(self.hall)
        self.assertEqual(self.add(self.dress).status_code, 201)


class AtTheSameMomentTests(FavouriteCase):
    """Нещо се е променило между прочитането на реда и записа."""

    def hidden_meanwhile(self):
        """Булката скрива реда, след като заявката на другия вече го е намерила."""
        found = FavouriteViewSet.get_object

        def find_then_hide(view):
            row = found(view)
            Favourite.objects.filter(pk=row.pk).update(track="bride", is_private=True)
            return row

        return mock.patch.object(FavouriteViewSet, "get_object", find_then_hide)

    def test_a_row_hidden_meanwhile_is_not_changed(self):
        pk = self.added(self.photo)
        with self.hidden_meanwhile():
            response = self.change(pk, self.partner, note="от Иван")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(Favourite.objects.get(pk=pk).note, "")

    def test_a_row_hidden_meanwhile_is_not_removed(self):
        pk = self.added(self.photo)
        with self.hidden_meanwhile():
            response = self.drop(pk, self.partner)
        self.assertEqual(response.status_code, 404)
        self.assertTrue(Favourite.objects.filter(pk=pk).exists())

    def test_the_limit_is_counted_with_the_wedding_locked(self):
        Setting.objects.update_or_create(
            key="favourites_per_wedding", defaults={"value_int": 1}
        )
        lock = Wedding.objects.select_for_update

        def the_other_request_was_first():
            # Докато сме чакали ключа, другата заявка е записала последния свободен ред.
            Favourite.objects.create(wedding=self.wedding, business=self.hall)
            return lock()

        with mock.patch.object(Wedding.objects, "select_for_update", the_other_request_was_first):
            response = self.add(self.photo)
        self.assertEqual((response.status_code, response.data.get("code")), (400, "favourites_full"))


class RemovingWithoutANoteTests(FavouriteCase):
    """Сърцето и „Махнете“ без потвърждение не трият бележка, написана междувременно."""

    def drop_without_note(self, pk, user=None):
        self.login(user or self.couple)
        return self.client.delete(f"{self.url(pk)}?without_note=1")

    def test_a_row_with_a_note_is_kept(self):
        pk = self.added(self.photo)
        self.change(pk, self.partner, note="Звъннах им.")
        response = self.drop_without_note(pk)
        self.assertEqual(
            (response.status_code, response.data.get("code")), (400, "favourite_has_note")
        )
        self.assertEqual(Favourite.objects.get(pk=pk).note, "Звъннах им.")
        # Потвърденото махане си остава.
        self.assertEqual(self.drop(pk).status_code, 204)

    def test_a_row_without_a_note_goes(self):
        pk = self.added(self.photo)
        self.assertEqual(self.drop_without_note(pk).status_code, 204)
        self.assertFalse(Favourite.objects.exists())

    def test_a_hidden_row_answers_the_other_one_as_missing(self):
        pk = self.hidden(self.dress)
        self.change(pk, note="Изненада")
        self.assertEqual(self.drop_without_note(pk, self.partner).status_code, 404)


class HiddenFirmTests(FavouriteCase):
    def assertGoneAndBack(self, hide, show):
        pk = self.added(self.photo)
        self.added(self.hall)
        hide()
        self.assertEqual(self.names(), ["Зала"])
        self.assertEqual([row["business"] for row in self.marks()], [self.hall.pk])
        self.assertEqual(self.change(pk, note="x").status_code, 404)
        self.assertEqual(self.drop(pk).status_code, 404)
        missing = self.client.post(self.url(), {"business": 999_999}, format="json")
        refused = self.client.post(self.url(), {"business": self.photo.pk}, format="json")
        self.assertEqual((refused.status_code, refused.data), (400, missing.data))
        show()
        self.assertEqual(self.names(), ["Зала", "Студио"])

    def test_a_hidden_firm(self):
        self.assertGoneAndBack(
            lambda: hide_business(self.photo),
            lambda: Business.objects.filter(pk=self.photo.pk).update(status="approved"),
        )

    def test_a_closed_kind(self):
        def switch(value):
            rule = CategoryPolicy.objects.get(category="photo")
            rule.is_open = value
            rule.save()

        self.assertGoneAndBack(lambda: switch(False), lambda: switch(True))

    def test_a_city_that_is_switched_off(self):
        away = City.objects.get(pk=city("plovdiv").pk)
        Business.objects.filter(pk=self.photo.pk).update(city=away)
        self.assertGoneAndBack(
            lambda: City.objects.filter(pk=away.pk).update(is_active=False),
            lambda: City.objects.filter(pk=away.pk).update(is_active=True),
        )


class AskedTests(FavouriteCase):
    def asked(self, user=None):
        return {row["business"]["name"]: row["asked"] for row in self.listed(user)}

    def test_the_link_leads_to_the_newest_conversation(self):
        self.added(self.photo)
        self.added(self.hall)
        make_inquiry(self.wedding, self.photo)
        newest = make_inquiry(self.wedding, self.photo)
        recipient = newest.recipients.get()
        self.assertEqual(
            self.asked(), {"Студио": {"inquiry": newest.pk, "recipient": recipient.pk}, "Зала": None}
        )
        self.assertEqual(self.asked(self.partner), self.asked())

    def test_an_inquiry_hidden_from_the_person_is_not_hinted_at(self):
        self.added(self.dress)
        task = self.secret_task("bride")
        inquiry = make_inquiry(self.wedding, self.dress, task=task)
        self.assertEqual(self.asked()["Салон"]["inquiry"], inquiry.pk)
        self.assertIsNone(self.asked(self.partner)["Салон"])
        # По-старият, видим разговор остава, когато новият е скрит.
        shared = make_inquiry(self.wedding, self.dress)
        make_inquiry(self.wedding, self.dress, task=task)
        self.assertEqual(self.asked(self.partner)["Салон"]["inquiry"], shared.pk)

    def test_an_inquiry_of_another_wedding_is_not_shown(self):
        self.added(self.photo)
        other = make_user("drugi@example.com")
        make_inquiry(Wedding.objects.create(owner=other, title="Друга"), self.photo)
        self.assertIsNone(self.asked()["Студио"])


class FirmSideTests(FavouriteCase):
    def everything(self):
        """Всичко, което фирмата и който и да е посетител виждат за нея."""
        answers = []
        self.client.credentials()
        for url in ("/api/businesses/", f"/api/businesses/{self.photo.pk}/"):
            answers.append(self.client.get(url).json())
        self.login(self.vendor)
        for url in (f"/api/businesses/{self.photo.pk}/inquiries/", "/api/auth/me/"):
            answers.append(self.client.get(url).json())
        return answers

    def test_the_firm_never_learns(self):
        before = self.everything()
        pk = self.added(self.photo)
        self.change(pk, note="Харесва ни.")
        self.hidden(self.hall)
        self.assertEqual(self.everything(), before)
        self.assertFalse(any(field.name == "favourites" for field in Business._meta.get_fields()))


class QueryCountTests(FavouriteCase):
    """Списъкът и марките питат базата еднакво за два реда и за шест."""

    def fill(self, start, number):
        for index in range(start, start + number):
            firm = make_business(self.vendor, f"Фирма {index}", ServiceCategory.PHOTO)
            task = self.secret_task("bride", f"Задача {index}") if index % 2 else None
            make_inquiry(self.wedding, firm, task=task)
            Favourite.objects.create(wedding=self.wedding, business=firm, added_by=self.couple)

    def count(self, user, url) -> int:
        self.login(user)
        with CaptureQueriesContext(connection) as queries:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)
        return len(queries)

    def test_more_rows_cost_no_more_queries(self):
        addresses = [(user, url) for user in (self.couple, self.partner)
                     for url in (self.url(), self.url("marks"))]
        self.fill(0, 2)
        before = [self.count(*address) for address in addresses]
        self.fill(2, 4)
        for address, expected in zip(addresses, before, strict=True):
            with self.subTest(user=address[0].email, url=address[1]):
                self.assertEqual(self.count(*address), expected)
        self.assertEqual(len(self.listed()), 6)
