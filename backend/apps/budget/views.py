"""Адресите на редовете в сметката: weddings/<id>/budget/lines/ — добавяне, промяна, триене.

Простата сметка е безплатна (няма `feature`). Гледат и променят я само двамата
от двойката (rights.py). Всяка промяна и триене тръгват от видимите редове:
чуждият скрит ред е 404 като липсващия. Списъкът и сборовете идват от
GET …/budget/ (apps/weddings/views.py) — тук четене няма.
"""

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import WeddingScopedViewSet
from apps.weddings.rights import Section

from .models import BudgetLine
from .serializers import (
    BudgetLineSerializer,
    BudgetLineWriteSerializer,
    TaskLineWriteSerializer,
)
from .services import add_line, change_line, delete_line, visible_lines


class BudgetLineViewSet(WeddingScopedViewSet):
    queryset = BudgetLine.objects.all()
    serializer_class = BudgetLineSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    section = Section.BUDGET

    def get_queryset(self):
        return visible_lines(self.wedding, self.request.user)

    def create(self, request, **kwargs):
        data = BudgetLineWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        line = add_line(self.wedding, request.user, **data.validated_data)
        return Response(self.get_serializer(line).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, **kwargs):
        line = self.get_object()
        serializer_class = TaskLineWriteSerializer if line.task_id else BudgetLineWriteSerializer
        data = serializer_class(line, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        line = change_line(self.wedding, request.user, line, **data.validated_data)
        return Response(self.get_serializer(line).data)

    def destroy(self, request, **kwargs):
        delete_line(self.wedding, request.user, self.get_object())
        return Response(status=status.HTTP_204_NO_CONTENT)
