"""„Любими“: какво вижда човекът и какво може да запише — единственото място за това.

Кой има право да стигне дотук (коя сватба, двамата от двойката), е проверено преди това
във views.py. Тук се пазят правилата за скритото и за границата.

Всичко, което се брои или се казва с отказ, минава само по редовете, които този човек
вижда: скрит ред на другия от двойката не личи нито в списъка, нито в бройка, нито в
границата, нито в отговора на „добави“.
"""

from django.db import IntegrityError, transaction
from django.utils.translation import gettext as _
from rest_framework.exceptions import NotFound

from apps.core.services import get_setting
from apps.directory.models import Business
from apps.inquiries.services import Refused
from apps.weddings.models import PERSONAL_TRACKS, TaskTrack, Wedding
from apps.weddings.privacy import filter_visible, track_of, visible_to

from .models import Favourite

# Колко любими побира една сватба — ключът в core.Setting и числото, ако редът липсва.
LIMIT_KEY, LIMIT = "favourites_per_wedding", 200


def visible_favourites(user, wedding):
    """Редовете на сватбата, които този човек вижда — само с фирми, които сайтът показва.

    Скрита или неодобрена фирма не се изтрива оттук: редът ѝ чака и се връща с нея.
    """
    rows = Favourite.objects.filter(
        wedding=wedding, business__in=Business.objects.approved().values("pk")
    )
    return filter_visible(user, rows)


def add(wedding, user, business, *, task=None):
    """Добавя фирмата и връща (ред, нов ли е). `task` е задачата, от която човекът търси.

    Ако човекът вече вижда ред за фирмата, връща него. Скрита задача прави скрит ред в
    същия списък — иначе изненадата би се издала. Ред, който другият е скрил, не личи:
    прави се отделен.
    """
    track = TaskTrack.BOTH
    if task is not None and task.is_private and task.track in PERSONAL_TRACKS:
        track = TaskTrack(task.track)
    with transaction.atomic():
        # Заключената сватба не дава две заявки заедно да минат покрай границата.
        Wedding.objects.select_for_update().get(pk=wedding.pk)
        seen = visible_favourites(user, wedding)
        rows = list(seen.filter(business=business))
        if rows:
            # При два реда — този от списъка, в който би отишъл новият.
            return next((row for row in rows if row.track == track), rows[0]), False
        if seen.count() >= get_setting(LIMIT_KEY, LIMIT):
            raise Refused(
                _("You have the most favourites a wedding can keep. Remove one to add another."),
                "favourites_full",
            )
        return Favourite.objects.get_or_create(
            wedding=wedding,
            business=business,
            track=track,
            defaults={"added_by": user, "is_private": track != TaskTrack.BOTH},
        )


def can_hide(favourite: Favourite, user, own_track: str | None) -> bool:
    """Може ли човекът да скрие реда или да го покаже: добавил го е и има свой списък.

    `own_track` е track_of(сватбата, човека).
    """
    return own_track is not None and favourite.added_by_id == user.pk


def _locked(favourite: Favourite, user) -> Favourite:
    """Редът, заключен за запис. Вика се вътре в transaction.atomic().

    Докато заявката е чакала, другият от двойката може да е скрил или махнал реда —
    затова „вижда ли го този човек“ се пита наново, върху заключения ред.
    """
    row = Favourite.objects.select_for_update().filter(pk=favourite.pk).first()
    if row is None or not visible_to(user, row):
        raise NotFound()
    return row


def change(favourite: Favourite, user, *, note: str | None = None, is_private: bool | None = None):
    """Сменя бележката и „само аз / двамата“. Каквото не е подадено, не се пипа."""
    try:
        with transaction.atomic():
            row = _locked(favourite, user)
            fields = []
            if note is not None and note != row.note:
                row.note = note
                fields.append("note")
            if is_private is not None and is_private != row.is_private:
                own = track_of(row.wedding, user)
                if not can_hide(row, user, own):
                    raise Refused(
                        _(
                            "Only the one who added a business can hide it or show it, and "
                            "only after starting their own plan."
                        ),
                        "cannot_hide",
                    )
                row.track = own if is_private else TaskTrack.BOTH
                row.is_private = is_private
                fields += ["track", "is_private"]
            if fields:
                row.save(update_fields=[*fields, "updated_at"])
    except IntegrityError:
        # В целевия списък тази фирма вече стои. Той е общият или своят, тоест човекът
        # и без това го вижда — отказът не издава нищо за другия.
        raise Refused(_("This business is already in that list."), "already_in_list") from None
    return row


def remove(favourite: Favourite, user, *, only_without_note: bool = False) -> None:
    """Маха реда. `only_without_note` — натискането не чака да трие бележка.

    Така пита сърцето и „Махнете“ направо от реда: на отворения там екран бележка
    няма, а междувременно другият може да е написал.
    """
    with transaction.atomic():
        row = _locked(favourite, user)
        if only_without_note and row.note:
            raise Refused(
                _("This business has a note now. Open it before removing it."),
                "favourite_has_note",
            )
        row.delete()
