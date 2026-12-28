"""Писмата за сделките: „имате уговорка“ и „уговорката е отменена“.

В тях няма суми, причина, имена на гости или нещо за двойката: само какво е
станало и къде да се погледне. До двойката писмото стига само до този, който
вижда сделката. На примерна фирма не се пише.
"""

from django.conf import settings

from apps.core import mail
from apps.inquiries.letters import COUPLE_PAGE, FIRM_PAGE, couple_of
from apps.inquiries.models import Side
from apps.weddings.rights import Section, rights_for

from .visibility import can_see


def deal_agreed(deal) -> None:
    """Приета оферта: пише се и на двете страни."""
    _to_the_firm("deal_new_firm", deal)
    _to_the_couple("deal_new", deal)


def deal_cancelled(deal) -> None:
    """Отменена сделка: пише се на другата страна."""
    if deal.cancelled_side == Side.FIRM:
        _to_the_couple("deal_cancelled", deal)
    else:
        _to_the_firm("deal_cancelled_firm", deal)


def _context(deal, page: str) -> dict:
    return {"firm": deal.business.name, "url": f"{settings.FRONTEND_URL}{page}"}


def _to_the_firm(letter: str, deal) -> None:
    if deal.business.is_demo:
        return
    owner = deal.business.owner
    mail.send_later(letter, owner.email, _context(deal, FIRM_PAGE), language=owner.language)


def _to_the_couple(letter: str, deal) -> None:
    wedding = deal.wedding
    if wedding is None:
        return
    for person in couple_of(wedding):
        if rights_for(wedding, person).can(Section.INQUIRIES) and can_see(person, deal):
            mail.send_later(
                letter, person.email, _context(deal, COUPLE_PAGE), language=person.language
            )
