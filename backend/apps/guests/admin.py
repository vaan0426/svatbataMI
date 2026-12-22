from django.contrib import admin

from .models import Guest, Invitation


@admin.register(Invitation)
class InvitationAdmin(admin.ModelAdmin):
    list_display = ("recipient_name", "wedding", "sent_at", "opened_at")
    search_fields = ("recipient_name", "email", "wedding__title")
    readonly_fields = ("token",)


@admin.register(Guest)
class GuestAdmin(admin.ModelAdmin):
    list_display = ("full_name", "wedding", "rsvp", "table")
    list_filter = ("rsvp", "side")
    search_fields = ("full_name", "email", "wedding__title")
