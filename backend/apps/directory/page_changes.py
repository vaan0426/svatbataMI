"""Ново име, град или адрес на одобрена фирма: четене и смятане, без запис.

Business държи одобреното, а новото чака в PageChange. Всичко, което пита
„какво чака“, „какво се различава“ и „кое отива направо на страницата“, минава
оттук. Редовете се правят и решават само в approval.py.
"""

from dataclasses import dataclass

from django.utils.translation import gettext as _

from . import places
from .models import Business, BusinessStatus, City, PageChange, PageChangeState

# Смяната на кое от тези на одобрена фирма чака екипа: по тях двойките я познават
# и я намират. Преместената точка не е тук: тя показва къде е вече провереният адрес.
CHECKED = ("name", "city", "address")


def _words(text: str) -> str:
    return " ".join(text.split())


def _differs(before, after) -> bool:
    """Наистина ли е друга стойност — разлика само в интервалите не е."""
    if isinstance(after, str):
        return _words(before) != _words(after)
    return before != after


def changed_fields(business: Business, change: PageChange) -> list[str]:
    """Кои от CHECKED в реда още се различават от страницата. Без заявки към базата."""
    fields = []
    if change.name is not None and _differs(business.name, change.name):
        fields.append("name")
    if change.city_id is not None and change.city_id != business.city_id:
        fields.append("city")
    if change.address is not None and _differs(business.address, change.address):
        fields.append("address")
    return fields


def to_decide():
    """Редовете, по които екипът има какво да реши — за списъка и брояча в таблото.

    Без тези, в които нищо вече не се различава от страницата (виж change_of). Записът
    от таблото ги маха (approval.drop_settled_change); тук е за останалите отпреди.
    """
    waiting = PageChange.objects.filter(
        state=PageChangeState.WAITING, business__status=BusinessStatus.APPROVED
    )
    differ = [
        row.pk
        for row in waiting.select_related("business")
        if changed_fields(row.business, row)
    ]
    return waiting.filter(pk__in=differ)


def moves_place(business: Business, change: PageChange) -> bool:
    """Чакат ли още нов град или адрес — тогава точката на реда е за тях.

    Не — когато екипът вече е вписал същите от таблото.
    """
    fields = changed_fields(business, change)
    return "city" in fields or "address" in fields


def row_of(business: Business) -> PageChange | None:
    return PageChange.objects.select_related("city").filter(business_id=business.pk).first()


def change_of(business: Business) -> PageChange | None:
    """Чакащата или върнатата промяна на одобрена фирма.

    None — фирмата не е одобрена, няма ред или нищо в него вече не се различава
    (екипът е вписал същото от таблото).
    """
    if business.status != BusinessStatus.APPROVED:
        return None
    change = row_of(business)
    if change is None or not changed_fields(business, change):
        return None
    return change


def waiting_for(business: Business) -> PageChange | None:
    change = change_of(business)
    if change is None or change.state != PageChangeState.WAITING:
        return None
    return change


@dataclass(frozen=True)
class Wanted:
    """Какво иска фирмата: страницата с чакащото върху нея."""

    name: str
    city: City
    address: str
    latitude: float | None
    longitude: float | None
    moves_place: bool


def wanted(business: Business, change: PageChange | None) -> Wanted:
    if change is None:
        return Wanted(
            business.name,
            business.city,
            business.address,
            business.latitude,
            business.longitude,
            False,
        )
    # Точката за нов адрес или град е тази от реда (може и да няма).
    moves = moves_place(business, change)
    pin = change if moves else business
    return Wanted(
        business.name if change.name is None else change.name,
        business.city if change.city_id is None else change.city,
        business.address if change.address is None else change.address,
        pin.latitude,
        pin.longitude,
        moves,
    )


def pin_touched(business: Business, now: Wanted, latitude, longitude) -> bool:
    """Преместил ли е човекът точката.

    Не — когато е тази, която формата му е показала, или тази на страницата
    (отворена отдавна форма).
    """
    if places.pin_unmoved(now, latitude, longitude):
        return False
    if latitude is not None and longitude is not None:
        return not places.pin_unmoved(business, latitude, longitude)
    return True


