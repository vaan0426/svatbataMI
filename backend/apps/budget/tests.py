from decimal import Decimal

from django.test import TestCase

from apps.accounts.models import Role, User
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.guests.models import Guest, RsvpStatus
from apps.venues.models import Hall, HallLayout, Menu
from apps.weddings.models import Wedding

from .models import BudgetLine
from .services import summarize


class BudgetSummaryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.venue = make_business(owner, "Ресторант")
        cls.hall = Hall.objects.create(
            business=cls.venue, name="Зала", rental_price=Decimal("500"), prices_public=True
        )
        cls.layout = HallLayout.objects.create(hall=cls.hall, name="Кръгли маси")
        cls.menu = Menu.objects.create(
            business=cls.venue, name="Класик", price_per_person=Decimal("60")
        )
        cls.premium = Menu.objects.create(
            business=cls.venue, name="Премиум", price_per_person=Decimal("80")
        )
        couple = User.objects.create_user(email="maria@example.com")
        cls.wedding = Wedding.objects.create(
            owner=couple,
            title="Мария и Иван",
            expected_guests=100,
            venue=cls.venue,
            layout=cls.layout,
            menu=cls.menu,
        )

    def test_empty_wedding_costs_nothing(self):
        bare = Wedding.objects.create(owner=self.wedding.owner, title="Празна")
        summary = summarize(bare)
        self.assertEqual(summary.total, Decimal("0.00"))
        self.assertEqual(summary.currency, "EUR")
        self.assertFalse(summary.over_budget)

    def test_total_is_food_plus_hall_plus_services_plus_reserve(self):
        self.wedding.reserve_percent = Decimal("10")
        self.wedding.budget_total = Decimal("9000")
        self.wedding.venue_paid = Decimal("1000")
        self.wedding.save()
        BudgetLine.objects.create(
            wedding=self.wedding,
            category=ServiceCategory.DECOR,
            title="Украса",
            planned=Decimal("1000"),
        )
        BudgetLine.objects.create(
            wedding=self.wedding,
            category=ServiceCategory.PHOTO,
            title="Фотограф",
            planned=Decimal("1000"),
            agreed=Decimal("800"),
            paid=Decimal("300"),
        )

        summary = summarize(self.wedding)

        self.assertEqual(summary.guest_count, 100)
        self.assertEqual(summary.food, Decimal("6000.00"))
        self.assertEqual(summary.hall, Decimal("500.00"))
        self.assertEqual(summary.services, Decimal("1800.00"))
        self.assertEqual(summary.reserve, Decimal("830.00"))
        self.assertEqual(summary.total, Decimal("9130.00"))
        self.assertEqual(summary.paid, Decimal("1300.00"))
        self.assertEqual(summary.remaining, Decimal("7830.00"))
        self.assertTrue(summary.over_budget)

    def expect(self, number):
        self.wedding.expected_guests = number
        self.wedding.save(update_fields=["expected_guests", "updated_at"])

    def names(self, *names, **extra):
        for name in names:
            Guest.objects.create(wedding=self.wedding, full_name=name, **extra)

    def test_a_few_listed_names_do_not_lower_the_expected_number(self):
        self.names("Ана", "Борис", "Васил")
        summary = summarize(self.wedding)
        self.assertEqual(summary.guest_count, 100)
        self.assertEqual(summary.food, Decimal("6000.00"))

    def test_more_listed_than_expected_counts_the_listed(self):
        self.expect(2)
        self.names("Ана", "Борис", "Васил")
        summary = summarize(self.wedding)
        self.assertEqual(summary.guest_count, 3)
        self.assertEqual(summary.food, Decimal("180.00"))

    def test_those_who_declined_do_not_count_above_the_expected(self):
        self.expect(2)
        self.names("Ана", "Борис", "Васил", rsvp=RsvpStatus.YES)
        self.names("Гергана", "Деян", rsvp=RsvpStatus.NO)
        self.assertEqual(summarize(self.wedding).guest_count, 3)
        self.expect(4)
        self.assertEqual(summarize(self.wedding).guest_count, 4)

    def test_guest_with_own_menu_is_counted_at_its_price_and_the_rest_at_the_wedding_menu(self):
        self.names("Ана", menu_choice=self.premium)
        self.names("Борис")
        # Един по своето меню (80) и останалите 99 по менюто на сватбата (60).
        self.assertEqual(summarize(self.wedding).food, Decimal("6020.00"))
        self.expect(1)
        self.assertEqual(summarize(self.wedding).food, Decimal("140.00"))

    def test_the_couple_are_not_counted_among_the_listed(self):
        self.expect(1)
        self.names("Ана")
        for side in ("bride", "groom"):
            self.names(side, part="partner", side=side)
        self.assertEqual(summarize(self.wedding).guest_count, 1)

    def test_everyone_declined_and_nobody_expected_means_no_food_cost(self):
        self.expect(0)
        self.names("Васил", rsvp=RsvpStatus.NO)
        summary = summarize(self.wedding)
        self.assertEqual(summary.guest_count, 0)
        self.assertEqual(summary.food, Decimal("0.00"))

    def test_minimum_spend_applies_when_food_is_below_it(self):
        self.hall.min_spend = Decimal("5000")
        self.hall.save()
        self.expect(1)
        self.names("Ана")
        summary = summarize(self.wedding)
        self.assertEqual(summary.food, Decimal("5000.00"))
        self.assertEqual(summary.total, Decimal("5500.00"))

    def add_line(self, category, planned="0", agreed="0", **extra):
        return BudgetLine.objects.create(
            wedding=self.wedding,
            category=category,
            title="Ред",
            planned=Decimal(planned),
            agreed=Decimal(agreed),
            **extra,
        )

    def test_services_are_split_into_agreed_and_planned_and_grouped_by_kind(self):
        self.add_line(ServiceCategory.PHOTO, planned="1000", agreed="800")
        self.add_line(ServiceCategory.OTHER, planned="50")
        self.add_line(ServiceCategory.PHOTO, planned="120.50")
        self.add_line(ServiceCategory.DECOR)

        summary = summarize(self.wedding)

        self.assertEqual(summary.services, Decimal("970.50"))
        self.assertEqual(summary.services_agreed, Decimal("800.00"))
        self.assertEqual(summary.services_planned, Decimal("170.50"))
        # По реда на видовете, само тези с ред; ред без цена също държи вида си.
        self.assertEqual(
            summary.groups,
            (
                ("decor", Decimal("0.00")),
                ("photo", Decimal("920.50")),
                ("other", Decimal("50.00")),
            ),
        )

    def test_without_lines_there_is_nothing_to_split(self):
        summary = summarize(self.wedding)
        self.assertEqual(
            (summary.services_agreed, summary.services_planned, summary.groups),
            (Decimal("0"), Decimal("0"), ()),
        )

    def test_what_is_left_of_the_budget(self):
        self.assertIsNone(summarize(self.wedding).budget_left)
        for budget, left in (("7000", "500"), ("6500", "0"), ("6000", "-500")):
            with self.subTest(budget=budget):
                self.wedding.budget_total = Decimal(budget)
                summary = summarize(self.wedding)
                self.assertEqual(summary.budget_left, Decimal(left))
                self.assertEqual(summary.over_budget, summary.budget_left < 0)

    def test_without_a_viewer_only_the_shared_lines_are_split(self):
        self.add_line(ServiceCategory.DECOR, planned="100")
        self.add_line(ServiceCategory.GIFTS, planned="900", private_of="bride")
        summary = summarize(self.wedding)
        self.assertEqual(summary.services_planned, Decimal("100.00"))
        self.assertEqual(summary.groups, (("decor", Decimal("100.00")),))

    def test_remaining_never_goes_below_zero(self):
        self.wedding.venue_paid = Decimal("99999")
        self.wedding.save()
        self.assertEqual(summarize(self.wedding).remaining, Decimal("0"))
