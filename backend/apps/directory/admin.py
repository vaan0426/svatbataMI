from django.contrib import admin, messages
from django.db import transaction
from django.urls import reverse
from django.utils.html import format_html
from django.utils.translation import gettext_lazy as _
from django.utils.translation import ngettext

from apps.core.admin_tools import ReasonedForm, ask_reason, is_superuser
from apps.core.models import AdminAction

from . import approval
from .models import (
    Business,
    BusinessPhoto,
    BusinessStatus,
    BusyDate,
    CategoryPolicy,
    City,
    ServicePackage,
)
from .modules import module_of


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


@admin.register(BusyDate)
class BusyDateAdmin(admin.ModelAdmin):
    """Заетите дни са отделен списък по страници, а не редове в страницата на фирмата.

    Фирмата отбелязва до три години наведнъж: толкова редове в нейната форма
    надхвърлят границата на Django за брой полета и тя не може да се запише.
    """

    list_display = ("business", "date", "note")
    list_filter = (("business", admin.RelatedOnlyFieldListFilter),)
    list_select_related = ("business",)
    search_fields = ("business__name",)
    ordering = ("date", "id")
    autocomplete_fields = ("business",)


class BusinessForm(ReasonedForm):
    """Смяната на собственика на фирма иска писмена причина."""

    watched = ("owner",)

    def reason_needed(self) -> bool:
        # Нова фирма получава първия си собственик: няма какво да се обяснява.
        return self.instance.pk is not None and super().reason_needed()


# Състоянието -> (името на действието, надписът му, бележката в историята).
DECISION_PAGES = {
    BusinessStatus.APPROVED: (
        "approve",
        _("Approve — show to couples"),
        _("Approved. Reason: %(reason)s"),
    ),
    BusinessStatus.RETURNED: (
        "return_for_corrections",
        _("Return for corrections"),
        _("Returned for corrections. Reason: %(reason)s"),
    ),
    BusinessStatus.HIDDEN: ("hide", _("Hide from couples"), _("Hidden. Reason: %(reason)s")),
}
DONE_MESSAGES = {
    BusinessStatus.APPROVED: lambda count: ngettext(
        "%(count)d business was approved.", "%(count)d businesses were approved.", count
    ),
    BusinessStatus.RETURNED: lambda count: ngettext(
        "%(count)d business was returned for corrections.",
        "%(count)d businesses were returned for corrections.",
        count,
    ),
    BusinessStatus.HIDDEN: lambda count: ngettext(
        "%(count)d business was hidden.", "%(count)d businesses were hidden.", count
    ),
}


class SentForApprovalMixin:
    """Кога фирмата последно е пратена за проверка: в списъка и само за гледане."""

    def get_list_display(self, request):
        return (*super().get_list_display(request), "submitted_at")

    def get_readonly_fields(self, request, obj=None):
        return (*super().get_readonly_fields(request, obj), "submitted_at")


class BusyDaysLinkMixin:
    """Връзка от страницата на фирмата към нейните заети дни — за който има право на тях."""

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        if obj is None or not request.user.has_perm("directory.view_busydate"):
            return readonly
        return (*readonly, "busy_days")

    @admin.display(description=_("busy days"))
    def busy_days(self, obj):
        url = reverse("admin:directory_busydate_changelist")
        text = _("See and change the busy days (%(count)d)") % {"count": obj.busy_dates.count()}
        return format_html('<a href="{}?business__id__exact={}">{}</a>', url, obj.pk, text)


