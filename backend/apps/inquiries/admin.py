"""Запитванията, офертите и разговорите в таблото: само за главния администратор."""

from django.contrib import admin
from django.utils.translation import gettext_lazy as _

from apps.core.admin_tools import SuperuserOnly

from .models import Inquiry, Message, Offer


class OfferInline(SuperuserOnly, admin.TabularInline):
    model = Offer
    extra = 0


class MessageInline(SuperuserOnly, admin.TabularInline):
    model = Message
    extra = 0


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
    filter_horizontal = ("businesses",)
    inlines = [OfferInline, MessageInline]


@admin.register(Offer)
class OfferAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("business", "inquiry", "price", "currency", "status", "valid_until")
    list_filter = ("status",)
    search_fields = ("business__name", "inquiry__wedding__title")
