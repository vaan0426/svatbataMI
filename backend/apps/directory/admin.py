from django.contrib import admin, messages
from django.contrib.admin import helpers
from django.db import transaction
from django.urls import reverse
from django.utils import formats, timezone
from django.utils.html import format_html, format_html_join
from django.utils.safestring import mark_safe
from django.utils.text import capfirst
from django.utils.translation import gettext_lazy as _
from django.utils.translation import ngettext

from apps.core.admin_tools import ReasonedForm, ask_reason, is_superuser
from apps.core.models import AdminAction

from . import approval, page_changes, places
from .coverage import reach_of
from .models import (
    Business,
    BusinessPhoto,
    BusinessStatus,
    BusyDate,
    CategoryPolicy,
    City,
    CoverageScope,
    PageChange,
    PageChangeState,
    PlaceSource,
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
    readonly_fields = ("price_shown",)
    # Описанието е накрая: полето му е широко и изкарваше цената извън екрана.
    fields = ("name", "price_shown", "price", "unit", "is_active", "order", "description")

    @admin.display(description=_("price as shown"))
    def price_shown(self, obj):
        """Как стои цената на страницата — празно поле само по себе си не казва нищо."""
        if obj.pk is None:
            return "—"
        if obj.price is None:
            return _("On request (no price)")
        return f"{obj.price} {obj.business.currency} {obj.get_unit_display()}"

    def get_formset(self, request, obj=None, **kwargs):
        kwargs.setdefault("help_texts", {})["price"] = _(
            "Leave empty for a service priced on request."
        )
        return super().get_formset(request, obj, **kwargs)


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


# Кодовете на places.check_pin с думи за екипа.
PIN_ERRORS = {
    "place_incomplete": _("Give both numbers or leave both empty."),
    "place_outside_country": _(
        "The point is outside the country of the town. Check that the two numbers are "
        "not swapped."
    ),
    "place_too_far": _("The point is more than %(km)s km from the centre of the town."),
}


class BusinessForm(ReasonedForm):
    """Смяната на собственика на фирма иска писмена причина.

    Точка, поставена или сменена тук, минава през същата проверка като тази на
    самата фирма (places.check_pin).
    """

    watched = ("owner",)

    def reason_needed(self) -> bool:
        # Нова фирма получава първия си собственик: няма какво да се обяснява.
        return self.instance.pk is not None and super().reason_needed()

    def clean(self):
        cleaned = super().clean()
        town = cleaned.get("city")
        numbers = ("latitude", "longitude")
        # Само пипнатите числа: стара точка не пречи да се смени друго поле.
        # Числата на примерна фирма са измислени и не се проверяват.
        if (
            town is not None
            and not self.instance.is_demo
            and set(numbers) & set(self.changed_data)
            and all(name in cleaned for name in numbers)
        ):
            code = places.check_pin(town, cleaned["latitude"], cleaned["longitude"])
            if code:
                self.add_error("latitude", PIN_ERRORS[code] % {"km": places.max_km()})
        return cleaned


class PlaceSourceFilter(admin.SimpleListFilter):
    """Отсяване по това откъде е мястото на картата — и „няма точно място“."""

    title = _("where the place comes from")
    parameter_name = "place"
    NONE = "none"

    def lookups(self, request, model_admin):
        return [*PlaceSource.choices, (self.NONE, _("No exact place"))]

    def queryset(self, request, queryset):
        value = self.value()
        if value == self.NONE:
            return queryset.filter(place_source="")
        if value in PlaceSource.values:
            return queryset.filter(place_source=value)
        return queryset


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


class CoverageMixin:
    """Докъде работи фирмата — само за четене: сменя го самата фирма от сайта."""

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        return readonly if obj is None else (*readonly, "works_where")

    @admin.display(description=_("where it works"))
    def works_where(self, obj):
        reach = reach_of(obj)
        if reach is None:
            return "—"
        words = CoverageScope(reach["scope"]).label
        towns = ", ".join(town.name for town in reach["towns"])
        return f"{words}: {towns}"


def _what_changes(business, change):
    """Всеки сменен ред: какво, от → на. Всичко от фирмата минава екранирано."""
    return _lines(page_changes.as_lines(business, change))


def _lines(lines):
    """Всеки ред на свой ред; всичко, което не е сглобено тук, минава екранирано."""
    return format_html_join(mark_safe("<br>"), "{}", ((line,) for line in lines))


def _side(name: str, value: str) -> str:
    return f"{page_changes.field_label(name)}: {value or _('(empty)')}"


def _moment(value) -> str:
    return formats.date_format(timezone.localtime(value), "DATETIME_FORMAT")


class WaitingChangeMixin:
    """Чакащата промяна на страницата на фирмата, с връзка към списъка с тях."""

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        if obj is None or page_changes.waiting_for(obj) is None:
            return readonly
        return (*readonly, "waiting_change")

    @admin.display(description=_("waiting change"))
    def waiting_change(self, obj):
        change = page_changes.waiting_for(obj)
        if change is None:
            return "—"
        return format_html(
            '{}<br><a href="{}">{}</a>',
            _what_changes(obj, change),
            reverse("admin:directory_pagechange_changelist"),
            _("See it in the list of waiting changes"),
        )


def warn_hidden(modeladmin, request, chosen):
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
        modeladmin.message_user(request, warning % {"names": names}, messages.WARNING)


@admin.register(Business)
class BusinessAdmin(
    SentForApprovalMixin,
    BusyDaysLinkMixin,
    CoverageMixin,
    WaitingChangeMixin,
    admin.ModelAdmin,
):
    """Фирмите в таблото.

    Чия е фирмата, решава само главният администратор: за останалите от
    екипа собственикът е само за гледане — иначе човек от екипа би направил
    чужда страница своя и би получавал запитванията ѝ. Смяната на собственика
    иска писмена причина и оставя ред в дневника на действията.

    Състоянието се сменя само с трите действия (одобряване, връщане, скриване):
    с писмена причина, която отива и при собственика с писмо.

    Мястото на картата: двете числа се пишат и на ръка; откъде са и какво е
    търсено по адреса се вижда само за четене (apps/directory/places.py).
    """

    form = BusinessForm
    list_display = ("name", "category", "city", "status", "is_demo", "owner")
    list_filter = ("status", "is_demo", "category", "city", PlaceSourceFilter)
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

    def get_deleted_objects(self, objs, request):
        """Чакащата или върнатата промяна си отива с фирмата.

        Отделно право за триенето ѝ няма (PageChangeAdmin не позволява да се
        трие сама), а без това Django отказва да изтрие и самата фирма.
        """
        to_delete, counts, perms_needed, protected = super().get_deleted_objects(
            objs, request
        )
        own = str(PageChange._meta.verbose_name)
        perms_needed = {name for name in perms_needed if str(name) != own}
        return to_delete, counts, perms_needed, protected

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        if obj is not None:
            # Какво се проверява преди одобряване — за вида на тази фирма.
            readonly = (*readonly, "checklist")
        # Откъде е мястото на картата; за записана фирма — и последните търсения.
        readonly = (*readonly, "place_from", *(("place_lookups_made",) if obj else ()))
        return readonly if is_superuser(request) else (*readonly, "owner")

    def get_form(self, request, obj=None, change=False, **kwargs):
        kwargs.setdefault("help_texts", {})["latitude"] = _(
            "Change the two numbers to place the pin by hand. Empty both to take the "
            "place from the address again."
        )
        return super().get_form(request, obj, change=change, **kwargs)

    @admin.display(description=_("where the place comes from"))
    def place_from(self, obj):
        return obj.get_place_source_display() or _("No exact place")

    @admin.display(description=_("last look-ups of the address"))
    def place_lookups_made(self, obj):
        rows = list(obj.place_lookups.filter(repeat=False).order_by("-id")[:5])
        searches = [
            format_html(
                "{} — {} — {}",
                formats.localize(timezone.localtime(row.asked_at)),
                row.query,
                row.get_outcome_display(),
            )
            for row in rows
        ]
        lines = [*self._place_notes(obj, rows), *searches]
        return format_html_join(mark_safe("<br>"), "{}", ((line,) for line in lines))

    def _place_notes(self, obj, rows) -> list[str]:
        """Какво да знае екипът освен търсенията: защо няма ново и какво следва."""
        if obj.is_demo:
            return [_("Sample firms are never looked up.")]
        state = places.place_state(obj)
        if not state["has_place"] and state["reason"] == places.NO_NUMBER:
            return [_("The address has no house number, so it is not sent anywhere.")]
        notes = []
        limit = places.stopped_by_the_day_limit(obj)
        if limit is not None:
            notes.append(
                _(
                    "The limit of look-ups for one day (%(limit)s) is reached. Place the "
                    "pin by hand or save the firm again after 24 hours."
                )
                % {"limit": limit}
            )
        # Сегашният адрес не е сред показаните: може да е отговорен по-рано.
        query = places.place_query(obj.address, obj.city.name)
        listed = {(row.city_id, row.query) for row in rows}
        earlier = None
        if query and (obj.city_id, query) not in listed and obj.place_source != "manual":
            earlier = places.saved_answer(obj.city_id, query)
        if earlier is not None:
            notes.append(
                _(
                    "This address was not sent again: an earlier look-up of the same "
                    "address answered “%(outcome)s”."
                )
                % {"outcome": earlier.get_outcome_display()}
            )
        elif not rows:
            notes.append(_("The address has not been looked up."))
        return notes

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
        if change:
            self._drop_settled_change(request, obj)
        if change and old_owner != obj.owner_id:
            AdminAction.record(
                actor=request.user,
                action=AdminAction.BUSINESS_OWNER_CHANGED,
                target=obj,
                reason=form.cleaned_data.get("reason", ""),
                details=f"owner: user #{old_owner} → user #{obj.owner_id}",
            )

    def _drop_settled_change(self, request, obj):
        dropped = approval.drop_settled_change(obj)
        if dropped == PageChangeState.WAITING:
            text = _(
                "The change this firm asked for is already on its page, so it no longer "
                "waits for a decision."
            )
        elif dropped:
            text = _(
                "The change returned earlier is already on the page of this firm, so it "
                "is no longer kept."
            )
        else:
            return
        self.message_user(request, text, messages.WARNING)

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

        results = {
            approval.DONE: [],
            approval.SAME: [],
            approval.REFUSED: [],
            approval.CHANGE_WAITS: [],
        }
        # Вече одобрени, с чакаща промяна: „Одобряване“ на фирмата не я решава.
        still_waiting = []
        chosen = []
        with transaction.atomic():
            # По номер, както в PageChangeAdmin._decide: двама от екипа заключват
            # едни и същи фирми в един ред и не се чакат взаимно.
            for business in queryset.order_by("pk"):
                # Номерата се събират тук: след записа филтърът на списъка
                # може вече да не намира фирмата.
                chosen.append(business.pk)
                result = approval.decide(business.pk, to, actor=request.user, reason=reason)
                results[result].append(business.name)
                if result == approval.DONE:
                    self.log_change(request, business, note % {"reason": reason})
                elif result == approval.SAME and to == BusinessStatus.APPROVED:
                    if page_changes.waiting_for(business) is not None:
                        still_waiting.append(business.name)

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
        waits = results[approval.CHANGE_WAITS] + still_waiting
        if waits:
            text = _(
                "A change of these firms is waiting. Decide it first in “Waiting "
                "changes”: %(names)s"
            )
            names = ", ".join(sorted(waits))
            self.message_user(request, text % {"names": names}, messages.WARNING)
        if to == BusinessStatus.APPROVED:
            warn_hidden(self, request, chosen)


@admin.register(PageChange)
class PageChangeAdmin(admin.ModelAdmin):
    """Чакащи промени: нови име, град или адрес на одобрени фирми.

    Само списък: сегашното и новото в две колони една до друга и две действия — одобряване и
    връщане, с писмена причина. Редът е точно тази версия: ако фирмата я е
    сменила или отказала, нейният номер вече го няма и нищо не се одобрява
    невидяно. Правата са тези за фирмите (directory.view_business и
    change_business) — без отделни.
    """

    list_display = ("firm", "on_the_page", "asked", "since")
    list_display_links = None
    ordering = ("waiting_since", "id")
    actions = ["approve_changes", "return_changes"]

    def changelist_view(self, request, extra_context=None):
        # Готовото заглавие на Django би било „Изберете чакаща промяна за промяна“.
        title = capfirst(self.opts.verbose_name_plural)
        return super().changelist_view(request, {"title": title, **(extra_context or {})})

    def get_queryset(self, request):
        waiting = super().get_queryset(request).filter(pk__in=page_changes.to_decide())
        return waiting.select_related("business__city", "business__owner", "city")

    def has_module_permission(self, request):
        return self.has_view_permission(request)

    def has_view_permission(self, request, obj=None):
        return request.user.has_perm("directory.view_business")

    def has_change_permission(self, request, obj=None):
        # Няма форма за промяна: само действията от списъка.
        return obj is None and request.user.has_perm("directory.change_business")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description=_("firm"))
    def firm(self, obj):
        url = reverse("admin:directory_business_change", args=[obj.business_id])
        return format_html('<a href="{}">{}</a>', url, obj.business.name)

    @admin.display(description=_("on the page now"))
    def on_the_page(self, obj):
        rows = page_changes.differences(obj.business, obj)
        return _lines(_side(name, before) for name, before, _after in rows)

    @admin.display(description=_("the new one"))
    def asked(self, obj):
        rows = page_changes.differences(obj.business, obj)
        lines = [_side(name, after) for name, _before, after in rows]
        if page_changes.moves_place(obj.business, obj) and obj.latitude is not None:
            point = f"{obj.latitude:.5f}, {obj.longitude:.5f}"
            lines.append(_("point on the map: %(point)s") % {"point": point})
        if obj.replaced:
            # Знакът стои при самото ново: екипът да не реши по стар спомен.
            times = ngettext(
                "%(count)d time", "%(count)d times", obj.replaced
            ) % {"count": obj.replaced}
            lines.append(
                format_html("<strong>{}: {}</strong>", _("changed while waiting"), times)
            )
        return _lines(lines)

    @admin.display(description=_("waiting since"), ordering="waiting_since")
    def since(self, obj):
        lines = [_moment(obj.waiting_since)]
        if obj.sent_at != obj.waiting_since:
            lines.append(_("last sent: %(date)s") % {"date": _moment(obj.sent_at)})
        return _lines(lines)

    @admin.action(
        description=_("Approve the change — show the new details"), permissions=["change"]
    )
    def approve_changes(self, request, queryset):
        return self._decide(request, queryset, approve=True)

    @admin.action(
        description=_("Return the change — keep the old details"), permissions=["change"]
    )
    def return_changes(self, request, queryset):
        return self._decide(request, queryset, approve=False)

    def _decide(self, request, queryset, *, approve: bool):
        if approve:
            name, title = "approve_changes", _("Approve the change — show the new details")
            note = _("Approved. Reason: %(reason)s")
        else:
            name, title = "return_changes", _("Return the change — keep the old details")
            note = _("Returned for corrections. Reason: %(reason)s")

        # Избраните номера, както са пратени: сменена или отказана промяна вече
        # не е в списъка и трябва да се каже, а не да се подмине.
        posted = set(request.POST.getlist(helpers.ACTION_CHECKBOX_NAME))
        rows = list(queryset)
        stale = len(posted - {str(row.pk) for row in rows})
        if not rows:
            self._say_gone(request, stale)
            return None

        reason, page = ask_reason(
            self,
            request,
            rows,
            action=name,
            title=title,
            note=_("The reason is also sent to the owner of the firm by e-mail."),
        )
        if page is not None:
            self._say_gone(request, stale)
            return page

        done = []
        with transaction.atomic():
            # По фирма, както в BusinessAdmin._decide (виж бележката там).
            for row in sorted(rows, key=lambda row: row.business_id):
                result = approval.decide_change(
                    row.pk, approve=approve, actor=request.user, reason=reason
                )
                if result == approval.DONE:
                    done.append(row.business_id)
                    self.log_change(request, row.business, note % {"reason": reason})
                else:
                    stale += 1

        if done:
            if approve:
                text = ngettext(
                    "The new details of %(count)d firm were approved.",
                    "The new details of %(count)d firms were approved.",
                    len(done),
                )
            else:
                text = ngettext(
                    "The change of %(count)d firm was returned; its page stays as it was.",
                    "The changes of %(count)d firms were returned; their pages stay as "
                    "they were.",
                    len(done),
                )
            self.message_user(request, text % {"count": len(done)}, messages.SUCCESS)
        self._say_gone(request, stale)
        if approve:
            warn_hidden(self, request, done)
        return None

    def _say_gone(self, request, count: int):
        if not count:
            return
        text = ngettext(
            "%(count)d change is no longer waiting: the firm changed or withdrew it, "
            "someone already decided it, or the page already has the same details. Look "
            "at the list again.",
            "%(count)d changes are no longer waiting: the firms changed or withdrew them, "
            "someone already decided them, or the pages already have the same details. "
            "Look at the list again.",
            count,
        )
        self.message_user(request, text % {"count": count}, messages.WARNING)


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
