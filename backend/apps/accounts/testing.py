"""Помощници за пробите на всички части: бързо правене на човек и на човек от екипа."""

from django.contrib.auth.models import Group, Permission
from django.utils import timezone

from .models import User


def make_user(email: str, *, verified: bool = True, **extra) -> User:
    """Профил за пробите — по подразбиране с потвърден имейл.

    Без потвърден имейл профилът само разглежда; такъв се прави с
    `verified=False` (или направо с `User.objects.create_user`).
    """
    if verified:
        extra.setdefault("email_verified_at", timezone.now())
    return User.objects.create_user(email=email, **extra)


def make_staff(email: str, *groups: str, every_permission: bool = False, **extra) -> User:
    """Човек от екипа с достъп до таблото, който не е главен администратор.

    Влиза в изброените групи („moderator“, „billing“); без група не може
    нищо. С `every_permission=True` получава на ръка всяко право, което
    съществува — за пробите, че и така нещо остава затворено.
    """
    user = make_user(email, is_staff=True, **extra)
    for name in groups:
        user.groups.add(Group.objects.get(name=name))
    if every_permission:
        user.user_permissions.set(Permission.objects.all())
    return user
