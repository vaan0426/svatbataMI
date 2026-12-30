"""Подготовката на пробната сватба: задачи, програма, запитвания, оферти и сделки.

    ensure(couple, today, rebuild=False)   # прави я, ако я няма; с rebuild — отначало
    delete_deals(couple)                   # преди махането на пробните данни

Правилата за всички пробни данни са в началото на demo.py. Нищо не се записва
покрай услугите: запитванията, офертите и сделките минават през същите функции
като при истинска двойка и техните ограничения важат и тук. Каквото откажат (по-малка
граница, сложена от екипа; фирма, чийто вид е затворен), отпада само за своето
запитване и командата го казва — останалото се прави.

Задачите и програмата са на MG (apps/weddings/demo.py). Нито една реплика не казва
кои са двамата: фирмата вижда само каквото ѝ дава и сайтът.
"""

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from rest_framework.exceptions import APIException, NotFound

from apps.deals import services as deals
from apps.deals.models import InstalmentKind
from apps.deals.totals import current_instalments
from apps.directory.models import Business, ServiceCategory
from apps.guests import demo as guest_part
from apps.inquiries import services as inquiries
from apps.inquiries.models import Inquiry, RecipientStatus, Side
from apps.weddings import demo as wedding_part

from .demo import DEMO_VENUE_FIRM, WEDDING_DAYS_MIN_AHEAD, WEDDING_TITLE

# --- Стъпките в един разговор --------------------------------------------------------


@dataclass(frozen=True)
class Couple:
    """Реплика на двойката."""

    text: str


@dataclass(frozen=True)
class Firm:
    """Реплика на фирмата."""

    text: str


@dataclass(frozen=True)
class SendOffer:
    """Фирмата праща оферта за деня на сватбата.

    Валидна е до деня, в който пробната сватба се прави отначало: в пробния профил
    не остава изтекла оферта.
    """

    included: str
    price: str
    deposit: str
    cancellation: str
    message: str = ""


# Фирмата е отворила запитването; отказала го е; двойката е приела офертата.
SEEN, DECLINE, ACCEPT = "seen", "decline", "accept"


@dataclass(frozen=True)
class Ask:
    """Едно запитване: задачата, от която тръгва, и разговорът с всяка фирма поотделно."""

    task: str
    category: str
    message: str
    # Преди колко дни е пратено.
    days: int
    # Име на примерна фирма (CATALOGUE в demo.py) -> стъпките.
    talks: dict[str, tuple]


# --- Съдържанието --------------------------------------------------------------------

DJ_FIRM = "Примерен DJ „Ритъм“"
HOST_FIRM = "Примерен водещ „Микрофон“"
# Менюто в офертата на ресторанта; цената ѝ е неговата за WEDDING_GUESTS гости.
VENUE_MENU = "Меню „Празник“"

