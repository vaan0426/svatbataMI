"""Какво може да се прави със сделка — единственото място, което я записва.

Сделка и версия се правят само от приета оферта: apps/inquiries/services.py
(accept_offer) вика `open_from_offer` в своята операция. След това може само да
бъде отменена. Кой има право да стигне до нея, се проверява преди това.

Заключват се в този ред: получателят (inquiries), сватбата, сделката, задачата.
"""

import hashlib
import json
from decimal import Decimal

from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from django.utils.translation import gettext as _
from rest_framework.exceptions import ValidationError

from apps.budget.services import private_of_task, save_task_line
from apps.core.services import get_setting
from apps.weddings.agreements import agree
from apps.weddings.models import Task, Wedding

from . import letters
from .models import Deal, DealStage, DealVersion, Instalment, InstalmentKind

# Коя версия на общите условия важи за нова версия на сделка (core.Setting).
TERMS_VERSION_KEY, TERMS_VERSION = "deal_terms_version", 1
CENT = Decimal("0.01")


def _cancelled(detail: str) -> ValidationError:
    """Отказ 400: {"detail", "code": "deal_cancelled"}."""
    return ValidationError({"detail": detail, "code": "deal_cancelled"})


# --- Заключеният текст -------------------------------------------------------------


def _money(amount: Decimal) -> str:
    return str(amount.quantize(CENT))


def snapshot_of(offer, business) -> dict:
    """Какво пише в офертата и коя е фирмата в този момент."""
    return {
        "offer": {
            "included": offer.included,
            "final_price": _money(offer.final_price),
            "deposit_amount": _money(offer.deposit_amount),
            "currency": offer.currency,
            "performance_date": offer.performance_date.isoformat(),
            "cancellation_terms": offer.withdrawal_note,
        },
        "seller": {
            "name": business.name,
            "kind": business.category,
            "city": business.city.name,
            "address": business.address,
            "phone": business.phone,
            "website": business.website,
        },
    }


def hash_of(snapshot: dict) -> str:
    """SHA-256 на подредения JSON: редът на ключовете в базата не го променя."""
    text = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# --- Вноските ----------------------------------------------------------------------


def anything_marked(deal: Deal) -> bool:
    """Отбелязано ли е нещо по вноските на сделката.

    Отметките („платих“, „получих“) идват със следващата точка: дотогава — не.
    """
    return False


def _plan_instalments(version: DealVersion, offer) -> None:
    """Капаро без срок и остатък към деня на изпълнението; без капаро — един ред."""
    parts = []
    if offer.deposit_amount > 0:
        parts.append((InstalmentKind.DEPOSIT, offer.deposit_amount, None))
    rest = offer.final_price - offer.deposit_amount
    if rest > 0 or not parts:
        parts.append((InstalmentKind.REST, rest, offer.performance_date))
    for order, (kind, amount, due_date) in enumerate(parts, start=1):
        Instalment.objects.create(
            version=version,
            kind=kind,
            amount=amount,
            currency=offer.currency,
            due_date=due_date,
            order=order,
        )


# --- Приетата оферта ---------------------------------------------------------------


def conversation_closed(recipient) -> bool:
    """Отменена ли е сделката, тръгнала от този разговор."""
    return Deal.objects.filter(
        stage=DealStage.CANCELLED, versions__offer__recipient=recipient
    ).exists()


def _price_holder(deal: Deal) -> Task | None:
    """Задачата на сделката, в чийто ред стои цената ѝ.

    Само ако още е уговорена с тази фирма: задача, която двойката после е
    уговорила с друга, не се пипа.
    """
    first = (
        deal.versions.filter(
            offer__recipient__inquiry__task__wedding=deal.wedding,
            offer__recipient__inquiry__task__business=deal.business,
            offer__recipient__inquiry__task__budget_line__agreed__gt=0,
        )
        .select_related("offer__recipient__inquiry__task")
        .order_by("number")
        .first()
    )
    return first.offer.recipient.inquiry.task if first else None


def _price_target(task: Task | None, holder: Task | None) -> Task | None:
    """В чий ред отива новата цена; None — в ничий, старата остава.

    `task` е задачата на приетата оферта, `holder` — тази, чийто ред държи
    цената досега. Редът за сделката е един, а цена по скрита задача не се пише
    в по-видим ред, нито в реда на другия.
    """
    if holder is None:
        return task
    if task is None:
        return holder
    hidden = private_of_task(task)
    if hidden:
        return holder if private_of_task(holder) == hidden else None
    # Споделена цена не се крие в личен ред: мести се в споделения.
    return task if private_of_task(holder) else holder


def _write_price(task: Task, business, amount: Decimal) -> None:
    """Сменя само сумата в реда на задачата; самата задача не се пипа."""
    locked = Task.objects.select_for_update().get(pk=task.pk)
    save_task_line(locked, category=business.category, agreed=amount)


