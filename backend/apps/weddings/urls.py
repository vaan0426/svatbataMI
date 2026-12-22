from rest_framework.routers import SimpleRouter

from .views import WeddingViewSet

router = SimpleRouter()
router.register("weddings", WeddingViewSet, basename="wedding")

urlpatterns = router.urls
