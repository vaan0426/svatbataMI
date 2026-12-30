"""Какво прави собственикът със страницата на фирмата си: чернова, промяна,
изпращане за одобрение, триене на чернова, услуги и заети дни.

Всеки запис тръгва от заключен ред — на фирмата, а при нова фирма на профила —
за да не минат две едновременни заявки покрай граница или да разбъркат реда.
Състоянието се сменя само в approval.py. Фирмата се записва с Business.save(),
никога с queryset.update(): правилата за адреса ѝ живеят в модела.
"""

from calendar import monthrange
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Max, ProtectedError
from django.utils import timezone
from django.utils.formats import date_format
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import NotFound, ValidationError

from apps.core.services import country_time_zone, get_setting
from apps.core.viewsets import find_or_404

from . import approval, page_changes
from .models import (
    Business,
    BusinessStatus,
    BusyDate,
    PageChangeState,
    ServiceCategory,
    ServicePackage,
    VenueFacts,
)

# Най-голямото, което полето за мястото в списъка побира.
LAST_PLACE = 32_767


def refusal(detail, code: str, **extra) -> ValidationError:
    """Отказ 400: {"detail", "code"} — по кода сайтът решава какво да покаже."""
    return ValidationError({"detail": detail, "code": code, **extra})


def lock_firm(user, business_id) -> Business:
    """Редът на фирмата, заключен до края на операцията; чужда или липсваща — 404."""
    return find_or_404(Business.objects.managed_by(user).select_for_update(), business_id)


def lock_owner(user) -> None:
    """Заключва реда на профила: две едновременни „нова фирма“ се броят една след друга."""
    get_user_model().objects.select_for_update().get(pk=user.pk)


# --- Какво още липсва и какво може ------------------------------------------------------


def menu_price_from(business: Business) -> Decimal | None:
    """Най-ниският куверт от действащите менюта на ресторант, ако има такъв."""
    if business.category != ServiceCategory.VENUE:
        return None
    facts = VenueFacts.objects.filter(business=business)
    return facts.values_list("price_per_person_from", flat=True).first()


def missing_for_approval(business: Business) -> list[str]:
    """Какво липсва, за да се изпрати страницата: кодове, в този ред.

    Това е единственото място, което знае правилото — сайтът само показва
    кодовете. Адрес се иска само от ресторант: другите фирми може да показват
    само града, защото някои работят от дома си. Цената е или „от“ на фирмата,
    или видима услуга с цена („при запитване“ не се брои), или меню на ресторанта.
    """
    missing = []
    if not business.description.strip():
        missing.append("description")
    if not business.phone.strip():
        missing.append("phone")
    if business.category == ServiceCategory.VENUE and not business.address.strip():
        missing.append("address")
    if (
        business.price_from is None
        and not business.packages.filter(is_active=True, price__isnull=False).exists()
        and menu_price_from(business) is None
    ):
        missing.append("price")
    return missing


def can_submit(business: Business, missing: list[str]) -> bool:
    return business.status in approval.SENDABLE and not missing


def can_delete(business: Business) -> bool:
    """Трие се само чернова, която никога не е пращана (например с грешен вид)."""
    return business.status == BusinessStatus.DRAFT and business.submitted_at is None


# --- Страницата ---------------------------------------------------------------------------


def create_firm(user, *, name: str, category: str, city) -> Business:
    """Нова фирма като чернова — двойките не я виждат, докато екипът не я одобри."""
    with transaction.atomic():
        lock_owner(user)
        if Business.objects.filter(owner=user).count() >= get_setting("firms_per_account", 5):
            raise refusal(
                _("This profile already has as many firms as one profile may add."),
                "firm_limit_reached",
            )
        return Business.objects.create(
            owner=user, name=name, category=category, city=city, status=BusinessStatus.DRAFT
        )


@dataclass(frozen=True)
class Saved:
    """Какво е станало с промяната на име, град и адрес на одобрена фирма."""

    # Тръгнала е нова промяна за преглед.
    sent: bool = False
    # Чакащата е махната: човекът е върнал досегашните стойности.
    withdrawn: bool = False


def save_page(user, business_id, changes: dict) -> Saved:
    """Записва подадените полета (вече проверени едно по едно).

    На одобрена фирма новите име, град и адрес не отиват на страницата, а чакат
    екипа (page_changes.py); всичко друго се записва веднага.
    """
    with transaction.atomic():
        business = lock_firm(user, business_id)
        low = changes.get("price_from", business.price_from)
        high = changes.get("price_to", business.price_to)
        if low is not None and high is not None and low > high:
            raise ValidationError(
                {"price_to": [_("The highest price is below the lowest price.")]}
            )
        if business.status != BusinessStatus.APPROVED:
            _write(business, changes)
            return Saved()

        row = page_changes.row_of(business)
        waiting = row if row and row.state == PageChangeState.WAITING else None
        held = bool(waiting and page_changes.changed_fields(business, waiting))
        plan = page_changes.plan(business, waiting, changes)
        _write(business, plan.direct)
        if not plan.values:
            # Върната промяна остава, докато не бъде махната с бутона.
            if waiting is not None:
                approval.withdraw_change(business)
            return Saved(withdrawn=held)
        if waiting and page_changes.same_change(business, waiting, plan.values, plan.pin):
            return Saved()
        approval.ask_for_change(business, plan.values, plan.pin)
    return Saved(sent=True)


def _write(business: Business, changes: dict) -> None:
    changed = {
        name: value for name, value in changes.items() if getattr(business, name) != value
    }
    if not changed:
        return
    for name, value in changed.items():
        setattr(business, name, value)
    business.save()


def withdraw_change(user, business_id) -> bool:
    """„Откажете промяната“: чакащото или върнатото се маха, страницата не мърда."""
    with transaction.atomic():
        return approval.withdraw_change(lock_firm(user, business_id))


