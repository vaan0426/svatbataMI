"""Единствената врата на сървъра към услугата за адреси (Nominatim, OpenStreetMap).

Навън тръгват само адресът и градът на фирма и заглавката User-Agent с името на
сайта и адреса му. Никакво име на фирма, човек, телефон или имейл и нищо за
двойки, гости или посетители. Мрежата се пипа само в `_fetch`; при пробите тя
отказва, за да не излезе нито една заявка.

Кога се пита, колко често и кой отговор се приема, решава places.py.
"""

import json
import math
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from django.conf import settings

TIMEOUT_SECONDS = 5
# Повече от толкова не се чете: отговорът с един резултат е под два килобайта.
MAX_BYTES = 64 * 1024


class NetworkNotAllowed(RuntimeError):
    """Проба е стигнала до истинската услуга — `_fetch` не е подменен."""


class GeocoderError(Exception):
    """Услугата не даде отговор, който може да се ползва.

    `kind` е само видът на грешката („HTTP 429“, „TimeoutError“) — никога
    адресът, за който е питано.
    """

    def __init__(self, kind: str):
        super().__init__(kind)
        self.kind = kind


@dataclass(frozen=True)
class Answer:
    latitude: float
    longitude: float
    # Колко точен е резултатът по скалата на Nominatim: 26 и нагоре е улица
    # или сграда, по-малко — квартал, село или град.
    rank: int


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """Пренасочване не се следва — нито към друг сървър, нито към http.

    Отговорът 3xx излиза като HTTPError и търсенето е неуспешно.
    """

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _fetch(url: str, headers: dict, timeout: float) -> bytes:
    """Единственото място, което отваря връзка навън."""
    if settings.TESTING:
        raise NetworkNotAllowed(
            "A test reached the real address service. Replace apps.directory.geocoder._fetch."
        )
    if not url.startswith("https://"):
        raise ValueError("https only")
    opener = urllib.request.build_opener(_NoRedirects)
    with opener.open(urllib.request.Request(url, headers=headers), timeout=timeout) as response:
        # Един байт отгоре, за да се познае твърде голям отговор.
        return response.read(MAX_BYTES + 1)


def search(query: str, box: tuple[float, float, float, float]) -> Answer | None:
    """Най-добрият резултат за адреса в правоъгълника около града; None — няма.

    `box` е както от apps.core.geo.bounding_box: (мин. ширина, макс. ширина,
    мин. дължина, макс. дължина). Една заявка, без повторни опити. Всяка
    неуспешна заявка и всеки неразбран отговор са GeocoderError.
    """
    min_lat, max_lat, min_lon, max_lon = box
    params = {
        "format": "jsonv2",
        "limit": 1,
        "countrycodes": "bg",
        "accept-language": "bg",
        "addressdetails": 0,
        "q": query,
        "viewbox": f"{min_lon:.6f},{max_lat:.6f},{max_lon:.6f},{min_lat:.6f}",
        "bounded": 1,
    }
    url = f"{settings.GEOCODER_URL}/search?{urllib.parse.urlencode(params)}"
    headers = {"User-Agent": settings.GEOCODER_USER_AGENT, "Accept": "application/json"}
    try:
        body = _fetch(url, headers, TIMEOUT_SECONDS)
    except NetworkNotAllowed:
        raise
    except urllib.error.HTTPError as error:
        raise GeocoderError(f"HTTP {error.code}") from None
    except Exception as error:
        # Само видът: описанието на грешката може да носи адреса.
        raise GeocoderError(type(error).__name__) from None
    if len(body) > MAX_BYTES:
        raise GeocoderError("answer too large")
    return _first_answer(body)


def _first_answer(body: bytes) -> Answer | None:
    try:
        rows = json.loads(body)
        if not isinstance(rows, list):
            raise GeocoderError("broken answer")
        if not rows:
            return None
        row = rows[0]
        answer = Answer(float(row["lat"]), float(row["lon"]), int(row["place_rank"]))
    except (ValueError, TypeError, KeyError, OverflowError, RecursionError):
        raise GeocoderError("broken answer") from None
    on_earth = (
        math.isfinite(answer.latitude)
        and math.isfinite(answer.longitude)
        and -90 <= answer.latitude <= 90
        and -180 <= answer.longitude <= 180
    )
    if not on_earth:
        raise GeocoderError("broken answer")
    return answer
