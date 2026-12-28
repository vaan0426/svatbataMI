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


class NextDueSerializer(serializers.Serializer):
    date = serializers.DateField()
    amount = money()


class BudgetDealsSerializer(serializers.Serializer):
    """Уговореното по сделките (apps.deals.totals.DealTotals)."""

    agreed = money()
    marked_by_both = money()
    next_due = NextDueSerializer(allow_null=True)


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
    deals = BudgetDealsSerializer()
    # Залата не е сметната: ресторантът казва сумите ѝ при запитване.
    hall_on_request = serializers.BooleanField()
