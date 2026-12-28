from django.urls import path

from .views import AllergenListView, ReportView

urlpatterns = [
    path("allergens/", AllergenListView.as_view(), name="allergen-list"),
    path("reports/", ReportView.as_view(), name="report-create"),
]
