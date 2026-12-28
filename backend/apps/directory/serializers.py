from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from config.modules import all_codes

from .models import Business, BusinessPhoto, City, ServiceCategory, ServicePackage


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

    def validate(self, attrs):
        if ("lat" in attrs) != ("lon" in attrs):
            raise serializers.ValidationError(_("Give both lat and lon, or neither."))
        return attrs


class BusinessPhotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = BusinessPhoto
        fields = ["id", "image_url", "caption"]


class BusinessSerializer(serializers.ModelSerializer):
    """Фирма в резултатите от търсенето."""

    city = CitySerializer(read_only=True)
    cover_photo = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()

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
        ]
        read_only_fields = fields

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

    class Meta(BusinessSerializer.Meta):
        fields = BusinessSerializer.Meta.fields + ["photos", "packages"]

    def get_packages(self, business):
        active = [package for package in business.packages.all() if package.is_active]
        return ServicePackageSerializer(active, many=True).data
