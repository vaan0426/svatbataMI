"""Сватбите в таблото: екипът вижда само най-общото и бройки.

Хората с достъп, задачите, точната дата, парите и ресторантът не се показват
тук на никого. Гостите, поканите, запитванията и сметката имат свои страници,
които вижда само главният администратор.
"""

from django.contrib import admin
from django.db.models import Count, IntegerField, OuterRef, Subquery
from django.db.models.functions import Coalesce
from django.utils.formats import date_format
from django.utils.translation import gettext_lazy as _

from apps.core.admin_tools import SuperuserOnly, is_superuser

from .models import PartnerInvitation, Wedding

# Какво се брои за всяка сватба: име на връзката от сватбата -> надпис на колоната.
COUNTED = {
    "guests": _("Guests"),
    "invitations": _("Invitations"),
    "members": _("People with access"),
    "tasks": _("Tasks"),
    "inquiries": _("Inquiries"),
}


def number_of(related_name):
    """Брой свързани редове за сватбата — като израз в заявката, без да се четат самите редове."""
    rows = Wedding._meta.get_field(related_name).related_model.objects
    if related_name == "guests":
        # Редовете на самите младоженци не са гости.
        rows = rows.without_partners()
    numbers = (
        rows.filter(wedding=OuterRef("pk"))
        .order_by()
        .values("wedding")
        .annotate(number=Count("pk"))
        .values("number")
    )
    return Coalesce(Subquery(numbers, output_field=IntegerField()), 0)


def count_column(related_name):
    @admin.display(description=COUNTED[related_name], ordering=f"number_of_{related_name}")
    def column(self, wedding):
        # Нова, още незаписана сватба няма бройки.
        return getattr(wedding, f"number_of_{related_name}", None)

    return column


@admin.register(Wedding)
class WeddingAdmin(admin.ModelAdmin):
    list_display = ("title", "city", "month", "owner", *(f"{name}_count" for name in COUNTED))
    list_filter = ("city",)
    search_fields = ("title", "owner__email")
    # Най-новите най-отгоре — и в списъка, и при търсене от друга страница.
    ordering = ("-id",)
    autocomplete_fields = ("owner", "city")
    fields = list_display
    readonly_fields = ("month", *(f"{name}_count" for name in COUNTED))

    guests_count = count_column("guests")
    invitations_count = count_column("invitations")
    members_count = count_column("members")
    tasks_count = count_column("tasks")
    inquiries_count = count_column("inquiries")

    def get_queryset(self, request):
        numbers = {f"number_of_{name}": number_of(name) for name in COUNTED}
        return super().get_queryset(request).annotate(**numbers)

    @admin.display(description=_("Month"), ordering="date")
    def month(self, wedding):
        # Само месецът и годината: точният ден не е работа на екипа.
        return date_format(wedding.date, "YEAR_MONTH_FORMAT") if wedding.date else None

    def lookup_allowed(self, lookup, value, request):
        # Отсяването през адреса също е гледане: става само по показаното,
        # не и по точната дата, парите или ресторанта.
        if lookup.split("__", 1)[0] not in {"title", "city", "owner"}:
            return False
        return super().lookup_allowed(lookup, value, request)

    # Човек от екипа с право да гледа сватбите само ги гледа. Добавя, променя
    # и трие единствено главният администратор — и той само името, града и
    # собственика.
    def has_add_permission(self, request):
        return is_superuser(request)

    def has_change_permission(self, request, obj=None):
        return is_superuser(request)

    def has_delete_permission(self, request, obj=None):
        return is_superuser(request)


@admin.register(PartnerInvitation)
class PartnerInvitationAdmin(SuperuserOnly, admin.ModelAdmin):
    """Поканите към другия от двойката — само главният администратор и само за гледане.

    Имейлът е лични данни, написани от потребител. Връзката и nonce, от което тя се
    смята, не се показват никъде и по тях не се отсява.
    """

    list_display = ("wedding", "email", "state", "created_at", "expires_at")
    list_filter = ("state",)
    list_select_related = ("wedding",)
    ordering = ("-id",)
    search_fields = ()
    fields = (
        "wedding",
        "email",
        "state",
        "invited_by",
        "accepted_by",
        "created_at",
        "expires_at",
        "closed_at",
    )
    readonly_fields = fields

    def lookup_allowed(self, lookup, value, request):
        if lookup.split("__", 1)[0] == "nonce":
            return False
        return super().lookup_allowed(lookup, value, request)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
