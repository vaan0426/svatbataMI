"""Сватбата: профилът ѝ, хората с достъп, списъкът със задачи и програмата на деня."""

from calendar import monthrange
from datetime import date
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models, transaction
from django.db.models import Case, F, Q, Value, When
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from django.utils.translation import pgettext_lazy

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
from config import modules

from .when import DateForm, season_days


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


def last_day_of_month(day):
    """Последният ден от месеца на тази дата."""
    return day.replace(day=monthrange(day.year, day.month)[1])


# Полетата, които заедно казват кога е сватбата: settle_date ги държи в крак помежду им,
# затова се записват заедно.
WHEN_FIELDS = ("date", "date_month_only", "date_form", "date_choices", "date_from", "date_to")
# От тези зависят сроковете на готовите задачи.
DUE_DATE_FIELDS = ("date", "date_month_only", "date_form", "date_from", "date_to")


class Wedding(TimeStamped):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="weddings"
    )
    title = models.CharField(max_length=160)
    date = models.DateField(null=True, blank=True)
    # Двойката знае само месеца: тогава `date` е последният ден от него (save го
    # изправя), а сроковете от готовите набори са приблизителни.
    # Стойност има и в самата база: докато се качва новата версия, старата още
    # прави сватби и не познава това поле.
    date_month_only = models.BooleanField(default=False, db_default=False)
    # Още няма една дата: няколко възможни дни, период или сезони (виж when.py). Тогава `date`
    # е празна. Стойности по подразбиране има и в самата база — по същата причина.
    date_form = models.CharField(
        max_length=8, choices=DateForm.choices, blank=True, default="", db_default=""
    )
    # Дните ("2027-06-12") или сезоните ("2027-summer"); за период е празно.
    date_choices = models.JSONField(blank=True, default=list, db_default=[])
    # Най-ранният и най-късният възможен ден, докато има варианти.
    date_from = models.DateField(null=True, blank=True)
    date_to = models.DateField(null=True, blank=True)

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

    # Гостите „от – до“: горното число е expected_guests и по него се смята; долното е по желание.
    expected_guests = models.PositiveIntegerField(default=0)
    guests_from = models.PositiveIntegerField(null=True, blank=True)
    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    budget_total = money_field(null=True, blank=True)
    # Долният край на бюджета „от – до“; горният е budget_total и с него се сравнява.
    budget_from = money_field(null=True, blank=True)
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
    # Кога се е отворила общата част (виж tracks.open_common_part).
    common_opened_at = models.DateTimeField(null=True, blank=True, editable=False)

    objects = WeddingQuerySet.as_manager()

    class Meta:
        constraints = [
            # Вариантите имат и двата си края; без варианти краища няма.
            models.CheckConstraint(
                condition=Q(date_form="", date_from__isnull=True, date_to__isnull=True)
                | (~Q(date_form="") & Q(date_from__isnull=False, date_to__isnull=False)),
                name="wedding_variants_have_both_ends",
            ),
            # Или една дата, или варианти — никога двете.
            models.CheckConstraint(
                condition=Q(date_form="") | Q(date__isnull=True),
                name="wedding_one_date_or_variants",
            ),
            models.CheckConstraint(
                condition=Q(date_from__isnull=True) | Q(date_from__lte=F("date_to")),
                name="wedding_days_in_order",
            ),
        ]

    def clean(self):
        check_venue_choices(self.venue, self.layout, self.menu)

    def settle_date(self):
        """Изправя „кога“: една дата или варианти, никога двете.

        Избрана дата маха вариантите. Когато е известен само месецът, датата е последният
        му ден. Дните и сезоните се подреждат без повторения, а краищата идват от тях.
        """
        if self.date is not None:
            self.date_form = ""
        if not self.date_form:
            self.date_choices, self.date_from, self.date_to = [], None, None
        if self.date is None:
            self.date_month_only = False
        elif self.date_month_only:
            self.date = last_day_of_month(self.date)

        if self.date_form == DateForm.DATES:
            self.date_choices = sorted({str(day) for day in self.date_choices})
            days = [date.fromisoformat(day) for day in self.date_choices]
            self.date_from, self.date_to = (days[0], days[-1]) if days else (None, None)
        elif self.date_form == DateForm.SEASONS:
            self.date_choices = sorted(set(self.date_choices), key=season_days)
            days = [season_days(code) for code in self.date_choices]
            self.date_from = min((first for first, _last in days), default=None)
            self.date_to = max((last for _first, last in days), default=None)
        elif self.date_form == DateForm.PERIOD:
            self.date_choices = []

    def save(self, *args, **kwargs):
        """Записът на сватбата; сменено „кога“ мести и сроковете от готовите набори."""
        # Внася се тук, защото task_rows.py внася този файл.
        from .task_rows import recompute_due_dates

        self.settle_date()
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and set(WHEN_FIELDS) & set(update_fields):
            # settle_date сменя и останалите: записано само едното, базата би ги отказала.
            update_fields = kwargs["update_fields"] = {*update_fields, *WHEN_FIELDS}
        with transaction.atomic():
            before = None
            if self.pk and (update_fields is None or set(DUE_DATE_FIELDS) & set(update_fields)):
                before = (
                    Wedding.objects.filter(pk=self.pk).values_list(*DUE_DATE_FIELDS).first()
                )
            super().save(*args, **kwargs)
            after = tuple(getattr(self, name) for name in DUE_DATE_FIELDS)
            if before is not None and before != after:
                recompute_due_dates(self)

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
            # Другият от двойката е един.
            models.UniqueConstraint(
                fields=["wedding"],
                condition=Q(preset=MemberPreset.PARTNER),
                name="one_partner_per_wedding",
            ),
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


