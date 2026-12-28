from django import forms
from django.contrib import admin
from django.utils.translation import gettext_lazy as _

from apps.core.allergens import ALLERGENS

from .models import Hall, HallLayout, HallTable, Menu, MenuItem, VenueTerms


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


class MenuItemForm(forms.ModelForm):
    # Отметки вместо поле с JSON: не може да се сбърка код.
    allergens = forms.MultipleChoiceField(
        label=_("allergens"),
        choices=ALLERGENS,
        required=False,
        widget=forms.CheckboxSelectMultiple,
    )

    class Meta:
        model = MenuItem
        fields = ["course", "name", "description", "allergens", "order"]


class MenuItemInline(admin.TabularInline):
    model = MenuItem
    form = MenuItemForm
    extra = 0


@admin.register(Menu)
class MenuAdmin(admin.ModelAdmin):
    list_display = ("name", "business", "variant", "price_per_person", "is_active")
    list_filter = ("is_active", "variant")
    search_fields = ("name", "business__name")
    # Отметката е дума на собственика на ресторанта — екипът само я вижда.
    readonly_fields = ("allergens_confirmed_at",)
    inlines = [MenuItemInline]


@admin.register(VenueTerms)
class VenueTermsAdmin(admin.ModelAdmin):
    list_display = (
        "business",
        "own_drinks",
        "outside_cake",
        "outside_catering",
        "final_count_days",
        "has_kitchen",
    )
    list_filter = ("own_drinks", "outside_cake", "outside_catering", "has_kitchen")
    search_fields = ("business__name",)
    list_select_related = ("business",)
