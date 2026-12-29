from django.urls import path

from .views import BudgetLineViewSet

urlpatterns = [
    path(
        "weddings/<int:wedding_pk>/budget/lines/",
        BudgetLineViewSet.as_view({"post": "create"}),
        name="wedding-budget-line-list",
    ),
    path(
        "weddings/<int:wedding_pk>/budget/lines/<int:pk>/",
        BudgetLineViewSet.as_view({"patch": "partial_update", "delete": "destroy"}),
        name="wedding-budget-line-detail",
    ),
]
