"""Залите, подредбите, масите и менютата през адресите.

Фирмата, залата, подредбата и менюто идват от адреса, никога от заявката —
затова тук са само за гледане.
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.fields import empty

from .models import Hall, HallLayout, HallTable, Menu, MenuItem

# Границите на целите числа в базата на сървъра. Казани са тук, защото малката
# база на компютъра приема и по-големи, а PostgreSQL спира с грешка.
SMALL_MAX = 32_767
WHOLE = {"min_value": 0, "max_value": 2_147_483_647}
SMALL_WHOLE = {"min_value": 0, "max_value": SMALL_MAX}


class KeptBooleanField(serializers.BooleanField):
    """Да/не, което не става „не“ само защото го няма във формуляр: неизпратено,
    то остава каквото е (а при нов ред — каквото е по подразбиране в модела)."""

    default_empty_html = empty


class UniqueInParent:
    """Име, което не се повтаря в горния ред (залата, подредбата)."""

    def check_unique(self, field, value, message):
        view = self.context["view"]
        parent_field = view.parent_field
        if self.instance is not None:
            parent = getattr(self.instance, parent_field)
        else:
            parent = view.parent
        others = self.Meta.model.objects.filter(**{parent_field: parent, field: value})
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(message)
        return value


class HallTableSerializer(UniqueInParent, serializers.ModelSerializer):
    is_head = KeptBooleanField(required=False)

    class Meta:
        model = HallTable
        fields = [
            "id",
            "layout",
            "label",
            "shape",
            "seats",
            "x_cm",
            "y_cm",
            "rotation_deg",
            "is_head",
        ]
        read_only_fields = ["id", "layout"]
        extra_kwargs = {
            "seats": {"min_value": 1, "max_value": SMALL_MAX},
            "x_cm": WHOLE,
            "y_cm": WHOLE,
            "rotation_deg": {"min_value": -SMALL_MAX, "max_value": SMALL_MAX},
        }

    def validate_label(self, value):
        return self.check_unique(
            "label", value, _("This layout already has a table with this number.")
        )


class HallLayoutSerializer(UniqueInParent, serializers.ModelSerializer):
    tables = HallTableSerializer(many=True, read_only=True)
    # Местата в подредбата: сборът от местата на масите ѝ.
    capacity = serializers.SerializerMethodField()

    class Meta:
        model = HallLayout
        fields = ["id", "hall", "name", "capacity", "tables"]
        read_only_fields = ["id", "hall"]

    def get_capacity(self, layout) -> int:
        return sum(table.seats for table in layout.tables.all())

    def validate_name(self, value):
        return self.check_unique("name", value, _("This hall already has a layout with this name."))


class HallSerializer(serializers.ModelSerializer):
    layouts = HallLayoutSerializer(many=True, read_only=True)

    class Meta:
        model = Hall
        fields = [
            "id",
            "name",
            "description",
            "rental_price",
            "min_spend",
            "width_cm",
            "length_cm",
            "layouts",
        ]
        read_only_fields = ["id"]
        extra_kwargs = {"width_cm": WHOLE, "length_cm": WHOLE}


class MenuItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuItem
        fields = ["id", "menu", "course", "name", "description", "order"]
        read_only_fields = ["id", "menu"]
        extra_kwargs = {"order": SMALL_WHOLE}


class MenuSerializer(serializers.ModelSerializer):
    items = MenuItemSerializer(many=True, read_only=True)
    is_active = KeptBooleanField(required=False)

    class Meta:
        model = Menu
        fields = ["id", "name", "description", "price_per_person", "is_active", "items"]
        read_only_fields = ["id"]


class AmenitiesSerializer(serializers.Serializer):
    """Каквото собственикът отбелязва сам; местата и цената се смятат."""

    has_garden = serializers.BooleanField(required=False)
    has_parking = serializers.BooleanField(required=False)
