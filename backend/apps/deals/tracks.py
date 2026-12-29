"""Чия е уговорката: обща или скрита на единия от двойката.

Сделката е от един списък — общия или скрития на единия. Затова споделената
уговорка и изненадата с една и съща фирма са отделни сделки, както и изненадите
на двамата. Тук се казва само от кой списък са запитването и сделката; кой какво
вижда, решават inquiries/visibility.py и visibility.py до този файл.
"""

from django.db.models import Q

from apps.budget.services import private_of_task
from apps.inquiries.models import Inquiry


def track_of(inquiry) -> str:
    """От чий скрит списък е запитването; празно — споделено.

    `private_of` на запитването помни скритото и след изтриването на задачата.
    """
    of_the_task = private_of_task(inquiry.task) if inquiry.task else ""
    return of_the_task or inquiry.private_of


def loaded_inquiries(deal) -> list:
    """The inquiries of a deal from what is already loaded, without a query for each deal.

    Needs the versions with their offers and the recipient (views.CoupleDealViewSet).
    """
    recipients = [version.offer.recipient for version in deal.versions.all() if version.offer]
    if deal.recipient:
        recipients.append(deal.recipient)
    return [recipient.inquiry for recipient in recipients]


def tracks_of(deal, inquiries=None) -> set[str]:
    """От чии скрити списъци е сделката сега; празно — споделена.

    Скрито запитване на която и да е версия или запомненото `private_of` я прави
    скрита. Двама собственици има само ако после всеки е скрил своя задача по
    обща сделка: тогава не я вижда никой от двамата.

    `inquiries` spares the query when they are already loaded (loaded_inquiries).
    """
    if inquiries is None:
        inquiries = (
            Inquiry.objects.filter(
                Q(recipients__offers__deal_version__deal=deal) | Q(recipients__deals=deal)
            )
            .select_related("task")
            .order_by("id")
        )
    return {deal.private_of, *map(track_of, inquiries)} - {""}


def on_track(deal, track: str) -> bool:
    """Само от този списък ли е сделката (`track` е отговорът на track_of)."""
    return tracks_of(deal) == ({track} if track else set())
