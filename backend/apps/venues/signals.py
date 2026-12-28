"""Фактите за търсачката следват залите и менютата — и от адресите, и от таблото."""

from django.db.models import QuerySet
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from apps.directory.models import Business

from .models import Hall, HallLayout, HallTable, Menu
from .services import refresh_search_facts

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


@receiver(post_save, sender=Business)
def refresh_after_kind_change(sender, instance, created, raw, update_fields=None, **kwargs):
    """Фирма, сменила вида си от таблото, не остава в търсенето по зали."""
    if created or raw or (update_fields is not None and "category" not in update_fields):
        return
    refresh_search_facts(instance.pk)