def _agree_on_the_task(deal: Deal, offer, inquiry, *, by) -> None:
    """Задачата на приетата оферта става уговорена с тази фирма, а цената — в сметката.

    Цената на сделката стои в един ред, за да не се брои два пъти: друга задача
    на същата сделка се отбелязва уговорена без сума.
    """
    task, business = inquiry.task, deal.business
    holder = _price_holder(deal)
    target = _price_target(task, holder)
    # Сметката е във валутата на сватбата, а превръщане между валути няма. Ред,
    # останал от изтрита задача, вече държи цената: втори не се прави.
    if offer.currency != deal.wedding.currency or deal.price_row_left:
        target = None
    target_id = target.pk if target else None

    if task is not None:
        amounts = {}
        if task.pk == target_id:
            amounts["agreed"] = offer.final_price
        elif task.business_id != business.pk:
            # Сума, уговорена с друга фирма, не остава под името на тази.
            amounts["agreed"] = 0
        agree(task, by, business=business, amounts=amounts)
    if target is None:
        return
    if task is None or target_id != task.pk:
        _write_price(target, business, offer.final_price)
    elif holder is not None and holder.pk != target_id:
        # Цената е преместена тук: старият ред не я брои още веднъж.
        _write_price(holder, business, 0)


def open_from_offer(offer, *, by) -> DealVersion:
    """Приетата оферта става нова сделка или следваща версия на същата.

    Вика се само от inquiries.services.accept_offer. Отменена сделка се уговаря
    отново само с оферта, пратена след отмяната, и то от друг разговор (ново
    запитване или такъв, който още не е правил версия); иначе — отказ.
    """
    recipient = offer.recipient
    inquiry, business = recipient.inquiry, recipient.business
    with transaction.atomic():
        # Заключената сватба не дава две приети оферти да направят две сделки.
        # no_key: редовете, които само сочат към сватбата, не чакат.
        wedding = Wedding.objects.select_for_update(no_key=True).get(pk=inquiry.wedding_id)
        deal = (
            Deal.objects.select_for_update()
            .filter(wedding=wedding, business=business, category=inquiry.category)
            .first()
        )
        if deal is None:
            deal = Deal.objects.create(
                wedding=wedding,
                business=business,
                category=inquiry.category,
                recipient=recipient,
            )
        else:
            if deal.stage == DealStage.CANCELLED and (
                deal.versions.filter(offer__recipient=recipient).exists()
            ):
                raise _cancelled(
                    _(
                        "The deal from this conversation was cancelled, so this offer "
                        "cannot be accepted."
                    )
                )
            # Отмяна не се връща с оферта отпреди нея — и след нова уговорка.
            if deal.cancelled_at and (
                offer.sent_at is None or offer.sent_at <= deal.cancelled_at
            ):
                raise _cancelled(
                    _(
                        "This offer was sent before the deal was cancelled, so it cannot "
                        "be accepted. Ask the firm to send a new one."
                    )
                )
            deal.stage = DealStage.AGREED
            deal.recipient = recipient
            deal.save(update_fields=["stage", "recipient", "updated_at"])
        deal.wedding, deal.business = wedding, business
        last = deal.versions.aggregate(number=Max("number"))["number"] or 0
        snapshot = snapshot_of(offer, business)
        version = DealVersion.objects.create(
            deal=deal,
            number=last + 1,
            snapshot=snapshot,
            content_hash=hash_of(snapshot),
            terms_version=get_setting(TERMS_VERSION_KEY, TERMS_VERSION),
            accepted_by=by,
            accepted_at=timezone.now(),
            offer=offer,
        )
        # Отбелязаното по старите вноски не се подменя: графикът остава.
        if not anything_marked(deal):
            _plan_instalments(version, offer)
        _agree_on_the_task(deal, offer, inquiry, by=by)
        letters.deal_agreed(deal)
    return version


# --- Отмяна ------------------------------------------------------------------------


def cancel(deal: Deal, *, by, side: str, reason: str) -> Deal:
    """Всяка от страните отменя, с писмена причина; другата получава писмо.

    Без пари, връщане и неустойки. Задачата и сметката не се пипат.
    """
    with transaction.atomic():
        row = (
            Deal.objects.select_for_update(of=("self",))
            .select_related("business__owner")
            .get(pk=deal.pk)
        )
        if row.stage == DealStage.CANCELLED:
            raise _cancelled(_("This deal has already been cancelled."))
        row.stage = DealStage.CANCELLED
        row.cancelled_at = timezone.now()
        row.cancelled_by = by
        row.cancelled_side = side
        row.cancel_reason = reason
        row.save(
            update_fields=[
                "stage",
                "cancelled_at",
                "cancelled_by",
                "cancelled_side",
                "cancel_reason",
                "updated_at",
            ]
        )
        letters.deal_cancelled(row)
    return row
