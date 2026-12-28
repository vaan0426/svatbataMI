"""Помощници за пробите: запитване с получатели и напълно попълнена оферта."""

from datetime import timedelta

from django.utils import timezone

from .models import Inquiry, InquiryRecipient


def make_inquiry(wedding, *businesses, message="Здравейте!", **extra) -> Inquiry:
    """Запитване до тези фирми — направо в базата, без проверките и писмата."""
    extra.setdefault("category", businesses[0].category)
    inquiry = Inquiry.objects.create(wedding=wedding, message=message, **extra)
    for business in businesses:
        InquiryRecipient.objects.create(inquiry=inquiry, business=business)
    return inquiry


def offer_fields(**changes) -> dict:
    """Всички задължителни полета на офертата, както ги праща фирмата."""
    today = timezone.localdate()
    fields = {
        "included": "Осем часа снимане и албум.",
        "final_price": "1200.00",
        "deposit_amount": "300.00",
        "performance_date": str(today + timedelta(days=200)),
        "valid_until": str(today + timedelta(days=30)),
        "withdrawal_note": "Отказ без неустойка до 30 дни преди датата.",
    }
    fields.update(changes)
    return fields
