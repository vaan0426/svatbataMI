from django.urls import path
from rest_framework.routers import SimpleRouter

from .programme_views import ScenarioBlockViewSet, WeddingEventViewSet, WeddingProgrammeViewSet
from .task_views import WeddingHomeViewSet, WeddingTaskViewSet
from .track_views import WeddingTrackViewSet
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
        "weddings/<int:wedding_pk>/tasks/<int:pk>/agreed/",
        WeddingTaskViewSet.as_view({"post": "agreed"}),
        name="wedding-task-agreed",
    ),
    path(
        "weddings/<int:wedding_pk>/tasks/<int:pk>/outside-firm/",
        WeddingTaskViewSet.as_view({"post": "outside_firm"}),
        name="wedding-task-outside-firm",
    ),
    path(
        "weddings/<int:wedding_pk>/home/",
        WeddingHomeViewSet.as_view({"get": "list"}),
        name="wedding-home",
    ),
    path(
        "weddings/<int:wedding_pk>/tracks/",
        WeddingTrackViewSet.as_view({"get": "list"}),
        name="wedding-track-list",
    ),
    path(
        "weddings/<int:wedding_pk>/tracks/<str:track>/start/",
        WeddingTrackViewSet.as_view({"post": "start"}),
        name="wedding-track-start",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/",
        WeddingProgrammeViewSet.as_view({"get": "list"}),
        name="wedding-programme",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/print/",
        WeddingProgrammeViewSet.as_view({"get": "printable"}),
        name="wedding-programme-print",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/events/",
        WeddingEventViewSet.as_view({"post": "create"}),
        name="wedding-event-list",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/events/<int:pk>/",
        WeddingEventViewSet.as_view(
            {"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}
        ),
        name="wedding-event-detail",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/blocks/",
        ScenarioBlockViewSet.as_view({"post": "create"}),
        name="wedding-block-list",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/blocks/<int:pk>/",
        ScenarioBlockViewSet.as_view(
            {"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}
        ),
        name="wedding-block-detail",
    ),
    path(
        "weddings/<int:wedding_pk>/programme/blocks/<int:pk>/move/",
        ScenarioBlockViewSet.as_view({"post": "move"}),
        name="wedding-block-move",
    ),
]
