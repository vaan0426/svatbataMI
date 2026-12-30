"""Отговорът на „кой съм аз“ (GET /api/auth/me/).

По него лицевата част решава какво да покаже: кои са моите сватби и какво
мога във всяка, кои са моите фирми и какво е отворено от платеното.

Нищо тук не решава само: сватбите идват от `Wedding.objects.visible_to`,
фирмите — от `Business.objects.managed_by`, правата — от apps/weddings/rights.py,
платеното — от apps/plans/services.py. Двете места не се смесват: за сватбите
не се пита чия е фирмата, а за фирмите не се пита кой е поканен в сватба.

Заявките към базата не растат с броя на частите (plans.Feature): броячите за
всички сватби идват с една заявка, а платеното струва по две на сватба или фирма.
"""

from django.db.models import Exists, OuterRef

from apps.directory.models import Business, BusinessStatus
from apps.directory.page_changes import changed_fields
from apps.plans.services import access_for, usage_for_many
from apps.weddings.models import Wedding
from apps.weddings.rights import rights_for

from . import answers
from .demo import is_demo_account

# Фирмите още нямат екип: който управлява фирмата, е собственикът ѝ.
BUSINESS_OWNER = "owner"
# Положенията на плана, които екраните познават, са четири: none, provisional,
# active, read_only. Пакет, на който е свършило и времето за гледане
# („expired“ в plans.services), за екраните е „няма платено“; кодът на плана
# остава този на свършилия пакет — по него екранът може да каже „пакетът ви
# свърши“.
SHOWN_STATES = {"expired": "none"}


def shown_state(state: str | None) -> str | None:
    return SHOWN_STATES.get(state, state)


def who_am_i(user) -> dict:
    return {
        "user": _user(user),
        "weddings": _weddings(user),
        "businesses": _businesses(user),
    }


def _user(user) -> dict:
    return {
        "id": user.pk,
        "email": user.email,
        "names": {"first_name": user.first_name, "last_name": user.last_name},
        "is_staff": user.is_staff,
        "email_verified": user.email_verified,
        # По вида на профила сайтът решава кой е първият екран след входа.
        "account_kind": user.account_kind,
        "role": user.role,
        "firm_kind": user.firm_kind,
        "phone": user.phone,
        "country": user.country,
        "language": user.language,
        # Пробният профил само гледа: сайтът не показва форми и бутони, които
        # променят нещо (сървърът ги отказва с demo_read_only).
        "is_demo": is_demo_account(user),
        # Само дума: "", "waiting" или "saved" — никога самите отговори.
        "wedding_answers": answers.state(user),
    }


def _features(access, usage: dict) -> dict:
    """част -> {mode, limit, used}; `used` е None, докато частта няма какво да брои."""
    return {key: {**part, "used": usage.get(key)} for key, part in access.features().items()}


def _change_state(business) -> str:
    change = getattr(business, "page_change", None)
    if change is None or business.status != BusinessStatus.APPROVED:
        return ""
    return change.state if changed_fields(business, change) else ""


def _weddings(user) -> list[dict]:
    weddings = list(Wedding.objects.visible_to(user).in_order())
    usage = usage_for_many(weddings=weddings)
    shown = []
    for wedding in weddings:
        rights = rights_for(wedding, user)
        access = access_for(wedding=wedding)
        shown.append(
            {
                "id": wedding.pk,
                "title": wedding.title,
                "date": wedding.date,
                "my_role": rights.my_role,
                "rights": rights.as_list(),
                "plan": {
                    "code": access.plan_code,
                    "state": shown_state(access.state),
                    "valid_until": access.valid_until,
                },
                "features": _features(access, usage[wedding.pk]),
            }
        )
    return shown


def _businesses(user) -> list[dict]:
    # „Одобрена“ не значи „видима“: видът, модулът му или градът може да са
    # спрени. Правилото е това на approved() и идва със самата заявка за фирмите.
    listed = Business.objects.approved().filter(pk=OuterRef("pk"))
    mine = Business.objects.managed_by(user).select_related("page_change")
    mine = mine.annotate(is_listed=Exists(listed))
    businesses = list(mine.order_by("name", "id"))
    usage = usage_for_many(businesses=businesses)
    shown = []
    for business in businesses:
        access = access_for(business=business)
        shown.append(
            {
                "id": business.pk,
                "name": business.name,
                "category": business.category,
                "status": business.status,
                "my_role": BUSINESS_OWNER,
                # Виждат ли я младоженците сега — и дали страницата ѝ се отваря.
                "is_listed": business.is_listed,
                # Нови име, град или адрес: "", "waiting" или "returned".
                "change_state": _change_state(business),
                # Включеното платено: една фирма може да има няколко наведнъж.
                "entitlements": [
                    {
                        "code": grant.entitlement.plan.code,
                        "state": shown_state(grant.state),
                        "valid_until": grant.until,
                    }
                    for grant in access.grants
                    if grant.state is not None
                ],
                "features": _features(access, usage[business.pk]),
                # Модулите по бранш идват по-късно.
                "modules": [],
            }
        )
    return shown
