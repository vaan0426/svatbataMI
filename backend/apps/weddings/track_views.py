"""Адресите на личните списъци: weddings/<id>/tracks/ и …/tracks/<track>/start/."""

from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet
from apps.guests.models import Guest

from .models import PERSONAL_TRACKS
from .rights import Section
from .task_serializers import GivenBoolean
from .tracks import open_common_part, start_track, track_state


class StartSerializer(serializers.Serializer):
    """Отговорите на началните въпроси."""

    default_private = GivenBoolean()
    has_bridesmaids = GivenBoolean(required=False, default=False)
    rented_dress = GivenBoolean(required=False, default=False)
    rented_suit = GivenBoolean(required=False, default=False)


class WeddingTrackViewSet(WeddingScopedViewSet):
    queryset = Guest.objects.all()
    serializer_class = StartSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.TASKS

    def state(self):
        return Response(track_state(self.wedding, self.request.user))

    def list(self, request, **kwargs):
        open_common_part(self.wedding)
        return self.state()

    def start(self, request, track, **kwargs):
        if track not in PERSONAL_TRACKS:
            raise NotFound()
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        answers = dict(serializer.validated_data)
        default_private = answers.pop("default_private")
        start_track(
            self.wedding,
            request.user,
            track,
            default_private=default_private,
            conditions=[name for name, yes in answers.items() if yes],
        )
        return self.state()
