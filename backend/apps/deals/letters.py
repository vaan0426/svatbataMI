"""Писмата за сделките: „имате уговорка“, „уговорката е отменена“ и „отбелязана
сума чака потвърждение“.

В тях няма суми, причина, имена на гости или нещо за двойката: само какво е
станало и къде да се погледне. До двойката писмото стига само до този, който
вижда сделката. На примерна фирма не се пише.

Писмото за чакаща отметка не се повтаря при всяка нова: иначе една страна, като
отбелязва и връща, би засипала другата и би изхабила общата квота за писма.
"""

from django.conf import settings
from django.core.cache import cache

from apps.core import mail
from apps.core.services import get_setting
from apps.inquiries.letters import COUPLE_PAGE, FIRM_PAGE, couple_of
from apps.inquiries.models import Side
from apps.weddings.rights import Section, rights_for

from .visibility import can_see

# Най-много по едно писмо за чакаща отметка на сделка и страна в толкова минути
# (core.Setting), докато другата страна не потвърди.
MARK_LETTER_KEY, MARK_LETTER_MINUTES = "deal_mark_letter_minutes", 60


def deal_agreed(deal) -> None:
    """Приета оферта: тук се пише само на двойката.

    Фирмата получава едно писмо — за приетата оферта (inquiries/letters.py),
    което ѝ казва и че вече е сделка.
    """
    _to_the_couple("deal_new", deal)


def deal_cancelled(deal) -> None:
    """Отменена сделка: пише се на другата страна."""
    if deal.cancelled_side == Side.FIRM:
        _to_the_couple("deal_cancelled", deal)
    else:
        _to_the_firm("deal_cancelled_firm", deal)


def mark_waiting(deal, *, marked_by: str) -> None:
    """Отбелязана сума чака потвърждение: пише се на другата страна."""
    seconds = get_setting(MARK_LETTER_KEY, MARK_LETTER_MINUTES) * 60
    if not cache.add(_mark_letter(deal, marked_by), True, seconds):
        return
    if marked_by == Side.FIRM:
        _to_the_couple("deal_mark", deal)
    else:
        _to_the_firm("deal_mark_firm", deal)


def mark_answered(deal, *, marked_by: str) -> None:
    """Другата страна е потвърдила: за следваща отметка пак се пише веднага."""
    cache.delete(_mark_letter(deal, marked_by))


def _mark_letter(deal, marked_by: str) -> str:
    return f"deal_mark_letter:{deal.pk}:{marked_by}"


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
