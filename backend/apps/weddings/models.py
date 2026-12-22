"""Сватбата: профилът ѝ, хората с достъп до нея и списъкът със задачи."""

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import (
    TimeStamped,
    default_country,
    default_currency,
    money_field,
    validate_country,
    validate_currency,
)
from apps.directory.models import Business, City, ServiceCategory
from apps.venues.models import HallLayout, Menu


def check_venue_choices(venue, layout, menu):
    """Подредбата и менюто трябва да са на избрания ресторант."""
    errors = {}
    if venue is not None and venue.category != ServiceCategory.VENUE:
        errors["venue"] = _("Choose a restaurant / venue.")
    if layout is not None and (venue is None or layout.hall.business_id != venue.pk):
        errors["layout"] = _("The seating layout must belong to the chosen venue.")
    if menu is not None and (venue is None or menu.business_id != venue.pk):
        errors["menu"] = _("The menu must belong to the chosen venue.")
    if errors:
        raise ValidationError(errors)


class WeddingQuerySet(models.QuerySet):
    def visible_to(self, user):
        """Сватбите, които човек има право да вижда: своите и тези, в които е поканен."""
        return self.filter(Q(owner=user) | Q(members__user=user)).distinct()


class Wedding(TimeStamped):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="weddings"
    )
    title = models.CharField(max_length=160)
    date = models.DateField(null=True, blank=True)

    country = models.CharField(max_length=2, validators=[validate_country], default=default_country)
    city = models.ForeignKey(
        City, null=True, blank=True, on_delete=models.SET_NULL, related_name="weddings"
    )
    # Точката, около която се търсят фирми на картата (ако е различна от центъра на града).
    latitude = models.FloatField(
        null=True, blank=True, validators=[MinValueValidator(-90), MaxValueValidator(90)]
    )
    longitude = models.FloatField(
        null=True, blank=True, validators=[MinValueValidator(-180), MaxValueValidator(180)]
    )

    expected_guests = models.PositiveIntegerField(default=0)
    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    budget_total = money_field(null=True, blank=True)
    reserve_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0"),
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("100"))],
    )

    venue = models.ForeignKey(
        Business, null=True, blank=True, on_delete=models.SET_NULL, related_name="hosted_weddings"
    )
    layout = models.ForeignKey(
        HallLayout, null=True, blank=True, on_delete=models.SET_NULL, related_name="weddings"
    )
    menu = models.ForeignKey(
        Menu, null=True, blank=True, on_delete=models.SET_NULL, related_name="weddings"
    )
    # Колко вече е платено на ресторанта (капаро и вноски за зала и храна).
    venue_paid = money_field(default=0)

    objects = WeddingQuerySet.as_manager()

    def clean(self):
        check_venue_choices(self.venue, self.layout, self.menu)

    def __str__(self):
        return self.title


class MemberRole(models.TextChoices):
    PARTNER = "partner", _("Partner")
    HELPER = "helper", _("Helper")
    AGENCY = "agency", _("Wedding agency")


class WeddingMember(models.Model):
    """Човек с достъп до чужда сватба: другият от двойката, кум, родител или агенция."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="wedding_memberships"
    )
    role = models.CharField(max_length=8, choices=MemberRole.choices, default=MemberRole.HELPER)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["wedding", "user"], name="one_membership_per_wedding"),
        ]

    def __str__(self):
        return f"{self.user} @ {self.wedding}"


class Task(TimeStamped):
    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="tasks")
    title = models.CharField(max_length=200)
    due_date = models.DateField(null=True, blank=True)
    done = models.BooleanField(default=False)

    class Meta:
        ordering = ["done", "due_date", "id"]

    def __str__(self):
        return self.title
