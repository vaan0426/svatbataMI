"""Решенията на екипа за страницата на фирма: одобряване, връщане и скриване.

Всяко решение сменя състоянието, оставя ред в дневника на действията и праща
на собственика писмо с причината. Писмо, което не тръгне, не връща решението
(виж apps/core/mail.py).
"""

from dataclasses import dataclass

from django.db import transaction

from apps.core import mail
from apps.core.models import AdminAction

from .models import Business, BusinessStatus


@dataclass(frozen=True)
class Decision:
    # От кои състояния решението е позволено.
    allowed_from: frozenset[str]
    # Кодът в дневника на действията и образецът на писмото.
    action: str
    letter: str


DECISIONS = {
    BusinessStatus.APPROVED: Decision(
        frozenset(
            {
                BusinessStatus.DRAFT,
                BusinessStatus.PENDING,
                BusinessStatus.RETURNED,
                BusinessStatus.HIDDEN,
            }
        ),
        AdminAction.BUSINESS_APPROVED,
        "firm_approved",
    ),
    BusinessStatus.RETURNED: Decision(
        frozenset({BusinessStatus.PENDING, BusinessStatus.APPROVED}),
        AdminAction.BUSINESS_RETURNED,
        "firm_returned",
    ),
    BusinessStatus.HIDDEN: Decision(
        frozenset(
            {
                BusinessStatus.DRAFT,
                BusinessStatus.PENDING,
                BusinessStatus.APPROVED,
                BusinessStatus.RETURNED,
            }
        ),
        AdminAction.BUSINESS_HIDDEN,
        "firm_hidden",
    ),
}

DONE = "done"
# Фирмата вече е в това състояние.
SAME = "same"
# От сегашното ѝ състояние това решение не се взима.
REFUSED = "refused"


def decide(business_id: int, to: str, *, actor, reason: str) -> str:
    """Взима решението `to` за фирмата и връща DONE, SAME или REFUSED.

    Редът се чете със заключване: двама от екипа не пращат две писма за едно.
    """
    decision = DECISIONS[to]
    with transaction.atomic():
        business = Business.objects.select_for_update().get(pk=business_id)
        before = business.status
        if before == to:
            return SAME
        if before not in decision.allowed_from:
            return REFUSED
        business.status = to
        business.save(update_fields=["status", "updated_at"])
        AdminAction.record(
            actor=actor,
            action=decision.action,
            target=business,
            reason=reason,
            details=f"status: {before} → {to}",
        )
        _tell_the_owner(business, decision.letter, reason.strip())
    return DONE


def _tell_the_owner(business: Business, letter: str, reason: str) -> None:
    # Примерните фирми са на адрес, на който никой не чете.
    if business.is_demo:
        return
    owner = business.owner
    context = {
        "firm": business.name,
        "reason": reason,
        # „Одобрена“ не значи „видима“: писмото не обещава повече, отколкото е.
        "listed": Business.objects.approved().filter(pk=business.pk).exists(),
    }
    mail.send_later(letter, owner.email, context, language=owner.language)
