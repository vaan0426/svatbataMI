"""Плановете: какво е безплатно, какво е платено и на кого е включено.

Четири таблици:
- Feature — частите, които могат да бъдат платени (кратък списък);
- Plan — планът: безплатен, пакет за сватбата или платено за фирма;
- PlanFeature — таблицата „план × част“: включена ли е частта и с какво число;
- Entitlement — запис „на тази сватба или фирма е включен този план“.

Останалият код не пита тези таблици направо, а `plans.services.access_for`.
Всички числа тук (граници, дни) са данни и се сменят от таблото.
"""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStamped, default_currency, money_field, validate_currency


class Audience(models.TextChoices):
    WEDDING = "wedding", _("Wedding")
    BUSINESS = "business", _("Business")


class FeatureKind(models.TextChoices):
    SWITCH = "switch", _("Switch (on / off)")
    LIMIT = "limit", _("Limit (a number)")


class Feature(models.Model):
    """Част от сайта, която може да бъде платена. Всичко извън този списък е безплатно."""

    key = models.SlugField(max_length=40, unique=True)
    audience = models.CharField(max_length=8, choices=Audience.choices)
    kind = models.CharField(max_length=8, choices=FeatureKind.choices)
    title = models.CharField(max_length=160)

    class Meta:
        ordering = ["audience", "id"]

    def __str__(self):
        return self.key


class Billing(models.TextChoices):
    FREE = "free", _("Free")
    ONE_TIME = "one_time", _("Paid once")
    PERIOD = "period", _("Paid for a period")


class Plan(models.Model):
    code = models.SlugField(max_length=40, unique=True)
    audience = models.CharField(max_length=8, choices=Audience.choices)
    billing = models.CharField(max_length=8, choices=Billing.choices)
    # При плащане за период: колко дни трае един период, когато екипът не е
    # написал край на ръка.
    period_days = models.PositiveIntegerField(null=True, blank=True)
    # При пакета за сватбата: 1 = затваря се по обяд на деня след сватбата,
    # 2 = ден по-късно и т.н.
    grace_days = models.PositiveSmallIntegerField(default=0)
    # Таван: най-много толкова дни след включването, каквато и да е датата.
    max_valid_days = models.PositiveIntegerField(null=True, blank=True)
    price = money_field(null=True, blank=True)
    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )

    class Meta:
        ordering = ["audience", "id"]
        constraints = [
            # „Който няма платено, получава безплатния план“ — той трябва да е един.
            models.UniqueConstraint(
                fields=["audience"],
                condition=Q(billing="free"),
                name="one_free_plan_per_audience",
                violation_error_message=_("There is already a free plan for this audience."),
            ),
        ]

    def clean(self):
        wedding_package = self.audience == Audience.WEDDING and self.billing == Billing.ONE_TIME
        if wedding_package and (self.grace_days or 0) < 1:
            raise ValidationError(
                {"grace_days": _("The wedding package must last at least through the wedding day.")}
            )

    def has_active_entitlements(self) -> bool:
        return self.entitlements.filter(status__in=SWITCHED_ON).exists()

    @property
    def features_locked(self) -> bool:
        """Купеното не се променя под ръцете на платилите: прави се копие на плана.

        Безплатният план няма купувачи и се променя свободно.
        """
        return self.billing != Billing.FREE and self.has_active_entitlements()

    def __str__(self):
        return self.code


class PlanFeature(models.Model):
    """Един ред от таблицата „план × част“.

    Как се чете: включено + число = до толкова; включено + празно число = без
    граница; изключено = нищо. Липсващ ред означава същото като изключено.
    """

    plan = models.ForeignKey(Plan, on_delete=models.CASCADE, related_name="features")
    feature = models.ForeignKey(Feature, on_delete=models.PROTECT, related_name="plan_features")
    enabled = models.BooleanField(default=False)
    limit = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        ordering = ["plan_id", "feature_id"]
        constraints = [
            models.UniqueConstraint(fields=["plan", "feature"], name="feature_once_per_plan"),
        ]

    def clean(self):
        if not self.feature_id:
            return
        errors = {}
        if self.plan_id and self.feature.audience != self.plan.audience:
            errors["feature"] = _("This feature is for another audience than the plan.")
        if self.feature.kind == FeatureKind.SWITCH and self.limit is not None:
            errors["limit"] = _("A switch has no number: leave the limit empty.")
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.plan} / {self.feature}"


class EntitlementStatus(models.TextChoices):
    REQUESTED = "requested", _("Requested")
    PROVISIONAL = "provisional", _("Provisional — waiting for the payment")
    ACTIVE = "active", _("Active")
    ENDED = "ended", _("Ended")
    REFUNDED = "refunded", _("Refunded")


# Състоянията, в които платеното е включено.
SWITCHED_ON = (EntitlementStatus.PROVISIONAL, EntitlementStatus.ACTIVE)

