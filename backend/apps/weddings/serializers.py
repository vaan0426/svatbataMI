from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.directory.models import Business, City, ServiceCategory

from .models import Wedding, check_venue_choices, last_day_of_month
from .rights import Section, rights_for

# Парите в профила. Вижда ги само който има право да гледа сметката.
BUDGET_FIELDS = ("budget_total", "reserve_percent", "venue_paid")


class WeddingSerializer(serializers.ModelSerializer):
    city = serializers.SlugRelatedField(
        slug_field="slug",
        queryset=City.objects.filter(is_active=True),
        allow_null=True,
        required=False,
    )
    venue = serializers.PrimaryKeyRelatedField(
        queryset=Business.objects.approved().filter(category=ServiceCategory.VENUE),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = Wedding
        fields = [
            "id",
            "title",
            "date",
            "date_month_only",
            "country",
            "city",
            "latitude",
            "longitude",
            "expected_guests",
            "currency",
            "budget_total",
            "reserve_percent",
            "venue",
            "layout",
            "menu",
            "venue_paid",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, attrs):
        def current(name):
            if name in attrs:
                return attrs[name]
            return getattr(self.instance, name, None)

        # Пратена е друга дата, без да е казано „само месецът“: значи е точна.
        if (
            "date" in attrs
            and "date_month_only" not in attrs
            and attrs["date"] != getattr(self.instance, "date", None)
        ):
            attrs["date_month_only"] = False
        # При „само месецът“ датата е последният му ден — още преди проверките,
        # които я гледат (действаща сватба, срокът на платеното).
        day = current("date")
        if current("date_month_only") and day and day != last_day_of_month(day):
            attrs["date"] = last_day_of_month(day)

        try:
            check_venue_choices(current("venue"), current("layout"), current("menu"))
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        rights = rights_for(instance, getattr(request, "user", None))
        if not rights.can(Section.BUDGET):
            for name in BUDGET_FIELDS:
                data.pop(name, None)
        return data
