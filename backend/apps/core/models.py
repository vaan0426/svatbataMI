"""Общи неща, които ползват всички части: дати на запис, пари, държава, валута."""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.utils.translation import gettext_lazy as _

validate_country = RegexValidator(
    r"^[A-Z]{2}$", _("Use a two-letter country code, for example BG.")
)
validate_currency = RegexValidator(
    r"^[A-Z]{3}$", _("Use a three-letter currency code, for example EUR.")
)


def default_country() -> str:
    return settings.DEFAULT_COUNTRY


def default_currency() -> str:
    return settings.DEFAULT_CURRENCY


def money_field(**kwargs) -> models.DecimalField:
    """Сума пари: до 12 цифри, 2 след запетаята, никога под нула."""
    kwargs.setdefault("max_digits", 12)
    kwargs.setdefault("decimal_places", 2)
    kwargs.setdefault("validators", [MinValueValidator(Decimal("0"))])
    return models.DecimalField(**kwargs)


class TimeStamped(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
