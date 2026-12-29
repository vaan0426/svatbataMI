"""Адресите, с които собственикът впише и държи страницата на фирмата си: нова
фирма, самата страница, изпращането за одобрение, услугите и заетите дни.

Всичко под /api/businesses/<номер>/… тук е само за хората, които управляват
фирмата (BusinessScopedViewSet): чужда и липсваща фирма са едно и също 404.
Гледането става и без потвърден имейл; всеки запис го иска, а пробният профил
се отказва на входа (apps/accounts/authentication.py). Нищо от тези адреси не
казва нещо за двойки: няма запитвания, сделки, бройки и дати на сватби.

Правилата са в owner_page.py, а състоянието се сменя само в approval.py.
"""

import re
from calendar import monthrange
from datetime import date

from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AccountKind
from apps.core.exceptions import Denied
from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import BusinessScopedViewSet, find_or_404

from . import owner_page
from .models import Business, BusyDate, ServicePackage
from .owner_serializers import (
    BusyDateSerializer,
    BusyNoteSerializer,
    BusyRangeSerializer,
    BusyWindowSerializer,
    MoveSerializer,
    NewFirmSerializer,
    OwnerPackageSerializer,
    OwnerPageChangeSerializer,
    OwnerPageSerializer,
)

# Най-дългият период, който календарът чете наведнъж.
WINDOW_MAX_DAYS = 400


class BusinessAccountRequired(Denied):
    default_code = "business_account_required"
    default_detail = _("Only a business account can add a firm.")


class IsBusinessAccount(BasePermission):
    """Фирма вписва само фирмен профил; личният е за сватбата."""

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.user.account_kind != AccountKind.BUSINESS:
            raise BusinessAccountRequired()
        return True


def page_answer(
    business_id,
    *,
    code: int = status.HTTP_200_OK,
    sent_for_check: bool = False,
    change_withdrawn: bool = False,
):
    """Страницата, прочетена наново след записа."""
    businesses = Business.objects.select_related("city").prefetch_related("photos")
    business = find_or_404(businesses, business_id)
    context = {"sent_for_check": sent_for_check, "change_withdrawn": change_withdrawn}
    return Response(OwnerPageSerializer(business, context=context).data, status=code)


def read_body(serializer_class, request, *args, **kwargs) -> dict:
    """Проверените стойности от тялото на заявката."""
    serializer = serializer_class(*args, data=request.data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class MyBusinessesView(APIView):
    """POST /api/my/businesses/ — нова фирма като чернова."""

    permission_classes = [IsAuthenticated, IsBusinessAccount, IsVerifiedEmail]

    def post(self, request):
        values = read_body(NewFirmSerializer, request)
        firm = owner_page.create_firm(request.user, **values)
        return page_answer(firm.pk, code=status.HTTP_201_CREATED)


class OwnerPageViewSet(BusinessScopedViewSet):
    """Страницата на фирмата: гледане, промяна, отказ от чакаща промяна, триене на
    чернова и изпращане."""

    # Нужен е и на OPTIONS: без него заявката за описанието на адреса пада.
    serializer_class = OwnerPageSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def retrieve(self, request, **kwargs):
        return page_answer(self.business.pk)

    def partial_update(self, request, **kwargs):
        changes = read_body(OwnerPageChangeSerializer, request, self.business, partial=True)
        saved = owner_page.save_page(request.user, self.business.pk, changes)
        return page_answer(
            self.business.pk, sent_for_check=saved.sent, change_withdrawn=saved.withdrawn
        )

    def withdraw(self, request, **kwargs):
        withdrawn = owner_page.withdraw_change(request.user, self.business.pk)
        return page_answer(self.business.pk, change_withdrawn=withdrawn)

    def destroy(self, request, **kwargs):
        owner_page.delete_draft(request.user, self.business.pk)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def submit(self, request, **kwargs):
        owner_page.send_for_approval(request.user, self.business.pk)
        return page_answer(self.business.pk)


class OwnerPackageViewSet(
    BusinessScopedViewSet,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    """Услугите с цени: всички, и скритите, по реда на фирмата."""

    queryset = ServicePackage.objects.order_by("order", "id")
    serializer_class = OwnerPackageSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    # Услугите на една фирма са малко (packages_per_firm) и екранът ги иска всички.
    pagination_class = None

    def perform_create(self, serializer):
        serializer.instance = owner_page.add_package(
            self.request.user, self.business.pk, serializer.validated_data
        )

    def perform_update(self, serializer):
        serializer.instance = owner_page.change_package(
            self.request.user,
            self.business.pk,
            serializer.instance.pk,
            serializer.validated_data,
        )

    def perform_destroy(self, instance):
        owner_page.delete_package(self.request.user, self.business.pk, instance.pk)

    def move(self, request, **kwargs):
        step = MoveSerializer.STEPS[read_body(MoveSerializer, request)["direction"]]
        owner_page.move_package(request.user, self.business.pk, self.get_object().pk, step)
        return self.list(request)


def day_or_404(text: str) -> date:
    """Денят от адреса (ГГГГ-ММ-ДД); друго там означава, че такъв адрес няма."""
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text):
        try:
            return date.fromisoformat(text)
        except ValueError:
            pass
    raise NotFound()


class OwnerBusyDateViewSet(BusinessScopedViewSet):
    """Заетите дни на фирмата с личните ѝ бележки."""

    queryset = BusyDate.objects.order_by("date")
    serializer_class = BusyDateSerializer
    lookup_field = "date"
    lookup_url_kwarg = "day"
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def list(self, request, **kwargs):
        search = BusyWindowSerializer(data=request.query_params)
        search.is_valid(raise_exception=True)
        today, last_day = owner_page.calendar_bounds(self.business)
        start, end = search.validated_data.get("from"), search.validated_data.get("to")
        # Без нищо — текущият месец; само с единия край — до края (от началото) на месеца му.
        if start is None:
            start = (end or today).replace(day=1)
        if end is None:
            end = start.replace(day=monthrange(start.year, start.month)[1])
        if end < start:
            raise ValidationError({"to": [_("The last day is before the first one.")]})
        if (end - start).days >= WINDOW_MAX_DAYS:
            raise ValidationError({"to": [_("The period is too long.")]})
        rows = self.get_queryset().filter(date__range=(start, end))
        return Response(
            {
                "today": today.isoformat(),
                "last_day": last_day.isoformat(),
                "dates": self.get_serializer(rows, many=True).data,
            }
        )

    def create(self, request, **kwargs):
        values = read_body(BusyRangeSerializer, request)
        added, already = owner_page.mark_days(
            request.user,
            self.business.pk,
            values["date_from"],
            values.get("date_to", values["date_from"]),
            values.get("note", ""),
        )
        return Response({"added": added, "already": already})

    def mark(self, request, day: str, **kwargs):
        day = day_or_404(day)
        note = read_body(BusyNoteSerializer, request).get("note")
        row = owner_page.mark_day(request.user, self.business.pk, day, note)
        return Response(BusyDateSerializer(row).data)

    def free(self, request, day: str, **kwargs):
        owner_page.free_day(request.user, self.business.pk, day_or_404(day))
        return Response(status=status.HTTP_204_NO_CONTENT)
