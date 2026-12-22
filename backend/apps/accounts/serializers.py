from django.contrib.auth.password_validation import validate_password
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from .models import Role, User, clean_email

# Администратор не се става с регистрация — прави го само екипът.
PUBLIC_ROLES = [choice for choice in Role.choices if choice[0] != Role.ADMIN]


class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    role = serializers.ChoiceField(choices=PUBLIC_ROLES, default=Role.COUPLE)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "password",
            "role",
            "first_name",
            "last_name",
            "phone",
            "country",
            "language",
        ]
        read_only_fields = ["id"]

    def validate_email(self, value):
        value = clean_email(value)
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError(_("An account with this email already exists."))
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        password = validated_data.pop("password")
        return User.objects.create_user(password=password, **validated_data)


class MeSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "role", "first_name", "last_name", "phone", "country", "language"]
        read_only_fields = ["id", "email", "role"]
