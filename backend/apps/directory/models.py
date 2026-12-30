"""Сватбената търсачка: градове, фирми (ресторанти, доставчици, агенции),
техните снимки, услуги и заети дати — и кои видове фирми виждат младоженците."""

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Case, Exists, F, OuterRef, Q, Value, When
from django.utils.translation import gettext_lazy as _

from apps.core.geo import bounding_box, distance_km
from apps.core.models import (
    Setting,
    TimeStamped,
    default_country,
    default_currency,
    money_field,
    validate_country,
    validate_currency,
)
from apps.core.services import module_switch_key

from .modules import MODULE_OF, categories_of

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
    """Видовете фирми. Нов вид получава и модул (modules.py), и ред в CategoryPolicy."""

    VENUE = "venue", _("Restaurant / venue")
    DECOR = "decor", _("Decoration")
    DJ = "dj", _("DJ")
    SINGER = "singer", _("Singer")
    ORCHESTRA = "orchestra", _("Orchestra")
    SINGER_ORCHESTRA = "singer_orchestra", _("Singer with orchestra")
    HOST = "host", _("Host")
    DRESS = "dress", _("Wedding dress")
    SUIT = "suit", _("Suit")
    MAKEUP_HAIR = "makeup_hair", _("Makeup and hair")
    MANICURE = "manicure", _("Manicure")
    PHOTO = "photo", _("Photographer")
    VIDEO = "video", _("Video")
    GIFTS = "gifts", _("Gifts")
    FLOWERS = "flowers", _("Flowers")
    INVITATIONS = "invitations", _("Invitations")
    AGENCY = "agency", _("Wedding agency")
    CATERING = "catering", _("Catering")
    CAKE = "cake", _("Cake and sweets")
    TRANSPORT = "transport", _("Transport")
    WINERY = "winery", _("Winery")
    DRINKS_TRADE = "drinks_trade", _("Drinks trade")
    PYRO = "pyro", _("Pyrotechnic effects")
    OTHER = "other", _("Other")


class BusinessStatus(models.TextChoices):
    """Докъде е страницата на фирмата. Младоженците виждат само одобрените.

    Състоянието се сменя от екипа (apps/directory/approval.py) — с писмена
    причина, запис в дневника и писмо до собственика.
    """

    DRAFT = "draft", _("Draft")
    PENDING = "pending", _("Waiting for approval")
    APPROVED = "approved", _("Approved")
    RETURNED = "returned", _("Returned for corrections")
    HIDDEN = "hidden", _("Hidden")


class PlaceSource(models.TextChoices):
    """Откъде е мястото на фирмата на картата. Празно — точно място няма.

    Решава го правилото в apps/directory/places.py при всеки запис; не се
    приема от човек и не влиза в публичните отговори.
    """

    ADDRESS = "address", _("Looked up from the address")
    MANUAL = "manual", _("Pin placed by hand")
    SAMPLE = "sample", _("Made-up place of a sample firm")


class BusinessQuerySet(models.QuerySet):
    def approved(self):
        """Само това, което младоженците могат да виждат.

        Одобрена фирма, във включен град, от вид, който се показва (виж
        CategoryPolicy). Видовете се проверяват в самата заявка към базата, а
        не предварително: някои адреси пазят готова заявка още от пускането.
        """
        shown = CategoryPolicy.objects.shown().values("category")
        return self.filter(
            status=BusinessStatus.APPROVED, city__is_active=True, category__in=shown
        )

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


class CategoryPolicyQuerySet(models.QuerySet):
    def shown(self):
        """Правилата на видовете, които младоженците виждат.

        Видът е отворен и модулът му не е изключен с „module_on_<съкращение>“ = 0
        в core.Setting; липсващо число значи включен модул. Вид без ред тук не
        излиза — затворен е.
        """
        switch = Case(
            *[
                When(category__in=categories_of(code), then=Value(module_switch_key(code)))
                for code in sorted(set(MODULE_OF.values()))
            ]
        )
        switched_off = Setting.objects.filter(key=OuterRef("switch"), value_int=0)
        return self.filter(is_open=True).alias(switch=switch).filter(~Exists(switched_off))


