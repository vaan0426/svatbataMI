from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.accounts.models import Role, User
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business

from .models import Hall, HallLayout, HallTable, Menu


class VenueTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.venue = make_business(owner, "Ресторант")
        cls.studio = make_business(owner, "Студио", ServiceCategory.PHOTO)
        cls.hall = Hall.objects.create(business=cls.venue, name="Голяма зала")

    def test_layout_capacity_is_the_sum_of_its_seats(self):
        layout = HallLayout.objects.create(hall=self.hall, name="Кръгли маси")
        self.assertEqual(layout.capacity, 0)
        HallTable.objects.create(layout=layout, label="1", seats=10)
        HallTable.objects.create(layout=layout, label="2", seats=8)
        self.assertEqual(layout.capacity, 18)

    def test_one_hall_can_have_several_layouts(self):
        HallLayout.objects.create(hall=self.hall, name="Кръгли маси")
        HallLayout.objects.create(hall=self.hall, name="П-образна")
        self.assertEqual(self.hall.layouts.count(), 2)

    def test_only_a_venue_can_have_halls_and_menus(self):
        with self.assertRaises(ValidationError):
            Hall(business=self.studio, name="Зала").full_clean()
        with self.assertRaises(ValidationError):
            Menu(business=self.studio, name="Меню", price_per_person=Decimal("50")).full_clean()
        Hall(business=self.venue, name="Малка зала").full_clean()
