"""Залите на ресторанта, подредбите на масите в тях и менютата."""

from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Sum
from django.utils.translation import gettext_lazy as _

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


class Menu(TimeStamped):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="menus", limit_choices_to=ONLY_VENUES
    )
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    price_per_person = money_field()
    is_active = models.BooleanField(default=True)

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

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return self.name
