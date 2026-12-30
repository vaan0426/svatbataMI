"""Поканата към другия от двойката и изпращанията ѝ.

Самата връзка не се пази никъде: в базата стои случайното `nonce`, а връзката се
смята наново с тайния ключ на сървъра (partner_tokens.py). Така собственикът я
вижда, докато поканата чака, а изтекла база сама не дава нито една годна връзка.
"""

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from django.utils.translation import pgettext_lazy

from .models import MemberPreset, Wedding


class InvitationState(models.TextChoices):
    WAITING = "waiting", pgettext_lazy("invitation", "Waiting")
    ACCEPTED = "accepted", pgettext_lazy("invitation", "Accepted")
    WITHDRAWN = "withdrawn", pgettext_lazy("invitation", "Withdrawn")
    EXPIRED = "expired", pgettext_lazy("invitation", "Expired")


class PartnerInvitation(models.Model):
    """Покана да се влезе в сватбата. Днес — само за другия от двойката.

    `preset` стои, за да могат по-късно по същия път да се канят и помощниците.
    """

    wedding = models.ForeignKey(
        Wedding, on_delete=models.CASCADE, related_name="partner_invitations"
    )
    preset = models.CharField(
        max_length=8,
        choices=MemberPreset.choices,
        default=MemberPreset.PARTNER,
        db_default=MemberPreset.PARTNER,
    )
    email = models.EmailField(_("e-mail"))
    nonce = models.CharField(max_length=32, unique=True, editable=False)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    state = models.CharField(
        max_length=10,
        choices=InvitationState.choices,
        default=InvitationState.WAITING,
        db_default=InvitationState.WAITING,
    )
    # Кога е приета, оттеглена или отбелязана за изтекла.
    closed_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        ordering = ["-id"]
        constraints = [
            # Най-много една чакаща покана за другия от двойката на сватба.
            models.UniqueConstraint(
                fields=["wedding"],
                condition=Q(state=InvitationState.WAITING, preset=MemberPreset.PARTNER),
                name="one_waiting_partner_invitation",
            ),
        ]

    def __str__(self):
        # Никога адресът или nonce: това влиза в таблото и в дневника на действията.
        return f"#{self.pk}"


class PartnerInvitationSend(models.Model):
    """Едно изпращане (нова покана или „Изпратете пак“): по него се брои дневната граница.

    Брои се по човека, който кани, затова редът остава и когато сватбата е изтрита.
    """

    invitation = models.ForeignKey(
        PartnerInvitation, null=True, on_delete=models.SET_NULL, related_name="sends"
    )
    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    sent_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-id"]
