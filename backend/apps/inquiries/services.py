"""Какво може да се прави със запитване и оферта — единственото място, което ги записва.

Приетата оферта става сделка или нейна следваща версия (apps.deals.services),
в същата операция.

Кой има право да стигне до реда (коя сватба, коя фирма), е проверено преди
това във views.py. Тук се пазят правилата за състоянията и границите.

Всяка промяна по един получател първо заключва неговия ред: приемане,
оттегляне и отказ, пратени в една и съща секунда, не се разминават.
"""

from datetime import datetime, time, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Max
from django.utils import timezone
from django.utils.translation import gettext as _
from django.utils.translation import ngettext
from rest_framework.exceptions import NotFound, ValidationError

from apps.accounts.demo import is_sample_wedding
from apps.core.services import country_time_zone, get_setting
from apps.deals.services import conversation_closed, open_from_offer
from apps.directory.models import Business
from apps.weddings.models import Wedding

from . import letters
from .models import (
    Inquiry,
    InquiryRecipient,
    Message,
    Offer,
    OfferStatus,
    RecipientStatus,
    Side,
)
from .visibility import visible_inquiries

# Ключовете в core.Setting и числата, ако редът липсва.
MAX_FIRMS_KEY, MAX_FIRMS = "inquiry_recipients_max", 5
PER_KIND_KEY, PER_KIND = "inquiry_per_category_per_wedding", 10
PER_DAY_KEY, PER_DAY = "inquiry_recipients_per_day", 15
# Колко часа след изпратена оферта следващата от същата фирма не праща писмо.
LETTER_GAP_KEY, LETTER_GAP = "offer_letter_gap_hours", 24


def inquiry_limits() -> dict[str, int]:
    """Трите граници на запитванията, както са зададени в таблото — за сайта."""
    return {
        "firms_per_inquiry": get_setting(MAX_FIRMS_KEY, MAX_FIRMS),
        "firms_per_kind": get_setting(PER_KIND_KEY, PER_KIND),
        "firms_per_day": get_setting(PER_DAY_KEY, PER_DAY),
    }


class Refused(ValidationError):
    """Отказ 400, защото нещото не е в състояние за това: {"detail", "code"}."""

    def __init__(self, detail: str, code: str):
        super().__init__({"detail": detail, "code": code})


def today_of(wedding: Wedding):
    """Днешната дата по часовника на държавата на сватбата."""
    return timezone.now().astimezone(country_time_zone(wedding.country)).date()


# --- Ново запитване --------------------------------------------------------------


def send_inquiry(wedding: Wedding, *, sender, business_ids: list[int], **fields) -> Inquiry:
    """Прави запитването, по един получател за всяка фирма, и пише на фирмите.

    `sender` е този от двойката, който го праща: границите се смятат по запитванията,
    които той вижда. `fields` са полетата на Inquiry (category, message, event_date, …), вече
    проверени по вид и размер.
    """
    wanted = list(dict.fromkeys(business_ids))
    most = get_setting(MAX_FIRMS_KEY, MAX_FIRMS)
    if len(wanted) > most:
        raise ValidationError(
            {
                "businesses": [
                    ngettext(
                        "An inquiry can go to at most %(number)d firm.",
                        "An inquiry can go to at most %(number)d firms.",
                        most,
                    )
                    % {"number": most}
                ],
                # По кода сайтът казва кое точно не е минало (текстът тук не се показва).
                "code": "inquiry_too_many_firms",
            }
        )
    with transaction.atomic():
        # Заключената сватба не дава две заявки заедно да минат покрай границите.
        Wedding.objects.select_for_update().get(pk=wedding.pk)
        firms = {
            firm.pk: firm
            for firm in Business.objects.approved()
            .filter(pk__in=wanted, category=fields["category"])
            .select_related("owner")
        }
        if len(firms) != len(wanted):
            # Един отговор за всяка причина: не личи дали фирмата чака одобрение,
            # скрита е или изобщо я няма.
            raise ValidationError(
                {
                    "businesses": [
                        _("Only approved firms of the chosen kind can receive the inquiry.")
                    ]
                }
            )
        _keep_the_limits(wedding, sender, fields["category"], wanted)
        inquiry = Inquiry.objects.create(wedding=wedding, **fields)
        for number in wanted:
            recipient = InquiryRecipient.objects.create(inquiry=inquiry, business=firms[number])
            letters.inquiry_new(recipient)
    return inquiry


