"""Отговорите за сватбата, чакащи в новия профил (User.wedding_answers).

Единственото място, което чете и пише колоната. Лични данни са: не влизат в
таблото, в дневника, в писмата и в отговор към друг човек. Стават сватба само
след потвърден имейл; правилата са тези на сватбата (weddings.from_answers).

Колко дни чакат, казва числото wedding_answers_keep_days в core.Setting,
броено от регистрацията (date_joined); 0 — не се пазят. Часовник няма: старите
не се четат и се трият при всяка регистрация, при всяко качване
(sweep_wedding_answers) и с purge_unverified_accounts. На мястото на изтрити
чакащи отговори в непотвърден профил остава само {"expired": true} — без лични
данни, за да чуе човекът при потвърждаването, че вече не се пазят. Същата
отметка се записва и когато срокът е 0 или екипът даде нова парола (discarded).

До отговорите стои „agreed“ — съгласието (terms_accepted_at) на регистрацията,
която ги е пратила. Друга регистрация го сменя, затова отговори с чуждо „agreed“
не са на този човек: не се четат и не стават сватба. Така е и когато заменилият
код не знае за колоната (стар код по време на качване или след връщане назад).
"""

import logging
from datetime import UTC, datetime, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.exceptions import Denied
from apps.core.services import get_setting

from .models import User

KEEP_DAYS_KEY = "wedding_answers_keep_days"
KEEP_DAYS_DEFAULT = 30  # само ако редът липсва в базата
# По-голямо число (грешка при писане в таблото) излиза от календара и би спряло
# всяка регистрация.
KEEP_DAYS_MOST = 3650

logger = logging.getLogger(__name__)


def keep_days() -> int:
    return min(max(get_setting(KEEP_DAYS_KEY, KEEP_DAYS_DEFAULT) or 0, 0), KEEP_DAYS_MOST)


def _cutoff():
    return timezone.now() - timedelta(days=keep_days())


def _fresh(user) -> bool:
    return keep_days() > 0 and user.date_joined >= _cutoff()


def _stamp(agreed_at: datetime | None) -> str:
    return agreed_at.astimezone(UTC).isoformat() if agreed_at else ""


def packed(wedding: dict | None, agreed_at: datetime) -> dict | None:
    """Стойността за колоната при регистрация; None — не са пратени отговори.

    `agreed_at` е съгласието от същата регистрация. При срок 0 се пази само
    отметката, че отговорите не се пазят: потвърждаването го казва на човека.
    """
    if wedding is None:
        return None
    if keep_days() == 0:
        return {"expired": True}
    return {"wedding": wedding, "agreed": _stamp(agreed_at)}


def _is_foreign(user) -> bool:
    """Чакащи отговори, пратени от друга регистрация за същия имейл."""
    stored = user.wedding_answers or {}
    return "wedding" in stored and stored.get("agreed") != _stamp(user.terms_accepted_at)


def waiting(user) -> dict | None:
    """Чакащите отговори; None — няма, станали са сватба, стари са или са чужди.

    Профил, който екипът е направил фирмен, няма отговори за сватба.
    """
    if not user.is_personal:
        return None
    stored = user.wedding_answers
    if not stored or "wedding" not in stored or _is_foreign(user) or not _fresh(user):
        return None
    return stored["wedding"]


def state(user) -> str:
    """„“, „waiting“ или „saved“ — за /api/auth/me/. За фирмен профил — винаги „“."""
    if not user.is_personal:
        return ""
    if waiting(user) is not None:
        return "waiting"
    stored = user.wedding_answers or {}
    return "saved" if stored.get("saved") and _fresh(user) else ""


def _store(user, value) -> None:
    user.wedding_answers = value
    user.save(update_fields=["wedding_answers"])


def clear(user) -> None:
    if user.wedding_answers is not None:
        _store(user, None)


def discarded(user) -> dict | None:
    """Стойността за колоната, когато отговорите на непотвърден профил се изхвърлят.

    Остава само отметката: „Проверете пощата“ е обещала на човека, че ще чуе, ако
    вече ги няма. Отговори от чужда регистрация не са негови — за тях нищо не се казва.
    """
    stored = user.wedding_answers or {}
    if "expired" in stored or ("wedding" in stored and not _is_foreign(user)):
        return {"expired": True}
    return None


def make_wedding(user) -> str | None:
    """Прави сватбата от чакащите отговори на потвърден личен профил.

    None — няма какво; „saved“ — направена е; „kept“ — не може, отговорите
    остават; „expired“ — чакали са твърде дълго и вече ги няма. Потвърждаването
    на имейла никога не пада заради тях.
    """
    # demo.py внася services, а той — този файл; weddings внася accounts.
    from apps.weddings import from_answers

    from .demo import is_demo_account

    if not user.is_personal or not user.email_verified or is_demo_account(user):
        return None
    stored = user.wedding_answers or {}
    if _is_foreign(user):
        # Този човек не е пращал отговори: маха ги и не му казва нищо за тях.
        clear(user)
        return None
    data = waiting(user)
    if data is None:
        if "wedding" in stored or "expired" in stored:
            clear(user)
            return "expired"
        return None
    try:
        with transaction.atomic():
            from_answers.make(user, data)
            _store(user, {"saved": True})
    except (ValidationError, Denied):
        user.wedding_answers = stored
        return "kept"
    except Exception as error:
        # САМО името на класа: текстът на грешка от базата носи целия ред.
        logger.error("Wedding from answers was not made: %s", type(error).__name__)
        user.wedding_answers = stored
        return "kept"
    return "saved"


def sweep(*, dry_run: bool = False) -> int:
    """Трие отговорите, чакали по-дълго от срока; връща колко реда са.

    Отметката „вече не се пазят“ остава само до потвърждаването: в потвърден
    профил никой не я чете.
    """
    rows = User.objects.filter(wedding_answers__isnull=False)
    if keep_days() > 0:
        rows = rows.filter(date_joined__lt=_cutoff())
    waits = Q(wedding_answers__has_key="wedding")
    pending = rows.filter(waits, email_verified_at=None)
    done = rows.filter(
        Q(wedding_answers__has_key="saved") | waits & Q(email_verified_at__isnull=False)
    )
    if dry_run:
        return pending.count() + done.count()
    return pending.update(wedding_answers={"expired": True}) + done.update(wedding_answers=None)
