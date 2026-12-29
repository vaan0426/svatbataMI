"""Запитвания от младоженците, оферти от фирмите и разговорът между тях.

Едно запитване отива до няколко фирми. Всяка е отделен получател
(InquiryRecipient) и при него стоят нейният разговор и нейната оферта — така
една фирма никога не вижда нищо на друга. Правилата за това какво може да се
направи и кога са в services.py.
"""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from django.utils.translation import pgettext_lazy

from apps.core.models import TimeStamped, default_currency, money_field, validate_currency
from apps.directory.models import Business, ServiceCategory
from apps.weddings.models import PERSONAL_TRACKS, Wedding


class InquiryQuerySet(models.QuerySet):
    def unanswered(self):
        """Отворени запитвания, на които никоя фирма не е отговорила.

        Отговор е пратена оферта (чернова не е), реплика от фирма или отказ.
        Това е числото за екипа, затова пробната двойка не влиза в него.
        """
        # Внася се тук: моделите се зареждат преди пробните данни.
        from apps.accounts.demo import without_sample_couples

        offers = Offer.objects.filter(recipient__inquiry=OuterRef("pk"), sent_at__isnull=False)
        replies = Message.objects.filter(recipient__inquiry=OuterRef("pk"), side=Side.FIRM)
        declines = InquiryRecipient.objects.filter(
            inquiry=OuterRef("pk"), status=RecipientStatus.DECLINED
        )
        waiting = self.filter(
            ~Exists(offers), ~Exists(replies), ~Exists(declines), is_open=True
        )
        return without_sample_couples(waiting, "wedding")


