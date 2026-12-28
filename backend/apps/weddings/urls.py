from django.urls import path
from rest_framework.routers import SimpleRouter

from .task_views import WeddingHomeViewSet, WeddingTaskViewSet
from .views import WeddingViewSet

router = SimpleRouter()
router.register("weddings", WeddingViewSet, basename="wedding")

urlpatterns = router.urls + [
    path(
        "weddings/<int:wedding_pk>/tasks/",
        WeddingTaskViewSet.as_view({"get": "list", "post": "create"}),
        name="wedding-task-list",
    ),
    path(
        "weddings/<int:wedding_pk>/tasks/<int:pk>/",
        WeddingTaskViewSet.as_view(
            {"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}
        ),
        name="wedding-task-detail",
    ),
    path(
        "weddings/<int:wedding_pk>/home/",
        WeddingHomeViewSet.as_view({"get": "list"}),
        name="wedding-home",
    ),
]
