"""Адресите на сделките — за двойката (вътре в сватбата) и за фирмата.

Сватбата и фирмата от адреса се проверяват от основите в apps/core/viewsets.py
(чужда = 404), правото в сватбата — разделът „запитвания“ (weddings/rights.py),
а скритото — visibility.py. Без потвърден имейл само се гледа.
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import mixins
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.exceptions import Denied
from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import BusinessScopedViewSet, WeddingScopedViewSet
from apps.inquiries.models import Side
from apps.weddings.rights import Section

from . import services
from .models import Deal
from .serializers import (
    CancelSerializer,
    CoupleDealDetailSerializer,
    CoupleDealSerializer,
    FirmDealDetailSerializer,
    FirmDealSerializer,
)
from .visibility import visible_deals


class OnlyTheCoupleCancels(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can cancel a deal.")


class DealActions(mixins.ListModelMixin, mixins.RetrieveModelMixin):
    """Общото за двете страни. Основата (…ScopedViewSet) стои преди него.

    Затова тук няма `permission_classes` и `get_serializer_class`: тези на
    DRF от основата щяха да ги надделеят — стоят в самите изгледи.
    """

    def with_parts(self, rows):
        return (
            rows.select_related("business", "recipient__inquiry", "wedding__city")
            .prefetch_related("versions__instalments")
            .order_by("-created_at", "-id")
        )

    def cancel_as(self, side: str) -> Response:
        deal = self.get_object()
        data = CancelSerializer(data=self.request.data)
        data.is_valid(raise_exception=True)
        services.cancel(deal, by=self.request.user, side=side, **data.validated_data)
        return Response(self.get_serializer(self.get_queryset().get(pk=deal.pk)).data)


class CoupleDealViewSet(WeddingScopedViewSet, DealActions):
    """weddings/<wedding_pk>/deals/ — сделките на една сватба."""

    queryset = Deal.objects.all()
    section = Section.INQUIRIES
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_serializer_class(self):
        return CoupleDealSerializer if self.action == "list" else CoupleDealDetailSerializer

    def get_queryset(self):
        rows = visible_deals(self.request.user, self.wedding, super().get_queryset())
        return self.with_parts(rows)

    def cancel(self, request, *args, **kwargs):
        # Отменят само двамата, дори някой ден и помощник да вижда раздела.
        if not self.rights.is_couple:
            raise OnlyTheCoupleCancels()
        return self.cancel_as(Side.COUPLE)


class FirmDealViewSet(BusinessScopedViewSet, DealActions):
    """businesses/<business_pk>/deals/ — сделките на една фирма."""

    queryset = Deal.objects.all()
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_serializer_class(self):
        return FirmDealSerializer if self.action == "list" else FirmDealDetailSerializer

    def get_queryset(self):
        return self.with_parts(super().get_queryset())

    def cancel(self, request, *args, **kwargs):
        return self.cancel_as(Side.FIRM)
