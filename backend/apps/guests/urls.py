from django.urls import path

from .views import WeddingPeopleViewSet

urlpatterns = [
    path(
        "weddings/<int:wedding_pk>/people/",
        WeddingPeopleViewSet.as_view({"get": "list", "post": "create"}),
        name="wedding-people",
    ),
    path(
        "weddings/<int:wedding_pk>/people/<int:pk>/",
        WeddingPeopleViewSet.as_view({"patch": "partial_update", "delete": "destroy"}),
        name="wedding-person",
    ),
]
