"""Залите на ресторанта, подредбите на масите в тях, менютата и условията му."""

from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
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
    # Виждат ли двойките горните две суми. Решава го самият ресторант; без него на
    # страницата му пише „при запитване“ и сървърът не дава сумите на никого извън
    # фирмата. db_default, както при HallTable.is_head: докато се качва новата
    # версия, старата още прави зали и не познава полето.
    prices_public = models.BooleanField(
        _("rent and minimum spend shown to couples"), default=False, db_default=False
    )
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


class TermChoice(models.TextChoices):
    """Отговорът за нещо, което двойката иска да донесе отвън."""

    NOT_ALLOWED = "not_allowed", pgettext_lazy("venue terms", "Not allowed")
    FREE = "free", pgettext_lazy("venue terms", "Free of charge")
    FEE = "fee", pgettext_lazy("venue terms", "For a fee")
    ASK = "ask", pgettext_lazy("venue terms", "Ask us")


class CorkageUnit(models.TextChoices):
    """За какво се плаща таксата „тапа“."""

    PER_BOTTLE = "per_bottle", _("Per bottle")
    PER_GUEST = "per_guest", _("Per guest")


def term_field(label):
    """Отговор по избор от TermChoice; празно значи „не е казано“."""
    return models.CharField(label, max_length=12, choices=TermChoice.choices, blank=True)


class VenueTerms(TimeStamped):
    """Условията на ресторанта. Един ред на фирма; всяко поле може да е празно —
    „не е казано“. Измислени стойности по подразбиране няма.

    Другите модули не четат оттук, а през apps.weddings.services.venue_terms.
    Парите са във валутата на фирмата, както цените на залите и менютата.
    """

    # Полетата, в които собственикът отговаря.
    ANSWERS = (
        "own_drinks",
        "corkage_unit",
        "corkage_fee",
        "outside_cake",
        "outside_catering",
        "outside_food_fee",
        "final_count_days",
        "has_kitchen",
    )

    business = models.OneToOneField(
        Business,
        on_delete=models.CASCADE,
        related_name="venue_terms",
        limit_choices_to=ONLY_VENUES,
    )
    own_drinks = term_field(_("own drinks"))
    corkage_unit = models.CharField(
        _("corkage charged"), max_length=10, choices=CorkageUnit.choices, blank=True
    )
    corkage_fee = money_field(verbose_name=_("corkage fee"), null=True, blank=True)
    outside_cake = term_field(_("outside cake"))
    outside_catering = term_field(_("outside catering"))
    # Една такса и за тортата, и за кетъринга отвън.
    outside_food_fee = money_field(
        verbose_name=_("fee for an outside cake or catering"), null=True, blank=True
    )
    # Колко дни преди сватбата ресторантът иска крайния брой гости.
    final_count_days = models.PositiveSmallIntegerField(
        _("final guest count, days before"),
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(365)],
    )
    has_kitchen = models.BooleanField(_("own kitchen"), null=True, blank=True)

    class Meta:
        ordering = ["id"]
        verbose_name = _("venue terms")
        verbose_name_plural = _("venue terms")

    @property
    def has_answers(self) -> bool:
        """Казано ли е поне едно нещо. „Няма кухня“ (False) също е отговор."""
        return any(getattr(self, name) not in (None, "") for name in self.ANSWERS)

    def fee_errors(self) -> dict:
        """Сумите вървят точно с отговора „срещу такса“: {поле: какво не е наред}."""
        errors = {}
        if self.own_drinks == TermChoice.FEE:
            if self.corkage_fee is None:
                errors["corkage_fee"] = _("Enter the corkage fee.")
            if not self.corkage_unit:
                errors["corkage_unit"] = _(
                    "Say whether the corkage fee is per bottle or per guest."
                )
        else:
            message = _("Fill this in only when own drinks are allowed for a fee.")
            if self.corkage_fee is not None:
                errors["corkage_fee"] = message
            if self.corkage_unit:
                errors["corkage_unit"] = message
        if TermChoice.FEE in (self.outside_cake, self.outside_catering):
            if self.outside_food_fee is None:
                errors["outside_food_fee"] = _("Enter the fee for an outside cake or catering.")
        elif self.outside_food_fee is not None:
            errors["outside_food_fee"] = _(
                "Fill this in only when an outside cake or catering is allowed for a fee."
            )
        return errors

    def clean(self):
        errors = self.fee_errors()
        if self.business_id and self.business.category != ServiceCategory.VENUE:
            errors["business"] = _("Only a restaurant / venue can have terms.")
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return str(self.business)
