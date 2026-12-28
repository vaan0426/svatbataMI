"""Входът с ключ (JWT) — и правилото, че пробният профил само гледа.

Това е единственото място, което пази пробния профил: класът е входът по
подразбиране за всички адреси (REST_FRAMEWORK → DEFAULT_AUTHENTICATION_CLASSES),
затова важи и за всеки бъдещ адрес, без той да прави нищо. Проба в
apps/accounts/tests_demo.py обхожда всички адреси на /api/ и пази това.

Влезлият пробен профил (demo.is_demo_account) може да гледа (GET, HEAD,
OPTIONS). Всяка друга заявка — нова сватба, промяна на профила, изход от
всички устройства и всичко, което предстои — получава 403 с код
demo_read_only. Без изключенията по-долу пробният профил не би могъл да
излезе или да поднови входа си.
"""

from rest_framework.permissions import SAFE_METHODS
from rest_framework_simplejwt.authentication import JWTAuthentication

from apps.core.exceptions import DemoReadOnly

from .demo import is_demo_account

# Адресите (имената им в urls.py), които пробният профил може да вика и с
# POST: подновяване и проверка на входа и изход. Днес от тях има само
# подновяването — то и без това не пита кой е влязъл.
ALLOWED_FOR_DEMO = frozenset({"auth-token-refresh", "auth-token-verify", "auth-logout"})


def _url_name(request) -> str:
    match = getattr(request, "resolver_match", None)
    return getattr(match, "url_name", "") or ""


class DemoAwareJWTAuthentication(JWTAuthentication):
    """Входът с ключ на simplejwt; влезлият пробен профил не може да променя нищо."""

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user = result[0]
        if (
            request.method not in SAFE_METHODS
            and is_demo_account(user)
            and _url_name(request) not in ALLOWED_FOR_DEMO
        ):
            raise DemoReadOnly()
        return result
