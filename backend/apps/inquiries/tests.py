from decimal import Decimal

from django.test import TestCase

from apps.accounts.models import Role, User
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.weddings.models import Wedding

from .models import Inquiry, Offer, OfferStatus


class InquiryTests(TestCase):
    def test_one_inquiry_goes_to_several_businesses_and_collects_offers(self):
        vendor = User.objects.create_user(email="foto@example.com", role=Role.VENDOR)
        studios = [
            make_business(vendor, name, ServiceCategory.PHOTO) for name in ("Студио А", "Студио Б")
        ]
        couple = User.objects.create_user(email="maria@example.com")
        wedding = Wedding.objects.create(owner=couple, title="Мария и Иван")

        inquiry = Inquiry.objects.create(
            wedding=wedding, category=ServiceCategory.PHOTO, message="Търсим фотограф за 8 часа."
        )
        inquiry.businesses.set(studios)
        Offer.objects.create(inquiry=inquiry, business=studios[0], price=Decimal("900"))
        Offer.objects.create(inquiry=inquiry, business=studios[1], price=Decimal("750"))

        self.assertEqual(inquiry.businesses.count(), 2)
        cheapest = inquiry.offers.order_by("price").first()
        self.assertEqual(cheapest.business, studios[1])
        self.assertEqual(cheapest.status, OfferStatus.SENT)
        self.assertEqual(cheapest.currency, "EUR")
