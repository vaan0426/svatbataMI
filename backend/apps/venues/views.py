"""Адресите на залите, подредбите, масите, менютата и условията.

Всичко е за хората, които управляват фирмата (BusinessScopedViewSet): чужда
или несъществуваща фирма, както и ред от чужда фирма, дават 404. Изключение са
списъците със залите и с менютата и гледането на условията: тях гледа всеки, но
само за фирма, която младоженците виждат.

Наемът и минималната консумация на залата се дават на хората извън фирмата само
ако ресторантът е разрешил (PublicHallSerializer).

Списъците не са на страници: залите, масите и ястията на една фирма са малко и
екранът ги иска всички наведнъж.
"""

from functools import cached_property

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, serializers
from rest_framework.permissions import SAFE_METHODS, AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.settings import api_settings

from apps.core.permissions import IsVerifiedEmail
from apps.core.services import get_setting
from apps.core.viewsets import BusinessScopedViewSet, find_or_404
from apps.directory.models import Business, ServiceCategory, VenueFacts
from apps.directory.serializers import VenueFactsSerializer

from .models import (
    Hall,
    HallLayout,
    HallTable,
    Menu,
    MenuItem,
    VenueTerms,
    check_is_venue,
)
from .serializers import (
    AmenitiesSerializer,
    HallLayoutSerializer,
    HallSerializer,
    HallTableSerializer,
    MenuItemSerializer,
    MenuSerializer,
    PublicHallSerializer,
    PublicMenuSerializer,
    VenueTermsSerializer,
)
from .services import confirm_allergens, refresh_search_facts


def require_venue(business):
    """Зали и менюта има само ресторант или зала — иначе 400 с обяснение."""
    try:
        check_is_venue(business)
    except DjangoValidationError as error:
        raise serializers.ValidationError(error.message_dict) from error


