"""Услугите на сватбата — което другите модули питат MG, вместо да се питат един друг."""

from decimal import Decimal

from apps.directory.models import ServiceCategory
from apps.guests.services import headcount
from apps.venues.models import VenueTerms


def venue_terms(wedding) -> VenueTerms | None:
    """Условията на ресторанта, избран за тази сватба. Само за четене.

    None — сватбата няма ресторант или той не е казал нищо. Модулите на фирмите
    и на церемониите четат условията само оттук. Дали питащият има право да вижда
    сватбата, се проверява преди това, от него.
    """
    if wedding.venue_id is None:
        return None
    terms = VenueTerms.objects.filter(
        business_id=wedding.venue_id, business__category=ServiceCategory.VENUE
    ).first()
    return terms if terms is not None and terms.has_answers else None


def guest_range(wedding) -> tuple[int | None, int]:
    """Гостите „от – до“. Без двамата от двойката.

    Горното число е онова, по което се смята (guests.services.headcount: по-голямото от
    очаквания брой и вписаните, които не са отказали) — всяко ново смятане го взима оттук,
    за да не излизат две различни суми за храната. 0 — не е казано; долното е None без „от“.
    """
    return wedding.guests_from, headcount(wedding)


def budget_range(wedding) -> tuple[Decimal | None, Decimal | None]:
    """Бюджетът „от – до“; None — не е казано. Само за двамата: питащият го проверява преди това."""
    return wedding.budget_from, wedding.budget_total


def wedding_point(wedding) -> tuple[float, float, str] | None:
    """Мястото на сватбата за разстояния: (ширина, дължина, откъде е).

    По ред: избраният ресторант с отбелязано място („venue“), точката на сватбата („wedding“),
    центърът на града („city“). None — нищо от тях.
    """
    for source, place in (("venue", wedding.venue), ("wedding", wedding), ("city", wedding.city)):
        if place is not None and place.latitude is not None and place.longitude is not None:
            return place.latitude, place.longitude, source
    return None
