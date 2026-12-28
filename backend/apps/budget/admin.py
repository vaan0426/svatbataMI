"""Редовете от сметката в таблото: само за главния администратор.

Скритите редове не се виждат и тук (weddings/privacy.py).
"""

from django.contrib import admin

from apps.core.admin_tools import SuperuserOnly

from .models import BudgetLine


@admin.register(BudgetLine)
class BudgetLineAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("title", "wedding", "category", "planned", "agreed", "paid", "due_date")
    list_filter = ("category",)
    search_fields = ("title", "wedding__title")
    # Списъкът със задачи за избор би показал и скритите задачи на хората.
    exclude = ("task",)

    def get_queryset(self, request):
        return super().get_queryset(request).filter(private_of="")
