from django.contrib import admin

from .models import Hall, HallLayout, HallTable, Menu, MenuItem


class HallLayoutInline(admin.TabularInline):
    model = HallLayout
    extra = 0
    show_change_link = True


@admin.register(Hall)
class HallAdmin(admin.ModelAdmin):
    list_display = ("name", "business", "rental_price", "min_spend")
    search_fields = ("name", "business__name")
    inlines = [HallLayoutInline]


class HallTableInline(admin.TabularInline):
    model = HallTable
    extra = 0


@admin.register(HallLayout)
class HallLayoutAdmin(admin.ModelAdmin):
    list_display = ("name", "hall", "capacity")
    search_fields = ("name", "hall__name", "hall__business__name")
    inlines = [HallTableInline]


class MenuItemInline(admin.TabularInline):
    model = MenuItem
    extra = 0


@admin.register(Menu)
class MenuAdmin(admin.ModelAdmin):
    list_display = ("name", "business", "price_per_person", "is_active")
    list_filter = ("is_active",)
    search_fields = ("name", "business__name")
    inlines = [MenuItemInline]
