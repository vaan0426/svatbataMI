"""Спира заявка, вложена по-дълбоко, отколкото приема по-стара версия на SQLite.

SQLite преди 3.46 разбира заявката с малка, твърда памет: заявка в заявка в
заявка… над някаква дълбочина се отказва с „parser stack overflow“. На
компютъра и в GitHub библиотеката е по-нова и приема всичко, PostgreSQL също —
затова такава грешка се вижда чак на живо (29.12.2026: „Запитвания“ на
двойката, девет нива, отговор 500).

Докато вървят пробите, всяка заявка се мери тук, преди да стигне базата —
каквато и да е тя — и по-дълбока от MAX_NESTING спира пробата с ясно
съобщение. Мярката е брой вложени SELECT, а не точната памет на SQLite: според
условията вътре старите версии (мерени са 3.27 до 3.45) отказват от шестото
до тринайсетото ниво. До пет нива приемат всичко измерено, затова границата е
пет. Проверката мери само заявките, които пробите наистина пускат.

Заявка се прави по-плитка, като вътрешната ѝ част се прочете веднъж като
списък с номера (виж apps/deals/visibility.py) — не като се вдигне границата.
"""

import re
from functools import lru_cache

from django.conf import settings
from django.db.backends.signals import connection_created
from django.dispatch import receiver

# Най-дълбоката заявка на проекта днес е точно на пет нива (скритите запитвания
# във visible_deals); старите версии я приемат и с още три нива отгоре.
MAX_NESTING = 5

_BRACKETS = re.compile(r"\(\s*SELECT\b|[()]", re.IGNORECASE)


class QueryTooDeep(AssertionError):
    """Заявката е вложена по-дълбоко, отколкото приема по-стара версия на SQLite."""


@lru_cache(maxsize=4096)
def nesting(sql: str) -> int:
    """Колко заявки са вложени една в друга; заявка без вложени е 1.

    Брои се само текстът на заявката (стойностите пътуват отделно). Скоба в
    изписан на ръка низ би объркала сметката — такива заявки в проекта няма.
    """
    level = deepest = 1
    opened = []
    for match in _BRACKETS.finditer(sql):
        token = match.group()
        if token == ")":
            if opened and opened.pop():
                level -= 1
            continue
        starts_query = len(token) > 1
        opened.append(starts_query)
        if starts_query:
            level += 1
            deepest = max(deepest, level)
    return deepest


def refuse_too_deep(execute, sql, params, many, context):
    """Мери заявката преди базата; по-дълбока от границата не стига до нея."""
    if isinstance(sql, str):
        depth = nesting(sql)
        if depth > MAX_NESTING:
            raise QueryTooDeep(
                f"Заявката е вложена на {depth} нива, а границата е {MAX_NESTING}: по-стара "
                "версия на SQLite (преди 3.46) отказва толкова дълбока заявка, а тя може да е "
                "базата на живия сървър. Прочетете вътрешната част веднъж като списък с номера "
                f"(виж apps/core/sql_depth.py). Началото на заявката: {sql[:300]}"
            )
    return execute(sql, params, many, context)


@receiver(connection_created)
def measure_in_tests(sender, connection, **kwargs):
    """По време на пробите: проверката се закача за всяка нова връзка към базата."""
    if settings.TESTING and refuse_too_deep not in connection.execute_wrappers:
        connection.execute_wrappers.append(refuse_too_deep)
