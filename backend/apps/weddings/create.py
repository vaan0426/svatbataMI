"""Правенето на сватба — общо за адреса на сватбите и за отговорите от регистрацията."""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils.translation import gettext_lazy as _

from apps.core.exceptions import Denied

from .models import Wedding


class PersonalAccountRequired(Denied):
    default_code = "personal_account_required"
    default_detail = _("Only a personal account can create a wedding.")


class ActiveWeddingExists(Denied):
    default_code = "active_wedding_exists"
    default_detail = _("You already have a wedding that has not passed yet.")


def create_wedding(owner, serializer) -> Wedding:
    """Сватба прави само личен профил и само една действаща наведнъж.

    `serializer` е вече проверен (`is_valid`).
    """
    if not owner.is_personal:
        raise PersonalAccountRequired()
    with transaction.atomic():
        # Редът на човека се заключва, за да не минат две заявки в една
        # и съща секунда покрай проверката.
        get_user_model().objects.select_for_update().get(pk=owner.pk)
        new = Wedding(owner=owner, **serializer.validated_data)
        if new.is_active and Wedding.objects.has_active(owner):
            raise ActiveWeddingExists()
        return serializer.save(owner=owner)
