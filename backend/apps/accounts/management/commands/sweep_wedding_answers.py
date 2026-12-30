"""Трие само отговорите за сватба, чакали по-дълго от срока. Профили не се трият.

    python manage.py sweep_wedding_answers

Пуска се при всяко качване (build.sh): на тих сайт иначе нищо не ги трие.
"""

from django.core.management.base import BaseCommand

from apps.accounts import answers


class Command(BaseCommand):
    help = "Deletes the wedding answers that waited too long (no account is deleted)."

    def handle(self, *args, **options):
        self.stdout.write(f"Old wedding answers deleted: {answers.sweep()}")
