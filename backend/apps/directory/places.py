"""Мястото на фирмата на картата — от адреса, записан за нея.

Правилото при запис (settle_place, вика го Business.save):

1. примерна фирма: мястото ѝ е измислено („sample“) и никога не се търси;
2. двете числа са сменени в този запис: точка, поставена на ръка („manual“) —
   дори и адресът да е сменен заедно с тях;
3. сменен е адресът или градът, без числата: старата точка отпада и се търси
   по новия адрес;
4. числата са махнати: мястото пак се взима от адреса;
5. нищо не е сменено: мястото си остава. Фирма без точно място, чийто адрес се
   записва пак, се търси още веднъж (вече отговореното не се пита наново).

Точно място по адрес има само пълен адрес — с номер (house_number). Адрес без
номер не се праща никъде: фирмата остава в града си. Приема се само отговор със
същия номер, и то улица или сграда близо до града, чиято улица е от същия вид
като написания: „бул.“ и „пл.“ искат булевард и площад, „ул.“ — улица, а без
такава дума видът не се гледа. Останат ли такива на повече от SAME_ADDRESS_KM
един от друг, не се гадае кой е. Въпросите за едно търсене са
най-много два: адресът, както е записан, и — ако по него няма приет отговор —
краткият (short_query): само улицата с номера ѝ, без „ул.“, „бул.“ или „пл.“ и
без блок, вход, етаж и другите подробности, после градът.

Търсенето (look_up) тръгва след края на операцията към базата, в отделна
нишка, и никой не го чака. Заявките навън са най-много една на две секунди за
всички процеси на сървъра (PlaceLookup.slot), с дневна граница за фирма и с
пазени отговори — отговорът важи само за града, за който е питано. Дневната
граница брои търсенията, не заявките. Неуспех не
проваля записа: фирмата остава без точно място и
се брои в града си. Самата заявка е в geocoder.py.

Числата, които може да се сменят, са в core.Setting:
place_lookups_per_firm_day и place_max_km_from_town.
"""

import logging
import math
import re
import threading
import time
from datetime import timedelta
from itertools import combinations

from django.conf import settings
from django.db import IntegrityError, connections, transaction
from django.utils import timezone

from apps.core.geo import bounding_box, distance_km
from apps.core.services import get_setting

from . import geocoder
from .models import Business, LookupOutcome, PlaceLookup, PlaceSource

logger = logging.getLogger(__name__)

