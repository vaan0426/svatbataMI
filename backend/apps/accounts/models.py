"""Хората в платформата и техните роли. Входът е с имейл, не с потребителско име."""

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import validate_country


class Role(models.TextChoices):
    COUPLE = "couple", _("Couple")
    VENUE = "venue", _("Restaurant / venue")
    VENDOR = "vendor", _("Vendor")
    AGENCY = "agency", _("Wedding agency")
    ADMIN = "admin", _("Administrator")


# Гостите нямат профил: отварят поканата си с лична връзка (виж apps.guests).
BUSINESS_ROLES = {Role.VENUE, Role.VENDOR, Role.AGENCY}


def clean_email(email: str) -> str:
    return (email or "").strip().lower()


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra):
        email = clean_email(email)
        if not email:
            raise ValueError("Имейлът е задължителен.")
        user = self.model(email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra["is_staff"] = True
        extra["is_superuser"] = True
        extra.setdefault("role", Role.ADMIN)
        return self._create_user(email, password, **extra)

    def get_by_natural_key(self, email):
        return self.get(email=clean_email(email))


class User(AbstractUser):
    username = None
    email = models.EmailField(_("email address"), unique=True)
    role = models.CharField(_("role"), max_length=16, choices=Role.choices, default=Role.COUPLE)
    phone = models.CharField(_("phone"), max_length=32, blank=True)
    country = models.CharField(
        _("country"), max_length=2, blank=True, validators=[validate_country]
    )
    language = models.CharField(_("language"), max_length=8, blank=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    def save(self, *args, **kwargs):
        self.email = clean_email(self.email)
        super().save(*args, **kwargs)

    @property
    def is_business(self) -> bool:
        return self.role in BUSINESS_ROLES

    def __str__(self):
        return self.email