ASKS = (
    Ask(
        task=wedding_part.VENUE_TASK,
        category=ServiceCategory.VENUE,
        message=(
            "Здравейте! Търсим ресторант за сватба с около 120 гости, вечеря с танци. "
            "Свободни ли сте на тази дата и какво включва менюто?"
        ),
        days=14,
        talks={
            DEMO_VENUE_FIRM: (
                SEEN,
                Firm(
                    "Здравейте и благодарим за запитването! Датата е свободна. Голямата ни "
                    "зала побира 120 гости с място за танци и има изход към градината. "
                    "Препоръчваме меню „Празник“."
                ),
                Couple("Звучи чудесно. Може ли да донесем своя торта и свои напитки?"),
                Firm(
                    "Торта — да, без такса. За свои напитки таксата е 3 евро на бутилка. "
                    "Окончателния брой гости ни кажете до 14 дни преди празника."
                ),
                SendOffer(
                    included=(
                        "Меню „Празник“ за 120 гости (62 евро на човек), Голямата зала за "
                        "цялата вечер, маси и столове, обслужване."
                    ),
                    price="7440.00",
                    deposit="1500.00",
                    cancellation=(
                        "Отказ до 90 дни преди датата — капарото се връща. След това остава "
                        "за ресторанта."
                    ),
                    message="Както се разбрахме, изпращаме офертата за Голямата зала.",
                ),
                Couple("Благодарим! Всичко е ясно, приемаме офертата."),
                ACCEPT,
            ),
            "Примерна зала „Бялата роза“": (
                SEEN,
                Firm(
                    "Здравейте! За съжаление залата вече е запазена за този ден. Пожелаваме "
                    "Ви прекрасна сватба!"
                ),
                DECLINE,
            ),
        },
    ),
    Ask(
        task=wedding_part.DJ_TASK,
        category=ServiceCategory.DJ,
        message=(
            "Здравейте! Търсим диджей за сватба с около 120 гости — от първия танц до "
            "след полунощ. Имате ли собствена озвучителна техника?"
        ),
        days=10,
        talks={
            DJ_FIRM: (
                SEEN,
                Firm(
                    "Здравейте! Свободен съм на датата. Идвам със собствено озвучаване и "
                    "осветление за зала до 200 души."
                ),
                Couple("Може ли да изпратим списък с песни? Искаме и малко народна музика за хоро."),
                Firm(
                    "Разбира се. Изпратете ми списъка до две седмици преди сватбата, както "
                    "и песните, които не искате да чуете."
                ),
                SendOffer(
                    included=(
                        "Музика от 18:00 до 01:00, озвучаване и осветление, микрофон за "
                        "водещия, среща за избор на песните."
                    ),
                    price="850.00",
                    deposit="200.00",
                    cancellation="Отказ до 60 дни преди датата — капарото се връща.",
                ),
                Couple("Прекрасно, приемаме!"),
                ACCEPT,
            ),
        },
    ),
    Ask(
        task=wedding_part.PHOTO_TASK,
        category=ServiceCategory.PHOTO,
        message=(
            "Здравейте! Търсим фотограф за целия ден — от приготовленията до първите "
            "танци. Около 120 гости. Какво предлагате и кога получаваме снимките?"
        ),
        days=6,
        talks={
            "Примерно фото студио „Светлина“": (
                SEEN,
                Firm(
                    "Здравейте! Датата е свободна. Снимаме двама фотографи, от "
                    "приготовленията до рязането на тортата. Снимките са готови до 6 "
                    "седмици след сватбата."
                ),
                SendOffer(
                    included=(
                        "Двама фотографи за целия ден (12 часа), поне 600 обработени "
                        "снимки, албум 30×30 см."
                    ),
                    price="1290.00",
                    deposit="300.00",
                    cancellation="Отказ до 60 дни преди датата — капарото се връща.",
                ),
            ),
            "Примерен фотограф „Миг“": (
                SEEN,
                SendOffer(
                    included=(
                        "Един фотограф за 8 часа, поне 350 обработени снимки в онлайн "
                        "галерия, пътуване от Пловдив. Без албум."
                    ),
                    price="780.00",
                    deposit="150.00",
                    cancellation="Капарото не се връща; датата може да се смени веднъж.",
                    message="Можем да добавим албум за 220 евро, ако решите.",
                ),
            ),
            "Примерно фото студио „Залез“": (SEEN,),
        },
    ),
    Ask(
        task=wedding_part.DECOR_TASK,
        category=ServiceCategory.DECOR,
        message=(
            "Здравейте! Искаме украса в бяло и лавандула за залата и за масата на "
            "младоженците, 12 маси. Може ли да ни кажете какво предлагате и на каква цена?"
        ),
        days=1,
        talks={"Примерна украса „Лавандула“": ()},
    ),
)


# --- Кога се прави -------------------------------------------------------------------


