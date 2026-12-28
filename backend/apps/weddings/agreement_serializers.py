"""Какво се праща към двата адреса „уговорено“ за една задача."""

from decimal import Decimal

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.directory.models import Business, ServiceCategory

from .outside_firms import visible_firms

# Полетата на новата вписана фирма; с номер на вече вписана не се пращат.
CONTACTS = ("phone", "website", "note")
DETAILS = ("name", "category", "city", *CONTACTS)


def money():
    return serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0"),
        required=False,
        allow_null=True,
    )


class AgreedSerializer(serializers.Serializer):
    """Общото: уговорената цена, платеното и докога се плаща — всичките по избор."""

    agreed = money()
    paid = money()
    # Изрично празен маха срока.
    due_date = serializers.DateField(required=False, allow_null=True)

    def amounts(self) -> dict:
        """Само казаните: неказаното не пипа реда в сметката."""
        given = self.validated_data
        amounts = {key: given[key] for key in ("agreed", "paid") if given.get(key) is not None}
        if "due_date" in given:
            amounts["due_date"] = given["due_date"]
        return amounts


class AgreedWithFirmSerializer(AgreedSerializer):
    """Фирма от платформата — само такава, каквато двойката вижда."""

    def get_fields(self):
        fields = super().get_fields()
        firms = Business.objects.approved()
        chosen = self.context["task"].business_id
        if chosen:
            # Вече избраната фирма остава приета, и да е скрита след избора.
            firms = Business.objects.filter(pk__in=firms.values("pk")) | Business.objects.filter(
                pk=chosen
            )
        fields["business"] = serializers.PrimaryKeyRelatedField(queryset=firms)
        return fields


class AgreedWithOutsideFirmSerializer(AgreedSerializer):
    """Вписана на ръка фирма: номерът на вече вписана или данните ѝ."""

    name = serializers.CharField(max_length=160, required=False)
    category = serializers.ChoiceField(
        choices=ServiceCategory.choices, required=False, allow_blank=True
    )
    city = serializers.CharField(max_length=120, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    # Дължината е тази на колоната: PostgreSQL отказва по-дългото с грешка 500.
    website = serializers.URLField(max_length=200, required=False, allow_blank=True)
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)

    def get_fields(self):
        fields = super().get_fields()
        wedding = self.context["view"].wedding
        fields["outside_firm"] = serializers.PrimaryKeyRelatedField(
            queryset=visible_firms(wedding, self.context["request"].user), required=False
        )
        return fields

    def validate(self, attrs):
        if "outside_firm" in attrs:
            if any(key in attrs for key in DETAILS):
                message = _("Give either a saved business or the details of a new one.")
                raise serializers.ValidationError({"outside_firm": [message]})
            return attrs
        if not attrs.get("name"):
            raise serializers.ValidationError({"name": [_("Type the name of the business.")]})
        wedding_city = self.context["view"].wedding.city
        attrs["city"] = attrs.get("city") or (wedding_city.name if wedding_city else "")
        if not attrs["city"]:
            raise serializers.ValidationError({"city": [_("Type the city of the business.")]})
        # Непосочен вид — този на задачата.
        attrs["category"] = attrs.get("category") or self.context["task"].category
        return attrs

    def firm(self):
        return self.validated_data.get("outside_firm")

    def details(self) -> dict | None:
        """Данните на новата фирма; None, когато е пратен номер."""
        if self.firm() is not None:
            return None
        return {key: self.validated_data[key] for key in DETAILS if key in self.validated_data}