class WithdrawalRight(models.TextChoices):
    """Има ли клиентът право на отказ от поръчаното при този вид фирма."""

    NONE = "none", _("No right of withdrawal")
    APPLIES = "applies", _("Right of withdrawal applies")
    ASK_LAWYER = "ask_lawyer", _("Ask a lawyer")


class CategoryPolicy(models.Model):
    """Какво е позволено за един вид фирма. Без ред видът е затворен.

    Фирмите от затворен вид не се виждат от младоженците. Останалите полета се
    пазят отсега, но още нищо в кода не ги чете.
    """

    category = models.CharField(
        _("kind of service"), max_length=16, choices=ServiceCategory.choices, unique=True
    )
    # Сменя се само с действията в таблото — с писмена причина и със запис.
    is_open = models.BooleanField(
        _("open to couples"),
        default=False,
        help_text=_(
            "Firms of a closed kind are never shown to couples. It is changed with the "
            "actions in the list, with a written reason."
        ),
    )
    withdrawal_right = models.CharField(
        _("right of withdrawal"),
        max_length=16,
        choices=WithdrawalRight.choices,
        default=WithdrawalRight.ASK_LAWYER,
    )
    approval_checklist = models.TextField(_("approval checklist"), blank=True)
    lawyer_reply_on = models.DateField(_("lawyer's answer received on"), null=True, blank=True)

    objects = CategoryPolicyQuerySet.as_manager()

    class Meta:
        verbose_name = _("kind rule")
        verbose_name_plural = _("kind rules")
        # В реда, в който са добавени; видовете, дошли по-късно, са накрая.
        ordering = ["id"]

    def __str__(self):
        return str(self.get_category_display())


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
    # Откъде са двете числа (PlaceSource). Пише се само от правилото в save() и
    # от търсенето по адрес; стойността в базата (db_default) е за старата
    # версия, която още прави фирми, докато новата се качва.
    place_source = models.CharField(
        _("where the place comes from"),
        max_length=8,
        choices=PlaceSource.choices,
        blank=True,
        default="",
        db_default="",
        editable=False,
    )

    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    price_from = money_field(null=True, blank=True)
    price_to = money_field(null=True, blank=True)

    phone = models.CharField(max_length=32, blank=True)
    website = models.URLField(blank=True)

    # Фирмата се вижда от младоженците едва след одобрение от екипа. Нова фирма
    # чака преглед; „чернова“ е за бъдещите екрани на собственика.
    status = models.CharField(
        _("status"), max_length=10, choices=BusinessStatus.choices, default=BusinessStatus.PENDING
    )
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

    # Кога собственикът за последен път я е пратил за проверка с „Изпрати“.
    # Пише се само от apps/directory/approval.py (submit). Смяната на име, град
    # или адрес на одобрена страница чака в PageChange и не пипа тази дата.
    submitted_at = models.DateTimeField(_("sent for approval on"), null=True, blank=True)

    objects = BusinessQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "businesses"
        indexes = [
            models.Index(fields=["city", "category", "status"]),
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

    @property
    def is_approved(self) -> bool:
        """Само за четене: одобрена ли е. Дали младоженците я виждат — approved()."""
        return self.status == BusinessStatus.APPROVED

    def save(self, *args, **kwargs):
        """Записва фирмата и държи мястото ѝ на картата в крак с адреса.

        Правилото е в apps/directory/places.py. Ако трябва да се търси по
        адреса, търсенето тръгва чак след успешния край на операцията към
        базата и записът не го чака. Затова адресът, градът и мястото се
        сменят само през save(), не с queryset.update().
        """
        # places внася моделите от този файл — затова се внася тук.
        from . import places

        update_fields, look_up = places.settle_place(self, kwargs.get("update_fields"))
        if update_fields is not None:
            kwargs["update_fields"] = update_fields
        super().save(*args, **kwargs)
        if look_up:
            places.ask_after_commit(self.pk)


class VenueFacts(models.Model):
    """Каквото търсачката знае за залите и менютата на един ресторант.

    BE не пита залите сам: местата и цената ги записва тук модул „Ресторант“ при
    всяка промяна в залите и менютата (apps/venues/services.py). Градината и
    паркингът ги отбелязва собственикът. Фирма, за която няма нищо, няма ред.
    """

    business = models.OneToOneField(
        Business, on_delete=models.CASCADE, related_name="venue_facts"
    )
    # Местата в най-малката и в най-голямата подредба на масите.
    seats_min = models.PositiveIntegerField(null=True, blank=True)
    seats_max = models.PositiveIntegerField(null=True, blank=True)
    # Най-ниският куверт сред действащите менюта, във валутата на фирмата.
    price_per_person_from = money_field(null=True, blank=True)
    has_garden = models.BooleanField(default=False)
    has_parking = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "venue facts"

    def __str__(self):
        return f"{self.business}: {self.seats_min}-{self.seats_max}"


class CoverageScope(models.TextChoices):
    """Докъде работи фирмата."""

    TOWN = "town", _("Only its own town")
    TOWNS = "towns", _("Chosen towns")
    COUNTRY = "country", _("The whole country")


class BusinessCoverage(models.Model):
    """Докъде работи фирмата, както тя сама е казала. Без ред — само в своя град.

    Чете се и се записва само през coverage.py (изключение са само примерните фирми —
    _sync_coverage в apps/accounts/demo.py).
    """

    business = models.OneToOneField(Business, on_delete=models.CASCADE, related_name="coverage")
    scope = models.CharField(
        max_length=8, choices=CoverageScope.choices, default=CoverageScope.TOWN
    )
    # Само при „избрани градове“; своят град не се пише.
    towns = models.ManyToManyField(City, blank=True, related_name="+")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = _("coverage")
        verbose_name_plural = _("coverage")

    def __str__(self):
        return f"{self.business}: {self.get_scope_display()}"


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
    """Готова услуга, например „фотограф — 8 часа“: с цена или „при запитване“.

    „При запитване“ е празна цена (NULL) и празна мярка — друга отметка няма, за да
    не може услуга да е „при запитване“ и да пази цена. Където се смята или сравнява
    по цена, такава услуга не участва.
    """

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="packages")
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    # NULL — „при запитване“. Старият код (докато се качва новата версия) чете празна
    # цена без грешка и сам винаги записва цена.
    price = money_field(null=True, blank=True)
    unit = models.CharField(
        max_length=8, choices=PriceUnit.choices, default=PriceUnit.EVENT, blank=True
    )
    is_active = models.BooleanField(default=True)
    # Мястото в списъка — фирмата го мести с „По-напред“ и „По-назад“. Старите
    # редове са с 0 и пазят реда си по номер. Има стойност и в самата база
    # (db_default): докато се качва нова версия, старата още добавя услуги.
    order = models.PositiveSmallIntegerField(_("place in the list"), default=0, db_default=0)

    class Meta:
        # По мястото, а при равни — в реда, в който са добавени. Без ред
        # PostgreSQL мести променената услуга накрая на списъка.
        ordering = ["order", "id"]

    def __str__(self):
        return f"{self.business}: {self.name}"

    def save(self, *args, **kwargs):
        # Мярка има само при цена: без цена се изчиства, а с цена и без мярка е „за събитието“.
        unit = "" if self.price is None else self.unit or PriceUnit.EVENT
        if unit != self.unit:
            self.unit = unit
        fields = kwargs.get("update_fields")
        if fields is not None and {"price", "unit"} & set(fields):
            kwargs["update_fields"] = {*fields, "price", "unit"}
        super().save(*args, **kwargs)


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


