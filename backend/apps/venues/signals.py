"""Каквото следва само от промените — и от адресите, и от таблото:
фактите за търсачката следват залите и менютата, а отметката „алергените са
проверени“ пада, щом се пипне ястие.

Промяна с `queryset.update()` или `bulk_create` не известява никого.
"""

from django.db.models import QuerySet
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from apps.directory.models import Business

from .models import Hall, HallLayout, HallTable, Menu, MenuItem
from .services import refresh_search_facts

# Смяната на кое от тези на едно ястие сваля отметката. Редът и частта от
# менюто (order, course) не са за алергените.
CHECKED_IN_A_DISH = ("menu_id", "name", "description", "allergens")

# Откъде всеки модел стига до фирмата си.
BUSINESS_PATH = {
    Hall: "business_id",
    HallLayout: "hall__business_id",
    HallTable: "layout__hall__business_id",
    Menu: "business_id",
}


def business_of(sender, pk):
    return sender.objects.filter(pk=pk).values_list(BUSINESS_PATH[sender], flat=True).first()


def remember_business(sender, instance, raw, **kwargs):
    # Редът може да се премести в друга фирма (от таблото): тогава се смятат и двете.
    instance._business_before = None
    if instance.pk and not raw:
        instance._business_before = business_of(sender, instance.pk)


def refresh_after_save(sender, instance, raw, **kwargs):
    if raw:
        return
    for business_id in {instance._business_before, business_of(sender, instance.pk)} - {None}:
        refresh_search_facts(business_id)


def refresh_after_delete(sender, instance, origin=None, **kwargs):
    # Само за изтритото направо. Редовете, които падат заедно с горния (залата
    # или фирмата), не смятат: залата го прави накрая, когато всичко под нея го
    # няма, а за изтрита фирма не бива да се записва нов ред.
    if origin is not None:
        started = origin.model if isinstance(origin, QuerySet) else type(origin)
        if started is not sender:
            return
    if sender is HallTable:
        business_id = business_of(HallLayout, instance.layout_id)
    elif sender is HallLayout:
        business_id = business_of(Hall, instance.hall_id)
    else:
        business_id = instance.business_id
    if business_id is not None:
        refresh_search_facts(business_id)


for model in BUSINESS_PATH:
    pre_save.connect(remember_business, sender=model)
    post_save.connect(refresh_after_save, sender=model)
    post_delete.connect(refresh_after_delete, sender=model)


def drop_confirmation(*menu_ids):
    # Нарочно без условие „само ако има отметка“: на PostgreSQL още незаписаното
    # потвърждаване не се вижда, такъв запис подминава реда и отметката остава.
    # Без условието той чака потвърждаването и чак тогава я маха.
    Menu.objects.filter(pk__in=menu_ids).update(allergens_confirmed_at=None)


@receiver(pre_save, sender=MenuItem)
def remember_dish(sender, instance, raw, **kwargs):
    instance._dish_before = None
    if instance.pk and not raw:
        rows = sender.objects.filter(pk=instance.pk)
        instance._dish_before = rows.values(*CHECKED_IN_A_DISH).first()


@receiver(post_save, sender=MenuItem)
def drop_confirmation_after_save(sender, instance, raw, **kwargs):
    if raw:
        return
    before = instance._dish_before
    if before is None:
        drop_confirmation(instance.menu_id)
    elif any(before[name] != getattr(instance, name) for name in CHECKED_IN_A_DISH):
        # Ястие, преместено в друго меню (от таблото), пипа и двете.
        drop_confirmation(before["menu_id"], instance.menu_id)


@receiver(post_delete, sender=MenuItem)
def drop_confirmation_after_delete(sender, instance, **kwargs):
    drop_confirmation(instance.menu_id)


@receiver(post_save, sender=Business)
def refresh_after_kind_change(sender, instance, created, raw, update_fields=None, **kwargs):
    """Фирма, сменила вида си от таблото, не остава в търсенето по зали."""
    if created or raw or (update_fields is not None and "category" not in update_fields):
        return
    refresh_search_facts(instance.pk)
