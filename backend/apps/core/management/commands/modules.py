"""Показва картата на модулите: съкращение, име, части и кой модул кого ползва.

    python manage.py modules

Всичко идва от backend/config/modules.py — там се и променя. Описанието за
хора е в MODULES.md в корена на проекта.

Изходът е направо на български, а не през gettext: командата е за собственика
и за екипа, а съкращенията и имената на модулите са част от уговорката как се
работи. Помощният текст (--help) е на английски, както при другите команди.
"""

import os

from django.core.management.base import BaseCommand

from config import modules

APPS_FOLDER = "backend/"


def keep_readable(stream) -> bool:
    """Кирилицата трябва да се чете и не бива да събори командата.

    В прозореца на конзолата буквите излизат както трябва. Когато обаче
    изходът се пренасочва към файл или друга програма, Python на Windows пише
    с буквите на системата (cp1251): програмите, които очакват UTF-8, показват
    неразбираем текст, а буква, която я няма там („ѝ“), става „?“. Затова
    пренасоченият изход минава на UTF-8 — освен ако с PYTHONIOENCODING е
    поискано друго.

    Връща True, когато потокът е минал на UTF-8.
    """
    reconfigure = getattr(stream, "reconfigure", None)
    if not callable(reconfigure):
        return False
    if stream.isatty() or os.environ.get("PYTHONIOENCODING"):
        reconfigure(errors="replace")
        return False
    reconfigure(encoding="utf-8", errors="replace")
    return True


def folder_of(app: str) -> str:
    """„apps.core“ -> „backend/apps/core“ — както се вижда в папките."""
    return APPS_FOLDER + app.replace(".", "/")


class Command(BaseCommand):
    help = "Prints the map of the modules: code, name, apps and what each module depends on."

    def handle(self, *args, **options):
        keep_readable(self.stdout)
        registry = modules.MODULES
        write = self.stdout.write

        write(f"Модули на svatbataMI: {len(registry)}.")
        write(f"С код днес: {', '.join(modules.codes_with_code(registry))}.")
        for module in registry.values():
            write("")
            write(module.banner)  # знак, съкращение и име
            today = ", ".join([*map(folder_of, module.apps), *module.folders]) or "още няма"
            write(f"    код днес: {today}")
            planned = ", ".join(folder_of(app) for app in module.planned_apps)
            if not planned and not module.has_code:
                # Бележката казва къде ще бъде кодът; щом го има, това е в „код днес“.
                planned = module.note
            if planned:
                write(f"    предстои: {planned}")
            if not module.depends_on:
                write("    ползва:   никой друг модул")
            elif not module.has_code:
                # Без код няма какво да се обяснява: важи общото правило.
                allowed = ", ".join(module.depends_on)
                write(f"    ще ползва: {allowed} — общото правило за модул, който още няма код")
            else:
                for code, reason in module.depends_on.items():
                    write(f"    ползва:   {code} ({registry[code].name}) — {reason}")
