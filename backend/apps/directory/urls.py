from django.urls import path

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
