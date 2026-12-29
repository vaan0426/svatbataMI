"""Гостите на сватбата: покани, потвърждения, избор на меню и място на масата."""

import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStamped
from apps.venues.models import HallTable, Menu
from apps.weddings.models import OWN_SIDES, Side, Wedding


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


class Household(TimeStamped):
    """Семейство от списъка с хора: така по-късно една покана отива до цялото.

    Прави се и се маха само заедно с хората си (guests.services). Няма страна и
    бележки: страната е на всеки човек, а семейство без хора не остава.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="households")
    name = models.CharField(max_length=160)

    class Meta:
        # Две семейства може да носят едно име (по едно от всяка страна).
        ordering = ["name", "id"]

    def __str__(self):
        # Без името: семействата не се показват на екипа (таблото изписва свързаните
        # редове при триене на сватба).
        return f"household {self.pk} @ {self.wedding_id}"


class RsvpStatus(models.TextChoices):
    PENDING = "pending", _("No answer yet")
    YES = "yes", _("Coming")
    NO = "no", _("Not coming")


class GuestPart(models.TextChoices):
    """Каква роля има човекът в сватбата; празно — обикновен гост."""

    PARTNER = "partner", _("Partner")


class GuestQuerySet(models.QuerySet):
    def without_partners(self):
        """Без редовете на самите младоженци: те не са поканени гости и не се броят."""
        return self.exclude(part=GuestPart.PARTNER)


class Guest(TimeStamped):
    """Един човек от списъка с хора: гост или един от двамата младоженци.

    Редът на младоженец (`part="partner"`) казва кой вход кой личен списък
    държи: `side` е списъкът („bride“ или „groom“), `user` — входът. Виж
    apps/weddings/privacy.py.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="guests")
    invitation = models.ForeignKey(
        Invitation, null=True, blank=True, on_delete=models.SET_NULL, related_name="guests"
    )
    full_name = models.CharField(max_length=160)
    household = models.ForeignKey(
        Household, null=True, blank=True, on_delete=models.SET_NULL, related_name="people"
    )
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

    # Стойностите и в самата база: докато се качва новата версия, старата още
    # прави гости и не познава тези полета.
    part = models.CharField(
        max_length=16, choices=GuestPart.choices, blank=True, default="", db_default=""
    )
    # Входът на младоженеца (само за редовете на двамата).
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="partner_rows",
    )
    # Кога е отговорил на началните въпроси за своя списък.
    track_ready_at = models.DateTimeField(null=True, blank=True)
    # Новите редове в неговия списък са скрити от другия.
    track_default_private = models.BooleanField(default=False, db_default=False)

    objects = GuestQuerySet.as_manager()

    class Meta:
        ordering = ["full_name", "id"]
        constraints = [
            models.CheckConstraint(
                condition=~Q(part=GuestPart.PARTNER) | Q(side__in=OWN_SIDES),
                name="partner_row_has_a_side",
                violation_error_message=_(
                    "Choose whose list it is: the bride's or the groom's side."
                ),
            ),
            models.UniqueConstraint(
                fields=["wedding", "side"],
                condition=Q(part=GuestPart.PARTNER),
                name="one_partner_row_per_side",
                violation_error_message=_("This personal list already has its owner."),
            ),
            models.UniqueConstraint(
                fields=["wedding", "user"],
                condition=Q(part=GuestPart.PARTNER),
                name="one_personal_list_per_login",
                violation_error_message=_("This person already has a personal list."),
            ),
        ]

    def clean(self):
        errors = {}
        if self.household_id and self.household.wedding_id != self.wedding_id:
            errors["household"] = _("The family is from another wedding.")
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
