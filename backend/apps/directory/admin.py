from django.contrib import admin
from django.utils.translation import gettext_lazy as _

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


@admin.register(Business)
class BusinessAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "city", "is_approved", "owner")
    list_filter = ("is_approved", "category", "city")
    search_fields = ("name", "address", "owner__email")
    autocomplete_fields = ("owner", "city")
    inlines = [BusinessPhotoInline, ServicePackageInline, BusyDateInline]
    actions = ["approve", "hide"]

    @admin.action(description=_("Approve — show to couples"))
    def approve(self, request, queryset):
        queryset.update(is_approved=True)

    @admin.action(description=_("Hide from couples"))
    def hide(self, request, queryset):
        queryset.update(is_approved=False)
