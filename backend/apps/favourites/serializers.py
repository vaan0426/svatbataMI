from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.directory.models import Business
from apps.directory.serializers import BusinessSerializer
from apps.weddings.models import Task
from apps.weddings.privacy import visible_to

from .models import NOTE_MAX, Favourite
from .services import can_hide


class FavouriteSerializer(serializers.ModelSerializer):
    """Един ред от „Любими“ с фирмата, както я вижда търсенето.

    Кой е добавил реда, не се казва — само дали гледащият може да го скрие.
    Контекстът носи `own_track` (списъка на гледащия) и `asked`
    (номер на фирма -> разговорът, в който двойката вече я е питала).
    """

    business = BusinessSerializer(read_only=True)
    can_hide = serializers.SerializerMethodField()
    asked = serializers.SerializerMethodField()

    class Meta:
        model = Favourite
        fields = ["id", "business", "note", "is_private", "can_hide", "asked", "created_at"]
        read_only_fields = fields

    def get_can_hide(self, favourite):
        user = self.context["request"].user
        return can_hide(favourite, user, self.context["own_track"])

    def get_asked(self, favourite):
        return self.context["asked"].get(favourite.business_id)


class FavouriteMarkSerializer(serializers.ModelSerializer):
    """Колкото трябва на сърцата: коя фирма, скрит ли е редът и има ли бележка."""

    business = serializers.IntegerField(source="business_id", read_only=True)
    has_note = serializers.SerializerMethodField()

    class Meta:
        model = Favourite
        fields = ["id", "business", "is_private", "has_note"]
        read_only_fields = fields

    def get_has_note(self, favourite):
        return bool(favourite.note)


class NewFavouriteSerializer(serializers.Serializer):
    """Тялото на „добави“. Контекст: `wedding` и `user`."""

    # Липсваща, скрита и неодобрена фирма са едно и също изречение.
    business = serializers.IntegerField()
    task = serializers.IntegerField(required=False, allow_null=True)

    def validate_business(self, number):
        firm = Business.objects.approved().filter(pk=number).first() if 0 < number < 2**31 else None
        if firm is None:
            raise serializers.ValidationError(_("This business cannot be added to favourites."))
        return firm

    def validate_task(self, number):
        if number is None:
            return None
        task = None
        if 0 < number < 2**31:
            task = Task.objects.filter(wedding=self.context["wedding"], pk=number).first()
        # Чужда, липсваща и скрита от човека задача са едно и също.
        if task is None or not visible_to(self.context["user"], task):
            raise serializers.ValidationError(_("Choose one of your tasks."))
        return task


class FavouriteChangeSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=NOTE_MAX, allow_blank=True, required=False)
    is_private = serializers.BooleanField(required=False)
