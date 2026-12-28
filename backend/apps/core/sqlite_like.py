"""Малката база (SQLite) да сравнява и българските букви без оглед на главни и малки.

SQLite не прави разлика между главни и малки букви само при латиницата: с
нейното LIKE „Ресторант“ не намира „ресторант“. PostgreSQL (базата на сървъра)
намира. Докато сайтът работи с малката база — на компютъра и на сървъра преди
да има база в Neon — търсенето по име би връщало празно на всеки, чийто
телефон пише първата буква главна.

Тук LIKE на SQLite се заменя с наше, което сравнява всички букви без оглед на
главни и малки. Django ползва LIKE за `icontains`, `istartswith`, `iendswith`,
`iexact`, а при SQLite и за `contains`, `startswith`, `endswith` (там те и
досега не различаваха главни от малки за латиницата) — и за търсенето в
таблото за екипа. При PostgreSQL този файл не прави нищо.
"""

import re
from functools import lru_cache

from django.db.backends.signals import connection_created
from django.dispatch import receiver


@lru_cache(maxsize=512)
def _pattern(like: str, escape: str | None) -> re.Pattern:
    """Образец на LIKE като regex: „%“ е каквото и да е, „_“ е точно един знак,
    а знакът след `escape` се взема буквално."""
    parts = []
    letters = iter(like)
    for letter in letters:
        if escape and letter == escape:
            # Знак за буквално четене в самия край няма какво да пази.
            parts.append(re.escape(next(letters, "")))
        elif letter == "%":
            parts.append(".*")
        elif letter == "_":
            parts.append(".")
        else:
            parts.append(re.escape(letter))
    return re.compile("".join(parts), re.IGNORECASE | re.DOTALL)


def _text(value) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return value if isinstance(value, str) else str(value)


def unicode_like(like, value, escape=None):
    """`value LIKE like [ESCAPE escape]` — без оглед на главни и малки за всички
    букви. SQLite го вика като like(образец, стойност[, знак]). Празна
    стойност (NULL) дава NULL, както при вграденото LIKE."""
    if like is None or value is None:
        return None
    pattern = _pattern(_text(like), _text(escape) if escape else None)
    return int(pattern.fullmatch(_text(value)) is not None)


@receiver(connection_created)
def teach_sqlite_all_letters(sender, connection, **kwargs):
    """При всяка нова връзка към SQLite: нашето LIKE на мястото на вграденото."""
    if connection.vendor != "sqlite":
        return
    connection.connection.create_function("like", 2, unicode_like, deterministic=True)
    connection.connection.create_function("like", 3, unicode_like, deterministic=True)
