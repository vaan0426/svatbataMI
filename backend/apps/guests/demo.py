"""Измислените хора в списъка на пробната сватба.

Вика се само от apps/accounts/demo_planning.py (seed_demo). Добавят се през
същата услуга като при истинска двойка и важат същите граници. Имената са
измислени; „Николай“ е кумът от примерната програма на деня.
"""

from django.db import transaction
from rest_framework.exceptions import APIException

from apps.weddings.models import Side

from .models import Guest
from .services import add_people

# (страна, семейство или "", имената)
SAMPLE_PEOPLE = (
    (Side.BRIDE, "Семейство Иванови", ("Петър Иванов", "Мария Иванова", "Виктор Иванов")),
    (Side.BRIDE, "Семейство Петрови", ("Стоян Петров", "Радка Петрова", "Ивана Петрова")),
    (Side.BRIDE, "", ("Цветелина Маринова", "Десислава Колева", "Пенка Стоянова")),
    (Side.GROOM, "Семейство Димитрови", ("Димитър Димитров", "Стефка Димитрова",
                                         "Калина Димитрова")),
    (Side.GROOM, "Семейство Стоянови", ("Пламен Стоянов", "Виолета Стоянова")),
    (Side.GROOM, "Семейство Тодорови", ("Тодор Тодоров", "Анна Тодорова", "Мартин Тодоров")),
    (Side.GROOM, "", ("Борислав Генчев", "Кристиян Ангелов", "Йоана Василева")),
    (Side.BOTH, "Семейство Николови", ("Николай Николов", "Мирела Николова")),
    (Side.BOTH, "", ("Ралица Христова", "Йордан Василев", "Симона Георгиева")),
)  # fmt: skip


def add_sample_people(wedding) -> None:
    """Само в сватба без нито един гост: второ пускане и преместена дата не удвояват."""
    if Guest.objects.without_partners().filter(wedding=wedding).exists():
        return
    for side, family, names in SAMPLE_PEOPLE:
        try:
            with transaction.atomic():
                add_people(wedding, list(names), side, new_family=family)
        except APIException:
            # Граница, намалена от екипа: пробните данни се правят и без остатъка.
            return
