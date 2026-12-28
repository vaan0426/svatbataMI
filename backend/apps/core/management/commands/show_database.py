"""Казва с една дума коя база ползва сървърът.

    python manage.py show_database

Пуска се при всяко качване (build.sh), преди миграциите — за да се вижда в
дневника на Render дали връзката към Neon (DATABASE_URL) е хваната. Без нея
сървърът тръгва с малък файл на място (SQLite), който се губи при всяко
рестартиране: регистрациите не се пазят, а отвън всичко изглежда наред.

Показва само вида на базата. Адресът и паролата не се показват.
"""

from django.core.management.base import BaseCommand
from django.db import connection
from django.utils.translation import gettext as _


class Command(BaseCommand):
    help = "Says which kind of database the server uses (never the address or the password)."

    def handle(self, *args, **options):
        if connection.vendor == "postgresql":
            self.stdout.write(
                _("Database: PostgreSQL (DATABASE_URL is set). What is written is kept.")
            )
        elif connection.vendor == "sqlite":
            self.stdout.write(
                _(
                    "Database: a temporary file (SQLite), because DATABASE_URL is not set. "
                    "Nothing written here is kept after a restart."
                )
            )
        else:
            self.stdout.write(_("Database: %(kind)s.") % {"kind": connection.vendor})
