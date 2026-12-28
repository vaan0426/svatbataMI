from django.contrib import admin, messages
from django.db import transaction
from django.utils.translation import gettext_lazy as _
from django.utils.translation import ngettext

from apps.core.admin_tools import ReasonedForm, ask_reason, is_superuser
from apps.core.models import AdminAction

from .models import Business, BusinessPhoto, BusyDate, City, ServicePackage


@admin.register(City)
class CityAdmin(admin.ModelAdmin):
    list_display = ("name", "name_en", "country", "is_active")
    list_filter = ("is_active", "country")
    search_fields = ("name", "name_en", "slug")
    prepopulated_fields = {"slug": ("name_en",)}


class BusinessPhotoInline(admin.TabularInline):
    model = BusinessPhoto
    extra = 0


class ServicePackageInline(admin.TabularInline):
    model = ServicePackage
    extra = 0


class BusyDateInline(admin.TabularInline):
    model = BusyDate
    extra = 0


class BusinessForm(ReasonedForm):
    """Смяната на собственика на фирма иска писмена причина."""

    watched = ("owner",)

    def reason_needed(self) -> bool:
        # Нова фирма получава първия си собственик: няма какво да се обяснява.
        return self.instance.pk is not None and super().reason_needed()


@admin.register(Business)
class BusinessAdmin(admin.ModelAdmin):
    """Фирмите в таблото.

    Чия е фирмата, решава само главният администратор: за останалите от
    екипа собственикът е само за гледане — иначе човек от екипа би направил
    чужда страница своя и би получавал запитванията ѝ. Смяната на собственика
    иска писмена причина и оставя ред в дневника на действията.
    """

    form = BusinessForm
    list_display = ("name", "category", "city", "is_approved", "is_demo", "owner")
    list_filter = ("is_approved", "is_demo", "category", "city")
    search_fields = ("name", "address", "owner__email")
    # Най-новите най-отгоре — и в списъка, и при търсене от друга страница.
    ordering = ("-id",)
    autocomplete_fields = ("owner", "city")
    # Одобрението не е отметка във формата: минава само през двете действия
    # долу — с писмена причина и със запис кой и защо. „Примерна“ слага и
    # маха само командата seed_demo — в таблото е само за гледане и за филтър.
    readonly_fields = ("is_approved", "is_demo")
    inlines = [BusinessPhotoInline, ServicePackageInline, BusyDateInline]
    actions = ["approve", "hide"]

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        return readonly if is_superuser(request) else (*readonly, "owner")

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        # Причина се пише само при смяна на собственика, а нея прави само
        # главният администратор — за останалите полето го няма.
        if not is_superuser(request):
            fields = [name for name in fields if name != "reason"]
        return fields

    def save_model(self, request, obj, form, change):
        old_owner = None
        if change:
            old_owner = Business.objects.filter(pk=obj.pk).values_list("owner", flat=True).first()
        super().save_model(request, obj, form, change)
        if change and old_owner != obj.owner_id:
            AdminAction.record(
                actor=request.user,
                action=AdminAction.BUSINESS_OWNER_CHANGED,
                target=obj,
                reason=form.cleaned_data.get("reason", ""),
                details=f"owner: user #{old_owner} → user #{obj.owner_id}",
            )

    @admin.action(description=_("Approve — show to couples"), permissions=["change"])
    def approve(self, request, queryset):
        return self._decide(request, queryset, approved=True)

    @admin.action(description=_("Hide from couples"), permissions=["change"])
    def hide(self, request, queryset):
        return self._decide(request, queryset, approved=False)

    def _decide(self, request, queryset, *, approved: bool):
        """Одобрява или скрива избраните фирми — след писмена причина.

        Всяка фирма се записва поотделно (така се сменя и „последна промяна“),
        а в дневника на действията влиза по един ред за нея. Фирма, която вече
        е в исканото състояние, не се пипа и не се записва.
        """
        if approved:
            name, title = "approve", _("Approve — show to couples")
            logged, note = AdminAction.BUSINESS_APPROVED, _("Approved. Reason: %(reason)s")
        else:
            name, title = "hide", _("Hide from couples")
            logged, note = AdminAction.BUSINESS_HIDDEN, _("Hidden. Reason: %(reason)s")

        reason, page = ask_reason(self, request, queryset, action=name, title=title)
        if page is not None:
            return page

        changed = untouched = 0
        with transaction.atomic():
            for business in queryset:
                if business.is_approved == approved:
                    untouched += 1
                    continue
                business.is_approved = approved
                business.save(update_fields=["is_approved", "updated_at"])
                AdminAction.record(
                    actor=request.user, action=logged, target=business, reason=reason
                )
                self.log_change(request, business, note % {"reason": reason})
                changed += 1

        if changed:
            done = (
                ngettext(
                    "%(count)d business was approved.",
                    "%(count)d businesses were approved.",
                    changed,
                )
                if approved
                else ngettext(
                    "%(count)d business was hidden.", "%(count)d businesses were hidden.", changed
                )
            )
            self.message_user(request, done % {"count": changed}, messages.SUCCESS)
        if untouched:
            same = ngettext(
                "%(count)d business was already in this state and was left as it is.",
                "%(count)d businesses were already in this state and were left as they are.",
                untouched,
            )
            self.message_user(request, same % {"count": untouched}, messages.WARNING)
