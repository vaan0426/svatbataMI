"""Гостите и поканите в таблото: само за главния администратор."""

from django.contrib import admin

from apps.core.admin_tools import SuperuserOnly

from .models import Guest, Invitation


@admin.register(Invitation)
class InvitationAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("recipient_name", "wedding", "sent_at", "opened_at")
    search_fields = ("recipient_name", "email", "wedding__title")
    # Личната връзка (token) не се показва никъде в таблото — нито за четене,
    # нито за търсене: с нея всеки би отворил поканата вместо госта.
    # Затова полетата са изброени едно по едно и тя не е сред тях.
    fields = ("wedding", "recipient_name", "email", "phone", "message", "sent_at", "opened_at")

    def lookup_allowed(self, lookup, value, request):
        # И отсяването през адреса би я издало — буква по буква.
        if lookup.split("__", 1)[0] == "token":
            return False
        return super().lookup_allowed(lookup, value, request)


@admin.register(Guest)
class GuestAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ("full_name", "wedding", "rsvp", "table")
    list_filter = ("rsvp", "side")
    search_fields = ("full_name", "email", "wedding__title")
    autocomplete_fields = ("user",)
    # Семействата не се показват на екипа.
    exclude = ("household",)

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        # Човек със семейство не се мести в друга сватба: проверката на модела
        # би сочила поле, което формата тук няма.
        return (*readonly, "wedding") if obj and obj.household_id else readonly
