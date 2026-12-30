"""Единственото място, където се сменя състоянието на страницата на фирма.

Решенията на екипа са одобряване, връщане и скриване (decide). Всяко решение
сменя състоянието, оставя ред в дневника на действията и праща на собственика
писмо с причината. Писмо, което не тръгне, не връща решението (виж
apps/core/mail.py).

Ходът на собственика за състоянието е един — изпращане за одобрение (submit) —
и води само до „чака преглед“: фирмата не се одобрява сама.

Нов на одобрена фирма име, град или адрес не сменя състоянието ѝ: тя си остава
видима с одобрените данни, а новите чакат в PageChange. Собственикът ги иска и
отказва (ask_for_change, withdraw_change), а екипът ги одобрява или връща по
номера на реда (decide_change) — със същия дневник и писмо.

Ходовете на собственика не оставят ред в дневника (той е за действията на
екипа) и не пращат писмо.
"""

from dataclasses import dataclass

from django.db import transaction
from django.utils import timezone

from apps.core import mail
from apps.core.models import AdminAction

from . import page_changes, places
from .models import Business, BusinessStatus, City, PageChange, PageChangeState


@dataclass(frozen=True)
class Decision:
    # От кои състояния решението е позволено.
    allowed_from: frozenset[str]
    # Кодът в дневника на действията и образецът на писмото.
    action: str
    letter: str


DECISIONS = {
    BusinessStatus.APPROVED: Decision(
        frozenset(
            {
                BusinessStatus.DRAFT,
                BusinessStatus.PENDING,
                BusinessStatus.RETURNED,
                BusinessStatus.HIDDEN,
            }
        ),
        AdminAction.BUSINESS_APPROVED,
        "firm_approved",
    ),
    BusinessStatus.RETURNED: Decision(
        frozenset({BusinessStatus.PENDING, BusinessStatus.APPROVED}),
        AdminAction.BUSINESS_RETURNED,
        "firm_returned",
    ),
    BusinessStatus.HIDDEN: Decision(
        frozenset(
            {
                BusinessStatus.DRAFT,
                BusinessStatus.PENDING,
                BusinessStatus.APPROVED,
                BusinessStatus.RETURNED,
            }
        ),
        AdminAction.BUSINESS_HIDDEN,
        "firm_hidden",
    ),
}

DONE = "done"
# Фирмата вече е в това състояние.
SAME = "same"
# От сегашното ѝ състояние това решение не се взима.
REFUSED = "refused"
# Чака промяна на името или мястото: първо се решава тя.
CHANGE_WAITS = "change_waits"
# Няма какво да се решава: промяната е сменена, отказана или вече решена, или
# екипът сам е вписал същото на страницата.
GONE = "gone"
# Колко най-много побира броячът на смените.
MAX_REPLACED = 32_767


def decide(business_id: int, to: str, *, actor, reason: str) -> str:
    """Взима решението `to` за фирмата и връща DONE, SAME, REFUSED или CHANGE_WAITS.

    Редът се чете със заключване: двама от екипа не пращат две писма за едно.
    Връщане за поправка на фирма с чакаща промяна се отказва: то би я махнало от
    търсенето, а върната трябва да е само промяната. Скриването минава винаги и
    маха чакащата промяна — по-късно одобрение не бива да покаже непроверено.
    По-рано върната промяна отпада и при двете; дневникът и писмото го казват.
    """
    decision = DECISIONS[to]
    with transaction.atomic():
        business = Business.objects.select_for_update().get(pk=business_id)
        before = business.status
        if before == to:
            return SAME
        if before not in decision.allowed_from:
            return REFUSED
        change = PageChange.objects.filter(business=business).first()
        # Състоянието на промяната, която ще отпадне, или празно. Ред, чиито данни
        # екипът сам е вписал на страницата, вече не е промяна.
        dropped = ""
        if change is not None and page_changes.changed_fields(business, change):
            dropped = change.state
        if (
            dropped == PageChangeState.WAITING
            and to == BusinessStatus.RETURNED
            and before == BusinessStatus.APPROVED
        ):
            return CHANGE_WAITS
        details = f"status: {before} → {to}"
        if dropped:
            details += f"; {dropped} change dropped"
        # Ред има само докато фирмата е одобрена.
        if change is not None:
            change.delete()
        business.status = to
        business.save(update_fields=["status", "updated_at"])
        AdminAction.record(
            actor=actor,
            action=decision.action,
            target=business,
            reason=reason,
            details=details,
        )
        _tell_the_owner(business, decision.letter, reason.strip(), change_dropped=dropped)
    return DONE


