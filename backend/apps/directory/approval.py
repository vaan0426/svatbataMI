"""Единственото място, където се сменя състоянието на страницата на фирма.

Решенията на екипа са одобряване, връщане и скриване (decide). Всяко решение
сменя състоянието, оставя ред в дневника на действията и праща на собственика
писмо с причината. Писмо, което не тръгне, не връща решението (виж
apps/core/mail.py).

Ходовете на собственика са два и двата водят само до „чака преглед“: изпращане
за одобрение (submit) и новата проверка след смяна на име, град или адрес на
одобрена страница (recheck). Фирмата не се одобрява сама. Те не оставят ред в
дневника — той е за действията на екипа — и не пращат писмо.
"""

from dataclasses import dataclass

from django.db import transaction
from django.utils import timezone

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


# Ходовете на собственика — какво е станало с изпращането.
# DONE и SAME са горните; REFUSED — одобрена страница няма какво да се праща.
# Скрита от екипа страница се връща само от екипа.
HIDDEN_BY_TEAM = "hidden_by_team"
# Нещо задължително още липсва (виж owner_page.missing_for_approval).
INCOMPLETE = "incomplete"
# От кои състояния собственикът изпраща.
SENDABLE = frozenset({BusinessStatus.DRAFT, BusinessStatus.RETURNED})


def submit(business: Business, missing: list[str]) -> str:
    """Изпраща страницата за одобрение: чернова или върната става „чака преглед“.

    `business` е заключеният ред в отворена операция към базата, а `missing` —
    какво още липсва, сметнато под същото заключване. Връща DONE, SAME (вече
    чака), REFUSED (одобрена), HIDDEN_BY_TEAM или INCOMPLETE.
    """
    if business.status == BusinessStatus.PENDING:
        return SAME
    if business.status == BusinessStatus.HIDDEN:
        return HIDDEN_BY_TEAM
    if business.status not in SENDABLE:
        return REFUSED
    if missing:
        return INCOMPLETE
    _wait_for_the_team(business)
    business.save(update_fields=["status", "submitted_at", "updated_at"])
    return DONE


def recheck(business: Business) -> bool:
    """Нова проверка след смяна на име, град или адрес.

    Само одобрена страница се връща в „чака преглед“ и излиза от търсенето;
    другите състояния не мърдат. `business` е заключеният ред в отворена
    операция; записва го викащият, заедно със самата промяна. Връща дали
    страницата е тръгнала за проверка.
    """
    if business.status != BusinessStatus.APPROVED:
        return False
    _wait_for_the_team(business)
    return True


def _wait_for_the_team(business: Business) -> None:
    business.status = BusinessStatus.PENDING
    business.submitted_at = timezone.now()


# Коя причина от дневника е за кое състояние. Само тези две: текстът им вече
# стига до собственика с писмото. Нищо друго от дневника не се показва.
SHOWN_REASONS = {
    BusinessStatus.RETURNED: AdminAction.BUSINESS_RETURNED,
    BusinessStatus.HIDDEN: AdminAction.BUSINESS_HIDDEN,
}


def last_reason(business: Business) -> AdminAction | None:
    """Решението, заради което страницата е върната или скрита — докато е такава."""
    action = SHOWN_REASONS.get(business.status)
    if action is None:
        return None
    rows = AdminAction.objects.filter(
        target_type=Business._meta.label_lower, target_id=str(business.pk), action=action
    )
    return rows.order_by("-created_at", "-id").first()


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
