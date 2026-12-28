"""Сделката: какво са уговорили двойката и една фирма.

Една сделка има за сватба, фирма и вид дейност. Всяка приета оферта е нейна
версия (DealVersion): заключен текст, който не се променя и не се трие. Вноските
(Instalment) са графикът на плащане по версия, а по всяка вноска двете страни
отбелязват движенията на пари (DealPayment). Всичко се записва само през
services.py; кой от двойката я вижда — visibility.py.
"""

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _
from django.utils.translation import pgettext_lazy

from apps.core.models import TimeStamped, default_currency, money_field, validate_currency
from apps.directory.models import Business, ServiceCategory
from apps.inquiries.models import InquiryRecipient, Offer, Side
from apps.weddings.models import PERSONAL_TRACKS, TaskTrack, Wedding


class DealStage(models.TextChoices):
    """Докъде е сделката. „Изпълнена“ не се пази."""

    AGREED = "agreed", pgettext_lazy("deal stage", "Agreed")
    CANCELLED = "cancelled", pgettext_lazy("deal stage", "Cancelled")


class Deal(TimeStamped):
    """Уговорката на една сватба с една фирма за един вид дейност."""

    # Изтрита сватба не трие договореното: фирмата си го пази.
    wedding = models.ForeignKey(
        Wedding, null=True, blank=True, on_delete=models.SET_NULL, related_name="deals"
    )
    business = models.ForeignKey(Business, on_delete=models.PROTECT, related_name="deals")
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    # Разговорът, от който е последната приета оферта.
    recipient = models.ForeignKey(
        InquiryRecipient, null=True, blank=True, on_delete=models.SET_NULL, related_name="deals"
    )
    stage = models.CharField(max_length=10, choices=DealStage.choices, default=DealStage.AGREED)

    # Последната отмяна; остава и ако после сделката бъде уговорена отново.
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    cancelled_side = models.CharField(max_length=6, choices=Side.choices, blank=True)
    cancel_reason = models.TextField(blank=True)

    # Пълни се само когато скрита задача на сделката или оферта по скрито
    # запитване бъде изтрита: скритото остава скрито, както при реда в сметката
    # (signals.py).
    private_of = models.CharField(
        max_length=8,
        blank=True,
        default="",
        editable=False,
        choices=[(track, track.label) for track in PERSONAL_TRACKS],
    )
    # Задачата с цената на сделката е изтрита, а редът ѝ в сметката е останал:
    # следваща версия не прави втори (signals.py).
    price_row_left = models.BooleanField(default=False, editable=False)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["wedding", "business", "category"], name="one_deal_per_firm_and_kind"
            ),
        ]

    # Тези две четат privacy.py на MG (виж visibility.py).
    @property
    def track(self) -> str:
        return self.private_of or TaskTrack.BOTH

    @property
    def is_private(self) -> bool:
        return bool(self.private_of)

    def __str__(self):
        return f"#{self.pk}: {self.business}"


class ImmutableError(Exception):
    """Опит да се промени или изтрие заключена версия на сделка."""


NEVER_CHANGED = "Версията на сделката е заключена: не се променя и не се трие."


class DealVersionQuerySet(models.QuerySet):
    """И на куп версиите не се променят и не се трият."""

    def update(self, **kwargs):
        raise ImmutableError(NEVER_CHANGED)

    def delete(self):
        raise ImmutableError(NEVER_CHANGED)


class DealVersion(models.Model):
    """Заключеният текст на една приета оферта и на фирмата към този момент.

    Прави се веднъж. Празно `offer` или `accepted_by` значи само, че офертата
    или профилът после са изтрити — текстът остава в `snapshot`.
    """

    deal = models.ForeignKey(Deal, on_delete=models.PROTECT, related_name="versions")
    number = models.PositiveSmallIntegerField()
    # {"offer": {...}, "seller": {...}}; сумите и датите са низове.
    snapshot = models.JSONField()
    # SHA-256 на snapshot (services.hash_of).
    content_hash = models.CharField(max_length=64)
    # Коя версия на общите условия е важала (core.Setting „deal_terms_version“).
    terms_version = models.PositiveIntegerField()
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    accepted_at = models.DateTimeField()
    offer = models.OneToOneField(
        Offer, null=True, blank=True, on_delete=models.SET_NULL, related_name="deal_version"
    )

    objects = DealVersionQuerySet.as_manager()

    class Meta:
        ordering = ["deal_id", "number"]
        constraints = [
            models.UniqueConstraint(fields=["deal", "number"], name="one_number_per_deal"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ImmutableError(NEVER_CHANGED)
        # Нов запис със зает номер се отказва от базата, вместо да презапише стария.
        kwargs["force_insert"] = True
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ImmutableError(NEVER_CHANGED)

    def __str__(self):
        return f"#{self.deal_id} v{self.number}"


class InstalmentKind(models.TextChoices):
    DEPOSIT = "deposit", pgettext_lazy("instalment", "Deposit")
    REST = "rest", pgettext_lazy("instalment", "Remainder")


class Instalment(TimeStamped):
    """Една вноска от графика на плащане по една версия."""

    version = models.ForeignKey(
        DealVersion, on_delete=models.PROTECT, related_name="instalments"
    )
    kind = models.CharField(max_length=8, choices=InstalmentKind.choices)
    amount = money_field(verbose_name=_("amount"))
    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    # Празен — офертата не казва кога (капарото).
    due_date = models.DateField(null=True, blank=True)
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return f"{self.get_kind_display()}: {self.amount} {self.currency}"


class PaymentChannel(models.TextChoices):
    """Как е научила платформата за парите. Днес: само от думата на двете страни."""

    MARKED_BY_BOTH = "marked_by_both", _("Marks of the two sides")


class DealPayment(TimeStamped):
    """Едно движение на пари по вноска, отбелязано от страните.

    Едната страна прави реда, другата го потвърждава на същия ред. Платформата
    не вижда парите: такъв ред се нарича само „отбелязано“. Прави се, потвърждава
    се и се връща само през services.py.

    Тези отметки никога не бива да хранят рейтинг или комисиона: нищо не
    доказва, че парите са минали.
    """

    instalment = models.ForeignKey(Instalment, on_delete=models.PROTECT, related_name="marks")
    amount = money_field(verbose_name=_("amount"))
    currency = models.CharField(
        _("currency"), max_length=3, validators=[validate_currency], default=default_currency
    )
    # Кога са минали парите според този, който пръв го е отбелязал.
    moved_on = models.DateField(_("day the money moved"))
    channel = models.CharField(
        _("how it is known"),
        max_length=16,
        choices=PaymentChannel.choices,
        default=PaymentChannel.MARKED_BY_BOTH,
    )
    note = models.CharField(_("note"), max_length=200, blank=True)
    firm_marked_at = models.DateTimeField(_("marked by the firm on"), null=True, blank=True)
    firm_marked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name=_("marked for the firm by"),
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    couple_marked_at = models.DateTimeField(_("marked by the couple on"), null=True, blank=True)
    couple_marked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name=_("marked for the couple by"),
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="mark_above_zero"),
            models.CheckConstraint(
                condition=models.Q(firm_marked_at__isnull=False)
                | models.Q(couple_marked_at__isnull=False),
                name="mark_has_a_side",
            ),
        ]

    @property
    def by_both_sides(self) -> bool:
        return self.firm_marked_at is not None and self.couple_marked_at is not None

    def __str__(self):
        return f"{self.amount} {self.currency} ({self.moved_on})"
