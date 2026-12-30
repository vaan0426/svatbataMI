"""Личните списъци: началните въпроси и отварянето на общата част."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.exceptions import Denied
from apps.core.services import get_setting
from apps.guests.models import Guest, GuestPart

from .models import (
    OWN_SIDES,
    PERSONAL_TRACKS,
    MemberPreset,
    TaskTrack,
    TemplateCondition,
    Wedding,
)
from .privacy import partner_rows
from .ready_sets import apply_ready_set
from .rights import rights_for

# Колко дни след първия готов се отваря общата част и без втория (core.Setting).
WAIT_SETTING = "common_part_wait_days"

# Кои въпроси с „да“ или „не“ добавят редове в кой личен списък.
CONDITIONS_FOR_TRACK = {
    TaskTrack.BRIDE: (TemplateCondition.HAS_BRIDESMAIDS, TemplateCondition.RENTED_DRESS),
    TaskTrack.GROOM: (TemplateCondition.RENTED_SUIT,),
}


class TrackCoupleOnly(Denied):
    default_code = "couple_only"
    default_detail = _("Only the bride and the groom have personal lists.")


class TrackTaken(Denied):
    default_code = "track_taken"
    default_detail = _("This is your partner's personal list.")


class OtherTrackIsYours(Denied):
    default_code = "other_track_is_yours"
    default_detail = _("You already have the other personal list.")


def has_second_login(wedding) -> bool:
    """Влиза ли и другият от двойката със свой профил."""
    return wedding.members.filter(preset=MemberPreset.PARTNER).exists()


def side_says_partners(wedding, user, track: str) -> bool:
    """Според записаната страна в достъпа (WeddingMember.side) списъкът на другия ли е.

    Партньорът взима само списъка на своята страна, а собственикът на сватбата —
    не този на партньора. Без записана страна не се отказва нищо.
    """
    partners = wedding.members.filter(preset=MemberPreset.PARTNER, side__in=OWN_SIDES)
    if wedding.owner_id == user.pk:
        return partners.filter(side=track).exists()
    return partners.filter(user=user).exclude(side=track).exists()


def start_track(wedding, user, track: str, *, default_private: bool, conditions=()) -> None:
    """Началните въпроси: човекът взима списъка `track` и получава готовия набор.

    Записва реда му в списъка с хора, избора „скрито по подразбиране“ и кога е
    готов. Второ пускане от същия човек не променя нищо. `track` е „bride“ или
    „groom“; чужд списък и втори списък се отказват. Чужд е и списъкът, който още
    никой не държи, ако записаната страна казва, че е на другия.
    """
    if not rights_for(wedding, user).is_couple:
        raise TrackCoupleOnly()
    with transaction.atomic():
        # Заключената сватба не дава двамата да вземат един и същ списък.
        locked = Wedding.objects.select_for_update().get(pk=wedding.pk)
        # Пита се пак под заключването: достъпът може току-що да е спрян.
        if not rights_for(locked, user).is_couple:
            raise TrackCoupleOnly()
        mine = partner_rows(locked).filter(user=user).first()
        if mine is not None and mine.side != track:
            raise OtherTrackIsYours()
        # Само при вземане: вече взет списък не се отнема от по-късен запис.
        if mine is None and side_says_partners(locked, user, track):
            raise TrackTaken()
        row = mine or partner_rows(locked).filter(side=track).first()
        if row is None:
            # Двете имена заедно могат да надхвърлят полето; PostgreSQL отказва такъв запис.
            limit = Guest._meta.get_field("full_name").max_length
            name = (user.get_full_name().strip() or str(TaskTrack(track).label))[:limit]
            row = Guest(wedding=locked, part=GuestPart.PARTNER, side=track, full_name=name)
        elif row.user_id not in (None, user.pk) or is_sealed(row):
            raise TrackTaken()
        if row.user_id == user.pk and row.track_ready_at is not None:
            return
        row.user = user
        row.track_default_private = default_private
        row.track_ready_at = row.track_ready_at or timezone.now()
        row.save()
        wanted = [name for name in CONDITIONS_FOR_TRACK[track] if name in conditions]
        apply_ready_set(locked, track, conditions=wanted, created_by=user)
        open_common_part(wedding)


def is_sealed(row) -> bool:
    """Списък, започнат от профил, който вече го няма (Guest.user е SET_NULL).

    В него може да стои скрито, затова не се дава на никого другиго.
    """
    return row.user_id is None and row.track_ready_at is not None


def common_due_at(ready):
    """Кога свършва чакането на втория: дните от core.Setting след първия готов.

    `ready` са часовете на готовите списъци; None — без настройка не се чака по време.
    """
    days = get_setting(WAIT_SETTING)
    return None if days is None or not ready else min(ready) + timedelta(days=days)


def startable_tracks(wedding, user, rows: dict, mine) -> list[str]:
    """Кои лични списъци start_track би дал на този човек; празно — нито един.

    `rows` са редовете на младоженците по страна, а `mine` — редът на човека.
    """
    if not rights_for(wedding, user).is_couple:
        return []
    if mine is not None:
        return [] if mine.track_ready_at else [mine.side]
    return [
        track.value
        for track in PERSONAL_TRACKS
        if (track not in rows or (rows[track].user_id is None and not is_sealed(rows[track])))
        and not side_says_partners(wedding, user, track)
    ]


def open_common_part(wedding) -> bool:
    """Отваря общата част, ако ѝ е дошло времето; казва отворена ли е.

    Отваря се, щом двамата са готови; веднага, щом е готов единственият вход;
    или щом е минало чакането (core.Setting) от първия готов. Тогава — и само
    тогава — сватбата получава общия готов набор, веднъж.

    Няма задача на заден план: адресите викат тази функция, когато четат.
    """
    if wedding.common_opened_at is not None:
        return True
    ready = list(
        partner_rows(wedding)
        .filter(track_ready_at__isnull=False, side__in=PERSONAL_TRACKS)
        .values_list("track_ready_at", flat=True)
    )
    if not ready:
        return False
    if len(ready) < len(PERSONAL_TRACKS) and has_second_login(wedding):
        due = common_due_at(ready)
        if due is None or timezone.now() < due:
            return False
    with transaction.atomic():
        locked = Wedding.objects.select_for_update().get(pk=wedding.pk)
        if locked.common_opened_at is None:
            locked.common_opened_at = timezone.now()
            # Само това поле: записът на сватбата не бива да мести нищо друго.
            Wedding.objects.filter(pk=locked.pk).update(common_opened_at=locked.common_opened_at)
            apply_ready_set(locked, TaskTrack.BOTH)
    wedding.common_opened_at = locked.common_opened_at
    return True


def track_state(wedding, user) -> dict:
    """Докъде са двата лични списъка — за екрана на този човек."""
    rows = {row.side: row for row in partner_rows(wedding)}
    mine = next((row for row in rows.values() if row.user_id == user.pk), None)
    two_logins = has_second_login(wedding)
    ready = [rows[t].track_ready_at for t in PERSONAL_TRACKS if t in rows]
    waiting = wedding.common_opened_at is None and two_logins
    return {
        "my_track": mine.side if mine else None,
        # Само своя избор: чуждият не се казва.
        "default_private": mine.track_default_private if mine else None,
        # С един вход няма от кого да се скрие нищо — екранът го казва честно.
        "two_logins": two_logins,
        "common_opened_at": wedding.common_opened_at,
        # Кога общата част се отваря сама; None — отворена е, не чака по време или никой не е готов.
        "common_opens_at": common_due_at([at for at in ready if at]) if waiting else None,
        # Кои лични списъци може да започне този човек — екранът не гадае кой е той.
        "can_start": startable_tracks(wedding, user, rows, mine),
        "tracks": [
            {
                "track": track.value,
                "ready_at": rows[track].track_ready_at if track in rows else None,
                "mine": mine is not None and mine.side == track,
            }
            for track in PERSONAL_TRACKS
        ],
    }
