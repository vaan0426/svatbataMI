"""Кой е посетителят — единственото място, което решава адреса му за броенето на опитите.

Всички броячи на сървъра (входът, регистрацията, писмата, търсачката, входът
в таблото) питат тук. Никой друг файл не внася броячите на DRF направо —
проба в apps/core/tests.py пази това.

Как се решава:
1. Заявка от сървъра на сайта (Next.js): носи верния ключ в заглавката
   X-Frontend-Key (settings.FRONTEND_PROXY_KEY; сравнява се за едно и също
   време, каквото и да е подадено) и истински адрес в X-Client-IP. Тогава
   посетителят е този адрес: сайтът го е видял, а иначе всички посетители
   биха делили брояча на самия сайт.
2. Всичко останало: както досега — от края на X-Forwarded-For, толкова назад,
   колкото посредника има пред сървъра (NUM_PROXIES), иначе REMOTE_ADDR.
   X-Client-IP без верния ключ не значи нищо: иначе всеки би изключил
   броенето, като си измисля нов адрес за всяка заявка.

Общите заявки на сайта: с верния ключ, но без X-Client-IP. Такива са
търсенето, страницата на фирма, градовете и видовете — сайтът ги пази и ги
дава на всички посетители, затова не са на един посетител. Те не се броят в
anon и user (там всички биха делили брояча на адреса на сайта и един човек с
много различни търсения би го изчерпал за всички), а в свой брояч „website“
с висока граница (WebsiteRateThrottle).
"""

import hmac
import ipaddress

from django.conf import settings
from rest_framework import throttling

# Заглавките, както ги вижда Django (request.META).
KEY_HEADER = "HTTP_X_FRONTEND_KEY"
CLIENT_IP_HEADER = "HTTP_X_CLIENT_IP"
# Най-дългият запис на адрес (IPv6 с IPv4 накрая) — по-дълго не се и чете.
LONGEST_ADDRESS = 45


def from_trusted_website(request) -> bool:
    """Носи ли заявката верния ключ на сървъра на сайта. Празен ключ не важи за никого."""
    key = settings.FRONTEND_PROXY_KEY or ""
    given = request.META.get(KEY_HEADER, "")
    if not key or not given:
        return False
    return hmac.compare_digest(given.encode("utf-8"), key.encode("utf-8"))


def client_ip(request) -> str | None:
    """Адресът от X-Client-IP, ако е истински адрес; иначе None."""
    value = request.META.get(CLIENT_IP_HEADER, "").strip()
    if not value or len(value) > LONGEST_ADDRESS:
        return None
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


def shared_website_request(request) -> bool:
    """Обща заявка на сайта: с верния ключ, но без адрес на посетител."""
    return from_trusted_website(request) and client_ip(request) is None


def visitor_address(request) -> str:
    """Адресът, по който се броят опитите на този посетител."""
    if from_trusted_website(request):
        address = client_ip(request)
        if address:
            return address
    # Досегашното правило на DRF (NUM_PROXIES, после REMOTE_ADDR).
    return throttling.BaseThrottle().get_ident(request)


class VisitorMixin:
    """Брояч, който пита visitor_address() кой е посетителят."""

    def get_ident(self, request):
        return visitor_address(request)


class AnonRateThrottle(VisitorMixin, throttling.AnonRateThrottle):
    """Заявките без вход — по посетител. Общите заявки на сайта не се броят тук."""

    def get_cache_key(self, request, view):
        if shared_website_request(request):
            return None
        return super().get_cache_key(request, view)


class UserRateThrottle(VisitorMixin, throttling.UserRateThrottle):
    """Заявките с вход — по човек; без вход — по посетител.

    Общите заявки на сайта не се броят тук.
    """

    def get_cache_key(self, request, view):
        if shared_website_request(request):
            return None
        return super().get_cache_key(request, view)


class WebsiteRateThrottle(VisitorMixin, throttling.SimpleRateThrottle):
    """Само общите заявки на сайта — в свой брояч „website“ с висока граница.

    Броят се по адреса на сървъра на сайта (каквото вижда visitor_address).
    """

    scope = "website"

    def get_cache_key(self, request, view):
        if not shared_website_request(request):
            return None
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class ScopedRateThrottle(VisitorMixin, throttling.ScopedRateThrottle):
    """Отделен брояч за едно действие (вход, регистрация) — по посетител."""


class SimpleRateThrottle(VisitorMixin, throttling.SimpleRateThrottle):
    """Основа за брояч извън DRF (входът в таблото на екипа)."""
