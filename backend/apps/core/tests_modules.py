"""Проби за разделянето по модули — backend/config/modules.py.

Какво пазят:
- всяка наша част е на точно един модул и записаното в регистъра съществува;
- границите: модул ползва чужд код само ако това е записано с причина. Гледат
  се внасянията във файловете и връзките между моделите;
- самите проверки на границите: всяка е изпробвана с измислено нарушение, за
  да не може бъдещо нарушение да мине покрай проверка, която не вижда нищо;
- MODULES.md и списъкът в GitHub казват същото като регистъра;
- двете команди: „modules“ и „test_module“.

Тези проби тръгват с пробите на всеки модул („test_module“), не само с BE:
нарушена граница спира и пускането на модула, който я е нарушил.

Миграциите и пробите (tests*.py, testing.py, папки tests/) не са част от
границите: пробата има право да си приготви каквото ѝ трябва от друг модул.

Какво проверките на границите НЕ виждат — това се пази при прегледа на
промените:
- обратните връзки между моделите и търсенията по име в низ. MG слага
  HallTable.guests, HallLayout.weddings и Menu.weddings върху модели на RES,
  така че код в RES може да стигне до редове на MG с „table.guests“ или с
  filter(guests__wedding=...), без да внася нищо;
- име, взето през друг модул: „from apps.plans.services import Guest“ се брои
  за ползване на BE, защото файлът е там, макар че Guest е на MG;
- „import apps“ и после „apps.guests.models.Guest“, както и внасяне по име в
  низ: import_module, import_string, __import__, apps.get_model, exec;
- GenericRelation и GenericForeignKey: от връзките се гледат само ForeignKey,
  OneToOne и ManyToMany.
Днес в кода няма нито едно от тези. Всяко е показано в пробите
„test_what_the_import_check_does_not_see“ и
„test_what_the_relation_check_does_not_see“: затвори ли се някоя от дупките,
пробата се обажда и списъкът тук се скъсява.
"""

import ast
import dataclasses
import io
import os
import re
import subprocess
import sys
import tempfile
from collections import namedtuple
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from django.apps import apps as django_apps
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase
from django.utils.module_loading import import_string

from apps.core.management.commands.modules import keep_readable
from apps.core.management.commands.test_module import (
    BOUNDARY_TESTS,
    NOTHING_RAN,
    RUNNER,
    Runner,
)
from config import modules
from config.modules import Module

BACKEND = Path(settings.BASE_DIR)
REPO = BACKEND.parent
REGISTRY_FILE = "backend/config/modules.py"
LOCAL = modules.APPS_PACKAGE + "."

# Едно ползване на чужда част: коя част, коя чужда част, в кой файл (спрямо
# backend/) и какво точно.
Use = namedtuple("Use", "app target file what")


# --- Проверките на границите --------------------------------------------------


def is_checked(path: str) -> bool:
    """Гледа ли се този файл за границите. Миграциите и пробите не се гледат."""
    *folders, name = path.split("/")
    if "migrations" in folders or "tests" in folders:
        return False
    stem = name.removesuffix(".py")
    return not (stem.startswith("tests") or stem == "testing")


