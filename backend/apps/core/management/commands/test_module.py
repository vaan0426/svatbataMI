"""Пуска пробите само на един модул.

    python manage.py test_module RES              # пробите на модул „Ресторант“
    python manage.py test_module mg               # малки и главни букви са едно и също
    python manage.py test_module BE -v 2 --failfast
    python manage.py test_module RES -k hall      # само пробите с „hall“ в името

Всичко след съкращението се предава без промяна на „manage.py test“. Кои
части са на модула, пише в backend/config/modules.py. За модул, който още
няма код, командата казва това и завършва успешно.

Заедно с пробите на модула винаги тръгват и проверките на границите между
модулите (apps/core/tests_modules.py): модул, който ползва чужд код без това
да е записано, не минава и в своето пускане, а не само в пълното.

Пусканото се стеснява с „-k“. Име на проба, добавено след съкращението, не
стеснява нищо: частите на модула се пускат винаги целите. Ако не е пусната
нито една проба, командата не казва „минаха“, а спира с грешка.

Пробите тръгват в отделен процес с „manage.py test“. Настройките познават
пробите по думата „test“ на командния ред (TESTING в config/settings.py) и
така модулът се проверява при същите условия, както при пълното пускане.

Първият и последният ред на екрана са със знака и съкращението на модула
(например „🧡 🍽️ RES — Ресторант“). Знакът не бива да събаря конзола, която не
може да го покаже: изходът се пише със замяна на буквите, които я няма.

Изходът е направо на български — виж бележката в командата „modules“.
"""

import argparse
import os
import subprocess
import sys
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.test.runner import DiscoverRunner

from config import modules

from .modules import keep_readable

# Проверките на границите между модулите. Те са в apps.core (модул BE) и
# тръгват с пробите на всеки модул.
BOUNDARY_APP = "apps.core"
BOUNDARY_TESTS = "apps.core.tests_modules"

# С това число завършва пускане, в което не е тръгнала нито една проба —
# както при unittest и pytest.
NOTHING_RAN = 5

RUNNER = f"{__name__}.Runner"


class Runner(DiscoverRunner):
    """Обикновеното пускане на пробите, само че „нито една проба“ не е успех.

    „manage.py test“ завършва успешно и когато не е пуснал нищо — например при
    „-k“ с име, което не съвпада с нито една проба.
    """

    def suite_result(self, suite, result, **kwargs):
        failures = super().suite_result(suite, result, **kwargs)
        if not failures and result.testsRun == 0:
            # Това е последната стъпка на пускането: пробната база вече е разчистена.
            sys.exit(NOTHING_RAN)
        return failures


class Command(BaseCommand):
    help = "Runs the tests of one module only: test_module RES [extra arguments for test]."

    def add_arguments(self, parser):
        parser.add_argument("code", help=f"Module code: {', '.join(modules.all_codes())}.")
        parser.add_argument(
            "test_args",
            nargs=argparse.REMAINDER,
            help="Everything after the code is passed unchanged to 'manage.py test'.",
        )

    def handle(self, *args, code, test_args=(), **options):
        to_utf8 = [keep_readable(stream) for stream in (self.stdout, self.stderr)]
        registry = modules.MODULES
        module = modules.find(code, registry)
        if module is None:
            raise CommandError(modules.unknown_code(code, registry))
        # Знакът, съкращението и името: първото и последното на екрана назовават модула.
        title = module.banner
        self.stdout.write(title)
        if not module.has_code:
            self.stdout.write(f"{title} още няма код — няма проби за пускане.")
            return
        if not module.apps:
            self.stdout.write(
                f"{title}: кодът му не е в backend/apps — оттук няма проби за пускане."
            )
            return

        labels = list(module.apps)
        if BOUNDARY_APP not in labels:
            labels.append(BOUNDARY_TESTS)
        self.stdout.write(
            f"{title}: пускам пробите на {', '.join(module.apps)} "
            f"и проверките на границите между модулите."
        )
        self.stdout.flush()
        backend = Path(settings.BASE_DIR)
        command = [
            sys.executable,
            str(backend / "manage.py"),
            "test",
            f"--testrunner={RUNNER}",
            *labels,
            *test_args,
        ]
        # Пробите пишат със същите букви като тази команда.
        env = {**os.environ, "PYTHONIOENCODING": "utf-8"} if any(to_utf8) else None
        finished = subprocess.run(command, cwd=backend, env=env, check=False)
        if finished.returncode == NOTHING_RAN:
            raise CommandError(
                f"{title}: не е пусната нито една проба — нищо не е проверено.",
                returncode=NOTHING_RAN,
            )
        if finished.returncode != 0:
            raise CommandError(f"{title}: пробите не минаха.", returncode=finished.returncode)
        self.stdout.write(f"{title}: пробите минаха.")
