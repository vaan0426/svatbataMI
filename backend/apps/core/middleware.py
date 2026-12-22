from django.http import HttpResponse


class HealthCheckMiddleware:
    """Отговаря на /healthz преди всичко останало.

    Хостингът пита този адрес, за да знае дали сървърът е жив. Отговорът не
    бива да зависи от проверката на адреса или от пренасочване към https,
    затова стои най-отпред.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path == "/healthz":
            return HttpResponse("ok", content_type="text/plain")
        return self.get_response(request)