def imported_names(source: str, path: str) -> list[tuple[int, str]]:
    """Какво внася един файл от папката apps: (ред, пълно име) за всяко внасяне.

    path е мястото на файла спрямо backend/, например „apps/guests/models.py“.
    По него се разчитат относителните внасяния („from ..venues import models“).
    Хващат се и внасянията вътре във функция.
    """
    package = path.removesuffix(".py").split("/")[:-1]
    found = []
    for node in ast.walk(ast.parse(source, filename=path)):
        if isinstance(node, ast.Import):
            targets = [alias.name.split(".") for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            # Всяка точка отпред е една папка нагоре от папката на файла.
            keep = len(package) - (node.level - 1) if node.level else 0
            target = package[: max(keep, 0)] + (node.module.split(".") if node.module else [])
            if target == [modules.APPS_PACKAGE]:
                # „from apps import venues“ и „from .. import venues“: частта
                # е сред внесените имена.
                targets = [[*target, alias.name] for alias in node.names]
            else:
                targets = [target]
        else:
            continue
        found += [
            (node.lineno, ".".join(target))
            for target in targets
            if len(target) > 1 and target[0] == modules.APPS_PACKAGE
        ]
    return sorted(found)


def import_uses(sources: dict[str, str]) -> list[Use]:
    """Всяко внасяне на друга наша част. sources: място на файла -> текстът му."""
    uses = []
    for path, source in sorted(sources.items()):
        own = ".".join(path.split("/")[:2])
        for line, name in imported_names(source, path):
            target = modules.app_name(name)
            if target != own:
                uses.append(Use(own, target, path, f"ред {line} внася {name}"))
    return uses


def relation_uses(models) -> list[Use]:
    """Всяка връзка между модели (ForeignKey, OneToOne, ManyToMany) към друга наша част."""
    uses = []
    for model in models:
        own = model._meta.app_config.name
        file = model.__module__.replace(".", "/") + ".py"
        for field in [*model._meta.local_fields, *model._meta.local_many_to_many]:
            remote = field.remote_field
            if remote is None:
                continue
            targets = [remote.model]
            # Таблицата по средата на „много към много“, когато е написана на ръка.
            through = getattr(remote, "through", None)
            if through is not None and not through._meta.auto_created:
                targets.append(through)
            for target in targets:
                target_app = target._meta.app_config.name
                if target_app.startswith(LOCAL) and target_app != own:
                    what = f"полето {model.__name__}.{field.name} сочи към {target._meta.label}"
                    uses.append(Use(own, target_app, file, what))
    return uses


def label(code: str, registry) -> str:
    return f"{code} ({registry[code].name})"


def undeclared(uses, registry=modules.MODULES) -> list[str]:
    """Ползванията, които регистърът не позволява — по едно изречение за всяко."""
    problems = []
    for use in uses:
        source = modules.module_of(use.app, registry)
        target = modules.module_of(use.target, registry)
        place = f"Файл: backend/{use.file} — {use.what}."
        if source is None or target is None:
            missing = use.app if source is None else use.target
            problems.append(
                f"Частта {missing} не е записана в никой модул. {place} "
                f"Запишете я към нейния модул в {REGISTRY_FILE}."
            )
        elif not modules.may_use(source, target, registry):
            problems.append(
                f"Модул {label(source, registry)} ползва модул {label(target, registry)}, "
                f"а това не е записано. {place} Ако наистина трябва, запишете го с причина "
                f"в depends_on на {source} в {REGISTRY_FILE}; ако не — махнете връзката."
            )
    return problems


def without_dependency(code: str, other: str, registry=modules.MODULES) -> dict[str, Module]:
    """Същият регистър, но модулът вече няма право да ползва другия."""
    kept = {key: why for key, why in registry[code].depends_on.items() if key != other}
    return {**registry, code: dataclasses.replace(registry[code], depends_on=kept)}


def nothing_allowed(registry=modules.MODULES) -> dict[str, Module]:
    """Същият регистър, но никой модул няма право да ползва друг."""
    return {
        code: dataclasses.replace(module, depends_on={}) for code, module in registry.items()
    }


def read_source(file: Path) -> str:
    """Текстът на един файл с код.

    „utf-8-sig“ маха невидимия знак, който някои програми на Windows слагат в
    началото на файла. Python пуска такъв файл, но ast.parse спира на знака.
    """
    return file.read_text(encoding="utf-8-sig")


def app_folder(app: str, repo: Path = REPO) -> Path:
    """Папката на една част: „apps.music“ -> <проектът>/backend/apps/music."""
    return repo / BACKEND.name / app.replace(".", "/")


def real_sources(repo: Path = REPO, registry=modules.MODULES) -> dict[str, str]:
    """Файловете на всички наши части — без миграциите и пробите."""
    sources = {}
    for module in registry.values():
        for app in module.apps:
            for file in app_folder(app, repo).rglob("*.py"):
                path = file.relative_to(repo / BACKEND.name).as_posix()
                if is_checked(path):
                    sources[path] = read_source(file)
    return sources


def real_models() -> list:
    """Моделите на всички наши части."""
    return [
        model
        for model in django_apps.get_models()
        if model._meta.app_config.name.startswith(LOCAL)
    ]


def local_installed_apps() -> list[str]:
    return [app for app in settings.INSTALLED_APPS if app.startswith(LOCAL)]


# --- Какво има в папките ----------------------------------------------------------


def has_python(folder: Path) -> bool:
    """Има ли в папката код на Python.

    Самата папка не е знак: след смяна на клона git оставя в нея __pycache__,
    макар че кодът вече го няма.
    """
    return folder.is_dir() and any(folder.rglob("*.py"))


# Папки, които git не следи и оставя след смяна на клона.
LEFTOVER_FOLDERS = frozenset({"node_modules", "__pycache__"})


def has_files(folder: Path) -> bool:
    """Има ли в папката нещо написано — за код извън backend/apps (лицевата част).

    Остатъците не се броят: node_modules, __pycache__ и всичко, чието име
    започва с точка (.next, .vercel, .env.local).
    """
    for _, folders, files in os.walk(folder):
        folders[:] = [
            name
            for name in folders
            if not name.startswith(".") and name not in LEFTOVER_FOLDERS
        ]
        if any(not name.startswith(".") for name in files):
            return True
    return False


def has_a_test(source: str) -> bool:
    """Има ли във файла поне една проба: клас с метод, чието име започва с „test“."""
    return any(
        isinstance(node, ast.ClassDef)
        and any(
            isinstance(item, ast.FunctionDef | ast.AsyncFunctionDef)
            and item.name.startswith("test")
            for item in node.body
        )
        for node in ast.walk(ast.parse(source))
    )


def missing_code(repo: Path, installed, registry=modules.MODULES) -> list[str]:
    """Записаното в регистъра като налично, което всъщност го няма."""
    problems = []
    for code, module in registry.items():
        for app in module.apps:
            if app not in installed or not (app_folder(app, repo) / "__init__.py").is_file():
                problems.append(
                    f"Модул {code}: частта {app} е записана в {REGISTRY_FILE}, но я няма "
                    f"в INSTALLED_APPS или няма папка backend/{app.replace('.', '/')}."
                )
        for folder in module.folders:
            if not has_files(repo / folder):
                problems.append(
                    f"Модул {code}: папката {folder}/ е записана в {REGISTRY_FILE} като код, "
                    f"който вече го има, но я няма или е празна. Върнете я в planned_folders."
                )
    return problems


def early_code(repo: Path, installed, registry=modules.MODULES) -> list[str]:
    """Записаното в регистъра като предстоящо, което вече го има."""
    existing = [app for module in registry.values() for app in module.apps]
    problems = []
    for code, module in registry.items():
        for app in module.planned_apps:
            if app in installed or app in existing or has_python(app_folder(app, repo)):
                problems.append(
                    f"Модул {code}: частта {app} вече съществува, а още е записана като "
                    f"предстояща. Преместете я от planned_apps в apps в {REGISTRY_FILE}."
                )
        for folder in module.planned_folders:
            if folder in module.folders or has_files(repo / folder):
                problems.append(
                    f"Модул {code}: папката {folder}/ вече съществува, а още е записана като "
                    f"предстояща. Преместете я от planned_folders във folders в {REGISTRY_FILE}."
                )
    return problems


def apps_without_tests(repo: Path, registry=modules.MODULES) -> list[str]:
    """Частите с код, в които няма нито една проба."""
    problems = []
    for code, module in registry.items():
        for app in module.apps:
            files = sorted(app_folder(app, repo).rglob("test*.py"))
            if not any(has_a_test(read_source(file)) for file in files):
                problems.append(
                    f"Модул {code}: в частта {app} няма нито една проба. Добавете поне една "
                    f"в backend/{app.replace('.', '/')}/tests.py — иначе модулът получава "
                    f"зелена отметка, без нищо негово да е проверено."
                )
    return problems


def made_up_registry() -> dict[str, Module]:
    """Измислен регистър с всеки вид модул, за да не зависят пробите от днешния ден.

    FE има код извън backend/apps, BE и RES имат части, MUZ още няма код, а KET
    чака папка извън backend/apps.
    """
    return {
        "FE": Module("FE", "Фронтенд", folders=("frontend",), note="frontend/ (Next.js)"),
        "BE": Module("BE", "Бекенд", apps=("apps.core",), planned_apps=("apps.deals",)),
        "RES": Module(
            "RES", "Ресторант", apps=("apps.venues",), depends_on={"BE": "Залите са на фирма."}
        ),
        "MUZ": Module(
            "MUZ", "Музика", planned_apps=("apps.music",), depends_on={"BE": "Общо правило."}
        ),
        "KET": Module(
            "KET", "Кетъринг", planned_folders=("kitchen",), note="kitchen/ — отделен сайт"
        ),
    }


class ProblemsMixin:
    def assertNoProblems(self, problems):
        if problems:
            self.fail("\n\n" + "\n\n".join(problems))


class MadeUpRepoMixin:
    def make_repo(self, files: dict[str, str | bytes]) -> Path:
        """Празна папка с измислен проект: място спрямо корена -> съдържание."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        repo = Path(folder.name)
        self.add_files(repo, files)
        return repo

    def add_files(self, repo: Path, files: dict[str, str | bytes]) -> None:
        for name, content in files.items():
            file = repo / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))


# --- Регистърът -----------------------------------------------------------------


class RegistryTests(ProblemsMixin, SimpleTestCase):
    def test_the_twelve_modules_keep_their_codes(self):
        # Съкращенията са уговорени със собственика на 23.12.2026 и не се сменят.
        self.assertEqual(
            modules.all_codes(),
            ("FE", "BE", "MG", "RES", "MUZ", "AG", "MAG", "FV", "PC", "AP", "KET", "CER"),
        )
        for code, module in modules.MODULES.items():
            with self.subTest(code=code):
                self.assertEqual(module.code, code)
                self.assertTrue(module.name.strip())

    def test_which_modules_have_code_is_read_from_the_registry(self):
        registry = made_up_registry()
        # Код е и този извън backend/apps; проби оттук имат само модулите с части.
        self.assertEqual(modules.codes_with_code(registry), ("FE", "BE", "RES"))
        self.assertEqual(modules.codes_with_apps(registry), ("BE", "RES"))
        self.assertTrue(registry["FE"].has_code)
        self.assertFalse(registry["MUZ"].has_code)
        self.assertFalse(registry["KET"].has_code)

        # Истинският регистър: модул с код получава нов ред, без тази проба да
        # се пипа; кодът, който вече го има, не изчезва.
        with_code = modules.codes_with_code()
        self.assertLessEqual({"BE", "MG", "RES"}, set(with_code))
        self.assertLessEqual(set(modules.codes_with_apps()), set(with_code))
        for code in with_code:
            with self.subTest(code=code):
                module = modules.MODULES[code]
                self.assertTrue(module.apps or module.folders)

    def test_every_local_app_belongs_to_exactly_one_module(self):
        local = local_installed_apps()
        self.assertTrue(local)
        problems = []
        for app in local:
            owners = [code for code, module in modules.MODULES.items() if app in module.apps]
            if not owners:
                problems.append(
                    f"Частта {app} е в INSTALLED_APPS, но не е записана в никой модул. "
                    f"Добавете я към нейния модул в {REGISTRY_FILE}."
                )
            elif len(owners) > 1:
                problems.append(
                    f"Частта {app} е записана в няколко модула: {', '.join(owners)}. "
                    f"Една част е само на един модул — поправете {REGISTRY_FILE}."
                )
        self.assertNoProblems(problems)

    def test_every_app_in_the_registry_exists(self):
        self.assertNoProblems(missing_code(REPO, local_installed_apps()))

    def test_every_folder_in_apps_is_a_registered_app(self):
        # Нов код влиза само в папката на своя модул: папка, която не е
        # записана в никой модул, не бива да има.
        registered = {app for module in modules.MODULES.values() for app in module.apps}
        problems = []
        for folder in sorted((BACKEND / modules.APPS_PACKAGE).iterdir()):
            app = LOCAL + folder.name
            if has_python(folder) and app not in registered:
                problems.append(
                    f"Папката backend/apps/{folder.name} не е записана в никой модул. "
                    f"Запишете я в {REGISTRY_FILE} и в INSTALLED_APPS."
                )
        self.assertNoProblems(problems)

    def test_planned_apps_are_not_there_yet(self):
        for kind in ("planned_apps", "planned_folders"):
            with self.subTest(kind=kind):
                planned = [
                    name for module in modules.MODULES.values() for name in getattr(module, kind)
                ]
                self.assertEqual(
                    len(planned), len(set(planned)), "Нещо предстоящо е записано два пъти."
                )
        self.assertNoProblems(early_code(REPO, local_installed_apps()))

    def test_every_app_with_code_has_tests(self):
        # Модул с код, но без нито една проба, би получил зелена отметка в
        # GitHub, без нищо негово да е проверено.
        self.assertNoProblems(apps_without_tests(REPO))

    def test_every_dependency_is_a_known_module_and_has_a_reason(self):
        for code, module in modules.MODULES.items():
            for other, reason in module.depends_on.items():
                with self.subTest(module=code, depends_on=other):
                    self.assertIn(other, modules.MODULES)
                    self.assertNotEqual(other, code)
                    self.assertTrue(
                        isinstance(reason, str) and reason.strip(),
                        f"Модул {code} ползва {other} без записана причина в {REGISTRY_FILE}.",
                    )

    def test_firm_modules_never_use_each_other(self):
        self.assertEqual(modules.SHARED, ("BE", "MG"))
        for code, module in modules.MODULES.items():
            if code == "FE" or code in modules.SHARED:
                continue
            with self.subTest(module=code):
                extra = set(module.depends_on) - set(modules.SHARED)
                self.assertFalse(
                    extra,
                    f"Модул {code} е записан да ползва {', '.join(sorted(extra))}. Модулите на "
                    f"фирмите и на церемониите не се ползват пряко един друг — общото минава "
                    f"през BE или MG.",
                )

    def test_modules_without_code_follow_the_default_rule(self):
        self.assertEqual(tuple(modules.MODULES["FE"].depends_on), ())
        for code, module in modules.MODULES.items():
            if module.has_code or code == "FE":
                continue
            with self.subTest(module=code):
                self.assertEqual(tuple(module.depends_on), ("BE", "MG"))

    def test_helpers(self):
        self.assertEqual(modules.module_of("apps.core"), "BE")
        self.assertEqual(modules.module_of("venues"), "RES")
        self.assertEqual(modules.module_of("apps.guests.models"), "MG")
        # Чуждите части не са наши.
        self.assertIsNone(modules.module_of("django.contrib.auth"))
        self.assertIsNone(modules.module_of(""))

        self.assertEqual(modules.apps_of("RES"), ("apps.venues",))
        for app in ("apps.weddings", "apps.guests", "apps.budget"):
            self.assertIn(app, modules.apps_of("mg"))
        with self.assertRaisesMessage(LookupError, "Няма модул със съкращение „XX“"):
            modules.apps_of("XX")

        # Предстояща част още не е код на модула. Гледа се в измислен
        # регистър: в истинския предстоящите части една по една стават код.
        registry = made_up_registry()
        self.assertIsNone(modules.module_of("apps.music", registry))
        self.assertEqual(modules.apps_of("muz", registry), ())
        self.assertEqual(modules.apps_of("fe", registry), ())
        self.assertEqual(modules.module_of("apps.venues.models", registry), "RES")

        self.assertEqual(modules.find(" be ").code, "BE")
        self.assertIsNone(modules.find("xx"))
        self.assertTrue(modules.may_use("MG", "RES"))
        self.assertTrue(modules.may_use("RES", "RES"))
        self.assertFalse(modules.may_use("RES", "MG"))

    def test_cyrillic_letters_that_look_latin_are_read_as_latin(self):
        # На българска клавиатура „ВЕ“ и „КЕТ“ изглеждат също като BE и KET.
        for typed, code in (("ВЕ", "BE"), ("ве", "BE"), ("РС", "PC"), ("АР", "AP"), ("КЕТ", "KET")):
            with self.subTest(typed=typed):
                self.assertNotEqual(typed.upper(), code)  # наистина е кирилица
                self.assertEqual(modules.find(typed).code, code)
        # Смесено — само първата буква е от кирилицата.
        self.assertEqual(modules.find("Мg").code, "MG")
        self.assertEqual(modules.apps_of("ВЕ"), modules.apps_of("BE"))
        # Всяко съкращение се намира, с каквито и от тези букви да е написано.
        to_cyrillic = {latin: cyrillic for cyrillic, latin in modules.LOOK_ALIKE.items()}
        for code in modules.all_codes():
            with self.subTest(code=code):
                self.assertEqual(modules.find(code.translate(to_cyrillic)).code, code)

    def test_unknown_code_in_cyrillic_says_to_use_latin_letters(self):
        # „РЕС“ е написано, както се чува: буквите не изглеждат като RES.
        self.assertIsNone(modules.find("РЕС"))
        message = modules.unknown_code("РЕС")
        self.assertIn("Няма модул със съкращение „РЕС“.", message)
        self.assertIn("FE, BE, MG, RES", message)
        self.assertTrue(message.endswith("Съкращенията се пишат с латински букви."))
        self.assertNotIn("латински", modules.unknown_code("XX"))

    def test_the_registry_itself_imports_nothing_from_the_project(self):
        # Регистърът се чете и преди настройките: не бива да тегли Django или наш код.
        source = read_source(BACKEND / "config" / "modules.py")
        imported = set()
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.Import):
                imported |= {alias.name.split(".")[0] for alias in node.names}
            elif isinstance(node, ast.ImportFrom):
                self.assertEqual(node.level, 0)
                imported.add(node.module.split(".")[0])
        self.assertEqual(imported, {"collections", "dataclasses", "types"})


# --- Проверките по папките: хапят ли ------------------------------------------------


class RegistryMarkTests(SimpleTestCase):
    def test_every_module_has_its_own_mark(self):
        marks = [module.mark for module in modules.MODULES.values()]
        self.assertTrue(all(mark.strip() for mark in marks), "Модул без знак.")
        self.assertEqual(len(set(marks)), len(marks), "Два модула имат един и същ знак.")

    def test_the_marks_are_the_ones_the_owner_chose(self):
        self.assertEqual(
            {code: module.mark for code, module in modules.MODULES.items()},
            {
                "FE": "💜 🎨", "BE": "🖤 ⚙️", "MG": "❤️ 💍", "RES": "🧡 🍽️",
                "MUZ": "💙 🎵", "AG": "💚 💼", "MAG": "🩷 👗", "FV": "🤎 📸",
                "PC": "💛 🎁", "AP": "🩶 🍾", "KET": "🩵 🥘", "CER": "🤍 💒",
            },
        )  # fmt: skip

    def test_the_banner_is_mark_code_and_name(self):
        self.assertEqual(modules.MODULES["RES"].banner, "🧡 🍽️ RES — Ресторант")
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertEqual(module.banner, f"{module.mark} {code} — {module.name}")

    def test_a_module_without_a_mark_still_has_a_banner(self):
        self.assertEqual(Module(code="XX", name="Нещо").banner, "XX — Нещо")


def luminance(colour: str) -> float:
    """Колко светъл е цветът „#RRGGBB“ — по правилото за четимост (WCAG)."""
    parts = [int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    red, green, blue = (
        part / 12.92 if part <= 0.03928 else ((part + 0.055) / 1.055) ** 2.4 for part in parts
    )
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast(first: str, second: str) -> float:
    lighter, darker = sorted((luminance(first), luminance(second)), reverse=True)
    return (lighter + 0.05) / (darker + 0.05)


class RegistryColourTests(SimpleTestCase):
    def test_every_module_has_its_own_colour(self):
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertRegex(module.color, r"^#[0-9A-F]{6}$")
                self.assertTrue(module.color_name.strip(), "Цвят без име.")
        colours = [module.color for module in modules.MODULES.values()]
        names = [module.color_name for module in modules.MODULES.values()]
        self.assertEqual(len(set(colours)), len(colours), "Два модула имат един и същ цвят.")
        self.assertEqual(len(set(names)), len(names), "Два цвята имат едно и също име.")

    def test_the_colours_are_the_ones_on_the_signs_page(self):
        self.assertEqual(
            {code: (module.color, module.color_name) for code, module in modules.MODULES.items()},
            {
                "FE": ("#6D3FC4", "лилаво"), "BE": ("#1F232B", "черно"),
                "MG": ("#C62839", "червено"), "RES": ("#D9660B", "оранжево"),
                "MUZ": ("#1F5FBF", "синьо"), "AG": ("#1E8A4C", "зелено"),
                "MAG": ("#D6458B", "розово"), "FV": ("#7A4A2B", "кафяво"),
                "PC": ("#B88A00", "жълто"), "AP": ("#6B7280", "сиво"),
                "KET": ("#19A0C9", "светлосиньо"), "CER": ("#FFFFFF", "бяло"),
            },
        )  # fmt: skip

    def test_the_letters_on_the_colour_can_be_read(self):
        # Едрите букви и иконата върху цвета на модула трябва да се четат: поне 3 към 1.
        self.assertEqual(modules.MODULES["CER"].on_color, modules.INK)
        self.assertEqual(modules.MODULES["RES"].on_color, modules.WHITE)
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertGreaterEqual(contrast(module.color, module.on_color), 3.0)

    def test_the_contrast_check_bites(self):
        self.assertLess(contrast("#FFFFFF", "#FFE45C"), 3.0)  # бяло върху светложълто
        self.assertAlmostEqual(contrast("#FFFFFF", "#000000"), 21.0, places=1)


class IconTests(SimpleTestCase):
    """Нарисуваните икони: по един файл на модул в docs/moduli-ikoni/."""

    def test_every_module_has_its_icon_file_and_there_is_no_other(self):
        folder = REPO / modules.ICONS_FOLDER
        self.assertEqual(
            sorted(path.name for path in folder.iterdir()),
            sorted(f"{code.lower()}.svg" for code in modules.MODULES),
        )
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertEqual(module.icon, f"docs/moduli-ikoni/{code.lower()}.svg")

    def test_the_icon_is_drawn_in_the_colour_of_its_module(self):
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                text = (REPO / module.icon).read_text(encoding="utf-8")
                # Бялото не се вижда върху бяло: иконата на бял модул е тъмна.
                shown = modules.INK if module.color == modules.WHITE else module.color
                self.assertTrue(text.startswith('<svg xmlns="http://www.w3.org/2000/svg"'))
                self.assertIn('viewBox="0 0 24 24"', text)
                self.assertIn(f'color="{shown}"', text)
                # Чертите взимат цвета отвън, за да може сайтът да ги оцвети сам.
                self.assertIn('stroke="currentColor"', text)
                self.assertEqual(re.findall(r"#[0-9A-Fa-f]{6}", text), [shown])
                self.assertNotIn("<script", text)

    def test_no_two_modules_share_a_drawing(self):
        drawings = [
            re.sub(r"^<svg[^>]*>", "", (REPO / module.icon).read_text(encoding="utf-8"))
            for module in modules.MODULES.values()
        ]
        self.assertEqual(len(set(drawings)), len(drawings), "Два модула имат една и съща икона.")


class FolderCheckerTests(MadeUpRepoMixin, SimpleTestCase):
    """Същите проверки като в RegistryTests, но върху измислен проект."""

    INSTALLED = ["apps.core", "apps.venues"]
    COMPLETE = {
        "backend/apps/core/__init__.py": "",
        "backend/apps/core/tests.py": "class CoreTests:\n    def test_one(self):\n        pass\n",
        "backend/apps/venues/__init__.py": "",
        "backend/apps/venues/tests/test_halls.py": (
            "class HallTests:\n    async def test_one(self):\n        pass\n"
        ),
        "frontend/package.json": "{}",
    }

    def test_complete_made_up_project_has_no_problems(self):
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        self.assertEqual(missing_code(repo, self.INSTALLED, registry), [])
        self.assertEqual(early_code(repo, self.INSTALLED, registry), [])
        self.assertEqual(apps_without_tests(repo, registry), [])

    def test_leftovers_of_another_branch_are_not_code(self):
        # След връщане от клона на модул MUZ git оставя папката с __pycache__.
        # Това не е код: на другите клонове пробите трябва да продължат да минават.
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        self.add_files(repo, {"backend/apps/music/__pycache__/models.cpython-313.pyc": b"\0"})
        self.assertTrue((repo / "backend/apps/music").is_dir())
        self.assertFalse(has_python(repo / "backend/apps/music"))
        self.assertEqual(early_code(repo, self.INSTALLED, registry), [])

        # Истински файл с код вече е знак, че частта я има.
        self.add_files(repo, {"backend/apps/music/models.py": ""})
        problems = early_code(repo, self.INSTALLED, registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул MUZ: частта apps.music вече съществува", problems[0])
        self.assertIn("от planned_apps в apps", problems[0])

    def test_planned_app_that_is_already_installed_is_reported(self):
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        problems = early_code(repo, [*self.INSTALLED, "apps.deals"], registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул BE: частта apps.deals вече съществува", problems[0])

    def test_planned_folder_outside_backend_follows_the_same_rule(self):
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        # Остатъци, които git не следи: не са код.
        self.add_files(
            repo,
            {
                "kitchen/node_modules/react/index.js": "",
                "kitchen/.next/server/app.js": "",
                "kitchen/.env.local": "",
                "kitchen/src/__pycache__/x.cpython-313.pyc": b"\0",
            },
        )
        self.assertFalse(has_files(repo / "kitchen"))
        self.assertFalse(has_files(repo / "no-such-folder"))
        self.assertEqual(early_code(repo, self.INSTALLED, registry), [])

        self.add_files(repo, {"kitchen/src/app/page.tsx": ""})
        self.assertTrue(has_files(repo / "kitchen"))
        problems = early_code(repo, self.INSTALLED, registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул KET: папката kitchen/ вече съществува", problems[0])
        self.assertIn("от planned_folders във folders", problems[0])

    def test_recorded_code_that_is_missing_is_reported(self):
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        (repo / "frontend/package.json").unlink()
        problems = missing_code(repo, self.INSTALLED, registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул FE: папката frontend/ е записана", problems[0])

        # Част, която я няма в INSTALLED_APPS, и част без папка.
        (repo / "backend/apps/venues/__init__.py").unlink()
        problems = missing_code(repo, ["apps.venues"], registry)
        self.assertEqual(len(problems), 3)
        self.assertIn("Модул BE: частта apps.core е записана", problems[1])
        self.assertIn("Модул RES: частта apps.venues е записана", problems[2])

    def test_app_without_a_single_test_is_reported(self):
        repo, registry = self.make_repo(self.COMPLETE), made_up_registry()
        (repo / "backend/apps/venues/tests/test_halls.py").unlink()
        body = "(self):\n        pass\n"
        self.add_files(
            repo,
            {
                # Име с „test“ извън файловете за проби не е проба.
                "backend/apps/venues/models.py": f"class Hall:\n    def test_drive{body}",
                # Файл за проби, в който няма нито една проба.
                "backend/apps/venues/tests.py": f"class HallTests:\n    def helper{body}",
            },
        )
        problems = apps_without_tests(repo, registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул RES: в частта apps.venues няма нито една проба", problems[0])
        self.assertIn("backend/apps/venues/tests.py", problems[0])

    def test_what_counts_as_a_test(self):
        self.assertTrue(has_a_test("class A:\n    def test_x(self):\n        pass\n"))
        self.assertFalse(has_a_test("class A:\n    def helper(self):\n        pass\n"))
        self.assertFalse(has_a_test("def test_alone():\n    pass\n"))
        self.assertFalse(has_a_test(""))


# --- Проверката по внасяния: хапе ли ----------------------------------------------


class ImportCheckerTests(MadeUpRepoMixin, SimpleTestCase):
    def test_every_form_of_import_is_seen(self):
        source = "\n".join(
            [
                "import os",  # 1
                "from django.db import models",  # 2
                "from apps.venues import models as venue_models",  # 3
                "from apps.venues.models import Hall",  # 4
                "import apps.venues.models",  # 5
                "import apps.plans.services as plans, apps.budget",  # 6
                "from apps import directory, inquiries as asked",  # 7
                "from ..core.models import TimeStamped",  # 8
                "from .. import accounts",  # 9
                "from . import rights",  # 10
                "from .models import Guest",  # 11
                "from apps.guests.models import Invitation",  # 12
                "def later():",  # 13
                "    from apps.weddings.models import Wedding",  # 14
                "    return Wedding",  # 15
            ]
        )
        self.assertEqual(
            imported_names(source, "apps/guests/services.py"),
            [
                (3, "apps.venues"),
                (4, "apps.venues.models"),
                (5, "apps.venues.models"),
                (6, "apps.budget"),
                (6, "apps.plans.services"),
                (7, "apps.directory"),
                (7, "apps.inquiries"),
                (8, "apps.core.models"),
                (9, "apps.accounts"),
                (10, "apps.guests"),
                (11, "apps.guests.models"),
                (12, "apps.guests.models"),
                (14, "apps.weddings.models"),
            ],
        )
        # Внасянията от собствената част не са ползване на чужда.
        self.assertEqual(
            [(use.target, use.what) for use in import_uses({"apps/guests/services.py": source})],
            [
                ("apps.venues", "ред 3 внася apps.venues"),
                ("apps.venues", "ред 4 внася apps.venues.models"),
                ("apps.venues", "ред 5 внася apps.venues.models"),
                ("apps.budget", "ред 6 внася apps.budget"),
                ("apps.plans", "ред 6 внася apps.plans.services"),
                ("apps.directory", "ред 7 внася apps.directory"),
                ("apps.inquiries", "ред 7 внася apps.inquiries"),
                ("apps.core", "ред 8 внася apps.core.models"),
                ("apps.accounts", "ред 9 внася apps.accounts"),
                ("apps.weddings", "ред 14 внася apps.weddings.models"),
            ],
        )

    def test_relative_imports_are_read_from_the_folder_of_the_file(self):
        # Файл по-дълбоко в частта и файлът на самата папка (__init__.py).
        deep = "from ...models import User\nfrom ....venues.models import Hall\n"
        self.assertEqual(
            imported_names(deep, "apps/accounts/management/commands/purge.py"),
            [(1, "apps.accounts.models"), (2, "apps.venues.models")],
        )
        package = "from .models import Hall\nfrom ..guests import models\n"
        self.assertEqual(
            imported_names(package, "apps/venues/__init__.py"),
            [(1, "apps.venues.models"), (2, "apps.guests")],
        )
        # Повече точки, отколкото папки има нагоре: не е наша част, не се брои.
        self.assertEqual(imported_names("from ..... import x\n", "apps/venues/models.py"), [])

    def test_made_up_violation_names_both_modules_and_the_file(self):
        # Ресторантът няма право да ползва гостите: RES зависи само от BE.
        sources = {"apps/venues/seating.py": "import os\n\nfrom apps.guests.models import Guest\n"}
        problems = undeclared(import_uses(sources))
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул RES (Ресторант) ползва модул MG (Младоженци и гости)", problems[0])
        self.assertIn("а това не е записано", problems[0])
        self.assertIn("Файл: backend/apps/venues/seating.py", problems[0])
        self.assertIn("ред 3 внася apps.guests.models", problems[0])
        self.assertIn("depends_on на RES в backend/config/modules.py", problems[0])

    def test_relative_import_of_another_module_is_a_violation_too(self):
        for source in ("from ..guests.models import Guest\n", "from .. import guests\n"):
            with self.subTest(source=source):
                problems = undeclared(import_uses({"apps/venues/models.py": source}))
                self.assertEqual(len(problems), 1)
                self.assertIn("Модул RES (Ресторант) ползва модул MG", problems[0])
                self.assertIn("backend/apps/venues/models.py", problems[0])

    def test_declared_dependency_and_own_module_pass(self):
        sources = {
            # MG има право да ползва RES и BE; weddings и guests са един модул.
            "apps/guests/models.py": (
                "from apps.venues.models import Menu\n"
                "from apps.weddings.models import Wedding\n"
                "from apps.core.models import TimeStamped\n"
                "from .models import Guest\n"
            ),
            # BE: core и accounts са един модул.
            "apps/core/permissions.py": "from apps.accounts.models import User\n",
        }
        self.assertEqual(len(import_uses(sources)), 4)
        self.assertEqual(undeclared(import_uses(sources)), [])

    def test_made_up_registry_decides_what_is_allowed(self):
        registry = {
            "BE": Module("BE", "Бекенд", apps=("apps.core",)),
            "RES": Module("RES", "Ресторант", apps=("apps.venues",), depends_on={"BE": "…"}),
            "MUZ": Module("MUZ", "Музика", apps=("apps.music",), depends_on={"BE": "…"}),
        }
        sources = {
            "apps/music/models.py": (
                "from apps.core.models import TimeStamped\nfrom apps.venues.models import Hall\n"
            )
        }
        problems = undeclared(import_uses(sources), registry)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул MUZ (Музика) ползва модул RES (Ресторант)", problems[0])
        self.assertIn(
            "Файл: backend/apps/music/models.py — ред 2 внася apps.venues.models", problems[0]
        )
        # Щом зависимостта се запише, проверката минава.
        with_reason = dataclasses.replace(registry["MUZ"], depends_on={"BE": "…", "RES": "…"})
        self.assertEqual(undeclared(import_uses(sources), {**registry, "MUZ": with_reason}), [])

    def test_part_outside_every_module_is_reported(self):
        sources = {"apps/venues/models.py": "from apps.hidden.models import Thing\n"}
        problems = undeclared(import_uses(sources))
        self.assertEqual(len(problems), 1)
        self.assertIn("Частта apps.hidden не е записана в никой модул", problems[0])
        self.assertIn("Файл: backend/apps/venues/models.py", problems[0])

    def test_migrations_and_tests_are_not_checked(self):
        for path in (
            "apps/guests/tests.py",
            "apps/guests/tests_admin.py",
            "apps/guests/testing.py",
            "apps/guests/tests/test_rsvp.py",
            "apps/guests/migrations/0001_initial.py",
        ):
            with self.subTest(path=path):
                self.assertFalse(is_checked(path))
        for path in (
            "apps/guests/models.py",
            "apps/guests/__init__.py",
            "apps/guests/attestation.py",
            "apps/core/management/commands/test_module.py",
        ):
            with self.subTest(path=path):
                self.assertTrue(is_checked(path))

    def test_files_are_read_from_the_folders_of_the_registry(self):
        hall = "from apps.core.models import TimeStamped\n"
        repo = self.make_repo(
            {
                "backend/apps/core/models.py": "",
                "backend/apps/venues/models.py": hall,
                "backend/apps/venues/management/commands/halls.py": hall,
                "backend/apps/venues/tests.py": "from apps.guests.models import Guest\n",
                "backend/apps/venues/migrations/0001_initial.py": "",
                # Предстояща част: още не е на никой модул и не се чете.
                "backend/apps/music/models.py": hall,
            }
        )
        sources = real_sources(repo, made_up_registry())
        self.assertEqual(
            sorted(sources),
            [
                "apps/core/models.py",
                "apps/venues/management/commands/halls.py",
                "apps/venues/models.py",
            ],
        )
        self.assertEqual(sources["apps/venues/models.py"], hall)

    def test_file_saved_with_a_byte_order_mark_is_still_checked(self):
        # Някои програми на Windows слагат невидим знак в началото на файла.
        # Python пуска такъв файл, а проверката трябва да го прочете, не да спре.
        source = "from apps.guests.models import Guest\n"
        repo = self.make_repo(
            {"backend/apps/venues/seating.py": b"\xef\xbb\xbf" + source.encode("utf-8")}
        )
        sources = real_sources(repo, made_up_registry())
        self.assertEqual(sources, {"apps/venues/seating.py": source})
        problems = undeclared(import_uses(sources))
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул RES (Ресторант) ползва модул MG", problems[0])
        self.assertIn("ред 1 внася apps.guests.models", problems[0])

    def test_what_the_import_check_does_not_see(self):
        # Честно за границите на проверката: тези начини да се стигне до модул
        # MG от RES минават незабелязано. Описани са в началото на този файл,
        # в backend/config/modules.py и в MODULES.md и се пазят при прегледа.
        # Ако проверката някой ден започне да ги вижда, тази проба ще се обади
        # — тогава описанията се поправят.
        unseen = {
            "обратна връзка": "def seated(table):\n    return table.guests.count()\n",
            "търсене по име в низ": (
                "def used(tables, wedding):\n    return tables.filter(guests__wedding=wedding)\n"
            ),
            "име, взето през BE": "from apps.plans.services import Guest\n",
            "import apps": "import apps\n\nGuest = apps.guests.models.Guest\n",
            "import_module": (
                "from importlib import import_module\n\n"
                "models = import_module('apps.guests.models')\n"
            ),
            "apps.get_model": (
                "from django.apps import apps\n\nGuest = apps.get_model('guests', 'Guest')\n"
            ),
        }
        for name, source in unseen.items():
            with self.subTest(way=name):
                uses = import_uses({"apps/venues/services.py": source})
                self.assertEqual(undeclared(uses), [])
        # За сравнение: същото, написано направо, се хваща.
        direct = import_uses({"apps/venues/services.py": "from apps.guests.models import Guest\n"})
        self.assertEqual(len(undeclared(direct)), 1)


# --- Проверката по връзки между модели: хапе ли ------------------------------------


def fake_model(app: str, name: str, fields=(), many_to_many=(), auto_created=False):
    """Измислен модел с толкова от Django, колкото гледа проверката."""
    meta = SimpleNamespace(
        app_config=SimpleNamespace(name=app),
        label=f"{app.rsplit('.', 1)[-1]}.{name}",
        local_fields=list(fields),
        local_many_to_many=list(many_to_many),
        auto_created=auto_created,
    )
    return SimpleNamespace(__name__=name, __module__=f"{app}.models", _meta=meta)


def fake_field(name: str, target=None, through=None):
    """Измислено поле; без target е обикновено поле, не връзка."""
    remote = None if target is None else SimpleNamespace(model=target, through=through)
    return SimpleNamespace(name=name, remote_field=remote)


class RelationCheckerTests(SimpleTestCase):
    def setUp(self):
        self.guest = fake_model("apps.guests", "Guest")
        self.business = fake_model("apps.directory", "Business")
        self.group = fake_model("django.contrib.auth", "Group")

    def test_made_up_violation_names_both_modules_and_the_file(self):
        # Зала, която сочи към гост: RES няма право да ползва MG.
        hall = fake_model(
            "apps.venues",
            "Hall",
            fields=[
                fake_field("name"),
                fake_field("business", self.business),
                fake_field("best_guest", self.guest),
            ],
        )
        uses = relation_uses([hall])
        self.assertEqual([use.target for use in uses], ["apps.directory", "apps.guests"])
        problems = undeclared(uses)
        self.assertEqual(len(problems), 1)
        self.assertIn("Модул RES (Ресторант) ползва модул MG (Младоженци и гости)", problems[0])
        self.assertIn("Файл: backend/apps/venues/models.py", problems[0])
        self.assertIn("полето Hall.best_guest сочи към guests.Guest", problems[0])

    def test_many_to_many_and_its_middle_table_are_seen(self):
        seat = fake_model("apps.guests", "Seat")
        automatic = fake_model("apps.venues", "Hall_people", auto_created=True)
        hall = fake_model(
            "apps.venues",
            "Hall",
            many_to_many=[
                fake_field("owners", self.business, through=automatic),
                fake_field("people", self.business, through=seat),
            ],
        )
        self.assertEqual(
            [(use.target, use.what) for use in relation_uses([hall])],
            [
                ("apps.directory", "полето Hall.owners сочи към directory.Business"),
                ("apps.directory", "полето Hall.people сочи към directory.Business"),
                ("apps.guests", "полето Hall.people сочи към guests.Seat"),
            ],
        )

    def test_own_part_and_foreign_packages_do_not_count(self):
        hall = fake_model("apps.venues", "Hall")
        layout = fake_model(
            "apps.venues",
            "HallLayout",
            fields=[fake_field("hall", hall), fake_field("name")],
            many_to_many=[fake_field("groups", self.group)],
        )
        self.assertEqual(relation_uses([hall, layout]), [])

    def test_what_the_relation_check_does_not_see(self):
        # Честно за границите на проверката (виж началото на файла): обратната
        # връзка, която чужд модул е сложил върху модела, и GenericRelation не
        # се гледат. Започне ли проверката да ги вижда, тази проба се обажда.
        table = fake_model("apps.venues", "HallTable", fields=[fake_field("name")])
        table._meta.related_objects = [SimpleNamespace(name="guests", related_model=self.guest)]
        table._meta.private_fields = [fake_field("notes", self.guest)]
        self.assertEqual(relation_uses([table]), [])


# --- Истинският код ------------------------------------------------------------------


class RealBoundaryTests(ProblemsMixin, SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.sources = real_sources()
        cls.models = real_models()
        cls.by_imports = import_uses(cls.sources)
        cls.by_relations = relation_uses(cls.models)

    def test_imports_stay_inside_the_declared_boundaries(self):
        self.assertNoProblems(undeclared(self.by_imports))

    def test_model_relations_stay_inside_the_declared_boundaries(self):
        self.assertNoProblems(undeclared(self.by_relations))

    def test_every_part_is_really_read(self):
        # Проверка, която не е прочела нищо, също „минава“ — затова се брои.
        for app in local_installed_apps():
            with self.subTest(app=app):
                prefix = app.replace(".", "/") + "/"
                self.assertTrue(
                    any(path.startswith(prefix) for path in self.sources),
                    f"От частта {app} не е прочетен нито един файл.",
                )
        self.assertTrue(self.models, "Не е намерен нито един модел.")
        self.assertFalse([path for path in self.sources if not is_checked(path)])

    def test_both_checks_bite_on_the_real_code(self):
        # Ако никой нямаше право да ползва никого, всяка от двете проверки
        # трябва да намери нарушения в днешния код и да ги посочи по файл.
        strict = nothing_allowed()
        for name, uses in (("внасяния", self.by_imports), ("връзки", self.by_relations)):
            with self.subTest(check=name):
                problems = undeclared(uses, strict)
                named = [
                    problem
                    for problem in problems
                    if re.match(r"Модул [A-Z]+ \(.+\) ползва модул [A-Z]+ \(.+\), а това", problem)
                ]
                self.assertTrue(named, f"Проверката по {name} не вижда истинския код.")
                for problem in problems:
                    file = re.search(r"Файл: (backend/\S+\.py)", problem).group(1)
                    self.assertTrue((REPO / file).is_file(), file)

    def test_every_declared_dependency_is_real(self):
        # Записано е само това, което кодът наистина прави: махне ли се някой
        # запис от регистъра, проверките трябва да се обадят точно за него.
        uses = self.by_imports + self.by_relations
        for code in modules.codes_with_code():
            for other in modules.MODULES[code].depends_on:
                with self.subTest(module=code, depends_on=other):
                    source, target = label(code, modules.MODULES), label(other, modules.MODULES)
                    about_it = [
                        problem
                        for problem in undeclared(uses, without_dependency(code, other))
                        if f"Модул {source} ползва модул {target}" in problem
                    ]
                    self.assertTrue(
                        about_it,
                        f"В {REGISTRY_FILE} пише, че модул {code} ползва модул {other}, но в "
                        f"кода няма нито едно такова място. Махнете записа; върнете го, "
                        f"когато потрябва.",
                    )


# --- MODULES.md и GitHub ---------------------------------------------------------------


def module_rows(text: str) -> dict[str, list[str]]:
    """Редовете от таблиците, които започват със съкращение: съкращение -> клетките.

    Взима се първият такъв ред за всяко съкращение — този от голямата таблица.
    """
    rows = {}
    for line in text.splitlines():
        if not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if re.fullmatch(r"[A-Z]{2,4}", cells[0]):
            rows.setdefault(cells[0], cells)
    return rows


def folders_in(cell: str) -> set[str]:
    return {LOCAL + name for name in re.findall(r"backend/apps/(\w+)", cell)}


def workflow_modules(workflow: str) -> list[str] | None:
    """Съкращенията от списъка „module:“ в tests.yml — по едно на ред. Няма ли го — None."""
    found = re.search(r"^ *module:\n((?: *- *[A-Z]+ *\n)+)", workflow, re.MULTILINE)
    return None if found is None else re.findall(r"[A-Z]+", found.group(1))


class DocumentTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.text = (REPO / "MODULES.md").read_text(encoding="utf-8")
        cls.rows = module_rows(cls.text)

    def test_modules_md_has_a_row_for_every_module_and_no_other(self):
        self.assertEqual(
            list(self.rows),
            list(modules.all_codes()),
            "Таблицата в MODULES.md и backend/config/modules.py не изброяват едни и същи модули.",
        )

    def test_modules_md_says_the_same_as_the_registry(self):
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                cells = self.rows[code]
                self.assertEqual(len(cells), 6)
                _, mark, name, _, today, planned = cells
                self.assertEqual(mark, module.mark)
                self.assertEqual(name, module.name)
                self.assertEqual(folders_in(today), set(module.apps))
                self.assertEqual(folders_in(planned), set(module.planned_apps))
                # Кодът извън backend/apps (лицевата част).
                for folder in module.folders:
                    self.assertIn(f"`{folder}/`", today)
                for folder in module.planned_folders:
                    self.assertIn(f"`{folder}/`", planned)
                if not module.has_code:
                    # Честно: модул без код не се представя като започнат.
                    self.assertEqual(today, "още няма")
                else:
                    self.assertNotIn("още няма", today)

    def test_modules_md_shows_the_mark_of_every_module(self):
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertEqual(self.rows[code][1], module.mark)

    def test_modules_md_shows_the_colour_and_icon_of_every_module(self):
        found = re.findall(
            r"^\| ([^|\n]+?) \| ([A-Z]{2,4}) \| ([^|\n]+?) \| `(#[0-9A-F]{6})` \| `([^`\n]+)` \|$",
            self.text,
            re.MULTILINE,
        )
        self.assertEqual(
            found,
            [(m.mark, m.code, m.color_name, m.color, m.icon) for m in modules.MODULES.values()],
            "Таблицата „Знак, цвят и икона“ в MODULES.md не съвпада с backend/config/modules.py.",
        )

    def test_modules_md_has_the_rules_about_marks_and_notes(self):
        self.assertIn("едри букви", self.text)
        self.assertIn("без знака", self.text)
        self.assertIn("се пише с `[BE]`", self.text)

    def test_claude_md_lists_every_code_and_mark_of_the_registry(self):
        text = (REPO / "CLAUDE.md").read_text(encoding="utf-8")
        found = re.findall(r"^\| ([^|\n]+?) \| ([A-Z]{2,4}) \| ([^|\n]+?) \|$", text, re.MULTILINE)
        self.assertEqual(
            [(mark, code, name) for mark, code, name in found],
            [(m.mark, m.code, m.name) for m in modules.MODULES.values()],
            "Таблицата „Модули“ в CLAUDE.md не съвпада с backend/config/modules.py.",
        )

    def test_modules_md_says_honestly_which_modules_have_code(self):
        found = re.search(
            r"\*\*Честно за днес:\*\* код имат само \S+ модула — ([^.]+)\.", self.text
        )
        self.assertIsNotNone(found, "В MODULES.md липсва изречението „Честно за днес“.")
        self.assertEqual(
            re.split(r", | и ", found.group(1)),
            list(modules.codes_with_code()),
            "Изречението „Честно за днес“ в MODULES.md не изброява модулите, които имат код.",
        )

    def test_modules_md_lists_exactly_the_declared_dependencies(self):
        written = set(re.findall(r"^- ([A-Z]{2,4}) ползва ([A-Z]{2,4}) —", self.text, re.MULTILINE))
        declared = {
            (code, other)
            for code in modules.codes_with_code()
            for other in modules.MODULES[code].depends_on
        }
        self.assertEqual(
            written,
            declared,
            "„Кой модул кого ползва днес“ в MODULES.md не съвпада с backend/config/modules.py.",
        )

    def test_modules_md_does_not_promise_more_than_the_tests_see(self):
        # Проверките на границите не виждат всичко (виж началото на този файл).
        # Описанията го казват направо, вместо да обещават, че се спира всичко.
        registry_text = read_source(BACKEND / "config" / "modules.py")
        for text in (self.text, registry_text):
            self.assertNotIn("спират всяка", text)
            self.assertNotIn("спират всяко", text)
        self.assertIn("Пробите не виждат всичко", self.text)
        self.assertIn("обратна връзка", self.text)
        self.assertIn("Не виждат всичко", registry_text)

    def test_github_runs_exactly_the_modules_that_have_code(self):
        workflow = (REPO / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
        listed = workflow_modules(workflow)
        self.assertIsNotNone(
            listed,
            "В .github/workflows/tests.yml липсва списъкът „module:“ с по едно съкращение на ред.",
        )
        self.assertEqual(
            listed,
            list(modules.codes_with_apps()),
            "Списъкът с модули в .github/workflows/tests.yml не съвпада с модулите, които "
            "имат код в backend/apps според backend/config/modules.py.",
        )
        self.assertIn("python manage.py test_module ${{ matrix.module }}", workflow)
        # Пълното пускане на всички проби остава.
        self.assertRegex(workflow, r"(?m)^\s*- run: python manage\.py test$")

    def test_the_list_in_github_is_read_one_code_per_line(self):
        # По едно съкращение на ред: два клона с нови модули добавят всеки
        # своя ред, вместо да пренаписват един и същ.
        text = (
            "      matrix:\n        # бележка\n        module:\n          - BE\n          - MUZ\n"
            "    defaults:\n"
        )
        self.assertEqual(workflow_modules(text), ["BE", "MUZ"])
        self.assertIsNone(workflow_modules("      matrix:\n        module: [BE, MUZ]\n"))
        self.assertIsNone(workflow_modules("name: модул ${{ matrix.module }}\n"))


# --- Командата „modules“ ------------------------------------------------------------------


class Piped:
    """Измислен поток — помни само как е пренастроен."""

    def __init__(self, tty: bool):
        self.tty = tty
        self.calls = []

    def isatty(self):
        return self.tty

    def reconfigure(self, **options):
        self.calls.append(options)


def no_encoding_asked():
    """Среда, в която с PYTHONIOENCODING не е поискано нищо — както е на чист Windows."""
    env = {name: value for name, value in os.environ.items() if name != "PYTHONIOENCODING"}
    return mock.patch.dict(os.environ, env, clear=True)


def cp1251_pipe():
    """Истински поток, какъвто Python отваря на Windows при пренасочен изход."""
    raw = io.BytesIO()
    return raw, io.TextIOWrapper(raw, encoding="cp1251", errors="strict", newline="\n")


class KeepReadableTests(SimpleTestCase):
    def test_redirected_output_goes_to_utf8(self):
        stream = Piped(tty=False)
        with no_encoding_asked():
            self.assertTrue(keep_readable(stream))
        self.assertEqual(stream.calls, [{"encoding": "utf-8", "errors": "replace"}])

    def test_console_window_keeps_its_own_letters(self):
        stream = Piped(tty=True)
        with no_encoding_asked():
            self.assertFalse(keep_readable(stream))
        self.assertEqual(stream.calls, [{"errors": "replace"}])

    def test_asked_encoding_is_respected(self):
        stream = Piped(tty=False)
        with mock.patch.dict(os.environ, {"PYTHONIOENCODING": "cp866"}):
            self.assertFalse(keep_readable(stream))
        self.assertEqual(stream.calls, [{"errors": "replace"}])

    def test_stream_that_cannot_be_changed_is_left_alone(self):
        self.assertFalse(keep_readable(StringIO()))

    def test_redirected_map_is_written_in_utf8_with_every_letter(self):
        # На Windows пренасоченият изход тръгва с cp1251. Там „ѝ“ няма и
        # ставаше „?“, а програмите, които очакват UTF-8, показваха неразбираем
        # текст.
        raw, stream = cp1251_pipe()
        with no_encoding_asked():
            call_command("modules", stdout=stream)
        stream.flush()
        text = raw.getvalue().decode("utf-8")
        self.assertIn("Модули на svatbataMI: 12.", text)
        reason = modules.MODULES["BE"].depends_on["MG"]
        self.assertIn("ѝ", reason)
        self.assertIn(reason, text)


class ModulesCommandTests(SimpleTestCase):
    def output(self, registry=modules.MODULES):
        out = StringIO()
        with mock.patch.object(modules, "MODULES", registry):
            call_command("modules", stdout=out)
        return out.getvalue()

    def blocks(self, registry=modules.MODULES):
        """Изходът по модули: съкращение -> неговите редове."""
        output = self.output(registry).rstrip("\n")
        blocks = {
            block.split(" — ")[0].split(" ")[-1]: block + "\n"
            for block in output.split("\n\n")[1:]
        }
        self.assertEqual(list(blocks), list(registry))
        return blocks

    def test_prints_the_map_in_bulgarian(self):
        output = self.output()
        self.assertIn("Модули на svatbataMI: 12.", output)
        self.assertIn(f"С код днес: {', '.join(modules.codes_with_code())}.", output)
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertIn(f"\n{module.banner}\n", output)
                for app in (*module.apps, *module.planned_apps):
                    self.assertIn("backend/" + app.replace(".", "/"), output)

    def test_each_module_line_starts_with_its_mark(self):
        output = self.output()
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                self.assertIn(f"\n{module.mark} {code} — {module.name}\n", output)

    def test_each_module_shows_its_own_code_and_dependencies(self):
        blocks = self.blocks()

        self.assertIn("код днес: backend/apps/venues\n", blocks["RES"])
        self.assertIn(
            "ползва:   BE (Бекенд — админ панел и ползване от потребители) — ", blocks["RES"]
        )
        self.assertNotIn("MG", blocks["RES"])

        # Останалото се чете от регистъра: щом модул получи код, тази проба
        # не се пипа.
        for code, module in modules.MODULES.items():
            with self.subTest(module=code):
                block = blocks[code]
                if not module.depends_on:
                    self.assertIn("ползва:   никой друг модул\n", block)
                if module.has_code:
                    self.assertNotIn("още няма", block)
                    for other, reason in module.depends_on.items():
                        name = modules.MODULES[other].name
                        self.assertIn(f"ползва:   {other} ({name}) — {reason}\n", block)
                else:
                    self.assertIn("код днес: още няма\n", block)
                    if module.depends_on:
                        # Без код причините още не се изреждат: важи общото правило.
                        allowed = ", ".join(module.depends_on)
                        self.assertIn(f"    ще ползва: {allowed} — общото правило", block)
                        self.assertNotIn("    ползва:", block)
                    if not module.planned_apps:
                        self.assertIn(f"предстои: {module.note}\n", block)

    def test_every_kind_of_module_in_a_made_up_registry(self):
        registry = made_up_registry()
        output = self.output(registry)
        self.assertIn("Модули на svatbataMI: 5.\nС код днес: FE, BE, RES.\n", output)
        blocks = self.blocks(registry)

        # Код извън backend/apps: бележката „къде ще бъде“ вече не се показва.
        self.assertEqual(
            blocks["FE"],
            "FE — Фронтенд\n    код днес: frontend\n    ползва:   никой друг модул\n",
        )
        # Части в backend/apps и още предстоящи.
        self.assertEqual(
            blocks["BE"],
            "BE — Бекенд\n    код днес: backend/apps/core\n    предстои: backend/apps/deals\n"
            "    ползва:   никой друг модул\n",
        )
        self.assertEqual(
            blocks["RES"],
            "RES — Ресторант\n    код днес: backend/apps/venues\n"
            "    ползва:   BE (Бекенд) — Залите са на фирма.\n",
        )
        # Без код: казва се направо, а причините още не се изреждат.
        self.assertEqual(
            blocks["MUZ"],
            "MUZ — Музика\n    код днес: още няма\n    предстои: backend/apps/music\n"
            "    ще ползва: BE — общото правило за модул, който още няма код\n",
        )
        self.assertEqual(
            blocks["KET"],
            "KET — Кетъринг\n    код днес: още няма\n    предстои: kitchen/ — отделен сайт\n"
            "    ползва:   никой друг модул\n",
        )


# --- Командата „test_module“ ----------------------------------------------------------------

RUN = "apps.core.management.commands.test_module.subprocess.run"


class TestModuleCommandTests(SimpleTestCase):
    def run_command(self, *args, returncode=0, registry=modules.MODULES, stdout=None):
        """Пуска командата, без да тръгват истински проби; връща изхода и какво е пуснато."""
        out = StringIO() if stdout is None else stdout
        with (
            mock.patch.object(modules, "MODULES", registry),
            mock.patch(RUN, return_value=SimpleNamespace(returncode=returncode)) as run,
        ):
            try:
                call_command("test_module", *args, stdout=out, stderr=StringIO())
            finally:
                self.out = out.getvalue() if stdout is None else ""
                self.run = run
        return self.out

    def started(self):
        """Какво е подадено на „python manage.py test“ с нашето пускане на пробите."""
        self.run.assert_called_once()
        (command,), options = self.run.call_args
        self.assertEqual(
            command[:4],
            [sys.executable, str(BACKEND / "manage.py"), "test", f"--testrunner={RUNNER}"],
        )
        self.assertEqual(Path(options["cwd"]), BACKEND)
        return command[4:]

    def test_runs_the_apps_of_the_module_and_the_boundary_checks(self):
        output = self.run_command("RES")
        self.assertEqual(self.started(), ["apps.venues", BOUNDARY_TESTS])
        self.assertIn(
            "🧡 🍽️ RES — Ресторант: пускам пробите на apps.venues и проверките на границите "
            "между модулите.",
            output,
        )
        self.assertIn("🧡 🍽️ RES — Ресторант: пробите минаха.", output)

    def test_the_banner_is_the_first_and_the_last_line(self):
        banner = modules.MODULES["RES"].banner
        outcomes = {
            "успех": {"returncode": 0},
            "провал": {"returncode": 1},
            "нищо не е пуснато": {"returncode": NOTHING_RAN},
        }
        for name, options in outcomes.items():
            with self.subTest(outcome=name):
                error = None
                try:
                    output = self.run_command("RES", **options)
                except CommandError as raised:
                    error = str(raised)
                    output = self.out
                self.assertEqual(output.splitlines()[0], banner)
                if error is None:
                    self.assertTrue(output.splitlines()[-1].startswith(banner), output)
                else:
                    self.assertTrue(error.startswith(banner), error)

    def test_the_banner_is_first_and_last_without_code_too(self):
        for code in ("FE", "MUZ"):
            with self.subTest(module=code):
                banner = modules.MODULES[code].banner
                lines = self.run_command(code).splitlines()
                self.assertEqual(lines[0], banner)
                self.assertTrue(lines[-1].startswith(banner), lines)

    def test_every_module_run_checks_the_boundaries(self):
        # Проверките на границите са в apps.core (модул BE). Ако не тръгваха с
        # всеки модул, модул с нарушена граница щеше да мине в своето пускане
        # и да получи зелена отметка в GitHub.
        self.assertEqual(BOUNDARY_TESTS, __name__)
        for code in modules.codes_with_apps():
            with self.subTest(module=code):
                self.run_command(code)
                labels = self.started()
                self.assertEqual(
                    labels.count(BOUNDARY_TESTS) + labels.count("apps.core"),
                    1,
                    f"Пускането на модул {code} не проверява границите точно веднъж.",
                )

    def test_code_in_any_letter_case(self):
        expected = [*modules.apps_of("MG"), BOUNDARY_TESTS]
        for code in ("mg", "MG", "Mg"):
            with self.subTest(code=code):
                self.run_command(code)
                self.assertEqual(self.started(), expected)

    def test_code_typed_on_a_bulgarian_keyboard(self):
        # „ВЕ“, „РС“, „АР“ и „КЕТ“ с букви от кирилицата изглеждат също като
        # BE, PC, AP и KET.
        for typed, code in (("ВЕ", "BE"), ("рс", "PC"), ("АР", "AP"), ("КЕТ", "KET")):
            with self.subTest(typed=typed):
                self.assertNotEqual(typed.upper(), code)
                output = self.run_command(typed)
                self.assertTrue(
                    output.startswith(modules.MODULES[code].banner), output
                )
        # Написано, както се чува: не е съкращение, но грешката казва защо.
        with self.assertRaises(CommandError) as raised:
            self.run_command("РЕС")
        self.run.assert_not_called()
        self.assertIn("Няма модул със съкращение „РЕС“", str(raised.exception))
        self.assertIn("Съкращенията се пишат с латински букви.", str(raised.exception))

    def test_the_modules_together_run_every_local_app_once(self):
        labels = []
        for code in modules.codes_with_apps():
            self.run_command(code)
            labels += [label for label in self.started() if label != BOUNDARY_TESTS]
        self.assertEqual(sorted(labels), sorted(local_installed_apps()))

    def test_extra_arguments_go_to_the_test_command_unchanged(self):
        extra = ["-v", "2", "--failfast", "--keepdb", "-k", "hall"]
        self.run_command("res", *extra)
        self.assertEqual(self.started(), ["apps.venues", BOUNDARY_TESTS, *extra])

    def test_module_without_code_says_so_and_ends_well(self):
        registries = {"истинският": modules.MODULES, "измисленият": made_up_registry()}
        for name, registry in registries.items():
            for code, module in registry.items():
                if module.has_code:
                    continue
                with self.subTest(registry=name, module=code):
                    output = self.run_command(code.lower(), registry=registry)
                    self.run.assert_not_called()
                    self.assertEqual(
                        output,
                        f"{module.banner}\n{module.banner} още няма код — няма проби за пускане.\n",
                    )

    def test_module_with_code_outside_backend_has_no_tests_to_run_here(self):
        # Лицевата част ще има код, но не и части в backend/apps. Без тази
        # проверка „manage.py test“ би тръгнал без нито една част и би пуснал
        # пробите на целия проект.
        output = self.run_command("FE", registry=made_up_registry())
        self.run.assert_not_called()
        self.assertEqual(
            output,
            "FE — Фронтенд\nFE — Фронтенд: кодът му не е в backend/apps — оттук няма проби за пускане.\n",
        )

    def test_unknown_code_is_refused_in_bulgarian(self):
        with self.assertRaises(CommandError) as raised:
            self.run_command("XX")
        self.run.assert_not_called()
        self.assertIn("Няма модул със съкращение „XX“", str(raised.exception))
        self.assertIn("FE, BE, MG, RES, MUZ, AG, MAG, FV, PC, AP, KET, CER", str(raised.exception))
        self.assertNotIn("латински", str(raised.exception))

    def test_tests_run_with_the_test_settings(self):
        # Командата пуска пробите в отделен процес с „manage.py test“, защото
        # настройките познават пробите по тази дума. Пуснат ли се иначе,
        # писмата, броенето на опитите и паролите тръгват като на истинския
        # сървър — тази проба (тя е в модул BE) тогава спира.
        self.assertTrue(settings.TESTING)

    def test_failed_tests_fail_the_command_with_the_same_exit_code(self):
        with self.assertRaises(CommandError) as raised:
            self.run_command("BE", returncode=1)
        self.assertEqual(self.started(), list(modules.apps_of("BE")))
        self.assertEqual(raised.exception.returncode, 1)
        self.assertIn(modules.MODULES["BE"].banner, str(raised.exception))
        self.assertIn("пробите не минаха", str(raised.exception))
        self.assertNotIn("пробите минаха", self.out)

    def test_run_without_a_single_test_is_not_a_success(self):
        with self.assertRaises(CommandError) as raised:
            self.run_command("RES", "-k", "no_such_test", returncode=NOTHING_RAN)
        self.assertEqual(raised.exception.returncode, NOTHING_RAN)
        self.assertIn("🧡 🍽️ RES — Ресторант: не е пусната нито една проба", str(raised.exception))
        self.assertNotIn("пробите минаха", self.out)

    def test_the_runner_refuses_a_run_without_tests(self):
        self.assertIs(import_string(RUNNER), Runner)
        runner = Runner(enable_faulthandler=False)

        def result(tests_run, failures=()):
            return SimpleNamespace(
                testsRun=tests_run, failures=list(failures), errors=[], unexpectedSuccesses=[]
            )

        self.assertEqual(runner.suite_result(None, result(3)), 0)
        self.assertEqual(runner.suite_result(None, result(3, failures=["x"])), 1)
        # Файл с проби, който не може да се прочете, е грешка, а не „нищо не е пуснато“.
        self.assertEqual(runner.suite_result(None, result(0, failures=["x"])), 1)
        with self.assertRaises(SystemExit) as stopped:
            runner.suite_result(None, result(0))
        self.assertEqual(stopped.exception.code, NOTHING_RAN)

    def test_the_tests_write_with_the_same_letters_as_the_command(self):
        # Пренасочен изход на Windows: командата минава на UTF-8 и казва
        # същото на процеса с пробите — иначе неговите съобщения на български
        # (например за нарушена граница) излизат неразбираеми.
        raw, stream = cp1251_pipe()
        with no_encoding_asked():
            self.run_command("RES", stdout=stream)
        self.started()
        self.assertEqual(self.run.call_args.kwargs["env"]["PYTHONIOENCODING"], "utf-8")
        self.assertEqual(self.run.call_args.kwargs["env"]["PATH"], os.environ["PATH"])
        stream.flush()
        self.assertIn("🧡 🍽️ RES — Ресторант: пробите минаха.", raw.getvalue().decode("utf-8"))

        # Изход, който не се пренастройва: средата на пробите не се пипа.
        self.run_command("RES")
        self.assertIsNone(self.run.call_args.kwargs["env"])


class RealRunTests(SimpleTestCase):
    """Едно истинско пускане на командата — от край до край, без нищо измислено."""

    def test_filter_that_matches_nothing_ends_with_an_error_in_readable_bulgarian(self):
        env = {
            name: value
            for name, value in os.environ.items()
            if name not in ("PYTHONIOENCODING", "PYTHONUTF8")
        }
        finished = subprocess.run(
            [sys.executable, str(BACKEND / "manage.py"), "test_module", "res"]
            + ["-k", "no_such_test_zzz"],
            cwd=BACKEND,
            env=env,
            capture_output=True,
            check=False,
        )
        # Пренасоченият изход е UTF-8 и на Windows — иначе тук ще спре.
        out, err = finished.stdout.decode("utf-8"), finished.stderr.decode("utf-8")
        self.assertEqual(finished.returncode, NOTHING_RAN, out + err)
        self.assertIn("🧡 🍽️ RES — Ресторант: пускам пробите на apps.venues", out)
        self.assertNotIn("пробите минаха", out)
        self.assertIn("CommandError: 🧡 🍽️ RES — Ресторант: не е пусната нито една проба", err)
