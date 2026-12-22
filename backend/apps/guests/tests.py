from django.core.exceptions import ValidationError
from django.test import TestCase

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
