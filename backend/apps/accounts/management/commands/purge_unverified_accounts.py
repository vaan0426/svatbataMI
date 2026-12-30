"""Трие профилите, чийто имейл не е потвърден в срок.

    python manage.py purge_unverified_accounts            # трие
    python manage.py purge_unverified_accounts --dry-run  # само брои

Срокът в дни е числото unverified_account_delete_days в таблото (Core →
Settings); 0 или липсващо число значи „не трий нищо“. Никога не се трият:
- хората от екипа (достъп до таблото или главен администратор);
- профил, на който вече е записана сватба или фирма — за него решава човек.

Командата още не е вързана към часовник: пуска се на ръка, докато дойде
нощната задача.
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db.models import ProtectedError
from django.utils import timezone
from django.utils.translation import gettext as _

from apps.accounts import answers
from apps.accounts.models import User
from apps.core.services import get_setting

SETTING = "unverified_account_delete_days"


class Command(BaseCommand):
    help = "Deletes the accounts whose e-mail was not confirmed in time (never staff accounts)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true", help="Only count the accounts; delete nothing."
        )

    def handle_answers(self, dry_run):
        """Отговорите за сватба, чакали по-дълго от срока, се трият винаги."""
        count = answers.sweep(dry_run=dry_run)
        if not count:
            return
        message = (
            _("Would delete the wedding answers of %(count)d accounts older than %(days)d days")
            if dry_run
            else _("Deleted the wedding answers of %(count)d accounts older than %(days)d days")
        )
        self.stdout.write(message % {"count": count, "days": answers.keep_days()})

    def handle(self, *args, dry_run=False, **options):
        self.handle_answers(dry_run)
        days = get_setting(SETTING)
        if not days:
            self.stdout.write(
                _("Nothing is deleted: the number %(key)s is missing or 0.") % {"key": SETTING}
            )
            return

        overdue = User.objects.filter(
            email_verified_at__isnull=True,
            is_staff=False,
            is_superuser=False,
            date_joined__lt=timezone.now() - timedelta(days=days),
        )
        owning_nothing = overdue.filter(weddings__isnull=True, businesses__isnull=True)
        kept = overdue.count() - owning_nothing.count()

        deleted = 0
        for user in owning_nothing:
            if not dry_run:
                try:
                    user.delete()
                except ProtectedError:
                    # Нещо друго още сочи към профила и не му дава да си отиде.
                    kept += 1
                    continue
            deleted += 1

        message = (
            _("Would delete %(deleted)d unverified accounts older than %(days)d days")
            if dry_run
            else _("Deleted %(deleted)d unverified accounts older than %(days)d days")
        )
        self.stdout.write(message % {"deleted": deleted, "days": days})
        if kept:
            self.stdout.write(
                _("Kept %(kept)d overdue accounts that something still belongs to.")
                % {"kept": kept}
            )
