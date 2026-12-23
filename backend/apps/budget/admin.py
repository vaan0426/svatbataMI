"""Редовете от сметката в таблото: само за главния администратор."""

from django.contrib import admin

from apps.core.admin_tools import SuperuserOnly

from .models import BudgetLine


@admin.register(BudgetLine)
class BudgetLineAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("title", "wedding", "category", "planned", "agreed", "paid", "due_date")
    list_filter = ("category",)
    search_fields = ("title", "wedding__title")
