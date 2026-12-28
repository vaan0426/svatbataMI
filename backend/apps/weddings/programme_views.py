"""Адресите на програмата на деня: weddings/<id>/programme/…

Безплатна е — няма платена част (`feature`). Гледа я всеки, който гледа
задачите; променят я само двамата от двойката. Ред, скрит от този, който пита
(„изненада“), не се отваря и не се променя.
"""

from functools import cached_property

from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, serializers
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from apps.core.exceptions import Denied
from apps.core.permissions import IsVerifiedEmail, is_write
from apps.core.viewsets import WeddingScopedViewSet

from .models import ScenarioBlock, WeddingEvent
from .programme import OutsideTheDay, Viewer, day_view, move_block, print_view
from .programme_serializers import BlockSerializer, EventSerializer, MoveSerializer
from .rights import Section

# Стойността на „for“ за листа, който се дава на гостите.
FOR_GUESTS = "guests"


class ProgrammeCoupleOnly(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can change the programme.")


class Surprise(Denied):
    default_code = "surprise"
    default_detail = _("This is a surprise: you cannot open or change it.")


class FixedTime(Denied):
    default_code = "fixed_time"
    default_detail = _("This block has a fixed time and is not moved.")


class CoupleWrites(BasePermission):
    """Всеки с право в раздела гледа; променят само двамата."""

    def has_permission(self, request, view):
        if is_write(request) and not view.rights.is_couple:
            raise ProgrammeCoupleOnly()
        return True


class ProgrammeScopedViewSet(WeddingScopedViewSet):
    permission_classes = [IsAuthenticated, IsVerifiedEmail, CoupleWrites]
    section = Section.TASKS

    @cached_property
    def viewer(self):
        return Viewer.of(self.wedding, self.request.user, self.rights)


class WeddingProgrammeViewSet(ProgrammeScopedViewSet):
    """Целият ден: за екрана и за печат."""

    queryset = WeddingEvent.objects.all()

    def list(self, request, **kwargs):
        return Response(day_view(self.viewer))

    def printable(self, request, **kwargs):
        version = request.query_params.get("for", "")
        if version not in ("", FOR_GUESTS):
            raise serializers.ValidationError({"for": [_("Unknown filter value.")]})
        return Response(print_view(self.viewer, guests=version == FOR_GUESTS))


class WeddingEventViewSet(
    ProgrammeScopedViewSet,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    queryset = WeddingEvent.objects.all()
    serializer_class = EventSerializer

    def perform_destroy(self, instance):
        # Заедно с частта от деня си отиват редовете ѝ — не и чужда изненада.
        if any(self.viewer.is_surprise(block) for block in instance.blocks.all()):
            raise Surprise()
        instance.delete()


class ScenarioBlockViewSet(
    ProgrammeScopedViewSet,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    queryset = ScenarioBlock.objects.all()
    serializer_class = BlockSerializer

    def get_object(self):
        block = super().get_object()
        if self.viewer.is_surprise(block):
            raise Surprise()
        return block

    def move(self, request, **kwargs):
        block = self.get_object()
        if block.is_fixed_time:
            raise FixedTime()
        context = {**self.get_serializer_context(), "block": block}
        data = MoveSerializer(data=request.data, context=context)
        data.is_valid(raise_exception=True)
        try:
            move_block(block, **data.validated_data)
        except OutsideTheDay:
            name = "after" if "after" in data.validated_data else "before"
            message = _("There is no room for it there: the day runs from 05:00 to 05:00.")
            raise serializers.ValidationError({name: [message]}) from None
        return Response(self.get_serializer(block).data)
