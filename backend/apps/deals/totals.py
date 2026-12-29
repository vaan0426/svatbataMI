"""Действащият график на една сделка и сборовете по него. Само чете.

Оттук взимат картонът (serializers.py), записите (services.py) и сметката на MG
(budget/services.py, през `totals_for`). Този файл не внася budget: иначе двете
части щяха да се внасят една друга.

Отбелязаното не е получено от платформата — тя не вижда парите. Броят се
поотделно отбелязаното от едната страна, от двете и остатъкът; трите правят
сумата на вноската.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from apps.weddings.rights import Section, rights_for

from .models import Deal, DealStage
from .visibility import visible_deals

ZERO = Decimal("0")
CENT = Decimal("0.01")


def versions_of(deal) -> list:
    """Версиите по ред на номера (заредени предварително от изгледа)."""
    return sorted(deal.versions.all(), key=lambda version: version.number)


def current_instalments(deal) -> list:
    """Действащият график: вноските на последната версия, за която има такива."""
    for version in reversed(versions_of(deal)):
        rows = list(version.instalments.all())
        if rows:
            return rows
    return []


def marked_on(instalment) -> tuple[Decimal, Decimal]:
    """Колко от вноската е отбелязано: само от едната страна и от двете."""
    one, both = ZERO, ZERO
    for mark in instalment.marks.all():
        if mark.by_both_sides:
            both += mark.amount
        else:
            one += mark.amount
    return one, both


def left_of(instalment) -> Decimal:
    """Колко от вноската не е отбелязано от никого."""
    one, both = marked_on(instalment)
    return max(instalment.amount - one - both, ZERO)


@dataclass(frozen=True)
class NextDue:
    date: date
    amount: Decimal


@dataclass(frozen=True)
class DealTotals:
    """Сделките на една сватба, събрани за сметката."""

    agreed: Decimal = ZERO
    marked_by_both: Decimal = ZERO
    next_due: NextDue | None = None


def totals_for(wedding, user) -> DealTotals:
    """Уговореното по сделките, които `user` вижда; без човек — нищо.

    Единственото място, от което друг модул чете сборовете: тук вече са
    приложени правото в раздела и „скрито или споделено“. Отменените сделки и
    сумите в друга валута от тази на сватбата не влизат (няма превръщане).
    „Следващ срок“ е най-ранният ден, за който остава неотбелязано, и всичко
    неотбелязано за този ден — от всички вноски и сделки.
    """
    if user is None or not rights_for(wedding, user).can(Section.INQUIRIES):
        return DealTotals()
    deals = (
        visible_deals(user, wedding, Deal.objects.filter(wedding=wedding))
        .exclude(stage=DealStage.CANCELLED)
        .prefetch_related("versions__instalments__marks")
        .order_by("id")
    )
    agreed, both, due = ZERO, ZERO, {}
    for deal in deals:
        offer = versions_of(deal)[-1].snapshot["offer"]
        if offer["currency"] == wedding.currency:
            agreed += Decimal(offer["final_price"])
        for row in current_instalments(deal):
            if row.currency != wedding.currency:
                continue
            both += marked_on(row)[1]
            left = left_of(row)
            if row.due_date and left > 0:
                due[row.due_date] = due.get(row.due_date, ZERO) + left
    first = min(due, default=None)
    return DealTotals(
        agreed=agreed.quantize(CENT),
        marked_by_both=both.quantize(CENT),
        next_due=NextDue(date=first, amount=due[first]) if first else None,
    )
