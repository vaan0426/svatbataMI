"""Какво приемат и какво показват адресите на запитванията.

Двете страни имат отделни изгледи на един и същ получател. Този на фирмата
носи само нейното: нито номера на запитването, нито задачата, имената, имейла
или телефона на двойката, нито каквото и да е за другите фирми.
"""

import json

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.core.serializers import LARGEST_ID
from apps.deals.models import DealStage
from apps.deals.services import stopped_by_cancel
from apps.directory.models import Business, City, ServiceCategory
from apps.weddings.privacy import filter_visible

from .models import (
    Inquiry,
    InquiryRecipient,
    Message,
    Offer,
    OfferStatus,
    RecipientStatus,
    Side,
)
from .services import today_of

TEXT_MAX_LENGTH = 4000
NOTE_MAX_LENGTH = 2000
# Колко знака побират особените отговори по вид фирма, записани като JSON.
DETAILS_MAX_LENGTH = 4000
# Горна граница на самата заявка; истинската е числото в core.Setting.
LARGEST_LIST = 100


def check_details(value) -> None:
    """Обект с разумен размер, който базата може да запише."""
    if not isinstance(value, dict):
        raise serializers.ValidationError(_("Send an object with names and answers."))
    try:
        text = json.dumps(value, ensure_ascii=False, allow_nan=False)
        text.encode("utf-8")
    except (ValueError, RecursionError):
        # UnicodeEncodeError (половин знак) също е ValueError.
        raise serializers.ValidationError(_("These answers cannot be saved.")) from None
    # PostgreSQL не приема нулевия знак в JSON.
    if "\\u0000" in text:
        raise serializers.ValidationError(_("These answers cannot be saved."))
    if len(text) > DETAILS_MAX_LENGTH:
        raise serializers.ValidationError(_("These answers are too long."))


# --- Какво се приема ----------------------------------------------------------------


class NewInquirySerializer(serializers.Serializer):
    """Ново запитване. Кои фирми може да го получат, решава services.send_inquiry."""

    category = serializers.ChoiceField(choices=ServiceCategory.choices)
    message = serializers.CharField(max_length=TEXT_MAX_LENGTH)
    businesses = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=LARGEST_ID),
        allow_empty=False,
        max_length=LARGEST_LIST,
    )
    # Без тях се взимат датата и броят гости от сватбата.
    event_date = serializers.DateField(required=False, allow_null=True)
    guests_count = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=100_000
    )
    task = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=LARGEST_ID
    )
    details = serializers.JSONField(required=False)

    def validate_details(self, value):
        check_details(value)
        return value

    def validate_task(self, value):
        """Задачата е от тази сватба и човекът я вижда.

        Чужда, несъществуваща и скрита от него звучат еднакво.
        """
        if value is None:
            return None
        tasks = filter_visible(self.context["user"], self.context["wedding"].tasks.all())
        task = tasks.filter(pk=value).first()
        if task is None:
            raise serializers.ValidationError(_("There is no such task in your wedding."))
        return task


class NewMessageSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=TEXT_MAX_LENGTH)


class OfferDraftSerializer(serializers.ModelSerializer):
    """Черновата на фирмата: всяко поле може да липсва до изпращането.

    Състоянието, валутата и датите на пращане и отговор не се приемат.
    """

    class Meta:
        model = Offer
        fields = [
            "included",
            "final_price",
            "deposit_amount",
            "performance_date",
            "valid_until",
            "withdrawal_note",
            "message",
        ]
        extra_kwargs = {
            "included": {"max_length": TEXT_MAX_LENGTH},
            "withdrawal_note": {"max_length": NOTE_MAX_LENGTH},
            "message": {"max_length": TEXT_MAX_LENGTH},
        }


# --- Какво се показва ---------------------------------------------------------------


class OfferSerializer(serializers.ModelSerializer):
    is_expired = serializers.SerializerMethodField()

    class Meta:
        model = Offer
        fields = [
            "id",
            "status",
            "included",
            "final_price",
            "deposit_amount",
            "currency",
            "performance_date",
            "valid_until",
            "withdrawal_note",
            "message",
            "sent_at",
            "decided_at",
            "is_expired",
        ]

    def get_is_expired(self, offer) -> bool:
        """Чака отговор, а срокът ѝ е минал."""
        return (
            offer.status == OfferStatus.SENT
            and offer.valid_until is not None
            and offer.valid_until < self.context["today"]
        )


class CoupleOfferSerializer(OfferSerializer):
    """An offer that has reached the couple, with whether a cancelled deal stops it."""

    deal_over = serializers.SerializerMethodField()

    class Meta(OfferSerializer.Meta):
        fields = [*OfferSerializer.Meta.fields, "deal_over"]

    def get_deal_over(self, offer) -> bool:
        """Only a waiting offer can be stopped, and only by a deal this person sees."""
        waiting = offer.status == OfferStatus.SENT and not self.get_is_expired(offer)
        return waiting and stopped_by_cancel(offer, self.context["request"].user)