def ensure(couple, today, *, rebuild: bool = False) -> tuple[str, ...] | None:
    """Прави подготовката на пробната сватба, ако тя няма никаква.

    С `rebuild` (датата е преместена) наличната първо се маха. Връща задачите, по
    които запитването е отказано; None — нищо не е правено.
    """
    wedding = couple.weddings.filter(title=WEDDING_TITLE).order_by("pk").first()
    if wedding is None:
        return None
    if _has_planning(wedding):
        if not rebuild:
            return None
        _clear(wedding)
    return _make(wedding, couple, today)


def _has_planning(wedding) -> bool:
    return (
        wedding_part.has_planning(wedding)
        or wedding.inquiries.exists()
        or wedding.deals.exists()
    )


def _clear(wedding) -> None:
    _delete_deals_of(wedding)
    wedding.inquiries.all().delete()
    wedding_part.clear(wedding)


def delete_deals(couple) -> None:
    """Сделките на пробната двойка с примерни фирми; останалото пада със сватбите ѝ."""
    for wedding in couple.weddings.all():
        _delete_deals_of(wedding)


def _delete_deals_of(wedding) -> None:
    for deal in wedding.deals.filter(business__is_demo=True).order_by("pk"):
        deals.delete_sample_deal(deal)


# --- Правенето -----------------------------------------------------------------------


def _firm(name: str) -> Business | None:
    """Примерната фирма, ако двойките я виждат днес."""
    return Business.objects.approved().filter(name=name, is_demo=True).first()


def _make(wedding, couple, today) -> tuple[str, ...]:
    wedding_part.start_tasks(wedding, couple)
    guest_part.add_sample_people(wedding)
    sent, refused = [], []
    for ask in ASKS:
        try:
            # Отказано запитване не оставя половин разговор.
            with transaction.atomic():
                sent.append((_send(ask, wedding, couple), ask.days))
        except APIException:
            refused.append(ask.task)
    _add_declined_offer(wedding, couple)
    _add_last_word_of_the_firm(wedding)
    # Накрая: преместено по-рано, запитването нямаше да влезе в дневната граница.
    for inquiry, days in sent:
        inquiries.spread_sample(inquiry, days=days)

    agreed = {deal.category: deal for deal in wedding.deals.select_related("business")}
    venue_deal = agreed.get(ServiceCategory.VENUE)
    dj_deal = agreed.get(ServiceCategory.DJ)
    if venue_deal:
        wedding_part.choose_venue(wedding, venue_deal.business, VENUE_MENU)
        _mark_deposit(venue_deal, couple, today, by_couple_only=True)
    if dj_deal:
        _mark_deposit(dj_deal, couple, today, by_couple_only=False)

    host = _firm(HOST_FIRM)
    wedding_part.fill_tasks(wedding, couple, today, host=host)
    wedding_part.fill_costs(wedding, couple)
    leads = {
        "venue": venue_deal.business if venue_deal else None,
        "dj": dj_deal.business if dj_deal else None,
        "host": host,
    }
    wedding_part.make_programme(wedding, leads=leads)
    return tuple(refused)


# --- Отказаната оферта ---------------------------------------------------------------

# Третото фотостудио праща оферта, която двойката отказва — за да се вижда и този надпис.
DECLINED_FIRM = "Примерно фото студио „Залез“"
DECLINED_OFFER = SendOffer(
    included="Един фотограф за 10 часа и поне 400 обработени снимки. Без албум.",
    price="990.00",
    deposit="200.00",
    cancellation="Отказ до 30 дни преди датата — капарото се връща.",
)
SEEN_DECOR_FIRM = "Примерна украса „Лавандула“"


def _add_declined_offer(wedding, couple) -> None:
    """Отказаната оферта и отворено запитване за украса (за да личи и „видяно“).

    Само по вече пратените запитвания и преди да се преместят във времето. Каквото не
    може (запитването е отпаднало, фирмата я няма, отказ на услугата), просто липсва.
    """
    for name, step in ((DECLINED_FIRM, DECLINED_OFFER), (SEEN_DECOR_FIRM, SEEN)):
        firm = _firm(name)
        recipient = firm and firm.inquiry_recipients.filter(inquiry__wedding=wedding).first()
        if recipient is None:
            continue
        try:
            with transaction.atomic():
                _take(step, recipient, firm, wedding, couple)
                if isinstance(step, SendOffer):
                    inquiries.decline_offer(recipient.offers.get())
        except APIException:
            continue


