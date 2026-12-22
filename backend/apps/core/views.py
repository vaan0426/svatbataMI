from django.http import JsonResponse


def api_root(request):
    return JsonResponse({"name": "svatbataMI", "api": "/api/", "health": "/healthz"})
