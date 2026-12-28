"""Адресите на задачите: weddings/<id>/tasks/ и weddings/<id>/home/.

Списъкът е безплатен — няма платена част (`feature`). Кой кои редове вижда,
решава privacy.py; четенето отваря общата част, щом ѝ е дошло времето.
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.budget.serializers import BudgetLineSerializer
from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet

from .agreement_serializers import AgreedWithFirmSerializer, AgreedWithOutsideFirmSerializer
from .agreements import agree
from .home import summarize_tasks, week_end
from .models import (
    CLOSED_STATUSES,
    Task,
    TaskKind,
    TaskStage,
    TaskStatus,
    TaskTrack,
    is_known_origin,
)
from .privacy import filter_visible
from .rights import Section
from .task_rows import remove_task, today_for
from .task_serializers import CoupleOnly, TaskSerializer
from .tracks import open_common_part

# Филтрите с изброени стойности: име в адреса -> позволеното.
CHOICE_FILTERS = {
    "track": TaskTrack.values,
    "stage": TaskStage.values,
    "kind": TaskKind.values,
    "status": TaskStatus.values,
}
# Стойността на „person“ за задачите, на които още няма човек.
NOBODY = "none"
# Защо „уговорено“ не е направило ред в сметката.
VENUE_NOT_A_ROW = "venue_not_a_row"


def bad_filter(name):
    return serializers.ValidationError({name: [_("Unknown filter value.")]})


def flag(params, name) -> bool:
    """„overdue=1“ и „week=1“: 1 включва, 0 и празно — не; друго се отказва."""
    value = params.get(name, "")
    if value not in ("", "0", "1"):
        raise bad_filter(name)
    return value == "1"


def filtered(queryset, params, today):
    """Отсяването на списъка по параметрите от адреса; непозната стойност — 400."""
    for name, allowed in CHOICE_FILTERS.items():
        value = params.get(name)
        if value:
            if value not in allowed:
                raise bad_filter(name)
            queryset = queryset.filter(**{name: value})
    origin = params.get("origin")
    if origin:
        if not is_known_origin(origin):
            raise bad_filter("origin")
        queryset = queryset.filter(origin=origin)
    person = params.get("person")
    if person == NOBODY:
        queryset = queryset.filter(person__isnull=True)
    elif person:
        if not (person.isascii() and person.isdigit() and len(person) < 19):
            raise bad_filter("person")
        queryset = queryset.filter(person_id=int(person))
    if flag(params, "overdue"):
        queryset = queryset.filter(due_date__lt=today).exclude(status__in=CLOSED_STATUSES)
    if flag(params, "week"):
        queryset = queryset.filter(due_date__range=(today, week_end(today))).exclude(
            status__in=CLOSED_STATUSES
        )
    return queryset


class WeddingTaskViewSet(
    WeddingScopedViewSet,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    queryset = Task.objects.all()
    serializer_class = TaskSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.TASKS

    def get_queryset(self):
        # Скрит ред, който не е за този човек, е като липсващ: 404.
        rows = filter_visible(self.request.user, super().get_queryset())
        return rows.select_related("outside_firm")

    def list(self, request, *args, **kwargs):
        open_common_part(self.wedding)
        return super().list(request, *args, **kwargs)

    def filter_queryset(self, queryset):
        if self.action != "list":
            return queryset
        return filtered(queryset, self.request.query_params, today_for(self.wedding))

    def perform_create(self, serializer):
        serializer.save(wedding=self.wedding, created_by=self.request.user)

    def perform_destroy(self, instance):
        remove_task(instance)

    def agreed(self, request, **kwargs):
        """„Уговорено“ с фирма от платформата."""
        task = self.task_to_agree()
        data = self.checked(AgreedWithFirmSerializer, task)
        return self.agreement(
            task, business=data.validated_data["business"], amounts=data.amounts()
        )

    def outside_firm(self, request, **kwargs):
        """„Уговорено“ с фирма, вписана на ръка."""
        task = self.task_to_agree()
        data = self.checked(AgreedWithOutsideFirmSerializer, task)
        return self.agreement(
            task, firm=data.firm(), details=data.details(), amounts=data.amounts()
        )

    def task_to_agree(self):
        """Задачата от адреса. Скритата на другия е 404; фирма избират само двамата."""
        task = self.get_object()
        if not self.rights.is_couple:
            raise CoupleOnly()
        return task

    def checked(self, serializer_class, task):
        context = {**self.get_serializer_context(), "task": task}
        serializer = serializer_class(data=self.request.data, context=context)
        serializer.is_valid(raise_exception=True)
        return serializer

    def agreement(self, task, **choice):
        task, line = agree(task, self.request.user, **choice)
        return Response(
            {
                "task": self.get_serializer(task).data,
                "budget": {
                    "line": BudgetLineSerializer(line).data if line else None,
                    "reason": None if line else VENUE_NOT_A_ROW,
                },
            }
        )


class WeddingHomeViewSet(WeddingScopedViewSet):
    """Сборът за началния екран — само от редовете, които човекът вижда."""

    queryset = Task.objects.all()
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.TASKS

    def list(self, request, **kwargs):
        open_common_part(self.wedding)
        rows = filter_visible(request.user, self.get_queryset())
        return Response(summarize_tasks(rows, today_for(self.wedding)))
