"""„Скрито или споделено“ — единствената проверка кой вижда един ред.

    visible_to(user, obj)               # вижда ли човекът този ред
    filter_visible(user, queryset)      # същото за списък и за бройки
    notice_title(user, obj)             # заглавието за известие или писмо
    surprise_hidden(hidden_from, …)     # скрит ли е ред от програмата на деня

Булката и младоженецът имат по един личен списък („bride“, „groom“) до общия.
Чий е списъкът казва редът на човека в списъка с хора (guests.Guest с
part="partner"): `side` е списъкът, `user` е входът. Скрит ред от личен списък
вижда само неговият собственик — не го виждат другият от двойката,
помощниците и екипът.
"""

from django.db.models import Exists, OuterRef, Q
from django.utils.translation import gettext

from apps.guests.models import Guest, GuestPart

from .models import PERSONAL_TRACKS, MemberPreset, Wedding, WeddingMember
from .rights import rights_for


def partner_rows(wedding):
    """Редовете на младоженците в списъка с хора."""
    return Guest.objects.filter(wedding=wedding, part=GuestPart.PARTNER)


def track_of(wedding, user) -> str | None:
    """Кой личен списък държи този вход: „bride“, „groom“ или None."""
    if user is None or not user.is_authenticated:
        return None
    return partner_rows(wedding).filter(user=user).values_list("side", flat=True).first()


def visible_to(user, obj) -> bool:
    """Вижда ли този човек този ред. Това е единствената такава проверка.

    `obj` е всичко, което има `wedding`, `track` и `is_private`: задача, а
    по-нататък — кадър, песен или друг ред със същите полета. За нещо, закачено
    за задача (сделка, покупка, молба за отзив, запазен час), се подава самата
    задача.

    Сделките, покупките, подканите за отзив, запазените часове и достъпът за
    помощ в BE трябва да питат тази функция (или filter_visible и notice_title
    от същия файл) и нищо друго — без свое правило по `is_private`.

    - Който няма достъп до сватбата (и екипът) не вижда нищо. Достъпът за
      помощ още го няма: когато дойде, клонът му „само споделеното“ се
      добавя тук.
    - Споделен ред вижда всеки с достъп до сватбата. Дали изобщо има право в
      раздела (напр. сметката), се пита отделно — apps/weddings/rights.py.
    - Скрит ред от личен списък вижда само собственикът на списъка. Списък без
      собственик не показва скритото си на никого.
    - Общите редове не могат да са скрити; сгрешен такъв вижда само двойката.
    """
    rights = rights_for(obj.wedding, user)
    if not rights.is_member:
        return False
    if not obj.is_private:
        return True
    if not rights.is_couple:
        return False
    return obj.track not in PERSONAL_TRACKS or obj.track == track_of(obj.wedding, user)


def filter_visible(user, queryset):
    """visible_to за цял списък, с една заявка: и за бройки, и за сборове.

    `queryset` е на модел с полета `wedding`, `track` и `is_private`. Редът на
    списъка не се пипа.
    """
    if user is None or not user.is_authenticated:
        return queryset.none()
    partner = WeddingMember.objects.filter(
        wedding=OuterRef("wedding"), user=user, preset=MemberPreset.PARTNER
    )
    my_list = Guest.objects.filter(
        wedding=OuterRef("wedding"), part=GuestPart.PARTNER, user=user, side=OuterRef("track")
    )
    couple = Q(wedding__owner=user) | Q(Exists(partner))
    mine = ~Q(track__in=PERSONAL_TRACKS) | Q(Exists(my_list))
    return queryset.filter(
        Q(is_private=False) | (couple & mine),
        wedding__in=Wedding.objects.visible_to(user).values("pk"),
    )


def private_by_default(wedding, track: str, created_by=None) -> bool:
    """Скрит ли е по подразбиране нов ред в този списък, добавен от този човек.

    Само в личен списък, чийто собственик е казал „скрито по подразбиране“, и
    само за негов ред или ред от платформата (`created_by=None`): ред, добавен
    от другиго, не може да изчезне от очите му.
    """
    if track not in PERSONAL_TRACKS:
        return False
    owner = (
        partner_rows(wedding)
        .filter(side=track, user__isnull=False)
        .values_list("user_id", "track_default_private")
        .first()
    )
    if owner is None:
        return False
    user_id, default_private = owner
    return default_private and (created_by is None or created_by.pk == user_id)


def notice_title(user, obj) -> str:
    """Заглавието на реда в известие или писмо до този човек.

    Всяко известие взима заглавието оттук: който не вижда реда, получава само
    „Скрита задача“, на езика, който е включен в момента.
    """
    return obj.title if visible_to(user, obj) else gettext("A private task")


def surprise_hidden(hidden_from: str, *, is_couple: bool, side: str | None) -> bool:
    """Скрит ли е ред от програмата на деня („изненада“) от този човек.

    `hidden_from` е „bride“, „groom“ или празно; `is_couple` идва от правата, а
    `side` — от track_of. Скрит ред вижда само този от двамата, за когото се
    знае, че не е онзи, от когото е скрит. Помощниците и този, за когото не се
    знае кой от двамата е, получават само часа и колко трае.
    """
    if not hidden_from:
        return False
    return not (is_couple and side is not None and side != hidden_from)
