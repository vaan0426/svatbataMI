from datetime import datetime
from datetime import timezone as dt_timezone

from django.contrib import admin, messages
from django.core.exceptions import ValidationError
from django.db.models import Count, Q
from django.forms.models import BaseInlineFormSet
from django.utils.translation import gettext_lazy as _

from apps.core.admin_tools import ReasonedForm
from apps.core.models import AdminAction

from . import services
from .models import SWITCHED_ON, Entitlement, EntitlementStatus, Feature, Plan, PlanFeature

# Числата на плана, от които се смята краят на вече включеното платено.
PLAN_DAYS = ("period_days", "grace_days", "max_valid_days")
LOCKED_DAYS = _(
    "This plan has active entitlements, so its days cannot be changed: the people who "
    "paid keep what they bought. To change them for new buyers, go back to the list of "
    "plans, tick this plan, choose the action “Clone plan” and edit the copy."
)

# Полетата на включеното платено, чиято промяна влиза в дневника на действията
# — с причина: състоянието, датите и парите.
LOGGED_FIELDS = (
    "status",
    "starts_at",
    "ends_at",
    "covered_date",
    "date_changes",
    "amount",
    "payment_ref",
    "source",
    "paid_by",
)
# Кой план и на кого: веднъж записани, не се сменят. Друга сватба, друга фирма
# или друг план е нов запис — със своя ред в дневника.
FIXED_ONCE_CREATED = ("plan", "wedding", "business")


def logged_action(before, after):
    """Кое действие влиза в дневника при смяна на състоянието на включено платено.

    `before` е състоянието в базата преди записа (None за нов запис). Без
    смяна на състоянието няма действие; заявката сама също не е действие.
    """
    if after == before:
        return None
    if after in SWITCHED_ON:
        # Включване — и потвърждаването на пробно отвореното след „Платих“.
        return AdminAction.ENTITLEMENT_GRANTED
    if after == EntitlementStatus.REFUNDED:
        return AdminAction.ENTITLEMENT_REFUNDED
    if after == EntitlementStatus.ENDED or before in SWITCHED_ON:
        # Спиране — и връщането на включено платено обратно към „заявено“.
        return AdminAction.ENTITLEMENT_ENDED
    return None


