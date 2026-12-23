from django.http import HttpResponse
from django.urls import NoReverseMatch, reverse
from django.utils.translation import gettext as _
from rest_framework.throttling import SimpleRateThrottle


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


class AdminLoginThrottle(SimpleRateThrottle):
    """Брояч на опитите за вход в таблото от един адрес.

    Същото броене, с което се пази входът през сайта (auth_token): колко
    опита са позволени, пише в настройките (REST_FRAMEWORK →
    DEFAULT_THROTTLE_RATES → admin_login), а адресът на посетителя се намира
    по същия начин (NUM_PROXIES).
    """

    scope = "admin_login"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class AdminLoginGuardMiddleware:
    """Спира налучкването на пароли на входа в таблото на екипа.

    Входът през сайта (API) има свой брояч; страницата за вход на таблото е
    на Django и без това тук никой не би броил опитите ѝ. Броят се само
    опитите за вход (POST към страницата за вход), не и работата в таблото.
    Над границата отговорът е 429, докато мине времето.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == "POST" and self._is_admin_login(request):
            throttle = AdminLoginThrottle()
            if not throttle.allow_request(request, None):
                response = HttpResponse(
                    _("Too many login attempts. Wait a little and try again."),
                    status=429,
                    content_type="text/plain; charset=utf-8",
                )
                wait = throttle.wait()
                if wait is not None:
                    response["Retry-After"] = str(int(wait) + 1)
                return response
        return self.get_response(request)

    @staticmethod
    def _is_admin_login(request) -> bool:
        try:
            return request.path == reverse("admin:login")
        except NoReverseMatch:
            return False