class LookupOutcome(models.TextChoices):
    """Как е свършило едно търсене на място по адрес."""

    WAITING = "waiting", _("No answer yet")
    FOUND = "found", _("Place found")
    NOT_FOUND = "not_found", _("Address not found")
    REFUSED = "refused", _("Answer too rough or too far from the town")
    FAILED = "failed", _("The look-up did not succeed")


class PlaceLookup(models.Model):
    """Търсене на място по адрес — дневникът на apps/directory/places.py.

    Служи за три неща: пазените отговори (един и същ адрес не се пита втори
    път), дневната граница за една фирма и реда на чакане — `slot` е номерът на
    прозореца от време, в който тръгва заявката, и е уникален, за да не тръгнат
    две наведнъж и от различни процеси на сървъра.
    """

    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="place_lookups"
    )
    # Градът, за който е питано: фирмата може да се премести, а имената на
    # градовете не са уникални — пазеният отговор важи само за този град.
    city = models.ForeignKey(City, on_delete=models.CASCADE, related_name="+")
    # Точно каквото е питано: адресът и градът.
    query = models.CharField(max_length=400)
    # Празно — заявка не е тръгнала.
    slot = models.BigIntegerField(null=True, blank=True, unique=True)
    outcome = models.CharField(
        max_length=9, choices=LookupOutcome.choices, default=LookupOutcome.WAITING
    )
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    asked_at = models.DateTimeField(auto_now_add=True)
    # Вторият въпрос на едно търсене (краткият, places.short_query): държи само своя прозорец — не се
    # брои в дневната граница и не е пазен отговор.
    # db_default: старата версия прави редове, докато новата се качва, и не познава полето.
    repeat = models.BooleanField(default=False, db_default=False)

    class Meta:
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["query"]),
            models.Index(fields=["business", "asked_at"]),
        ]

    def __str__(self):
        return f"{self.business_id}: {self.outcome}"