def _shown(value) -> str:
    if value is None or value == "":
        return "—"
    if isinstance(value, datetime):
        return value.astimezone(dt_timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    return str(value)


def _same(old, new) -> bool:
    # Формата не носи части от секундата: разлика само в тях не е промяна.
    if isinstance(old, datetime) and isinstance(new, datetime):
        return old.replace(microsecond=0) == new.replace(microsecond=0)
    return old == new


def describe(entitlement, changes=()) -> str:
    """Какво точно е включеното платено към момента — за дневника на действията.

    Тук са и парите (сума и основание на плащането): редът в дневника остава
    и след като сватбата бъде изтрита заедно със записа за платеното.
    `changes` е списък (поле, старо, ново) за смененото при този запис.
    """
    if entitlement.wedding_id:
        target = f"wedding #{entitlement.wedding_id}"
    else:
        target = f"business #{entitlement.business_id}"
    amount = "—"
    if entitlement.amount is not None:
        amount = f"{entitlement.amount} {entitlement.plan.currency}"
    parts = [
        target,
        f"plan {entitlement.plan.code}",
        f"status {entitlement.status}",
        f"from {_shown(entitlement.starts_at)} to {_shown(entitlement.ends_at)}",
        f"wedding date {_shown(entitlement.covered_date)}",
        f"amount {amount}",
        f"payment ref {_shown(entitlement.payment_ref)}",
        f"source {entitlement.source}",
    ]
    if entitlement.paid_by_id:
        parts.append(f"paid by user #{entitlement.paid_by_id}")
    text = "; ".join(parts)
    if changes:
        changed = "; ".join(f"{name}: {_shown(old)} → {_shown(new)}" for name, old, new in changes)
        text = f"{text}\nchanged: {changed}"
    return text


@admin.register(Feature)
class FeatureAdmin(admin.ModelAdmin):
    list_display = ("key", "title", "audience", "kind")
    list_filter = ("audience", "kind")
    search_fields = ("key", "title")

    def get_readonly_fields(self, request, obj=None):
        # Кодът пита за частта по ключ и по вида ѝ: веднъж създадена, от нея
        # се сменя само заглавието. Иначе една промяна тук би разместила
        # всички планове наведнъж.
        return ("key", "audience", "kind") if obj else ()


class PlanFeatureFormSet(BaseInlineFormSet):
    """Пази таблицата „план × част“ на план, който вече е включен на някого."""

    def clean(self):
        super().clean()
        plan = self.instance
        if plan.pk and self.has_changed():
            # Гледа се планът, какъвто е в базата, а не както е попълнен във формата.
            if Plan.objects.get(pk=plan.pk).features_locked:
                raise ValidationError(
                    _(
                        "This plan has active entitlements, so what it gives cannot be changed: "
                        "the people who paid keep what they bought. Go back to the list of "
                        "plans, tick this plan, choose the action “Clone plan” and edit the copy."
                    ),
                    code="plan_locked",
                )
        for form in self.forms:
            data = getattr(form, "cleaned_data", None) or {}
            feature = data.get("feature")
            if feature and not data.get("DELETE") and feature.audience != plan.audience:
                raise ValidationError(
                    _("“%(feature)s” is for another audience than this plan."),
                    code="wrong_audience",
                    params={"feature": feature.key},
                )


class PlanFeatureInline(admin.TabularInline):
    model = PlanFeature
    formset = PlanFeatureFormSet
    extra = 0


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "audience",
        "billing",
        "price",
        "currency",
        "grace_days",
        "max_valid_days",
        "active_entitlements",
    )
    list_filter = ("audience", "billing")
    search_fields = ("code",)
    inlines = [PlanFeatureInline]
    actions = ["clone"]

    def get_readonly_fields(self, request, obj=None):
        # Кодът на плана се ползва от останалия код, а видът му определя как
        # се смята краят: веднъж създаден, планът не става друг.
        if obj is None:
            return ()
        fixed = ("code", "audience", "billing")
        # От дните на плана се смята краят на всяко включено платено — всеки
        # път наново. Докато планът има купувачи, те не се сменят: иначе една
        # промяна тук би скъсила или удължила вече платеното. Прави се копие.
        # Цената остава за промяна — тя важи само за следващите.
        if Plan.objects.get(pk=obj.pk).features_locked:
            fixed += PLAN_DAYS
        return fixed

    def get_fieldsets(self, request, obj=None):
        fieldsets = super().get_fieldsets(request, obj)
        if obj is not None and Plan.objects.get(pk=obj.pk).features_locked:
            (name, options), *rest = fieldsets
            return [(name, {**options, "description": LOCKED_DAYS}), *rest]
        return fieldsets

    def get_queryset(self, request):
        active = Count("entitlements", filter=Q(entitlements__status__in=SWITCHED_ON))
        return super().get_queryset(request).annotate(active_count=active)

    @admin.display(description=_("Active entitlements"), ordering="active_count")
    def active_entitlements(self, plan):
        return plan.active_count

    @admin.action(description=_("Clone plan — make a copy and edit the copy"), permissions=["add"])
    def clone(self, request, queryset):
        for plan in queryset:
            try:
                copy = services.clone_plan(plan)
            except ValidationError as error:
                self.message_user(request, f"{plan.code}: {error.messages[0]}", messages.WARNING)
                continue
            self.message_user(
                request,
                _("Plan %(old)s was copied as %(new)s. Edit the copy.")
                % {"old": plan.code, "new": copy.code},
                messages.SUCCESS,
            )