class MessageSerializer(serializers.ModelSerializer):
    """Репликата без името и профила на писалия: само от чия страна е."""

    class Meta:
        model = Message
        fields = ["id", "side", "text", "created_at"]


class BusinessNameSerializer(serializers.ModelSerializer):
    class Meta:
        model = Business
        fields = ["id", "name"]


class DealStateSerializer(serializers.ModelSerializer):
    """What became of the deal made in a conversation, in the same words for both sides.

    Needs the annotations of views.with_deal, which decides whose deals count.
    """

    deal_cancelled = serializers.SerializerMethodField()
    deal_replaced = serializers.SerializerMethodField()

    def get_deal_cancelled(self, recipient) -> bool:
        """Отменена ли е сделката от този разговор: тогава тук нова оферта не се прави."""
        return recipient.deal_stage == DealStage.CANCELLED

    def get_deal_replaced(self, recipient) -> bool:
        """Whether an offer from another conversation is now in force in that deal."""
        return recipient.made_deal is not None and recipient.deal_recipient != recipient.pk


class RecipientSummarySerializer(DealStateSerializer):
    """Една фирма по запитването — за списъка на двойката."""

    business = BusinessNameSerializer()
    offer_declined = serializers.SerializerMethodField()

    class Meta:
        model = InquiryRecipient
        fields = [
            "id",
            "business",
            "status",
            "first_reply_at",
            "created_at",
            "deal_cancelled",
            "deal_replaced",
            "offer_declined",
        ]

    def get_offer_declined(self, recipient) -> bool:
        """Дали най-новата стигнала до двойката оферта е отказана от нея.

        Иска `last_offer_status` от заявката (views.CoupleInquiryViewSet).
        """
        return recipient.last_offer_status == OfferStatus.DECLINED


class RecipientSerializer(RecipientSummarySerializer):
    """Фирмата с разговора и офертите ѝ. Черновите не стигат до двойката."""

    messages = MessageSerializer(many=True)
    offers = serializers.SerializerMethodField()

    class Meta(RecipientSummarySerializer.Meta):
        fields = [*RecipientSummarySerializer.Meta.fields, "messages", "offers"]

    def get_offers(self, recipient):
        seen = [offer for offer in recipient.offers.all() if offer.sent_at is not None]
        return CoupleOfferSerializer(seen, many=True, context=self.context).data


class InquiryListSerializer(serializers.ModelSerializer):
    recipients = RecipientSummarySerializer(many=True)
    # Който не вижда задачата, не стига и до запитването (visibility.py).
    task = serializers.IntegerField(source="task_id", read_only=True)
    task_title = serializers.CharField(source="task.title", read_only=True, default=None)

    class Meta:
        model = Inquiry
        fields = [
            "id",
            "category",
            "message",
            "event_date",
            "guests_count",
            "task",
            "task_title",
            "details",
            "is_open",
            "created_at",
            "recipients",
        ]


class InquiryDetailSerializer(InquiryListSerializer):
    recipients = RecipientSerializer(many=True)

    def to_representation(self, instance):
        self.context["today"] = today_of(instance.wedding)
        return super().to_representation(instance)


class CityNameSerializer(serializers.ModelSerializer):
    class Meta:
        model = City
        fields = ["slug", "name"]


class ReceivedInquirySerializer(serializers.ModelSerializer):
    """Запитването, както го вижда получилата го фирма."""

    city = CityNameSerializer(source="wedding.city", allow_null=True)

    class Meta:
        model = Inquiry
        fields = ["category", "message", "event_date", "guests_count", "city", "details"]


class FirmRecipientSerializer(DealStateSerializer):
    """Ред в списъка на фирмата. `id` е на получателя — нейния ред.

    Иска `last_side` от заявката (views.FirmInquiryViewSet).
    """

    inquiry = ReceivedInquirySerializer()
    awaits_reply = serializers.SerializerMethodField()

    class Meta:
        model = InquiryRecipient
        fields = [
            "id",
            "status",
            "created_at",
            "first_reply_at",
            "inquiry",
            "awaits_reply",
            "deal_cancelled",
            "deal_replaced",
        ]

    def get_awaits_reply(self, recipient) -> bool:
        """Чака ли фирмата: още без отговор или двойката е писала последна."""
        if recipient.status in (RecipientStatus.DECLINED, RecipientStatus.CLOSED):
            return False
        unanswered = recipient.status in (RecipientStatus.NEW, RecipientStatus.SEEN)
        return unanswered or recipient.last_side == Side.COUPLE


class FirmRecipientDetailSerializer(FirmRecipientSerializer):
    """С разговора и всичките оферти на фирмата, и черновите."""

    messages = MessageSerializer(many=True)
    offers = serializers.SerializerMethodField()
    # The deal from this conversation: the one of its latest version.
    deal = serializers.IntegerField(source="made_deal", read_only=True)

    class Meta(FirmRecipientSerializer.Meta):
        fields = [*FirmRecipientSerializer.Meta.fields, "messages", "offers", "deal"]

    def get_offers(self, recipient):
        context = {**self.context, "today": today_of(recipient.inquiry.wedding)}
        return OfferSerializer(recipient.offers.all(), many=True, context=context).data