# Прозорецът от време, в който тръгва най-много една заявка. Две секунди, за да
# не се наруши правилото „една в секунда“ и при малко закъснение.
WINDOW_SECONDS = 2
# Колко прозореца напред се опитват, преди да се откажем.
WINDOWS_TO_TRY = 10
# Колко след началото на своя прозорец още може да тръгне заявката: така две
# заявки от съседни прозорци пак са поне на секунда една от друга.
LATE_SECONDS = 1
# Най-грубият приет резултат: улица (26) или сграда; квартал и град — не, защото
# биха струпали много фирми на едно грешно място.
MIN_PLACE_RANK = 26
# Приетите отговори на един въпрос, раздалечени повече от толкова, са различни
# места със същото име (сграда и магазините в нея са на метри едни от други).
SAME_ADDRESS_KM = 0.5
# Разлика под толкова (около 20 см) е същата точка: форма, върнала числата
# закръглени, не превръща намереното по адрес в поставено на ръка.
SAME_PLACE_DEGREES = 0.000002
# Правоъгълник около държавата: (мин. ширина, макс. ширина, мин. дължина, макс. дължина).
COUNTRY_BOUNDS = {"BG": (41.2, 44.25, 22.3, 28.75)}
# Само в тази държава се търси по адрес (geocoder.search пита само за нея).
LOOK_UP_COUNTRY = "BG"
# Думата за вид улица, където и да е, и на латиница: от нея започва улицата.
_ANY_WORD = (
    r"(?<!\w)(?:(?:улица|булевард|площад)(?!\w)|(?:ул|бул|пл|ul|bul|pl)(?:\.|(?!\w)))"
)
_ANY_STREET_WORD = re.compile(_ANY_WORD, re.IGNORECASE)
# Число веднага след думата, последвано от нищо, запетая, „№“ или дума, е името
# на самата улица: „ул. 202“, „ул. 8 Приморски полк“.
_STREET_NAMED_BY_NUMBER = re.compile(
    rf"({_ANY_WORD})\s*\d{{1,3}}(?=\s*(?:$|[,;(№]|[^\W\d_]{{2,}}))", re.IGNORECASE
)
# Веднага след думата стои само число, а не име („ул. 202 № 5“): числото е името
# на улицата и без думата въпросът („202 5“) не значи нищо.
_ONLY_A_NUMBER_AS_NAME = re.compile(r"\s*\d{1,3}(?!\d|\s*-?\s*[^\W\d_])")
# „до пл. Славейков“ е ориентир, а не улицата на фирмата.
_LANDMARK = re.compile(r"(?<!\w)(?:до|срещу|зад)\s*$", re.IGNORECASE)
# Частите на адреса: улицата с номера ѝ е в една от тях.
_PARTS = re.compile(r"[,;(]")
# Латинските букви, които изглеждат като кирилски — в номера „15A“ и „15А“ са едно.
_LOOK_ALIKE = str.maketrans("ABEKMHOPCTX", "АВЕКМНОРСТХ")
# Телефон, написан в полето за адреса: не е номер на къща и не напуска сървъра.
_PHONES = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        # С надпис или започващ с 0 или +359.
        r"(?<!\w)(?:тел(?:ефон)?|моб|gsm|phone|факс)(?!\w)\.?\s*:?\s*[+(]*\d[\d\s()./-]*",
        r"(?:\+\s*359|(?<![\w.])0)(?:[\s()./-]*\d){6,}",
        # Без водеща нула: „888 123 456“, „987 65 43“, „888123456“.
        r"(?<![\w№])(?:\d{3}(?:[\s.-]\d{2,3}){2,}|\d{2}(?:[\s.-]\d{2}){2,}|\d{7,})(?!\d)",
    )
)
# Какво се маха от адреса, преди да се потърси номерът: числата в тези части не
# са номер на къща. Редът има значение.
_LETTER = r"[^\W\d_]"
_NOT_A_NUMBER = _PHONES + tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        # „3 етаж“, „2-ри ет.“ (но не „15 ет. 3“).
        r"\d+\s*(?:-?\s*(?:ви|ри|ти|ми))?\s*(?:етаж|ет\.)(?!\s*\d)",
        # „, 2 ет“, „5, 1 вход“ — само след запетая или друго число: в
        # „Гурко 34 вх Б“ и „Гурко 34 вход от двора“ числото е номерът.
        r"(?:(?<=[,;(])\s*|(?<=\d)\s+)\d{1,2}\s*(?:-?\s*(?:ви|ри|ти|ми))?\s*(?:ет|вход)(?!\w)"
        rf"(?!\.?\s*(?:№\s*)?(?:\d|{_LETTER}(?!\w)))",
        # Разстояние: „7 км“, „12-ти километър“.
        r"\d+(?:[.,]\d+)?\s*(?:-?\s*(?:ви|ри|ти|ми))?\s*(?:км|километър|километра)(?!\w)",
        # Блок, вход, етаж, зала, стая и подобни с номера или буквата си.
        rf"(?<!\w)(?:блок|бл|вход|вх|етаж|ет|апартамент|ап|офис|оф|магазин|маг|кабинет|каб|км|п\.\s?к|пк"
        rf"|зала|салон|стая|корпус|секция|сграда|склад|студио|ателие|парцел|упи|спирка"
        rf"|bl|vh|et|floor|fl|apt|ap|office)"
        rf"(?!{_LETTER})\.?\s*№?\s*"
        rf"(?:\d+(?:\s?[-–—]\s?\d+)?(?:\s?{_LETTER}(?!\w))?|{_LETTER}(?!\w))",
        # Квартал с число в името: „ж.к. Младост 1“, „кв. Овча купел 2“.
        rf"(?<!\w)(?:ж\.\s?к\.?|жк|квартал|кв|комплекс|к-с|местност|м-ст)(?!\w)\.?\s*"
        rf"(?:(?!(?:ул|бул|пл|улица|булевард|площад)(?!\w)){_LETTER}+[\s.-]*){{0,3}}"
        rf"\d+(?:\s?[АБВ](?!\w))?",
        # Пощенски код или година.
        r"\d{4,}",
    )
)
# Число, което е част от името на улицата: „6-ти септември“, „9 септември“. На
# мястото му остава знак, за да не изглежда следващото число като първо.
_NAME_NUMBERS = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        r"\d+\s*(?:-\s*(?:ти|ви|ри|ми|ва|та|то|ия|ият|и(?=\s+\w))|(?:ти|ви|ри|ми|ва))(?!\w)",
        r"\d+\s+(?=(?:януари|февруари|март|април|май|юни|юли|август|септември|октомври"
        r"|ноември|декември)(?!\w))",
    )
)
_BLOCK = re.compile(r"(?<!\w)(?:блок|бл|bl)(?![^\W\d_])", re.IGNORECASE)
# Номер: до три цифри, по желание буква (долепена, с тире или — в края — с
# интервал), и по желание втори номер след тире или наклонена черта.
_ONE_NUMBER = (
    rf"\d{{1,3}}(?:-?{_LETTER}(?!\w)|\s{_LETTER}(?=\s*(?:$|[,;)]|\.\s*(?:$|,))))?"
)
_HOUSE_NUMBER = re.compile(
    rf"(?<!\w){_ONE_NUMBER}(?:\s*[-–—/]\s*{_ONE_NUMBER})?(?!\d)"
)
# Защо мястото липсва (place_state), когато адресът е без номер.
NO_NUMBER = "no_number"
# Отговорите, които се пазят; „failed“ и „waiting“ не са отговор.
SAVED_OUTCOMES = (LookupOutcome.FOUND, LookupOutcome.NOT_FOUND, LookupOutcome.REFUSED)
# Числата по подразбиране, ако редът в core.Setting липсва.
LOOKUPS_PER_FIRM_DAY = 5
MAX_KM_FROM_TOWN = 40

