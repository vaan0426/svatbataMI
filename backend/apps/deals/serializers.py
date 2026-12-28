"""Какво показват и приемат адресите на сделките.

Двойката и фирмата виждат един и същ заключен текст. Фирмата получава за
сватбата само датата и града, които ѝ е дало запитването — без номера на
сватбата, задача, имена, имейл или телефон.
"""

from rest_framework import serializers

from apps.inquiries.serializers import BusinessNameSerializer, CityNameSerializer

from .models import Deal, DealStage, DealVersion, Instalment

REASON_MAX_LENGTH = 2000


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=REASON_MAX_LENGTH)


class InstalmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Instalment
        fields = ["id", "kind", "amount", "currency", "due_date"]


class VersionSerializer(serializers.ModelSerializer):
    terms = serializers.JSONField(source="snapshot")
    hash = serializers.CharField(source="content_hash")

    class Meta:
        model = DealVersion
        fields = ["number", "terms", "hash", "terms_version", "accepted_at"]


def versions_of(deal) -> list:
    """Версиите по ред на номера (заредени предварително от изгледа)."""
    return sorted(deal.versions.all(), key=lambda version: version.number)


def current_instalments(deal) -> list:
    """Действащият график: вноските на последната версия, за която има такива."""
    for version in reversed(versions_of(deal)):
        rows = list(version.instalments.all())
        if rows:
            return rows
    return []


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

    class Meta:
        model = Deal
        fields = [*DealRowSerializer.ROW, "business", "inquiry"]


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

    class Meta:
        model = Deal
        fields = [*DealRowSerializer.ROW, "inquiry", "event_date", "city"]


class FirmDealDetailSerializer(CardFields, FirmDealSerializer):
    class Meta(FirmDealSerializer.Meta):
        fields = [*FirmDealSerializer.Meta.fields, *CardFields.CARD]
