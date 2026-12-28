from django import forms
from django.contrib import admin
from django.utils.translation import gettext_lazy as _

from config.modules import all_codes

from .admin_tools import ReasonedForm
from .models import AdminAction, EmailLog, Setting
from .services import MODULE_SWITCH_PREFIX, module_switch_key


def is_module_switch(key) -> bool:
    """Ключ, с който се изключва цял модул — промяната му скрива фирми от младоженците."""
    return str(key or "").startswith(MODULE_SWITCH_PREFIX)


class SettingForm(ReasonedForm):
    """Изключването и включването на модул иска писмена причина; другите числа — не."""

    watched = ("value_int",)

    def reason_needed(self) -> bool:
        if not is_module_switch(self.instance.key or self.cleaned_data.get("key")):
            return False
        if self.instance.pk is None:
            # Нов ключ: скрива нещо само ако идва изключен.
            return self.cleaned_data.get("value_int") == 0
        return super().reason_needed()

    def clean(self):
        cleaned = super().clean()
        key = cleaned.get("key") or ""
        # Нов ключ, който прилича на изключвател, трябва да е на истински модул:
        # иначе дневникът казва „изключен“, а нищо не се скрива.
        if self.instance.pk is None and key.lower().startswith(MODULE_SWITCH_PREFIX):
            if key not in {module_switch_key(code) for code in all_codes()}:
                self.add_error(
                    "key",
                    _(
                        "There is no such module switch. Write module_on_ and the code of a "
                        "module in lower case, for example module_on_mag."
                    ),
                )
        return cleaned


class SettingListForm(forms.ModelForm):
    """Редът в списъка: там причина няма къде да се напише, затова модул не се сменя оттам."""

    def clean_value_int(self):
        value = self.cleaned_data["value_int"]
        if "value_int" in self.changed_data and is_module_switch(self.instance.key):
            raise forms.ValidationError(
                _("A module switch is changed on its own page, with a written reason.")
            )
        return value


@admin.register(Setting)
class SettingAdmin(admin.ModelAdmin):
    """Числата на платформата: сменя се само стойността, направо в списъка.

    Изключение са „module_on_…“: те скриват фирми от младоженците, затова се
    сменят от страницата на реда, с причина, и остават в дневника на действията.
    """

    form = SettingForm
    list_display = ("key", "value_int", "description")
    list_editable = ("value_int",)
    search_fields = ("key", "description")

    def get_changelist_form(self, request, **kwargs):
        return SettingListForm

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        # Причина се пише само за изключвател на модул (и за нов ключ, който може да е такъв).
        if obj is not None and not is_module_switch(obj.key):
            fields = [name for name in fields if name != "reason"]
        return fields

    def get_readonly_fields(self, request, obj=None):
        # Кодът търси числото по ключ: смененият ключ е все едно изтрито число.
        return ("key",) if obj else ()

    def has_delete_permission(self, request, obj=None):
        # По същата причина числата не се трият от таблото.
        return False

    def save_model(self, request, obj, form, change):
        before = None
        if change:
            before = Setting.objects.filter(pk=obj.pk).values_list("value_int", flat=True).first()
        super().save_model(request, obj, form, change)
        # Липсващ изключвател значи включен модул.
        was_on = before != 0
        is_on = obj.value_int != 0
        if is_module_switch(obj.key) and was_on != is_on:
            AdminAction.record(
                actor=request.user,
                action=(
                    AdminAction.MODULE_SWITCHED_ON if is_on else AdminAction.MODULE_SWITCHED_OFF
                ),
                target=obj,
                reason=form.cleaned_data.get("reason", ""),
                details=f"{obj.key}: {'not set' if before is None else before} → {obj.value_int}",
            )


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
