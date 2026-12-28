"""Програмата на деня: редът ѝ, припокриванията, местенето и листът за печат.

    viewer = Viewer.of(wedding, user, rights)
    day_view(viewer)                  # всички части с редовете им, по часове
    print_view(viewer, guests=False)  # същото, готово за печат
    move_block(block, …)              # мести само този ред

Кой какво вижда от скрит ред, решава privacy.surprise_hidden; кой вижда
вписаните фирми — outside_firms.visible_firms.

Часовете преди 05:00 са след полунощ на същата вечер: заря в 00:30 стои след
вечерята в 19:00, а не преди прическата.
"""

from dataclasses import dataclass
from datetime import date, time

from django.db import transaction
from django.db.models import Max
from django.utils.translation import gettext

from apps.directory.models import Business

from .models import ScenarioBlock, Wedding, WeddingEvent
from .outside_firms import visible_firms
from .privacy import surprise_hidden, track_of

DAY_MINUTES = 24 * 60
# В колко минути след полунощ започва „денят“ на програмата.
DAY_STARTS = 5 * 60

# Какво върви в листа за гости. Само изброеното: ново поле на реда не стига до
# гостите само̀.
GUEST_FIELDS = ("title", "planned_start", "ends_at", "duration_min", "place_note")
PRINT_FIELDS = (*GUEST_FIELDS, "lead", "is_surprise")


def offset(value: time) -> int:
    """Колко минути след началото на деня е този час."""
    return (value.hour * 60 + value.minute - DAY_STARTS) % DAY_MINUTES


