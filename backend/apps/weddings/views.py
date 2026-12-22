from django.utils.translation import gettext_lazy as _
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.accounts.models import Role
from apps.budget.serializers import BudgetSummarySerializer
from apps.budget.services import summarize

from .models import Wedding
from .serializers import WeddingSerializer

# Сватба създават младоженците или агенцията, която я води вместо тях.
CAN_CREATE_WEDDING = {Role.COUPLE, Role.AGENCY, Role.ADMIN}


class WeddingViewSet(viewsets.ModelViewSet):
    """Сватбите на влезлия човек. Чужда сватба не се вижда изобщо."""

    serializer_class = WeddingSerializer

    def get_queryset(self):
        return (
            Wedding.objects.visible_to(self.request.user)
            .select_related("venue", "layout__hall", "menu")
            .order_by("date", "id")
        )

    def perform_create(self, serializer):
        if self.request.user.role not in CAN_CREATE_WEDDING:
            raise PermissionDenied(_("Only a couple or a wedding agency can create a wedding."))
        serializer.save(owner=self.request.user)

    def perform_destroy(self, instance):
        if instance.owner_id != self.request.user.pk:
            raise PermissionDenied(_("Only the owner can delete the wedding."))
        instance.delete()

    @action(detail=True, methods=["get"])
    def budget(self, request, pk=None):
        """Колко струва сватбата до момента."""
        return Response(BudgetSummarySerializer(summarize(self.get_object())).data)
