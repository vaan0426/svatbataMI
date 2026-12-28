from django import forms
from django.contrib import admin, messages
from django.db.models import Case, When
from django.urls import reverse
from django.utils.html import format_html
from django.utils.translation import gettext_lazy as _
from django.utils.translation import ngettext

from apps.directory.models import Business
from apps.weddings.models import Wedding
from config.modules import all_codes

from . import reports
from .admin_tools import ReasonedForm, ask_reason
from .models import OPEN_REPORTS, AdminAction, EmailLog, Report, ReportTarget, Setting
from .services import MODULE_SWITCH_PREFIX, module_switch_key

# Началната страница на таблото: над списъка стоят числата „Чакат вас“.
admin.site.index_template = "admin/team_home.html"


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


class ReportStateFilter(admin.SimpleListFilter):
    title = _("state")
    parameter_name = "state"

    def lookups(self, request, model_admin):
        return [("open", _("Waiting")), ("overdue", _("Overdue")), ("closed", _("Decided"))]

    def queryset(self, request, queryset):
        if self.value() == "open":
            return queryset.open()
        if self.value() == "overdue":
            return queryset.overdue()
        if self.value() == "closed":
            return queryset.exclude(pk__in=Report.objects.open().values("pk"))
        return queryset


@admin.register(Report)
class ReportAdmin(admin.ModelAdmin):
    """Сигналите: опашка по срок, чакащите са най-отгоре. Всичко е само за гледане.

    Сигнал се прави само през /api/reports/, а се решава само с двете действия
    долу — с писмени мотиви и със запис кой и защо. Не се добавя и не се трие.
    Вижда се само докладваното нещо, не цялата сватба.
    """

    list_display = (
        "number",
        "due_at",
        "overdue",
        "reported",
        "kind",
        "status",
        "against_couple",
        "created_at",
    )
    list_filter = (ReportStateFilter, "target_type", "against_couple")
    fields = (
        "reported",
        "kind",
        "text",
        "reporter",
        "reporter_email",
        "against_couple",
        "status",
        "created_at",
        "due_at",
        "overdue",
        "acknowledged_at",
        "decision",
        "statement_of_reasons",
        "decided_at",
    )
    readonly_fields = fields
    actions = ["uphold", "reject"]

    def get_ordering(self, request):
        # Решените имат най-старите срокове: без това запълват първата страница.
        waiting_first = Case(When(status__in=OPEN_REPORTS, then=0), default=1)
        return (waiting_first.asc(), "due_at", "id")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description=_("number"), ordering="id")
    def number(self, report):
        return f"#{report.pk}"

    @admin.display(description=_("overdue"))
    def overdue(self, report):
        if not report.is_overdue:
            return "—"
        return format_html("<strong>{}</strong>", _("Overdue"))

    @admin.display(description=_("reported"))
    def reported(self, report):
        if report.target_type == ReportTarget.BUSINESS:
            business = Business.objects.filter(pk=report.target_id).first()
            if business is not None:
                page = reverse("admin:directory_business_change", args=[business.pk])
                return format_html('<a href="{}">{}</a>', page, business.name)
        else:
            # От сватбата екипът вижда само името ѝ.
            wedding = Wedding.objects.filter(pk=report.target_id).only("title").first()
            if wedding is not None:
                return f"{wedding.title} (#{wedding.pk})"
        return f"#{report.target_id} — {_('deleted')}"

    @admin.action(description=_("Uphold the report"), permissions=["change"])
    def uphold(self, request, queryset):
        return self._decide(request, queryset, upheld=True)

    @admin.action(description=_("Reject the report"), permissions=["change"])
    def reject(self, request, queryset):
        return self._decide(request, queryset, upheld=False)

    def _decide(self, request, queryset, *, upheld: bool):
        """Решава избраните сигнали — с писмени мотиви. Решен сигнал не се пипа."""
        if upheld:
            name, title = "uphold", _("Uphold the report")
            note = _("Upheld. Reason: %(reason)s")
        else:
            name, title = "reject", _("Reject the report")
            note = _("Rejected. Reason: %(reason)s")

        reason, page = ask_reason(
            self,
            request,
            queryset,
            action=name,
            title=title,
            note=_(
                "The reason is sent by e-mail to the person who reported and, for a report "
                "about a firm, to the owner of the firm. Do not write who reported. A couple "
                "is never sent anything."
            ),
        )
        if page is not None:
            return page

        changed = untouched = 0
        for report in queryset:
            if reports.decide(report.pk, upheld=upheld, actor=request.user, reason=reason):
                self.log_change(request, report, note % {"reason": reason})
                changed += 1
            else:
                untouched += 1

        if changed:
            done = ngettext(
                "%(count)d report was decided.", "%(count)d reports were decided.", changed
            )
            self.message_user(request, done % {"count": changed}, messages.SUCCESS)
        if untouched:
            same = ngettext(
                "%(count)d report was already decided and was left as it is.",
                "%(count)d reports were already decided and were left as they are.",
                untouched,
            )
            self.message_user(request, same % {"count": untouched}, messages.WARNING)