# Полетата, от които зависи мястото (имената, с които идват и в update_fields).
_WATCHED = {"address", "city", "city_id", "latitude", "longitude", "is_demo"}
_SAVED_VALUES = ("address", "city_id", "latitude", "longitude", "is_demo", "place_source")


# --- Правилото при запис -------------------------------------------------------------


def settle_place(business, update_fields=None):
    """Прилага правилото върху фирма, която ще се запише.

    Връща (update_fields за записа, трябва ли да се търси по адреса). Запис, в
    чиито update_fields няма адрес, град, координати или „примерна“, не чете и
    не променя нищо.
    """
    if update_fields is not None:
        update_fields = list(update_fields)
        if not _WATCHED.intersection(update_fields):
            return update_fields, False
    before = None
    if business.pk is not None:
        saved = Business._base_manager.filter(pk=business.pk)
        before = saved.values(*_SAVED_VALUES).first()
    deferred = business.get_deferred_fields()

    def written(attname: str, name: str = ""):
        """Стойността, която ще бъде в базата след този запис."""
        if before is not None:
            left_out = update_fields is not None and not (
                attname in update_fields or name in update_fields
            )
            if left_out or attname in deferred:
                return before[attname]
        return getattr(business, attname)

    address = written("address") or ""
    city_id = written("city_id", "city")
    latitude = _number(written("latitude"))
    longitude = _number(written("longitude"))
    has_both = latitude is not None and longitude is not None
    look_up = False
    cleared = False

    if before is None:
        moved = latitude is not None or longitude is not None
    else:
        moved = not (
            _same(latitude, before["latitude"]) and _same(longitude, before["longitude"])
        )

    if written("is_demo"):
        source = PlaceSource.SAMPLE if has_both else ""
    elif moved and has_both:
        source = PlaceSource.MANUAL
    elif moved:
        # Махнати или непълни числа: мястото пак идва от адреса.
        source, look_up = "", True
    elif before is None or _clean(address) != _clean(before["address"]) or (
        city_id != before["city_id"]
    ):
        source, look_up, cleared = "", True, True
        latitude = longitude = None
    else:
        source = before["place_source"]
        if source == PlaceSource.SAMPLE:
            # Вече не е примерна: числата остават, все едно са писани на ръка.
            source = PlaceSource.MANUAL if has_both else ""
        # Нищо не е сменено, но мястото още го няма (неуспех, прекъснато
        # търсене, стара фирма): записването на адреса пак го търси.
        address_saved = update_fields is None or "address" in update_fields
        look_up = not source and latitude is None and longitude is None and address_saved

    business.place_source = source
    old = (None, None, "") if before is None else (
        before["latitude"],
        before["longitude"],
        before["place_source"],
    )
    if cleared:
        business.latitude = business.longitude = None
    # Сменен адрес или град пише трите полета и когато прочетеното изглежда
    # същото (празно): търсенето по стария адрес може да запише отговора си
    # между четенето и записа, а той не бива да остане при новия.
    if update_fields is not None and (cleared or (latitude, longitude, source) != old):
        business.latitude, business.longitude = latitude, longitude
        update_fields += [
            name
            for name in ("latitude", "longitude", "place_source")
            if name not in update_fields
        ]
    look_up = look_up and settings.GEOCODER != "off" and bool(address.strip())
    return update_fields, look_up