def time_at(minutes: int) -> time:
    """Обратното на offset; минава и през полунощ."""
    total = (minutes + DAY_STARTS) % DAY_MINUTES
    return time(total // 60, total % 60)


def block_order(block):
    return (offset(block.planned_start), block.order, block.pk)


def known_date(wedding) -> date | None:
    """Денят на сватбата, ако е известен точно, а не само месецът."""
    return None if wedding.date_month_only else wedding.date


def event_day(event, wedding) -> date | None:
    return event.event_date or known_date(wedding)


def ordered_events(wedding, *, for_guests=False) -> list:
    """Частите на деня по ден и час; всяка носи редовете си в `ordered_blocks`.

    Част без свой час застава по часа на първия си ред, а без редове — накрая
    на деня. С `for_guests` остават само редовете за гостите, които не са скрити
    от никого, и частите с такъв ред; мястото на частта се смята по тях.
    """

    def order(event):
        day = event.event_date or wedding.date or date.max
        if event.event_time is not None:
            start = offset(event.event_time)
        elif event.ordered_blocks:
            start = offset(event.ordered_blocks[0].planned_start)
        else:
            start = DAY_MINUTES
        return (day, start, event.pk)

    events = list(WeddingEvent.objects.filter(wedding=wedding))
    blocks = ScenarioBlock.objects.filter(wedding=wedding).select_related(
        "lead_business", "lead_outside_firm"
    )
    if for_guests:
        blocks = blocks.filter(for_guests=True, hidden_from="")
    by_event = {}
    for block in blocks:
        by_event.setdefault(block.event_id, []).append(block)
    for event in events:
        event.ordered_blocks = sorted(by_event.get(event.pk, []), key=block_order)
    if for_guests:
        events = [event for event in events if event.ordered_blocks]
    return sorted(events, key=order)


def overlaps(blocks) -> dict[int, list[int]]:
    """За всеки ред от една част на деня: кои други текат по същото време.

    Ред без времетраене е миг и не се припокрива с нищо.
    """
    spans = [
        (offset(row.planned_start), offset(row.planned_start) + row.duration_min, row.pk)
        for row in blocks
    ]
    return {
        pk: sorted(
            other
            for other_start, other_end, other in spans
            if other != pk
            and start < end
            and other_start < other_end
            and start < other_end
            and other_start < end
        )
        for start, end, pk in spans
    }


@dataclass(frozen=True)
class Viewer:
    """Кой гледа програмата. Пита базата веднъж за цялата заявка."""

    wedding: Wedding
    is_couple: bool
    # Кой личен списък държи: „bride“, „groom“ или None.
    side: str | None
    # Вписаните фирми, които този човек вижда.
    outside_firms: frozenset

    @classmethod
    def of(cls, wedding, user, rights):
        return cls(
            wedding=wedding,
            is_couple=rights.is_couple,
            side=track_of(wedding, user),
            outside_firms=frozenset(visible_firms(wedding, user).values_list("pk", flat=True)),
        )

    def is_surprise(self, block) -> bool:
        return surprise_hidden(block.hidden_from, is_couple=self.is_couple, side=self.side)


def shown_businesses(blocks) -> frozenset:
    """Кои от фирмите водещи младоженците виждат днес — с една заявка."""
    ids = {block.lead_business_id for block in blocks if block.lead_business_id}
    if not ids:
        return frozenset()
    return frozenset(Business.objects.approved().filter(pk__in=ids).values_list("pk", flat=True))


def block_views(viewer, blocks) -> list[dict]:
    """Редовете на една част на деня, както ги вижда този човек.

    От скрит ред остават часът, колко трае и неутралното заглавие.
    """
    clashes = overlaps(blocks)
    shown = shown_businesses(blocks)
    return [block_view(viewer, block, clashes[block.pk], shown) for block in blocks]


def block_view(viewer, block, overlapping, shown) -> dict:
    start = offset(block.planned_start)
    view = {
        "id": block.pk,
        "event": block.event_id,
        "title": gettext("Surprise"),
        "planned_start": block.planned_start.isoformat(),
        "ends_at": time_at(start + block.duration_min).isoformat(),
        "duration_min": block.duration_min,
        "order": block.order,
        "is_surprise": True,
        "overlaps": overlapping,
        "place_note": "",
        "lead_name": "",
        "lead_business": None,
        "lead_outside_firm": None,
        "lead": None,
        "for_guests": None,
        "is_fixed_time": None,
        "hidden_from": "",
    }
    if viewer.is_surprise(block):
        return view
    firm = block.lead_outside_firm if block.lead_outside_firm_id in viewer.outside_firms else None
    if block.lead_name:
        lead = {"name": block.lead_name, "phone": ""}
    elif firm is not None:
        lead = {"name": firm.name, "phone": firm.phone}
    elif block.lead_business_id in shown:
        lead = {"name": block.lead_business.name, "phone": block.lead_business.phone}
    else:
        lead = None
    view.update(
        title=block.title,
        is_surprise=False,
        place_note=block.place_note,
        lead_name=block.lead_name,
        lead_business=block.lead_business_id,
        lead_outside_firm=firm.pk if firm else None,
        lead=lead,
        for_guests=block.for_guests,
        is_fixed_time=block.is_fixed_time,
        hidden_from=block.hidden_from,
    )
    return view


def blocks_of(event_id) -> list:
    """Редовете на една част на деня, по часове."""
    rows = ScenarioBlock.objects.filter(event_id=event_id).select_related(
        "lead_business", "lead_outside_firm"
    )
    return sorted(rows, key=block_order)


def one_block_view(viewer, block) -> dict:
    """Един ред с припокриванията му в неговата част на деня."""
    views = block_views(viewer, blocks_of(block.event_id))
    return next(view for view in views if view["id"] == block.pk)


def event_head(event, wedding) -> dict:
    day = event_day(event, wedding)
    return {
        "kind": event.kind,
        "kind_label": str(event.get_kind_display()),
        "date": day.isoformat() if day else None,
        "event_time": event.event_time.isoformat() if event.event_time else None,
        "place_name": event.place_name,
        "address": event.address,
    }


def event_view(viewer, event, blocks) -> dict:
    return {
        "id": event.pk,
        **event_head(event, viewer.wedding),
        "event_date": event.event_date.isoformat() if event.event_date else None,
        "blocks": block_views(viewer, blocks),
    }


def day_view(viewer) -> dict:
    events = ordered_events(viewer.wedding)
    return {"events": [event_view(viewer, event, event.ordered_blocks) for event in events]}


def print_view(viewer, *, guests: bool) -> dict:
    """Целият ден по ред, готов за печат.

    В листа за гости влизат само редовете „за гости“, които не са скрити от
    никого, без водещ и телефон; част от деня без такъв ред не излиза.
    """
    wedding = viewer.wedding
    events = []
    fields = GUEST_FIELDS if guests else PRINT_FIELDS
    for event in ordered_events(wedding, for_guests=guests):
        views = block_views(viewer, event.ordered_blocks)
        rows = [{name: view[name] for name in fields} for view in views]
        events.append({**event_head(event, wedding), "blocks": rows})
    day = known_date(wedding)
    return {
        "for": "guests" if guests else "couple",
        "title": wedding.title,
        "date": day.isoformat() if day else None,
        "events": events,
    }


def next_order(event) -> int:
    """Нов ред застава след другите със същия начален час."""
    last = ScenarioBlock.objects.filter(event=event).aggregate(last=Max("order"))["last"]
    return 0 if last is None else last + 1


def number_around(block, target, *, after: bool) -> None:
    """Номерата в частта на `target` така, че редът да е точно след или преди него.

    Трябва, когато двата реда са с един и същ начален час. Часове не се пипат;
    самият `block` се записва от този, който вика.
    """
    rows = [row for row in blocks_of(target.event_id) if row.pk != block.pk]
    place = next(index for index, row in enumerate(rows) if row.pk == target.pk)
    rows.insert(place + 1 if after else place, block)
    for number, row in enumerate(rows):
        row.order = number
    ScenarioBlock.objects.bulk_update([row for row in rows if row is not block], ["order"])


class OutsideTheDay(ValueError):
    """Редът би излязъл от деня (преди 05:00 или след 05:00 на следващия)."""


def move_block(block, *, event=None, planned_start=None, after=None, before=None):
    """Мести само този ред: на нов час, след или преди друг ред, или в друга част.

    `after` — започва, когато свърши другият; `before` — свършва, когато той
    започне; и двата водят реда в частта на другия. Останалите редове запазват
    часовете си. Дали редът изобщо може да се мести, се проверява преди това.
    """
    target = after or before
    with transaction.atomic():
        if target is None:
            event = event or block.event
            if planned_start is not None:
                block.planned_start = planned_start
            if event.pk != block.event_id:
                block.event = event
                block.order = next_order(event)
        else:
            start = offset(target.planned_start)
            start = start + target.duration_min if after else start - block.duration_min
            if not 0 <= start < DAY_MINUTES:
                raise OutsideTheDay
            block.planned_start = time_at(start)
            block.event = target.event
            number_around(block, target, after=after is not None)
        block.save(update_fields=["event", "planned_start", "order", "updated_at"])
    return block