class TaskTrack(models.TextChoices):
    """Чия е задачата: на булката, на младоженеца или обща."""

    BRIDE = "bride", pgettext_lazy("task", "Bride")
    GROOM = "groom", pgettext_lazy("task", "Groom")
    BOTH = "both", pgettext_lazy("task", "Shared")


# Личните списъци. Само редовете в тях могат да са скрити (виж privacy.py).
PERSONAL_TRACKS = (TaskTrack.BRIDE, TaskTrack.GROOM)


class TaskStage(models.TextChoices):
    PRE_EVENT = "pre_event", pgettext_lazy("task", "Before the wedding day")
    EVENT = "event", pgettext_lazy("task", "On the wedding day")
    AFTER = "after", pgettext_lazy("task", "After the wedding")


class TaskKind(models.TextChoices):
    TODO = "todo", pgettext_lazy("task", "To do")
    DECISION = "decision", pgettext_lazy("task", "Decision")
    FIRM = "firm", pgettext_lazy("task", "Choosing a business")
    PAPER = "paper", pgettext_lazy("task", "Document")
    PAYMENT = "payment", pgettext_lazy("task", "Payment")


class TaskStatus(models.TextChoices):
    TODO = "todo", pgettext_lazy("task", "Not started")
    DOING = "doing", pgettext_lazy("task", "In progress")
    WAITING = "waiting", pgettext_lazy("task", "Waiting")
    DONE = "done", pgettext_lazy("task", "Done")
    SKIPPED = "skipped", pgettext_lazy("task", "Not needed")


# Приключените: не са отворени, не закъсняват и срокът им не се мести.
CLOSED_STATUSES = (TaskStatus.DONE, TaskStatus.SKIPPED)

# Кой е добавил реда: двойката на ръка, готов набор или модул (съкращението му).
ORIGIN_COUPLE = "couple"
ORIGIN_READY_SET = "ready_set"
# Тези два вида редове може да се махнат; ред от модул само се отбелязва „не ни трябва“.
REMOVABLE_ORIGINS = (ORIGIN_COUPLE, ORIGIN_READY_SET)


def is_known_origin(origin) -> bool:
    return origin in REMOVABLE_ORIGINS or origin in modules.all_codes()


def validate_origin(origin):
    if not is_known_origin(origin):
        raise ValidationError(_("Unknown source of a task."))


def validate_category(category):
    """Вид фирма от търсачката.

    Проверява се тук, а не с `choices` на полето: новият вид фирма не иска
    промяна в таблицата със задачите.
    """
    if category not in ServiceCategory.values:
        raise ValidationError(_("Unknown kind of business."))


