"""Пробните данни: примерни фирми и два пробни профила, за да има какво да се разгледа на сайта.

Правят се с командата seed_demo и се махат с „seed_demo --remove“. Включват се
само когато е включено DEMO_DATA (settings.DEMO_DATA).

Какво има:
- един служебен профил „Примерни фирми“ (DEMO_FIRMS_EMAIL) — собственикът на
  всички примерни фирми;
- 60 примерни фирми от всички отворени видове в заредените градове
  (от затворените — винарни, борси за напитки, пиро — няма), повече в
  София, Пловдив, Варна и Бургас. Всяка е одобрена и носи знака is_demo, името
  ѝ започва с „Примерен/Примерна/Примерно“ и описанието казва, че не е
  истинска. Нямат снимки, телефони и имейли;
- една пробна двойка (DEMO_COUPLE_EMAIL, Елена) с една сватба в София след
  около девет месеца и с бюджет;
- един пробен профил на ресторант (DEMO_VENUE_EMAIL): той управлява точно една
  примерна фирма (DEMO_VENUE_FIRM) и нищо друго. Фирмата е негова, а не на
  профила „Примерни фирми“;
- примерни заети дни на пробния ресторант — част от съботите в следващата
  една година (без деня на пробната сватба), за да не е празен календарът му;
- каквото модулите на фирмите добавят към своите примерни фирми (виж
  register_firm_part): днес RES прави залите, подредбите, менютата и условията
  на примерните ресторанти (apps/venues/demo.py);
- подготовката на пробната сватба: задачи, програма на деня, избран ресторант,
  запитвания, оферти и две сделки (demo_planning.py в тази папка и
  apps/weddings/demo.py).

Трите профила нямат парола, с която да се влезе, и не са от екипа. В пробните
профили на двойката и на ресторанта се влиза само през
POST /api/auth/demo-token/ (виж views.DemoTokenView).

Правилата:
- второ пускане не сменя нищо. Ако някой е променил пробните профили или
  фирми (например имената на двойката от сайта), пускането ги връща както са
  описани тук; сватбата на двойката не се пипа, щом има поне една (освен
  датата на пробната, виж по-долу). Подготовката се прави само когато пробната
  сватба няма никаква;
- „--remove“ трие точно това, което прави seed_demo: примерните фирми на
  профила „Примерни фирми“ и на пробния ресторант (със залите и менютата им),
  двата профила (ако нямат други фирми) и пробната двойка заедно с всичко в
  нейните сватби. Нищо друго;
- сделка се трие само когато и двете страни са пробни: примерна фирма и сватба
  на пробната двойка (deals.services.delete_sample_deal). Примерна фирма, към
  която сочи друга сделка, не се трие (договореното остава): скрива се от
  сайта, а профилът ѝ остава с нея. Така качването не пада и другите пробни
  данни пак се махат. Включат ли се пак, фирмата се показва;
- писма не тръгват до никого: на примерна фирма не се пише, а до DEMO_DOMAIN не
  пуска apps/core/mail.py;
- пробната сватба не влиза в числата на таблото за екипа
  (without_sample_couples);
- профил с тези имейли, който не е пробен (има парола или е от екипа), не се
  пипа и не се трие — командата спира с обяснение. Изключение: регистрация,
  която никой не е потвърдил (services.is_unclaimed_registration), не е ничий
  профил — пускането я трие и прави пробния профил на нейното място;
- датата на пробната сватба се държи в бъдещето: щом остане по-малко от
  WEDDING_DAYS_MIN_AHEAD дни до нея, пускането я мести пак WEDDING_DAYS_AHEAD
  дни напред и прави подготовката ѝ отначало, за да няма в нея стара дата;
- домейнът DEMO_DOMAIN е само за пробни профили: с такъв имейл не може да се
  направи профил (RegisterSerializer), а влезлият пробен профил само гледа —
  всяка промяна се отказва с код demo_read_only (apps/accounts/authentication.py).
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import ProtectedError
from django.utils import timezone
from django.utils.translation import gettext as _

from apps.core.mail import SAMPLE_DOMAIN, is_sample_address
from apps.core.services import country_time_zone
from apps.directory.models import (
    Business,
    BusinessCoverage,
    BusinessStatus,
    BusyDate,
    City,
    CoverageScope,
    PlaceSource,
    PriceUnit,
    ServiceCategory,
    ServicePackage,
)
from apps.weddings.models import Wedding

from .models import AccountKind, Role, User
from .services import is_unclaimed_registration

# Имейлите са в запазения домейн .example: писмо до тях не стига до никого.
# Целият домейн е само за пробните профили (виж is_demo_email).
DEMO_DOMAIN = SAMPLE_DOMAIN
DEMO_COUPLE_EMAIL = f"demo@{DEMO_DOMAIN}"
DEMO_FIRMS_EMAIL = f"demo-firmi@{DEMO_DOMAIN}"
DEMO_VENUE_EMAIL = f"rest@{DEMO_DOMAIN}"

# Примерният ресторант, който пробният профил на ресторант управлява: в София,
# с най-пълните примерни данни. Името е като в CATALOGUE.
DEMO_VENUE_FIRM = "Примерен ресторант „Липите“"

# Какви са трите пробни профила. Пускането ги връща към това всеки път.
COUPLE_FIELDS = {
    "account_kind": AccountKind.PERSONAL,
    "role": Role.COUPLE,
    "first_name": "Елена",
    "last_name": "",
    "phone": "",
    "country": "BG",
    "language": "bg",
    "is_active": True,
}
FIRMS_FIELDS = {
    "account_kind": AccountKind.BUSINESS,
    "role": Role.VENDOR,
    "first_name": "Примерни фирми",
    "last_name": "",
    "phone": "",
    "country": "BG",
    "language": "bg",
    "is_active": True,
}
# Като профила на истински собственик на ресторант: за фирма, „Ресторант или зала“.
VENUE_FIELDS = {
    "account_kind": AccountKind.BUSINESS,
    "role": Role.VENUE,
    "first_name": "Мария",
    "last_name": "",
    "phone": "",
    "country": "BG",
    "language": "bg",
    "is_active": True,
}

# Пробната сватба: в София, след около девет месеца, с бюджет.
WEDDING_TITLE = "Елена и Георги"
WEDDING_CITY = "sofia"
WEDDING_DAYS_AHEAD = 270
# По-малко дни до пробната сватба — пускането я мести пак WEDDING_DAYS_AHEAD напред.
WEDDING_DAYS_MIN_AHEAD = 60
WEDDING_GUESTS = 120
WEDDING_BUDGET = Decimal("18000.00")
WEDDING_RESERVE_PERCENT = Decimal("10.00")
# Линия „setup-basics“: долните числа на „от – до“, за да се вижда как изглежда. Датата
# остава точна — върху нея са построени примерните оферти и програмата.
WEDDING_GUESTS_FROM = 100
WEDDING_BUDGET_FROM = Decimal("15000.00")

# Видовете фирми с думата за описанието.
KIND_WORDS = {
    ServiceCategory.VENUE: "ресторант и зала",
    ServiceCategory.DECOR: "украса",
    ServiceCategory.DJ: "диджей",
    ServiceCategory.SINGER: "певец или певица",
    ServiceCategory.ORCHESTRA: "оркестър",
    ServiceCategory.SINGER_ORCHESTRA: "певица с оркестър",
    ServiceCategory.DRESS: "рокли",
    ServiceCategory.SUIT: "костюми",
    ServiceCategory.PHOTO: "фотограф",
    ServiceCategory.VIDEO: "видео",
    ServiceCategory.GIFTS: "подаръци",
    ServiceCategory.INVITATIONS: "покани",
    ServiceCategory.AGENCY: "сватбена агенция",
    ServiceCategory.OTHER: "транспорт и други услуги",
    ServiceCategory.HOST: "водещ",
    ServiceCategory.MAKEUP_HAIR: "грим и прическа",
    ServiceCategory.MANICURE: "маникюр",
    ServiceCategory.FLOWERS: "цветя",
    ServiceCategory.CATERING: "кетъринг",
    ServiceCategory.CAKE: "торти и сладкиши",
    ServiceCategory.TRANSPORT: "превоз",
}

# Цените по вид в евро: горната граница и до три готови услуги
# (име, цена, за какво е цената). Горната граница е над всяка услуга.
# Вид със собствени услуги от модула си (FIRM_PARTS) не ги ползва: там цените са
# от най-евтината до най-скъпата негова услуга.
PRICES = {
    ServiceCategory.VENUE: (
        "90",
        [
            ("Меню „Класика“", "48", PriceUnit.PERSON),
            ("Меню „Празник“", "62", PriceUnit.PERSON),
            ("Меню „Пълна вечер“", "78", PriceUnit.PERSON),
        ],
    ),
    ServiceCategory.DECOR: (
        "2500",
        [
            ("Украса на залата", "900", PriceUnit.EVENT),
            ("Арка и пътека за ритуала", "450", PriceUnit.EVENT),
            ("Цветя за масите", "600", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.DJ: (
        "1500",
        [
            ("DJ за цялата вечер", "700", PriceUnit.EVENT),
            ("DJ с осветление и дим", "1000", PriceUnit.EVENT),
            ("Допълнителен час", "120", PriceUnit.HOUR),
        ],
    ),
    ServiceCategory.DRESS: (
        "3000",
        [
            ("Рокля под наем", "450", PriceUnit.ITEM),
            ("Нова рокля от колекцията", "1400", PriceUnit.ITEM),
            ("Рокля по мярка", "2600", PriceUnit.ITEM),
        ],
    ),
    ServiceCategory.SUIT: (
        "1200",
        [
            ("Костюм под наем", "180", PriceUnit.ITEM),
            ("Нов костюм", "520", PriceUnit.ITEM),
            ("Костюм по мярка", "950", PriceUnit.ITEM),
        ],
    ),
    ServiceCategory.PHOTO: (
        "2000",
        [
            ("Фотограф за 6 часа", "700", PriceUnit.EVENT),
            ("Фотограф за целия ден", "1100", PriceUnit.EVENT),
            ("Албум със снимките", "250", PriceUnit.ITEM),
        ],
    ),
    ServiceCategory.VIDEO: (
        "2200",
        [
            ("Видео за 6 часа", "800", PriceUnit.EVENT),
            ("Целият ден и кратък филм", "1300", PriceUnit.EVENT),
            ("Заснемане с дрон", "250", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.GIFTS: (
        "60",
        [
            ("Подаръче за гостите", "3.50", PriceUnit.ITEM),
            ("Кутийка с бонбони", "4.80", PriceUnit.ITEM),
            ("Подарък за кумовете", "45", PriceUnit.ITEM),
        ],
    ),
    ServiceCategory.INVITATIONS: (
        "90",
        [
            ("Печатна покана", "1.80", PriceUnit.ITEM),
            ("Покана с плик и восъчен печат", "3.90", PriceUnit.ITEM),
            ("Табели и номера за масите", "85", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.AGENCY: (
        "5000",
        [
            ("Координация в деня на сватбата", "900", PriceUnit.EVENT),
            ("Пълна организация", "3500", PriceUnit.EVENT),
            ("Среща за съвет", "60", PriceUnit.HOUR),
        ],
    ),
    ServiceCategory.OTHER: (
        "600",
        [
            ("Кола за младоженците", "150", PriceUnit.EVENT),
            ("Бус за гостите", "280", PriceUnit.EVENT),
            ("Фотобудка", "450", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.HOST: (
        "900",
        [
            ("Водещ за цялата вечер", "450", PriceUnit.EVENT),
            ("Водещ на ритуала и вечерта", "600", PriceUnit.EVENT),
            ("Допълнителен час", "70", PriceUnit.HOUR),
        ],
    ),
    ServiceCategory.MAKEUP_HAIR: (
        "400",
        [
            ("Грим за булката", "80", PriceUnit.PERSON),
            ("Прическа за булката", "90", PriceUnit.PERSON),
            ("Грим и прическа с проба", "220", PriceUnit.PERSON),
        ],
    ),
    ServiceCategory.MANICURE: (
        "90",
        [
            ("Маникюр за булката", "35", PriceUnit.PERSON),
            ("Маникюр с декорация", "50", PriceUnit.PERSON),
            ("Маникюр за кумата", "28", PriceUnit.PERSON),
        ],
    ),
    ServiceCategory.FLOWERS: (
        "900",
        [
            ("Букет за булката", "85", PriceUnit.ITEM),
            ("Бутониера за младоженеца", "12", PriceUnit.ITEM),
            ("Букети за кумата и шаферките", "140", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.CATERING: (
        "70",
        [
            ("Коктейлно меню", "22", PriceUnit.PERSON),
            ("Обедно меню", "34", PriceUnit.PERSON),
            ("Празнична вечеря", "46", PriceUnit.PERSON),
        ],
    ),
    ServiceCategory.CAKE: (
        "600",
        [
            ("Сватбена торта, на парче", "4.50", PriceUnit.PERSON),
            ("Сладък бюфет", "320", PriceUnit.EVENT),
            ("Дегустация на торти", "25", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.TRANSPORT: (
        "700",
        [
            ("Лека кола с шофьор", "160", PriceUnit.EVENT),
            ("Микробус за гостите", "260", PriceUnit.EVENT),
            ("Ретро автомобил", "320", PriceUnit.EVENT),
        ],
    ),
    ServiceCategory.SINGER: (
        "1400",
        [
            ("Песни на живо за цялата вечер", "700", PriceUnit.EVENT),
            ("Изпълнения по време на ритуала", "250", PriceUnit.EVENT),
            ("Допълнителен час", "110", PriceUnit.HOUR),
        ],
    ),
    ServiceCategory.ORCHESTRA: (
        "3500",
        [
            ("Оркестър за цялата вечер", "1800", PriceUnit.EVENT),
            ("Посрещане на гостите с жива музика", "500", PriceUnit.EVENT),
            ("Допълнителен час", "220", PriceUnit.HOUR),
        ],
    ),
    ServiceCategory.SINGER_ORCHESTRA: (
        "4200",
        [
            ("Певица с оркестър за цялата вечер", "2300", PriceUnit.EVENT),
            ("Жива музика за ритуала и коктейла", "800", PriceUnit.EVENT),
            ("Допълнителен час", "280", PriceUnit.HOUR),
        ],
    ),
}

PACKAGE_DESCRIPTION = "Примерна услуга с примерна цена."
ON_REQUEST_DESCRIPTION = "Примерна услуга, за която цената се уговаря."

# Примерни услуги „при запитване“ по краткото име на фирмата, след услугите с цена. Ресторант
# няма: неговите услуги са менютата му.
SAMPLE_ON_REQUEST = {
    "Светлина": "Фотосесия извън града",
    "Два пръстена": "Сватба в чужбина",
}

# Малко по-ниски и по-високи цени, за да не са всички еднакви.
PRICE_FACTORS = (Decimal("0.90"), Decimal("1.00"), Decimal("1.15"))

# Примерните фирми: (град, вид, начало на името, име в кавички). Всеки отворен
# вид присъства; в четирите големи града са повече. Нови фирми се добавят само
# накрая: от мястото в списъка идват цените и адресът на всяка.
V, DE, DJ, DR, SU, PH, VI, GI, IN, AG, OT = (
    ServiceCategory.VENUE,
    ServiceCategory.DECOR,
    ServiceCategory.DJ,
    ServiceCategory.DRESS,
    ServiceCategory.SUIT,
    ServiceCategory.PHOTO,
    ServiceCategory.VIDEO,
    ServiceCategory.GIFTS,
    ServiceCategory.INVITATIONS,
    ServiceCategory.AGENCY,
    ServiceCategory.OTHER,
)
HO, MH, MN, FL, CT, CK, TR = (
    ServiceCategory.HOST,
    ServiceCategory.MAKEUP_HAIR,
    ServiceCategory.MANICURE,
    ServiceCategory.FLOWERS,
    ServiceCategory.CATERING,
    ServiceCategory.CAKE,
    ServiceCategory.TRANSPORT,
)
SI, OR, SO = (
    ServiceCategory.SINGER,
    ServiceCategory.ORCHESTRA,
    ServiceCategory.SINGER_ORCHESTRA,
)
CATALOGUE = (
    ("sofia", V, "Примерен ресторант", "Липите"),
    ("sofia", V, "Примерна зала", "Бялата роза"),
    ("sofia", PH, "Примерно фото студио", "Светлина"),
    ("sofia", DJ, "Примерен DJ", "Ритъм"),
    ("sofia", DR, "Примерен салон за рокли", "Дантела"),
    ("sofia", DE, "Примерна украса", "Лавандула"),
    ("sofia", AG, "Примерна сватбена агенция", "Два пръстена"),
    ("sofia", VI, "Примерно видео студио", "Кадър"),
    ("plovdiv", V, "Примерен ресторант", "Тепетата"),
    ("plovdiv", PH, "Примерен фотограф", "Миг"),
    ("plovdiv", DJ, "Примерен DJ", "Нощна вълна"),
    ("plovdiv", SU, "Примерно ателие за костюми", "Елегант"),
    ("plovdiv", IN, "Примерно ателие за покани", "Перо"),
    ("plovdiv", DE, "Примерна украса", "Божур"),
    ("varna", V, "Примерен ресторант", "Морски бряг"),
    ("varna", V, "Примерна зала", "Чайката"),
    ("varna", PH, "Примерно фото студио", "Залез"),
    ("varna", VI, "Примерно видео студио", "Прибой"),
    ("varna", AG, "Примерна сватбена агенция", "Фар"),
    ("varna", GI, "Примерна работилница за подаръци", "Мида"),
    ("burgas", V, "Примерен ресторант", "Пясъка"),
    ("burgas", DJ, "Примерен DJ", "Вълната"),
    ("burgas", DR, "Примерен салон за рокли", "Воал"),
    ("burgas", PH, "Примерен фотограф", "Обектив"),
    ("burgas", OT, "Примерен сватбен транспорт", "Път"),
    ("ruse", V, "Примерен ресторант", "Дунавски кът"),
    ("ruse", PH, "Примерен фотограф", "Рамка"),
    ("ruse", SU, "Примерно ателие за костюми", "Папийонка"),
    ("stara-zagora", V, "Примерна зала", "Липова алея"),
    ("stara-zagora", DJ, "Примерен DJ", "Такт"),
    ("stara-zagora", IN, "Примерно ателие за покани", "Хартийка"),
    ("pleven", V, "Примерен ресторант", "Кайлъка"),
    ("pleven", DE, "Примерна украса", "Минзухар"),
    ("pleven", GI, "Примерна работилница за подаръци", "Панделка"),
    ("veliko-tarnovo", V, "Примерен ресторант", "Старата крепост"),
    ("veliko-tarnovo", PH, "Примерно фото студио", "Хълм"),
    ("veliko-tarnovo", AG, "Примерна сватбена агенция", "Венчелистче"),
    ("blagoevgrad", V, "Примерна зала", "Боровете"),
    ("blagoevgrad", DR, "Примерен салон за рокли", "Коприна"),
    ("blagoevgrad", OT, "Примерен сватбен транспорт", "Кабриолет"),
    ("sofia", HO, "Примерен водещ", "Микрофон"),
    ("plovdiv", HO, "Примерен водещ", "Наздравица"),
    ("sofia", MH, "Примерно студио за грим и прическа", "Блясък"),
    ("varna", MH, "Примерно студио за грим и прическа", "Перла"),
    ("plovdiv", MN, "Примерно студио за маникюр", "Седеф"),
    ("burgas", MN, "Примерно студио за маникюр", "Корал"),
    ("sofia", FL, "Примерно цветарско ателие", "Иглика"),
    ("ruse", FL, "Примерно цветарско ателие", "Люляк"),
    ("varna", CT, "Примерен кетъринг", "Апетит"),
    ("stara-zagora", CT, "Примерен кетъринг", "Трапеза"),
    ("plovdiv", CK, "Примерна сладкарница", "Ванилия"),
    ("veliko-tarnovo", CK, "Примерна сладкарница", "Канела"),
    ("burgas", TR, "Примерен превоз", "Бяла карета"),
    ("pleven", TR, "Примерен превоз", "Шестица"),
    ("sofia", SI, "Примерна певица", "Славей"),
    ("varna", SI, "Примерен певец", "Кадифе"),
    ("plovdiv", OR, "Примерен оркестър", "Хоро"),
    ("veliko-tarnovo", OR, "Примерен оркестър", "Веселие"),
    ("burgas", SO, "Примерна певица с оркестър", "Китка"),
    ("stara-zagora", SO, "Примерна певица с оркестър", "Изгрев"),
)


# Примерният обхват по краткото име на фирмата: „country“ — цяла България, иначе градове
# (своят е вътре и без да е изброен). Който го няма тук, е само в своя град; ресторант не се пита.
SAMPLE_COVERAGE: dict[str, str | tuple[str, ...]] = {
    **dict.fromkeys(("Кадър", "Два пръстена", "Миг", "Хоро", "Микрофон"), "country"),
    "Светлина": ("plovdiv", "blagoevgrad", "pleven"),
    "Ритъм": ("plovdiv", "blagoevgrad"),
    "Лавандула": ("pleven", "blagoevgrad"),
    "Блясък": ("blagoevgrad",),
    "Нощна вълна": ("sofia", "stara-zagora"),
    "Божур": ("sofia", "stara-zagora"),
    "Залез": ("burgas", "ruse"),
    "Прибой": ("burgas",),
    "Фар": ("burgas", "ruse", "veliko-tarnovo"),
    "Апетит": ("burgas",),
    "Кадифе": ("burgas", "ruse"),
    **dict.fromkeys(("Вълната", "Обектив", "Бяла карета", "Китка"), ("varna", "stara-zagora")),
    "Път": ("varna",),
    "Рамка": ("varna", "pleven", "veliko-tarnovo"),
    **dict.fromkeys(("Такт", "Трапеза"), ("plovdiv", "burgas")),
    "Изгрев": ("sofia", "plovdiv"),
    "Минзухар": ("ruse", "veliko-tarnovo"),
    "Шестица": ("sofia", "veliko-tarnovo"),
    "Хълм": ("sofia", "pleven", "ruse"),
    "Венчелистче": ("pleven", "ruse"),
    "Веселие": ("pleven", "ruse", "stara-zagora"),
    "Кабриолет": ("sofia",),
}


class DemoError(Exception):
    """Пробните данни не могат да се направят или махнат; текстът казва защо."""


@dataclass(frozen=True)
class FirmPart:
    """Каквото един модул на фирмите добавя към своите примерни фирми."""

    # Име на фирмата -> (име, цена на човек) на услугите ѝ; празно — общите от PRICES.
    services: Callable[[str], tuple[tuple[str, Decimal], ...]]
    # Прави данните на фирмата или ги връща както са описани; True — нещо е сменено.
    fill: Callable[[Business], bool]


# Вид фирма -> добавката на модула. Модулът се записва сам при пускането
# (AppConfig.ready), за да не зависи BE от модулите на фирмите. Данните му падат
# заедно с фирмата, затова за „--remove“ не трябва нищо друго.
FIRM_PARTS: dict[str, FirmPart] = {}


def register_firm_part(category: str, *, services, fill) -> None:
    FIRM_PARTS[category] = FirmPart(services=services, fill=fill)


@dataclass
class Counts:
    """Какво е направило едно пускане — за отчета на командата."""

    created: int = 0
    updated: int = 0
    unchanged: int = 0
    removed: int = 0


@dataclass
class SeedReport:
    accounts: Counts
    firms: Counts
    wedding_created: bool
    wedding_moved: bool
    skipped_cities: tuple[str, ...]
    # Направена ли е подготовката на сватбата в това пускане и по кои задачи
    # запитването не е пратено (ограничение на екипа или фирма, която не се вижда).
    planning_made: bool = False
    planning_skipped: tuple[str, ...] = ()


@dataclass
class RemoveReport:
    firms: int
    accounts: int
    weddings: int
    kept_firms_account: bool
    kept_venue_account: bool = False
    # Примерни фирми със сделка: не са изтрити, а скрити.
    kept_hidden: int = 0


@dataclass(frozen=True)
class FirmPlan:
    """Една примерна фирма, както трябва да изглежда."""

    city_slug: str
    category: str
    name: str
    description: str
    address: str
    latitude: float
    longitude: float
    price_from: Decimal
    price_to: Decimal
    # (име, цена, мярка); без цена и мярка "" — „при запитване“.
    packages: tuple[tuple[str, Decimal | None, str], ...]
    # Краткото име от CATALOGUE — по него е примерният обхват.
    nickname: str = ""


def rounded(amount: Decimal) -> Decimal:
    """Цена за хора: под 20 евро — до 10 стотинки, иначе цели евро."""
    step = Decimal("0.10") if amount < 20 else Decimal("1")
    return amount.quantize(step, rounding=ROUND_HALF_UP).quantize(Decimal("0.01"))


def firm_plans(cities: dict[str, City]) -> list[FirmPlan]:
    """Примерните фирми от CATALOGUE с адрес, място на картата и цени."""
    plans = []
    in_city: dict[str, int] = {}
    for index, (slug, category, prefix, nickname) in enumerate(CATALOGUE):
        city = cities.get(slug)
        if city is None:
            continue
        place = in_city.get(slug, 0)
        in_city[slug] = place + 1
        top, templates = PRICES[category]
        factor = PRICE_FACTORS[(index // 3) % len(PRICE_FACTORS)]
        chosen = templates[: 1 + index % 3]
        packages = tuple(
            (name, rounded(Decimal(price) * factor), unit) for name, price, unit in chosen
        )
        price_to = rounded(Decimal(top) * factor)
        firm_name = f"{prefix} „{nickname}“"
        # Модулът на фирмата казва своите услуги (ресторантът — менютата си), за
        # да не показва страницата ѝ едни цени, а менютата ѝ — други. Затова и
        # горният край на цените е най-скъпата от тях, а не общият таван.
        part = FIRM_PARTS.get(category)
        offers = part.services(firm_name) if part else ()
        if offers:
            packages = tuple((name, price, PriceUnit.PERSON) for name, price in offers)
            price_to = max(price for _, price in offers)
        price_from = min(price for _, price, _ in packages)
        if nickname in SAMPLE_ON_REQUEST:
            packages += ((SAMPLE_ON_REQUEST[nickname], None, ""),)
        plans.append(
            FirmPlan(
                city_slug=slug,
                category=category,
                name=firm_name,
                description=(
                    f"Примерна фирма ({KIND_WORDS[category]}) в град {city.name}, "
                    "показана само за да се види как работи платформата — не е истинска."
                ),
                address=f"ул. „Примерна“ {10 + place * 7}, {city.name}",
                # Близо до центъра, всяка на малко по-различно място (до 2–3 км),
                # за да има смисъл търсенето по разстояние.
                latitude=round(city.latitude + ((place * 7) % 11 - 5) * 0.004, 6),
                longitude=round(city.longitude + ((place * 5) % 9 - 4) * 0.005, 6),
                price_from=price_from,
                price_to=price_to,
                packages=packages,
                nickname=nickname,
            )
        )
    return plans


# --- Профилите -------------------------------------------------------------------------


def is_demo_email(email) -> bool:
    """В домейна на пробните профили ли е имейлът (каквито и да са буквите)."""
    return is_sample_address(email)


def is_demo_account(user) -> bool:
    """Пробен ли е профилът за правилата на сайта: само гледа, нищо не променя.

    Решава имейлът: домейнът DEMO_DOMAIN е запазен само за пробни профили
    (с него не може да се направи профил през регистрацията).
    """
    return bool(getattr(user, "is_authenticated", False)) and is_demo_email(user.email)


def without_real_couples(user, queryset, wedding: str):
    """Редовете от `queryset`, които фирмата може да покаже на този човек.

    В пробния профил на ресторант влиза всеки, затова в него нищо на истинска
    двойка не се показва — нито запитване, нито сделка. Всеки друг получава
    списъка, какъвто е. `wedding` е пътят от реда до сватбата.
    """
    if user.email != DEMO_VENUE_EMAIL:
        return queryset
    return queryset.filter(**{f"{wedding}__owner__email__endswith": f"@{DEMO_DOMAIN}"})


def without_sample_couples(queryset, wedding: str):
    """Редовете от `queryset` без тези на пробните двойки — за числата на екипа.

    `wedding` е пътят от реда до сватбата.
    """
    return queryset.exclude(**{f"{wedding}__owner__email__endswith": f"@{DEMO_DOMAIN}"})


def looks_like_demo(user) -> bool:
    """Пробен ли е профилът: без парола за вход и не от екипа."""
    return not (user.has_usable_password() or user.is_staff or user.is_superuser)


def is_sample_wedding(wedding) -> bool:
    """Сватба на пробната двойка ли е. Само в нея се прави и трие примерна подготовка."""
    return wedding.owner.email == DEMO_COUPLE_EMAIL and looks_like_demo(wedding.owner)


def _foreign(email: str) -> DemoError:
    return DemoError(
        _(
            "The account %(email)s exists but is not a demo account (it has a password or "
            "belongs to the team). It was left as it is; nothing was changed."
        )
        % {"email": email}
    )


def _ensure_account(email: str, fields: dict, counts: Counts) -> User:
    user = User.objects.filter(email=email).first()
    if user is not None and is_unclaimed_registration(user):
        # Чужда регистрация, която никой не е потвърдил (писмо до този
        # домейн не стига до никого): не е ничий профил, маха се.
        user.delete()
        user = None
    if user is None:
        user = User(email=email, email_verified_at=timezone.now(), **fields)
        user.set_unusable_password()
        user.save()
        counts.created += 1
        return user
    if not looks_like_demo(user):
        raise _foreign(email)
    changed = [name for name, value in fields.items() if getattr(user, name) != value]
    for name in changed:
        setattr(user, name, fields[name])
    if user.email_verified_at is None:
        user.email_verified_at = timezone.now()
        changed.append("email_verified_at")
    if changed:
        # Паролата не се пипа: нова „неизползваема“ парола би спряла входовете
        # на всички, които в момента разглеждат с пробния профил.
        user.save(update_fields=changed)
        counts.updated += 1
    else:
        counts.unchanged += 1
    return user


def _usable_demo(email: str, account_kind: str) -> User | None:
    user = User.objects.filter(
        email=email,
        is_active=True,
        is_staff=False,
        is_superuser=False,
        account_kind=account_kind,
        email_verified_at__isnull=False,
    ).first()
    if user is None or user.has_usable_password():
        return None
    return user


def demo_couple() -> User | None:
    """Пробната двойка, ако я има и е пробна; иначе None."""
    return _usable_demo(DEMO_COUPLE_EMAIL, AccountKind.PERSONAL)


def demo_venue() -> User | None:
    """Пробният профил на ресторант, ако входът с него е наред; иначе None.

    Трябва да управлява точно една фирма и тя да е примерен ресторант: профилът
    е отворен за всеки и истинска фирма не бива да се вижда през него.
    """
    user = _usable_demo(DEMO_VENUE_EMAIL, AccountKind.BUSINESS)
    if user is None:
        return None
    firms = list(Business.objects.managed_by(user).values_list("category", "is_demo")[:2])
    return user if firms == [(ServiceCategory.VENUE, True)] else None


# --- Фирмите ---------------------------------------------------------------------------


def _firm_values(plan: FirmPlan, city: City) -> dict:
    return {
        "category": plan.category,
        "description": plan.description,
        "city": city,
        "address": plan.address,
        "latitude": plan.latitude,
        "longitude": plan.longitude,
        # Мястото на примерна фирма е измислено и никога не се търси по адреса.
        "place_source": PlaceSource.SAMPLE,
        "currency": "EUR",
        "price_from": plan.price_from,
        "price_to": plan.price_to,
        "phone": "",
        "website": "",
        "status": BusinessStatus.APPROVED,
        "is_demo": True,
    }


def _package_description(price: Decimal | None) -> str:
    return ON_REQUEST_DESCRIPTION if price is None else PACKAGE_DESCRIPTION


def _sync_packages(business: Business, plan: FirmPlan) -> bool:
    """Услугите на фирмата стават точно тези от плана. Връща дали е сменено нещо."""
    changed = False
    wanted = {name: (price, unit) for name, price, unit in plan.packages}
    places = {name: place for place, name in enumerate(wanted, start=1)}
    for package in list(business.packages.all()):
        if package.name not in wanted:
            package.delete()
            changed = True
            continue
        price, unit = wanted.pop(package.name)
        values = {
            "price": price,
            "unit": unit,
            "description": _package_description(price),
            "is_active": True,
            "order": places[package.name],
        }
        different = [name for name, value in values.items() if getattr(package, name) != value]
        if different:
            for name in different:
                setattr(package, name, values[name])
            package.save(update_fields=[*different, "updated_at"])
            changed = True
    for name, (price, unit) in wanted.items():
        ServicePackage.objects.create(
            business=business,
            name=name,
            description=_package_description(price),
            price=price,
            unit=unit,
            is_active=True,
            order=places[name],
        )
        changed = True
    return changed


def _sync_coverage(firm: Business, plan: FirmPlan, cities: dict[str, City]) -> bool:
    """Обхватът на фирмата става точно този от SAMPLE_COVERAGE. Връща дали е сменено нещо."""
    wanted = SAMPLE_COVERAGE.get(plan.nickname)
    row = BusinessCoverage.objects.filter(business=firm).first()
    if wanted is None:
        if row is None:
            return False
        row.delete()
        return True
    scope = CoverageScope.COUNTRY if wanted == "country" else CoverageScope.TOWNS
    towns = set()
    if scope == CoverageScope.TOWNS:
        towns = {cities[slug].pk for slug in wanted if slug in cities and slug != plan.city_slug}
    if row is None:
        row = BusinessCoverage.objects.create(business=firm, scope=scope)
    elif row.scope == scope and {town.pk for town in row.towns.all()} == towns:
        return False
    else:
        row.scope = scope
        row.save(update_fields=["scope", "updated_at"])
    row.towns.set(towns)
    return True


def _fill_part(firm: Business) -> bool:
    part = FIRM_PARTS.get(firm.category)
    return part.fill(firm) if part else False


def _sync_firms(
    owner: User, venue_owner: User, cities: dict[str, City], counts: Counts
) -> None:
    plans = firm_plans(cities)
    ours = Business.objects.filter(owner__in=[owner, venue_owner], is_demo=True)
    ours = ours.select_related("owner", "city").order_by("pk")
    existing = {(firm.name, firm.city_id): firm for firm in ours}
    for plan in plans:
        city = cities[plan.city_slug]
        values = _firm_values(plan, city)
        # Пробният ресторант управлява своята фирма; всички други са на „Примерни фирми“.
        values["owner"] = venue_owner if plan.name == DEMO_VENUE_FIRM else owner
        firm = existing.pop((plan.name, city.pk), None)
        if firm is None:
            firm = Business.objects.create(name=plan.name, **values)
            _sync_packages(firm, plan)
            _sync_coverage(firm, plan, cities)
            _fill_part(firm)
            counts.created += 1
            continue
        different = [name for name, value in values.items() if getattr(firm, name) != value]
        for name in different:
            setattr(firm, name, values[name])
        if different:
            firm.save(update_fields=[*different, "updated_at"])
        packages_changed = _sync_packages(firm, plan)
        coverage_changed = _sync_coverage(firm, plan, cities)
        part_changed = _fill_part(firm)
        if different or packages_changed or coverage_changed or part_changed:
            counts.updated += 1
        else:
            counts.unchanged += 1
    # Примерни фирми от по-стара редакция на списъка, които вече ги няма в него.
    for firm in existing.values():
        was_hidden = firm.status == BusinessStatus.HIDDEN
        if _delete_firm(firm):
            counts.removed += 1
        elif was_hidden:
            counts.unchanged += 1
        else:
            counts.updated += 1


def _delete_firm(firm: Business) -> bool:
    """Трие примерна фирма. Фирма, към която сочи сделка, само се скрива: False."""
    if firm.deals.exists():
        if firm.status != BusinessStatus.HIDDEN:
            # Без apps/directory/approval.py: това не е решение на екипа за чужда
            # страница, а пробните данни — както състоянието им се и слага тук.
            firm.status = BusinessStatus.HIDDEN
            firm.save(update_fields=["status", "updated_at"])
        return False
    try:
        firm.delete()
    except ProtectedError as error:
        raise DemoError(
            _(
                "The demo business “%(name)s” cannot be deleted: something else still "
                "points to it (for example a paid plan switched on by the team)."
            )
            % {"name": firm.name}
        ) from error
    return True


# --- Заетите дни на пробния ресторант ----------------------------------------------------

# Колко месеца напред са отбелязани и на кои седмици (номерът по ISO се дели на 3).
# Правилото е вързано за календара, не за днешния ден: второ пускане не мести нищо.
BUSY_MONTHS_AHEAD = 12
BUSY_EVERY_WEEK = 3
# Бележките са неутрални — никога име на двойка.
BUSY_NOTES = ("Частно тържество", "Фирмена вечеря", "Семеен юбилей")


def demo_busy_days(today) -> dict:
    """Ден -> бележка: примерните заети съботи от днес нататък, за една година."""
    day = today + timedelta(days=(5 - today.weekday()) % 7)
    end = today + timedelta(days=round(BUSY_MONTHS_AHEAD * 30.5))
    days = {}
    while day <= end:
        week = day.isocalendar().week
        if week % BUSY_EVERY_WEEK == 0:
            days[day] = BUSY_NOTES[week // BUSY_EVERY_WEEK % len(BUSY_NOTES)]
        day += timedelta(days=7)
    return days


def _sync_busy_days(venue_owner: User, couple: User, today) -> None:
    """Календарът на пробния ресторант от днес нататък става точно примерният.

    Денят на пробната сватба остава свободен: двойката е избрала точно този
    ресторант и той ѝ е писал, че датата е свободна. Миналите дни не се пипат.
    """
    firm = Business.objects.filter(
        owner=venue_owner, name=DEMO_VENUE_FIRM, is_demo=True
    ).first()
    if firm is None:
        return
    wanted = demo_busy_days(today)
    for day in couple.weddings.filter(title=WEDDING_TITLE).values_list("date", flat=True):
        wanted.pop(day, None)
    have = {row.date: row for row in firm.busy_dates.filter(date__gte=today)}
    extra = [row.pk for day, row in have.items() if day not in wanted]
    if extra:
        BusyDate.objects.filter(pk__in=extra).delete()
    for day, note in wanted.items():
        row = have.get(day)
        if row is None:
            BusyDate.objects.create(business=firm, date=day, note=note)
        elif row.note != note:
            row.note = note
            row.save(update_fields=["note"])


# --- Сватбата --------------------------------------------------------------------------


def _ensure_wedding(couple: User, today) -> tuple[bool, bool]:
    """Пробната сватба — само ако двойката няма никаква.

    Връща (направена ли е, преместена ли е датата). Щом пробната сватба
    (WEDDING_TITLE) остане на по-малко от WEDDING_DAYS_MIN_AHEAD дни или е
    без дата, датата ѝ отива пак WEDDING_DAYS_AHEAD дни напред — иначе след
    девет месеца пробният профил би показвал минала сватба.
    """
    wanted = today + timedelta(days=WEDDING_DAYS_AHEAD)
    if not couple.weddings.exists():
        Wedding.objects.create(
            owner=couple,
            title=WEDDING_TITLE,
            date=wanted,
            country="BG",
            city=City.objects.filter(slug=WEDDING_CITY).first(),
            expected_guests=WEDDING_GUESTS,
            currency="EUR",
            budget_total=WEDDING_BUDGET,
            reserve_percent=WEDDING_RESERVE_PERCENT,
            guests_from=WEDDING_GUESTS_FROM,
            budget_from=WEDDING_BUDGET_FROM,
        )
        return True, False
    wedding = couple.weddings.filter(title=WEDDING_TITLE).order_by("pk").first()
    if wedding is None:
        return False, False
    _ensure_sample_ranges(wedding)
    if wedding.date is not None and wedding.date >= today + timedelta(days=WEDDING_DAYS_MIN_AHEAD):
        return False, False
    wedding.date = wanted
    wedding.save(update_fields=["date", "updated_at"])
    return False, True


def _ensure_sample_ranges(wedding) -> None:
    """Пробна сватба отпреди „от – до“: долните числа се добавят, ако горните са примерните."""
    if (wedding.guests_from, wedding.budget_from) != (None, None):
        return
    if (wedding.expected_guests, wedding.budget_total) != (WEDDING_GUESTS, WEDDING_BUDGET):
        return
    wedding.guests_from, wedding.budget_from = WEDDING_GUESTS_FROM, WEDDING_BUDGET_FROM
    wedding.save(update_fields=["guests_from", "budget_from", "updated_at"])


# --- Двете действия --------------------------------------------------------------------


def seed(today=None) -> SeedReport:
    """Прави пробните данни или ги връща към описаното тук. Второ пускане не сменя нищо."""
    # Внася се тук: запитванията и сделките също ползват този файл.
    from apps.favourites import demo as favourites_part

    from . import demo_planning

    if today is None:
        today = timezone.now().astimezone(country_time_zone("BG")).date()
    accounts, firms = Counts(), Counts()
    wanted_slugs = {slug for slug, *_ in CATALOGUE}
    with transaction.atomic():
        cities = {city.slug: city for city in City.objects.filter(slug__in=wanted_slugs)}
        owner = _ensure_account(DEMO_FIRMS_EMAIL, FIRMS_FIELDS, accounts)
        couple = _ensure_account(DEMO_COUPLE_EMAIL, COUPLE_FIELDS, accounts)
        venue_owner = _ensure_account(DEMO_VENUE_EMAIL, VENUE_FIELDS, accounts)
        _sync_firms(owner, venue_owner, cities, firms)
        wedding_created, wedding_moved = _ensure_wedding(couple, today)
        # След сватбата: денят ѝ не се отбелязва за зает.
        _sync_busy_days(venue_owner, couple, today)
        planning_skipped = demo_planning.ensure(couple, today, rebuild=wedding_moved)
        favourites_part.ensure(couple)
    return SeedReport(
        accounts=accounts,
        firms=firms,
        wedding_created=wedding_created,
        wedding_moved=wedding_moved,
        skipped_cities=tuple(sorted(wanted_slugs - set(cities))),
        planning_made=planning_skipped is not None,
        planning_skipped=planning_skipped or (),
    )


def remove() -> RemoveReport:
    """Трие точно това, което прави seed(), и нищо друго."""
    from . import demo_planning

    firms = accounts = weddings = 0
    hidden = []
    kept = {DEMO_FIRMS_EMAIL: False, DEMO_VENUE_EMAIL: False}
    with transaction.atomic():
        found = []
        for email in (DEMO_FIRMS_EMAIL, DEMO_VENUE_EMAIL, DEMO_COUPLE_EMAIL):
            user = User.objects.filter(email=email).first()
            if user is not None and is_unclaimed_registration(user):
                # Непотвърдена чужда регистрация на пробния имейл: не е ничий
                # профил и няма нищо към нея (виж seed) — маха се и тя.
                _delete_account(user)
                accounts += 1
                user = None
            if user is not None and not looks_like_demo(user):
                raise _foreign(email)
            found.append(user)
        owner, venue_owner, couple = found
        if couple is not None:
            # Преди фирмите: примерна фирма със сделка не се трие.
            demo_planning.delete_deals(couple)
        for firm_owner in (owner, venue_owner):
            if firm_owner is None:
                continue
            for firm in Business.objects.filter(owner=firm_owner, is_demo=True):
                if _delete_firm(firm):
                    firms += 1
                else:
                    hidden.append(firm.pk)
            if firm_owner.businesses.exists():
                # Профилът остава с фирмите си: скрита примерна със сделка или
                # истинска, която някой му е дал (само за нея се казва).
                kept[firm_owner.email] = firm_owner.businesses.exclude(pk__in=hidden).exists()
            else:
                _delete_account(firm_owner)
                accounts += 1
        if couple is not None:
            weddings = couple.weddings.count()
            _delete_account(couple)
            accounts += 1
    return RemoveReport(
        firms=firms,
        accounts=accounts,
        weddings=weddings,
        kept_firms_account=kept[DEMO_FIRMS_EMAIL],
        kept_venue_account=kept[DEMO_VENUE_EMAIL],
        kept_hidden=len(hidden),
    )


def _delete_account(user: User) -> None:
    try:
        user.delete()
    except ProtectedError as error:
        raise DemoError(
            _("The demo account %(email)s cannot be deleted: something else still points to it.")
            % {"email": user.email}
        ) from error
