"""Кой от двойката вижда едно запитване — по задачата, от която е тръгнало.

Самото „скрито или споделено“ решава apps/weddings/privacy.py; тук само се
казва към коя задача сочи запитването. Дали човекът изобщо има право в раздела
„запитвания“, се пита отделно (weddings/rights.py). Фирмата вижда получените,
каквото и да крие двойката.
"""

from django.db.models import BooleanField, ExpressionWrapper, F, Q

from apps.weddings.models import Task
from apps.weddings.privacy import filter_visible

from .models import Inquiry


def visible_inquiries(user, wedding, queryset):
    """Запитванията от `queryset` (на тази сватба), които този човек вижда.

    Запитване по скрита задача е скрито цялото: с фирмите, разговорите и
    офертите си.
    """
    tasks = Task.objects.filter(wedding=wedding)
    hidden = tasks.exclude(pk__in=filter_visible(user, tasks).values("pk"))
    # `private_of` пази скритото и след изтриването на задачата.
    queryset = queryset.exclude(task__in=hidden).alias(
        track=F("private_of"),
        is_private=ExpressionWrapper(~Q(private_of=""), output_field=BooleanField()),
    )
    return filter_visible(user, queryset)


def can_see(user, inquiry: Inquiry) -> bool:
    return visible_inquiries(user, inquiry.wedding, Inquiry.objects.filter(pk=inquiry.pk)).exists()
