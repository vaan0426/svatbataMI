"""Кой от двойката вижда една сделка — по задачите, от чиито запитвания е тръгнала.

Самото „скрито или споделено“ решава apps/weddings/privacy.py; тук само се
казва към кои задачи сочи сделката. Дали човекът изобщо има право в раздела
„запитвания“, се пита отделно (weddings/rights.py). Фирмата вижда своите
сделки, каквото и да е скрито.
"""

from django.db.models import BooleanField, ExpressionWrapper, F, Q

from apps.weddings.models import Task
from apps.weddings.privacy import filter_visible

from .models import Deal, DealVersion


def visible_deals(user, wedding, queryset):
    """Сделките от `queryset` (на тази сватба), които този човек вижда.

    Скрита задача на която и да е версия скрива цялата сделка: картонът
    показва и по-ранните версии.
    """
    tasks = Task.objects.filter(wedding=wedding)
    hidden = tasks.exclude(pk__in=filter_visible(user, tasks).values("pk"))
    from_hidden = DealVersion.objects.filter(offer__recipient__inquiry__task__in=hidden)
    # `private_of` пази скритото и след изтриването на задачата.
    queryset = queryset.exclude(pk__in=from_hidden.values("deal_id")).alias(
        track=F("private_of"),
        is_private=ExpressionWrapper(~Q(private_of=""), output_field=BooleanField()),
    )
    return filter_visible(user, queryset)


def can_see(user, deal: Deal) -> bool:
    return visible_deals(user, deal.wedding, Deal.objects.filter(pk=deal.pk)).exists()
