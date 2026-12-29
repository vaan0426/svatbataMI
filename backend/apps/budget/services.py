"""Колко ще струва сватбата.

Обща цена = храна и напитки + зала + услуги + резерв.
Всички суми са във валутата на сватбата; превръщане между валути още няма.
Уговореното по сделките (`deals`) стои отделно и не влиза в сборовете: идва
готово от apps/deals и не прави редове.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple

from django.db import transaction
from django.db.models import BooleanField, ExpressionWrapper, F, Q
from django.utils.translation import gettext_lazy
from rest_framework.exceptions import NotFound

from apps.core.exceptions import Denied
from apps.deals.totals import DealTotals, totals_for
from apps.directory.models import ServiceCategory
from apps.guests.models import RsvpStatus
from apps.guests.services import headcount
from apps.weddings.models import PERSONAL_TRACKS, Task
from apps.weddings.privacy import filter_visible, track_of

from .models import BudgetLine

ZERO = Decimal("0")
CENT = Decimal("0.01")


def to_cents(amount: Decimal) -> Decimal:
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


class NoPersonalList(Denied):
    """Скрит разход може само в личен списък, а този човек още не е подредил своя."""

    default_code = "no_personal_list"
    default_detail = gettext_lazy(
        "Start your personal list first: only then you can keep a cost to yourself."
    )


class VenueNotARow(Denied):
    """Задачата вече е за залата: тя се смята отделно и редът ѝ не се променя."""

    default_code = "venue_not_a_row"
    default_detail = gettext_lazy(
        "This task is now for the venue, which is calculated separately. Delete the cost."
    )


class BudgetGroup(NamedTuple):
    """Сборът на видимите редове от един вид фирма."""

    category: str
    amount: Decimal


@dataclass(frozen=True)
class BudgetSummary:
    currency: str
    guest_count: int
    food: Decimal
    hall: Decimal
    services: Decimal
    reserve: Decimal
    total: Decimal
    paid: Decimal
    remaining: Decimal
    budget_total: Decimal | None
    # Долният край на бюджета „от – до“ — само за показване; сравнява се с горния.
    budget_from: Decimal | None
    over_budget: bool
    # Редовете, от които е сметнато `services`: само тези, които човекът вижда.
    lines: tuple = ()
    # Уговорено, отбелязано от двете страни и следващ срок по сделките.
    deals: DealTotals = DealTotals()
    # Залата на сватбата е „при запитване“: в сбора няма нито наем, нито
    # минимална консумация.
    hall_on_request: bool = False
    # Бюджетът без общото; под нула — над бюджета. None — без бюджет.
    budget_left: Decimal | None = None
    # `services`, разделено: договорените суми и плануваното по редовете без
    # договорена цена; и по видове фирми. Само от видимите редове, затова
    # services == services_agreed + services_planned == сбора на `groups`.
    services_agreed: Decimal = ZERO
    services_planned: Decimal = ZERO
    groups: tuple = ()


def private_of_task(task) -> str:
    """Чий е скритият ред на тази задача; празно — споделен."""
    return task.track if task.is_private and task.track in PERSONAL_TRACKS else ""


def title_of_task(task) -> str:
    """Името на реда за тази задача: нейното, колкото се побира."""
    return task.title[: BudgetLine._meta.get_field("title").max_length]


def sync_task_line(task) -> None:
    """Редът на задачата в сметката следва името ѝ и дали е скрита.

    Името е копие: без това преименувана и после показана скрита задача би
    оставила в сметката старото си име пред другия.
    """
    BudgetLine.objects.filter(task_id=task.pk).update(
        private_of=private_of_task(task), title=title_of_task(task)
    )


def visible_lines(wedding, user=None):
    """Редовете от сметката, които този човек вижда; без човек — само споделените.

    Дали изобщо има право да гледа сметката, се пита отделно (rights.py).
    """
    lines = BudgetLine.objects.filter(wedding=wedding)
    if user is None:
        return lines.filter(private_of="")
    # Проверката за скритото е една: тя чете `track` и `is_private`.
    lines = lines.alias(
        track=F("private_of"),
        is_private=ExpressionWrapper(~Q(private_of=""), output_field=BooleanField()),
    )
    return filter_visible(user, lines)


def has_line(task) -> bool:
    """Има ли задачата ред в сметката."""
    return BudgetLine.objects.filter(task_id=task.pk).exists()


def save_task_line(task, *, category: str = "", **amounts) -> BudgetLine | None:
    """Прави или обновява единствения ред в сметката за тази задача.

    Видът на реда е този на задачата, иначе `category` (на фирмата). За залата
    и храната ред не се прави и не се пише (смятат се в summarize): връща None.
    Ако задачата вече има ред отпреди да стане за залата, неплатеният се маха,
    за да не се брои залата два пъти; по който вече е платено остава, какъвто е,
    и се връща.

    `amounts` са само казаните суми и срок: `agreed`, `paid`, `due_date`.
    Неказаното остава, каквото е било. Извиква се със заключена задача.
    """
    kind = task.category or category or ServiceCategory.OTHER
    line = BudgetLine.objects.filter(task_id=task.pk).first()
    if kind == ServiceCategory.VENUE:
        if line is not None and line.paid == 0:
            line.delete()
            return None
        return line
    if line is None:
        line = BudgetLine(wedding_id=task.wedding_id, task=task)
    line.category = kind
    line.title = title_of_task(task)
    line.private_of = private_of_task(task)
    for name, value in amounts.items():
        setattr(line, name, value)
    line.save()
    # От базата: сумите се връщат с двата знака след запетаята.
    line.refresh_from_db()
    return line


def add_line(wedding, user, *, is_private: bool = False, **fields) -> BudgetLine:
    """Разход, вписан на ръка (без задача). Правото в сметката се пита преди това.

    `fields`: category, title и по желание planned, agreed, paid, due_date —
    вече проверени (залата не е ред, виж serializers). Скрит разход отива в
    личния списък на този, който го вписва; без такъв — отказ.
    """
    private_of = ""
    if is_private:
        private_of = track_of(wedding, user)
        if private_of not in PERSONAL_TRACKS:
            raise NoPersonalList()
    line = BudgetLine.objects.create(wedding=wedding, private_of=private_of, **fields)
    line.refresh_from_db()
    return line


def _lock_line(wedding, user, line):
    """Заключените задача и ред — в този ред, както навсякъде другаде.

    Редът се чете наново през visible_lines: междувременно може да е изтрит или
    скрит от този човек — тогава все едно го няма.
    """
    task = None
    if line.task_id:
        task = Task.objects.select_for_update().filter(pk=line.task_id).first()
    current = (
        visible_lines(wedding, user).select_for_update(of=("self",)).filter(pk=line.pk).first()
    )
    if current is None:
        raise NotFound()
    return current, task if current.task_id else None


def change_line(wedding, user, line, **changes) -> BudgetLine:
    """Променя ред, който човекът вижда; `changes` са вече проверени.

    Ред от задача се пише само през save_task_line: тук се сменят плануваното,
    даденото и срокът, а името, видът и дали е скрит идват от задачата.
    Вписаният на ръка се променя изцяло; от скрит може да стане споделен
    (обратното се отказва преди това).
    """
    with transaction.atomic():
        current, task = _lock_line(wedding, user, line)
        if task is not None:
            if (task.category or current.category) == ServiceCategory.VENUE:
                raise VenueNotARow()
            return save_task_line(task, category=current.category, **changes)
        if changes.pop("is_private", None) is False:
            current.private_of = ""
        for name, value in changes.items():
            setattr(current, name, value)
        current.save()
        current.refresh_from_db()
        return current


def delete_line(wedding, user, line) -> None:
    """Маха реда. Задачата му, фирмата ѝ и сделките не се пипат."""
    with transaction.atomic():
        current, _task = _lock_line(wedding, user, line)
        current.delete()


def summarize(wedding, user=None) -> BudgetSummary:
    """Сметката, както я вижда `user`: чуждият скрит ред не влиза и в сбора.

    Без `user` влизат само споделените редове.
    """
    # Гости: по-голямото от очаквания брой и вписаните, които не са отказали
    # (guests.services.headcount — единственото правило за този брой).
    guests = list(wedding.guests.without_partners().select_related("menu_choice"))
    attending = [guest for guest in guests if guest.rsvp != RsvpStatus.NO]
    guest_count = headcount(wedding, guests)

    # Храна: гост, избрал друго меню, се смята по него; всички останали — и тези,
    # които още не са вписани — по менюто на сватбата.
    menu_price = wedding.menu.price_per_person if wedding.menu else ZERO
    own_prices = [guest.menu_choice.price_per_person for guest in attending if guest.menu_choice]
    food = sum(own_prices, ZERO) + menu_price * (guest_count - len(own_prices))

    # Зала: наемът, и минималната консумация, ако храната е под нея.
    # Скритите от ресторанта суми не влизат: иначе всеки би ги прочел от сметката,
    # като насочи своя сватба към залата.
    hall = ZERO
    hall_record = wedding.layout.hall if wedding.layout else None
    if hall_record and hall_record.prices_public:
        hall = hall_record.rental_price
        if hall_record.min_spend is not None:
            food = max(food, hall_record.min_spend)

    lines = list(visible_lines(wedding, user))
    services = sum((line.amount for line in lines), ZERO)

    reserve = to_cents((food + hall + services) * wedding.reserve_percent / 100)
    total = to_cents(food + hall + services + reserve)
    paid = to_cents(wedding.venue_paid + sum((line.paid for line in lines), ZERO))

    # Разбивките са от същите редове, без нова заявка: чуждият скрит ред не е тук.
    agreed = sum((line.agreed for line in lines if line.agreed > 0), ZERO)
    planned = sum((line.planned for line in lines if line.agreed <= 0), ZERO)
    by_kind: dict[str, Decimal] = {}
    for line in lines:
        by_kind[line.category] = by_kind.get(line.category, ZERO) + line.amount
    groups = tuple(
        BudgetGroup(kind, to_cents(by_kind[kind]))
        for kind in ServiceCategory.values
        if kind in by_kind
    )

    return BudgetSummary(
        currency=wedding.currency,
        guest_count=guest_count,
        food=to_cents(food),
        hall=to_cents(hall),
        services=to_cents(services),
        reserve=reserve,
        total=total,
        paid=paid,
        remaining=max(total - paid, ZERO),
        budget_total=wedding.budget_total,
        budget_from=wedding.budget_from,
        over_budget=wedding.budget_total is not None and total > wedding.budget_total,
        lines=tuple(lines),
        deals=totals_for(wedding, user),
        hall_on_request=bool(hall_record) and not hall_record.prices_public,
        budget_left=None if wedding.budget_total is None else wedding.budget_total - total,
        services_agreed=to_cents(agreed),
        services_planned=to_cents(planned),
        groups=groups,
    )
