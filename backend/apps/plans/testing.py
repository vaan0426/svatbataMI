"""Помощник за пробите на всички части: бързо включване на платено."""

from django.utils import timezone

from .models import Entitlement, EntitlementStatus, Plan

# Състоянията след действащо платено: такъв запис в пробите е бил действащ.
WAS_ACTIVE = (EntitlementStatus.ENDED, EntitlementStatus.REFUNDED)


def switch_on(code: str, *, wedding=None, business=None, **extra) -> Entitlement:
    """Включва плана с този код на сватбата или на фирмата (по подразбиране — действащ).

    Със състояние „свършил“ или „върнати пари“ записът е платено, което е
    било действащо и после е спряно. Запис, който никога не е бил действащ,
    се прави с `activated_at=None`.
    """
    extra.setdefault("status", EntitlementStatus.ACTIVE)
    if extra["status"] in WAS_ACTIVE:
        extra.setdefault("activated_at", extra.get("starts_at") or timezone.now())
    return Entitlement.objects.create(
        plan=Plan.objects.get(code=code), wedding=wedding, business=business, **extra
    )
