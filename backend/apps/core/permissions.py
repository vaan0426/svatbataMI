"""Проверките „може ли този човек това“ — написани веднъж.

- IsWeddingMember — достъп до раздел на сватба според набора права;
- IsBusinessManager — човекът управлява фирмата;
- IsVerifiedEmail — без потвърден имейл профилът само разглежда.

Двете не се смесват: проверката за сватба не пита чия е фирмата, а проверката
за фирма не пита кой е поканен в сватба.

Адресите „вътре в сватба“ и „вътре във фирма“ не ги ползват направо, а
наследяват `WeddingScopedViewSet` / `BusinessScopedViewSet` от
`apps/core/viewsets.py` — там проверките вървят сами и в правилния ред.
"""

from django.core.exceptions import ImproperlyConfigured
from django.utils.translation import gettext_lazy as _
from rest_framework.permissions import SAFE_METHODS, BasePermission

from apps.directory.models import Business
from apps.weddings.models import Wedding
from apps.weddings.rights import rights_for

from .exceptions import EmailNotVerified


def is_write(request) -> bool:
    """Променя ли заявката нещо. Гледането е GET, HEAD и OPTIONS; всичко друго е промяна."""
    return request.method not in SAFE_METHODS


def is_logged_in(request) -> bool:
    return bool(request.user and request.user.is_authenticated)


def section_of(view):
    section = getattr(view, "section", None)
    if section is None:
        raise ImproperlyConfigured(
            f"{type(view).__name__}: задайте section — раздела на сватбата, който адресът пази."
        )
    return section


class IsWeddingMember(BasePermission):
    """Има ли човекът право в раздела `view.section` на сватбата.

    За гледане (GET, HEAD, OPTIONS) стига право да гледа; за всичко друго
    трябва право да променя.

    - Адрес със сватба в себе си (WeddingScopedViewSet): проверява се преди
      действието. Чужда или несъществуваща сватба дава 404 — все едно я няма.
    - Адрес на самата сватба: проверява се обектът (has_object_permission);
      чуждите сватби изгледът не подава изобщо (Wedding.objects.visible_to).
    - Адрес без сватба (списъкът със сватби, нова сватба): тук няма какво да
      се провери, стига човекът да е влязъл — какво вижда, отсява изгледът.
    """

    message = _("You do not have access to this part of the wedding.")

    def has_permission(self, request, view):
        if not is_logged_in(request):
            return False
        if not hasattr(view, "get_wedding"):
            return True
        view.get_wedding()  # 404 за чужда сватба — преди да се каже каквото и да е друго.
        return view.rights.can(section_of(view), write=is_write(request))

    def has_object_permission(self, request, view, obj):
        if hasattr(view, "get_wedding"):
            # Сватбата от адреса вече е проверена; обектът е от нея.
            return True
        wedding = obj if isinstance(obj, Wedding) else obj.wedding
        return rights_for(wedding, request.user).can(section_of(view), write=is_write(request))


class IsBusinessManager(BasePermission):
    """Управлява ли човекът фирмата (Business.objects.managed_by).

    - Адрес с фирма в себе си (BusinessScopedViewSet): чужда или несъществуваща
      фирма дава 404.
    - Другаде: проверява се обектът — самата фирма или нещо нейно.
    """

    message = _("Only the people who manage this business can do this.")

    def has_permission(self, request, view):
        if not is_logged_in(request):
            return False
        if hasattr(view, "get_business"):
            view.get_business()  # 404 за чужда фирма.
        return True

    def has_object_permission(self, request, view, obj):
        if hasattr(view, "get_business"):
            return True
        business_id = obj.pk if isinstance(obj, Business) else obj.business_id
        return Business.objects.managed_by(request.user).filter(pk=business_id).exists()


class IsVerifiedEmail(BasePermission):
    """Профил с непотвърден имейл само разглежда.

    Гледането (GET, HEAD, OPTIONS) минава; всичко, което променя нещо, иска
    потвърден имейл — иначе 403 с код email_not_verified. Слага се на всеки
    адрес, с който човек прави нещо свое: сватба, запитване, страница на фирма.
    """

    def has_permission(self, request, view):
        if not is_write(request):
            return True
        if not is_logged_in(request):
            return False
        if not request.user.email_verified:
            raise EmailNotVerified()
        return True
