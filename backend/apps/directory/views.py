from django.db.models import Count, Q
from django.utils import translation
from django.utils.functional import cached_property
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from . import coverage
from .models import Business, BusinessStatus, CategoryPolicy, City, ServiceCategory
from .modules import categories_of, module_of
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


def shown_kinds() -> list[str]:
    """Видовете, които младоженците виждат в момента."""
    return list(CategoryPolicy.objects.shown().values_list("category", flat=True))


class CategoryListView(PublicMixin, APIView):
    """Видовете услуги, които платформата познава — и затворените, с is_open: false.

    „value“ и „key“ са едно и също; „module“ е съкращението на модула на вида.
    Етикетът е на английски, какъвто и да е езикът на заявката.
    """

    def get(self, request):
        opened = set(shown_kinds())
        with translation.override("en"):
            rows = [
                {
                    "value": value,
                    "key": value,
                    "label": str(label),
                    "module": module_of(value),
                    "is_open": value in opened,
                }
                for value, label in ServiceCategory.choices
            ]
        return Response(rows)


class CityListView(PublicMixin, generics.ListAPIView):
    """Градовете, в които платформата работи, с броя фирми във всеки."""

    serializer_class = CityWithCountSerializer
    pagination_class = None

    def get_queryset(self):
        # Същото правило като approved(): фирма от затворен вид не се брои.
        approved = Count(
            "businesses",
            filter=Q(
                businesses__status=BusinessStatus.APPROVED,
                businesses__category__in=shown_kinds(),
            ),
        )
        # Редът е казан изрично: при броене Django не слага реда от модела, а
        # без ред PostgreSQL връща градовете разбъркани. Наредени са, както са
        # пуснати — големите градове са първи.
        cities = City.objects.filter(is_active=True).annotate(business_count=approved)
        return cities.order_by("id")


def read_search(request) -> dict:
    """Проверените параметри на търсенето; „town“ е градът, за който се търсят и гостуващи."""
    search = BusinessSearchSerializer(data=request.query_params)
    search.is_valid(raise_exception=True)
    params = dict(search.validated_data)
    params["town"] = coverage.searched_town(params)
    return params


def matching(businesses, params: dict):
    """Филтрите на търсенето (прочетени с read_search) върху фирмите.

    Един и същ отсев за списъка и за картата, за да дават едни и същи фирми.
    Разстоянието (lat, lon, radius_km) не е тук: то нарежда и мери, прилага го
    викащият с near().
    """
    if "q" in params:
        businesses = businesses.filter(name__icontains=params["q"])
    if params.get("town"):
        businesses = businesses.filter(coverage.reaches(params["town"]))
    elif "city" in params:
        businesses = businesses.filter(city__slug=params["city"])
    if "category" in params:
        businesses = businesses.filter(category=params["category"])
    if "module" in params:
        businesses = businesses.filter(category__in=categories_of(params["module"]))
    if "free_on" in params:
        businesses = businesses.free_on(params["free_on"])
    if "seats" in params:
        # „Има ли място за толкова гости“: най-голямата подредба ги побира.
        # Малката подредба не е долна граница — зала за 200 побира и 150.
        businesses = businesses.filter(venue_facts__seats_max__gte=params["seats"])
    if "price_to" in params:
        businesses = businesses.filter(
            venue_facts__price_per_person_from__lte=params["price_to"]
        )
    if params.get("garden"):
        businesses = businesses.filter(venue_facts__has_garden=True)
    if params.get("parking"):
        businesses = businesses.filter(venue_facts__has_parking=True)
    return businesses


class BusinessListView(PublicMixin, generics.ListAPIView):
    """Сватбената търсачка.

    Търси одобрените фирми по град, вид услуга или модул, част от името, свободна
    дата и — за ресторантите — брой места, куверт, градина и паркинг. Фирмите от затворен вид ги няма: търсене по такъв вид връща празен списък.
    С lat и lon резултатът е нареден от най-близката фирма и всяка носи
    разстоянието си в километри.

    С city и visiting=1 излизат и фирмите, които идват в града отдругаде: след
    местните, а visiting_count казва колко са.
    """

    serializer_class = BusinessSerializer

    @cached_property
    def params(self) -> dict:
        return read_search(self.request)

    def get_queryset(self):
        params = self.params

        businesses = (
            Business.objects.approved()
            .select_related("city", "venue_facts")
            .prefetch_related("photos", "packages")
        )
        businesses = matching(businesses, params)
        if "lat" in params:
            return businesses.near(params["lat"], params["lon"], params["radius_km"])
        if params["town"]:
            return coverage.local_first(businesses, params["town"])
        return businesses.order_by("name", "id")

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        town = self.params["town"]
        if town:
            found = self.filter_queryset(self.get_queryset())
            response.data["visiting_count"] = found.exclude(city_id=town.pk).count()
        return response


class BusinessDetailView(PublicMixin, generics.RetrieveAPIView):
    serializer_class = BusinessDetailSerializer
    queryset = (
        Business.objects.approved()
        .select_related("city", "venue_facts", "coverage")
        .prefetch_related("photos", "packages")
    )


# Картата на сайта (истинска, с улици — frontend/src/modules/be/map) е на България.
MAP_COUNTRY = "BG"


class BusinessMapView(PublicMixin, APIView):
    """GET /api/businesses/map/ — точките за картата, всичките в един лек отговор.

    Само фирмите, които младоженците виждат (approved()), в градовете в България,
    и само това, което картата рисува: номер, име, вид, град, място и знакът за
    примерна фирма. Без телефон, имейл, описание и цени — тях сайтът пита за една
    фирма, когато човек я посочи. Мястото е или двойка числа, или нищо: фирма с
    само едно от двете е без място и се показва по град. „cities“ са градовете на
    тези фирми с техните центрове, в реда на списъка с градове.

    Приема същите параметри като търсачката (GET /api/businesses/) и тогава дава
    точно намерените от нея фирми (в България), без страници — за „Карта“ в
    търсенето на сайта. Сгрешен параметър е 400, както там.
    """

    def get(self, request):
        params = read_search(request)
        town = params["town"]
        businesses = matching(
            Business.objects.approved().filter(city__country=MAP_COUNTRY), params
        )
        if "lat" in params:
            near = businesses.near(params["lat"], params["lon"], params["radius_km"])
            businesses = businesses.filter(pk__in=[business.pk for business in near])
        ordered = (
            coverage.local_first(businesses, town) if town else businesses.order_by("name", "id")
        )
        rows = (
            ordered.values(
                "id",
                "name",
                "category",
                "latitude",
                "longitude",
                "is_demo",
                "city_id",
                "city__slug",
                "city__name",
                "city__latitude",
                "city__longitude",
            )
        )
        cities = {}
        firms = []
        for row in rows:
            cities[row["city_id"]] = {
                "slug": row["city__slug"],
                "name": row["city__name"],
                "latitude": row["city__latitude"],
                "longitude": row["city__longitude"],
            }
            placed = row["latitude"] is not None and row["longitude"] is not None
            firms.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "category": row["category"],
                    "city": row["city__slug"],
                    "latitude": row["latitude"] if placed else None,
                    "longitude": row["longitude"] if placed else None,
                    "is_demo": row["is_demo"],
                }
            )
        # Само гостуващи фирми: търсеният град пак е тук, за да се отвори картата в него.
        if town and firms and town.country == MAP_COUNTRY:
            cities[town.pk] = {
                "slug": town.slug,
                "name": town.name,
                "latitude": town.latitude,
                "longitude": town.longitude,
            }
        return Response({"cities": [cities[key] for key in sorted(cities)], "firms": firms})
