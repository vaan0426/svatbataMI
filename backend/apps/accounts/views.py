from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework import permissions, serializers, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.core import mail
from apps.core.throttling import ScopedRateThrottle, from_trusted_website

from . import answers, demo, services
from .me import who_am_i
from .serializers import (
    BAD_LINK,
    DemoTokenSerializer,
    EmailSerializer,
    PasswordResetConfirmSerializer,
    ProfileSerializer,
    RefreshSerializer,
    WRONG_PASSWORD,
    RegisterSerializer,
    VerifyEmailSerializer,
)

# Отговорите към непознат човек. Едни и същи са, има ли такъв имейл или не.
REGISTERED = _("Check your e-mail: we sent you a link to confirm the address.")
VERIFICATION_SENT = _(
    "If there is an account with this e-mail that is waiting to be confirmed, "
    "we sent the link again."
)
RESET_SENT = _("If there is an account with this e-mail, we sent a link for a new password.")
EMAIL_CONFIRMED = _("Your e-mail address is confirmed.")
PASSWORD_CHANGED = _("Your password is changed. Log in with the new one.")


class PublicView(APIView):
    """Адрес за хора, които още не са влезли."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def checked(self, serializer_class):
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return serializer


class GuardedPublicView(PublicView):
    """Адрес, който праща писмо или прави профил: опитите от един адрес са броени."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_register"


class RegisterView(GuardedPublicView):
    """Нов профил — личен или служебен. Отговорът не казва дали имейлът е бил зает."""

    def post(self, request):
        data = self.checked(RegisterSerializer).validated_data
        services.register(**data)
        return Response(
            {"detail": REGISTERED, "email": data["email"]}, status=status.HTTP_201_CREATED
        )


class VerifyEmailView(PublicView):
    """Потвърждава имейла с ключа от писмото и паролата на профила.

    Тук се проверява парола, затова опитите са броени заедно с тези за вход.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_token"

    def post(self, request):
        user = self.checked(VerifyEmailSerializer).user
        try:
            outcome = services.confirm_email(user)
        except services.ChangedMeanwhile:
            # Същият отказ като при грешна парола (VerifyEmailSerializer).
            raise serializers.ValidationError(
                {"password": [WRONG_PASSWORD]}, code="wrong_password"
            ) from None
        body = {"detail": EMAIL_CONFIRMED}
        if outcome:
            # Само когато е чакало нещо; вижда го този с връзката и паролата.
            body["wedding"] = outcome
        return Response(body)


class ResendVerificationView(GuardedPublicView):
    """Праща пак писмото за потвърждаване."""

    def post(self, request):
        services.resend_verification(self.checked(EmailSerializer).validated_data["email"])
        return Response({"detail": VERIFICATION_SENT})


class PasswordResetView(GuardedPublicView):
    """„Забравена парола“: праща писмо с връзка за нова парола."""

    def post(self, request):
        services.request_password_reset(self.checked(EmailSerializer).validated_data["email"])
        return Response({"detail": RESET_SENT})


class PasswordResetConfirmView(PublicView):
    """Задава нова парола с ключа от писмото и спира всички отворени входове."""

    def post(self, request):
        serializer = self.checked(PasswordResetConfirmSerializer)
        try:
            outcome = services.set_new_password(
                serializer.user, serializer.validated_data["password"]
            )
        except services.ChangedMeanwhile:
            # Паролата е друга от тази, за която е издадена връзката: тя вече не важи.
            raise serializers.ValidationError(
                {"token": [BAD_LINK]}, code="invalid_token"
            ) from None
        body = {"detail": PASSWORD_CHANGED}
        if outcome:
            # Както при потвърждаването; вижда го само този с връзката от писмото.
            body["wedding"] = outcome
        return Response(body)


class LoginView(TokenObtainPairView):
    """Вход: имейл и парола срещу ключове за достъп. Опитите от един адрес са броени."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_token"


def demo_is_on(request) -> bool:
    """Предлагат ли се пробните профили на тази заявка: пробните данни са включени
    (DEMO_DATA) и заявката идва от сървъра на сайта с верния ключ (X-Frontend-Key)."""
    return bool(settings.DEMO_DATA) and from_trusted_website(request)


# Кой пробен профил как се намира: None, ако го няма или входът с него не е наред.
DEMO_PROFILES = {"couple": demo.demo_couple, "venue": demo.demo_venue}


def offered_demo_account(request, profile: str):
    """Пробният профил, ако входът с него се предлага на тази заявка; иначе None.
    Същото пита и GET /api/status/ („demo“ и „demo_venue“)."""
    return DEMO_PROFILES[profile]() if demo_is_on(request) else None


class DemoTokenView(PublicView):
    """Вход с пробен профил (бутоните на „Вход“ на сайта).

    POST: ключовете за вход, както при обикновен вход: {"access", "refresh"}.
    Без тяло или с {"profile": "couple"} — пробната двойка; {"profile": "venue"}
    — пробният профил на ресторант; друга стойност — 400. Опитите се броят
    заедно с тези за вход. Ако входът не се предлага (виж offered_demo_account)
    — 404, същият като за адрес, който го няма: отвън не личи защо. Дали се
    предлага, сайтът пита в GET /api/status/.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_token"

    def post(self, request):
        if not demo_is_on(request):
            raise NotFound()
        profile = self.checked(DemoTokenSerializer).validated_data["profile"]
        user = offered_demo_account(request, profile)
        if user is None:
            raise NotFound()
        refresh = RefreshToken.for_user(user)
        return Response({"access": str(refresh.access_token), "refresh": str(refresh)})


class StatusView(PublicView):
    """GET /api/status/ — какво предлага сървърът днес. Винаги 200.

    {"demo": дали входът с пробния профил на двойка би дал ключове на тази заявка,
     "demo_venue": същото за пробния профил на ресторант,
     "mail": дали сървърът наистина може да праща писма (mail.can_send)}.
    Сайтът го пита веднъж и пази отговора за всички посетители.
    """

    def get(self, request):
        return Response(
            {
                "demo": offered_demo_account(request, "couple") is not None,
                "demo_venue": offered_demo_account(request, "venue") is not None,
                "mail": mail.can_send(),
            }
        )


class RefreshView(TokenRefreshView):
    """Подновява входа: дава нов дълъг ключ и отказва стария."""

    serializer_class = RefreshSerializer


class LogoutAllView(APIView):
    """Изход от всички устройства: отказва всички дълги ключове на влезлия човек."""

    def post(self, request):
        services.logout_everywhere(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WeddingAnswersView(APIView):
    """Чакащите отговори за сватба — само собствените.

    GET: {"wedding": {…} | null, "problems": {поле: […]}} (какво пречи днес).
    DELETE: маха ги (и бележката, че вече са запазени). 204.
    """

    def get(self, request):
        from apps.weddings import from_answers

        data = answers.waiting(request.user)
        found = from_answers.problems(data) if data else {}
        return Response({"wedding": data, "problems": found})

    def delete(self, request):
        answers.clear(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    """„Кой съм аз“ и промяна на собствения профил.

    GET връща човека, сватбите му и фирмите му (виж me.py). PATCH и PUT
    променят само имената, телефона, държавата и езика.
    """

    def get(self, request):
        return Response(who_am_i(request.user))

    def patch(self, request):
        return self.update(request, partial=True)

    def put(self, request):
        return self.update(request, partial=False)

    def update(self, request, partial):
        serializer = ProfileSerializer(request.user, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