@dataclass(frozen=True)
class Plan:
    # Отива на страницата веднага.
    direct: dict
    # Чака екипа: само различаващите се от страницата полета от CHECKED.
    values: dict
    # Точката, която чака заедно с новия адрес или град, или None.
    pin: tuple[float, float] | None


def plan(business: Business, waiting: PageChange | None, changes: dict) -> Plan:
    """Дели изпратените от собственика полета на тези за веднага и тези, които чакат.

    `business` е одобрената фирма, `waiting` — чакащият ѝ ред, ако има.
    """
    now = wanted(business, waiting)
    direct, values = {}, {}
    for name in CHECKED:
        live = getattr(business, name)
        asked = changes.get(name, getattr(now, name))
        if _differs(live, asked):
            values[name] = asked
        elif name in changes and changes[name] != live:
            direct[name] = changes[name]
    for name, value in changes.items():
        if name not in (*CHECKED, "latitude", "longitude") and getattr(business, name) != value:
            direct[name] = value

    moves = "city" in values or "address" in values
    pin = None
    sent = "latitude" in changes and "longitude" in changes
    if sent and pin_touched(business, now, changes["latitude"], changes["longitude"]):
        latitude, longitude = changes["latitude"], changes["longitude"]
        if not moves:
            direct.update(latitude=latitude, longitude=longitude)
        elif latitude is not None and longitude is not None:
            pin = (latitude, longitude)
    elif (
        moves
        and waiting is not None
        and waiting.moves_place
        and waiting.latitude is not None
        and not _differs(now.city, values.get("city", business.city))
        and not _differs(now.address, values.get("address", business.address))
    ):
        # Точката от реда върви само със същия адрес и град.
        pin = (waiting.latitude, waiting.longitude)
    return Plan(direct, values, pin)


def same_change(business: Business, change: PageChange, values: dict, pin) -> bool:
    """Точно това ли вече чака.

    Гледа се само каквото още се различава от страницата: вписаното междувременно
    от екипа не прави следващия запис на собственика нова промяна.
    """
    held = {name: getattr(change, name) for name in changed_fields(business, change)}
    if held.keys() != values.keys():
        return False
    if any(_differs(held[name], values[name]) for name in held):
        return False
    held_pin = None
    if moves_place(business, change) and change.latitude is not None:
        held_pin = (change.latitude, change.longitude)
    return held_pin == pin


def differences(business: Business, change: PageChange) -> list[tuple[str, str, str]]:
    """(поле, сега на страницата, ново) за всяко различаващо се поле."""
    rows = []
    for name in changed_fields(business, change):
        before, after = getattr(business, name), getattr(change, name)
        if name == "city":
            before, after = before.name, after.name
        rows.append((name, before, after))
    return rows


def field_label(name: str) -> str:
    return {"name": _("name"), "city": _("town"), "address": _("address")}[name]


def as_lines(business: Business, change: PageChange) -> list[str]:
    """Редовете „какво: от → на“ за таблото."""
    return [
        f"{field_label(name)}: {before or _('(empty)')} → {after or _('(empty)')}"
        for name, before, after in differences(business, change)
    ]


def log_details(business: Business, change: PageChange) -> str:
    """За дневника на екипа. От адреса — само че е сменян: дневникът не се трие,
    а отказан адрес, който никога не е бил публичен, може да е нечий дом."""
    parts = []
    for name, before, after in differences(business, change):
        if name == "address":
            parts.append("address")
        else:
            label = "town" if name == "city" else name
            parts.append(f"{label}: {before} → {after}")
    return "; ".join(parts)


def place_reason(business: Business, change: PageChange) -> str:
    """Ще даде ли новият адрес точно място: "no_number" или празно."""
    now = wanted(business, change)
    if not now.moves_place:
        return ""
    unsaved = Business(city=now.city, address=now.address, is_demo=business.is_demo)
    return places.place_state(unsaved)["reason"]
