"""Помощници за пробите на всички части: готов град и бързо правене на фирма."""

from .models import Business, BusinessStatus, City, ServiceCategory


def city(slug: str = "sofia") -> City:
    """Един от градовете, които идват заредени с базата."""
    return City.objects.get(slug=slug)


def make_business(owner, name, category=ServiceCategory.VENUE, **extra) -> Business:
    """Фирма за пробите — по подразбиране одобрена.

    `is_approved=False` дава чакаща фирма; `status=...` — точно това състояние.
    """
    extra.setdefault("city", city())
    approved = extra.pop("is_approved", True)
    extra.setdefault("status", BusinessStatus.APPROVED if approved else BusinessStatus.PENDING)
    return Business.objects.create(owner=owner, name=name, category=category, **extra)
