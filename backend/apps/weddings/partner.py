"""Как другият от двойката влиза в сватбата — и как излиза.

Правата му не се решават тук: щом има ред `WeddingMember` с набор „партньор“,
всичко пита rights.py. Тук са само поканата, приемането и краят на достъпа.

Редът на заключване е един навсякъде: редът на човека (който приема или кани), после
сватбите по номер, после поканата. SQLite заключва за запис още в началото на операцията.
"""

import secrets
from datetime import datetime, time, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import NotFound

from apps.accounts.demo import is_demo_account
from apps.accounts.models import clean_email
from apps.core import mail
from apps.core.exceptions import Denied, EmailNotVerified
from apps.core.services import country_time_zone, get_setting
from apps.deals.visibility import visible_deals
from apps.inquiries.visibility import visible_inquiries

from .models import (
    InvitationState,
    MemberPreset,
    PartnerInvitation,
    PartnerInvitationSend,
    Wedding,
    WeddingMember,
)
from .partner_tokens import find_by_token, link_of, token_of

# Числата от core.Setting и стойностите, ако редът го няма.
DAYS_KEY, DAYS = "partner_invitation_days", 14
# Колкото и да е написано в таблото: дата извън календара би спряла всяка покана.
DAYS_MOST = 365
DAILY_KEY, DAILY = "partner_invitations_per_day", 3
# Страницата от писмото за приета покана.
COUPLE_PAGE = "/moyata-svatba"
# По този часовник сайтът пише датите.
SITE_ZONE = country_time_zone(settings.DEFAULT_COUNTRY)


class OwnerOnly(Denied):
    default_code = "owner_only"
    default_detail = _("Only the person who created the wedding can invite.")


class PartnerOnly(Denied):
    default_code = "partner_only"
    default_detail = _("Only the invited other of the couple can leave a wedding.")


class CoupleOnly(Denied):
    default_code = "couple_only"
    default_detail = _("Only the bride and the groom can see this.")


class WeddingPassed(Denied):
    default_code = "wedding_passed"
    default_detail = _("The wedding has already passed.")


class PartnerExists(Denied):
    default_code = "partner_exists"
    default_detail = _("The two of you are already in this wedding.")


class InvitationWaiting(Denied):
    default_code = "invitation_waiting"
    default_detail = _("An invitation is already waiting.")


class PartnerElsewhere(Denied):
    default_code = "partner_elsewhere"
    default_detail = _("You are planning another wedding together with someone.")


class OwnAddress(Denied):
    default_code = "own_address"
    default_detail = _("This is your own e-mail address.")


class AlreadyInWedding(Denied):
    default_code = "already_in_wedding"
    default_detail = _("This person already has access to the wedding.")


class InvitationDailyLimit(Denied):
    default_code = "invitation_daily_limit"
    default_detail = _("No more invitations can be sent today.")


class LettersOff(Denied):
    default_code = "letters_off"
    default_detail = _("The site is not sending letters at the moment.")


class InvitationNotWaiting(Denied):
    default_code = "invitation_not_waiting"
    default_detail = _("No invitation is waiting any more.")


class NobodyToRemove(Denied):
    default_code = "nobody_to_remove"
    default_detail = _("Nobody else has access as the other of the couple.")


class PersonalAccountOnly(Denied):
    default_code = "personal_account_required"
    default_detail = _("Only a personal account can accept this invitation.")


class OtherAddress(Denied):
    default_code = "invitation_other_address"
    default_detail = _("This invitation is for another e-mail address.")


class OwnWeddingHasPartner(Denied):
    default_code = "own_wedding_has_partner"
    default_detail = _("You are already planning your own wedding with another person.")


class OwnWeddingHasFirms(Denied):
    default_code = "own_wedding_has_firms"
    default_detail = _("Your own wedding has inquiries or deals with businesses.")


def days_valid() -> int:
    return min(DAYS_MOST, max(1, get_setting(DAYS_KEY, DAYS)))


def end_of_day(day, country=settings.DEFAULT_COUNTRY):
    """Последният миг на този ден по часовника на държавата."""
    return datetime.combine(day, time.max, tzinfo=country_time_zone(country))


def valid_until(now):
    """До кога важи покана, изпратена сега: до края на последния ѝ ден в България.

    Сайтът показва само датата, затова на нея поканата още се приема.
    """
    today = timezone.localdate(now, SITE_ZONE)
    return end_of_day(today + timedelta(days=days_valid()))


