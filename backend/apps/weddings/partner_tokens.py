"""Личната връзка на поканата към другия от двойката.

Не се пази: смята се от случайното `nonce` на поканата, имейла и тайния ключ
(SECRET_KEY). Смяна на ключа спира всички отворени връзки. Тук нищо не се
записва в дневник.
"""

import re

from django.conf import settings
from django.utils.crypto import constant_time_compare, salted_hmac

from .models import PartnerInvitation

# Само малки букви и цифри: без знак в края, който поща или чат да отрежат.
_SHAPE = re.compile(r"[0-9a-f]{64}")
_SALT = "weddings.partner_invitation"
# Страницата на сайта (frontend/src/lib/routes.ts, invitationPath).
PAGE = "/zaedno"


def token_of(invitation) -> str:
    signed = salted_hmac(_SALT, f"{invitation.nonce}|{invitation.email}", algorithm="sha256")
    return invitation.nonce + signed.hexdigest()[:32]


def link_of(invitation) -> str:
    return f"{settings.FRONTEND_URL}{PAGE}/{token_of(invitation)}"


def find_by_token(raw) -> PartnerInvitation | None:
    """Поканата на тази връзка; каквото и да не е наред — None."""
    if not isinstance(raw, str) or not _SHAPE.fullmatch(raw):
        return None
    invitation = PartnerInvitation.objects.filter(nonce=raw[:32]).first()
    if invitation is None or not constant_time_compare(token_of(invitation), raw):
        return None
    return invitation