class Inquiry(TimeStamped):
    """Едно запитване за един вид дейност, пратено до няколко фирми наведнъж."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="inquiries")
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    message = models.TextField()
    # Датата и броят гости към момента на запитването — офертата важи за тях.
    event_date = models.DateField(null=True, blank=True)
    guests_count = models.PositiveIntegerField(null=True, blank=True)
    # Задачата на двойката, от която е тръгнало запитването. Фирмите не я виждат.
    task = models.ForeignKey(
        "weddings.Task",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="inquiries",
    )
    # Пълни се само когато скрита задача на запитването бъде изтрита: скритото
    # остава скрито, както при реда в сметката (signals.py, visibility.py).
    private_of = models.CharField(
        max_length=8,
        blank=True,
        default="",
        db_default="",
        editable=False,
        choices=[(track, track.label) for track in PERSONAL_TRACKS],
    )
    # Отговорите, които са различни за всеки вид фирма. Днес се гледа само, че е
    # обект с разумен размер (serializers.py).
    details = models.JSONField(default=dict, blank=True)
    is_open = models.BooleanField(default=True)

    objects = InquiryQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "inquiries"
        ordering = ["-created_at"]

    def clean(self):
        # Празната кутия в таблото идва като None, а колоната не приема празно.
        if self.details is None:
            self.details = {}
        if not isinstance(self.details, dict):
            raise ValidationError({"details": _("Send an object with names and answers.")})

    def __str__(self):
        return f"{self.wedding}: {self.get_category_display()}"


class RecipientStatus(models.TextChoices):
    """Докъде е стигнало запитването при една фирма."""

    NEW = "new", pgettext_lazy("inquiry status", "New")
    SEEN = "seen", pgettext_lazy("inquiry status", "Seen")
    ANSWERED = "answered", pgettext_lazy("inquiry status", "Answered")
    OFFER = "offer", pgettext_lazy("inquiry status", "Offer sent")
    ACCEPTED = "accepted", pgettext_lazy("inquiry status", "Offer accepted")
    # Фирмата е отказала запитването (отказана от двойката оферта не е това).
    DECLINED = "declined", pgettext_lazy("inquiry status", "Declined by the firm")
    # Още нищо не го слага: за приключването на запитване.
    CLOSED = "closed", pgettext_lazy("inquiry status", "Closed")


class InquiryRecipient(TimeStamped):
    """Едно запитване при една фирма: тук стоят разговорът и офертата."""

    inquiry = models.ForeignKey(Inquiry, on_delete=models.CASCADE, related_name="recipients")
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="inquiry_recipients"
    )
    status = models.CharField(
        _("status"), max_length=10, choices=RecipientStatus.choices, default=RecipientStatus.NEW
    )
    # Кога фирмата за пръв път го е отворила и кога за пръв път е отговорила.
    seen_at = models.DateTimeField(_("seen on"), null=True, blank=True)
    first_reply_at = models.DateTimeField(_("first answer on"), null=True, blank=True)

    class Meta:
        verbose_name = _("inquiry recipient")
        verbose_name_plural = _("inquiry recipients")
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["inquiry", "business"], name="one_recipient_per_business"
            ),
        ]

    def __str__(self):
        return f"{self.business}: {self.inquiry}"


class OfferStatus(models.TextChoices):
    # Черновата я вижда само фирмата.
    DRAFT = "draft", pgettext_lazy("offer status", "Draft")
    SENT = "sent", pgettext_lazy("offer status", "Sent")
    ACCEPTED = "accepted", pgettext_lazy("offer status", "Accepted")
    DECLINED = "declined", pgettext_lazy("offer status", "Declined")
    WITHDRAWN = "withdrawn", pgettext_lazy("offer status", "Withdrawn")


# Състоянията, до които се стига само с пратена оферта.
REACHED_THE_COUPLE = (OfferStatus.SENT, OfferStatus.ACCEPTED, OfferStatus.DECLINED)


class Offer(TimeStamped):
    """Офертата на една фирма по запитване.

    Започва като чернова, в която всичко може да липсва. Изпращането иска всички
    задължителни полета (`sending_errors`). Оферта, която още не е приета и не е
    оттеглена, при един получател е най-много една — пази го и базата. Приетите
    остават: всяка е версия на сделката (apps.deals).
    """

    recipient = models.ForeignKey(
        InquiryRecipient, on_delete=models.CASCADE, related_name="offers"
    )
    # Задължителните полета.
    included = models.TextField(_("what is included"), blank=True)
    final_price = money_field(verbose_name=_("final price"), null=True, blank=True)
    deposit_amount = money_field(verbose_name=_("deposit"), null=True, blank=True)
    performance_date = models.DateField(_("date of the performance"), null=True, blank=True)
    valid_until = models.DateField(_("valid until"), null=True, blank=True)
    withdrawal_note = models.TextField(_("cancellation terms"), blank=True)

    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    message = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=OfferStatus.choices, default=OfferStatus.DRAFT)
    # Кога е стигнала до двойката; празно = двойката никога не я е виждала.
    sent_at = models.DateTimeField(_("sent on"), null=True, blank=True)
    # Кога двойката я е приела или отказала.
    decided_at = models.DateTimeField(_("answered on"), null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["recipient"],
                condition=~Q(status__in=(OfferStatus.WITHDRAWN, OfferStatus.ACCEPTED)),
                name="one_live_offer_per_recipient",
                violation_error_message=_(
                    "There is already an offer for this inquiry. Withdraw it before "
                    "making a new one."
                ),
            ),
        ]

    def save(self, *args, **kwargs):
        # И оферта, сменена направо от таблото, помни кога е стигнала до двойката.
        if self.status in REACHED_THE_COUPLE and self.sent_at is None:
            self.sent_at = timezone.now()
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = {*kwargs["update_fields"], "sent_at"}
        super().save(*args, **kwargs)

    def sending_errors(self, today) -> dict[str, str]:
        """Какво пречи офертата да бъде изпратена: поле -> изречение. Празно = нищо.

        `today` е днешната дата в държавата на сватбата.
        """
        errors = {}
        if not self.included.strip():
            errors["included"] = _("Write what is included in the offer.")
        if self.final_price is None:
            errors["final_price"] = _("Write the final price.")
        if self.deposit_amount is None:
            errors["deposit_amount"] = _("Write the deposit (0 if there is none).")
        elif self.final_price is not None and self.deposit_amount > self.final_price:
            errors["deposit_amount"] = _("The deposit cannot be higher than the final price.")
        if self.performance_date is None:
            errors["performance_date"] = _("Choose the date of the performance.")
        elif self.performance_date < today:
            errors["performance_date"] = _("This day has already passed.")
        if self.valid_until is None:
            errors["valid_until"] = _("Write until which day the offer is valid.")
        elif self.valid_until < today:
            errors["valid_until"] = _("This day has already passed.")
        if not self.withdrawal_note.strip():
            errors["withdrawal_note"] = _(
                "Write whether the couple can cancel and on what terms."
            )
        return errors

    def __str__(self):
        price = "—" if self.final_price is None else f"{self.final_price} {self.currency}"
        return f"{self.recipient.business}: {price}"


class Side(models.TextChoices):
    """От чия страна е репликата. Имената и имейлите не се показват на другата."""

    COUPLE = "couple", pgettext_lazy("side of a conversation", "Couple")
    FIRM = "firm", pgettext_lazy("side of a conversation", "Firm")


class Message(TimeStamped):
    """Реплика в разговора между двойката и една фирма по дадено запитване."""

    recipient = models.ForeignKey(
        InquiryRecipient, on_delete=models.CASCADE, related_name="messages"
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_messages"
    )
    # Пази се в самия ред: фирмата може да смени собственика си по-късно.
    side = models.CharField(max_length=6, choices=Side.choices, blank=True)
    text = models.TextField()

    class Meta:
        ordering = ["created_at", "id"]

    def save(self, *args, **kwargs):
        # Реплика, добавена без страна (от таблото): според това чий е профилът.
        if not self.side:
            owner = self.recipient.business.owner_id
            self.side = Side.FIRM if self.sender_id == owner else Side.COUPLE
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.sender}: {self.text[:40]}"
