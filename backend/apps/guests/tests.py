import uuid

from django.contrib import admin
from django.contrib.admin.utils import flatten_fieldsets
from django.core.exceptions import ValidationError
from django.test import RequestFactory, TestCase

from apps.accounts.models import Role, User
from apps.directory.testing import make_business
from apps.venues.models import Hall, HallLayout, HallTable
from apps.weddings.models import Wedding

from .models import Guest, Invitation


class SeatingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        venue = make_business(owner, "Ресторант")
        hall = Hall.objects.create(business=venue, name="Зала")
        cls.layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        cls.other_layout = HallLayout.objects.create(hall=hall, name="П-образна")
        cls.table = HallTable.objects.create(layout=cls.layout, label="1", seats=2)
        cls.foreign_table = HallTable.objects.create(layout=cls.other_layout, label="1", seats=10)

        couple = User.objects.create_user(email="maria@example.com")
        cls.wedding = Wedding.objects.create(
            owner=couple, title="Мария и Иван", venue=venue, layout=cls.layout
        )

    def guest(self, name, table=None):
        return Guest(wedding=self.wedding, full_name=name, table=table)

    def test_table_takes_guests_up_to_its_seats(self):
        for name in ("Ана", "Борис"):
            guest = self.guest(name, self.table)
            guest.full_clean()
            guest.save()
        with self.assertRaises(ValidationError) as caught:
            self.guest("Васил", self.table).full_clean()
        self.assertIn("table", caught.exception.message_dict)

    def test_seated_guest_can_be_saved_again(self):
        guest = self.guest("Ана", self.table)
        guest.save()
        self.guest("Борис", self.table).save()
        guest.full_clean()

    def test_table_must_be_from_the_wedding_layout(self):
        with self.assertRaises(ValidationError) as caught:
            self.guest("Ана", self.foreign_table).full_clean()
        self.assertIn("table", caught.exception.message_dict)

    def test_invitation_from_another_wedding_is_rejected(self):
        other = Wedding.objects.create(owner=self.wedding.owner, title="Друга сватба")
        invitation = Invitation.objects.create(wedding=other, recipient_name="Семейство Петрови")
        guest = self.guest("Ана")
        guest.invitation = invitation
        with self.assertRaises(ValidationError) as caught:
            guest.full_clean()
        self.assertIn("invitation", caught.exception.message_dict)

    def test_every_invitation_gets_its_own_secret_link(self):
        first = Invitation.objects.create(wedding=self.wedding, recipient_name="А")
        second = Invitation.objects.create(wedding=self.wedding, recipient_name="Б")
        self.assertNotEqual(first.token, second.token)


class InvitationAdminTests(TestCase):
    """Личната връзка на поканата не се показва никъде в таблото — и на главния администратор."""

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        couple = User.objects.create_user(email="maria@example.com")
        cls.wedding = Wedding.objects.create(owner=couple, title="Мария и Иван")
        cls.invitation = Invitation.objects.create(
            wedding=cls.wedding, recipient_name="Семейство Петрови", email="petrovi@example.com"
        )
        cls.guest = Guest.objects.create(
            wedding=cls.wedding, invitation=cls.invitation, full_name="Ана Петрова"
        )

    def setUp(self):
        self.client.force_login(self.boss)

    def assertNoToken(self, url, data=None):
        response = self.client.get(url, data)
        self.assertEqual(response.status_code, 200, url)
        page = response.content.decode()
        token = self.invitation.token
        for written in (str(token), token.hex, str(token).upper(), token.hex.upper()):
            self.assertNotIn(written, page, url)

    def test_token_is_on_no_page_of_the_invitation(self):
        base = "/admin/guests/invitation/"
        self.assertContains(self.client.get(base), "Семейство Петрови")
        for url in (
            base,
            f"{base}add/",
            f"{base}{self.invitation.pk}/change/",
            f"{base}{self.invitation.pk}/delete/",
            f"{base}{self.invitation.pk}/history/",
        ):
            with self.subTest(url=url):
                self.assertNoToken(url)

    def test_token_is_not_on_the_pages_of_the_guest_or_of_the_wedding(self):
        for url in (
            "/admin/guests/guest/",
            f"/admin/guests/guest/{self.guest.pk}/change/",
            f"/admin/guests/guest/{self.guest.pk}/delete/",
            "/admin/weddings/wedding/",
            f"/admin/weddings/wedding/{self.wedding.pk}/change/",
            f"/admin/weddings/wedding/{self.wedding.pk}/delete/",
        ):
            with self.subTest(url=url):
                self.assertNoToken(url)

    def test_token_is_in_no_list_of_fields_of_the_admin(self):
        page = admin.site._registry[Invitation]
        request = RequestFactory().get("/")
        request.user = self.boss
        shown = {
            *flatten_fieldsets(page.get_fieldsets(request, self.invitation)),
            *page.get_readonly_fields(request, self.invitation),
            *page.get_list_display(request),
            *page.get_list_filter(request),
            *page.get_search_fields(request),
        }
        self.assertEqual([name for name in shown if "token" in str(name)], [])

    def test_invitation_cannot_be_found_by_its_token(self):
        base = "/admin/guests/invitation/"
        found = self.client.get(base, {"q": "Петрови"})
        self.assertEqual(found.context["cl"].result_count, 1)
        for written in (str(self.invitation.token), self.invitation.token.hex):
            with self.subTest(written=written):
                response = self.client.get(base, {"q": written})
                self.assertEqual(response.context["cl"].result_count, 0)

    def test_list_cannot_be_sifted_by_the_token_through_the_address(self):
        # Иначе връзката би се налучкала буква по буква.
        token = self.invitation.token
        for lookup in (
            {"token": str(token)},
            {"token__exact": token.hex},
            {"token__startswith": token.hex[:1]},
            {"token__contains": token.hex[:4]},
        ):
            with self.subTest(lookup=lookup):
                response = self.client.get("/admin/guests/invitation/", lookup)
                self.assertEqual(response.status_code, 400)
        # Нито през госта или сватбата, към които е поканата.
        for url, lookup in (
            ("/admin/guests/guest/", "invitation__token__startswith"),
            ("/admin/weddings/wedding/", "invitations__token__startswith"),
        ):
            with self.subTest(url=url):
                response = self.client.get(url, {lookup: token.hex[:1]})
                self.assertEqual(response.status_code, 400)

    def test_token_cannot_be_written_from_the_admin(self):
        before = self.invitation.token
        response = self.client.post(
            f"/admin/guests/invitation/{self.invitation.pk}/change/",
            {
                "wedding": self.wedding.pk,
                "recipient_name": "Семейство Петрови и приятели",
                "email": "",
                "phone": "",
                "message": "",
                "sent_at_0": "",
                "sent_at_1": "",
                "opened_at_0": "",
                "opened_at_1": "",
                "token": str(uuid.uuid4()),
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.recipient_name, "Семейство Петрови и приятели")
        self.assertEqual(self.invitation.token, before)
