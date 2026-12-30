from decimal import Decimal

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from config.modules import all_codes

from .coverage import reach_of
from .models import (
    Business,
    BusinessPhoto,
    City,
    ServiceCategory,
    ServicePackage,
    VenueFacts,
)


class CitySerializer(serializers.ModelSerializer):
    class Meta:
        model = City
        fields = ["slug", "name", "name_en", "country", "latitude", "longitude"]


class CityWithCountSerializer(CitySerializer):
    business_count = serializers.IntegerField(read_only=True)

    class Meta(CitySerializer.Meta):
        fields = CitySerializer.Meta.fields + ["business_count"]


class BusinessSearchSerializer(serializers.Serializer):
    """Какво може да се подаде на търсачката."""

    q = serializers.CharField(max_length=80, required=False)
    city = serializers.SlugField(required=False)
    category = serializers.ChoiceField(choices=ServiceCategory.choices, required=False)
    # Всички фирми на един модул: „MAG“ — рокли, костюми, грим и прическа, маникюр.
    module = serializers.ChoiceField(choices=all_codes(), required=False)
    free_on = serializers.DateField(required=False)
    lat = serializers.FloatField(min_value=-90, max_value=90, required=False)
    lon = serializers.FloatField(min_value=-180, max_value=180, required=False)
    radius_km = serializers.FloatField(min_value=1, max_value=500, default=50)
    # По залите и менютата (VenueFacts): фирма без такива факти не излиза,
    # щом се пита за някое от долните. garden=0 и parking=0 не отсяват нищо.
    seats = serializers.IntegerField(min_value=1, max_value=100_000, required=False)
    price_to = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False
    )
    garden = serializers.BooleanField(required=False)
    parking = serializers.BooleanField(required=False)
    # С град: и фирмите, които идват в него отдругаде (coverage.py).
    visiting = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if ("lat" in attrs) != ("lon" in attrs):
            raise serializers.ValidationError(_("Give both lat and lon, or neither."))
        return attrs


class BusinessPhotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = BusinessPhoto
        fields = ["id", "image_url", "caption"]


class VenueFactsSerializer(serializers.ModelSerializer):
    class Meta:
        model = VenueFacts
        fields = [
            "seats_min",
            "seats_max",
            "price_per_person_from",
            "has_garden",
            "has_parking",
        ]
        read_only_fields = fields


class BusinessSerializer(serializers.ModelSerializer):
    """Фирма в резултатите от търсенето."""

    city = CitySerializer(read_only=True)
    cover_photo = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()
    # null, когато за фирмата няма факти.
    venue_facts = VenueFactsSerializer(read_only=True)
    # Има ли видима услуга с цена: без диапазон картата не пише „Без посочена цена“.
    has_service_price = serializers.SerializerMethodField()

    class Meta:
        model = Business
        fields = [
            "id",
            "name",
            "category",
            "description",
            "city",
            "address",
            "latitude",
            "longitude",
            "currency",
            "price_from",
            "price_to",
            "phone",
            "website",
            "cover_photo",
            "distance_km",
            # Примерна фирма от пробните данни: сайтът я показва със знак.
            "is_demo",
            "venue_facts",
            "has_service_price",
        ]
        read_only_fields = fields

    def get_has_service_price(self, business):
        # Услугите идват наготово (prefetch_related), за да няма заявка на фирма.
        return any(
            package.is_active and package.price is not None for package in business.packages.all()
        )

    def get_cover_photo(self, business):
        photos = list(business.photos.all())
        return photos[0].image_url if photos else None

    def get_distance_km(self, business):
        distance = getattr(business, "distance_km", None)
        return None if distance is None else round(distance, 1)


class ServicePackageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServicePackage
        fields = ["id", "name", "description", "price", "unit"]


class BusinessDetailSerializer(BusinessSerializer):
    """Страницата на една фирма: всичко от списъка, плюс снимките и услугите."""

    photos = BusinessPhotoSerializer(many=True, read_only=True)
    packages = serializers.SerializerMethodField()
    # Докъде работи фирмата (coverage.py); null за вид, който не пътува.
    coverage = serializers.SerializerMethodField()

    class Meta(BusinessSerializer.Meta):
        fields = BusinessSerializer.Meta.fields + ["photos", "packages", "coverage"]

    def get_coverage(self, business):
        reach = reach_of(business)
        if reach is None:
            return None
        towns = [
            {
                "slug": town.slug,
                "name": town.name,
                "latitude": town.latitude,
                "longitude": town.longitude,
            }
            for town in reach["towns"]
        ]
        return {"scope": reach["scope"], "towns": towns}

    def get_packages(self, business):
        active = [package for package in business.packages.all() if package.is_active]
        return ServicePackageSerializer(active, many=True).data
