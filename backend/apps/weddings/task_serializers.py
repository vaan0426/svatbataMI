from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.fields import empty

from apps.budget.services import has_line
from apps.core.exceptions import Denied
from apps.directory.models import Business, CategoryPolicy, ServiceCategory
from apps.guests.models import Guest

from .models import (
    CLOSED_STATUSES,
    ORIGIN_COUPLE,
    PERSONAL_TRACKS,
    OutsideFirm,
    Task,
    TaskStatus,
    TaskTrack,
)
from .privacy import partner_rows, track_of
from .rights import Section
from .task_rows import create_task_row, recompute_due_dates

NOTES_LENGTH = 2000

# Защо задачата не води към търсачката — тогава двойката вписва фирмата на ръка.
NO_KIND = "no_kind"
KIND_CLOSED = "kind_closed"


class CoupleOnly(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can choose a business or hide a task.")


class NotTrackOwner(Denied):
    default_code = "not_track_owner"
    default_detail = _("Only the owner of this personal list can do that.")


class GivenBoolean(serializers.BooleanField):
    """„Да“ или „не“, което липсващо поле във форма не превръща в „не“."""

    default_empty_html = empty


class OutsideFirmSerializer(serializers.ModelSerializer):
    class Meta:
        model = OutsideFirm
        fields = ["id", "name", "category", "city", "phone", "website", "note"]
        read_only_fields = fields


class TaskOutsideFirmField(serializers.Field):
    """Вписаната фирма на задачата. Оттук само се маха (null).

    Слага се с адреса „outside-firm“, който пише и сметката.
    """

    default_error_messages = {
        "only_remove": _("A typed-in business can only be removed here.")
    }

    def to_representation(self, value):
        return OutsideFirmSerializer(value).data

    def to_internal_value(self, data):
        self.fail("only_remove")


class TaskSerializer(serializers.ModelSerializer):
    is_private = GivenBoolean(required=False)
    category = serializers.ChoiceField(
        choices=ServiceCategory.choices, allow_blank=True, required=False
    )
    notes = serializers.CharField(allow_blank=True, required=False, max_length=NOTES_LENGTH)
    done = serializers.BooleanField(read_only=True)
    outside_firm = TaskOutsideFirmField(required=False, allow_null=True)
    # Какво трябва на сайта за връзката към търсачката; адресът е негова работа.
    search = serializers.SerializerMethodField()
    search_unavailable = serializers.SerializerMethodField()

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
            "outside_firm",
            "search",
            "search_unavailable",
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

    def shown_kinds(self) -> set:
        """Видовете, които младоженците виждат днес — пита се веднъж за целия списък."""
        if "shown_kinds" not in self.context:
            shown = CategoryPolicy.objects.shown().values_list("category", flat=True)
            self.context["shown_kinds"] = set(shown)
        return self.context["shown_kinds"]

    def get_search_unavailable(self, task) -> str | None:
        if not task.category:
            return NO_KIND
        return None if task.category in self.shown_kinds() else KIND_CLOSED

    def get_search(self, task) -> dict | None:
        """Градът, видът и денят на сватбата за търсенето на този вид фирми.

        Изключен град и дата, от която се знае само месецът, не се пращат.
        """
        if self.get_search_unavailable(task):
            return None
        wedding = self.context["view"].wedding
        city = wedding.city
        day = None if wedding.date_month_only else wedding.date
        return {
            "city": city.slug if city and city.is_active else None,
            "category": task.category,
            "date": day.isoformat() if day else None,
        }

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Само в отговора на промяната, с която задачата е отворена наново.
        if getattr(instance, "budget_row_kept", False):
            data["budget_row_kept"] = True
        return data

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
        """Фирмата и „скрито“ са само на двамата; „скрито“ — само на своя списък."""
        if not self.context["view"].rights.is_couple:
            current_firm = getattr(self.instance, "outside_firm_id", None)
            if "outside_firm" in attrs and current_firm is not None:
                raise CoupleOnly()
            current_business = getattr(self.instance, "business_id", None)
            new_business = attrs["business"] if "business" in attrs else None
            if "business" in attrs and getattr(new_business, "pk", None) != current_business:
                raise CoupleOnly()
            if attrs.get("is_private", False) != getattr(self.instance, "is_private", False):
                if "is_private" in attrs:
                    raise CoupleOnly()
        self.check_privacy(attrs)
        return attrs

    def check_privacy(self, attrs):
        """Скрива и показва ред само собственикът на личния списък, в който е той.

        Ред от зает личен списък се мести другаде също само от собственика му:
        иначе другият би го преместил при себе си и там би го скрил.
        """
        current_track = getattr(self.instance, "track", None)
        track = attrs.get("track", current_track or TaskTrack.BOTH)
        current_private = getattr(self.instance, "is_private", False)
        private = attrs.get("is_private", current_private)
        moved = current_track is not None and track != current_track
        toggled = private != current_private
        if not (moved or toggled):
            return
        wedding = self.context["view"].wedding
        user = self.context["request"].user
        mine = track_of(wedding, user)
        if moved and current_track in PERSONAL_TRACKS and current_track != mine:
            if partner_rows(wedding).filter(side=current_track, user__isnull=False).exists():
                raise NotTrackOwner()
        if private:
            if track not in PERSONAL_TRACKS:
                raise serializers.ValidationError(
                    {"is_private": [_("A shared task cannot be private.")]}
                )
            if track != mine:
                raise NotTrackOwner()
        elif toggled and current_track in PERSONAL_TRACKS and current_track != mine:
            raise NotTrackOwner()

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
        # На задачата стои една фирма: избраната от платформата сменя вписаната.
        if validated_data.get("business") is not None:
            instance.outside_firm = None
        undone = (
            instance.status == TaskStatus.DONE
            and validated_data.get("status", instance.status) != TaskStatus.DONE
        )
        reopened = (
            instance.status in CLOSED_STATUSES
            and validated_data.get("status", instance.status) not in CLOSED_STATUSES
        )
        with transaction.atomic():
            task = super().update(instance, validated_data)
            if reopened:
                recompute_due_dates(self.context["view"].wedding, task=task)
                task.refresh_from_db()
        # Редът в сметката остава; казва се на този, който вижда сметката.
        if undone and self.context["view"].rights.can(Section.BUDGET) and has_line(task):
            task.budget_row_kept = True
        return task
