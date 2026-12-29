from django.conf import settings
from django.contrib import admin
from django.urls import include, path

from apps.accounts.views import StatusView
from apps.core.admin_pages import suggested_firms
from apps.core.views import api_root

urlpatterns = [
    path("", api_root, name="api-root"),
    # Таблото за екипа: адресът идва от средата (виж ADMIN_PATH в settings.py).
    # Своите му страници стоят преди admin.site.urls, който хваща всичко друго.
    path(f"{settings.ADMIN_PATH}suggested-firms/", suggested_firms, name="suggested-firms"),
    path(settings.ADMIN_PATH, admin.site.urls),
    # Какво предлага сървърът днес (пробен профил, писма) — за сайта.
    path("api/status/", StatusView.as_view(), name="status"),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/", include("apps.core.urls")),
    path("api/", include("apps.directory.urls")),
    path("api/", include("apps.venues.urls")),
    path("api/", include("apps.weddings.urls")),
    path("api/", include("apps.guests.urls")),
    path("api/", include("apps.inquiries.urls")),
    path("api/", include("apps.deals.urls")),
    path("api/", include("apps.budget.urls")),
    path("api/", include("apps.favourites.urls")),
]