def accepted_until(invitation):
    """Докога наистина може да се приеме: след деня на сватбата поканата вече не важи."""
    wedding = invitation.wedding
    if wedding.date is None:
        return invitation.expires_at
    return min(invitation.expires_at, end_of_day(wedding.date, wedding.country))


def daily_limit() -> int:
    """Най-малко едно на ден: при нула отказът „опитайте пак утре“ не би бил верен."""
    return max(1, get_setting(DAILY_KEY, DAILY))


def sends_left(user) -> int:
    """Колко изпращания му остават за последните 24 часа."""
    since = timezone.now() - timedelta(hours=24)
    used = PartnerInvitationSend.objects.filter(sent_by=user, sent_at__gt=since).count()
    return max(0, daily_limit() - used)


def partner_of(wedding) -> WeddingMember | None:
    return (
        WeddingMember.objects.filter(wedding=wedding, preset=MemberPreset.PARTNER)
        .select_related("user")
        .first()
    )


def plans_elsewhere(user, exclude=None) -> bool:
    """Другият от двойката ли е човекът в действаща сватба (освен `exclude`)."""
    weddings = Wedding.objects.filter(members__user=user, members__preset=MemberPreset.PARTNER)
    if exclude is not None:
        weddings = weddings.exclude(pk=exclude.pk)
    return any(wedding.is_active for wedding in weddings.order_by("id"))


def has_partner_at_home(own_weddings) -> bool:
    """Планира ли вече с друг човек в своя действаща сватба."""
    return any(
        wedding.is_active and partner_of(wedding) is not None for wedding in own_weddings
    )


def waiting_invitations():
    """Чакащите и неизтекли покани, направени от днешния собственик на сватбата."""
    return PartnerInvitation.objects.filter(
        state=InvitationState.WAITING,
        preset=MemberPreset.PARTNER,
        expires_at__gt=timezone.now(),
        invited_by=F("wedding__owner"),
    )


def open_invitation(wedding) -> PartnerInvitation | None:
    return waiting_invitations().filter(wedding=wedding).first()


def can_be_accepted(invitation) -> bool:
    """Годна ли е още връзката — независимо кой я отваря."""
    return (
        invitation is not None
        and waiting_invitations().filter(pk=invitation.pk).exists()
        and invitation.wedding.is_active
        and partner_of(invitation.wedding) is None
    )


def _lock_person(user):
    """Редът на човека, прочетен наново и заключен — винаги преди сватбите.

    Дневната граница е на човека: без това поканите в няколко негови сватби наведнъж
    я подминават. FOR NO KEY UPDATE не пречи на чужд ред, който само сочи към профила.
    """
    users = get_user_model().objects.select_for_update(no_key=True)
    locked = users.filter(pk=user.pk).first()
    if locked is None:
        # Профилът е изтрит, след като входът му е проверен.
        raise NotFound()
    return locked


def _lock(wedding) -> Wedding:
    locked = Wedding.objects.select_for_update().filter(pk=wedding.pk).first()
    if locked is None:
        raise NotFound()
    return locked


def _send(invitation, sender) -> None:
    """Брои изпращането и, ако сайтът праща писма, праща поканата."""
    PartnerInvitationSend.objects.create(
        invitation=invitation, sent_by=sender, sent_at=timezone.now()
    )
    if mail.can_send():
        # Езикът е този на сайта: получателят не се търси сред профилите.
        mail.send_later(
            "partner_invitation",
            invitation.email,
            {"url": link_of(invitation), "until": timezone.localdate(invitation.expires_at, SITE_ZONE)},
        )


def invite(wedding, owner, email: str) -> PartnerInvitation:
    email = clean_email(email)
    with transaction.atomic():
        owner = _lock_person(owner)
        locked = _lock(wedding)
        now = timezone.now()
        # Чакаща, но вече негодна (изтекла или от предишен собственик) покана освобождава мястото.
        PartnerInvitation.objects.filter(wedding=locked, state=InvitationState.WAITING).filter(
            Q(expires_at__lte=now) | ~Q(invited_by=locked.owner_id) | Q(invited_by=None)
        ).update(state=InvitationState.EXPIRED, closed_at=now)
        if not locked.is_active:
            raise WeddingPassed()
        if partner_of(locked) is not None:
            raise PartnerExists()
        if open_invitation(locked) is not None:
            raise InvitationWaiting()
        if plans_elsewhere(owner, exclude=locked):
            raise PartnerElsewhere()
        if email == clean_email(owner.email):
            raise OwnAddress()
        # Само сред хората в тази сватба: собственикът и без това ги знае.
        if locked.members.filter(user__email=email).exists():
            raise AlreadyInWedding()
        if not sends_left(owner):
            raise InvitationDailyLimit()
        invitation = PartnerInvitation.objects.create(
            wedding=locked,
            email=email,
            nonce=secrets.token_hex(16),
            invited_by=owner,
            expires_at=valid_until(now),
        )
        _send(invitation, owner)
    return invitation


