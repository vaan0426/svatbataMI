"""Какво се праща към адресите на програмата. Отговорът го сглобява programme.py."""

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.directory.models import Business

from .models import ScenarioBlock, WeddingEvent
from .outside_firms import visible_firms
from .programme import blocks_of, event_view, next_order, one_block_view
from .task_serializers import GivenBoolean

# Тримата възможни водещи: поле -> какво значи „никой“.
LEADS = {"lead_name": "", "lead_business": None, "lead_outside_firm": None}


class ClockField(serializers.TimeField):
    """Час от деня без секунди."""

    def to_internal_value(self, data):
        return super().to_internal_value(data).replace(second=0, microsecond=0)


class EventSerializer(serializers.ModelSerializer):
    event_time = ClockField(required=False, allow_null=True)

    class Meta:
        model = WeddingEvent
        fields = ["kind", "event_date", "event_time", "place_name", "address"]

    def to_representation(self, instance):
        return event_view(self.context["view"].viewer, instance, blocks_of(instance.pk))


class BlockSerializer(serializers.ModelSerializer):
    planned_start = ClockField()
    for_guests = GivenBoolean(required=False)
    is_fixed_time = GivenBoolean(required=False)

    class Meta:
        model = ScenarioBlock
        fields = [
            "event",
            "title",
            "planned_start",
            "duration_min",
            "place_note",
            "lead_name",
            "lead_business",
            "lead_outside_firm",
            "for_guests",
            "is_fixed_time",
            "hidden_from",
        ]

    def to_representation(self, instance):
        return one_block_view(self.context["view"].viewer, instance)

    def get_fields(self):
        """Частта от деня и фирмите — само такива, каквито този човек вижда в сватбата."""
        fields = super().get_fields()
        wedding = self.context["view"].wedding
        user = self.context["request"].user
        fields["event"] = serializers.PrimaryKeyRelatedField(
            queryset=WeddingEvent.objects.filter(wedding=wedding)
        )
        firms = Business.objects.approved()
        chosen = getattr(self.instance, "lead_business_id", None)
        if chosen:
            # Вече избраната фирма остава приета, и да е скрита след избора.
            firms = Business.objects.filter(pk__in=firms.values("pk")) | Business.objects.filter(
                pk=chosen
            )
        fields["lead_business"] = serializers.PrimaryKeyRelatedField(
            queryset=firms, allow_null=True, required=False
        )
        fields["lead_outside_firm"] = serializers.PrimaryKeyRelatedField(
            queryset=visible_firms(wedding, user), allow_null=True, required=False
        )
        return fields

    def validate(self, attrs):
        self.keep_unseen_firm(attrs)
        self.settle_lead(attrs)
        self.check_surprise(attrs)
        return attrs

    def keep_unseen_firm(self, attrs):
        """„Без вписана фирма“ не маха фирма, която човекът не вижда: той не знае за нея."""
        current = getattr(self.instance, "lead_outside_firm_id", None)
        viewer = self.context["view"].viewer
        if current and current not in viewer.outside_firms:
            if attrs.get("lead_outside_firm", current) is None:
                del attrs["lead_outside_firm"]

    def settle_lead(self, attrs):
        """Водещият е един: новият сменя досегашния, а двама наведнъж се отказват."""
        given = [name for name, empty in LEADS.items() if attrs.get(name, empty) != empty]
        if len(given) > 1:
            message = _("Choose only one who leads this.")
            raise serializers.ValidationError({name: [message] for name in given})
        if given:
            attrs.update({name: empty for name, empty in LEADS.items() if name != given[0]})

    def check_surprise(self, attrs):
        """Изненада се прави само за другия — от този, който държи свой личен списък."""
        hidden_from = attrs.get("hidden_from")
        if not hidden_from or hidden_from == getattr(self.instance, "hidden_from", ""):
            return
        side = self.context["view"].viewer.side
        if side is None:
            message = _("Start your personal list first: only then you can hide a surprise.")
        elif side == hidden_from:
            message = _("You cannot hide something from yourself.")
        else:
            return
        raise serializers.ValidationError({"hidden_from": [message]})

    def create(self, validated_data):
        validated_data["order"] = next_order(validated_data["event"])
        return super().create(validated_data)

    def update(self, instance, validated_data):
        event = validated_data.get("event")
        if event is not None and event.pk != instance.event_id:
            instance.order = next_order(event)
        return super().update(instance, validated_data)


class MoveSerializer(serializers.Serializer):
    """Къде отива редът: нов час, след или преди друг ред, или в друга част от деня."""

    planned_start = ClockField(required=False)

    def get_fields(self):
        fields = super().get_fields()
        wedding = self.context["view"].wedding
        others = ScenarioBlock.objects.filter(wedding=wedding).exclude(pk=self.context["block"].pk)
        for name in ("after", "before"):
            fields[name] = serializers.PrimaryKeyRelatedField(queryset=others, required=False)
        fields["event"] = serializers.PrimaryKeyRelatedField(
            queryset=WeddingEvent.objects.filter(wedding=wedding), required=False
        )
        return fields

    def validate(self, attrs):
        places = [name for name in ("planned_start", "after", "before") if name in attrs]
        if len(places) > 1:
            message = _("Give only one of: a new start, after or before.")
            raise serializers.ValidationError({name: [message] for name in places})
        if not attrs:
            raise serializers.ValidationError(_("Say where to move it."))
        target = attrs.get("after") or attrs.get("before")
        if target and attrs.get("event", target.event).pk != target.event_id:
            message = _("The other block is in another part of the day.")
            raise serializers.ValidationError({"event": [message]})
        return attrs
