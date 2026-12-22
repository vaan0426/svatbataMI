from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import Role, User
from apps.directory.testing import make_business
from apps.venues.models import Hall, HallLayout, Menu

from .models import MemberRole, Wedding, WeddingMember


class WeddingApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = User.objects.create_user(email="maria@example.com")
        cls.stranger = User.objects.create_user(email="drug@example.com")
        cls.venue_owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)

        cls.venue = make_business(cls.venue_owner, "Ресторант")
        hall = Hall.objects.create(business=cls.venue, name="Зала", rental_price=Decimal("500"))
        cls.layout = HallLayout.objects.create(hall=hall, name="Кръгли маси")
        cls.menu = Menu.objects.create(
            business=cls.venue, name="Класик", price_per_person=Decimal("60")
        )
        cls.other_venue = make_business(cls.venue_owner, "Друг ресторант")
        cls.other_menu = Menu.objects.create(
            business=cls.other_venue, name="Чуждо", price_per_person=Decimal("40")
        )

    def create_wedding(self, **overrides):
        data = {"title": "Мария и Иван", "expected_guests": 100, "city": "sofia"}
        data.update(overrides)
        return self.client.post("/api/weddings/", data, format="json")

    def test_couple_creates_wedding_and_sees_its_cost(self):
        self.client.force_authenticate(self.couple)
        response = self.create_wedding(
            venue=self.venue.pk, layout=self.layout.pk, menu=self.menu.pk
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["currency"], "EUR")
        self.assertEqual(response.data["city"], "sofia")

        budget = self.client.get(f"/api/weddings/{response.data['id']}/budget/")
        self.assertEqual(budget.status_code, 200)
        self.assertEqual(budget.data["food"], "6000.00")
        self.assertEqual(budget.data["hall"], "500.00")
        self.assertEqual(budget.data["total"], "6500.00")

    def test_changing_guest_number_changes_the_cost(self):
        self.client.force_authenticate(self.couple)
        wedding_id = self.create_wedding(venue=self.venue.pk, menu=self.menu.pk).data["id"]
        self.client.patch(f"/api/weddings/{wedding_id}/", {"expected_guests": 80}, format="json")
        budget = self.client.get(f"/api/weddings/{wedding_id}/budget/")
        self.assertEqual(budget.data["total"], "4800.00")

    def test_menu_of_another_venue_is_rejected(self):
        self.client.force_authenticate(self.couple)
        response = self.create_wedding(venue=self.venue.pk, menu=self.other_menu.pk)
        self.assertEqual(response.status_code, 400)
        self.assertIn("menu", response.data)

    def test_unapproved_venue_cannot_be_chosen(self):
        hidden = make_business(self.venue_owner, "Скрит", is_approved=False)
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.create_wedding(venue=hidden.pk).status_code, 400)

    def test_wedding_is_invisible_to_others(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Наша")
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get("/api/weddings/").data["results"], [])
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/weddings/{wedding.pk}/budget/").status_code, 404)

    def test_helper_sees_and_edits_but_cannot_delete(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Наша")
        WeddingMember.objects.create(wedding=wedding, user=self.stranger, role=MemberRole.HELPER)
        self.client.force_authenticate(self.stranger)
        self.assertEqual(len(self.client.get("/api/weddings/").data["results"]), 1)
        patched = self.client.patch(
            f"/api/weddings/{wedding.pk}/", {"expected_guests": 50}, format="json"
        )
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 403)
        self.assertTrue(Wedding.objects.filter(pk=wedding.pk).exists())

    def test_owner_can_delete(self):
        wedding = Wedding.objects.create(owner=self.couple, title="Наша")
        self.client.force_authenticate(self.couple)
        self.assertEqual(self.client.delete(f"/api/weddings/{wedding.pk}/").status_code, 204)

    def test_business_account_cannot_create_a_wedding(self):
        self.client.force_authenticate(self.venue_owner)
        self.assertEqual(self.create_wedding().status_code, 403)

    def test_weddings_need_login(self):
        self.assertEqual(self.client.get("/api/weddings/").status_code, 401)