# --- Последната дума на пробния ресторант ----------------------------------------------

LAST_WORD = (
    "Благодарим Ви и ние! Запазваме датата за Вас. Ако междувременно имате въпроси, пишете "
    "ни тук."
)


def _add_last_word_of_the_firm(wedding) -> None:
    """Ресторантът отговаря и след приетата оферта.

    Иначе последна е писала двойката и в списъка на пробния ресторант до „Приета оферта“
    стои и „Чака отговора ви“ — вярно по правилото, но объркващо за първи пример.
    Преди да се преместят разговорите във времето; без приета оферта не прави нищо.
    """
    firm = _firm(DEMO_VENUE_FIRM)
    recipient = firm and firm.inquiry_recipients.filter(
        inquiry__wedding=wedding, status=RecipientStatus.ACCEPTED
    ).first()
    if recipient is None:
        return
    try:
        _take(Firm(LAST_WORD), recipient, firm, wedding, couple=None)
    except APIException:
        return


def _send(ask: Ask, wedding, couple) -> Inquiry:
    firms = {name: firm for name in ask.talks if (firm := _firm(name))}
    if not firms:
        raise NotFound()
    inquiry = inquiries.send_inquiry(
        wedding,
        sender=couple,
        business_ids=[firm.pk for firm in firms.values()],
        category=ask.category,
        message=ask.message,
        event_date=wedding.date,
        guests_count=wedding.expected_guests or None,
        task=wedding_part.task_of(wedding, ask.task),
    )
    recipients = {row.business_id: row for row in inquiry.recipients.all()}
    for name, firm in firms.items():
        for step in ask.talks[name]:
            _take(step, recipients[firm.pk], firm, wedding, couple)
    return inquiry


def _take(step, recipient, firm, wedding, couple) -> None:
    """Една стъпка от разговора, както я прави съответната страна на сайта."""
    if step == SEEN:
        inquiries.mark_seen(recipient)
    elif step == DECLINE:
        inquiries.decline_inquiry(recipient)
    elif step == ACCEPT:
        inquiries.accept_offer(recipient.offers.get(), by=couple)
    elif isinstance(step, Couple):
        inquiries.post_message(recipient, sender=couple, side=Side.COUPLE, text=step.text)
    elif isinstance(step, Firm):
        inquiries.post_message(recipient, sender=firm.owner, side=Side.FIRM, text=step.text)
    else:
        inquiries.create_offer(
            recipient,
            {
                "included": step.included,
                "final_price": Decimal(step.price),
                "deposit_amount": Decimal(step.deposit),
                "performance_date": wedding.date,
                "valid_until": wedding.date - timedelta(days=WEDDING_DAYS_MIN_AHEAD),
                "withdrawal_note": step.cancellation,
                "message": step.message,
            },
        )
        inquiries.send_offer(recipient)


def _mark_deposit(deal, couple, today, *, by_couple_only: bool) -> None:
    """Капарото: отбелязано от двойката и чака фирмата, или от фирмата и потвърдено."""
    deposit = next(
        row for row in current_instalments(deal) if row.kind == InstalmentKind.DEPOSIT
    )
    firm_owner = deal.business.owner
    first, side = (couple, Side.COUPLE) if by_couple_only else (firm_owner, Side.FIRM)
    mark = deals.mark(
        deal,
        deposit.pk,
        by=first,
        side=side,
        amount=deposit.amount,
        moved_on=today,
        note="Капаро по банков път" if by_couple_only else "Капаро в брой",
    )
    if not by_couple_only:
        deals.confirm_mark(deal, deposit.pk, mark.pk, by=couple, side=Side.COUPLE)