class OutsideFirm(TimeStamped):
    """Фирма извън платформата, вписана на ръка от двойката.

    Живее само в тази сватба и се вижда през задачите, на които стои: фирма от
    скрита задача не се показва на другия (outside_firms.visible_firms). Екипът
    получава само името, вида и града (outside_firms.suggested). Писмо или
    покана до нея не се праща.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="outside_firms")
    name = models.CharField(max_length=160)
    # Празен — за това още няма вид фирма (например халките).
    category = models.CharField(max_length=32, blank=True, validators=[validate_category])
    # Текст, а не градът от търсачката: фирмата може да е и в село.
    city = models.CharField(max_length=120)
    phone = models.CharField(max_length=32, blank=True)
    website = models.URLField(blank=True)
    note = models.CharField(max_length=500, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        ordering = ["name", "id"]

    def __str__(self):
        return self.name


class Task(TimeStamped):
    """Ред в единствения списък със задачи на сватбата.

    Другите модули добавят редове само през `task_rows.create_task_row`.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="tasks")
    title = models.CharField(max_length=200)
    notes = models.TextField(blank=True)
    track = models.CharField(max_length=8, choices=TaskTrack.choices, default=TaskTrack.BOTH)
    stage = models.CharField(max_length=16, choices=TaskStage.choices, default=TaskStage.PRE_EVENT)
    kind = models.CharField(max_length=16, choices=TaskKind.choices, default=TaskKind.TODO)
    origin = models.CharField(max_length=16, validators=[validate_origin], default=ORIGIN_COUPLE)
    # Ключът на реда в готовия набор (или в образеца на модула); празен — писан на ръка.
    template_key = models.CharField(max_length=64, blank=True)
    # Вид фирма, до който води задачата.
    category = models.CharField(max_length=32, blank=True, validators=[validate_category])

    due_date = models.DateField(null=True, blank=True)
    # Срок, пипан на ръка, не се мести при смяна на датата на сватбата.
    date_is_manual = models.BooleanField(default=False)
    # Срокът е сметнат от сватба, за която е известен само месецът.
    date_is_approximate = models.BooleanField(default=False)

    status = models.CharField(max_length=8, choices=TaskStatus.choices, default=TaskStatus.TODO)
    # Скрит ред вижда само човекът, чийто е личният списък (privacy.visible_to).
    is_private = models.BooleanField(default=False)

    # Кой върши задачата — човек от списъка на сватбата; не дава никакъв достъп.
    person = models.ForeignKey(
        "guests.Guest", null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks"
    )
    business = models.ForeignKey(
        Business, null=True, blank=True, on_delete=models.SET_NULL, related_name="wedding_tasks"
    )
    # Уговорена фирма извън платформата — вместо `business`, не заедно с нея.
    outside_firm = models.ForeignKey(
        OutsideFirm, null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks"
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        # Първо отворените, после по срок (без срок — накрая) и по номер. Мястото
        # на редовете без срок е казано изрично: двете бази ги слагат различно.
        ordering = [
            Case(When(status__in=CLOSED_STATUSES, then=Value(1)), default=Value(0)),
            F("due_date").asc(nulls_last=True),
            "id",
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["wedding", "origin", "template_key"],
                condition=~Q(template_key=""),
                name="one_task_per_template_key",
            ),
        ]

    @property
    def done(self) -> bool:
        return self.status == TaskStatus.DONE

    def clean(self):
        if self.person_id and self.person.wedding_id != self.wedding_id:
            raise ValidationError({"person": _("This person is not part of the wedding.")})
        if self.outside_firm_id and self.outside_firm.wedding_id != self.wedding_id:
            raise ValidationError(
                {"outside_firm": _("This business is not part of the wedding.")}
            )
        if self.is_private and self.track not in PERSONAL_TRACKS:
            raise ValidationError({"is_private": _("A shared task cannot be private.")})

    def save(self, *args, **kwargs):
        """Кога е свършена задачата следва състоянието ѝ, откъдето и да идва промяната.

        Редът ѝ в сметката следва името ѝ и дали тя е скрита.
        """
        if self.status != TaskStatus.DONE:
            self.completed_at = self.completed_by = None
        elif self.completed_at is None:
            self.completed_at = timezone.now()
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "status" in update_fields:
            kwargs["update_fields"] = {*update_fields, "completed_at", "completed_by"}
        line_may_change = not self._state.adding and (
            update_fields is None or bool({"is_private", "track", "title"} & set(update_fields))
        )
        with transaction.atomic():
            super().save(*args, **kwargs)
            if line_may_change:
                # Внася се тук, защото budget/models.py внася този файл.
                from apps.budget.services import sync_task_line

                sync_task_line(self)

    def __str__(self):
        return self.title


