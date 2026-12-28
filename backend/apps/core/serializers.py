"""Какво приемат адресите на core."""

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from .models import Report, ReportKind, ReportTarget

# Най-големият номер, който базата побира.
LARGEST_ID = 2**63 - 1


class ReportSerializer(serializers.Serializer):
    """Подаден сигнал. Тук се гледа само формата; правата — в изгледа."""

    target_type = serializers.ChoiceField(choices=ReportTarget.choices)
    target_id = serializers.IntegerField(required=False, min_value=1, max_value=LARGEST_ID)
    kind = serializers.ChoiceField(choices=ReportKind.choices, default=ReportKind.OTHER)
    text = serializers.CharField(max_length=Report._meta.get_field("text").max_length)
    # Само за гост: къде да му отговорим, ако поканата няма имейл или е друг.
    email = serializers.EmailField(
        required=False,
        allow_blank=True,
        max_length=Report._meta.get_field("reporter_email").max_length,
    )
    # Личната връзка на поканата. Проверява се и никъде не се записва.
    invitation_token = serializers.CharField(
        required=False, allow_blank=True, write_only=True, max_length=64
    )

    def validate(self, data):
        # Гост не знае номера на сватбата: тя е тази от поканата му.
        guest_on_couple = data["target_type"] == ReportTarget.WEDDING and data.get(
            "invitation_token"
        )
        if not data.get("target_id") and not guest_on_couple:
            raise serializers.ValidationError({"target_id": _("This field is required.")})
        return data
