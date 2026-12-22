from django.contrib import admin

from .models import Task, Wedding, WeddingMember


class WeddingMemberInline(admin.TabularInline):
    model = WeddingMember
    extra = 0
    autocomplete_fields = ("user",)


class TaskInline(admin.TabularInline):
    model = Task
    extra = 0


@admin.register(Wedding)
class WeddingAdmin(admin.ModelAdmin):
    list_display = ("title", "date", "city", "expected_guests", "owner")
    list_filter = ("city",)
    search_fields = ("title", "owner__email")
    autocomplete_fields = ("owner", "city", "venue")
    inlines = [WeddingMemberInline, TaskInline]
