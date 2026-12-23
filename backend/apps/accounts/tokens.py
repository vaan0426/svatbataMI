"""Връзките от писмата: потвърждаване на имейла и нова парола.

Ключът във връзката е подписан от сървъра (django.core.signing) и носи
времето си — за него няма таблица в базата. Важи определен брой часове
(числата са в core.Setting) и спира по-рано, щом се смени това, за което е
издаден:

- за потвърждаване — докато профилът е със същия имейл;
- за нова парола — само докато паролата е старата, тоест веднъж.

Ключ за едното не върши работа за другото.
"""

from datetime import timedelta

from django.core import signing
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.core.services import get_setting

from .models import User

VERIFY_EMAIL = "verify-email"
RESET_PASSWORD = "reset-password"

# Колко часа важи връзката — ключът на числото в core.Setting.
LIFETIME_SETTINGS = {
    VERIFY_EMAIL: "verify_email_link_hours",
    RESET_PASSWORD: "password_reset_link_hours",
}


class BadToken(Exception):
    """Ключът е изтекъл, подправен, за друго или вече е използван."""


def lifetime_hours(purpose: str) -> int | None:
    return get_setting(LIFETIME_SETTINGS[purpose])


def _salt(purpose: str) -> str:
    return f"accounts.tokens.{purpose}"


def _fingerprint(user, purpose: str) -> str:
    """Отпечатък на това, за което е издаден ключът. Сменя ли се, ключът спира."""
    parts = [str(user.pk), user.email]
    if purpose == RESET_PASSWORD:
        parts.append(user.password)
    return salted_hmac(_salt(purpose), "|".join(parts), algorithm="sha256").hexdigest()[:32]


def make_token(user, purpose: str) -> str:
    return signing.dumps({"u": user.pk, "f": _fingerprint(user, purpose)}, salt=_salt(purpose))


def read_token(token: str, purpose: str) -> User:
    """Човекът, за когото е издаден ключът; BadToken, ако ключът не важи."""
    hours = lifetime_hours(purpose)
    if not hours:
        # Без число в таблото няма как да се каже докога важи връзката.
        raise BadToken
    try:
        data = signing.loads(token, salt=_salt(purpose), max_age=timedelta(hours=hours))
        user = User.objects.get(pk=data["u"], is_active=True)
        fingerprint = str(data["f"])
    except (signing.BadSignature, User.DoesNotExist, KeyError, TypeError, ValueError):
        raise BadToken from None
    if not constant_time_compare(fingerprint, _fingerprint(user, purpose)):
        raise BadToken
    return user
