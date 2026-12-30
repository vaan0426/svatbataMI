"""Какво приема и връща поканата към другия от двойката."""

from rest_framework import serializers

from apps.accounts.serializers import CleanEmailField
from apps.core import mail


class InvitePartnerSerializer(serializers.Serializer):
    email = CleanEmailField()

    def validate_email(self, value):
        # До домейна на пробните профили писмо не тръгва — такъв адрес е сгрешен.
        if mail.is_sample_address(value):
            self.fields["email"].fail("invalid")
        return value


class PersonSerializer(serializers.Serializer):
    name = serializers.CharField(allow_blank=True)
    email = serializers.EmailField()


class PartnerPersonSerializer(PersonSerializer):
    since = serializers.DateTimeField()


class WaitingInvitationSerializer(serializers.Serializer):
    email = serializers.EmailField()
    created_at = serializers.DateTimeField()
    expires_at = serializers.DateTimeField()
    link = serializers.CharField(allow_null=True)


class OwnerStateSerializer(serializers.Serializer):
    state = serializers.CharField()
    invitation = WaitingInvitationSerializer(allow_null=True)
    partner = PartnerPersonSerializer(allow_null=True)
    sends_left = serializers.IntegerField()
    days = serializers.IntegerField()
    blocked = serializers.CharField(allow_blank=True)


class JoinedStateSerializer(serializers.Serializer):
    state = serializers.CharField()
    owner = PersonSerializer()
    since = serializers.DateTimeField()


class NamedWeddingSerializer(serializers.Serializer):
    title = serializers.CharField()


class InvitedWeddingSerializer(NamedWeddingSerializer):
    date = serializers.DateField(allow_null=True)


class ReadyInvitationSerializer(serializers.Serializer):
    state = serializers.CharField()
    inviter = PersonSerializer()
    wedding = InvitedWeddingSerializer()
    expires_at = serializers.DateTimeField()
    own_wedding = NamedWeddingSerializer(allow_null=True)
    blocked = serializers.CharField(allow_blank=True)