def check_pin(city, latitude, longitude) -> str | None:
    """Може ли точка, поставена на ръка, да е мястото на фирма в този град.

    `latitude` и `longitude` са числа или None. Връща None (може — и когато и
    двете са празни) или един от кодовете:
    - "place_incomplete" — дадено е само едното число;
    - "place_outside_country" — точката е извън държавата на града;
    - "place_too_far" — по-далеч от центъра на града, отколкото
      place_max_km_from_town.
    """
    if latitude is None and longitude is None:
        return None
    if latitude is None or longitude is None:
        return "place_incomplete"
    latitude, longitude = float(latitude), float(longitude)
    if not _in_country(city.country, latitude, longitude):
        return "place_outside_country"
    away = distance_km(city.latitude, city.longitude, latitude, longitude)
    if away > max_km():
        return "place_too_far"
    return None


def looks_up(business) -> bool:
    """Търси ли се мястото на тази фирма по адреса ѝ, щом има такъв.

    Не — когато услугата е изключена, фирмата е примерна или градът не е в
    България. Иска `business.city`.
    """
    return (
        settings.GEOCODER != "off"
        and not business.is_demo
        and business.city.country == LOOK_UP_COUNTRY
    )


def pin_unmoved(business, latitude, longitude) -> bool:
    """Същата точка ли е като записаната за фирмата (с разликата от закръгляне)."""
    return _same(latitude, business.latitude) and _same(longitude, business.longitude)


def place_state(business) -> dict:
    """Какво да се каже на самата фирма за мястото ѝ (не е за публичните отговори).

    - "source": "" | "address" | "manual" | "sample";
    - "has_place": има ли и двете числа;
    - "can_look_up": търси ли се сегашният адрес изобщо (looks_up и пълен
      адрес). Дневната граница не се гледа тук;
    - "reason": "no_number" — адресът би се търсил, но е без номер и затова не
      се праща (и когато има точка: махне ли се, нова няма да дойде); иначе "".
    """
    has_place = business.latitude is not None and business.longitude is not None
    asked = looks_up(business) and bool(place_query(business.address, business.city.name))
    full = asked and bool(house_number(business.address))
    return {
        "source": business.place_source,
        "has_place": has_place,
        "can_look_up": full,
        "reason": NO_NUMBER if asked and not full else "",
    }


def stopped_by_the_day_limit(business) -> int | None:
    """Дневната граница, ако заради нея сегашният адрес не се търси; иначе None.

    Иска `business.city` (ползвай select_related("city")).
    """
    if business.latitude is not None and business.longitude is not None:
        return None
    if not place_state(business)["can_look_up"]:
        return None
    query = place_query(business.address, business.city.name)
    limit = _day_limit()
    if limit <= 0 or _asked_today(business.pk) < limit:
        return None
    return None if saved_answer(business.city_id, query) else limit


