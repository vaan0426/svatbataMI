"""Списъкът с хора: добавяне, промяна и триене на имена и семейства, и броят за сметката.

Семейство (Household) се прави и се маха само оттук: прави се заедно с първия
си човек и си отива с последния. Всеки запис е в една операция към базата със
заключена сватба — така двама, които добавят в една и съща секунда, не минават
покрай границата и не правят две еднакви семейства.

Кой има право, пита изгледът (apps/weddings/rights.py). Тук идва само
`own_side`: страната, до която е ограничен човекът (родител), или None.
Имената са лични данни на трети хора: не се записват в дневници и съобщения.
"""

from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import NotFound, ValidationError

from apps.core.exceptions import Denied
from apps.core.services import get_setting
from apps.weddings.models import Wedding

from .models import Guest, Household, RsvpStatus

# Числото в core.Setting: най-много хора в списъка на една сватба.
LIST_SIZE_KEY = "guests_per_wedding"


class GuestListFull(Denied):
    """Списъкът е пълен. Свой код: limit_reached говори за безплатния план."""

    default_code = "guest_list_full"
    default_detail = _("The guest list is full.")


def headcount(wedding, guests=None) -> int:
    """За колко души се смята сватбата — единственото място, откъдето идва числото.

    По-голямото от очаквания брой и вписаните, които не са отказали: първите
    няколко имена не бива да свалят сметката. Редовете на самите младоженци не
    са гости. `guests` са вече прочетените гости на сватбата (без двамата).
    """
    if guests is None:
        rows = Guest.objects.without_partners().filter(wedding=wedding)
        listed = rows.exclude(rsvp=RsvpStatus.NO).count()
    else:
        listed = sum(1 for guest in guests if guest.rsvp != RsvpStatus.NO)
    return max(wedding.expected_guests, listed)


def list_size() -> int | None:
    """Колко души побира списъкът; None — няма ред в настройките и значи без граница."""
    return get_setting(LIST_SIZE_KEY)


def add_people(
    wedding, names, side, *, family=None, new_family="", own_side=None
) -> list[Guest]:
    """Добавя всички имена или нито едно. `names` са вече изчистени и непразни."""
    with transaction.atomic():
        _lock(wedding)
        check_side(side, own_side)
        size = list_size()
        if size is not None:
            listed = Guest.objects.without_partners().filter(wedding=wedding).count()
            if listed + len(names) > size:
                raise GuestListFull(limit=size)
        household = _household(wedding, side, family, new_family, own_side)
        return Guest.objects.bulk_create(
            Guest(wedding=wedding, full_name=name, side=side, household=household)
            for name in names
        )


def change_person(guest, changes, *, own_side=None) -> Guest:
    """Сменя само казаното: „full_name“, „side“, „family“ (None — без) или „new_family“."""
    with transaction.atomic():
        wedding = _lock(guest.wedding)
        guest = _reread(wedding, guest, own_side)
        fields = ["updated_at"]
        if "full_name" in changes:
            guest.full_name = changes["full_name"]
            fields.append("full_name")
        if "side" in changes:
            check_side(changes["side"], own_side)
            guest.side = changes["side"]
            fields.append("side")
        new_family = changes.get("new_family", "")
        if new_family or "family" in changes:
            guest.household = _household(
                wedding, guest.side, changes.get("family"), new_family, own_side, guest
            )
            fields.append("household")
        guest.save(update_fields=fields)
        _drop_empty_households(wedding)
    return guest


def delete_person(guest, *, own_side=None) -> None:
    """Трие реда наистина; задачата, която го е сочела, остава без човек."""
    with transaction.atomic():
        wedding = _lock(guest.wedding)
        _reread(wedding, guest, own_side).delete()
        _drop_empty_households(wedding)


def check_side(side, own_side) -> None:
    """Родител вписва и мести хора само по своята страна."""
    if own_side is not None and side != own_side:
        raise ValidationError({"side": [_("You can add and change people only on your own side.")]})


def _lock(wedding) -> Wedding:
    return Wedding.objects.select_for_update().get(pk=wedding.pk)


def _reread(wedding, guest, own_side) -> Guest:
    """Редът наново, вече със заключена сватба и със същите граници като в изгледа.

    Между проверката и заключването другият може да го е изтрил или преместил на
    другата страна: тогава за този човек него го „няма“.
    """
    rows = Guest.objects.without_partners().filter(wedding=wedding)
    if own_side is not None:
        rows = rows.filter(side=own_side)
    row = rows.filter(pk=guest.pk).first()
    if row is None:
        raise NotFound()
    return row


def _household(wedding, side, family, new_family, own_side, guest=None) -> Household | None:
    """Семейството за човека: избраното, намереното по име или ново; None — без.

    Ново име, което вече носи семейство с човек от същата страна (без оглед на
    главни и малки букви), влиза в него; на другата страна се прави отделно.
    """
    households = Household.objects.filter(wedding=wedding)
    if family is not None:
        # Родител вижда (и избира) само семействата с хора от своята страна.
        if own_side is not None:
            households = households.filter(pk__in=_households_on(wedding, own_side))
        household = households.filter(pk=family).first()
        if household is None:
            raise ValidationError({"family": [_("This family is not in this wedding.")]})
        return household
    if not new_family:
        return None
    # Сравнява се тук, не в базата: двете бази не четат буквите еднакво.
    wanted = new_family.casefold()
    same_side = set(_households_on(wedding, side))
    for household in households.order_by("pk"):
        if household.pk in same_side and household.name.casefold() == wanted:
            # Човекът е сам в семейството и поправя само буквите на името му.
            if guest is not None and guest.household_id == household.pk:
                if household.name != new_family and household.people.count() == 1:
                    household.name = new_family
                    household.save(update_fields=["name", "updated_at"])
            return household
    return Household.objects.create(wedding=wedding, name=new_family)


def _households_on(wedding, side) -> list[int]:
    """Номерата на семействата с поне един човек от тази страна."""
    rows = Guest.objects.without_partners().filter(
        wedding=wedding, side=side, household__isnull=False
    )
    return list(rows.values_list("household_id", flat=True).distinct().order_by())


def _drop_empty_households(wedding) -> None:
    Household.objects.filter(wedding=wedding, people__isnull=True).delete()
