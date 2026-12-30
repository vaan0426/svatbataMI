"""Обхватът на фирмата: докъде работи извън своя град, както тя сама е казала.

Тук е цялото правило — кой пътува, кои градове са вътре, кои фирми идват в
търсения град и как се записва изборът. Редът в базата (BusinessCoverage) не се
чете и не се пише другаде — изключение са само примерните фирми
(_sync_coverage в apps/accounts/demo.py).

Своят град е винаги вътре и не се пише. Без ред фирмата работи само в него.
Това е одобреният град (Business.city): докато нов чака екипа (page_changes.py),
обхватът, търсенето и знакът „Идва от …“ вървят по досегашния.
Обхватът е казаното от фирмата: платформата не обещава, че тя ще дойде.
"""

from django.db import transaction
from django.db.models import Case, Exists, IntegerField, OuterRef, Q, Value, When
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import ValidationError

from .models import BusinessCoverage, City, CoverageScope, ServiceCategory
from .owner_page import lock_firm, refusal

# Видовете, при които хората отиват на мястото: тях не ги питаме.
FIXED_KINDS = frozenset({ServiceCategory.VENUE})


def can_travel(category: str) -> bool:
    return category not in FIXED_KINDS


def reach_of(business) -> dict | None:
    """Докъде работи фирмата: {"scope", "towns"} — градовете, своят пръв.

    None за вид, който не пътува. Изключен град го няма в отговора; „избрани
    градове“, от които не е останал нито един, са „само своя град“.
    """
    if not can_travel(business.category):
        return None
    own = business.city
    row = getattr(business, "coverage", None)
    scope = row.scope if row else CoverageScope.TOWN
    others = []
    if scope != CoverageScope.TOWN:
        towns = row.towns if scope == CoverageScope.TOWNS else City.objects
        others = list(
            towns.filter(is_active=True, country=own.country).exclude(pk=own.pk).order_by("id")
        )
        if scope == CoverageScope.TOWNS and not others:
            scope = CoverageScope.TOWN
    return {"scope": str(scope), "towns": [own, *others]}


def leaves_out(business, town: City) -> bool:
    """Останал ли е този град извън обхвата — за фирма, която току-що се е преместила от него.

    Своят град е вътре, без да е избиран, затова със смяната му старият отпада сам.
    Не — за вид, който не пътува, и за град, който и без това не може да се избере.
    """
    reach = reach_of(business)
    if reach is None or not town.is_active or town.country != business.city.country:
        return False
    return town.pk not in {inside.pk for inside in reach["towns"]}


# --- Търсенето -----------------------------------------------------------------------------


def searched_town(params: dict) -> City | None:
    """Градът, в който да се търсят и фирмите, идващи отдругаде; иначе None.

    Само когато сайтът пита за тях (visiting) и има град. С разстояние (lat, lon)
    не се пита: то се мери от мястото, където е самата фирма.
    """
    if not params.get("visiting") or "city" not in params or "lat" in params:
        return None
    return City.objects.filter(slug=params["city"], is_active=True).first()


def reaches(town: City) -> Q:
    """Фирмите от града и тези, които са казали, че идват в него."""
    said = BusinessCoverage.objects.filter(business=OuterRef("pk")).filter(
        Q(scope=CoverageScope.COUNTRY) | Q(scope=CoverageScope.TOWNS, towns=town.pk)
    )
    travels = Q(city__country=town.country) & ~Q(category__in=FIXED_KINDS) & Q(Exists(said))
    return Q(city_id=town.pk) | travels


def local_first(businesses, town: City):
    """Местните винаги преди гостуващите; после по име и номер."""
    local = Case(When(city_id=town.pk, then=Value(0)), default=Value(1), output_field=IntegerField())
    return businesses.order_by(local, "name", "id")


# --- Записът --------------------------------------------------------------------------------


def set_reach(user, business_id, *, scope: str, towns: list[str]) -> None:
    """Заменя целия избор на фирмата. towns са адресните имена на градовете.

    Самата фирма не се записва: не мени състояние, място и дата на промяна.
    """
    with transaction.atomic():
        business = lock_firm(user, business_id)
        if not can_travel(business.category):
            raise refusal(
                _("A restaurant or venue is in one place, so there is nothing to choose."),
                "coverage_fixed_place",
            )
        chosen = []
        if scope == CoverageScope.TOWNS:
            found = {
                town.slug: town
                for town in City.objects.filter(
                    slug__in=towns, is_active=True, country=business.city.country
                )
            }
            if set(towns) - set(found):
                raise ValidationError({"towns": ["coverage_town_unknown"]})
            chosen = [town for town in found.values() if town.pk != business.city_id]
            if not chosen:
                raise ValidationError({"towns": ["coverage_towns_empty"]})
        row, created = BusinessCoverage.objects.get_or_create(
            business=business, defaults={"scope": scope}
        )
        # Датата се мести и когато са сменени само градовете.
        if not created and (
            row.scope != scope
            or {town.pk for town in row.towns.all()} != {town.pk for town in chosen}
        ):
            row.scope = scope
            row.save(update_fields=["scope", "updated_at"])
        row.towns.set(chosen)