def send_for_approval(user, business_id) -> None:
    """„Изпрати за одобрение“; повторно изпращане на вече чакаща страница е без промяна."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        missing = missing_for_approval(business)
        result = approval.submit(business, missing)
        if result == approval.REFUSED:
            raise refusal(
                _("This page is approved: there is nothing to send."), "page_not_sendable"
            )
        if result == approval.HIDDEN_BY_TEAM:
            raise refusal(
                _("The team has hidden this page; only the team can show it again."),
                "page_hidden",
            )
        if result == approval.INCOMPLETE:
            raise refusal(
                _("Something is still missing from the page."),
                "page_incomplete",
                missing=missing,
            )


def delete_draft(user, business_id) -> None:
    not_deletable = refusal(
        _("This page cannot be deleted: only a draft that was never sent can be."),
        "page_not_deletable",
    )
    with transaction.atomic():
        business = lock_firm(user, business_id)
        if not can_delete(business):
            raise not_deletable
        try:
            business.delete()
        except ProtectedError:
            # Нещо, което не бива да изчезне, още сочи към фирмата.
            raise not_deletable from None


# --- Услугите -----------------------------------------------------------------------------


def packages_of(business):
    return ServicePackage.objects.filter(business=business).order_by("order", "id")


def add_package(user, business_id, values: dict) -> ServicePackage:
    """Нова услуга накрая на списъка."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        packages = packages_of(business)
        if packages.count() >= get_setting("packages_per_firm", 40):
            raise refusal(
                _("This firm already has as many services as one firm may list."),
                "package_limit_reached",
            )
        last = packages.aggregate(last=Max("order"))["last"] or 0
        return ServicePackage.objects.create(
            business=business, order=min(last + 1, LAST_PLACE), **values
        )


def change_package(user, business_id, package_id: int, values: dict) -> ServicePackage:
    """Променя услугата. Изтрита междувременно (втори раздел или втори човек) е
    просто липсваща. price_removed: точно този запис е изтрил цена — познава се под
    заключването, не по това, което формата е видяла, когато е отворена."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        package = find_or_404(packages_of(business), package_id)
        had_price = package.price is not None
        for name, value in values.items():
            setattr(package, name, value)
        # Само сменените полета: мястото в списъка не се пипа.
        package.save(update_fields=[*values, "updated_at"])
    package.price_removed = had_price and package.price is None
    return package


def delete_package(user, business_id, package_id: int) -> None:
    with transaction.atomic():
        business = lock_firm(user, business_id)
        find_or_404(packages_of(business), package_id).delete()


def move_package(user, business_id, package_id: int, step: int) -> None:
    """Разменя услугата със съседа (step: -1 по-напред, 1 по-назад) и преномерира
    целия списък 1, 2, 3 …. В двата края нищо не се променя."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        rows = list(packages_of(business))
        # Изтрита междувременно услуга е просто липсваща.
        place = next((index for index, row in enumerate(rows) if row.pk == package_id), None)
        if place is None:
            raise NotFound()
        other = place + step
        if not 0 <= other < len(rows):
            return
        rows[place], rows[other] = rows[other], rows[place]
        for number, row in enumerate(rows, start=1):
            if row.order != number:
                row.order = number
                row.save(update_fields=["order", "updated_at"])


# --- Заетите дни --------------------------------------------------------------------------


def _months_later(day: date, months: int) -> date:
    years, month = divmod(day.month - 1 + months, 12)
    year, month = day.year + years, month + 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def calendar_bounds(business: Business) -> tuple[date, date]:
    """(днес, последният ден за отбелязване) — по часовника на държавата на фирмата."""
    today = timezone.now().astimezone(country_time_zone(business.city.country)).date()
    return today, _months_later(today, get_setting("busy_dates_months_ahead", 36))


def _check_day(day: date, field: str, today: date, last_day: date) -> None:
    if day < today:
        raise ValidationError({field: [_("Past days cannot be marked.")]})
    if day > last_day:
        message = _("Busy days can be marked up to %(day)s.")
        raise ValidationError({field: [message % {"day": date_format(last_day)}]})


def mark_days(user, business_id, date_from: date, date_to: date, note: str) -> tuple[int, int]:
    """Отбелязва ден или период за зает. Вече заетите дни остават каквито са, с
    бележките си. Връща (колко са добавени, колко вече са били заети)."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        today, last_day = calendar_bounds(business)
        _check_day(date_from, "date_from", today, last_day)
        if date_to < date_from:
            raise ValidationError({"date_to": [_("The last day is before the first one.")]})
        _check_day(date_to, "date_to", today, last_day)
        busy = BusyDate.objects.filter(business=business, date__range=(date_from, date_to))
        taken = set(busy.values_list("date", flat=True))
        days = (date_from + timedelta(days=n) for n in range((date_to - date_from).days + 1))
        added = BusyDate.objects.bulk_create(
            BusyDate(business=business, date=day, note=note) for day in days if day not in taken
        )
    return len(added), len(taken)


def mark_day(user, business_id, day: date, note: str | None) -> BusyDate:
    """Прави деня зает или сменя бележката му; `note=None` не пипа бележката."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        _check_day(day, "date", *calendar_bounds(business))
        row, created = BusyDate.objects.get_or_create(
            business=business, date=day, defaults={"note": note or ""}
        )
        if not created and note is not None and note != row.note:
            row.note = note
            row.save(update_fields=["note"])
    return row


def free_day(user, business_id, day: date) -> None:
    """Освобождава деня; свободен ден остава свободен."""
    with transaction.atomic():
        business = lock_firm(user, business_id)
        BusyDate.objects.filter(business=business, date=day).delete()
