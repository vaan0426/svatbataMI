"""Адресите за поканата към другия от двойката.

Връзката от поканата пътува само в тялото на заявка: адресът на заявка с грешка
влиза в дневника на сървъра. Пробният профил не може да праща нищо с POST и
DELETE — спира го входът (accounts/authentication.py).
"""

from rest_framework import permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core import mail
from apps.core.permissions import IsVerifiedEmail
from apps.core.throttling import ScopedRateThrottle

from . import partner
from .models import Wedding
from .partner_serializers import (
    InvitePartnerSerializer,
    JoinedStateSerializer,
    OwnerStateSerializer,
    ReadyInvitationSerializer,
)
from .rights import OWNER, PARTNER, rights_for


def _state(wedding, user, rights) -> dict:
    is_owner = rights.my_role == OWNER
    serializer = OwnerStateSerializer if is_owner else JoinedStateSerializer
    return dict(serializer(partner.state_for(wedding, user, is_owner=is_owner)).data)


class WeddingPartnerBase(APIView):
    permission_classes = [permissions.IsAuthenticated, IsVerifiedEmail]

    def wedding(self, pk):
        """Сватбата и правата; чужда и несъществуваща са едно и също 404."""
        found = (
            Wedding.objects.visible_to(self.request.user)
            .select_related("owner")
            .filter(pk=pk)
            .first()
        )
        if found is None:
            raise NotFound()
        return found, rights_for(found, self.request.user)

    def owned(self, pk):
        wedding, rights = self.wedding(pk)
        if rights.my_role != OWNER:
            raise partner.OwnerOnly()
        return wedding, rights


class PartnerView(WeddingPartnerBase):
    def get(self, request, wedding_pk):
        wedding, rights = self.wedding(wedding_pk)
        if not rights.is_couple:
            raise partner.CoupleOnly()
        return Response(_state(wedding, request.user, rights))

    def delete(self, request, wedding_pk):
        wedding, _rights = self.owned(wedding_pk)
        partner.end_access(wedding)
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitingView(WeddingPartnerBase):
    """Изпраща писмо до адрес, написан от човек — затова се брои."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "partner_invite"

    def answer(self, wedding, rights, code):
        # Казва само дали сайтът праща писма, никога дали адресът има профил.
        body = {**_state(wedding, self.request.user, rights), "letter_sent": mail.can_send()}
        return Response(body, status=code)


class PartnerInvitationView(InvitingView):
    def get_throttles(self):
        # Оттеглянето не праща нищо.
        return [] if self.request.method == "DELETE" else super().get_throttles()

    def post(self, request, wedding_pk):
        wedding, rights = self.owned(wedding_pk)
        data = InvitePartnerSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        partner.invite(wedding, request.user, data.validated_data["email"])
        return self.answer(wedding, rights, status.HTTP_201_CREATED)

    def delete(self, request, wedding_pk):
        wedding, _rights = self.owned(wedding_pk)
        partner.withdraw(wedding)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PartnerInvitationAgainView(InvitingView):
    def post(self, request, wedding_pk):
        wedding, rights = self.owned(wedding_pk)
        partner.invite_again(wedding, request.user)
        return self.answer(wedding, rights, status.HTTP_200_OK)


class LeaveWeddingView(WeddingPartnerBase):
    def post(self, request, wedding_pk):
        wedding, rights = self.wedding(wedding_pk)
        if rights.my_role != PARTNER:
            raise partner.PartnerOnly()
        partner.end_access(wedding, user=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _token(request):
    return request.data.get("token") if isinstance(request.data, dict) else None


class LookAtInvitationView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "partner_look"

    def post(self, request):
        found = partner.look(request.user, _token(request))
        if found["state"] == "ready":
            found = dict(ReadyInvitationSerializer(found).data)
        return Response(found)


class AcceptInvitationView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "partner_accept"

    def post(self, request):
        wedding = partner.accept(request.user, _token(request))
        return Response({"wedding": wedding.pk})


class MyInvitationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({"token": partner.waiting_for(request.user)})
