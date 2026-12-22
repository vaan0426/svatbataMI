from rest_framework import serializers


def money():
    return serializers.DecimalField(max_digits=14, decimal_places=2)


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
