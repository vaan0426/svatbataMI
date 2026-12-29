"""Какво показват и приемат адресите на сделките.

Двойката и фирмата виждат един и същ заключен текст. Фирмата получава за
сватбата само датата и града, които ѝ е дало запитването — без номера на
сватбата, задача, имена, имейл или телефон.
"""

from decimal import Decimal

from django.conf import settings
from django.utils import timezone
from django.utils.translation import gettext as _
from rest_framework import serializers

from apps.core.services import country_time_zone
from apps.inquiries.serializers import BusinessNameSerializer, CityNameSerializer

from .models import Deal, DealPayment, DealStage, DealVersion, Instalment
from .totals import CENT, current_instalments, left_of, marked_on, versions_of
from .tracks import loaded_inquiries, tracks_of

REASON_MAX_LENGTH = 2000


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=REASON_MAX_LENGTH)


class MarkInputSerializer(serializers.Serializer):
    """Какво казва страната, която отбелязва сума; валутата е тази на вноската.

    Иска сделката в `context["deal"]`: по нея се знае кой ден е днес.
    """

    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=CENT)
    moved_on = serializers.DateField()
    note = serializers.CharField(
        max_length=DealPayment._meta.get_field("note").max_length,
        required=False,
        allow_blank=True,
    )

    def validate_moved_on(self, value):
        # „Днес“ е по часовника на държавата на сватбата, не по UTC на сървъра.
        wedding = self.context["deal"].wedding
        country = wedding.country if wedding else settings.DEFAULT_COUNTRY
        if value > timezone.now().astimezone(country_time_zone(country)).date():
            raise serializers.ValidationError(_("This day has not come yet."))
        return value


class MarkSerializer(serializers.ModelSerializer):
    """Една отметка. Кой човек я е направил не се казва — само коя страна и кога."""

    state = serializers.SerializerMethodField()
    state_label = serializers.SerializerMethodField()

    class Meta:
        model = DealPayment
        fields = [
            "id",
            "amount",
            "currency",
            "moved_on",
            "note",
            "state",
            "state_label",
            "couple_marked_at",
            "firm_marked_at",
        ]

    def get_state(self, mark) -> str:
        return "both_sides" if mark.by_both_sides else "one_side"

    def get_state_label(self, mark) -> str:
        return _("Marked by both sides") if mark.by_both_sides else _("Marked by one side")


def _sum_text(amount: Decimal) -> str:
    return str(amount.quantize(CENT))


class InstalmentSerializer(serializers.ModelSerializer):
    marked_by_one = serializers.SerializerMethodField()
    marked_by_both = serializers.SerializerMethodField()
    left = serializers.SerializerMethodField()
    marks = MarkSerializer(many=True, read_only=True)

    class Meta:
        model = Instalment
        fields = [
            "id",
            "kind",
            "amount",
            "currency",
            "due_date",
            "marked_by_one",
            "marked_by_both",
            "left",
            "marks",
        ]

    def get_marked_by_one(self, instalment) -> str:
        return _sum_text(marked_on(instalment)[0])

    def get_marked_by_both(self, instalment) -> str:
        return _sum_text(marked_on(instalment)[1])

    def get_left(self, instalment) -> str:
        return _sum_text(left_of(instalment))


class VersionSerializer(serializers.ModelSerializer):
    terms = serializers.JSONField(source="snapshot")
    hash = serializers.CharField(source="content_hash")

    class Meta:
        model = DealVersion
        fields = ["number", "terms", "hash", "terms_version", "accepted_at"]