class FirmViewSet(
    BusinessScopedViewSet,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    """Нещо на фирмата, което собственикът държи сам."""

    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    pagination_class = None

    def perform_create(self, serializer):
        require_venue(self.business)
        super().perform_create(serializer)


class PublicListMixin:
    """Списъкът се гледа и от хора, които не управляват фирмата — и без вход."""

    # Кое действие е отворено за тях.
    public_action = "list"

    @cached_property
    def is_public_read(self) -> bool:
        if self.action != self.public_action or self.request.method not in SAFE_METHODS:
            return False
        managed = Business.objects.managed_by(self.request.user)
        return not managed.filter(pk=self.kwargs["business_pk"]).exists()

    def get_permissions(self):
        return [AllowAny()] if self.is_public_read else super().get_permissions()

    @cached_property
    def shown_business(self):
        return find_or_404(Business.objects.approved(), self.kwargs["business_pk"])

    def get_scope(self):
        return self.shown_business if self.is_public_read else super().get_scope()

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.is_public_read:
            queryset = self.public_only(
                queryset.filter(business__category=ServiceCategory.VENUE)
            )
        return queryset

    def public_only(self, queryset):
        return queryset


class HallViewSet(PublicListMixin, FirmViewSet):
    queryset = Hall.objects.prefetch_related("layouts__tables")
    serializer_class = HallSerializer

    def get_serializer_class(self):
        return PublicHallSerializer if self.is_public_read else super().get_serializer_class()


class MenuViewSet(PublicListMixin, FirmViewSet):
    queryset = Menu.objects.prefetch_related("items")
    serializer_class = MenuSerializer

    def get_serializer_class(self):
        return PublicMenuSerializer if self.is_public_read else super().get_serializer_class()

    def public_only(self, queryset):
        return queryset.filter(is_active=True)

    def lock_menu(self):
        """Заключва реда на менюто, ПРЕДИ да се прочете: ястие, добавено в същата
        секунда, сваля отметката, а записът на прочетеното по-рано меню не бива
        да я върне."""
        own = Menu.objects.filter(business=self.business, pk=self.kwargs["pk"])
        own.select_for_update(no_key=True).first()

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            self.lock_menu()
            return super().update(request, *args, **kwargs)

    def confirm_allergens(self, request, **kwargs):
        """Отметката „алергените са проверени“ — изрично действие на собственика."""
        with transaction.atomic():
            self.lock_menu()
            menu = self.get_object()
            require_venue(self.business)
            confirm_allergens(menu)
        return Response(self.get_serializer(menu).data)


class ChildViewSet(FirmViewSet):
    """Ред под зала, подредба или меню: `parent_field` сочи към горния ред, а
    `parent_pk` от адреса казва кой е той (при списък и при нов ред)."""

    parent_model = None
    parent_field = None
    # Откъде горният ред стига до фирмата си.
    parent_scope_field = "business"

    @cached_property
    def parent(self):
        own = self.parent_model.objects.filter(**{self.parent_scope_field: self.business})
        return find_or_404(own, self.kwargs["parent_pk"])

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if "parent_pk" in kwargs:
            # 404 за чужд горен ред — преди да се гледа какво е пратено.
            self.parent

    def get_queryset(self):
        queryset = super().get_queryset()
        if "parent_pk" in self.kwargs:
            queryset = queryset.filter(**{self.parent_field: self.parent})
        return queryset

    def lock(self, parent):
        """Заключва горния ред, докато трае записът: две заявки в една и съща
        секунда не минават заедно покрай границата и проверката за еднакви имена."""
        self.parent_model.objects.select_for_update(no_key=True).filter(pk=parent.pk).first()

    def create(self, request, *args, **kwargs):
        with transaction.atomic():
            self.lock(self.parent)
            return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            self.lock(getattr(self.get_object(), self.parent_field))
            return super().update(request, *args, **kwargs)

    def perform_create(self, serializer):
        require_venue(self.business)
        serializer.save(**{self.parent_field: self.parent})

    def perform_update(self, serializer):
        # Горният ред не е поле за писане: редът си остава където е.
        serializer.save()


class HallLayoutViewSet(ChildViewSet):
    queryset = HallLayout.objects.select_related("hall").prefetch_related("tables")
    serializer_class = HallLayoutSerializer
    scope_field = "hall__business"
    parent_model = Hall
    parent_field = "hall"

    def perform_create(self, serializer):
        limit = get_setting("layouts_per_hall", 0)
        if self.parent.layouts.count() >= limit:
            message = _("This hall already has the most seating layouts allowed (%(limit)d).")
            raise serializers.ValidationError(
                {api_settings.NON_FIELD_ERRORS_KEY: [message % {"limit": limit}]}
            )
        super().perform_create(serializer)


class HallTableViewSet(ChildViewSet):
    queryset = HallTable.objects.select_related("layout")
    serializer_class = HallTableSerializer
    scope_field = "layout__hall__business"
    parent_model = HallLayout
    parent_field = "layout"
    parent_scope_field = "hall__business"


class MenuItemViewSet(ChildViewSet):
    queryset = MenuItem.objects.select_related("menu")
    serializer_class = MenuItemSerializer
    scope_field = "menu__business"
    parent_model = Menu
    parent_field = "menu"

    def destroy(self, request, *args, **kwargs):
        """Първо менюто, после ястието — както при промяна. Триенето пише и в
        менюто (пада отметката): в обратен ред двете заявки за едно ястие биха
        се чакали взаимно."""
        with transaction.atomic():
            self.lock(self.get_object().menu)
            return super().destroy(request, *args, **kwargs)


class VenueFactsViewSet(BusinessScopedViewSet):
    """Фактите за търсенето: собственикът ги гледа и отбелязва градина и паркинг."""

    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def answer(self, facts):
        return Response(VenueFactsSerializer(facts or VenueFacts(business=self.business)).data)

    def retrieve(self, request, **kwargs):
        return self.answer(VenueFacts.objects.filter(business=self.business).first())

    def partial_update(self, request, **kwargs):
        # partial: неизпратената отметка не се пипа, и когато идва от формуляр.
        sent = AmenitiesSerializer(data=request.data, partial=True)
        sent.is_valid(raise_exception=True)
        require_venue(self.business)
        return self.answer(refresh_search_facts(self.business.pk, **sent.validated_data))


class VenueTermsViewSet(PublicListMixin, BusinessScopedViewSet):
    """Условията на ресторанта: един запис на фирма, гледа се и се заменя цял."""

    # Двете са за OPTIONS: то описва тялото на PUT и без тях пада.
    serializer_class = VenueTermsSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]
    public_action = "retrieve"

    def get_object(self):
        return VenueTerms.objects.filter(business=self.business).first() or VenueTerms()

    def retrieve(self, request, **kwargs):
        rows = VenueTerms.objects.filter(business=self.get_scope())
        if self.is_public_read:
            rows = rows.filter(business__category=ServiceCategory.VENUE)
        # Няма ли ред — празен, незаписан: „още нищо не е казано“.
        return Response(VenueTermsSerializer(rows.first() or VenueTerms()).data)

    def update(self, request, **kwargs):
        if self.business.category != ServiceCategory.VENUE:
            message = _("Only a restaurant / venue can have terms.")
            raise serializers.ValidationError({"business": [message]})
        with transaction.atomic():
            # Две първи записвания в една и съща секунда не правят два реда.
            Business.objects.select_for_update(no_key=True).filter(pk=self.business.pk).first()
            own = VenueTerms.objects.filter(business=self.business).first()
            sent = VenueTermsSerializer(own, data=request.data)
            sent.is_valid(raise_exception=True)
            sent.save(business=self.business)
        return Response(sent.data)
