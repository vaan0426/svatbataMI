"""Числата на платформата (core.Setting) и часовете по държави.

Числата се четат оттук, не направо от базата: `get_setting("print_file_days")`.
Сменят се от таблото и затова в кода няма нито едно от тях.
"""

from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.cache import cache
from django.db import connection

from .models import Setting

SETTINGS_CACHE_KEY = "core.settings"
# Ключовете, с които екипът изключва цял модул: „module_on_ap“ = 0. Липсващ
# ключ (и всяко друго число) значи включен модул.
MODULE_SWITCH_PREFIX = "module_on_"
# Колко дълго един процес на сървъра помни числата. Процесът, в който е
# направена промяната, я вижда веднага; останалите — най-късно след толкова.
SETTINGS_CACHE_SECONDS = 60


def _in_transaction() -> bool:
    return connection.in_atomic_block


def _read_settings() -> dict[str, int]:
    return dict(Setting.objects.values_list("key", "value_int"))


def all_settings() -> dict[str, int]:
    """Всички числа наведнъж: най-много една заявка към базата.

    Вътре в недовършена операция към базата (transaction) се чете направо от
    нея и нищо не се помни: видяното там може да бъде отказано и не бива да
    остане като вярно. Затова и пробите, които вървят в такава операция, не
    си оставят стойности една на друга. (Проба от вида TransactionTestCase,
    която сменя числа, вика `clear_settings_cache()` в началото си.)
    """
    if _in_transaction():
        return _read_settings()
    values = cache.get(SETTINGS_CACHE_KEY)
    if values is None:
        values = _read_settings()
        cache.set(SETTINGS_CACHE_KEY, values, SETTINGS_CACHE_SECONDS)
    return values


def get_setting(key: str, default: int | None = None) -> int | None:
    """Числото с този ключ; `default` — само ако редът липсва в базата."""
    return all_settings().get(key, default)


def module_switch_key(code: str) -> str:
    """Ключът в core.Setting, с който се изключва модулът с това съкращение."""
    return f"{MODULE_SWITCH_PREFIX}{code.lower()}"


def clear_settings_cache() -> None:
    """Забравя запомнените числа.

    Вика се само при запис и изтриване на core.Setting. Нужно е на ръка
    единствено след `Setting.objects.update(...)`, което не известява никого.
    """
    cache.delete(SETTINGS_CACHE_KEY)


def country_time_zone(country: str) -> ZoneInfo:
    """Часовникът на държавата; за непозната държава — този на сървъра (UTC)."""
    return ZoneInfo(settings.COUNTRY_TIME_ZONES.get(country, settings.TIME_ZONE))
