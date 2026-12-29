"""Задачите, програмата на деня и изборът на ресторант в пробната сватба.

Вика се само от apps/accounts/demo_planning.py (seed_demo): там се решава кога
подготовката се прави и кога се прави отначало. Тук е само каквото е на MG.

Редовете минават през същите функции като при истинска двойка: готовите набори —
start_track, „уговорено“ — agree. Съдържанието е измислено и го казва.
"""

from datetime import time, timedelta
from decimal import Decimal

from django.db.models import Sum

from apps.budget.services import add_line
from apps.directory.models import ServiceCategory
from apps.venues.models import HallLayout, Menu

from .agreements import agree
from .models import (
    CLOSED_STATUSES,
    EventKind,
    HiddenFrom,
    ScenarioBlock,
    TaskStatus,
    TaskTrack,
    WeddingEvent,
)
from .privacy import partner_rows, track_of
from .programme import next_order
from .tracks import start_track

# --- Задачите ------------------------------------------------------------------------

# Ключовете на задачите, по които тръгват запитванията (accounts/demo_planning.py).
VENUE_TASK, DJ_TASK = "common.venue", "common.dj"
PHOTO_TASK, DECOR_TASK = "common.photo", "common.decor"
HOST_TASK, RINGS_TASK = "common.host", "common.rings"

DONE = ("common.budget", "common.guest_estimate", "common.kumove", "bride.dress_salon")
DOING = (PHOTO_TASK, "bride.dress_order")
WAITING = (DECOR_TASK,)
SKIPPED = ("common.video",)

HOST_AGREED = Decimal("600.00")
RINGS_FIRM = {
    "name": "Примерно златарско ателие „Халка“",
    "category": "",
    "city": "София",
    "note": "Примерна фирма, вписана на ръка. Халките са поръчани.",
}
RINGS_AMOUNTS = {"agreed": Decimal("620.00"), "paid": Decimal("200.00")}
# Остатъкът за халките се дава при вземането им, толкова дни преди сватбата.
RINGS_DUE_DAYS = 30

# Срокът на започната задача, ако този от набора е днес или минал: поне толкова
# дни напред и не по-рано от толкова дни преди сватбата.
LATER_DAYS, LATER_BEFORE = 30, 180


def start_tasks(wedding, couple) -> None:
    """Готовите набори, както ги получава нова двойка: личният на булката и общият."""
    start_track(wedding, couple, TaskTrack.BRIDE, default_private=False)


def task_of(wedding, key: str):
    """Задачата от готовия набор; None, ако екипът е спрял този ред."""
    return wedding.tasks.filter(template_key=key).first()


def fill_tasks(wedding, couple, today, *, host) -> None:
    """Докъде са задачите, по които няма приета оферта. `host` е примерният водещ."""
    states = {
        **dict.fromkeys(DONE, TaskStatus.DONE),
        **dict.fromkeys(DOING, TaskStatus.DOING),
        **dict.fromkeys(WAITING, TaskStatus.WAITING),
        **dict.fromkeys(SKIPPED, TaskStatus.SKIPPED),
    }
    for key, status in states.items():
        task = task_of(wedding, key)
        # Приетата оферта вече я е направила готова.
        if task is not None and task.status == TaskStatus.TODO:
            _set_status(task, status, couple)

    task = task_of(wedding, HOST_TASK)
    if task is not None and host is not None:
        agree(task, couple, business=host, amounts={"agreed": HOST_AGREED})
    task = task_of(wedding, RINGS_TASK)
    if task is not None:
        due_date = wedding.date - timedelta(days=RINGS_DUE_DAYS)
        agree(task, couple, details=RINGS_FIRM, amounts={**RINGS_AMOUNTS, "due_date": due_date})

    # В примера нищо не закъснява. По започнатото двойката си е дала още време;
    # другото с минал срок е свършено (сватбата може да е заварена и по-близо).
    later = max(
        today + timedelta(days=LATER_DAYS), wedding.date - timedelta(days=LATER_BEFORE)
    )
    for task in wedding.tasks.exclude(status__in=CLOSED_STATUSES).filter(due_date__lte=today):
        if task.status != TaskStatus.TODO:
            # Както при промяна от двойката: срок, пипан на ръка, не се мести.
            task.due_date, task.date_is_manual = later, True
            task.save(update_fields=["due_date", "date_is_manual", "updated_at"])
        elif task.due_date < today:
            _set_status(task, TaskStatus.DONE, couple)


def _set_status(task, status: str, couple) -> None:
    task.status = status
    if status == TaskStatus.DONE:
        task.completed_by = couple
    task.save(update_fields=["status", "updated_at"])


# --- Разходите, вписани на ръка -------------------------------------------------------

