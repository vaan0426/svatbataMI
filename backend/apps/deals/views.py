"""Адресите на сделките — за двойката (вътре в сватбата) и за фирмата.

Сватбата и фирмата от адреса се проверяват от основите в apps/core/viewsets.py
(чужда = 404), правото в сватбата — разделът „запитвания“ (weddings/rights.py),
а скритото — visibility.py. Без потвърден имейл само се гледа. Отметките по
вноските са на същите две страни: двойката и този, който управлява фирмата.
"""

from django.db.models import Prefetch
from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.demo import without_real_couples
from apps.core.exceptions import Denied
from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import BusinessScopedViewSet, WeddingScopedViewSet
from apps.inquiries.models import Side
from apps.weddings.rights import Section

from . import services
from .models import Deal, DealVersion
from .serializers import (
    CancelSerializer,
    CoupleDealDetailSerializer,
    CoupleDealSerializer,
    FirmDealDetailSerializer,
    FirmDealSerializer,
    MarkInputSerializer,
)
from .visibility import visible_deals


class OnlyTheCoupleCancels(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can cancel a deal.")


class OnlyTheCoupleMarks(Denied):
    default_code = "couple_only"
    default_detail = _("Only the couple can mark sums for the wedding.")


class DealActions(mixins.ListModelMixin, mixins.RetrieveModelMixin):
    """Общото за двете страни. Основата (…ScopedViewSet) стои преди него.

    Затова тук няма `permission_classes` и `get_serializer_class`: тези на
    DRF от основата щяха да ги надделеят — стоят в самите изгледи.
    """

    def with_parts(self, rows):
        return (
            rows.select_related("business", "recipient__inquiry", "wedding__city")
            .prefetch_related("versions__instalments__marks")
            .order_by("-created_at", "-id")
        )

    def card_of(self, deal, **response) -> Response:
        """Картонът, прочетен наново след записа."""
        return Response(self.get_serializer(self.get_queryset().get(pk=deal.pk)).data, **response)

    def cancel_as(self, side: str) -> Response:
        deal = self.get_object()
        data = CancelSerializer(data=self.request.data)
        data.is_valid(raise_exception=True)
        services.cancel(deal, by=self.request.user, side=side, **data.validated_data)
        return self.card_of(deal)

    def mark_as(self, side: str) -> Response:
        deal = self.get_object()
        # Липсващата вноска е 404, преди да се каже нещо за изпратеното.
        instalment = services.instalment_of(deal, self.kwargs["instalment_pk"])
        data = MarkInputSerializer(data=self.request.data, context={"deal": deal})
        data.is_valid(raise_exception=True)
        services.mark(
            deal, instalment.pk, by=self.request.user, side=side, **data.validated_data
        )
        return self.card_of(deal, status=status.HTTP_201_CREATED)

    def confirm_as(self, side: str) -> Response:
        deal = self.get_object()
        services.confirm_mark(
            deal,
            self.kwargs["instalment_pk"],
            self.kwargs["mark_pk"],
            by=self.request.user,
            side=side,
        )
        return self.card_of(deal)

    def take_back_as(self, side: str) -> Response:
        services.take_back_mark(
            self.get_object(), self.kwargs["instalment_pk"], self.kwargs["mark_pk"], side=side
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class CoupleDealViewSet(WeddingScopedViewSet, DealActions):
    """weddings/<wedding_pk>/deals/ — сделките на една сватба."""

    queryset = Deal.objects.all()
    section = Section.INQUIRIES
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_serializer_class(self):
        return CoupleDealSerializer if self.action == "list" else CoupleDealDetailSerializer

    def get_queryset(self):
        rows = visible_deals(self.request.user, self.wedding, super().get_queryset())
        # `hidden_from_partner` reads the inquiries and their tasks: loaded once for all rows.
        versions = DealVersion.objects.select_related("offer__recipient__inquiry__task")
        rows = rows.prefetch_related(Prefetch("versions", queryset=versions))
        return self.with_parts(rows).select_related("recipient__inquiry__task")

    def cancel(self, request, *args, **kwargs):
        # Отменят само двамата, дори някой ден и помощник да вижда раздела.
        if not self.rights.is_couple:
            raise OnlyTheCoupleCancels()
        return self.cancel_as(Side.COUPLE)

    def _couple_side(self) -> str:
        if not self.rights.is_couple:
            raise OnlyTheCoupleMarks()
        return Side.COUPLE

    def mark(self, request, *args, **kwargs):
        return self.mark_as(self._couple_side())

    def confirm(self, request, *args, **kwargs):
        return self.confirm_as(self._couple_side())

    def take_back(self, request, *args, **kwargs):
        return self.take_back_as(self._couple_side())


class FirmDealViewSet(BusinessScopedViewSet, DealActions):
    """businesses/<business_pk>/deals/ — сделките на една фирма."""

    queryset = Deal.objects.all()
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_serializer_class(self):
        return FirmDealSerializer if self.action == "list" else FirmDealDetailSerializer

    def get_queryset(self):
        # Пробният профил на ресторант не вижда сделка с истинска двойка: важи
        # за списъка, картона и всеки адрес по номер.
        rows = without_real_couples(self.request.user, super().get_queryset(), "wedding")
        return self.with_parts(rows)

    def cancel(self, request, *args, **kwargs):
        return self.cancel_as(Side.FIRM)

    def mark(self, request, *args, **kwargs):
        return self.mark_as(Side.FIRM)

    def confirm(self, request, *args, **kwargs):
        return self.confirm_as(Side.FIRM)

    def take_back(self, request, *args, **kwargs):
        return self.take_back_as(Side.FIRM)
