"""Запомнените числа се забравят при всяка промяна в core.Setting."""

from django.db import transaction
from django.db.models.signals import post_delete, post_migrate, post_save
from django.dispatch import receiver

from .models import Setting
from .services import clear_settings_cache


@receiver([post_save, post_delete], sender=Setting)
def forget_settings_on_change(sender, **kwargs):
    # Веднага — за да види промяната този, който я прави; и още веднъж след
    # края на операцията — за да не остане старо число, прочетено междувременно.
    clear_settings_cache()
    transaction.on_commit(clear_settings_cache)


@receiver(post_migrate)
def forget_settings_after_migrate(sender, **kwargs):
    # Миграциите зареждат и сменят числа, без да минават през горното.
    if sender.name == "apps.core":
        clear_settings_cache()
