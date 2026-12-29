"""Полетата на списъка с хора.

Само име, страна и семейство: това е безплатният списък и най-малкото, което
пазим за трети хора. Телефон, имейл, отговор, меню, особености и маса не се
четат и не се записват оттук, каквото и да е пратено.
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.weddings.models import Side

from .models import Guest, Household

NAME_LENGTH = Guest._meta.get_field("full_name").max_length
FAMILY_LENGTH = Household._meta.get_field("name").max_length


def tidy(text: str) -> str:
    """Без интервали в краищата и без повторени интервали и табулации вътре."""
    return " ".join(text.split())


def check_name(name: str) -> str:
    name = tidy(name)
    if len(name) > NAME_LENGTH:
        raise serializers.ValidationError(
            _("A name can be at most %(max)d characters.") % {"max": NAME_LENGTH}
        )
    return name


class PersonSerializer(serializers.ModelSerializer):
    """Както се чете един човек: `family` е номерът на семейството."""

    family = serializers.IntegerField(source="household_id", allow_null=True)

    class Meta:
        model = Guest
        fields = ["id", "full_name", "side", "family"]
        read_only_fields = fields


class FamilyChoice(serializers.Serializer):
    """Семейството: избрано по номер (`family`) или ново по име (`new_family`)."""

    side = serializers.ChoiceField(
        choices=Side.choices,
        error_messages={
            "required": _("Choose the side: the bride's, the groom's or both."),
            "invalid_choice": _("Choose the side: the bride's, the groom's or both."),
        },
    )
    family = serializers.IntegerField(required=False, allow_null=True)
    new_family = serializers.CharField(required=False, allow_blank=True)

    def validate_new_family(self, value):
        value = tidy(value)
        if len(value) > FAMILY_LENGTH:
            raise serializers.ValidationError(
                _("A name can be at most %(max)d characters.") % {"max": FAMILY_LENGTH}
            )
        return value

    def validate(self, attrs):
        if attrs.get("new_family") and attrs.get("family") is not None:
            raise serializers.ValidationError(
                {"family": [_("Choose an existing family or write a new one, not both.")]}
            )
        return attrs


class AddPeopleSerializer(FamilyChoice):
    """Нови хора: по един ред за човек; празните редове отпадат."""

    names = serializers.ListField(child=serializers.CharField(allow_blank=True))

    def validate_names(self, value):
        names = [name for name in (check_name(item) for item in value) if name]
        if not names:
            raise serializers.ValidationError(_("Write at least one name."))
        return names


class ChangePersonSerializer(FamilyChoice):
    """Промяна: всяко поле е по желание; страната не се изчиства."""

    full_name = serializers.CharField(required=False, allow_blank=True)

    def validate_full_name(self, value):
        name = check_name(value)
        if not name:
            raise serializers.ValidationError(_("Write at least one name."))
        return name
