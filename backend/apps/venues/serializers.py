"""Залите, подредбите, масите, менютата и условията през адресите.

Фирмата, залата, подредбата и менюто идват от адреса, никога от заявката —
затова тук са само за гледане.

Алергените на ястията се виждат от всеки само при отметка „алергените са
проверени“: непроверени отбелязвания не бива да изглеждат като обещание.
Преди отметката ги вижда само собственикът.
"""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.fields import empty

from apps.core.allergens import clean_allergens

from .models import Hall, HallLayout, HallTable, Menu, MenuItem, VenueTerms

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
    """Залата, както я вижда и записва собственикът."""

    layouts = HallLayoutSerializer(many=True, read_only=True)
    prices_public = KeptBooleanField(required=False)

    class Meta:
        model = Hall
        fields = [
            "id",
            "name",
            "description",
            "rental_price",
            "min_spend",
            "prices_public",
            "width_cm",
            "length_cm",
            "layouts",
        ]
        read_only_fields = ["id"]
        extra_kwargs = {"width_cm": WHOLE, "length_cm": WHOLE}


class PublicHallSerializer(HallSerializer):
    """Залата за хората извън фирмата.

    Без разрешение на ресторанта (Hall.prices_public) наемът и минималната
    консумация са null, а `prices_on_request` казва защо: „при запитване“.
    """

    prices_on_request = serializers.SerializerMethodField()

    class Meta(HallSerializer.Meta):
        fields = [name for name in HallSerializer.Meta.fields if name != "prices_public"] + [
            "prices_on_request"
        ]

    def get_prices_on_request(self, hall) -> bool:
        return not hall.prices_public

    def to_representation(self, hall):
        data = super().to_representation(hall)
        if data["prices_on_request"]:
            data["rental_price"] = None
            data["min_spend"] = None
        return data


class AllergensField(serializers.ListField):
    """Кодове на алергени: без непознати и без повторения, в реда на списъка."""

    child = serializers.CharField()

    def to_internal_value(self, data):
        codes = super().to_internal_value(data)
        try:
            return clean_allergens(codes)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages) from error


class MenuItemSerializer(serializers.ModelSerializer):
    allergens = AllergensField(required=False)

    class Meta:
        model = MenuItem
        fields = ["id", "menu", "course", "name", "description", "order", "allergens"]
        read_only_fields = ["id", "menu"]
        extra_kwargs = {"order": SMALL_WHOLE}


class AllergensConfirmedMixin(serializers.Serializer):
    """Има ли менюто отметката. Само за гледане: слага се с отделно действие."""

    allergens_confirmed = serializers.SerializerMethodField()

    def get_allergens_confirmed(self, menu) -> bool:
        return menu.allergens_confirmed_at is not None


class CheckedMarksOnlyMixin:
    """За хора извън фирмата: без отметка алергените на ястията са null."""

    def to_representation(self, menu):
        data = super().to_representation(menu)
        if not data["allergens_confirmed"]:
            for item in data["items"]:
                item["allergens"] = None
        return data


class MenuSerializer(AllergensConfirmedMixin, serializers.ModelSerializer):
    """Менюто, както го вижда собственикът."""

    items = MenuItemSerializer(many=True, read_only=True)
    is_active = KeptBooleanField(required=False)

    class Meta:
        model = Menu
        fields = [
            "id",
            "name",
            "description",
            "price_per_person",
            "is_active",
            "variant",
            "allergens_confirmed",
            "allergens_confirmed_at",
            "items",
        ]
        # Датата се слага само с действието confirm-allergens.
        read_only_fields = ["id", "allergens_confirmed_at"]


class PublicMenuSerializer(CheckedMarksOnlyMixin, MenuSerializer):
    """Менюто, както го вижда всеки на страницата на ресторанта.

    Кога е сложена отметката, се казва само на собственика.
    """

    class Meta(MenuSerializer.Meta):
        fields = [name for name in MenuSerializer.Meta.fields if name != "allergens_confirmed_at"]


class GuestMenuItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuItem
        fields = ["id", "course", "name", "description", "allergens"]
        read_only_fields = fields


class GuestMenuSerializer(
    CheckedMarksOnlyMixin, AllergensConfirmedMixin, serializers.ModelSerializer
):
    """Менюто за страниците на гостите (отворили покана с личната си връзка).

    В него НИКОГА няма цени и пари: полетата се изброяват тук едно по едно и
    нарочно не се наследяват от MenuSerializer, за да не дотече ново поле.
    """

    items = GuestMenuItemSerializer(many=True, read_only=True)

    class Meta:
        model = Menu
        fields = ["id", "name", "description", "variant", "allergens_confirmed", "items"]
        read_only_fields = ["id", "name", "description", "variant"]


class VenueTermsSerializer(serializers.ModelSerializer):
    """Условията, както ги вижда всеки и както ги записва собственикът.

    Записът заменя всичко: неизпратено поле става „не е казано“ (празен низ при
    изборите, null при останалите). `answered` казва дали изобщо има отговор.
    """

    answered = serializers.BooleanField(source="has_answers", read_only=True)
    has_kitchen = KeptBooleanField(required=False, allow_null=True, default=None)

    class Meta:
        model = VenueTerms
        fields = ["answered", *VenueTerms.ANSWERS]
        extra_kwargs = {
            "own_drinks": {"default": ""},
            "corkage_unit": {"default": ""},
            "corkage_fee": {"default": None},
            "outside_cake": {"default": ""},
            "outside_catering": {"default": ""},
            "outside_food_fee": {"default": None},
            "final_count_days": {"default": None},
        }

    def validate(self, attrs):
        errors = VenueTerms(**attrs).fee_errors()
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class AmenitiesSerializer(serializers.Serializer):
    """Каквото собственикът отбелязва сам; местата и цената се смятат."""

    has_garden = serializers.BooleanField(required=False)
    has_parking = serializers.BooleanField(required=False)
