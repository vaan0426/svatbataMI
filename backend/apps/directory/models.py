"""Сватбената търсачка: градове, фирми (ресторанти, доставчици, агенции),
техните снимки, услуги и заети дати."""

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.geo import bounding_box, distance_km
from apps.core.models import (
    TimeStamped,
    default_country,
    default_currency,
    money_field,
    validate_country,
    validate_currency,
)

LATITUDE_RANGE = [MinValueValidator(-90), MaxValueValidator(90)]
LONGITUDE_RANGE = [MinValueValidator(-180), MaxValueValidator(180)]


class City(models.Model):
    """Град, в който платформата работи. Нов град се пуска от администратора."""

    country = models.CharField(max_length=2, validators=[validate_country], default=default_country)
    slug = models.SlugField(unique=True)
    name = models.CharField(max_length=120)
    name_en = models.CharField(max_length=120, blank=True)
    # Центърът на града — оттам тръгва картата.
    latitude = models.FloatField(validators=LATITUDE_RANGE)
    longitude = models.FloatField(validators=LONGITUDE_RANGE)
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = "cities"
        ordering = ["name"]

    def __str__(self):
        return self.name


class ServiceCategory(models.TextChoices):
    VENUE = "venue", _("Restaurant / venue")
    DECOR = "decor", _("Decoration")
    MUSIC = "music", _("DJ and music")
    DRESS = "dress", _("Wedding dress")
    SUIT = "suit", _("Suit")
    PHOTO = "photo", _("Photographer")
    VIDEO = "video", _("Video")
    GIFTS = "gifts", _("Gifts")
    INVITATIONS = "invitations", _("Invitations")
    AGENCY = "agency", _("Wedding agency")
    OTHER = "other", _("Other")


class BusinessQuerySet(models.QuerySet):
    def approved(self):
        """Само това, което младоженците могат да виждат."""
        return self.filter(is_approved=True, city__is_active=True)

    def managed_by(self, user):
        """Фирмите, които този човек управлява — и още неодобрените.

        Засега това е собственикът; когато фирмите получат екип, сменя се
        само тук. Достъпът до сватба (WeddingMember) не дава нищо във фирма.
        """
        if user is None or not user.is_authenticated:
            return self.none()
        return self.filter(owner=user)

    def free_on(self, day):
        return self.exclude(busy_dates__date=day)

    def near(self, lat: float, lon: float, radius_km: float) -> list["Business"]:
        """Фирмите в кръг около точка, наредени от най-близката.

        Базата отсява бързо по правоъгълник, точното разстояние се смята тук.
        Всяка върната фирма носи `distance_km`.
        """
        min_lat, max_lat, min_lon, max_lon = bounding_box(lat, lon, radius_km)
        in_box = self.filter(
            latitude__range=(min_lat, max_lat), longitude__range=(min_lon, max_lon)
        )
        found = []
        for business in in_box:
            business.distance_km = distance_km(lat, lon, business.latitude, business.longitude)
            if business.distance_km <= radius_km:
                found.append(business)
        found.sort(key=lambda business: (business.distance_km, business.pk))
        return found


class Business(TimeStamped):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="businesses"
    )
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)

    city = models.ForeignKey(City, on_delete=models.PROTECT, related_name="businesses")
    address = models.CharField(max_length=255, blank=True)
    # Точното място на картата. Без него фирмата се намира само по град.
    latitude = models.FloatField(null=True, blank=True, validators=LATITUDE_RANGE)
    longitude = models.FloatField(null=True, blank=True, validators=LONGITUDE_RANGE)

    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    price_from = money_field(null=True, blank=True)
    price_to = money_field(null=True, blank=True)

    phone = models.CharField(max_length=32, blank=True)
    website = models.URLField(blank=True)

    # Фирмата се вижда от младоженците едва след одобрение от администратор.
    is_approved = models.BooleanField(default=False)
    # Примерна фирма от пробните данни (командата seed_demo), не истинска. Сайтът
    # я показва със знак „Примерна фирма“. Слага се само от seed_demo. Има
    # стойност и в самата база (db_default): докато се качва нова версия,
    # старата още прави фирми и не познава полето.
    is_demo = models.BooleanField(
        _("demo"),
        default=False,
        db_default=False,
        help_text=_("A sample business for showing the platform, not a real one."),
    )

    objects = BusinessQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "businesses"
        indexes = [
            models.Index(fields=["city", "category", "is_approved"]),
            models.Index(fields=["latitude", "longitude"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(price_from__isnull=True)
                | Q(price_to__isnull=True)
                | Q(price_from__lte=F("price_to")),
                name="business_price_from_not_above_price_to",
            ),
        ]

    def __str__(self):
        return self.name


class BusinessPhoto(models.Model):
    """Снимка на фирмата. Самият файл стои в хранилище за снимки; тук е адресът му."""

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="photos")
    image_url = models.URLField(max_length=500)
    caption = models.CharField(max_length=160, blank=True)
    # Първата по ред е заглавната снимка в резултатите от търсенето.
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]

    def __str__(self):
        return f"{self.business}: {self.caption or self.image_url}"


class PriceUnit(models.TextChoices):
    EVENT = "event", _("per event")
    HOUR = "hour", _("per hour")
    PERSON = "person", _("per person")
    ITEM = "item", _("per item")


class ServicePackage(TimeStamped):
    """Готова услуга с цена, например „фотограф — 8 часа“."""

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="packages")
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    price = money_field()
    unit = models.CharField(max_length=8, choices=PriceUnit.choices, default=PriceUnit.EVENT)
    is_active = models.BooleanField(default=True)

    class Meta:
        # В реда, в който са добавени. Без ред PostgreSQL мести променената
        # услуга накрая на списъка.
        ordering = ["id"]

    def __str__(self):
        return f"{self.business}: {self.name}"


class BusyDate(models.Model):
    """Ден, в който фирмата е заета — за да не идват запитвания за него."""

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="busy_dates")
    date = models.DateField()
    note = models.CharField(max_length=160, blank=True)

    class Meta:
        ordering = ["date"]
        constraints = [
            models.UniqueConstraint(fields=["business", "date"], name="one_busy_mark_per_day"),
        ]

    def __str__(self):
        return f"{self.business}: {self.date}"
