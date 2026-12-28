import uuid

from django.http import JsonResponse
from django.utils.translation import gettext_lazy as _
from rest_framework import permissions, status
from rest_framework.exceptions import NotAuthenticated, NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.directory.models import Business
from apps.guests.models import Invitation
from apps.weddings.models import Wedding

from . import reports
from .allergens import allergens_with_labels
from .exceptions import EmailNotVerified, InvitationNotFound
from .models import ReportTarget
from .serializers import ReportSerializer
from .throttling import ScopedRateThrottle

REPORT_RECEIVED = _("We received your report. The team will look at it.")


def api_root(request):
    return JsonResponse({"name": "svatbataMI", "api": "/api/", "health": "/healthz"})


class AllergenListView(APIView):
    """14-те алергена, в реда на списъка: код и име на езика на заявката."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(allergens_with_labels())


def invitation_of(token: str) -> Invitation | None:
    """Поканата с тази лична връзка; None — няма такава или това не е връзка."""
    try:
        value = uuid.UUID(token)
    except ValueError:
        return None
    return Invitation.objects.filter(token=value).only("wedding_id", "email").first()


class ReportView(APIView):
    """POST /api/reports/ — сигнал за фирма или срещу двойка.

    Подава го влязъл човек с потвърден имейл или гост с личната връзка на
    поканата си (`invitation_token`). Пробният профил само гледа (отказва го
    входът). Опитите са броени по посетител („report“ в настройките).

    Отговаря 201: {"detail", "id", "due_at"}. Фирма, която младоженците не
    виждат, и чужда сватба дават същия 404 като несъществуващите.
    """

    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "report"

    def post(self, request):
        serializer = ReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user, invitation = self.who(request, data.get("invitation_token", ""))
        target_type = data["target_type"]
        target_id = data.get("target_id")
        if target_type == ReportTarget.BUSINESS:
            found = Business.objects.approved().filter(pk=target_id).exists()
        else:
            if target_id is None and invitation is not None:
                target_id = invitation.wedding_id
            invited = invitation is not None and invitation.wedding_id == target_id
            found = invited or (
                user is not None
                and Wedding.objects.visible_to(user).filter(pk=target_id).exists()
            )
        if not found:
            raise NotFound()

        report = reports.file_report(
            target_type=target_type,
            target_id=target_id,
            kind=data["kind"],
            text=data["text"],
            reporter=user,
            # На влезлия се пише на имейла на профила, не на подаден от заявката.
            email=user.email if user else (data.get("email") or invitation.email),
        )
        return Response(
            {"detail": REPORT_RECEIVED, "id": report.pk, "due_at": report.due_at},
            status=status.HTTP_201_CREATED,
        )

    def who(self, request, token: str):
        """(профилът с потвърден имейл или None, поканата или None) — поне едно от двете."""
        logged_in = request.user.is_authenticated
        user = request.user if logged_in and request.user.email_verified else None
        invitation = invitation_of(token) if token else None
        if user is None and invitation is None:
            if token:
                raise InvitationNotFound()
            if logged_in:
                raise EmailNotVerified()
            raise NotAuthenticated()
        return user, invitation
