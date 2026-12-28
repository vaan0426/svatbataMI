"""Колко ще струва сватбата.

Обща цена = храна и напитки + зала + услуги + резерв.
Всички суми са във валутата на сватбата; превръщане между валути още няма.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from apps.guests.models import RsvpStatus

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


def summarize(wedding) -> BudgetSummary:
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
    hall = ZERO
    if wedding.layout:
        hall_record = wedding.layout.hall
        hall = hall_record.rental_price
        if hall_record.min_spend is not None:
            food = max(food, hall_record.min_spend)

    lines = list(wedding.budget_lines.all())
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
    )
