"""Запитвания от младоженците, оферти от фирмите и разговорът между тях."""

from django.conf import settings
from django.db import models
from django.db.models import Exists, F, OuterRef
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStamped, default_currency, money_field, validate_currency
from apps.directory.models import Business, ServiceCategory
from apps.weddings.models import Wedding


class InquiryQuerySet(models.QuerySet):
    def unanswered(self):
        """Отворени запитвания без нито една оферта и без реплика от фирма."""
        offers = Offer.objects.filter(inquiry=OuterRef("pk"))
        replies = Message.objects.filter(inquiry=OuterRef("pk"), sender=F("business__owner"))
        return self.filter(~Exists(offers), ~Exists(replies), is_open=True)


class Inquiry(TimeStamped):
    """Едно запитване, пратено до няколко фирми наведнъж."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="inquiries")
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    message = models.TextField()
    # Датата и броят гости към момента на запитването — офертата важи за тях.
    event_date = models.DateField(null=True, blank=True)
    guests_count = models.PositiveIntegerField(null=True, blank=True)
    businesses = models.ManyToManyField(Business, related_name="inquiries")
    is_open = models.BooleanField(default=True)

    objects = InquiryQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "inquiries"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.wedding}: {self.get_category_display()}"


class OfferStatus(models.TextChoices):
    SENT = "sent", _("Sent")
    ACCEPTED = "accepted", _("Accepted")
    DECLINED = "declined", _("Declined")
    WITHDRAWN = "withdrawn", _("Withdrawn")


class Offer(TimeStamped):
    inquiry = models.ForeignKey(Inquiry, on_delete=models.CASCADE, related_name="offers")
    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="offers")
    price = money_field()
    currency = models.CharField(
        max_length=3, validators=[validate_currency], default=default_currency
    )
    message = models.TextField(blank=True)
    valid_until = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=OfferStatus.choices, default=OfferStatus.SENT)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.business}: {self.price} {self.currency}"


class Message(TimeStamped):
    """Реплика в разговора между двойката и една фирма по дадено запитване."""

    inquiry = models.ForeignKey(Inquiry, on_delete=models.CASCADE, related_name="messages")
    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_messages"
    )
    text = models.TextField()

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.sender}: {self.text[:40]}"