def _keep_the_limits(wedding: Wedding, sender, category: str, wanted: list[int]) -> None:
    """Отказва над границите. Скритото от другия не се брои: отказът би го издал."""
    seen = visible_inquiries(sender, wedding, Inquiry.objects.filter(wedding=wedding))
    # Номерата се четат веднага: вложена, заявката става прекалено дълбока за по-стар SQLite.
    sent = InquiryRecipient.objects.filter(inquiry__in=list(seen.values_list("pk", flat=True)))
    asked = set(sent.filter(inquiry__category=category).values_list("business_id", flat=True))
    most = get_setting(PER_KIND_KEY, PER_KIND)
    if len(asked | set(wanted)) > most:
        raise ValidationError(
            {
                "businesses": [
                    _("Your wedding has reached the limit of firms of this kind: %(number)d.")
                    % {"number": most}
                ],
                "code": "inquiry_kind_limit",
            }
        )
    day = sent.filter(created_at__gt=timezone.now() - timedelta(hours=24)).count()
    most = get_setting(PER_DAY_KEY, PER_DAY)
    if day + len(wanted) > most:
        raise ValidationError(
            {
                "businesses": [
                    _("Your wedding has reached the limit of firms for one day: %(number)d.")
                    % {"number": most}
                ],
                "code": "inquiry_day_limit",
            }
        )


def _firm_is_on_the_site(recipient: InquiryRecipient, refusal: str) -> None:
    """Отказ, ако младоженците вече не виждат фирмата (скрита след запитването)."""
    if not Business.objects.approved().filter(pk=recipient.business_id).exists():
        raise Refused(refusal, "firm_not_available")


def _cannot_reach_the_couple() -> str:
    return _("Couples do not see your page now, so you cannot write to them or send an offer.")


# --- Разговорът ------------------------------------------------------------------


def _locked(recipient_id: int) -> InquiryRecipient:
    return (
        InquiryRecipient.objects.select_for_update(of=("self",))
        .select_related("business__owner", "inquiry__wedding__owner")
        .get(pk=recipient_id)
    )


def _replied(recipient: InquiryRecipient, status: str | None = None) -> None:
    """Отбелязва отговор от фирмата: кога е бил първият и ново състояние."""
    if status:
        recipient.status = status
    if recipient.first_reply_at is None:
        recipient.first_reply_at = timezone.now()
    recipient.save(update_fields=["status", "first_reply_at", "updated_at"])


def post_message(recipient: InquiryRecipient, *, sender, side: str, text: str) -> Message:
    with transaction.atomic():
        row = _locked(recipient.pk)
        if side == Side.FIRM:
            _firm_is_on_the_site(row, _cannot_reach_the_couple())
        message = Message.objects.create(recipient=row, sender=sender, side=side, text=text)
        if side == Side.FIRM:
            waiting = row.status in (RecipientStatus.NEW, RecipientStatus.SEEN)
            _replied(row, RecipientStatus.ANSWERED if waiting else None)
    return message


def mark_seen(recipient: InquiryRecipient) -> None:
    """Фирмата е отворила новото запитване."""
    now = timezone.now()
    seen = InquiryRecipient.objects.filter(pk=recipient.pk, status=RecipientStatus.NEW).update(
        status=RecipientStatus.SEEN, seen_at=now, updated_at=now
    )
    if seen:
        recipient.status, recipient.seen_at = RecipientStatus.SEEN, now


# --- Офертата: фирмата -----------------------------------------------------------


def _current_offer(recipient: InquiryRecipient) -> Offer:
    """Неоттеглената оферта при получателя; 404, ако няма."""
    offer = recipient.offers.exclude(status=OfferStatus.WITHDRAWN).first()
    if offer is None:
        raise NotFound()
    return offer


def _not_declined(recipient: InquiryRecipient) -> None:
    if recipient.status == RecipientStatus.DECLINED:
        raise Refused(_("This inquiry has been declined."), "inquiry_declined")


def _only_a_draft(offer: Offer) -> None:
    if offer.status != OfferStatus.DRAFT:
        raise Refused(
            _("The offer has already been sent. Withdraw it and make a new one."),
            "offer_not_draft",
        )


def _deal_not_cancelled(recipient: InquiryRecipient) -> None:
    """След отменена сделка в същия разговор нова оферта не се прави и не се праща."""
    if conversation_closed(recipient):
        raise Refused(
            _(
                "The deal from this conversation was cancelled, so no new offer can be "
                "made here."
            ),
            "deal_cancelled",
        )


def _offer_exists() -> Refused:
    return Refused(
        _("There is already an offer for this inquiry. Withdraw it before making a new one."),
        "offer_exists",
    )


