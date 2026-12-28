from django.urls import path

from .views import CoupleDealViewSet, FirmDealViewSet

SIDES = (
    ("wedding", "weddings/<int:wedding_pk>/deals/", CoupleDealViewSet),
    ("business", "businesses/<int:business_pk>/deals/", FirmDealViewSet),
)

urlpatterns = [
    path(base + route, viewset.as_view(actions), name=f"{side}-deal-{name}")
    for side, base, viewset in SIDES
    for route, name, actions in (
        ("", "list", {"get": "list"}),
        ("<int:pk>/", "detail", {"get": "retrieve"}),
        ("<int:pk>/cancel/", "cancel", {"post": "cancel"}),
    )
]
