"""Запитванията, офертите и разговорите в таблото: само за главния администратор.

Запитването изброява фирмите си; разговорът и офертата на всяка са на
страницата на нейния ред („получател“).
"""

from django.contrib import admin
from django.utils.translation import gettext_lazy as _

from apps.core.admin_tools import SuperuserOnly

from .models import Inquiry, InquiryRecipient, Message, Offer


class RecipientInline(SuperuserOnly, admin.TabularInline):
    model = InquiryRecipient
    extra = 0
    fields = ("business", "status", "first_reply_at")
    readonly_fields = ("first_reply_at",)
    show_change_link = True


class OfferInline(SuperuserOnly, admin.StackedInline):
    model = Offer
    extra = 0


class MessageInline(SuperuserOnly, admin.TabularInline):
    model = Message
    extra = 0
    raw_id_fields = ("sender",)


class UnansweredFilter(admin.SimpleListFilter):
    """Без отговор — към него води числото на началната страница на таблото."""

    title = _("answer")
    parameter_name = "unanswered"

    def lookups(self, request, model_admin):
        return [("1", _("Without an answer"))]

    def queryset(self, request, queryset):
        return queryset.unanswered() if self.value() == "1" else queryset


@admin.register(Inquiry)
class InquiryAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("wedding", "category", "event_date", "guests_count", "is_open", "created_at")
    list_filter = (UnansweredFilter, "category", "is_open")
    search_fields = ("wedding__title", "message")
    # Задачата не се сменя от тук: смяната би показала скрито запитване и
    # сделката му на другия от двойката (visibility.py, deals/tracks.py).
    readonly_fields = ("task",)
    inlines = [RecipientInline]


@admin.register(InquiryRecipient)
class InquiryRecipientAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("business", "inquiry", "status", "first_reply_at", "created_at")
    list_filter = ("status",)
    ordering = ("-created_at", "-id")
    list_select_related = ("business", "inquiry__wedding")
    search_fields = ("business__name", "inquiry__wedding__title")
    raw_id_fields = ("inquiry",)
    inlines = [OfferInline, MessageInline]


@admin.register(Offer)
class OfferAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("recipient", "final_price", "currency", "status", "valid_until")
    list_filter = ("status",)
    list_select_related = ("recipient__business", "recipient__inquiry__wedding")
    search_fields = ("recipient__business__name", "recipient__inquiry__wedding__title")
    raw_id_fields = ("recipient",)
