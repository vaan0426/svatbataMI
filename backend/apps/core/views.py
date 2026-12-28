from django.http import JsonResponse
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .allergens import allergens_with_labels


def api_root(request):
    return JsonResponse({"name": "svatbataMI", "api": "/api/", "health": "/healthz"})


class AllergenListView(APIView):
    """14-те алергена, в реда на списъка: код и име на езика на заявката."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(allergens_with_labels())
