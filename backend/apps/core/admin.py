from django.contrib import admin

from .models import AdminAction, EmailLog, Setting


@admin.register(Setting)
class SettingAdmin(admin.ModelAdmin):
    """Числата на платформата: сменя се само стойността, направо в списъка."""

    list_display = ("key", "value_int", "description")
    list_editable = ("value_int",)
    search_fields = ("key", "description")

    def get_readonly_fields(self, request, obj=None):
        # Кодът търси числото по ключ: смененият ключ е все едно изтрито число.
        return ("key",) if obj else ()

    def has_delete_permission(self, request, obj=None):
        # По същата причина числата не се трият от таблото.
        return False


@admin.register(EmailLog)
class EmailLogAdmin(admin.ModelAdmin):
    """Дневникът на писмата: само за гледане. Пише го единствено apps/core/mail.py."""

    list_display = ("created_at", "template_key", "recipient", "status", "error")
    list_filter = ("status", "template_key")
    search_fields = ("recipient",)
    date_hierarchy = "created_at"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(AdminAction)
class AdminActionAdmin(admin.ModelAdmin):
    """Дневникът на действията на екипа: само за гледане, за всички.

    Записите идват единствено от кода (`AdminAction.record`). Оттук не се
    добавят, не се променят и не се трият — и от главния администратор.
    """

    list_display = (
        "created_at",
        "actor",
        "action",
        "target_type",
        "target_text",
        "reason",
        "details",
    )
    list_filter = ("action", "target_type")
    list_select_related = ("actor",)
    search_fields = ("actor__email", "target_text", "target_id", "reason", "details")
    date_hierarchy = "created_at"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