def saved_answer(city_id: int, query: str) -> PlaceLookup | None:
    """Последният отговор за точно този адрес в точно този град.

    Градът се гледа по номер, не по име: има различни градове с едно име.
    """
    return PlaceLookup.objects.filter(
        city_id=city_id, query=query, outcome__in=SAVED_OUTCOMES, repeat=False
    ).first()


# --- Търсенето по адрес --------------------------------------------------------------


def ask_after_commit(business_id: int) -> None:
    """Търси мястото, след като текущата операция към базата приключи успешно.

    Ако тя бъде отказана, нищо не тръгва. Не хвърля грешка и не се чака.
    """
    transaction.on_commit(lambda: _start(business_id))


def _start(business_id: int) -> None:
    if not settings.PLACES_IN_BACKGROUND:
        look_up(business_id)
        return
    try:
        threading.Thread(
            target=_look_up_and_close, args=(business_id,), name=f"place-{business_id}"
        ).start()
    except RuntimeError as error:
        # Няма как да се пусне нова нишка; записът вече е станал и остава.
        _log(business_id, type(error).__name__)


def _look_up_and_close(business_id: int) -> None:
    try:
        look_up(business_id)
    finally:
        # Нишката си е отворила своя връзка към базата — затваря я.
        connections.close_all()


def look_up(business_id: int) -> None:
    """Намира мястото на фирмата по адреса ѝ и го записва, ако може.

    Не хвърля: при неуспех фирмата остава без точно място, а в дневника на
    сървъра отиват само номерът ѝ и видът на грешката.
    """
    try:
        _look_up(business_id)
    except geocoder.NetworkNotAllowed:
        # Само при пробите: да не мине незабелязано.
        raise
    except Exception as error:
        _log(business_id, type(error).__name__)


def _look_up(business_id: int) -> None:
    if settings.GEOCODER == "off":
        return
    firm = Business.objects.select_related("city").filter(pk=business_id).first()
    if firm is None or firm.is_demo or firm.place_source:
        return
    if firm.city.country != LOOK_UP_COUNTRY:
        return
    query = place_query(firm.address, firm.city.name)
    number = house_number(firm.address)
    kind = street_kind(firm.address)
    if not query or not number:
        # Адрес без номер не се праща: фирмата остава в града си.
        return

    known = saved_answer(firm.city_id, query)
    if known is not None:
        # Пазеното място минава през същата проверка като новото: границата
        # около града може да е свалена оттогава.
        if known.outcome == LookupOutcome.FOUND and (
            check_pin(firm.city, known.latitude, known.longitude) is None
        ):
            _write(firm, known.latitude, known.longitude)
        return

    if _asked_today(firm.pk) >= _day_limit():
        return

    lookup = _wait_for_window(firm, query)
    if lookup.slot is None:
        _log(firm.pk, "no free window")
        return

    outcome, place = _ask(firm, query, number, kind)
    second = short_query(firm.address, firm.city.name)
    # Втори въпрос — само когато услугата е отговорила, но не с тази къща.
    if second and place is None and outcome != LookupOutcome.FAILED:
        first = outcome
        if _wait_for_window(firm, second, repeat=True).slot is None:
            _log(firm.pk, "no free window")
            outcome = LookupOutcome.FAILED
        else:
            outcome, place = _ask(firm, second, number, kind)
            if outcome == LookupOutcome.NOT_FOUND:
                outcome = first
    latitude, longitude = place or (None, None)
    PlaceLookup.objects.filter(pk=lookup.pk).update(
        outcome=outcome, latitude=latitude, longitude=longitude
    )
    if place:
        _write(firm, latitude, longitude)


