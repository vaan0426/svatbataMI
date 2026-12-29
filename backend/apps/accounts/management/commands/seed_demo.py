"""Пробните данни: примерни фирми и пробна двойка с подготовката ѝ (виж apps/accounts/demo.py).

    python manage.py seed_demo               # прави ги или ги връща както са описани
    python manage.py seed_demo --remove      # трие точно тях и нищо друго
    python manage.py seed_demo --if-enabled  # при изключено DEMO_DATA — тихо не прави нищо
    python manage.py seed_demo --sync        # данните стават каквото казва DEMO_DATA

Командата отказва, когато пробните данни са изключени (DEMO_DATA), освен ако
е дадено --force. „--if-enabled“ е за компютъра (scripts/start-site.ps1): там
изключено DEMO_DATA не е грешка.

„--sync“ е за build.sh: при включено DEMO_DATA прави пробните данни (както
без нищо), при изключено ги трие (както „--remove“). Така изключването на
DEMO_DATA в Render маха примерните фирми от търсачката при следващото
качване — без команда на ръка.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils.translation import gettext as _
from django.utils.translation import ngettext

from apps.accounts import demo


class Command(BaseCommand):
    help = "Creates the demo businesses and the demo couple, or removes them (--remove)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--remove", action="store_true", help="Delete the demo data and nothing else."
        )
        parser.add_argument(
            "--force", action="store_true", help="Run even when DEMO_DATA is switched off."
        )
        parser.add_argument(
            "--if-enabled",
            action="store_true",
            help="When DEMO_DATA is switched off, do nothing and do not fail.",
        )
        parser.add_argument(
            "--sync",
            action="store_true",
            help=(
                "Bring the data in line with DEMO_DATA: create the demo data when it is on, "
                "remove it when it is off (for build.sh)."
            ),
        )

    def handle(
        self, *args, remove=False, force=False, if_enabled=False, sync=False, **options
    ):
        if sync:
            if remove or force or if_enabled:
                raise CommandError(_("--sync cannot be combined with other options."))
            remove = not settings.DEMO_DATA
            if remove:
                self.stdout.write(
                    _("Demo data is switched off (DEMO_DATA): removing the demo data.")
                )
        elif not settings.DEMO_DATA and not force:
            if if_enabled:
                self.stdout.write(_("Demo data is switched off (DEMO_DATA): nothing to do."))
                return
            raise CommandError(
                _("Demo data is switched off (DEMO_DATA). Add --force to run anyway.")
            )
        try:
            if remove:
                self._report_removed(demo.remove())
            else:
                self._report_seeded(demo.seed())
        except demo.DemoError as error:
            raise CommandError(str(error)) from error

    def _report_seeded(self, report: demo.SeedReport) -> None:
        firms, accounts = report.firms, report.accounts
        self.stdout.write(
            _(
                "Demo businesses: %(created)d created, %(updated)d brought back to the "
                "description, %(unchanged)d unchanged, %(removed)d old ones removed."
            )
            % vars(firms)
        )
        self.stdout.write(
            _(
                "Demo accounts: %(created)d created, %(updated)d brought back to the "
                "description, %(unchanged)d unchanged."
            )
            % vars(accounts)
        )
        if report.wedding_created:
            self.stdout.write(_("Demo wedding: created."))
        elif report.wedding_moved:
            self.stdout.write(_("Demo wedding: its date was moved ahead again."))
        else:
            self.stdout.write(_("Demo wedding: the couple already has a wedding; left as it is."))
        if report.planning_made:
            self.stdout.write(
                _("Demo wedding: its tasks, programme, inquiries, offers and deals were made.")
            )
        if report.planning_skipped:
            self.stderr.write(
                _("Some demo inquiries were not sent (a limit or a hidden firm): %(tasks)s")
                % {"tasks": ", ".join(report.planning_skipped)}
            )
        if report.skipped_cities:
            self.stderr.write(
                _("These cities are missing, their demo businesses were skipped: %(cities)s")
                % {"cities": ", ".join(report.skipped_cities)}
            )

    def _report_removed(self, report: demo.RemoveReport) -> None:
        self.stdout.write(
            _(
                "Removed: %(firms)d demo businesses, %(accounts)d demo accounts, "
                "%(weddings)d demo weddings."
            )
            % {"firms": report.firms, "accounts": report.accounts, "weddings": report.weddings}
        )
        if report.kept_hidden:
            self.stderr.write(
                ngettext(
                    "%(count)d demo business has a deal, so it was not deleted: "
                    "it is kept, hidden from the site.",
                    "%(count)d demo businesses have deals, so they were not deleted: "
                    "they are kept, hidden from the site.",
                    report.kept_hidden,
                )
                % {"count": report.kept_hidden}
            )
        for kept, email in (
            (report.kept_firms_account, demo.DEMO_FIRMS_EMAIL),
            (report.kept_venue_account, demo.DEMO_VENUE_EMAIL),
        ):
            if kept:
                self.stderr.write(
                    _(
                        "The account %(email)s was kept: it has businesses that are not demo ones."
                    )
                    % {"email": email}
                )
