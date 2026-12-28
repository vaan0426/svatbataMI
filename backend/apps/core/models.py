"""Общи неща, които ползват всички части: дати на запис, пари, държава, валута,
числата на платформата, дневникът на писмата и дневникът на действията на екипа."""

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


class Setting(models.Model):
    """Едно число на платформата (срок, граница, брой), което екипът сменя от таблото.

    Кодът никога не носи самото число: чете го по ключ през
    `apps.core.services.get_setting`. Началните стойности идват с миграция.
    """

    key = models.SlugField(max_length=64, unique=True)
    value_int = models.PositiveIntegerField(
        help_text=_("A change takes effect within a minute.")
    )
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["key"]

    def __str__(self):
        return f"{self.key} = {self.value_int}"


class EmailStatus(models.TextChoices):
    SENT = "sent", _("Sent")
    FAILED = "failed", _("Failed")


class EmailLog(models.Model):
    """Дневник на писмата: кое писмо, до кого и тръгнало ли е.

    Записва го само `apps.core.mail.send`. Текстът на писмото и връзката в
    него не се пазят никога — нито тук, нито в грешката.
    """

    template_key = models.CharField(max_length=40)
    recipient = models.EmailField()
    status = models.CharField(max_length=8, choices=EmailStatus.choices)
    error = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.template_key} → {self.recipient} ({self.status})"


class AppendOnlyError(Exception):
    """Опит да се промени или изтрие запис от дневник, който само се допълва."""


NEVER_CHANGED = "Дневникът на действията само се допълва: записите не се променят и не се трият."


class AdminActionQuerySet(models.QuerySet):
    """И на куп записите не се променят и не се трият."""

    def update(self, **kwargs):
        raise AppendOnlyError(NEVER_CHANGED)

    def delete(self):
        raise AppendOnlyError(NEVER_CHANGED)


class AdminAction(models.Model):
    """Дневник на действията на екипа: кой, кога, какво, върху кого и защо.

    Записите само се добавят — през `AdminAction.record(...)`. Никой не ги
    променя и не ги трие: нито от таблото, нито от кода.
    Върху какво е действието, се пази като вид, номер и текст, а не като
    връзка — за да остане записът и след като самото нещо бъде изтрито.
    """

    # Действията, които се записват днес. Ново действие се добавя тук.
    BUSINESS_APPROVED = "business_approved"
    BUSINESS_HIDDEN = "business_hidden"
    BUSINESS_OWNER_CHANGED = "business_owner_changed"
    # Вид фирма, отворен или затворен за младоженците, и цял модул, изключен или включен.
    KIND_OPENED = "kind_opened"
    KIND_CLOSED = "kind_closed"
    MODULE_SWITCHED_ON = "module_switched_on"
    MODULE_SWITCHED_OFF = "module_switched_off"
    ENTITLEMENT_GRANTED = "entitlement_granted"
    ENTITLEMENT_ENDED = "entitlement_ended"
    ENTITLEMENT_REFUNDED = "entitlement_refunded"
    # Промяна по включено платено без смяна на състоянието: дати, пари.
    ENTITLEMENT_CHANGED = "entitlement_changed"

    # Профил, който има записи тук, не се трие — спира се.
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="admin_actions"
    )
    action = models.CharField(max_length=40)
    # Например "directory.business", номерът на фирмата и името ѝ към момента.
    target_type = models.CharField(max_length=80)
    target_id = models.CharField(max_length=64)
    target_text = models.CharField(max_length=200)
    # Защо — написано от човека.
    reason = models.TextField(blank=True)
    # Какво точно — написано от кода: на кого, суми, дати, старо → ново. Така
    # следата остава и след като самото нещо бъде изтрито. Има стойност и в
    # самата база (db_default): докато се качва нова версия, старата още пише
    # в дневника и не познава това поле.
    details = models.TextField(blank=True, db_default="")
    created_at = models.DateTimeField(auto_now_add=True)

    objects = AdminActionQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["target_type", "target_id"])]

    @classmethod
    def record(
        cls, *, actor, action: str, target, reason: str = "", details: str = ""
    ) -> "AdminAction":
        """Добавя запис: кой (`actor`) какво (`action`) е направил върху `target` и защо.

        `details` е за точните стойности към момента (суми, дати, старо → ново).
        """
        text_max = cls._meta.get_field("target_text").max_length
        return cls.objects.create(
            actor=actor,
            action=action,
            target_type=target._meta.label_lower,
            target_id=str(target.pk),
            target_text=str(target)[:text_max],
            reason=(reason or "").strip(),
            details=(details or "").strip(),
        )

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError(NEVER_CHANGED)
        # Само добавяне: нов запис със зает номер се отказва от базата, вместо
        # да презапише стария.
        kwargs["force_insert"] = True
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError(NEVER_CHANGED)

    def __str__(self):
        return f"{self.action}: {self.target_text}"
