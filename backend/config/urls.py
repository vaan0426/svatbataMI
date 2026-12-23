from django.conf import settings
from django.contrib import admin
from django.urls import include, path

from apps.core.views import api_root

urlpatterns = [
    path("", api_root, name="api-root"),
    # Таблото за екипа: адресът идва от средата (виж ADMIN_PATH в settings.py).
    path(settings.ADMIN_PATH, admin.site.urls),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/", include("apps.directory.urls")),
    path("api/", include("apps.weddings.urls")),
]