class PageChangeState(models.TextChoices):
    WAITING = "waiting", _("Waiting for approval")
    RETURNED = "returned", _("Returned for corrections")


class PageChange(models.Model):
    """Ново име, град или адрес на одобрена фирма, докато екипът ги одобри.

    Business държи винаги одобреното; тук стои само новото — сменените полета
    (празно с null значи „не се сменя“) и точката за новия адрес. Чете се само
    през apps/directory/page_changes.py, а редовете се правят и решават само в
    approval.py. Всяка нова промяна прави нов ред: екипът решава по номера му и
    така не може да одобри нещо, което не е видял.
    """

    business = models.OneToOneField(
        Business,
        verbose_name=_("firm"),
        on_delete=models.CASCADE,
        related_name="page_change",
    )
    state = models.CharField(
        max_length=8, choices=PageChangeState.choices, default=PageChangeState.WAITING
    )
    name = models.CharField(_("name"), max_length=160, null=True, blank=True)
    city = models.ForeignKey(
        City,
        verbose_name=_("town"),
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    # Празен низ: адресът се маха; null: адресът не се сменя.
    address = models.CharField(_("address"), max_length=255, null=True, blank=True)
    # Точката за новия адрес или град; само заедно с тях.
    latitude = models.FloatField(null=True, blank=True, validators=LATITUDE_RANGE)
    longitude = models.FloatField(null=True, blank=True, validators=LONGITUDE_RANGE)
    # Кога е изпратена тази версия и кога — първата, която екипът още не е решил.
    sent_at = models.DateTimeField(_("sent on"))
    waiting_since = models.DateTimeField(_("waiting since"))
    replaced = models.PositiveSmallIntegerField(_("changed while waiting"), default=0)

    class Meta:
        verbose_name = _("waiting change")
        verbose_name_plural = _("waiting changes")
        ordering = ["waiting_since", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(name__isnull=False)
                | Q(city__isnull=False)
                | Q(address__isnull=False),
                name="page_change_changes_something",
            ),
        ]

    def __str__(self):
        from . import page_changes

        lines = "; ".join(page_changes.as_lines(self.business, self))
        return f"{self.business.name} — {lines}"

    @property
    def moves_place(self) -> bool:
        return self.city_id is not None or self.address is not None
