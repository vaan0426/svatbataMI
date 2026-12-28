from django.db.models import Count, Q
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Business, City, ServiceCategory
from .serializers import (
    BusinessDetailSerializer,
    BusinessSearchSerializer,
    BusinessSerializer,
    CityWithCountSerializer,
)


class PublicMixin:
    """Търсачката се ползва и без вход."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]


class CategoryListView(PublicMixin, APIView):
    """Видовете услуги, които платформата познава."""

    def get(self, request):
        return Response(
            [{"value": value, "label": label} for value, label in ServiceCategory.choices]
        )


class CityListView(PublicMixin, generics.ListAPIView):
    """Градовете, в които платформата работи, с броя фирми във всеки."""

    serializer_class = CityWithCountSerializer
    pagination_class = None

    def get_queryset(self):
        approved = Count("businesses", filter=Q(businesses__is_approved=True))
        # Редът е казан изрично: при броене Django не слага реда от модела, а
        # без ред PostgreSQL връща градовете разбъркани. Наредени са, както са
        # пуснати — големите градове са първи.
        cities = City.objects.filter(is_active=True).annotate(business_count=approved)
        return cities.order_by("id")


class BusinessListView(PublicMixin, generics.ListAPIView):
    """Сватбената търсачка.

    Търси одобрените фирми по град, вид услуга, част от името и свободна дата.
    С lat и lon резултатът е нареден от най-близката фирма и всяка носи
    разстоянието си в километри.
    """

    serializer_class = BusinessSerializer

    def get_queryset(self):
        search = BusinessSearchSerializer(data=self.request.query_params)
        search.is_valid(raise_exception=True)
        params = search.validated_data

        businesses = Business.objects.approved().select_related("city").prefetch_related("photos")
        if "q" in params:
            businesses = businesses.filter(name__icontains=params["q"])
        if "city" in params:
            businesses = businesses.filter(city__slug=params["city"])
        if "category" in params:
            businesses = businesses.filter(category=params["category"])
        if "free_on" in params:
            businesses = businesses.free_on(params["free_on"])
        if "lat" in params:
            return businesses.near(params["lat"], params["lon"], params["radius_km"])
        return businesses.order_by("name", "id")


class BusinessDetailView(PublicMixin, generics.RetrieveAPIView):
    serializer_class = BusinessDetailSerializer
    queryset = (
        Business.objects.approved().select_related("city").prefetch_related("photos", "packages")
    )
