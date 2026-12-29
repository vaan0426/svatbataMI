"""Адресите на списъка с хора: weddings/<id>/people/.

Списъкът е безплатен — няма платена част (`feature`). Гледат и променят
двамата от двойката и кумовете; родител — само хората от своята страна;
„само гледа“ не ги вижда (apps/weddings/rights.py). Редовете на самите
младоженци не са гости: тях тук ги няма. Нищо оттук не стига до фирма.
"""

from django.db.models import F
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet
from apps.weddings.rights import Section

from . import services
from .models import Guest, Household
from .serializers import AddPeopleSerializer, ChangePersonSerializer, PersonSerializer

# Страните в бройките; „unset“ са заварени редове без посочена страна.
UNSET = "unset"


class WeddingPeopleViewSet(WeddingScopedViewSet):
    queryset = Guest.objects.all()
    serializer_class = PersonSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.GUESTS

    def get_queryset(self):
        # Младоженец, човек от друга сватба и (за родител) човек от чуждата
        # страна са едно и също „няма такъв“.
        rows = super().get_queryset().without_partners()
        if self.rights.guest_side is not None:
            rows = rows.filter(side=self.rights.guest_side)
        return rows

    def list(self, request, *args, **kwargs):
        """Целият списък наведнъж — той е ограничен (guests_per_wedding)."""
        people = list(
            self.get_queryset().order_by(
                F("household__name").asc(nulls_last=True), "household_id", "full_name", "id"
            )
        )
        sizes = {}
        for person in people:
            if person.household_id is not None:
                sizes[person.household_id] = sizes.get(person.household_id, 0) + 1
        families = Household.objects.filter(pk__in=list(sizes)).order_by("name", "id")
        counts = {"total": len(people), "bride": 0, "groom": 0, "both": 0, UNSET: 0}
        for person in people:
            counts[person.side or UNSET] += 1
        counts["families"] = len(sizes)
        own_side = self.rights.guest_side
        return Response(
            {
                "limit": services.list_size(),
                "my_side": own_side,
                # Очакваният брой е за всички: родител би научил от него за другата страна.
                "expected_guests": None if own_side else self.wedding.expected_guests,
                "counts": counts,
                "families": [
                    {"id": family.pk, "name": family.name, "people": sizes[family.pk]}
                    for family in families
                ],
                "people": PersonSerializer(people, many=True).data,
            }
        )

    def create(self, request, *args, **kwargs):
        data = self._checked(AddPeopleSerializer)
        added = services.add_people(
            self.wedding,
            data["names"],
            data["side"],
            family=data.get("family"),
            new_family=data.get("new_family", ""),
            own_side=self.rights.guest_side,
        )
        return Response({"added": len(added)}, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        person = self.get_object()
        changes = self._checked(ChangePersonSerializer, partial=True)
        person = services.change_person(person, changes, own_side=self.rights.guest_side)
        return Response(PersonSerializer(person).data)

    def destroy(self, request, *args, **kwargs):
        services.delete_person(self.get_object(), own_side=self.rights.guest_side)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _checked(self, serializer_class, **kwargs) -> dict:
        serializer = serializer_class(data=self.request.data, **kwargs)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data
