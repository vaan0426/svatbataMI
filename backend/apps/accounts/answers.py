"""Отговорите за сватбата, чакащи в новия профил (User.wedding_answers).

Единственото място, което чете и пише колоната. Лични данни са: не влизат в
таблото, в дневника, в писмата и в отговор към друг човек. Стават сватба само
след потвърден имейл; правилата са тези на сватбата (weddings.from_answers).

Колко дни чакат, казва числото wedding_answers_keep_days в core.Setting,
броено от регистрацията (date_joined); 0 — не се пазят. Часовник няма: старите
не се четат и се трият при всяка регистрация и с purge_unverified_accounts.
"""

import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.exceptions import Denied
from apps.core.services import get_setting

from .models import User

KEEP_DAYS_KEY = "wedding_answers_keep_days"
KEEP_DAYS_DEFAULT = 30  # само ако редът липсва в базата

logger = logging.getLogger(__name__)


def keep_days() -> int:
    return max(get_setting(KEEP_DAYS_KEY, KEEP_DAYS_DEFAULT) or 0, 0)


def _cutoff():
    return timezone.now() - timedelta(days=keep_days())


def _fresh(user) -> bool:
    return keep_days() > 0 and user.date_joined >= _cutoff()


def packed(wedding: dict | None) -> dict | None:
    """Стойността за колоната при регистрация; None — няма какво да се пази."""
    if wedding is None or keep_days() == 0:
        return None
    return {"wedding": wedding}


def waiting(user) -> dict | None:
    """Чакащите отговори; None — няма, вече са станали сватба или са стари."""
    stored = user.wedding_answers
    if not stored or "wedding" not in stored or not _fresh(user):
        return None
    return stored["wedding"]


def state(user) -> str:
    """„“, „waiting“ или „saved“ — за /api/auth/me/."""
    stored = user.wedding_answers
    if not stored or not _fresh(user):
        return ""
    return "saved" if stored.get("saved") else "waiting"


def _store(user, value) -> None:
    user.wedding_answers = value
    user.save(update_fields=["wedding_answers"])


def clear(user) -> None:
    if user.wedding_answers is not None:
        _store(user, None)


def make_wedding(user) -> str | None:
    """Прави сватбата от чакащите отговори на потвърден личен профил.

    None — няма какво; „saved“ — направена е; „kept“ — не може, отговорите
    остават. Потвърждаването на имейла никога не пада заради тях.
    """
    # demo.py внася services, а той — този файл; weddings внася accounts.
    from apps.weddings import from_answers

    from .demo import is_demo_account

    if not user.is_personal or not user.email_verified or is_demo_account(user):
        return None
    data = waiting(user)
    if data is None:
        return None
    try:
        with transaction.atomic():
            from_answers.make(user, data)
            _store(user, {"saved": True})
    except (ValidationError, Denied):
        user.wedding_answers = {"wedding": data}
        return "kept"
    except Exception as error:
        # САМО името на класа: текстът на грешка от базата носи целия ред.
        logger.error("Wedding from answers was not made: %s", type(error).__name__)
        user.wedding_answers = {"wedding": data}
        return "kept"
    return "saved"


def sweep(*, dry_run: bool = False) -> int:
    """Трие отговорите, чакали по-дълго от срока; връща колко реда са."""
    rows = User.objects.filter(wedding_answers__isnull=False)
    if keep_days() > 0:
        rows = rows.filter(date_joined__lt=_cutoff())
    return rows.count() if dry_run else rows.update(wedding_answers=None)