def house_number(address: str) -> str:
    """Номерът на къщата в адреса — или празно, ако адресът не е пълен.

    Махат се блокът, входът, етажът, залата, стаята и подобните, пощенският код,
    телефонът, разстоянието, числото на квартала и числото в името на улицата
    („ул. 202“ няма номер, „ул. 202 № 5“ е номер 5).
    Ако има „ул.“, „бул.“ или „пл.“, гледа се само от тази дума нататък и се
    взима последното число в първата част (до запетая или скоба), в която има
    число: написаното след номера не го заменя. Без такава дума — последното.
    Връща го изравнен: „15“, „15А“, „15-17“ (важи всеки от двата), „15/2“.
    Адрес с блок и без улица и „№“ няма номер: „Младост 1, бл. 5“.
    """
    return _read_address(address)[0]


def street_kind(address: str) -> str:
    """Видът на улицата, написан в адреса: „ул“, „бул“ или „пл“.

    Празно — няма дума за улица (ориентирът „до пл. …“ не се брои) или адресът
    е без номер.
    """
    return _read_address(address)[2]


def _read_address(address: str) -> tuple[str, str, str]:
    """(номерът на къщата, парчето с улицата и номера, видът на улицата).

    Без номер и трите са празни. Общо за house_number, street_kind и
    short_query, за да не се разминат. Парчето е без
    подробностите и кавичките: от думата за улица до края на частта с номера, а
    без такава дума — целият текст.
    """
    text = _clean(re.sub(r"[\"'„“”‟«»‘’‚‛]", " ", address or ""))
    if _BLOCK.search(text) and "№" not in text and not _ANY_STREET_WORD.search(text):
        return "", "", ""
    for pattern in _NOT_A_NUMBER:
        text = pattern.sub(" ", text)
    # Числото се търси в прикрития текст, а думите се взимат от неприкрития.
    # Прикриването не добавя и не маха разделители: частите им съвпадат по ред.
    masked = _mask_name_numbers(text)
    word = _street_word(masked)
    if word is None:
        tail, parts, ends = text, [masked], [len(text)]
    else:
        tail = text[_street_word(text).start() :]
        parts = _PARTS.split(masked[word.start() :])
        ends = [mark.start() for mark in _PARTS.finditer(tail)] + [len(tail)]
    for part, end in zip(parts, ends):
        found = list(_HOUSE_NUMBER.finditer(part))
        if found:
            kind = ""
            if word is not None:
                # „пл. Х, ул. У 6“: видът е на улицата, до чието име стои номерът.
                nearer = [
                    other
                    for other in _ANY_STREET_WORD.finditer(part, 0, found[-1].start())
                    if not _LANDMARK.search(part[: other.start()])
                ]
                kind = _kind_of((nearer[-1] if nearer else word)[0])
            return _fold(found[-1][0]), tail[:end], kind
    return "", "", ""


def _kind_of(name: str) -> str:
    """Видът по думата в началото: „бул“, „пл“, иначе „ул“ (и само име)."""
    word = _ANY_STREET_WORD.match(name.strip())
    start = word[0].lower() if word else ""
    if start.startswith(("бул", "bul")):
        return "бул"
    return "пл" if start.startswith(("пл", "pl")) else "ул"


def _mask_name_numbers(text: str) -> str:
    """Числата от името на улицата стават „¤“, за да не минат за номер на къща."""
    for pattern in _NAME_NUMBERS:
        text = pattern.sub(" ¤ ", text)
    return _STREET_NAMED_BY_NUMBER.sub(r"\1 ¤ ", text)


def _street_word(text: str) -> re.Match | None:
    """Първата дума за улица, която не е ориентир („до пл. …“)."""
    for word in _ANY_STREET_WORD.finditer(text):
        if not _LANDMARK.search(text[: word.start()]):
            return word
    return None


def _fold(number: str) -> str:
    """Изравнен номер: главни букви, без интервали, латинските двойници — кирилски."""
    text = "".join(str(number).split()).upper().translate(_LOOK_ALIKE)
    text = text.replace("–", "-").replace("—", "-")
    return re.sub(r"(?<=\d)-(?=[^\W\d_])", "", text)


def _numbers(number: str) -> set[str]:
    """Номерата, които един запис назовава: „15-17“ и „15;17“ са два."""
    return {part for part in re.split(r"[-;,]", _fold(number)) if part}