class ReadySet(models.TextChoices):
    BRIDE = "bride", pgettext_lazy("task", "Bride")
    GROOM = "groom", pgettext_lazy("task", "Groom")
    COMMON = "common", pgettext_lazy("task", "Common")


class TemplateCondition(models.TextChoices):
    """Кога ред от готовия набор важи за сватбата."""

    ALWAYS = "always", pgettext_lazy("task", "Always")
    CHURCH = "church", pgettext_lazy("task", "Church wedding")
    OFFSITE = "offsite", pgettext_lazy("task", "Ceremony away from the registry office")
    HAS_BRIDESMAIDS = "has_bridesmaids", pgettext_lazy("task", "With bridesmaids")
    RENTED_DRESS = "rented_dress", pgettext_lazy("task", "Rented dress")
    RENTED_SUIT = "rented_suit", pgettext_lazy("task", "Rented suit")


class TaskTemplate(models.Model):
    """Ред от готов набор на екипа: коя задача, за кого и колко дни спрямо сватбата.

    Началните редове за България са в ready_set_data.py и влизат с миграция.
    """

    country = models.CharField(max_length=2, validators=[validate_country], default=default_country)
    set_code = models.CharField(max_length=8, choices=ReadySet.choices)
    track = models.CharField(max_length=8, choices=TaskTrack.choices)
    stage = models.CharField(max_length=16, choices=TaskStage.choices, default=TaskStage.PRE_EVENT)
    kind = models.CharField(max_length=16, choices=TaskKind.choices, default=TaskKind.TODO)
    key = models.CharField(max_length=64)
    # Текстът, какъвто го вижда двойката — на езика на държавата, не минава през gettext.
    title = models.CharField(max_length=200)
    category = models.CharField(max_length=32, blank=True, validators=[validate_category])
    # Срокът: толкова дни преди или след сватбата (едно от двете е нула).
    days_before = models.PositiveSmallIntegerField(default=0)
    days_after = models.PositiveSmallIntegerField(default=0)
    condition = models.CharField(
        max_length=16, choices=TemplateCondition.choices, default=TemplateCondition.ALWAYS
    )
    default_private = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["country", "set_code", "order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["country", "key"], name="one_template_key_per_country"),
            models.CheckConstraint(
                condition=Q(days_before=0) | Q(days_after=0), name="template_before_or_after"
            ),
        ]

    def __str__(self):
        return self.title


class RemovedTaskKey(models.Model):
    """Ред от готов набор, който двойката е изтрила: не се добавя отново."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="removed_task_keys")
    origin = models.CharField(max_length=16, validators=[validate_origin])
    template_key = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["wedding", "origin", "template_key"], name="one_removed_task_key"
            ),
        ]

    def __str__(self):
        return f"{self.template_key} @ {self.wedding_id}"


class EventKind(models.TextChoices):
    """Каква част от деня е."""

    PICKUP = "pickup", pgettext_lazy("programme", "Picking up the bride")
    CIVIL = "civil", pgettext_lazy("programme", "Civil ceremony")
    CHURCH = "church", pgettext_lazy("programme", "Church ceremony")
    OFFSITE = "offsite", pgettext_lazy("programme", "Ceremony away from the registry office")
    PHOTOS = "photos", pgettext_lazy("programme", "Photos")
    VENUE = "venue", pgettext_lazy("programme", "Restaurant")
    OTHER = "other", pgettext_lazy("programme", "Other")


class WeddingEvent(TimeStamped):
    """Голяма точка на деня (ритуал, църква, ресторант) — с ден, час и място."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="events")
    kind = models.CharField(max_length=8, choices=EventKind.choices)
    # Празен — в деня на сватбата, и при смяна на датата ѝ остава в него.
    event_date = models.DateField(null=True, blank=True)
    event_time = models.TimeField(null=True, blank=True)
    place_name = models.CharField(max_length=160, blank=True)
    address = models.CharField(max_length=255, blank=True)

    class Meta:
        # Грубият ред; денят на празната дата и часовете след полунощ ги
        # нарежда programme.ordered_events.
        ordering = [
            F("event_date").asc(nulls_last=True),
            F("event_time").asc(nulls_last=True),
            "id",
        ]

    def __str__(self):
        return f"{self.get_kind_display()} @ {self.wedding_id}"


