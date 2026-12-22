from django.contrib import admin

from .models import BudgetLine


@admin.register(BudgetLine)
class BudgetLineAdmin(admin.ModelAdmin):
    list_display = ("title", "wedding", "category", "planned", "agreed", "paid", "due_date")
    list_filter = ("category",)
    search_fields = ("title", "wedding__title")
