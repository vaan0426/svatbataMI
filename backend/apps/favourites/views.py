"""Адресите на „Любими“ (вътре в сватбата).

Правата са на едно място: сватбата от адреса и разделът „запитвания“ се проверяват от
основата в apps/core/viewsets.py — чужда сватба е 404, помощник е 403, а помощен достъп
до любимите няма. Без потвърден имейл само се гледа; пробният профил го спира входът.
"""

from django.utils.functional import cached_property
from rest_framework import mixins, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet, find_or_404
from apps.inquiries.models import Inquiry, InquiryRecipient
from apps.inquiries.visibility import visible_inquiries
from apps.weddings.privacy import track_of
from apps.weddings.rights import Section

from . import services
from .models import Favourite
from .serializers import (
    FavouriteChangeSerializer,
    FavouriteMarkSerializer,
    FavouriteSerializer,
    NewFavouriteSerializer,
)


def checked(serializer_class, data, **kwargs) -> dict:
    serializer = serializer_class(data=data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def asked_by_firm(user, wedding, business_ids) -> dict:
    """Номер на фирма -> най-новият разговор с нея сред запитванията, които човекът вижда.

    Запитване, скрито от него, не личи. Номерата на видимите запитвания се четат първо
    като списък: вложени в следващата заявка, биха минали границата за дълбочина.
    """
    if not business_ids:
        return {}
    seen = list(
        visible_inquiries(user, wedding, Inquiry.objects.filter(wedding=wedding)).values_list(
            "pk", flat=True
        )
    )
    rows = (
        InquiryRecipient.objects.filter(inquiry_id__in=seen, business_id__in=business_ids)
        .order_by("-created_at", "-id")
        .values_list("business_id", "inquiry_id", "pk")
    )
    found = {}
    for business, inquiry, recipient in rows:
        found.setdefault(business, {"inquiry": inquiry, "recipient": recipient})
    return found


class FavouriteViewSet(WeddingScopedViewSet, mixins.ListModelMixin):
    """weddings/<wedding_pk>/favourites/ — фирмите, които двойката си пази.

    Списъкът е без страници: границата на сватбата го държи къс.
    """

    queryset = Favourite.objects.all()
    serializer_class = FavouriteSerializer
    section = Section.INQUIRIES
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    pagination_class = None

    @cached_property
    def own_track(self):
        return track_of(self.wedding, self.request.user)

    def get_queryset(self):
        return services.visible_favourites(self.request.user, self.wedding).order_by(
            "-created_at", "-id"
        )

    def with_firm(self, rows):
        return rows.select_related("business__city", "business__venue_facts").prefetch_related(
            "business__photos", "business__packages"
        )

    def answer(self, rows, *, many: bool, code=status.HTTP_200_OK) -> Response:
        listed = rows if many else [rows]
        asked = asked_by_firm(
            self.request.user, self.wedding, [row.business_id for row in listed]
        )
        context = {**self.get_serializer_context(), "own_track": self.own_track, "asked": asked}
        return Response(FavouriteSerializer(rows, many=many, context=context).data, status=code)

    def answer_one(self, pk, code=status.HTTP_200_OK) -> Response:
        # Другият от двойката може да го е скрил или махнал веднага след записа.
        row = find_or_404(self.with_firm(self.get_queryset()), pk)
        return self.answer(row, many=False, code=code)

    def list(self, request, *args, **kwargs):
        return self.answer(list(self.with_firm(self.get_queryset())), many=True)

    def marks(self, request, *args, **kwargs):
        return Response(FavouriteMarkSerializer(self.get_queryset(), many=True).data)

    def create(self, request, *args, **kwargs):
        data = checked(
            NewFavouriteSerializer,
            request.data,
            context={"wedding": self.wedding, "user": request.user},
        )
        row, created = services.add(
            self.wedding, request.user, data["business"], task=data.get("task")
        )
        return self.answer_one(row.pk, status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def partial_update(self, request, *args, **kwargs):
        favourite = self.get_object()
        data = checked(FavouriteChangeSerializer, request.data)
        services.change(favourite, request.user, **data)
        return self.answer_one(favourite.pk)

    def destroy(self, request, *args, **kwargs):
        # ?without_note=1 — „махни само ако няма бележка“ (натискане без потвърждение).
        services.remove(
            self.get_object(),
            request.user,
            only_without_note=request.query_params.get("without_note") == "1",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