class EntitlementForm(ReasonedForm):
    """Формата на включеното платено: всяка важна промяна иска причина."""

    watched = LOGGED_FIELDS

    def reason_needed(self) -> bool:
        if self.instance.pk is None:
            # Нов запис: заявката сама не е действие; включването е.
            status = self.cleaned_data.get("status")
            return logged_action(None, status) is not None
        return super().reason_needed()


@admin.register(Entitlement)
class EntitlementAdmin(admin.ModelAdmin):
    """Включване на платено на ръка: план, на кого, от кога до кога и защо.

    Всяко включване, спиране, връщане на пари и всяка промяна на датите или
    парите оставя ред в дневника на действията — кой, какво точно и защо
    (причината се пише във формата и без нея записът не става). Планът и на
    кого е включен не се сменят след първия запис. Включено платено не се
    трие оттук: спира се. Отива си само заедно със сватбата, когато тя бъде
    изтрита — следата за парите остава в дневника.
    """

    form = EntitlementForm

    list_display = (
        "plan",
        "wedding",
        "business",
        "status",
        "starts_at",
        "ends_at",
        "source",
        "granted_by",
    )
    list_filter = ("status", "source", "plan")
    list_select_related = ("plan", "wedding", "business", "granted_by")
    search_fields = ("wedding__title", "business__name", "payment_ref", "note")
    autocomplete_fields = ("plan", "wedding", "business", "paid_by")
    readonly_fields = ("granted_by", "activated_at", "created_at", "updated_at")
    fieldsets = (
        (None, {"fields": ("plan", "wedding", "business", "status", "source")}),
        (_("Validity"), {"fields": ("starts_at", "ends_at", "covered_date", "date_changes")}),
        (_("Payment"), {"fields": ("amount", "payment_ref", "paid_by", "note")}),
        (_("Log of actions"), {"fields": ("reason",)}),
        (_("Record"), {"fields": ("granted_by", "activated_at", "created_at", "updated_at")}),
    )

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        return (*readonly, *FIXED_ONCE_CREATED) if obj else readonly

    def has_delete_permission(self, request, obj=None):
        # От своята страница и от своя списък включеното платено не се трие
        # от никого — спира се, с причина. Изтриването на самата сватба (от
        # нейната страница) го отнася със себе си, както и досега.
        opts = self.opts
        match = getattr(request, "resolver_match", None)
        own_pages = f"{opts.app_label}_{opts.model_name}_"
        if match is None or (match.url_name or "").startswith(own_pages):
            return False
        return super().has_delete_permission(request, obj)

    def save_model(self, request, obj, form, change):
        # Кой е включил платеното се записва само; никой не го пише на ръка.
        if obj.granted_by_id is None:
            obj.granted_by = request.user
        before = None
        if change:
            before = Entitlement.objects.filter(pk=obj.pk).values(*LOGGED_FIELDS).first()
        super().save_model(request, obj, form, change)

        # Какво е сменено спрямо записаното преди това.
        changes = []
        if before is not None:
            for name in LOGGED_FIELDS:
                new = obj.serializable_value(name)
                if not _same(before[name], new):
                    changes.append((name, before[name], new))
        was = before["status"] if before else None

        # В дневника на действията: включване, спиране, върнати пари — и всяка
        # друга промяна на датите или парите. Кой, какво точно и защо
        # (причината от формата). Записът и редът в дневника стават заедно —
        # страницата работи в една операция.
        action = logged_action(was, obj.status)
        if action is None and changes:
            action = AdminAction.ENTITLEMENT_CHANGED
        if action:
            AdminAction.record(
                actor=request.user,
                action=action,
                target=obj,
                reason=form.cleaned_data.get("reason", ""),
                details=describe(obj, changes),
            )
        # Платеното е станало действащо: собственикът получава писмо — веднъж.
        if obj.status == EntitlementStatus.ACTIVE and was != EntitlementStatus.ACTIVE:
            services.tell_paid_part_is_on(obj)