# Само планувани суми; последният е изненада на булката и младоженецът не го вижда.
COSTS = (
    {
        "category": ServiceCategory.FLOWERS,
        "title": "Букетът и цветята по масите",
        "planned": Decimal("900.00"),
    },
    {
        "category": ServiceCategory.TRANSPORT,
        "title": "Кола за младоженците",
        "planned": Decimal("300.00"),
    },
    {
        "category": ServiceCategory.GIFTS,
        "title": "Часовник за Георги",
        "planned": Decimal("250.00"),
        "is_private": True,
    },
)


def fill_costs(wedding, couple) -> None:
    """Разходите без задача, през същата услуга, през която ги вписва двойката."""
    has_list = track_of(wedding, couple) is not None
    for cost in COSTS:
        # Без личен списък изненадата отпада, вместо да стане споделена.
        if has_list or not cost.get("is_private"):
            add_line(wedding, couple, **cost)


# --- Ресторантът ---------------------------------------------------------------------


def choose_venue(wedding, firm, menu_name: str) -> None:
    """Ресторантът на приетата оферта, менюто и първата подредба, която побира гостите.

    Така храната влиза в сметката със същата сума, каквато е в офертата.
    """
    wedding.venue = firm
    wedding.menu = Menu.objects.filter(business=firm, name=menu_name).first()
    wedding.layout = (
        HallLayout.objects.filter(hall__business=firm)
        .annotate(seats=Sum("tables__seats"))
        .filter(seats__gte=wedding.expected_guests)
        .order_by("id")
        .first()
    )
    wedding.clean()
    wedding.save(update_fields=["venue", "menu", "layout", "updated_at"])


# --- Програмата на деня --------------------------------------------------------------

HOME = "Домът на Елена"
RITUAL_HALL = "Ритуалната зала"


def _row(start: str, minutes: int, title: str, **extra) -> dict:
    hours, mins = start.split(":")
    return {
        "planned_start": time(int(hours), int(mins)),
        "duration_min": minutes,
        "title": title,
        **extra,
    }


# Частите на деня с редовете им. „lead“ е ключът на фирмата, която води реда
# (виж make_programme); свободният текст е в lead_name.
PICKUP = (
    _row("10:00", 120, "Грим и прическа на булката", place_note="Втори етаж"),
    _row("12:30", 45, "Снимки у дома"),
    _row("14:00", 45, "Вземане на булката", lead_name="Кумът Николай", for_guests=True),
)
CEREMONY = (
    _row("15:40", 20, "Събиране пред залата", for_guests=True),
    _row("16:00", 30, "Граждански ритуал", is_fixed_time=True, for_guests=True),
    _row("16:30", 40, "Поздрави и обща снимка", for_guests=True),
)
PARTY = (
    _row("18:00", 30, "Посрещане с питка и шампанско", for_guests=True, lead="venue"),
    _row("18:30", 15, "Първи танц", for_guests=True, lead="dj"),
    _row("19:00", 90, "Вечеря и наздравици", for_guests=True, lead="host"),
    # Скрит от булката: в пробния профил тя вижда само „Изненада“, часа и колко трае.
    _row(
        "21:00", 15, "Георги пее за Елена",
        lead_name="Георги", hidden_from=HiddenFrom.BRIDE,
    ),
    _row("22:30", 20, "Рязане на тортата", for_guests=True),
    _row("00:30", 30, "Последен танц и изпращане", for_guests=True),
)  # fmt: skip


def make_programme(wedding, *, leads: dict) -> None:
    """Трите части на деня. `leads`: „venue“, „dj“ и „host“ -> уговорената фирма."""
    venue = wedding.venue
    parts = (
        (EventKind.PICKUP, time(10), HOME, "", PICKUP),
        (EventKind.CIVIL, time(16), RITUAL_HALL, "", CEREMONY),
        (
            EventKind.VENUE,
            time(18),
            venue.name if venue else "",
            venue.address if venue else "",
            PARTY,
        ),
    )
    for kind, start, place, address, rows in parts:
        event = WeddingEvent.objects.create(
            wedding=wedding, kind=kind, event_time=start, place_name=place, address=address
        )
        for row in rows:
            values = dict(row)
            firm = leads.get(values.pop("lead", None))
            block = ScenarioBlock(
                wedding=wedding,
                event=event,
                order=next_order(event),
                lead_business=firm,
                **values,
            )
            block.full_clean()
            block.save()


# --- Отначало ------------------------------------------------------------------------


def has_planning(wedding) -> bool:
    return wedding.tasks.exists() or wedding.events.exists()


def clear(wedding) -> None:
    """Маха задачите, разходите, програмата, вписаните фирми и избора на ресторант.

    Разходите се махат всички — и вписаните на ръка: иначе ново правене ги удвоява.
    """
    wedding.budget_lines.all().delete()
    wedding.tasks.all().delete()
    wedding.removed_task_keys.all().delete()
    wedding.events.all().delete()
    wedding.outside_firms.all().delete()
    partner_rows(wedding).filter(user=wedding.owner).delete()
    wedding.venue = wedding.menu = wedding.layout = None
    wedding.common_opened_at = None
    wedding.save(
        update_fields=["venue", "menu", "layout", "common_opened_at", "updated_at"]
    )