def place_query(address: str, city_name: str) -> str:
    """Какво се пита: адресът без кавички, „№“ и телефони, после градът.

    Празно — няма какво. Градът, изписан и накрая на адреса („…, гр. София“), не се повтаря.
    """
    text = _without_phones(address or "")
    text = _clean(re.sub(r"[\"'„“”‟«»‘’‚‛№]", " ", text))
    city = _clean(city_name)
    town_at_end = (
        r"(?:(?:^|,)\s*(?:(?:гр\.|град\s)\s*)?|\s(?:гр\.|град\s)\s*)"
        + re.escape(city)
        + r"[\s,.]*$"
    )
    text = re.sub(town_at_end, "", text, flags=re.IGNORECASE).strip(" ,.")
    return f"{text}, {city}" if text else ""


def short_query(address: str, city_name: str) -> str:
    """Краткият, втори въпрос: улицата с номера ѝ без думата за улица, после градът.

    Отпадат блокът, входът, етажът и другите подробности, телефонът, „гр. …“ в
    началото и всичко преди думата за улица и след частта с номера. Улица, чието
    име е само число, остава с думата си. Празно — адресът е без номер или
    въпросът е същият като първия.
    """
    number, piece, _ = _read_address(address)
    if not number:
        return ""
    while word := _ANY_STREET_WORD.match(piece):
        if _ONLY_A_NUMBER_AS_NAME.match(piece, word.end()):
            break
        piece = piece[word.end() :].lstrip()
    # Скоби и части, останали празни след махнатото.
    piece = re.sub(r"\(\s*\)?", lambda match: " " if ")" in match[0] else match[0], piece)
    piece = re.sub(r"\(\s*(?=[,;]|$)", " ", piece)
    pieces = (_clean(part).strip(" .-–—/") for part in re.split(r"[,;]", piece))
    piece = ", ".join(part for part in pieces if re.search(r"\w", part))
    # „гр. София Шипка 6“: с града отпред услугата не намира нищо.
    town_at_start = rf"^(?:гр\.|град\s)\s*{re.escape(_clean(city_name))}(?!\w)[\s,.]*"
    piece = re.sub(town_at_start, "", piece, flags=re.IGNORECASE)
    query = place_query(piece, city_name)
    return "" if query == place_query(address, city_name) else query


def _without_phones(address: str) -> str:
    """Адресът без телефоните и без празните скоби и запетаи след тях."""
    text = address
    for pattern in _PHONES:
        text = pattern.sub(" ", text)
    if text == address:
        return address
    text = re.sub(r"\(\s*\)?", lambda match: " " if ")" in match[0] else match[0], text)
    text = re.sub(r"\(\s*(?=,|$)", " ", text)
    return re.sub(r"(?:\s*,)+", ",", _clean(text))


def _day_limit() -> int:
    return get_setting("place_lookups_per_firm_day", LOOKUPS_PER_FIRM_DAY)


def _asked_today(business_id: int) -> int:
    """Колко търсения за тази фирма са тръгнали през последното денонощие.

    Брои се търсенето, не заявката: вторият въпрос на същото търсене (`repeat`)
    не отнема от дневната граница.
    """
    return PlaceLookup.objects.filter(
        business_id=business_id,
        repeat=False,
        slot__isnull=False,
        asked_at__gte=timezone.now() - timedelta(days=1),
    ).count()


