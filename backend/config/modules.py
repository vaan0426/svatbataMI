"""Модулите на svatbataMI — единственото място, където пише кое на кой модул е.

Проектът е разделен на дванайсет модула. Всеки има съкращение от две-три
букви (BE, MG, RES …) и то се казва винаги, когато се работи по модула: в
разговора, в бележката към промяната и в името на клона. Описанието за хора е
в MODULES.md в корена на проекта; този файл е същото, но за кода — по него
работят командите „modules“ и „test_module“ и пробите в
apps/core/tests_modules.py.

За всеки модул тук пише:
- code — съкращението му;
- name — името му на български;
- apps — частите от backend/apps, които са негови днес (както са записани в
  INSTALLED_APPS);
- planned_apps — частите, които предстоят; папка за тях още няма;
- folders — кодът му извън backend/apps, който вече го има (лицевата част):
  папки спрямо корена на проекта;
- planned_folders — същото, но предстои: папката още я няма;
- mark — знакът на модула в разговора: сърце в цвета му и икона (🧡 🍽️).
  Показват се заедно със съкращението, щом се работи по модула; „banner“ дава
  „🧡 🍽️ RES — Ресторант“;
- color, color_name — цветът на модула (#D9660B, „оранжево“). Никои два модула
  нямат един и същ цвят. Същият цвят е и на сайта;
- icon — нарисуваната икона на модула: файл в docs/moduli-ikoni/. Същата икона
  е и на сайта;
- depends_on — чий код има право да ползва и защо: съкращение на модул ->
  причина с едно изречение. Модул, който го няма тук, не се ползва.

Нова зависимост между два модула се записва тук с причина, никога мълчаливо.
Пробите спират внасянията (import) и връзките между моделите, които не са
записани, и всеки запис, зад който вече няма код. Не виждат всичко: обратните
връзки между моделите и имената, взети през друг модул, остават за прегледа —
точният списък е в началото на apps/core/tests_modules.py.

Файлът нарочно не внася нищо от Django — чете се и преди настройките.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from types import MappingProxyType

# Всички наши части живеят в backend/apps и името им започва така.
APPS_PACKAGE = "apps"

# Нарисуваните икони на модулите — по един файл на модул, с името на съкращението.
ICONS_FOLDER = "docs/moduli-ikoni"
# Бял модул (CER) се показва с тъмна рамка и тъмна икона — иначе не се вижда.
WHITE = "#FFFFFF"
INK = "#1F232B"


@dataclass(frozen=True)
class Module:
    """Един модул: съкращение, име, неговите части и чий код има право да ползва."""

    code: str
    name: str
    apps: tuple[str, ...] = ()
    planned_apps: tuple[str, ...] = ()
    depends_on: Mapping[str, str] = field(default_factory=dict)
    # Знакът на модула: цветен знак и икона. Показват се заедно със съкращението,
    # щом се работи по модула, за да се види от пръв поглед кой е.
    mark: str = ""
    # Цветът на модула — един и същ в документа, в кода и на сайта — и името му.
    color: str = ""
    color_name: str = ""
    # За модул, чийто код не е в backend/apps: къде ще бъде.
    note: str = ""
    # Код извън backend/apps (лицевата част) — папки спрямо корена на проекта:
    # тези, които вече ги има, и тези, които предстоят.
    folders: tuple[str, ...] = ()
    planned_folders: tuple[str, ...] = ()

    @property
    def banner(self) -> str:
        """Заглавието на модула: „🧡 🍽️ RES — Ресторант“ (без знак, ако няма такъв)."""
        return f"{self.mark} {self.code}".strip() + f" — {self.name}"

    @property
    def icon(self) -> str:
        """Файлът с нарисуваната икона на модула, спрямо корена на проекта."""
        return f"{ICONS_FOLDER}/{self.code.lower()}.svg"

    @property
    def on_color(self) -> str:
        """Цветът на буквите и иконата върху цвета на модула: бял, а върху бяло — тъмен."""
        return INK if self.color.upper() == WHITE else WHITE

    @property
    def has_code(self) -> bool:
        return bool(self.apps or self.folders)


# Общите модули. Модулите на фирмите и церемониите ползват само тях и никога
# пряко един друг: общото между два такива модула минава през BE или MG.
SHARED = ("BE", "MG")

# Правилото за модул, който още няма код. Щом модулът получи код, в неговия
# запис остават само зависимостите, които кодът наистина ползва.
DEFAULT_DEPENDS_ON = MappingProxyType(
    {
        "BE": "Общо правило: профилите, фирмите от търсачката, плановете и запитванията са в BE.",
        "MG": "Общо правило: работата на модула е за конкретна сватба, а сватбата е в MG.",
    }
)

MODULES: Mapping[str, Module] = MappingProxyType(
    {
        module.code: module
        for module in (
            Module(
                code="FE",
                mark="💜 🎨",
                color="#6D3FC4",
                color_name="лилаво",
                name="Фронтенд — дизайн и визия на всичко",
                # Лицевата част не внася код от сървъра: говори с него само
                # през адресите му (API). Затова не зависи от никой модул тук.
                folders=("frontend",),
                note=(
                    "frontend/ (Next.js), по една папка на модул: "
                    "frontend/src/modules/<съкращението с малки букви>/"
                ),
            ),
            Module(
                code="BE",
                mark="🖤 ⚙️",
                color="#1F232B",
                color_name="черно",
                name="Бекенд — админ панел и ползване от потребители",
                apps=(
                    "apps.core",
                    "apps.accounts",
                    "apps.plans",
                    "apps.directory",
                    "apps.inquiries",
                    "apps.deals",
                    "apps.favourites",
                ),
                # Рейтинг и резервации — само когато потрябват.
                planned_apps=("apps.reviews", "apps.bookings"),
                depends_on={
                    # inquiries/models.py и plans/models.py сочат към Wedding, а
                    # Inquiry.task — към weddings.Task; inquiries/letters.py търси
                    # другия от двойката сред WeddingMember; inquiries/visibility.py
                    # и serializers.py питат weddings/privacy.py какво се вижда, а
                    # inquiries/signals.py гледа изтритата задача и пита
                    # budget/services.py чий е скритият ред;
                    # core/permissions.py, core/viewsets.py и accounts/me.py
                    # питат weddings/rights.py; plans/services.py брои Guest,
                    # Invitation и WeddingMember; accounts/demo.py (пробните
                    # данни, seed_demo) прави сватбата на пробната двойка, а
                    # accounts/demo_planning.py вика weddings/demo.py за задачите,
                    # програмата и ресторанта в нея;
                    # core/views.py (сигналите) търси поканата по личната връзка
                    # на госта и пита Wedding.objects.visible_to.
                    # deals/models.py сочи към Wedding; deals/visibility.py пита
                    # weddings/privacy.py; deals/services.py отбелязва задачата
                    # през weddings/agreements.py (то пише реда в сметката), а
                    # сумата в реда на по-ранна задача сменя със save_task_line
                    # от budget/services.py; deals/signals.py гледа изтритата
                    # задача, а то и deals/tracks.py питат budget/services.py чий
                    # е скритият ред.
                    # core/admin_pages.py и templatetags/team_home.py четат
                    # weddings/outside_firms.suggested() за „Предложени фирми“.
                    # favourites/models.py сочи към Wedding и TaskTrack, views.py и
                    # services.py питат weddings/privacy.py и rights.py, serializers.py —
                    # задачата, от която човекът търси.
                    # accounts/answers.py и serializers.py викат
                    # weddings/from_answers.py.
                    "MG": (
                        "Запитването и платеният пакет са за конкретна сватба; запитването "
                        "може да сочи задачата на двойката, от която е тръгнало "
                        "(Inquiry.task), скрива се заедно с нея, а писмата по него стигат и "
                        "до другия от двойката, ако го вижда; проверките "
                        "на достъпа и „кой съм аз“ питат сватбата кой какво може; "
                        "платеното брои гостите и поканите ѝ; сигналът на гост се приема "
                        "по личната връзка на поканата, а сигнал срещу двойка — само от "
                        "човек с достъп или поканен; пробните данни правят примерна сватба "
                        "със задачи и програма на деня; "
                        "сделката е на конкретна сватба, крие се заедно със задачата на "
                        "двойката, а приетата оферта я отбелязва за уговорена и слага "
                        "цената в сметката само през услугите на MG; списъкът "
                        "„Предложени фирми“ в таблото показва вписаните от двойките "
                        "фирми, прочетени само през weddings.outside_firms.suggested. "
                        "отговорите за сватбата, пратени с регистрацията, се проверяват "
                        "и стават сватба само през weddings.from_answers; "
                        "Любимите са на конкретна сватба и се крият по правилото ѝ "
                        "(weddings.privacy)."
                    ),
                },
            ),
            Module(
                code="MG",
                mark="❤️ 💍",
                color="#C62839",
                color_name="червено",
                name="Младоженци и гости",
                apps=("apps.weddings", "apps.guests", "apps.budget"),
                depends_on={
                    # weddings/models.py сочи към User, City и Business;
                    # budget/models.py — към Offer; weddings/views.py пита
                    # plans/services.py; budget/services.py чете сборовете по
                    # сделките от deals/totals.py; навсякъде парите и общите
                    # полета са от core. weddings/outside_firms.py пита
                    # accounts/demo.py кои сватби са пробни. weddings/views.py
                    # изчиства чакащите отговори през accounts/answers.py.
                    # weddings/partner.py пита inquiries/visibility.py и
                    # deals/visibility.py какво вижда поканеният в своята сватба.
                    "BE": (
                        "Сватбата има собственик с профил, град и избрана фирма от "
                        "търсачката; ред от сметката сочи към приета оферта; платеното, "
                        "парите и общите правила идват от BE; сметката показва "
                        "уговореното и отбелязаното по сделките, прочетено само през "
                        "deals.totals.totals_for; вписаните в пробната сватба фирми не "
                        "влизат в „Предложени фирми“ (accounts.demo.without_sample_couples); "
                        "ръчно създадена сватба маха чакащите отговори от профила "
                        "(accounts.answers.clear); приемането на покана пита запитванията "
                        "и сделките какво вижда поканеният в своята сватба "
                        "(inquiries.visibility и deals.visibility)."
                    ),
                    # weddings/models.py сочи към HallLayout и Menu;
                    # guests/models.py — към HallTable и Menu.
                    # weddings/services.py чете venues.VenueTerms.
                    # weddings/demo.py избира меню и подредба за пробната сватба.
                    "RES": (
                        "Сватбата сочи към подредба на залата и меню, а гостът — към маса "
                        "и избрано меню; условията на избрания ресторант другите модули "
                        "четат през MG (weddings.services.venue_terms)."
                    ),
                },
            ),
            Module(
                code="RES",
                mark="🧡 🍽️",
                color="#D9660B",
                color_name="оранжево",
                name="Ресторант",
                apps=("apps.venues",),
                depends_on={
                    # venues/models.py сочи към Business и ползва
                    # ServiceCategory, TimeStamped и money_field;
                    # venues/views.py — основата „вътре във фирма“ и проверките
                    # от core; venues/services.py записва directory.VenueFacts;
                    # venues/apps.py записва пробните данни на ресторантите в
                    # accounts.demo.
                    "BE": (
                        "Залите и менютата са на фирма от търсачката; парите, общите "
                        "полета и проверките на достъпа идват от BE; фактите за "
                        "търсенето (места, куверт, градина, паркинг) RES записва в "
                        "таблица на търсачката, защото тя не пита залите; залите и "
                        "менютата на примерните ресторанти RES записва при seed_demo "
                        "на BE (accounts.demo.register_firm_part)."
                    ),
                },
            ),
            Module(
                code="MUZ",
                mark="💙 🎵",
                color="#1F5FBF",
                color_name="синьо",
                name="Музика",
                planned_apps=("apps.music",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="AG",
                mark="💚 💼",
                color="#1E8A4C",
                color_name="зелено",
                name="Сватбена агенция",
                planned_apps=("apps.agency",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="MAG",
                mark="🩷 👗",
                color="#D6458B",
                color_name="розово",
                name="Сватбени магазини / къщи",
                planned_apps=("apps.salons",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="FV",
                mark="🤎 📸",
                color="#7A4A2B",
                color_name="кафяво",
                name="Фотограф и видео",
                planned_apps=("apps.photo_video",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="PC",
                mark="💛 🎁",
                color="#B88A00",
                color_name="жълто",
                name="Подаръци и цветя",
                planned_apps=("apps.gifts_flowers",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="AP",
                mark="🩶 🍾",
                color="#6B7280",
                color_name="сиво",
                name="Алкохол и пиротехника",
                planned_apps=("apps.drinks_pyro",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="KET",
                mark="🩵 🥘",
                color="#19A0C9",
                color_name="светлосиньо",
                name="Кетъринг",
                planned_apps=("apps.catering",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="CER",
                mark="🤍 💒",
                color="#FFFFFF",
                color_name="бяло",
                name="Сватбени церемонии",
                planned_apps=("apps.rituals", "apps.paperwork"),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
        )
    }
)


def all_codes(registry: Mapping[str, Module] = MODULES) -> tuple[str, ...]:
    """Съкращенията на всички модули, в реда от таблицата."""
    return tuple(registry)


def codes_with_code(registry: Mapping[str, Module] = MODULES) -> tuple[str, ...]:
    """Съкращенията на модулите, които днес имат код — в backend/apps или извън него."""
    return tuple(code for code, module in registry.items() if module.has_code)


def codes_with_apps(registry: Mapping[str, Module] = MODULES) -> tuple[str, ...]:
    """Съкращенията на модулите с части в backend/apps — техните проби пуска „test_module“."""
    return tuple(code for code, module in registry.items() if module.apps)


# Съкращенията се пишат с латински букви. На българска клавиатура обаче „ВЕ“,
# „РС“, „АР“ и „КЕТ“ изглеждат също като BE, PC, AP и KET — затова буквите от
# кирилицата, които изглеждат като латински, се четат като латинските.
LOOK_ALIKE = str.maketrans("АВЕКМРСТ", "ABEKMPCT")


def find(code: str, registry: Mapping[str, Module] = MODULES) -> Module | None:
    """Модулът с това съкращение; малки и главни букви са едно и също. Няма ли го — None."""
    return registry.get(str(code).strip().upper().translate(LOOK_ALIKE))


def unknown_code(code: str, registry: Mapping[str, Module] = MODULES) -> str:
    """Изречението за съкращение, което не е на никой модул."""
    text = f"Няма модул със съкращение „{code}“. Модулите са: {', '.join(registry)}."
    if any("\u0400" <= letter <= "\u04ff" for letter in str(code)):
        text += " Съкращенията се пишат с латински букви."
    return text


def apps_of(code: str, registry: Mapping[str, Module] = MODULES) -> tuple[str, ...]:
    """Частите от backend/apps, които днес са на модула с това съкращение."""
    module = find(code, registry)
    if module is None:
        raise LookupError(unknown_code(code, registry))
    return module.apps


def app_name(app: str) -> str:
    """„core“, „apps.core“ и „apps.core.models“ са една и съща част: „apps.core“."""
    parts = [part for part in str(app).split(".") if part]
    if parts and parts[0] == APPS_PACKAGE:
        parts = parts[1:]
    return f"{APPS_PACKAGE}.{parts[0]}" if parts else ""


def module_of(app: str, registry: Mapping[str, Module] = MODULES) -> str | None:
    """Съкращението на модула, на който е тази част. Ако не е на никой модул — None."""
    name = app_name(app)
    for code, module in registry.items():
        if name in module.apps:
            return code
    return None


def may_use(code: str, other: str, registry: Mapping[str, Module] = MODULES) -> bool:
    """Има ли модулът право да ползва кода на другия модул."""
    return code == other or other in registry[code].depends_on
