"""Едно място, което отговаря „какво е отворено за тази сватба или фирма“.

    access = access_for(wedding=wedding)
    access.mode("guest_details")       # "off" | "read" | "full"
    access.limit("guest_details")      # число, или None = без граница
    access.require("budget_detailed", write=True)                # 403 feature_locked
    access.require_room("invitations", usage_for("invitations", wedding=wedding))
                                                                 # 403 limit_reached
    usage_for_many(weddings=[wedding])  # всички броячи наведнъж: {номер: {част: брой}}

Правилата:
- без включено платено важи безплатният план;
- запис, който никога не е бил действащ (само заявен или отворен пробно и
  непотвърден), не се брои за платено — и когато е отбелязан като „свършил“
  или „върнати пари“;
- няколко включени платени се събират: печели по-голямото число, а „без
  граница“ печели над всяко число;
- пакетът за сватбата свършва по обяд на деня след сватбата (по часовника на
  държавата), но не по-късно от тавана на плана; после остава само за гледане
  още известно време и накрая се затваря;
- платено, спряно преди да е минал денят на сватбата (от екипа, с върнати
  пари или от тавана на плана), никога не оставя по-малко от безплатния план:
  каквото той дава, остава отворено; останалото е само за гледане;
- платеното на фирма след края си остава за гледане без срок, а безплатното
  ѝ си остава отворено.

Всички числа (граници, дни, часове) идват от плановете и от core.Setting —
в кода няма нито едно от тях.
Сметката (budget.services.summarize) не пита това място: тя е вярна за всички.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, IntegerField, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core import mail
from apps.core.exceptions import Denied
from apps.core.services import all_settings, country_time_zone, get_setting
from apps.directory.models import Business
from apps.guests.models import Guest, Invitation, RsvpStatus
from apps.weddings.models import MemberRole, Wedding, WeddingMember

from .models import (
    Audience,
    Billing,
    Entitlement,
    EntitlementStatus,
    FeatureKind,
    Plan,
    PlanFeature,
)

# Какво може човек в една част.
OFF = "off"
READ = "read"
FULL = "full"

# В какво положение е едно включено платено към даден момент. Освен FULL и READ:
PENDING = "pending"  # не се брои: само заявка, още не е започнало или пробата е изтекла
CLOSED = "closed"  # свършило е и времето за гледане също

NOTHING = (OFF, 0)

# Състоянията, които изобщо могат да отворят нещо; заявката сама не отваря.
COUNTED_STATUSES = (
    EntitlementStatus.PROVISIONAL,
    EntitlementStatus.ACTIVE,
    EntitlementStatus.ENDED,
    EntitlementStatus.REFUNDED,
)
# „Свършило“ и „върнати пари“ се броят само ако записът някога е бил действащ.
OVER_STATUSES = (EntitlementStatus.ENDED, EntitlementStatus.REFUNDED)


class PlanDenied(Denied):
    """Отказ 403, който носи кода си и в отговора — по него лицевата част
    решава какво да покаже („купи пакета“ или „стигнахте границата“)."""


class FeatureLocked(PlanDenied):
    default_code = "feature_locked"
    default_detail = _("This is part of the paid plan.")


class LimitReached(PlanDenied):
    default_code = "limit_reached"
    default_detail = _("You have reached the limit of your plan.")


class NeedsStaff(PlanDenied):
    default_code = "needs_staff"
    default_detail = _("Only our team can make this change. Please contact us.")


@dataclass(frozen=True)
class Grant:
    """Едно включено платено и положението му към момента на питането."""

    entitlement: Entitlement
    phase: str  # FULL | READ | CLOSED | PENDING
    until: datetime | None  # докога трае това положение; None = няма край
    # Важи ли още безплатният план до свършило платено (READ, CLOSED). Не —
    # само когато пакетът на сватбата е свършил по своя ред, след деня ѝ:
    # тогава всичко от него е за гледане и после се затваря. Спряно по-рано
    # платено не оставя по-малко от безплатното.
    free_stays: bool = True

    @property
    def state(self) -> str | None:
        """Положението накратко: "provisional", "active", "read_only" или
        "expired"; None — не се брои (само заявка или още не е започнало)."""
        if self.phase == PENDING:
            return None
        if self.phase == CLOSED:
            return "expired"
        if self.phase == READ:
            return "read_only"
        is_active = self.entitlement.status == EntitlementStatus.ACTIVE
        return "active" if is_active else "provisional"


def package_cutoff(day: date, country: str, grace_days: int, hour: int) -> datetime:
    """Кога се затваря пакетът за сватба на тази дата.

    В `hour` часа на деня след сватбата, плюс (grace_days − 1) дни, по
    часовника на държавата на сватбата.
    """
    local = datetime.combine(
        day + timedelta(days=grace_days),
        time(hour=min(max(hour, 0), 23)),
        tzinfo=country_time_zone(country),
    )
    return local.astimezone(dt_timezone.utc)


def effective_end(entitlement, *, wedding=None, cutoff_hour=None) -> datetime | None:
    """Кога свършва включеното платено; None = няма край.

    Смята се всеки път и никъде не се пази. Взема се най-ранното от:
    - края, написан на ръка от екипа (`ends_at`);
    - тавана на плана: началото + `max_valid_days`;
    - при плащане за период без написан край: началото + `period_days`;
    - при пакета за сватбата: затварянето след деня на сватбата.
    """
    plan = entitlement.plan
    ends = []
    if entitlement.ends_at is not None:
        ends.append(entitlement.ends_at)
    if plan.max_valid_days is not None:
        ends.append(entitlement.starts_at + timedelta(days=plan.max_valid_days))
    if plan.billing == Billing.PERIOD and entitlement.ends_at is None and plan.period_days:
        ends.append(entitlement.starts_at + timedelta(days=plan.period_days))
    day_close = wedding_day_close(entitlement, wedding=wedding, cutoff_hour=cutoff_hour)
    if day_close is not None:
        ends.append(day_close)
    return min(ends) if ends else None


def wedding_day_close(entitlement, *, wedding=None, cutoff_hour=None) -> datetime | None:
    """Кога се затваря денят на сватбата за този пакет; None — няма такъв ден.

    Това е краят „по своя ред“ на пакета за сватбата — без тавана на плана и
    без край, написан на ръка.
    """
    plan = entitlement.plan
    if plan.billing != Billing.ONE_TIME or not entitlement.wedding_id:
        return None
    wedding = wedding or entitlement.wedding
    # Датата, запомнена при включването; текущата дата на сватбата служи
    # само докато такава още не е запомнена.
    day = entitlement.covered_date or wedding.date
    if day is None:
        return None
    if cutoff_hour is None:
        cutoff_hour = get_setting("package_cutoff_hour", 0)
    return package_cutoff(day, wedding.country, plan.grace_days, cutoff_hour)


def _grant(entitlement, wedding, now, numbers) -> Grant:
    status = entitlement.status
    if status not in COUNTED_STATUSES or now < entitlement.starts_at:
        return Grant(entitlement, PENDING, None)
    if status in OVER_STATUSES and entitlement.activated_at is None:
        # Никога не е било действащо (отказана заявка, непотвърдено „Платих“):
        # сватбата не е платила нищо и остава на безплатния план.
        return Grant(entitlement, PENDING, None)

    cutoff_hour = numbers.get("package_cutoff_hour", 0)
    end = effective_end(entitlement, wedding=wedding, cutoff_hour=cutoff_hour)

    if status == EntitlementStatus.PROVISIONAL:
        # „Платих“: всичко е отворено за кратко, докато екипът провери превода.
        # Без потвърждение сватбата се връща към безплатния план.
        until = entitlement.starts_at + timedelta(hours=numbers.get("provisional_access_hours", 0))
        if end is not None:
            until = min(until, end)
        return Grant(entitlement, FULL, until) if now < until else Grant(entitlement, PENDING, None)

    if status == EntitlementStatus.ACTIVE and (end is None or now < end):
        return Grant(entitlement, FULL, end)

    # Свършило, спряно от екипа или с върнати пари: остава само за гледане.
    # За фирмите — без срок; за сватбата — определен брой дни след края.
    # Безплатният план спира да важи до него само след деня на сватбата.
    day_close = wedding_day_close(entitlement, wedding=wedding, cutoff_hour=cutoff_hour)
    free_stays = day_close is None or now < day_close
    if entitlement.wedding_id is None or end is None:
        return Grant(entitlement, READ, None, free_stays)
    read_until = end + timedelta(days=numbers.get("after_wedding_view_days", 0))
    if now < read_until:
        return Grant(entitlement, READ, read_until, free_stays)
    return Grant(entitlement, CLOSED, None, free_stays)


def _allowance(kind, enabled, limit):
    """Колко дава един ред от плана: 0 = нищо, число = до толкова, None = без граница."""
    if not enabled:
        return 0
    if kind == FeatureKind.SWITCH:
        return None
    return limit


def _widest(allowances):
    return None if None in allowances else max(allowances)


class Access:
    """Какво е отворено за една сватба или една фирма към даден момент."""

    def __init__(self, audience, features, grants, free_plan_code):
        self.audience = audience
        self._features = features
        # Всички включени платени с положението им — и тези, които не се броят.
        self.grants = grants
        self._free_plan_code = free_plan_code

    def mode(self, key: str) -> str:
        """Какво може човек в тази част: "off" — нищо, "read" — само гледа,
        "full" — гледа и променя. Непозната част е затворена."""
        return self._features.get(key, NOTHING)[0]

    def limit(self, key: str) -> int | None:
        """До колко броя; None = без граница; 0 = нищо.

        При „само гледане“ е None: границите не важат за гледането, показва
        се всичко въведено.
        """
        return self._features.get(key, NOTHING)[1]

    def features(self) -> dict[str, dict]:
        """Всички части наведнъж — за екрана „какво имам“."""
        return {
            key: {"mode": mode, "limit": limit}
            for key, (mode, limit) in sorted(self._features.items())
        }

    def require(self, key: str, write: bool = False) -> None:
        """Спира с 403 (feature_locked), ако частта е затворена — или, при
        `write=True`, ако е само за гледане."""
        mode = self.mode(key)
        if mode == OFF:
            raise FeatureLocked(feature=key, mode=mode)
        if write and mode == READ:
            raise FeatureLocked(_("This part is now for viewing only."), feature=key, mode=mode)

    def require_room(self, key: str, used: int) -> None:
        """Преди добавяне на още едно: спира с 403 (limit_reached), ако
        вече има `used` и границата е стигната."""
        self.require(key, write=True)
        limit = self.limit(key)
        if limit is not None and used >= limit:
            raise LimitReached(feature=key)

    def _leading(self) -> Grant | None:
        """Включеното платено, което определя положението в момента."""

        def rank(grant):
            is_active = grant.entitlement.status == EntitlementStatus.ACTIVE
            lasts = float("inf") if grant.until is None else grant.until.timestamp()
            return (
                grant.phase == FULL and is_active,
                grant.phase == FULL,
                grant.phase == READ,
                lasts,
            )

        counted = [grant for grant in self.grants if grant.phase != PENDING]
        return max(counted, key=rank) if counted else None

    @property
    def state(self) -> str:
        """Положението накратко.

        "none" — няма платено; "provisional" — отворено временно след „Платих“;
        "active" — платено и действащо; "read_only" — свършило, само за
        гледане; "expired" — свършило е и времето за гледане.
        """
        leading = self._leading()
        return leading.state if leading else "none"

    @property
    def valid_until(self) -> datetime | None:
        """Докога трае сегашното положение; None = няма край (или няма платено)."""
        leading = self._leading()
        return leading.until if leading else None

    @property
    def plan_code(self) -> str | None:
        leading = self._leading()
        return leading.entitlement.plan.code if leading else self._free_plan_code


def access_for(*, wedding=None, business=None, now=None) -> Access:
    """Какво е отворено за сватбата или за фирмата — подава се точно едното.

    Две заявки към базата, колкото и да са плановете и частите: включените
    платени и редовете от таблицата „план × част“. Числата от core.Setting
    са запомнени и не струват заявка (освен вътре в недовършена операция).
    `now` се подава само в пробите.
    """
    if (wedding is None) == (business is None):
        raise TypeError("access_for() takes exactly one of wedding= or business=.")
    now = now or timezone.now()
    if wedding is not None:
        audience, target = Audience.WEDDING, {"wedding": wedding}
    else:
        audience, target = Audience.BUSINESS, {"business": business}

    numbers = all_settings()
    entitlements = (
        Entitlement.objects.filter(**target, plan__audience=audience)
        .select_related("plan")
        .order_by("id")
    )
    grants = [_grant(entitlement, wedding, now, numbers) for entitlement in entitlements]
    counted = [grant for grant in grants if grant.phase != PENDING]

    rows = PlanFeature.objects.filter(
        Q(plan__audience=audience, plan__billing=Billing.FREE)
        | Q(plan_id__in={grant.entitlement.plan_id for grant in counted}),
        # Ред с част за другия вид клиент е грешка в данните и не дава нищо.
        feature__audience=audience,
    ).values_list(
        "plan_id",
        "plan__code",
        "plan__billing",
        "feature__key",
        "feature__kind",
        "enabled",
        "limit",
    )
    free = {}
    free_plan_code = None
    by_plan = {}
    for plan_id, code, billing, key, kind, enabled, limit in rows:
        allowance = _allowance(kind, enabled, limit)
        by_plan.setdefault(plan_id, {})[key] = allowance
        if billing == Billing.FREE:
            free[key] = allowance
            free_plan_code = code

    features = {}
    for key in {key for plan_rows in by_plan.values() for key in plan_rows}:
        base = free.get(key, 0)
        # Положенията на платените, които дават тази част.
        paid = {}
        # Важи ли още безплатният план до свършилите платени, които я дават.
        free_stays = True
        for grant in counted:
            allowance = by_plan.get(grant.entitlement.plan_id, {}).get(key, 0)
            if allowance != 0:
                paid.setdefault(grant.phase, []).append(allowance)
                if grant.phase != FULL and not grant.free_stays:
                    free_stays = False
        if FULL in paid:
            features[key] = (FULL, _widest([*paid[FULL], base]))
        elif free_stays and base != 0:
            # Няма действащо платено за тази част (или е спряно преди деня на
            # сватбата): безплатното си остава, никога по-малко от него.
            features[key] = (FULL, base)
        elif READ in paid:
            features[key] = (READ, None)
        else:
            features[key] = NOTHING
    return Access(audience, features, grants, free_plan_code)


def _per_wedding(rows, counted="pk", distinct=False):
    """Брой редове за сватбата от външната заявка — като израз, за да могат
    няколко броя да се вземат с една заявка."""
    numbers = (
        rows.filter(wedding=OuterRef("pk"))
        .order_by()
        .values("wedding")
        .annotate(number=Count(counted, distinct=distinct))
        .values("number")
    )
    return Coalesce(Subquery(numbers, output_field=IntegerField()), 0)


def guests_with_details():
    """Гостите, за които е въведено нещо повече от името.

    Подробностите са тези от списъка с платените части: телефон, имейл,
    отговор, меню, особености в храненето, маса. Списък само с имена е
    безплатен и не се брои.
    """
    return Guest.objects.without_partners().filter(
        ~Q(phone="")
        | ~Q(email="")
        | ~Q(rsvp=RsvpStatus.PENDING)
        | Q(menu_choice__isnull=False)
        | ~Q(dietary_note="")
        | Q(table__isnull=False)
    )


# Броячите, които съществуват днес. Част без брояч връща None.
WEDDING_COUNTERS = {
    # Гостите с подробности, не всички гости.
    "guest_details": lambda: _per_wedding(guests_with_details()),
    # Гостите с покана: една покана за цяло семейство се брои за толкова
    # души, колкото са в нея. Покана, към която още няма записан гост, е за
    # един човек — получателя ѝ.
    "invitations": lambda: (
        _per_wedding(Guest.objects.filter(invitation__isnull=False))
        + _per_wedding(Invitation.objects.filter(guests__isnull=True))
    ),
    # Масите, на които вече седи някой.
    "seating": lambda: _per_wedding(
        Guest.objects.filter(table__isnull=False), "table", distinct=True
    ),
    "helpers": lambda: _per_wedding(WeddingMember.objects.exclude(role=MemberRole.PARTNER)),
}
BUSINESS_COUNTERS = {}
USED = "used_"


def usage_for(key: str, *, wedding=None, business=None) -> int | None:
    """Колко е използвано от частта `key` (една заявка); None, ако още няма какво да се брои."""
    if (wedding is None) == (business is None):
        raise TypeError("usage_for() takes exactly one of wedding= or business=.")
    if wedding is not None:
        model, counters, target = Wedding, WEDDING_COUNTERS, wedding
    else:
        model, counters, target = Business, BUSINESS_COUNTERS, business
    counter = counters.get(key)
    if counter is None:
        return None
    return model.objects.filter(pk=target.pk).values_list(counter(), flat=True).get()


def usage_for_many(*, weddings=None, businesses=None) -> dict[int, dict[str, int]]:
    """Всички броячи за няколко сватби (или фирми) наведнъж: номер -> част -> брой.

    Най-много една заявка, колкото и да са сватбите и частите — за адреса
    „кой съм аз“. Част без брояч липсва в отговора.
    """
    if (weddings is None) == (businesses is None):
        raise TypeError("usage_for_many() takes exactly one of weddings= or businesses=.")
    if weddings is not None:
        model, counters, targets = Wedding, WEDDING_COUNTERS, weddings
    else:
        model, counters, targets = Business, BUSINESS_COUNTERS, businesses
    ids = [target.pk for target in targets]
    usage = {pk: {} for pk in ids}
    if ids and counters:
        # С представка, за да не съвпадне името на част с поле на модела.
        numbers = {f"{USED}{key}": counter() for key, counter in counters.items()}
        for row in model.objects.filter(pk__in=ids).values("pk", **numbers):
            usage[row["pk"]] = {key: row[f"{USED}{key}"] for key in counters}
    return usage


@transaction.atomic
def change_covered_date(
    entitlement, new_date: date, *, by, self_service: bool = False
) -> Entitlement:
    """Мести датата на платена сватба — и в пакета, и в самата сватба.

    Двойката може сама до `max_date_changes` пъти и с най-много
    `max_date_shift_days` дни наведнъж (числата са в core.Setting); извън това
    го прави само човек от екипа. Кой от двойката има право да поиска това,
    проверява адресът (API), който вика тази функция. С `self_service=True`
    границите важат за всеки — така вика адресът на сватбата: човек от екипа,
    който мести датата на собствената си сватба, е клиент като останалите.
    """
    if new_date is None:
        raise ValidationError(_("A paid wedding needs a date."))
    locked = Entitlement.objects.select_for_update().get(pk=entitlement.pk)
    if locked.wedding_id is None:
        raise ValidationError(_("Only a wedding package has a date."))
    if new_date != locked.covered_date:
        if self_service or not by.is_staff:
            if locked.date_changes >= get_setting("max_date_changes", 0):
                raise NeedsStaff(
                    _(
                        "The wedding date has already been moved. "
                        "Our team can move it again for you."
                    )
                )
            if locked.covered_date is not None:
                moved_by = abs((new_date - locked.covered_date).days)
                if moved_by > get_setting("max_date_shift_days", 0):
                    raise NeedsStaff(
                        _(
                            "The new date is too far from the old one. "
                            "Our team can move it for you."
                        )
                    )
        locked.covered_date = new_date
        locked.date_changes += 1
        locked.save(update_fields=["covered_date", "date_changes", "updated_at"])
    # През модела, не с update(): записът на сватбата мести и сроковете на задачите ѝ.
    wedding = Wedding.objects.select_for_update().get(pk=locked.wedding_id)
    wedding.date = new_date
    wedding.save(update_fields=["date", "updated_at"])
    entitlement.covered_date = locked.covered_date
    entitlement.date_changes = locked.date_changes
    return locked


def packages_in_force(wedding, now=None) -> list[Entitlement]:
    """Пакетите, които са отворени за сватбата в момента — пробно или действащо.

    Свършил пакет и пробно отваряне, което е изтекло без потвърждение, не са
    сред тях.
    """
    access = access_for(wedding=wedding, now=now)
    return [grant.entitlement for grant in access.grants if grant.phase == FULL]


def keep_package_rules(wedding, changes: dict, *, by) -> None:
    """Правилата на платената сватба при промяна на профила ѝ от двойката.

    `changes` е това, което двойката иска да смени (само полетата от заявката).
    Вика се преди записа и в една операция към базата с него.

    - След като пакетът е действащ, името на сватбата (имената на двамата) се
      сменя само от екипа — иначе платеното би минало към друга двойка.
    - Нова дата минава през `change_covered_date`: пакетът следва новата дата,
      а местенията са броени и ограничени.
    Сватба без отворен пакет се променя свободно.
    """
    new_title = changes.get("title", wedding.title)
    if new_title == wedding.title and "date" not in changes:
        return
    packages = packages_in_force(wedding)
    if not packages:
        return
    is_active = any(package.status == EntitlementStatus.ACTIVE for package in packages)
    if new_title != wedding.title and is_active:
        raise NeedsStaff(
            _("The names of a paid wedding are changed only by our team. Please contact us.")
        )
    if "date" in changes:
        for package in packages:
            change_covered_date(package, changes["date"], by=by, self_service=True)


def tell_paid_part_is_on(entitlement) -> None:
    """Писмото „платената част е включена“ — до собственика на сватбата или фирмата.

    Вика се от мястото, където платеното става действащо. Писмото не носи
    суми и имена, само връзка към сайта; тръгва след края на операцията.
    """
    target = entitlement.wedding if entitlement.wedding_id else entitlement.business
    owner = target.owner
    mail.send_later(
        "paid_part_on", owner.email, {"url": settings.FRONTEND_URL}, language=owner.language
    )


@transaction.atomic
def clone_plan(plan: Plan) -> Plan:
    """Копие на плана със същите части и числа и нов код.

    Така се променя план, който вече е купен: платилите остават на стария,
    а копието се редактира за новите.
    """
    if plan.billing == Billing.FREE:
        raise ValidationError(
            _("The free plan is not copied: it has no buyers, so edit it directly.")
        )
    copy = Plan.objects.create(
        code=_next_code(plan.code),
        audience=plan.audience,
        billing=plan.billing,
        period_days=plan.period_days,
        grace_days=plan.grace_days,
        max_valid_days=plan.max_valid_days,
        price=plan.price,
        currency=plan.currency,
    )
    PlanFeature.objects.bulk_create(
        PlanFeature(plan=copy, feature_id=row.feature_id, enabled=row.enabled, limit=row.limit)
        for row in plan.features.all()
    )
    return copy


def _next_code(code: str) -> str:
    """wedding_package → wedding_package_v2 → wedding_package_v3 …"""
    base, _sep, tail = code.rpartition("_v")
    if not (base and tail.isdigit()):
        base = code
    max_length = Plan._meta.get_field("code").max_length
    version = 2
    while True:
        suffix = f"_v{version}"
        candidate = base[: max_length - len(suffix)] + suffix
        if not Plan.objects.filter(code=candidate).exists():
            return candidate
        version += 1
