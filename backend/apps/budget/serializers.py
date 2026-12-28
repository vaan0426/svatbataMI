from rest_framework import serializers

from .models import BudgetLine


def money():
    return serializers.DecimalField(max_digits=14, decimal_places=2)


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
    over_budget = serializers.BooleanField()
    lines = BudgetLineSerializer(many=True)
    # Залата не е сметната: ресторантът казва сумите ѝ при запитване.
    hall_on_request = serializers.BooleanField()
