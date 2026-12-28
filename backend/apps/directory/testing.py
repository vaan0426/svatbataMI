"""Помощници за пробите на всички части: готов град и бързо правене на фирма."""

from .models import Business, City, ServiceCategory


def city(slug: str = "sofia") -> City:
    """Един от градовете, които идват заредени с базата."""
    return City.objects.get(slug=slug)


def make_business(owner, name, category=ServiceCategory.VENUE, **extra) -> Business:
    extra.setdefault("city", city())
    extra.setdefault("is_approved", True)
    return Business.objects.create(owner=owner, name=name, category=category, **extra)


def hide_business(business) -> None:
    """Прави фирмата невидима за младоженците. Пробите на другите части минават
    оттук и не знаят по кое поле търсачката решава това."""
    Business.objects.filter(pk=business.pk).update(is_approved=False)