# --- Промяната на име, град или адрес на одобрена фирма -------------------------------


def ask_for_change(business: Business, values: dict, pin) -> None:
    """Записва новото, което чака екипа, на мястото на предишното.

    `business` е заключеният ред на одобрена фирма в отворена операция, `values`
    — различаващите се полета, `pin` — точката за новия адрес или None.
    """
    old = PageChange.objects.filter(business=business).first()
    now = timezone.now()
    replaced, since = 0, now
    # Ред, чиито данни вече са на страницата, не е чакал: новата не наследява нищо от него.
    if (
        old is not None
        and old.state == PageChangeState.WAITING
        and page_changes.changed_fields(business, old)
    ):
        replaced, since = min(old.replaced + 1, MAX_REPLACED), old.waiting_since
    if old is not None:
        old.delete()
    latitude, longitude = pin or (None, None)
    PageChange.objects.create(
        business=business,
        latitude=latitude,
        longitude=longitude,
        sent_at=now,
        waiting_since=since,
        replaced=replaced,
        **values,
    )


def withdraw_change(business: Business) -> bool:
    """Маха чакащата или върнатата промяна; казва дали е имало какво."""
    removed, _by_model = PageChange.objects.filter(business=business).delete()
    return bool(removed)


def drop_settled_change(business: Business) -> str:
    """Маха промяната, чиито данни екипът сам е вписал на страницата.

    Вика се след записа на фирмата в същата операция — той държи реда ѝ заключен.
    Останал в базата, редът би се върнал като чакащ от стара дата при следващата
    поправка на екипа. Връща състоянието на махнатата промяна или празно.
    """
    change = PageChange.objects.filter(business=business).first()
    if change is None or page_changes.changed_fields(business, change):
        return ""
    change.delete()
    return change.state


def decide_change(change_id: int, *, approve: bool, actor, reason: str) -> str:
    """Одобрява или връща чакащата промяна с този номер: DONE, GONE или REFUSED.

    Първо се заключва фирмата (всеки запис по промяната тръгва от нея) и чак
    тогава редът се чете наново: PostgreSQL не заключва през връзка към град,
    която може да е празна.
    """
    with transaction.atomic():
        rows = PageChange.objects.filter(pk=change_id)
        business_id = rows.values_list("business_id", flat=True).first()
        if business_id is None:
            return GONE
        business = Business.objects.select_for_update().get(pk=business_id)
        change = rows.select_related("city").first()
        if change is None or change.state != PageChangeState.WAITING:
            return GONE
        if business.status != BusinessStatus.APPROVED:
            return REFUSED
        if not page_changes.changed_fields(business, change):
            # Екипът вече е вписал същото: няма решение, писмо и ред в дневника.
            change.delete()
            return GONE
        details = page_changes.log_details(business, change)
        town_before = business.city
        if approve:
            _apply(business, change)
            action, letter = AdminAction.BUSINESS_CHANGE_APPROVED, "firm_change_approved"
        else:
            change.state = PageChangeState.RETURNED
            change.save(update_fields=["state"])
            action, letter = AdminAction.BUSINESS_CHANGE_RETURNED, "firm_change_returned"
        AdminAction.record(
            actor=actor, action=action, target=business, reason=reason, details=details
        )
        _tell_the_owner(business, letter, reason.strip(), town_before=town_before)
    return DONE