NO_WEDDING_DATE = _(
    "The wedding has no date yet. The package is valid until the wedding day, "
    "so set the date first."
)


class EntitlementSource(models.TextChoices):
    MANUAL = "manual", _("Switched on by the team")
    TRIAL = "trial", _("Trial")
    FOUNDER = "founder", _("Founding business")
    GIFT = "gift", _("Gift")
    CARD = "card", _("Card payment")


class Entitlement(TimeStamped):
    """Включено платено: на една сватба или на една фирма — никога на двете.

    Включва го само екипът (или плащането), със запис кой и кога. Краят на
    пакета за сватбата не се пази тук — смята се всеки път от датата
    (`plans.services.effective_end`).
    """

    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="entitlements")
    # Сватбата се трие от собственика ѝ по всяко време, затова записът си отива с нея.
    wedding = models.ForeignKey(
        "weddings.Wedding",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="entitlements",
    )
    # Фирма с включено платено не се трие, преди екипът да е решил какво става с него.
    business = models.ForeignKey(
        "directory.Business",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="entitlements",
    )
    status = models.CharField(
        max_length=12, choices=EntitlementStatus.choices, default=EntitlementStatus.REQUESTED
    )
    starts_at = models.DateTimeField(default=timezone.now)
    # Край, написан на ръка (платеното на фирмите е с дати от–до). Празно при
    # пакета за сватбата: там краят идва от датата на сватбата.
    ends_at = models.DateTimeField(null=True, blank=True)
    source = models.CharField(
        max_length=8, choices=EntitlementSource.choices, default=EntitlementSource.MANUAL
    )
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="granted_entitlements",
    )
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="paid_entitlements",
    )
    amount = money_field(null=True, blank=True)
    payment_ref = models.CharField(max_length=64, blank=True)
    note = models.TextField(blank=True)
    # Датата на сватбата, за която важи пакетът, и колко пъти е местена.
    # Мести се само през `plans.services.change_covered_date`.
    covered_date = models.DateField(
        null=True,
        blank=True,
        help_text=_("Filled in from the wedding date when the package is switched on."),
    )
    date_changes = models.PositiveSmallIntegerField(default=0)
    # Кога платеното е станало действащо (потвърдено). Попълва се само, при
    # запис. Празно = никога не е било действащо: такъв запис, дори отбелязан
    # като „свършил“ или „върнати пари“, не се брои за платено (виж
    # `plans.services`). Връщането към „заявено“ го изчиства.
    activated_at = models.DateTimeField(null=True, blank=True, editable=False)

    class Meta:
        ordering = ["-starts_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(wedding__isnull=False, business__isnull=True)
                | Q(wedding__isnull=True, business__isnull=False),
                name="entitlement_exactly_one_target",
                violation_error_message=_("Choose either a wedding or a business — exactly one."),
            ),
        ]

    def clean(self):
        errors = {}
        for_wedding = bool(self.wedding_id) and not self.business_id
        for_business = bool(self.business_id) and not self.wedding_id
        if self.plan_id:
            if self.plan.billing == Billing.FREE:
                errors["plan"] = _("The free plan is not switched on: everyone already has it.")
            elif for_wedding and self.plan.audience != Audience.WEDDING:
                errors["plan"] = _("This plan is for businesses, not for a wedding.")
            elif for_business and self.plan.audience != Audience.BUSINESS:
                errors["plan"] = _("This plan is for weddings, not for a business.")
        if (
            for_wedding
            and self.status in SWITCHED_ON
            and self.covered_date is None
            and self.wedding.date is None
        ):
            errors["wedding"] = NO_WEDDING_DATE
        if self.starts_at and self.ends_at and self.ends_at <= self.starts_at:
            errors["ends_at"] = _("The end must be after the start.")
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        also = set()
        # При включване пакетът запомня датата на сватбата. Оттам нататък краят
        # му следва запомнената дата, а не това, което пише в сватбата.
        # Без дата не се включва — това важи за всеки път към базата, не само
        # за таблото, затова проверката е и тук.
        if self.wedding_id and self.covered_date is None and self.status in SWITCHED_ON:
            if self.wedding.date is None:
                raise ValidationError({"wedding": NO_WEDDING_DATE})
            self.covered_date = self.wedding.date
            also.add("covered_date")
        # Кога е станало действащо — веднъж; обратно към „заявено“ започва отначало.
        if self.status == EntitlementStatus.ACTIVE and self.activated_at is None:
            self.activated_at = timezone.now()
            also.add("activated_at")
        elif self.status == EntitlementStatus.REQUESTED and self.activated_at is not None:
            self.activated_at = None
            also.add("activated_at")
        update_fields = kwargs.get("update_fields")
        if also and update_fields is not None:
            kwargs["update_fields"] = {*update_fields, *also}
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.plan} → {self.wedding or self.business}"
