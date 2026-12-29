"""Кой от двойката вижда една сделка — по запитванията, от които е тръгнала.

Самото „скрито или споделено“ решава apps/weddings/privacy.py; тук само се
казва към кои запитвания (и през тях — задачи) сочи сделката. Дали човекът
изобщо има право в раздела „запитвания“, се пита отделно (weddings/rights.py).
Фирмата вижда своите сделки, каквото и да е скрито.
"""

from django.db.models import BooleanField, ExpressionWrapper, F, Q

from apps.inquiries.models import Inquiry
from apps.inquiries.visibility import visible_inquiries
from apps.weddings.privacy import filter_visible

from .models import Deal, DealVersion


def visible_deals(user, wedding, queryset):
    """Сделките от `queryset` (на тази сватба), които този човек вижда.

    Скрито запитване на която и да е версия скрива цялата сделка: картонът
    показва и по-ранните версии. Сделката започва от един списък (tracks.py), но
    задача по нея може да бъде скрита и после. Кое запитване е скрито, казва
    inquiries/visibility.py — и ако задачата му е изтрита още преди сделката.

    Скритите запитвания се четат още тук, при викането. Затова резултатът се
    ползва веднага и не се пази през запис: след промяна се вика отново.
    """
    inquiries = Inquiry.objects.filter(wedding=wedding)
    seen = visible_inquiries(user, wedding, inquiries).values("pk")
    # Скритите запитвания се четат веднага, като номера, а не се влагат като
    # заявка в заявка: вложени, правят всяка заявка върху сделките с пет нива
    # по-дълбока, а SQLite преди 3.46 отказва толкова дълбоко вложена заявка
    # („parser stack overflow“; пази го apps/core/sql_depth.py). Обикновено
    # списъкът е празен; това е една малка заявка при всяко викане.
    hidden = list(inquiries.exclude(pk__in=seen).values_list("pk", flat=True))
    from_hidden = DealVersion.objects.filter(offer__recipient__inquiry__in=hidden)
    # `private_of` пази скритото и след изтриването на задачата, дори офертата
    # или запитването после да бъдат изтрити.
    queryset = queryset.exclude(pk__in=from_hidden.values("deal_id"))
    # The conversation it points to counts too, even if its offer has been deleted.
    queryset = queryset.exclude(recipient__inquiry__in=hidden).alias(
        track=F("private_of"),
        is_private=ExpressionWrapper(~Q(private_of=""), output_field=BooleanField()),
    )
    return filter_visible(user, queryset)


def can_see(user, deal: Deal) -> bool:
    return visible_deals(user, deal.wedding, Deal.objects.filter(pk=deal.pk)).exists()
