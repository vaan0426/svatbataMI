from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.budget.serializers import BudgetSummarySerializer
from apps.budget.services import summarize
from apps.core.exceptions import Denied
from apps.core.permissions import IsVerifiedEmail, IsWeddingMember
from apps.plans.services import keep_package_rules

from .models import Wedding
from .rights import Section, rights_for
from .serializers import WeddingSerializer


class PersonalAccountRequired(Denied):
    default_code = "personal_account_required"
    default_detail = _("Only a personal account can create a wedding.")


class ActiveWeddingExists(Denied):
    default_code = "active_wedding_exists"
    default_detail = _("You already have a wedding that has not passed yet.")


class WeddingViewSet(viewsets.ModelViewSet):
    """Сватбите на влезлия човек. Чужда сватба не се вижда изобщо.

    Профила гледа всеки с достъп до сватбата; променят го само двамата от
    двойката; сметката виждат само те; сватбата трие само собственикът.
    Без потвърден имейл профилът само разглежда: не прави, не променя и не
    трие сватба (IsVerifiedEmail пуска само гледането).
    """

    serializer_class = WeddingSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail, IsWeddingMember]
    # Разделът, който пази всяко действие тук; /budget/ го сменя долу.
    section = Section.PROFILE

    def get_queryset(self):
        return (
            Wedding.objects.visible_to(self.request.user)
            .select_related("venue", "layout__hall", "menu")
            .in_order()
        )

    def perform_create(self, serializer):
        """Сватба прави само личен профил и само една действаща наведнъж."""
        user = self.request.user
        if not user.is_personal:
            raise PersonalAccountRequired()
        with transaction.atomic():
            # Редът на човека се заключва, за да не минат две заявки в една
            # и съща секунда покрай проверката.
            get_user_model().objects.select_for_update().get(pk=user.pk)
            new = Wedding(owner=user, **serializer.validated_data)
            if new.is_active and Wedding.objects.has_active(user):
                raise ActiveWeddingExists()
            serializer.save(owner=user)

    def perform_update(self, serializer):
        """Промяна на профила от двойката.

        - Платена сватба: името ѝ и датата ѝ следват правилата на пакета
          (plans.services.keep_package_rules) — датата на пакета се мести
          заедно с тази на сватбата, броено и в граници.
        - Отминала сватба не се „съживява“ с нова дата, докато има друга действаща.
        """
        was_active = serializer.instance.is_active
        with transaction.atomic():
            try:
                keep_package_rules(
                    serializer.instance, serializer.validated_data, by=self.request.user
                )
            except DjangoValidationError as error:
                raise serializers.ValidationError({"date": error.messages}) from error
            wedding = serializer.save()
            revived = wedding.is_active and not was_active
            if revived and Wedding.objects.has_active(wedding.owner_id, exclude=wedding):
                # Отказът връща и записаното по-горе.
                raise ActiveWeddingExists()

    def perform_destroy(self, instance):
        if not rights_for(instance, self.request.user).can_delete_wedding:
            raise PermissionDenied(_("Only the owner can delete the wedding."))
        instance.delete()

    @action(detail=True, methods=["get"], section=Section.BUDGET)
    def budget(self, request, pk=None):
        """Колко струва сватбата до момента."""
        summary = summarize(self.get_object(), request.user)
        return Response(BudgetSummarySerializer(summary).data)
