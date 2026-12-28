"""Колко ще струва сватбата.

Обща цена = храна и напитки + зала + услуги + резерв.
Всички суми са във валутата на сватбата; превръщане между валути още няма.
Уговореното по сделките (`deals`) стои отделно и не влиза в сборовете: идва
готово от apps/deals и не прави редове.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import BooleanField, ExpressionWrapper, F, Q

from apps.deals.totals import DealTotals, totals_for
from apps.directory.models import ServiceCategory
from apps.guests.models import RsvpStatus
from apps.weddings.models import PERSONAL_TRACKS
from apps.weddings.privacy import filter_visible

from .models import BudgetLine

ZERO = Decimal("0")
CENT = Decimal("0.01")


def to_cents(amount: Decimal) -> Decimal:
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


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
    over_budget: bool
    # Редовете, от които е сметнато `services`: само тези, които човекът вижда.
    lines: tuple = ()
    # Уговорено, отбелязано от двете страни и следващ срок по сделките.
    deals: DealTotals = DealTotals()
    # Залата на сватбата е „при запитване“: в сбора няма нито наем, нито
    # минимална консумация.
    hall_on_request: bool = False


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


def summarize(wedding, user=None) -> BudgetSummary:
    """Сметката, както я вижда `user`: чуждият скрит ред не влиза и в сбора.

    Без `user` влизат само споделените редове.
    """
    # Гости: докато няма списък, смятаме с очаквания брой; после — с всички
    # от списъка, които не са отказали. Така сметката следва потвържденията.
    # Редовете на самите младоженци не са списък с гости и не сменят броя.
    guests = list(wedding.guests.without_partners().select_related("menu_choice"))
    attending = [guest for guest in guests if guest.rsvp != RsvpStatus.NO]
    guest_count = len(attending) if guests else wedding.expected_guests

    # Храна: менюто на сватбата за всеки; гост, избрал друго меню, се смята по него.
    menu_price = wedding.menu.price_per_person if wedding.menu else ZERO
    if guests:
        food = sum(
            (guest.menu_choice.price_per_person if guest.menu_choice else menu_price)
            for guest in attending
        ) or ZERO
    else:
        food = menu_price * guest_count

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
        over_budget=wedding.budget_total is not None and total > wedding.budget_total,
        lines=tuple(lines),
        deals=totals_for(wedding, user),
        hall_on_request=bool(hall_record) and not hall_record.prices_public,
    )
