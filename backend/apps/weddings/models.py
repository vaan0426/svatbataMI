"""Сватбата: профилът ѝ, хората с достъп до нея и списъкът със задачи."""

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import (
    TimeStamped,
    default_country,
    default_currency,
    money_field,
    validate_country,
    validate_currency,
)
from apps.core.services import country_time_zone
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

    def in_order(self):
        """Редът, в който се показват сватбите: първо тези без дата, после по дата.

        Мястото на сватбите без дата е казано изрично: без това базата на
        сървъра (PostgreSQL) ги слага последни, а тази на компютъра (SQLite)
        — първи, и един и същ списък излиза различно на двете места.
        """
        return self.order_by(F("date").asc(nulls_first=True), "id")

    def has_active(self, owner, exclude=None) -> bool:
        """Има ли този собственик действаща сватба (виж Wedding.is_active).

        Един профил държи само една действаща сватба наведнъж. Броят се само
        сватбите, които човекът притежава — не и тези, в които е поканен.
        """
        owned = self.filter(owner=owner)
        if exclude is not None:
            owned = owned.exclude(pk=exclude.pk)
        return any(wedding.is_active for wedding in owned.only("date", "country"))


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

    @property
    def is_active(self) -> bool:
        """Действаща сватба: още без дата или с дата днес или по-късно.

        „Днес“ е по часовника на държавата на сватбата.
        """
        if self.date is None:
            return True
        today = timezone.now().astimezone(country_time_zone(self.country)).date()
        return self.date >= today

    def __str__(self):
        return self.title


class Side(models.TextChoices):
    """Страната в сватбата: по нея се делят гостите и родителите с достъп."""

    BRIDE = "bride", _("Bride's side")
    GROOM = "groom", _("Groom's side")
    BOTH = "both", _("Both")


class MemberRole(models.TextChoices):
    PARTNER = "partner", _("Partner")
    HELPER = "helper", _("Helper")
    AGENCY = "agency", _("Wedding agency")


class MemberPreset(models.TextChoices):
    """Наборът права на човек с достъп до сватбата.

    Какво точно може всеки набор, е описано на едно място в кода:
    `apps/weddings/rights.py`. В базата се пази само името на набора.
    """

    PARTNER = "partner", _("Partner")
    KUM = "kum", _("Wedding sponsor")
    PARENT = "parent", _("Parent")
    VIEWER = "viewer", _("View only")


# Наборите на помощниците — всички без другия от двойката.
HELPER_PRESETS = [MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER]
# Родителят вижда гостите само от своята страна, затова тя трябва да е една от тези.
OWN_SIDES = (Side.BRIDE, Side.GROOM)


class WeddingMember(models.Model):
    """Човек с достъп до чужда сватба: другият от двойката, кум, родител или друг помощник.

    Какво може той, решава само наборът (`preset`). Ролята е по-едрото
    деление „партньор или помощник“ и винаги следва набора: партньор е точно
    този с набор „партньор“. Това се пази и от базата (виж ограничението долу).
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="wedding_memberships"
    )
    role = models.CharField(max_length=16, choices=MemberRole.choices, default=MemberRole.HELPER)
    # Без стойност по подразбиране: при запис без набор партньорът остава
    # партньор, а всеки друг получава най-малкото — „само гледа“ (виж save).
    preset = models.CharField(max_length=8, choices=MemberPreset.choices)
    # Чия страна е човекът. Задължителна е само за родител.
    side = models.CharField(max_length=8, choices=Side.choices, blank=True)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="invited_wedding_members",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["wedding", "user"], name="one_membership_per_wedding"),
            # Наборът е един от познатите и ролята „партньор“ върви точно с
            # набора „партньор“ — и при запис, който не минава през save().
            models.CheckConstraint(
                condition=Q(role=MemberRole.PARTNER, preset=MemberPreset.PARTNER)
                | (~Q(role=MemberRole.PARTNER) & Q(preset__in=HELPER_PRESETS)),
                name="member_role_follows_preset",
                violation_error_message=_(
                    "The role and the set of rights do not match: "
                    "only the partner has the partner's rights."
                ),
            ),
        ]

    def follow_preset(self) -> bool:
        """Попълва липсващ набор и изравнява ролята с него. Казва дали ролята е сменена."""
        if not self.preset:
            is_partner = self.role == MemberRole.PARTNER
            self.preset = MemberPreset.PARTNER if is_partner else MemberPreset.VIEWER
        if self.preset == MemberPreset.PARTNER:
            role = MemberRole.PARTNER
        elif self.role == MemberRole.PARTNER:
            role = MemberRole.HELPER
        else:
            role = self.role
        changed = role != self.role
        self.role = role
        return changed

    def clean(self):
        self.follow_preset()
        if self.preset == MemberPreset.PARENT and self.side not in OWN_SIDES:
            raise ValidationError(
                {"side": _("Choose whose parent this is: the bride's or the groom's side.")}
            )

    def save(self, *args, **kwargs):
        # Наборът решава; ролята не може да даде права сама. Важи за всеки
        # запис през модела, не само за таблото.
        role_changed = self.follow_preset()
        update_fields = kwargs.get("update_fields")
        if role_changed and update_fields is not None:
            kwargs["update_fields"] = {*update_fields, "role"}
        super().save(*args, **kwargs)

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