def create_offer(recipient: InquiryRecipient, fields: dict) -> Offer:
    """Нова чернова. След приета оферта — предложение за нова версия на сделката."""
    with transaction.atomic():
        row = _locked(recipient.pk)
        _not_declined(row)
        _deal_not_cancelled(row)
        closed = (OfferStatus.WITHDRAWN, OfferStatus.ACCEPTED)
        if row.offers.exclude(status__in=closed).exists():
            raise _offer_exists()
        try:
            with transaction.atomic():
                return Offer.objects.create(
                    recipient=row, currency=row.business.currency, **fields
                )
        except IntegrityError:
            raise _offer_exists() from None


def change_offer(recipient: InquiryRecipient, fields: dict) -> Offer:
    """Променя черновата. Пратената оферта не се променя под очите на двойката."""
    with transaction.atomic():
        offer = _current_offer(_locked(recipient.pk))
        _only_a_draft(offer)
        for name, value in fields.items():
            setattr(offer, name, value)
        offer.save()
    return offer


def send_offer(recipient: InquiryRecipient) -> Offer:
    """Изпраща черновата на двойката; без всички задължителни полета — отказ."""
    with transaction.atomic():
        row = _locked(recipient.pk)
        offer = _current_offer(row)
        _not_declined(row)
        _only_a_draft(offer)
        _deal_not_cancelled(row)
        _firm_is_on_the_site(row, _cannot_reach_the_couple())
        errors = offer.sending_errors(today_of(row.inquiry.wedding))
        if errors:
            raise ValidationError({name: [str(text)] for name, text in errors.items()})
        offer.status = OfferStatus.SENT
        offer.sent_at = timezone.now()
        offer.save(update_fields=["status", "sent_at", "updated_at"])
        _replied(row, RecipientStatus.OFFER)
        if not _couple_was_just_told(row, offer):
            letters.offer_new(row)
    return offer


def _couple_was_just_told(recipient: InquiryRecipient, offer: Offer) -> bool:
    """Има ли скорошна оферта от тази фирма, на която двойката не е отговорила.

    Без това „нова, изпрати, оттегли“ наред трупа писма без край и изяжда
    дневната бройка писма. Отговор на двойката (приета или отказана оферта)
    отваря пътя за ново писмо веднага.
    """
    since = timezone.now() - timedelta(hours=get_setting(LETTER_GAP_KEY, LETTER_GAP))
    answered = recipient.offers.aggregate(last=Max("decided_at"))["last"]
    if answered:
        since = max(since, answered)
    return recipient.offers.exclude(pk=offer.pk).filter(sent_at__gt=since).exists()


def _without_a_waiting_offer(recipient: InquiryRecipient) -> str:
    """Състоянието, когато новата оферта отпадне: приетата по-рано остава в сила."""
    if recipient.offers.filter(status=OfferStatus.ACCEPTED).exists():
        return RecipientStatus.ACCEPTED
    return RecipientStatus.ANSWERED


def withdraw_offer(recipient: InquiryRecipient) -> Offer:
    """Фирмата оттегля офертата си: чернова, пратена или отказана от двойката."""
    with transaction.atomic():
        row = _locked(recipient.pk)
        offer = _current_offer(row)
        if offer.status == OfferStatus.ACCEPTED:
            raise Refused(_("An accepted offer cannot be withdrawn."), "offer_accepted")
        offer.status = OfferStatus.WITHDRAWN
        offer.save(update_fields=["status", "updated_at"])
        if row.status == RecipientStatus.OFFER:
            row.status = _without_a_waiting_offer(row)
            row.save(update_fields=["status", "updated_at"])
    return offer


def decline_inquiry(recipient: InquiryRecipient) -> InquiryRecipient:
    """Фирмата отказва запитването. Черновата или чакащата оферта се оттегля."""
    with transaction.atomic():
        row = _locked(recipient.pk)
        _not_declined(row)
        if row.offers.filter(status=OfferStatus.ACCEPTED).exists():
            raise Refused(
                _("The couple has accepted your offer: the inquiry cannot be declined."),
                "offer_accepted",
            )
        row.offers.filter(status__in=(OfferStatus.DRAFT, OfferStatus.SENT)).update(
            status=OfferStatus.WITHDRAWN, updated_at=timezone.now()
        )
        _replied(row, RecipientStatus.DECLINED)
        letters.business_decision(row)
    return row


# --- Офертата: двойката ----------------------------------------------------------


