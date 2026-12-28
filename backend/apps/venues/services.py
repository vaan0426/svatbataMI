"""Фактите за ресторанта, по които търси двойката (directory.VenueFacts).

Търсачката е в BE и не пита залите и менютата: всяка промяна в тях пресмята
реда на фирмата оттук (виж signals.py). Промяна с `queryset.update()` или
`bulk_create` не известява никого — след такава се вика `refresh_search_facts`.
"""

from django.db import transaction
from django.db.models import Max, Min, Sum
from django.utils import timezone

from apps.directory.models import Business, ServiceCategory, VenueFacts

from .models import HallLayout, Menu, MenuVariant


def confirm_allergens(menu) -> None:
    """Отметката „алергените са проверени“ (действието confirm-allergens)."""
    menu.allergens_confirmed_at = timezone.now()
    menu.save(update_fields=["allergens_confirmed_at", "updated_at"])


def computed_facts(business) -> dict:
    """Местата от-до (най-малката и най-голямата подредба) и най-ниският куверт."""
    found = {"seats_min": None, "seats_max": None, "price_per_person_from": None}
    if business.category != ServiceCategory.VENUE:
        return found
    found.update(
        # Подредба без маси няма места и не се брои.
        HallLayout.objects.filter(hall__business=business)
        .annotate(total=Sum("tables__seats"))
        .aggregate(seats_min=Min("total"), seats_max=Max("total"))
    )
    # Детското меню не влиза: цената „от“ е за възрастен гост.
    menus = Menu.objects.filter(business=business, is_active=True).exclude(variant=MenuVariant.CHILD)
    found.update(menus.aggregate(price_per_person_from=Min("price_per_person")))
    return found


def refresh_search_facts(business_id, **amenities) -> VenueFacts | None:
    """Пресмята фактите на фирмата и ги записва; `amenities` са has_garden и
    has_parking, когато собственикът ги сменя. Фирма, за която няма нищо за
    казване, остава без ред. Връща реда или None."""
    with transaction.atomic():
        # Редът на фирмата се заключва: две промени наведнъж не се разминават.
        # no_key: да не се блокира взаимно с нов ред, който сочи към фирмата.
        locked = Business.objects.select_for_update(no_key=True)
        business = locked.filter(pk=business_id).first()
        if business is None:
            return None
        facts = VenueFacts.objects.filter(business=business).first()
        facts = facts or VenueFacts(business=business)
        is_venue = business.category == ServiceCategory.VENUE
        for name, value in {**computed_facts(business), **amenities}.items():
            setattr(facts, name, value)
        if not is_venue:
            facts.has_garden = facts.has_parking = False
        if facts.seats_max is None and facts.price_per_person_from is None:
            if not (facts.has_garden or facts.has_parking):
                if facts.pk:
                    facts.delete()
                return None
        facts.save()
        return facts