@admin.register(Business)
class BusinessAdmin(SentForApprovalMixin, BusyDaysLinkMixin, admin.ModelAdmin):
    """Фирмите в таблото.

    Чия е фирмата, решава само главният администратор: за останалите от
    екипа собственикът е само за гледане — иначе човек от екипа би направил
    чужда страница своя и би получавал запитванията ѝ. Смяната на собственика
    иска писмена причина и оставя ред в дневника на действията.

    Състоянието се сменя само с трите действия (одобряване, връщане, скриване):
    с писмена причина, която отива и при собственика с писмо.
    """

    form = BusinessForm
    list_display = ("name", "category", "city", "status", "is_demo", "owner")
    list_filter = ("status", "is_demo", "category", "city")
    search_fields = ("name", "address", "owner__email")
    # Най-новите най-отгоре — и в списъка, и при търсене от друга страница.
    ordering = ("-id",)
    autocomplete_fields = ("owner", "city")
    # Състоянието не е поле във формата: минава само през трите действия
    # долу — с писмена причина и със запис кой и защо. „Примерна“ слага и
    # маха само командата seed_demo — в таблото е само за гледане и за филтър.
    readonly_fields = ("status", "is_demo")
    inlines = [BusinessPhotoInline, ServicePackageInline]
    actions = ["approve", "return_for_corrections", "hide"]

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        if obj is not None:
            # Какво се проверява преди одобряване — за вида на тази фирма.
            readonly = (*readonly, "checklist")
        return readonly if is_superuser(request) else (*readonly, "owner")

    @admin.display(description=_("what to check before approving"))
    def checklist(self, obj):
        rule = CategoryPolicy.objects.filter(category=obj.category).first()
        text = rule.approval_checklist.strip() if rule else ""
        return text or _("No list has been written for this kind of service yet.")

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
        return self._decide(request, queryset, BusinessStatus.APPROVED)

    @admin.action(description=_("Return for corrections"), permissions=["change"])
    def return_for_corrections(self, request, queryset):
        return self._decide(request, queryset, BusinessStatus.RETURNED)

    @admin.action(description=_("Hide from couples"), permissions=["change"])
    def hide(self, request, queryset):
        return self._decide(request, queryset, BusinessStatus.HIDDEN)

    def _decide(self, request, queryset, to: str):
        """Одобрява, връща или скрива избраните фирми — след писмена причина.

        Всяка фирма се записва поотделно (така се сменя и „последна промяна“),
        в дневника на действията влиза по един ред за нея и собственикът ѝ
        получава писмо. Фирма, която вече е в исканото състояние или от чието
        състояние това решение не се взима, не се пипа и не се записва.
        """
        name, title, note = DECISION_PAGES[to]
        reason, page = ask_reason(
            self,
            request,
            queryset,
            action=name,
            title=title,
            note=_("The reason is also sent to the owner of the firm by e-mail."),
        )
        if page is not None:
            return page

        results = {approval.DONE: [], approval.SAME: [], approval.REFUSED: []}
        chosen = []
        with transaction.atomic():
            for business in queryset:
                # Номерата се събират тук: след записа филтърът на списъка
                # може вече да не намира фирмата.
                chosen.append(business.pk)
                result = approval.decide(business.pk, to, actor=request.user, reason=reason)
                results[result].append(business.name)
                if result == approval.DONE:
                    self.log_change(request, business, note % {"reason": reason})

        changed, untouched = len(results[approval.DONE]), len(results[approval.SAME])
        if changed:
            done = DONE_MESSAGES[to](changed)
            self.message_user(request, done % {"count": changed}, messages.SUCCESS)
        if untouched:
            same = ngettext(
                "%(count)d business was already in this state and was left as it is.",
                "%(count)d businesses were already in this state and were left as they are.",
                untouched,
            )
            self.message_user(request, same % {"count": untouched}, messages.WARNING)
        if results[approval.REFUSED]:
            refused = _("This cannot be done in their current state, left as they were: %(names)s")
            names = ", ".join(sorted(results[approval.REFUSED]))
            self.message_user(request, refused % {"names": names}, messages.WARNING)
        if to == BusinessStatus.APPROVED:
            self._warn_hidden(request, chosen)

    def _warn_hidden(self, request, chosen):
        """Казва кои от одобрените фирми младоженците пак не виждат."""
        hidden = (
            Business.objects.filter(pk__in=chosen)
            .exclude(pk__in=Business.objects.approved().values("pk"))
            .order_by("name", "id")
        )
        names = ", ".join(hidden.values_list("name", flat=True))
        if names:
            warning = _(
                "Approved, but not shown to couples — the kind is closed or the city is "
                "switched off: %(names)s"
            )
            self.message_user(request, warning % {"names": names}, messages.WARNING)


@admin.register(CategoryPolicy)
class CategoryPolicyAdmin(admin.ModelAdmin):
    """Какво е позволено по вид фирма.

    Отварянето и затварянето на вид не е отметка във формата: минава само през
    двете действия долу — с писмена причина и със запис кой и защо. Редовете не
    се трият (без ред видът е затворен), а видът на ред не се сменя. В таблото
    ги пипа главният администратор: никоя група на екипа няма права за тях.
    """

    list_display = (
        "__str__",
        "module",
        "is_open",
        "shown_to_couples",
        "withdrawal_right",
        "lawyer_reply_on",
    )
    list_filter = ("is_open", "withdrawal_right")
    ordering = ("id",)
    readonly_fields = ("is_open",)
    actions = ["open_kinds", "close_kinds"]

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        return (*readonly, "category") if obj else readonly

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description=_("module"))
    def module(self, obj):
        return module_of(obj.category)

    @admin.display(description=_("shown to couples"), boolean=True)
    def shown_to_couples(self, obj):
        # „Отворен“ не стига: модулът на вида може да е изключен.
        return CategoryPolicy.objects.shown().filter(pk=obj.pk).exists()

    @admin.action(description=_("Open the kind to couples"), permissions=["change"])
    def open_kinds(self, request, queryset):
        return self._decide(request, queryset, is_open=True)

    @admin.action(description=_("Close the kind to couples"), permissions=["change"])
    def close_kinds(self, request, queryset):
        return self._decide(request, queryset, is_open=False)

    def _decide(self, request, queryset, *, is_open: bool):
        """Отваря или затваря избраните видове — след писмена причина.

        Вид, който вече е в исканото състояние, не се пипа и не се записва.
        """
        if is_open:
            name, title = "open_kinds", _("Open the kind to couples")
            logged, note = AdminAction.KIND_OPENED, _("Opened. Reason: %(reason)s")
        else:
            name, title = "close_kinds", _("Close the kind to couples")
            logged, note = AdminAction.KIND_CLOSED, _("Closed. Reason: %(reason)s")

        reason, page = ask_reason(self, request, queryset, action=name, title=title)
        if page is not None:
            return page

        changed = untouched = 0
        with transaction.atomic():
            for rule in queryset:
                if rule.is_open == is_open:
                    untouched += 1
                    continue
                rule.is_open = is_open
                rule.save(update_fields=["is_open"])
                AdminAction.record(
                    actor=request.user,
                    action=logged,
                    target=rule,
                    reason=reason,
                    details=f"category: {rule.category}; module: {module_of(rule.category)}",
                )
                self.log_change(request, rule, note % {"reason": reason})
                changed += 1

        if changed:
            done = (
                ngettext("%(count)d kind was opened.", "%(count)d kinds were opened.", changed)
                if is_open
                else ngettext("%(count)d kind was closed.", "%(count)d kinds were closed.", changed)
            )
            self.message_user(request, done % {"count": changed}, messages.SUCCESS)
        if untouched:
            same = ngettext(
                "%(count)d kind was already in this state and was left as it is.",
                "%(count)d kinds were already in this state and were left as they are.",
                untouched,
            )
            self.message_user(request, same % {"count": untouched}, messages.WARNING)
