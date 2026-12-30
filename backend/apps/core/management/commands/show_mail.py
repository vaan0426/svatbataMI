"""Казва дали сървърът може да праща писма и кое от нужното липсва.

    python manage.py show_mail

Пуска се при всяко качване (build.sh) — за да се вижда в дневника на Render
защо регистрацията не може да се довърши: без писмо за потвърждение няма
профил, а отвън всичко изглежда наред.

Показва само ИМЕНАТА на настройките и дали са попълнени. Стойностите — входът,
ключът и адресът на подателя — не се показват никъде.
"""

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils.translation import gettext as _

from apps.core import mail

# Нужното за пращане през пощенската услуга (виж mail.can_send).
NEEDED = ("EMAIL_HOST", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD")


class Command(BaseCommand):
    help = "Says whether the server can send letters and which setting is missing (never the values)."

    def handle(self, *args, **options):
        if settings.EMAIL_BACKEND != mail.SMTP_BACKEND:
            self.stdout.write(
                _("Mail: this server does not send through a mail service (%(backend)s).")
                % {"backend": settings.EMAIL_BACKEND.rpartition(".")[2]}
            )
            return
        for name in NEEDED:
            filled = bool((getattr(settings, name, "") or "").strip())
            self.stdout.write(
                (_("Mail: %(name)s is set.") if filled else _("Mail: %(name)s is MISSING."))
                % {"name": name}
            )
        if mail.has_real_sender():
            self.stdout.write(_("Mail: DEFAULT_FROM_EMAIL is a real address."))
        else:
            self.stdout.write(
                _(
                    "Mail: DEFAULT_FROM_EMAIL is MISSING or is not an e-mail address "
                    "(it must look like name@domain.com)."
                )
            )
        if mail.can_send():
            self.stdout.write(_("Mail: letters are ON."))
        else:
            self.stdout.write(
                _("Mail: letters are OFF - a registration cannot be finished until the above is filled in.")
            )
