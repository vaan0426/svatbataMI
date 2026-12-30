"""Сватба от отговорите на въпросите за сватбата, пратени с регистрацията.

Правилата са тези на сватбата (WeddingSerializer) — второ множество правила
няма. Единственото добавено: минала точна дата, която сървърът приема за
сватба, направена на ръка, тук не минава, защото сватба не бива да се ражда
„минала“ сама. Приемат се само полетата от ANSWER_FIELDS.
"""

from datetime import date
from decimal import Decimal

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.directory.models import City

from .create import create_wedding
from .models import Wedding
from .serializers import WeddingSerializer

ANSWER_FIELDS = (
    "title",
    "city",
    "expected_guests",
    "guests_from",
    "budget_total",
    "budget_from",
    "date",
    "date_month_only",
    "date_form",
    "date_choices",
    "date_from",
    "date_to",
)


class AnswersSerializer(WeddingSerializer):
    class Meta(WeddingSerializer.Meta):
        fields = list(ANSWER_FIELDS)
        read_only_fields = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        day = attrs.get("date")
        if day and not Wedding(date=day, country=settings.DEFAULT_COUNTRY).is_active:
            message = _("A day that has passed cannot be chosen.")
            raise serializers.ValidationError({"date": [message]})
        return attrs


def _plain(value):
    """Стойност, която се пази като JSON и пак минава през същите правила."""
    if isinstance(value, City):
        return value.slug
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    return value


def cleaned(data) -> dict:
    """Проверените отговори; ValidationError, ако сватба не може да стане от тях."""
    serializer = AnswersSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    return {name: _plain(values[name]) for name in ANSWER_FIELDS if name in values}


def problems(data) -> dict:
    """Какво пречи днес: грешките по полета; празно — може да стане."""
    serializer = AnswersSerializer(data=data)
    return {} if serializer.is_valid() else serializer.errors


def make(owner, data) -> Wedding:
    """Проверява пак (спрямо днес) и прави сватбата."""
    serializer = AnswersSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    return create_wedding(owner, serializer)
