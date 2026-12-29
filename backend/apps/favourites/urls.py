from django.urls import path

from .views import FavouriteViewSet

COUPLE = "weddings/<int:wedding_pk>/favourites/"


def couple(route: str, name: str, **actions):
    return path(COUPLE + route, FavouriteViewSet.as_view(actions), name=f"wedding-{name}")


urlpatterns = [
    couple("", "favourite-list", get="list", post="create"),
    couple("marks/", "favourite-marks", get="marks"),
    couple("<int:pk>/", "favourite-detail", patch="partial_update", delete="destroy"),
]
