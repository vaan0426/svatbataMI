"""Всичко е под фирмата: businesses/<номер>/…

Новият ред под зала, подредба или меню се прави под него
(halls/<номер>/layouts/), а после се чете и променя направо (layouts/<номер>/).
"""

from django.urls import path

from .views import (
    HallLayoutViewSet,
    HallTableViewSet,
    HallViewSet,
    MenuItemViewSet,
    MenuViewSet,
    VenueFactsViewSet,
    VenueTermsViewSet,
)

LIST = {"get": "list", "post": "create"}
ONE = {"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}


def firm(tail, viewset, actions, name):
    route = f"businesses/<int:business_pk>/{tail}"
    return path(route, viewset.as_view(actions), name=name)


urlpatterns = [
    firm("halls/", HallViewSet, LIST, "venue-hall-list"),
    firm("halls/<int:pk>/", HallViewSet, ONE, "venue-hall-detail"),
    firm("halls/<int:parent_pk>/layouts/", HallLayoutViewSet, LIST, "venue-layout-list"),
    firm("layouts/<int:pk>/", HallLayoutViewSet, ONE, "venue-layout-detail"),
    firm("layouts/<int:parent_pk>/tables/", HallTableViewSet, LIST, "venue-table-list"),
    firm("tables/<int:pk>/", HallTableViewSet, ONE, "venue-table-detail"),
    firm("menus/", MenuViewSet, LIST, "venue-menu-list"),
    firm("menus/<int:pk>/", MenuViewSet, ONE, "venue-menu-detail"),
    firm(
        "menus/<int:pk>/confirm-allergens/",
        MenuViewSet,
        {"post": "confirm_allergens"},
        "venue-menu-confirm-allergens",
    ),
    firm("menus/<int:parent_pk>/items/", MenuItemViewSet, LIST, "venue-item-list"),
    firm("items/<int:pk>/", MenuItemViewSet, ONE, "venue-item-detail"),
    firm(
        "venue-facts/",
        VenueFactsViewSet,
        {"get": "retrieve", "patch": "partial_update"},
        "venue-facts",
    ),
    firm("terms/", VenueTermsViewSet, {"get": "retrieve", "put": "update"}, "venue-terms"),
]
