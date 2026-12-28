"""Кой вид фирма на кой модул е — единственото място в кода, където това пише.

Съкращенията са тези от backend/config/modules.py; тук само се казва кой вид
(стойността от ServiceCategory) към кое от тях е. Нов вид получава ред тук —
проба спира всеки вид без модул. „Превоз“ и „Друго“ нямат свой модул и са в BE.

Видовете са записани като низове, а не като ServiceCategory.…, защото
models.py внася този файл, а не обратното.
"""

from types import MappingProxyType

# Редът е този на ServiceCategory.
MODULE_OF = MappingProxyType(
    {
        "venue": "RES",
        "decor": "PC",
        "dj": "MUZ",
        "singer": "MUZ",
        "orchestra": "MUZ",
        "singer_orchestra": "MUZ",
        "host": "MUZ",
        "dress": "MAG",
        "suit": "MAG",
        "makeup_hair": "MAG",
        "manicure": "MAG",
        "photo": "FV",
        "video": "FV",
        "gifts": "PC",
        "flowers": "PC",
        "invitations": "PC",
        "agency": "AG",
        "catering": "KET",
        "cake": "KET",
        "transport": "BE",
        "winery": "AP",
        "drinks_trade": "AP",
        "pyro": "AP",
        "other": "BE",
    }
)


def module_of(category: str) -> str:
    """Съкращението на модула, към който е този вид фирма."""
    return MODULE_OF[category]


def categories_of(module: str) -> tuple[str, ...]:
    """Видовете фирми на този модул; модул без видове (или непознат) — нищо."""
    return tuple(category for category, code in MODULE_OF.items() if code == module)
