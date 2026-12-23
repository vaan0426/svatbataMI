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
- mark — цветният знак и иконата на модула (🟧 🍽️): показват се заедно със
  съкращението, щом се работи по модула; „banner“ дава „🟧 🍽️ RES — Ресторант“;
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
    # За модул, чийто код не е в backend/apps: къде ще бъде.
    note: str = ""
    # Код извън backend/apps (лицевата част) — папки спрямо корена на проекта:
    # тези, които вече ги има, и тези, които предстоят.
    folders: tuple[str, ...] = ()
    planned_folders: tuple[str, ...] = ()

    @property
    def banner(self) -> str:
        """Заглавието на модула: „🟧 🍽️ RES — Ресторант“ (без знак, ако няма такъв)."""
        return f"{self.mark} {self.code}".strip() + f" — {self.name}"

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
                mark="🟪 🎨",
                name="Фронтенд — дизайн и визия на всичко",
                # Лицевата част не внася код от сървъра: говори с него само
                # през адресите му (API). Затова не зависи от никой модул тук.
                planned_folders=("frontend",),
                note=(
                    "frontend/ (Next.js), по една папка на модул: "
                    "frontend/src/modules/<съкращението с малки букви>/"
                ),
            ),
            Module(
                code="BE",
                mark="⬛ ⚙️",
                name="Бекенд — админ панел и ползване от потребители",
                apps=(
                    "apps.core",
                    "apps.accounts",
                    "apps.plans",
                    "apps.directory",
                    "apps.inquiries",
                ),
                # Сделки, рейтинг и резервации — само когато потрябват.
                planned_apps=("apps.deals", "apps.reviews", "apps.bookings"),
                depends_on={
                    # inquiries/models.py и plans/models.py сочат към Wedding;
                    # core/permissions.py, core/viewsets.py и accounts/me.py
                    # питат weddings/rights.py; plans/services.py брои Guest,
                    # Invitation и WeddingMember.
                    "MG": (
                        "Запитването и платеният пакет са за конкретна сватба; проверките "
                        "на достъпа и „кой съм аз“ питат сватбата кой какво може; "
                        "платеното брои гостите и поканите ѝ."
                    ),
                },
            ),
            Module(
                code="MG",
                mark="🟥 💍",
                name="Младоженци и гости",
                apps=("apps.weddings", "apps.guests", "apps.budget"),
                depends_on={
                    # weddings/models.py сочи към User, City и Business;
                    # budget/models.py — към Offer; weddings/views.py пита
                    # plans/services.py; навсякъде парите и общите полета са
                    # от core.
                    "BE": (
                        "Сватбата има собственик с профил, град и избрана фирма от "
                        "търсачката; ред от сметката сочи към приета оферта; платеното, "
                        "парите и общите правила идват от BE."
                    ),
                    # weddings/models.py сочи към HallLayout и Menu;
                    # guests/models.py — към HallTable и Menu.
                    "RES": (
                        "Сватбата сочи към подредба на залата и меню, а гостът — към маса "
                        "и избрано меню."
                    ),
                },
            ),
            Module(
                code="RES",
                mark="🟧 🍽️",
                name="Ресторант",
                apps=("apps.venues",),
                depends_on={
                    # venues/models.py сочи към Business и ползва
                    # ServiceCategory, TimeStamped и money_field.
                    "BE": (
                        "Залите и менютата са на фирма от търсачката; парите и общите "
                        "полета идват от BE."
                    ),
                },
            ),
            Module(
                code="DJ",
                mark="🟦 🎧",
                name="Диджей",
                planned_apps=("apps.dj",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="AG",
                mark="🟩 💼",
                name="Сватбена агенция",
                planned_apps=("apps.agency",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="MAG",
                mark="🟨 👗",
                name="Сватбени магазини / къщи",
                planned_apps=("apps.salons",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="FV",
                mark="🟫 📸",
                name="Фотограф и видео",
                planned_apps=("apps.photo_video",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="PC",
                mark="🟣 💐",
                name="Подаръци и цветя",
                planned_apps=("apps.gifts_flowers",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="AP",
                mark="🟠 🍾",
                name="Алкохол и пиротехника",
                planned_apps=("apps.drinks_pyro",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="KET",
                mark="⬜ 🥘",
                name="Кетъринг",
                planned_apps=("apps.catering",),
                depends_on=DEFAULT_DEPENDS_ON,
            ),
            Module(
                code="CER",
                mark="🔵 💒",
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