def invite_again(wedding, owner) -> PartnerInvitation:
    """Същата връзка още веднъж по пощата; дните ѝ започват отначало."""
    with transaction.atomic():
        owner = _lock_person(owner)
        locked = _lock(wedding)
        invitation = open_invitation(locked)
        if invitation is None:
            raise InvitationNotWaiting()
        if not locked.is_active:
            raise WeddingPassed()
        if not mail.can_send():
            raise LettersOff()
        if not sends_left(owner):
            raise InvitationDailyLimit()
        invitation.expires_at = valid_until(timezone.now())
        invitation.save(update_fields=["expires_at"])
        _send(invitation, owner)
    return invitation


def withdraw(wedding) -> None:
    with transaction.atomic():
        locked = _lock(wedding)
        invitation = open_invitation(locked)
        if invitation is None:
            raise InvitationNotWaiting()
        invitation.state = InvitationState.WITHDRAWN
        invitation.closed_at = timezone.now()
        invitation.save(update_fields=["state", "closed_at"])


def end_access(wedding, user=None) -> None:
    """Спира достъпа на другия от двойката; `user` — когато напуска сам.

    Трие само реда за достъпа. Общите записи остават, а скритото му остава негово:
    личният му списък е на неговия вход (guests.Guest) и никой друг не го получава.
    """
    with transaction.atomic():
        locked = _lock(wedding)
        rows = WeddingMember.objects.filter(wedding=locked, preset=MemberPreset.PARTNER)
        if user is not None:
            rows = rows.filter(user=user)
        deleted, _by_model = rows.delete()
        if not deleted:
            raise NobodyToRemove()


def _sees_firms(user, wedding) -> bool:
    """Вижда ли този човек запитване или сделка в сватбата.

    Скритото от някого, който е напуснал, не се брои: отказът би го издал.
    """
    return (
        visible_inquiries(user, wedding, wedding.inquiries.all()).exists()
        or visible_deals(user, wedding, wedding.deals.all()).exists()
    )


def blocker(user, target, own_weddings) -> str:
    """Кодът на причината, поради която този човек не може да приеме; празно — може."""
    if target.members.filter(user=user).exists():
        return AlreadyInWedding.default_code
    if plans_elsewhere(user, exclude=target):
        return PartnerElsewhere.default_code
    if has_partner_at_home(own_weddings):
        return OwnWeddingHasPartner.default_code
    for wedding in own_weddings:
        if wedding.is_active and _sees_firms(user, wedding):
            return OwnWeddingHasFirms.default_code
    return ""


BLOCKED = {
    error.default_code: error
    for error in (AlreadyInWedding, PartnerElsewhere, OwnWeddingHasPartner, OwnWeddingHasFirms)
}


def accept(user, raw_token) -> Wedding:
    """Приема поканата. Негодна връзка — 404, каквато и да е причината.

    Отговорите за сватбата, чакащи в профила, не се пипат и сватба не се прави.
    """
    found = find_by_token(raw_token)
    if found is None:
        raise NotFound()
    try:
        with transaction.atomic():
            return _accept(user, found)
    except IntegrityError:
        # Някой друг е влязъл в същия миг.
        raise NotFound() from None


def _accept(user, found) -> Wedding:
    # Видът на профила и имейлът се съдят по заключения ред, не по прочетения при входа.
    user = _lock_person(user)
    weddings = list(
        Wedding.objects.select_for_update()
        .filter(Q(pk=found.wedding_id) | Q(owner=user))
        .order_by("pk")
    )
    target = next((wedding for wedding in weddings if wedding.pk == found.wedding_id), None)
    invitation = PartnerInvitation.objects.select_for_update().filter(pk=found.pk).first()
    if target is None or invitation is None or not can_be_accepted(invitation):
        raise NotFound()
    if target.owner_id == user.pk:
        raise AlreadyInWedding()
    if not user.is_personal:
        raise PersonalAccountOnly()
    if not user.email_verified:
        raise EmailNotVerified()
    if clean_email(user.email) != clean_email(invitation.email):
        raise OtherAddress()
    own = [wedding for wedding in weddings if wedding.owner_id == user.pk]
    reason = blocker(user, target, own)
    if reason:
        raise BLOCKED[reason]()

    WeddingMember.objects.create(
        wedding=target, user=user, preset=MemberPreset.PARTNER, invited_by=target.owner
    )
    now = timezone.now()
    invitation.state = InvitationState.ACCEPTED
    invitation.accepted_by = user
    invitation.closed_at = now
    invitation.save(update_fields=["state", "accepted_by", "closed_at"])
    # Който е влязъл при друг, не кани в своята.
    PartnerInvitation.objects.filter(wedding__in=own, state=InvitationState.WAITING).update(
        state=InvitationState.WITHDRAWN, closed_at=now
    )
    owner = target.owner
    mail.send_later(
        "partner_joined",
        owner.email,
        {"url": f"{settings.FRONTEND_URL}{COUPLE_PAGE}"},
        language=owner.language,
    )
    return target