def _open_for_answer(offer_id: int) -> tuple[InquiryRecipient, Offer]:
    """Пратена и неизтекла оферта, заключена заедно с получателя ѝ."""
    recipient_id = Offer.objects.values_list("recipient_id", flat=True).get(pk=offer_id)
    row = _locked(recipient_id)
    offer = row.offers.get(pk=offer_id)
    if offer.status != OfferStatus.SENT:
        raise Refused(_("This offer is no longer waiting for an answer."), "offer_not_open")
    if offer.valid_until is not None and offer.valid_until < today_of(row.inquiry.wedding):
        raise Refused(_("The offer has expired."), "offer_expired")
    return row, offer


def _decide(row: InquiryRecipient, offer: Offer, status: str, recipient_status: str) -> Offer:
    offer.status = status
    offer.decided_at = timezone.now()
    offer.save(update_fields=["status", "decided_at", "updated_at"])
    row.status = recipient_status
    row.save(update_fields=["status", "updated_at"])
    letters.offer_decided(row, accepted=status == OfferStatus.ACCEPTED)
    return offer


def accept_offer(offer: Offer, *, by) -> Offer:
    """Двойката (`by`) приема офертата.

    В същата операция става сделка (или нейна следваща версия): тя заключва
    текста на офертата и помни кой от двойката я е потвърдил.
    """
    with transaction.atomic():
        row, offer = _open_for_answer(offer.pk)
        _firm_is_on_the_site(
            row, _("This firm is no longer on the site, so its offer cannot be accepted.")
        )
        today = today_of(row.inquiry.wedding)
        if offer.performance_date is not None and offer.performance_date < today:
            raise Refused(_("The day of the performance has already passed."), "offer_expired")
        # Заварена или добавена от таблото оферта без задължителните полета не
        # става договор. Изтеклият срок е отсят по-горе.
        if offer.sending_errors(today):
            raise Refused(
                _("The offer is incomplete. Ask the firm to send it again."),
                "offer_incomplete",
            )
        # Преди писмата: сделката може още да откаже.
        open_from_offer(offer, by=by)
        return _decide(row, offer, OfferStatus.ACCEPTED, RecipientStatus.ACCEPTED)


def decline_offer(offer: Offer) -> Offer:
    """Двойката отказва офертата; разговорът продължава, а приета по-рано остава."""
    with transaction.atomic():
        row, offer = _open_for_answer(offer.pk)
        return _decide(row, offer, OfferStatus.DECLINED, _without_a_waiting_offer(row))


# --- Пробните данни ----------------------------------------------------------------


def spread_sample(inquiry: Inquiry, *, days: int) -> None:
    """Разговорите по запитване на пробната двойка изглеждат водени през последните `days` дни.

    seed_demo ги прави наведнъж и без това всяка реплика щеше да е от една и съща
    минута. Сменят се само часовете; редът остава, а последната стъпка е от вчера.
    Приемането остава от днес, както е записано в сделката. Запитване на друга двойка се отказва.
    """
    wedding = inquiry.wedding
    if not is_sample_wedding(wedding):
        raise ValueError("Само запитванията на пробната двойка се преместват във времето.")
    zone, today = country_time_zone(wedding.country), today_of(wedding)

    def moment(day: int, minutes: int = 0) -> datetime:
        """Ден `day` след запитването, около обяд; никога днес или по-късно."""
        date = today - timedelta(days=max(days - day, 1))
        return datetime.combine(date, time(11, 20), tzinfo=zone) + timedelta(minutes=minutes)

    Inquiry.objects.filter(pk=inquiry.pk).update(created_at=moment(0))
    for recipient in inquiry.recipients.all():
        messages = list(recipient.messages.all())
        offers = list(recipient.offers.filter(sent_at__isnull=False))
        steps = sorted([*messages, *offers], key=lambda row: row.created_at)
        times = {"created_at": moment(0)}
        if recipient.seen_at:
            times["seen_at"] = moment(0, minutes=95)
        for number, row in enumerate(steps, start=1):
            at = moment(number * (days - 1) // len(steps), minutes=number * 37)
            if isinstance(row, Offer):
                Offer.objects.filter(pk=row.pk).update(created_at=at, sent_at=at)
            else:
                Message.objects.filter(pk=row.pk).update(created_at=at)
            if recipient.first_reply_at and "first_reply_at" not in times:
                if isinstance(row, Offer) or row.side == Side.FIRM:
                    times["first_reply_at"] = at
        InquiryRecipient.objects.filter(pk=recipient.pk).update(**times)
