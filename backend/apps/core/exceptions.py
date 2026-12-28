"""Откази, по които лицевата част разбира какво да покаже."""

from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import PermissionDenied


class Denied(PermissionDenied):
    """Отказ 403, който носи кода си и в отговора: {"detail": …, "code": …}.

    По кода лицевата част решава какво да покаже („потвърдете имейла“,
    „купете пакета“, „вече имате сватба“), без да чете текста.
    """

    def __init__(self, detail=None, **extra):
        body = {"detail": detail or self.default_detail, "code": self.default_code, **extra}
        super().__init__(body, code=self.default_code)


class EmailNotVerified(Denied):
    default_code = "email_not_verified"
    default_detail = _(
        "Confirm your e-mail address first: open the link in the letter we sent you."
    )


class DemoReadOnly(Denied):
    """Пробният профил само гледа: всяка промяна се отказва (apps/accounts/authentication.py)."""

    default_code = "demo_read_only"
    default_detail = _(
        "This is the shared demo profile: you can look around, but nothing can be changed. "
        "Create your own account to plan your wedding."
    )


class InvitationNotFound(Denied):
    """Подадената лична връзка не е на никоя покана."""

    default_code = "invitation_not_found"
    default_detail = _("This invitation link is not valid.")
