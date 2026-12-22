from django.contrib import admin
from django.urls import include, path

from apps.core.views import api_root

urlpatterns = [
    path("", api_root, name="api-root"),
    path("admin/", admin.site.urls),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/", include("apps.directory.urls")),
    path("api/", include("apps.weddings.urls")),
]
