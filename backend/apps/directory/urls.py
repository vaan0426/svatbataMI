from django.urls import path

from .coverage_views import CoverageViewSet
from .owner_views import (
    MyBusinessesView,
    OwnerBusyDateViewSet,
    OwnerPackageViewSet,
    OwnerPageViewSet,
)
from .views import (
    BusinessDetailView,
    BusinessListView,
    BusinessMapView,
    CategoryListView,
    CityListView,
)

urlpatterns = [
    path("categories/", CategoryListView.as_view(), name="category-list"),
    path("cities/", CityListView.as_view(), name="city-list"),
    path("businesses/", BusinessListView.as_view(), name="business-list"),
    path("businesses/<int:pk>/", BusinessDetailView.as_view(), name="business-detail"),
    path("businesses/map/", BusinessMapView.as_view(), name="business-map"),
]


# --- Страницата на фирмата, както я държи собственикът (owner_views.py) -------------


def firm(tail, viewset, actions, name):
    route = f"businesses/<int:business_pk>/{tail}"
    return path(route, viewset.as_view(actions), name=name)


urlpatterns += [
    path("my/businesses/", MyBusinessesView.as_view(), name="my-business-list"),
    firm(
        "page/",
        OwnerPageViewSet,
        {"get": "retrieve", "patch": "partial_update", "delete": "destroy"},
        "owner-page",
    ),
    firm("coverage/", CoverageViewSet, {"get": "retrieve", "put": "replace"}, "owner-coverage"),
    firm("page/change/", OwnerPageViewSet, {"delete": "withdraw"}, "owner-page-change"),
    firm("submit/", OwnerPageViewSet, {"post": "submit"}, "owner-page-submit"),
    firm("packages/", OwnerPackageViewSet, {"get": "list", "post": "create"}, "owner-package-list"),
    firm(
        "packages/<int:pk>/",
        OwnerPackageViewSet,
        {"get": "retrieve", "patch": "partial_update", "delete": "destroy"},
        "owner-package-detail",
    ),
    firm("packages/<int:pk>/move/", OwnerPackageViewSet, {"post": "move"}, "owner-package-move"),
    firm("busy-dates/", OwnerBusyDateViewSet, {"get": "list", "post": "create"}, "owner-busy-list"),
    # Денят е низ, а не дата: проверката на пробния профил обхожда всички адреси.
    firm(
        "busy-dates/<str:day>/",
        OwnerBusyDateViewSet,
        {"put": "mark", "delete": "free"},
        "owner-busy-day",
    ),
]
