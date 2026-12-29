from decimal import Decimal

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.directory.models import ServiceCategory

from .models import BudgetLine

# Полетата на ред от задача, които идват от нея и не се сменят от сметката.
FROM_THE_TASK = ("title", "category", "agreed", "is_private")


def money():
    # Широко: сборът от много редове, вписани на ръка, надхвърля един ред.
    return serializers.DecimalField(max_digits=18, decimal_places=2)


def line_amount():
    """Сума по един ред, колкото побира колоната: никога под нула."""
    return serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False
    )


class BudgetLineSerializer(serializers.ModelSerializer):
    """Ред от сметката — само за четене."""

    is_private = serializers.BooleanField(read_only=True)

    class Meta:
        model = BudgetLine
        fields = [
            "id",
            "category",
            "title",
            "planned",
            "agreed",
            "paid",
            "due_date",
            "task",
            "is_private",
        ]
        read_only_fields = fields


class NextDueSerializer(serializers.Serializer):
    date = serializers.DateField()
    amount = money()


class BudgetDealsSerializer(serializers.Serializer):
    """Уговореното по сделките (apps.deals.totals.DealTotals)."""

    agreed = money()
    marked_by_both = money()
    next_due = NextDueSerializer(allow_null=True)


class BudgetLineWriteSerializer(serializers.Serializer):
    """Разход, вписан на ръка. Задача не се приема: такъв ред прави само задачата."""

    title = serializers.CharField(
        max_length=BudgetLine._meta.get_field("title").max_length
    )
    category = serializers.ChoiceField(choices=ServiceCategory.choices)
    planned = line_amount()
    agreed = line_amount()
    paid = line_amount()
    due_date = serializers.DateField(required=False, allow_null=True)
    is_private = serializers.BooleanField(required=False)

    def validate_category(self, value):
        if value == ServiceCategory.VENUE:
            raise serializers.ValidationError(
                _("The venue and the food are calculated separately.")
            )
        return value

    def validate_is_private(self, value):
        # Ред, който другият вече е виждал, не изчезва от очите му.
        if value and self.instance is not None and not self.instance.is_private:
            raise serializers.ValidationError(_("A shared cost cannot be made private."))
        return value


class TaskLineWriteSerializer(serializers.Serializer):
    """Промяна на ред от задача: само плануваното, даденото и срокът."""

    planned = line_amount()
    paid = line_amount()
    due_date = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        sent = [name for name in FROM_THE_TASK if name in self.initial_data]
        if sent:
            message = _("This comes from the task.")
            raise serializers.ValidationError({name: [message] for name in sent})
        return attrs


class BudgetGroupSerializer(serializers.Serializer):
    category = serializers.CharField()
    amount = money()


class BudgetSummarySerializer(serializers.Serializer):
    currency = serializers.CharField()
    guest_count = serializers.IntegerField()
    food = money()
    hall = money()
    services = money()
    reserve = money()
    total = money()
    paid = money()
    remaining = money()
    budget_total = serializers.DecimalField(max_digits=14, decimal_places=2, allow_null=True)
    budget_from = serializers.DecimalField(max_digits=14, decimal_places=2, allow_null=True)
    over_budget = serializers.BooleanField()
    lines = BudgetLineSerializer(many=True)
    deals = BudgetDealsSerializer()
    # Залата не е сметната: ресторантът казва сумите ѝ при запитване.
    hall_on_request = serializers.BooleanField()
    budget_left = serializers.DecimalField(max_digits=18, decimal_places=2, allow_null=True)
    services_agreed = money()
    services_planned = money()
    groups = BudgetGroupSerializer(many=True)