def _apply(business: Business, change: PageChange) -> None:
    """Новото става страницата. Записват се само полетата от реда: каквото
    екипът е поправил междувременно в друго поле, остава."""
    # Точката на реда е за нов град или адрес: когато екипът вече ги е вписал,
    # тя не измества неговата.
    moves = page_changes.moves_place(business, change)
    fields = [
        name for name in page_changes.CHECKED if getattr(change, name) is not None
    ]
    for name in fields:
        setattr(business, name, getattr(change, name))
    # Границата около града може да е свалена, откакто точката е изпратена.
    pin_fits = (
        moves
        and change.latitude is not None
        and not places.check_pin(business.city, change.latitude, change.longitude)
    )
    if pin_fits:
        business.latitude, business.longitude = change.latitude, change.longitude
        fields += ["latitude", "longitude"]
    business.save(update_fields=[*fields, "updated_at"])
    change.delete()


def last_change_reason(business: Business) -> AdminAction | None:
    """Последното връщане на промяна на тази фирма."""
    return _newest(business, AdminAction.BUSINESS_CHANGE_RETURNED)


# Ходовете на собственика — какво е станало с изпращането.
# DONE и SAME са горните; REFUSED — одобрена страница няма какво да се праща.
# Скрита от екипа страница се връща само от екипа.
HIDDEN_BY_TEAM = "hidden_by_team"
# Нещо задължително още липсва (виж owner_page.missing_for_approval).
INCOMPLETE = "incomplete"
# От кои състояния собственикът изпраща.
SENDABLE = frozenset({BusinessStatus.DRAFT, BusinessStatus.RETURNED})


def submit(business: Business, missing: list[str]) -> str:
    """Изпраща страницата за одобрение: чернова или върната става „чака преглед“.

    `business` е заключеният ред в отворена операция към базата, а `missing` —
    какво още липсва, сметнато под същото заключване. Връща DONE, SAME (вече
    чака), REFUSED (одобрена), HIDDEN_BY_TEAM или INCOMPLETE.
    """
    if business.status == BusinessStatus.PENDING:
        return SAME
    if business.status == BusinessStatus.HIDDEN:
        return HIDDEN_BY_TEAM
    if business.status not in SENDABLE:
        return REFUSED
    if missing:
        return INCOMPLETE
    business.status = BusinessStatus.PENDING
    business.submitted_at = timezone.now()
    business.save(update_fields=["status", "submitted_at", "updated_at"])
    return DONE


# Коя причина от дневника е за кое състояние. Само тези две: текстът им вече
# стига до собственика с писмото. Нищо друго от дневника не се показва.
SHOWN_REASONS = {
    BusinessStatus.RETURNED: AdminAction.BUSINESS_RETURNED,
    BusinessStatus.HIDDEN: AdminAction.BUSINESS_HIDDEN,
}


def last_reason(business: Business) -> AdminAction | None:
    """Решението, заради което страницата е върната или скрита — докато е такава."""
    action = SHOWN_REASONS.get(business.status)
    return None if action is None else _newest(business, action)


def _newest(business: Business, action: str) -> AdminAction | None:
    rows = AdminAction.objects.filter(
        target_type=Business._meta.label_lower, target_id=str(business.pk), action=action
    )
    return rows.order_by("-created_at", "-id").first()


def _tell_the_owner(
    business: Business,
    letter: str,
    reason: str,
    *,
    change_dropped: str = "",
    town_before: City | None = None,
) -> None:
    # Тук, а не горе: coverage.py стига до този файл през owner_page.py.
    from . import coverage

    # Примерните фирми са на адрес, на който никой не чете.
    if business.is_demo:
        return
    owner = business.owner
    context = {
        "firm": business.name,
        "reason": reason,
        # „Одобрена“ не значи „видима“: писмото не обещава повече, отколкото е.
        "listed": Business.objects.approved().filter(pk=business.pk).exists(),
        # Състоянието на отпадналата с това решение промяна: "waiting", "returned" или "".
        "change_dropped": change_dropped,
        # Старият град е отпаднал от „Къде работите“ заедно със смяната: казва се.
        "town": business.city.name,
        "left_town": town_before.name
        if town_before and coverage.leaves_out(business, town_before)
        else "",
    }
    mail.send_later(letter, owner.email, context, language=owner.language)
