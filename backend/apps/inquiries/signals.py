"""Какво помни запитването, когато задачата му бъде изтрита: скритото остава скрито."""

from django.db.models.signals import pre_delete
from django.dispatch import receiver

from apps.budget.services import private_of_task
from apps.weddings.models import Task

from .models import Inquiry


@receiver(pre_delete, sender=Task, dispatch_uid="inquiries_keep_hidden")
def keep_hidden(sender, instance, **kwargs):
    # Преди изтриването: запитванията още сочат към задачата.
    private_of = private_of_task(instance)
    if private_of:
        Inquiry.objects.filter(task=instance).update(private_of=private_of)