def look(user, raw_token) -> dict:
    """Какво да покаже страницата на връзката. Преди „ready“ — нищо за сватбата."""
    invitation = find_by_token(raw_token)
    if not can_be_accepted(invitation):
        raise NotFound()
    wedding = invitation.wedding
    if not user.is_authenticated:
        return {"state": "sign_in"}
    if wedding.owner_id == user.pk:
        return {"state": "own"}
    if not user.is_personal:
        return {"state": "business"}
    # Еднакво за съвпадащ и несъвпадащ имейл: иначе с пробни регистрации на чужди
    # адреси притежателят на връзката научава за кого е.
    if not user.email_verified:
        return {"state": "not_confirmed"}
    if clean_email(user.email) != clean_email(invitation.email):
        return {"state": "other_address"}
    own = list(Wedding.objects.filter(owner=user).in_order())
    own_active = next((row for row in own if row.is_active), None)
    owner = wedding.owner
    return {
        "state": "ready",
        "inviter": {"name": owner.get_full_name().strip(), "email": owner.email},
        "wedding": {
            "title": wedding.title,
            # Само наистина избран ден: при „само месецът“ датата е последният му ден.
            "date": None if wedding.date_month_only else wedding.date,
        },
        "expires_at": accepted_until(invitation),
        "own_wedding": {"title": own_active.title} if own_active else None,
        "blocked": blocker(user, wedding, own),
    }


def waiting_for(user) -> str | None:
    """Връзката на поканата, която чака този човек — за бележката в „Моята сватба“."""
    if not (user.is_personal and user.email_verified) or is_demo_account(user):
        return None
    # Не може да приеме, значи не се и подсказва: иначе бележката стои до края на срока.
    own = Wedding.objects.filter(owner=user).order_by("id")
    if plans_elsewhere(user) or has_partner_at_home(own):
        return None
    rows = waiting_invitations().filter(email=clean_email(user.email)).select_related("wedding")
    for invitation in rows.order_by("-id"):
        if can_be_accepted(invitation) and invitation.wedding.owner_id != user.pk:
            return token_of(invitation)
    return None


def _person(user) -> dict:
    return {"name": user.get_full_name().strip(), "email": user.email}


def state_for(wedding, user, *, is_owner: bool) -> dict:
    """Какво вижда един от двамата в „Планирайте заедно“. Нищо не записва."""
    member = partner_of(wedding)
    if not is_owner:
        if member is None or member.user_id != user.pk:
            # Достъпът е спрян, след като правата са прочетени.
            raise NotFound()
        return {"state": "joined", "owner": _person(wedding.owner), "since": member.created_at}
    latest = PartnerInvitation.objects.filter(
        wedding=wedding, preset=MemberPreset.PARTNER
    ).first()
    state, invitation = "none", None
    if member is not None:
        state = "joined"
    elif latest is not None and latest.invited_by_id == wedding.owner_id:
        if latest.state == InvitationState.ACCEPTED:
            state = "ended"
        elif latest.state in (InvitationState.WAITING, InvitationState.EXPIRED):
            waiting = (
                latest.state == InvitationState.WAITING and latest.expires_at > timezone.now()
            )
            state = "waiting" if waiting else "expired"
            invitation = {
                "email": latest.email,
                "created_at": latest.created_at,
                "expires_at": accepted_until(latest),
                "link": link_of(latest) if waiting else None,
            }
    blocked = ""
    if not wedding.is_active:
        blocked = WeddingPassed.default_code
    elif plans_elsewhere(user, exclude=wedding):
        blocked = PartnerElsewhere.default_code
    return {
        "state": state,
        "invitation": invitation,
        "partner": None
        if member is None
        else {**_person(member.user), "since": member.created_at},
        "sends_left": sends_left(user),
        "days": days_valid(),
        "blocked": blocked,
    }
