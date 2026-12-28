"""Услугите на сватбата — което другите модули питат MG, вместо да се питат един друг."""

from apps.directory.models import ServiceCategory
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
