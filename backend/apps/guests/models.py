"""Гостите на сватбата: покани, потвърждения, избор на меню и място на масата."""

import uuid

from django.core.exceptions import ValidationError
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStamped
from apps.venues.models import HallTable, Menu
from apps.weddings.models import Wedding


class Invitation(TimeStamped):
    """Една покана — за един човек или за цяло семейство.

    Гостите нямат профил: отварят поканата с личната връзка, която носи `token`.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="invitations")
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    recipient_name = models.CharField(max_length=160)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=32, blank=True)
    message = models.TextField(blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    opened_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.wedding}: {self.recipient_name}"


class RsvpStatus(models.TextChoices):
    PENDING = "pending", _("No answer yet")
    YES = "yes", _("Coming")
    NO = "no", _("Not coming")


class Side(models.TextChoices):
    BRIDE = "bride", _("Bride's side")
    GROOM = "groom", _("Groom's side")
    BOTH = "both", _("Both")


class Guest(TimeStamped):
    """Един човек от списъка с гости."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="guests")
    invitation = models.ForeignKey(
        Invitation, null=True, blank=True, on_delete=models.SET_NULL, related_name="guests"
    )
    full_name = models.CharField(max_length=160)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=32, blank=True)
    side = models.CharField(max_length=8, choices=Side.choices, blank=True)

    rsvp = models.CharField(max_length=8, choices=RsvpStatus.choices, default=RsvpStatus.PENDING)
    responded_at = models.DateTimeField(null=True, blank=True)
    menu_choice = models.ForeignKey(
        Menu, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    dietary_note = models.CharField(max_length=255, blank=True)

    table = models.ForeignKey(
        HallTable, null=True, blank=True, on_delete=models.SET_NULL, related_name="guests"
    )

    class Meta:
        ordering = ["full_name", "id"]

    def clean(self):
        errors = {}
        if self.invitation_id and self.invitation.wedding_id != self.wedding_id:
            errors["invitation"] = _("The invitation is for another wedding.")
        if self.menu_choice_id and self.menu_choice.business_id != self.wedding.venue_id:
            errors["menu_choice"] = _("The menu must belong to the wedding's venue.")
        if self.table_id:
            if self.table.layout_id != self.wedding.layout_id:
                errors["table"] = _("The table is not part of the wedding's seating layout.")
            else:
                # Проверката пази от грешка при подреждане; не е защита срещу
                # двама души, които настаняват в една и съща секунда.
                seated = Guest.objects.filter(wedding_id=self.wedding_id, table_id=self.table_id)
                if seated.exclude(pk=self.pk).count() >= self.table.seats:
                    errors["table"] = _("This table is already full.")
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return self.full_name