class DealRowSerializer(serializers.ModelSerializer):
    """Общото в двата списъка: състоянието и главното от последната версия."""

    version_number = serializers.SerializerMethodField()
    final_price = serializers.SerializerMethodField()
    currency = serializers.SerializerMethodField()
    performance_date = serializers.SerializerMethodField()

    ROW = [
        "id",
        "category",
        "stage",
        "created_at",
        "version_number",
        "final_price",
        "currency",
        "performance_date",
    ]

    def _offer(self, deal) -> dict:
        return versions_of(deal)[-1].snapshot["offer"]

    def get_version_number(self, deal) -> int:
        return versions_of(deal)[-1].number

    def get_final_price(self, deal) -> str:
        return self._offer(deal)["final_price"]

    def get_currency(self, deal) -> str:
        return self._offer(deal)["currency"]

    def get_performance_date(self, deal) -> str:
        return self._offer(deal)["performance_date"]


class CardFields(serializers.Serializer):
    """Картонът: действащата версия, по-ранните, вноските и отмяната."""

    version = serializers.SerializerMethodField()
    earlier_versions = serializers.SerializerMethodField()
    instalments = serializers.SerializerMethodField()
    cancellation = serializers.SerializerMethodField()

    CARD = ["version", "earlier_versions", "instalments", "cancellation"]

    def get_version(self, deal):
        return VersionSerializer(versions_of(deal)[-1]).data

    def get_earlier_versions(self, deal):
        return VersionSerializer(reversed(versions_of(deal)[:-1]), many=True).data

    def get_instalments(self, deal):
        return InstalmentSerializer(current_instalments(deal), many=True).data

    def get_cancellation(self, deal):
        if deal.stage != DealStage.CANCELLED:
            return None
        return {
            "side": deal.cancelled_side,
            "reason": deal.cancel_reason,
            "at": serializers.DateTimeField().to_representation(deal.cancelled_at),
        }


class CoupleDealSerializer(DealRowSerializer):
    business = BusinessNameSerializer()
    # Запитването, от което е последната приета оферта.
    inquiry = serializers.IntegerField(
        source="recipient.inquiry_id", read_only=True, default=None
    )
    # Which firm of that inquiry it is, so that the site opens its conversation.
    inquiry_recipient = serializers.IntegerField(source="recipient_id", read_only=True)
    # Сделката е от скрития списък на гледащия. Само за двойката: тук стигат само
    # сделките, които човекът вижда (visibility.py), а скрита вижда само чийто е
    # списъкът. Фирмата такова поле не получава.
    hidden_from_partner = serializers.SerializerMethodField()

    class Meta:
        model = Deal
        fields = [
            *DealRowSerializer.ROW,
            "business",
            "inquiry",
            "inquiry_recipient",
            "hidden_from_partner",
        ]

    def get_hidden_from_partner(self, deal) -> bool:
        return bool(tracks_of(deal, loaded_inquiries(deal)))


class CoupleDealDetailSerializer(CardFields, CoupleDealSerializer):
    class Meta(CoupleDealSerializer.Meta):
        fields = [*CoupleDealSerializer.Meta.fields, *CardFields.CARD]


class FirmDealSerializer(DealRowSerializer):
    # Номерът на реда на фирмата в запитванията ѝ (InquiryRecipient).
    inquiry = serializers.IntegerField(source="recipient_id", read_only=True)
    event_date = serializers.DateField(
        source="recipient.inquiry.event_date", read_only=True, default=None
    )
    city = CityNameSerializer(source="wedding.city", read_only=True, default=None)
    # Колко отметки на двойката още чакат потвърждение от фирмата — за да се
    # вижда още в списъка, без да се отваря всяка сделка.
    waiting_marks = serializers.SerializerMethodField()

    class Meta:
        model = Deal
        fields = [*DealRowSerializer.ROW, "inquiry", "event_date", "city", "waiting_marks"]

    def get_waiting_marks(self, deal) -> int:
        # Вноските и отметките са заредени предварително от изгледа: без нови заявки.
        return sum(
            mark.firm_marked_at is None
            for instalment in current_instalments(deal)
            for mark in instalment.marks.all()
        )


class FirmDealDetailSerializer(CardFields, FirmDealSerializer):
    class Meta(FirmDealSerializer.Meta):
        fields = [*FirmDealSerializer.Meta.fields, *CardFields.CARD]
