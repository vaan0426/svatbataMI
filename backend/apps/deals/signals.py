"""Какво помни сделката, когато нейна задача или оферта бъде изтрита.

Скритото остава скрито, а останалият в сметката ред с цената не се удвоява.
"""

from django.db.models import F
from django.db.models.signals import pre_delete
from django.dispatch import receiver

from apps.budget.services import private_of_task
from apps.inquiries.models import InquiryRecipient, Offer
from apps.weddings.models import Task

from .models import Deal, DealVersion
from .tracks import track_of


@receiver(pre_delete, sender=Task, dispatch_uid="deals_keep_hidden")
def keep_hidden(sender, instance, **kwargs):
    # Преди изтриването: запитванията и редът в сметката още сочат към задачата.
    private_of = private_of_task(instance)
    if private_of:
        Deal.objects.filter(versions__offer__recipient__inquiry__task=instance).update(
            private_of=private_of
        )


@receiver(pre_delete, sender=Offer, dispatch_uid="deals_keep_hidden_without_offer")
def keep_hidden_without_the_offer(sender, instance, **kwargs):
    # Офертата е единственият път от сделката към задачата. Идва се дотук и когато
    # от таблото е изтрит получателят или цялото запитване. Сделката остава скрита
    # и ако задачата, която още стои, после стане обща: няма вече кой да ѝ каже.
    private_of = track_of(instance.recipient.inquiry)
    if private_of:
        Deal.objects.filter(versions__offer=instance).update(private_of=private_of)


@receiver(pre_delete, sender=InquiryRecipient, dispatch_uid="deals_keep_hidden_without_recipient")
def keep_hidden_without_the_conversation(sender, instance, **kwargs):
    # When the offer was deleted earlier, only the conversation the deal points to says
    # that it is hidden (visibility.py).
    private_of = track_of(instance.inquiry)
    if private_of:
        Deal.objects.filter(recipient=instance).update(private_of=private_of)


@receiver(pre_delete, sender=Task, dispatch_uid="deals_remember_price_row")
def remember_price_row(sender, instance, **kwargs):
    # Редът държи цената на последната приета оферта по задачата; друга сделка със
    # същата фирма, минала по-рано през нея, вече не е в него.
    # Фирмата се сравнява в базата: подаденият обект може да е отпреди „уговорено“.
    last = (
        DealVersion.objects.filter(
            offer__recipient__inquiry__task=instance,
            offer__recipient__inquiry__task__business=F("deal__business"),
            offer__recipient__inquiry__task__budget_line__agreed__gt=0,
        )
        .order_by("-id")
        .first()
    )
    if last:
        Deal.objects.filter(pk=last.deal_id).update(price_row_left=True)
