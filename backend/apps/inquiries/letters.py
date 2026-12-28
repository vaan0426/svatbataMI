"""Четирите писма за запитванията — всяко до страната, която трябва да направи нещо.

В тях няма цена, текст на съобщение или имена на двойката: само какво е
станало и къде да се погледне на сайта. Писмо, което не тръгне, не спира и не
връща действието (виж apps/core/mail.py). На примерна фирма не се пише. До
двойката писмото стига само до този, който вижда запитването (visibility.py).
"""

from django.conf import settings

from apps.core import mail
from apps.weddings.models import MemberPreset, WeddingMember

from .visibility import can_see

# Страниците на лицевата част, към които водят връзките (frontend/src/lib/routes.ts).
COUPLE_PAGE = "/moyata-svatba"
FIRM_PAGE = "/moyata-firma"


def inquiry_new(recipient) -> None:
    """До фирмата: има ново запитване."""
    _to_the_firm("inquiry_new", recipient)


def offer_decided(recipient, *, accepted: bool) -> None:
    """До фирмата: двойката е приела или отказала офертата."""
    _to_the_firm("offer_decided", recipient, accepted=accepted)


def offer_new(recipient) -> None:
    """До двойката: фирма е изпратила оферта."""
    _to_the_couple("offer_new", recipient)


def business_decision(recipient) -> None:
    """До двойката: фирма е отказала запитването."""
    _to_the_couple("business_decision", recipient)


def _context(recipient, page: str, extra: dict) -> dict:
    return {"firm": recipient.business.name, "url": f"{settings.FRONTEND_URL}{page}", **extra}


def _to_the_firm(letter: str, recipient, **extra) -> None:
    business = recipient.business
    if business.is_demo:
        return
    owner = business.owner
    mail.send_later(
        letter, owner.email, _context(recipient, FIRM_PAGE, extra), language=owner.language
    )


def couple_of(wedding) -> list:
    """Собственикът на сватбата и другият от двойката; помощниците — не."""
    partners = (
        WeddingMember.objects.filter(wedding=wedding, preset=MemberPreset.PARTNER)
        .select_related("user")
        .order_by("id")
    )
    people = {person.pk: person for person in (wedding.owner, *(row.user for row in partners))}
    return list(people.values())


def _to_the_couple(letter: str, recipient) -> None:
    context = _context(recipient, COUPLE_PAGE, {})
    for person in couple_of(recipient.inquiry.wedding):
        if can_see(person, recipient.inquiry):
            mail.send_later(letter, person.email, context, language=person.language)
