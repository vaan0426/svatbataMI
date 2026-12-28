"""Адресите на задачите: weddings/<id>/tasks/ и weddings/<id>/home/.

Списъкът е безплатен — няма платена част (`feature`). Кой кои редове вижда,
решава privacy.py; четенето отваря общата част, щом ѝ е дошло времето.
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet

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
from .task_serializers import TaskSerializer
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
        return filter_visible(self.request.user, super().get_queryset())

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


class WeddingHomeViewSet(WeddingScopedViewSet):
    """Сборът за началния екран — само от редовете, които човекът вижда."""

    queryset = Task.objects.all()
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.TASKS

    def list(self, request, **kwargs):
        open_common_part(self.wedding)
        rows = filter_visible(request.user, self.get_queryset())
        return Response(summarize_tasks(rows, today_for(self.wedding)))
