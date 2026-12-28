"""Залите на ресторанта, подредбите на масите в тях и менютата."""

from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models, transaction
from django.db.models import Sum, Value
from django.utils.translation import gettext_lazy as _
from django.utils.translation import pgettext_lazy

from apps.core.allergens import clean_allergens
from apps.core.models import TimeStamped, money_field
from apps.directory.models import Business, ServiceCategory

ONLY_VENUES = {"category": ServiceCategory.VENUE}


def check_is_venue(business):
    if business.category != ServiceCategory.VENUE:
        raise ValidationError({"business": _("Only a restaurant / venue can have halls and menus.")})


class Hall(TimeStamped):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="halls", limit_choices_to=ONLY_VENUES
    )
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    rental_price = money_field(default=0)
    # Минимална консумация: ако храната излезе по-малко, плаща се тази сума.
    min_spend = money_field(null=True, blank=True)
    # Размерът на залата — рамката, в която се чертае схемата.
    width_cm = models.PositiveIntegerField(default=2000)
    length_cm = models.PositiveIntegerField(default=1500)

    class Meta:
        ordering = ["id"]

    def clean(self):
        if self.business_id:
            check_is_venue(self.business)

    def __str__(self):
        return f"{self.business}: {self.name}"


class HallLayout(TimeStamped):
    """Една подредба на масите в зала, например „кръгли маси по 10“.

    Залата може да има няколко подредби; младоженците избират една.
    """

    hall = models.ForeignKey(Hall, on_delete=models.CASCADE, related_name="layouts")
    name = models.CharField(max_length=160)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["hall", "name"], name="layout_name_once_per_hall"),
        ]

    @property
    def capacity(self) -> int:
        return self.tables.aggregate(total=Sum("seats"))["total"] or 0

    def __str__(self):
        return f"{self.hall}: {self.name}"


class TableShape(models.TextChoices):
    ROUND = "round", _("Round")
    RECTANGLE = "rect", _("Rectangular")


class HallTable(models.Model):
    layout = models.ForeignKey(HallLayout, on_delete=models.CASCADE, related_name="tables")
    label = models.CharField(max_length=20)
    shape = models.CharField(max_length=8, choices=TableShape.choices, default=TableShape.ROUND)
    seats = models.PositiveSmallIntegerField(validators=[MinValueValidator(1)])
    # Мястото на масата върху схемата, в сантиметри от горния ляв ъгъл.
    x_cm = models.PositiveIntegerField(default=0)
    y_cm = models.PositiveIntegerField(default=0)
    rotation_deg = models.SmallIntegerField(default=0)
    # Масата на младоженците. Стойността я има и в самата база (db_default):
    # докато се качва нова версия, старата още прави маси и не познава полето.
    is_head = models.BooleanField(_("head table"), default=False, db_default=False)

    class Meta:
        ordering = ["label"]
        constraints = [
            models.UniqueConstraint(fields=["layout", "label"], name="table_label_once_per_layout"),
        ]

    def __str__(self):
        return f"{self.layout} / {self.label}"


class MenuVariant(models.TextChoices):
    """Видът на менюто."""

    STANDARD = "standard", pgettext_lazy("menu kind", "Standard")
    CHILD = "child", pgettext_lazy("menu kind", "Children's")
    VEGETARIAN = "vegetarian", pgettext_lazy("menu kind", "Vegetarian")
    VEGAN = "vegan", pgettext_lazy("menu kind", "Vegan")
    FASTING = "fasting", pgettext_lazy("menu kind", "Fasting")
    OTHER = "other", pgettext_lazy("menu kind", "Other")


class MenuQuerySet(models.QuerySet):
    def offered_to_guests(self):
        """Менютата, между които гостът може да избира: действащите с отметка
        „алергените са проверени“.

        Правилото „без отметка менюто не се предлага на гости“ е ПРЕДЛОЖЕНИЕ,
        което чака „да“ от собственика.
        """
        return self.filter(is_active=True, allergens_confirmed_at__isnull=False).order_by("id")


class Menu(TimeStamped):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="menus", limit_choices_to=ONLY_VENUES
    )
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    price_per_person = money_field()
    is_active = models.BooleanField(default=True)
    # db_default, както при HallTable.is_head: старата версия още прави менюта,
    # докато се качва новата.
    variant = models.CharField(
        _("menu kind"),
        max_length=12,
        choices=MenuVariant.choices,
        default=MenuVariant.STANDARD,
        db_default=MenuVariant.STANDARD,
    )
    # Отметката на собственика „алергените на това меню са проверени“. Слага се
    # само с изрично действие; пада сама, щом се пипне ястие (signals.py).
    allergens_confirmed_at = models.DateTimeField(
        _("allergens checked on"), null=True, blank=True
    )

    objects = MenuQuerySet.as_manager()

    class Meta:
        ordering = ["id"]

    def clean(self):
        if self.business_id:
            check_is_venue(self.business)

    def __str__(self):
        return f"{self.business}: {self.name}"


class Course(models.TextChoices):
    STARTER = "starter", _("Starter")
    MAIN = "main", _("Main course")
    DESSERT = "dessert", _("Dessert")
    DRINKS = "drinks", _("Drinks")
    OTHER = "other", _("Other")


class MenuItem(models.Model):
    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name="items")
    course = models.CharField(max_length=8, choices=Course.choices, default=Course.MAIN)
    name = models.CharField(max_length=160)
    description = models.CharField(max_length=255, blank=True)
    order = models.PositiveSmallIntegerField(default=0)
    # Кодове от списъка с 14-те (apps.core.allergens), в неговия ред. Празен
    # списък: нищо не е отбелязано.
    allergens = models.JSONField(
        _("allergens"),
        default=list,
        blank=True,
        db_default=Value([], models.JSONField()),
        validators=[clean_allergens],
    )

    class Meta:
        ordering = ["order", "id"]

    def save(self, *args, **kwargs):
        # И от таблото, и от командите: само познати кодове, в реда на списъка.
        self.allergens = clean_allergens(self.allergens)
        # Ястието и падането на отметката на менюто (signals.py) — или и двете,
        # или нищо.
        with transaction.atomic():
            super().save(*args, **kwargs)

    def __str__(self):
        return self.name