def _wait_for_window(firm, query: str, repeat: bool = False) -> PlaceLookup:
    """Запазва свободен прозорец от време за една заявка и го дочаква.

    Уникалният `slot` е общ за всички процеси на сървъра. Прозорец, изпуснат
    (записът на реда или събуждането са се забавили), не се ползва — взима се
    следващ, иначе заявката би се застигнала с чужда. Всичко е най-много
    WINDOWS_TO_TRY опита; без прозорец редът е неуспешен и без `slot` — заявка
    няма. Всяка заявка има свой ред; `repeat` е вторият въпрос на едно търсене. Чака се извън всяка операция към базата: нищо не стои заключено.
    """
    lookup = PlaceLookup(
        business_id=firm.pk, city_id=firm.city_id, query=query, repeat=repeat
    )
    slot = 0
    for _ in range(WINDOWS_TO_TRY):
        slot = max(slot + 1, int(time.time() // WINDOW_SECONDS) + 1)
        lookup.slot = slot
        try:
            with transaction.atomic():
                lookup.save()
        except IntegrityError:
            continue
        wait = slot * WINDOW_SECONDS - time.time()
        if wait > 0:
            time.sleep(wait)
        if time.time() < slot * WINDOW_SECONDS + LATE_SECONDS:
            return lookup
    lookup.slot = None
    lookup.outcome = LookupOutcome.FAILED
    lookup.save()
    return lookup


def _ask(
    firm, query: str, number: str, kind: str
) -> tuple[str, tuple[float, float] | None]:
    """Един въпрос към услугата: (изход, мястото или None).

    Годни са отговорите, които са улица или сграда, със същия номер, в държавата,
    близо до града и — когато в адреса има дума за улица (`kind`) — на улица от
    същия вид (отговор без улица тогава не е годен). Приема се първият годен, ако
    всички годни са на най-много SAME_ADDRESS_KM един от друг; иначе едни и същи
    думи назовават различни места и не се гадае.
    """
    city = firm.city
    try:
        answers = geocoder.search(query, bounding_box(city.latitude, city.longitude, max_km()))
    except geocoder.GeocoderError as error:
        _log(firm.pk, error.kind)
        return LookupOutcome.FAILED, None
    if not answers:
        return LookupOutcome.NOT_FOUND, None
    wanted = _numbers(number)
    places = [
        (answer.latitude, answer.longitude)
        for answer in answers
        if answer.rank >= MIN_PLACE_RANK
        and wanted & _numbers(answer.house_number)
        and check_pin(city, answer.latitude, answer.longitude) is None
        and (not kind or (answer.road and _kind_of(answer.road) == kind))
    ]
    if not places or any(
        distance_km(*first, *second) > SAME_ADDRESS_KM
        for first, second in combinations(places, 2)
    ):
        return LookupOutcome.REFUSED, None
    latitude, longitude = places[0]
    return LookupOutcome.FOUND, (round(latitude, 6), round(longitude, 6))


def _write(firm, latitude: float, longitude: float) -> None:
    """Записва намереното, само ако междувременно нищо не е сменено.

    Точка, поставена на ръка, и сменен адрес или град не се презаписват. С
    update(), за да не тръгне пак правилото от save().
    """
    Business.objects.filter(
        pk=firm.pk,
        address=firm.address,
        city_id=firm.city_id,
        place_source="",
        is_demo=False,
    ).update(
        latitude=latitude,
        longitude=longitude,
        place_source=PlaceSource.ADDRESS,
        updated_at=timezone.now(),
    )


def _log(business_id: int, kind: str) -> None:
    # Само номерът и видът: адресът не отива в дневника на сървъра.
    logger.warning("Мястото на фирма №%s не беше намерено по адреса: %s", business_id, kind)


def max_km() -> int:
    """Колко километра от центъра на града може да е мястото на фирма."""
    return get_setting("place_max_km_from_town", MAX_KM_FROM_TOWN)


def _clean(text: str) -> str:
    return " ".join((text or "").split())


def _number(value) -> float | None:
    return None if value is None or value == "" else float(value)


def _same(first: float | None, second: float | None) -> bool:
    if first is None or second is None:
        return first is None and second is None
    return abs(first - second) <= SAME_PLACE_DEGREES


def _in_country(country: str, latitude: float, longitude: float) -> bool:
    """В правоъгълника на държавата ли е; за държава без записан — стига да е число."""
    if not (math.isfinite(latitude) and math.isfinite(longitude)):
        return False
    bounds = COUNTRY_BOUNDS.get(country)
    if bounds is None:
        return -90 <= latitude <= 90 and -180 <= longitude <= 180
    min_lat, max_lat, min_lon, max_lon = bounds
    return min_lat <= latitude <= max_lat and min_lon <= longitude <= max_lon