class HiddenFrom(models.TextChoices):
    """От кого от двамата е скрит ред от програмата („изненада“)."""

    BRIDE = "bride", pgettext_lazy("task", "Bride")
    GROOM = "groom", pgettext_lazy("task", "Groom")


# Най-дългият ред от програмата: едно денонощие.
MAX_BLOCK_MINUTES = 24 * 60


class ScenarioBlock(TimeStamped):
    """Един ред от програмата в една част на деня.

    Водещият е най-много един от трите: свободен текст (`lead_name`), фирма от
    платформата (`lead_business`) или вписана на ръка (`lead_outside_firm`).
    Кой какво вижда от скрит ред, решава privacy.surprise_hidden.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="scenario_blocks")
    event = models.ForeignKey(WeddingEvent, on_delete=models.CASCADE, related_name="blocks")
    title = models.CharField(max_length=200)
    planned_start = models.TimeField()
    duration_min = models.PositiveSmallIntegerField(
        default=0, validators=[MaxValueValidator(MAX_BLOCK_MINUTES)]
    )
    # Подрежда редовете с един и същ начален час.
    order = models.PositiveIntegerField(default=0)
    # Закован час: местенето (programme.move_block) не го пипа.
    is_fixed_time = models.BooleanField(default=False)
    place_note = models.CharField(max_length=200, blank=True)
    lead_name = models.CharField(max_length=160, blank=True)
    lead_business = models.ForeignKey(
        Business, null=True, blank=True, on_delete=models.SET_NULL, related_name="scenario_blocks"
    )
    lead_outside_firm = models.ForeignKey(
        OutsideFirm,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="scenario_blocks",
    )
    # Ще се показва на гостите (днес — в листа за печат за гости).
    for_guests = models.BooleanField(default=False)
    # Празно — не е скрит от никого.
    hidden_from = models.CharField(max_length=8, choices=HiddenFrom.choices, blank=True)

    class Meta:
        # Часовете след полунощ ги мести накрая programme.block_order.
        ordering = ["planned_start", "order", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(hidden_from__in=["", *HiddenFrom.values]),
                name="block_hidden_from_a_partner",
            ),
            models.CheckConstraint(
                condition=Q(duration_min__lte=MAX_BLOCK_MINUTES), name="block_within_a_day"
            ),
            models.CheckConstraint(
                condition=(Q(lead_name="") & Q(lead_business__isnull=True))
                | (Q(lead_name="") & Q(lead_outside_firm__isnull=True))
                | (Q(lead_business__isnull=True) & Q(lead_outside_firm__isnull=True)),
                name="block_has_one_lead",
                violation_error_message=_("Choose only one who leads this."),
            ),
        ]

    def clean(self):
        if self.event_id and self.event.wedding_id != self.wedding_id:
            raise ValidationError({"event": _("This part of the day is not from the wedding.")})
        if self.lead_outside_firm_id and self.lead_outside_firm.wedding_id != self.wedding_id:
            raise ValidationError(
                {"lead_outside_firm": _("This business is not part of the wedding.")}
            )

    def __str__(self):
        return self.title


# Накрая, защото файлът внася Wedding и наборите оттук.
from .partner_models import (  # noqa: E402, F401
    InvitationState,
    PartnerInvitation,
    PartnerInvitationSend,
)
