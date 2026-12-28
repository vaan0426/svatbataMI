from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.core.exceptions import Denied
from apps.directory.models import Business, ServiceCategory
from apps.guests.models import Guest

from .models import CLOSED_STATUSES, ORIGIN_COUPLE, Task, TaskStatus
from .task_rows import create_task_row, recompute_due_dates

NOTES_LENGTH = 2000


class CoupleOnly(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can choose a business or hide a task.")


class TaskSerializer(serializers.ModelSerializer):
    category = serializers.ChoiceField(
        choices=ServiceCategory.choices, allow_blank=True, required=False
    )
    notes = serializers.CharField(allow_blank=True, required=False, max_length=NOTES_LENGTH)
    done = serializers.BooleanField(read_only=True)

    class Meta:
        model = Task
        fields = [
            "id",
            "title",
            "notes",
            "track",
            "stage",
            "kind",
            "origin",
            "template_key",
            "category",
            "due_date",
            "date_is_manual",
            "date_is_approximate",
            "status",
            "done",
            "is_private",
            "person",
            "business",
            "completed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "origin",
            "template_key",
            "date_is_manual",
            "date_is_approximate",
            "completed_at",
            "created_at",
            "updated_at",
        ]

    def get_fields(self):
        """Човекът е само от тази сватба; фирмата — само такава, каквато двойката вижда."""
        fields = super().get_fields()
        wedding = self.context["view"].wedding
        fields["person"] = serializers.PrimaryKeyRelatedField(
            queryset=Guest.objects.filter(wedding=wedding), allow_null=True, required=False
        )
        firms = Business.objects.approved()
        chosen = getattr(self.instance, "business_id", None)
        if chosen:
            # Вече избраната фирма остава приета, и да е скрита след избора.
            firms = Business.objects.filter(pk__in=firms.values("pk")) | Business.objects.filter(
                pk=chosen
            )
        fields["business"] = serializers.PrimaryKeyRelatedField(
            queryset=firms, allow_null=True, required=False
        )
        return fields

    def validate(self, attrs):
        """Фирмата и „скрито“ са само на двамата от двойката."""
        if not self.context["view"].rights.is_couple:
            current_business = getattr(self.instance, "business_id", None)
            new_business = attrs["business"] if "business" in attrs else None
            if "business" in attrs and getattr(new_business, "pk", None) != current_business:
                raise CoupleOnly()
            if attrs.get("is_private", False) != getattr(self.instance, "is_private", False):
                if "is_private" in attrs:
                    raise CoupleOnly()
        return attrs

    def create(self, validated_data):
        wedding = validated_data.pop("wedding")
        if validated_data.get("status") == TaskStatus.DONE:
            validated_data["completed_by"] = self.context["request"].user
        return create_task_row(wedding, origin=ORIGIN_COUPLE, **validated_data)

    def update(self, instance, validated_data):
        if "due_date" in validated_data and validated_data["due_date"] != instance.due_date:
            instance.date_is_manual = True
            instance.date_is_approximate = False
        finished = (
            validated_data.get("status") == TaskStatus.DONE and instance.status != TaskStatus.DONE
        )
        if finished:
            instance.completed_by = self.context["request"].user
        reopened = (
            instance.status in CLOSED_STATUSES
            and validated_data.get("status", instance.status) not in CLOSED_STATUSES
        )
        with transaction.atomic():
            task = super().update(instance, validated_data)
            if reopened:
                recompute_due_dates(self.context["view"].wedding, task=task)
                task.refresh_from_db()
        return task
