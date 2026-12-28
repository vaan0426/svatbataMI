"""Страници в таблото, зад които няма списък на записи от BE.

„Предложени фирми“: фирмите извън сайта, които младоженците са вписали на ръка.
Данните идват само от `outside_firms.suggested()` (MG) — име, вид, град и колко
сватби, без сватба, двойка или човек. Страницата е само за гледане: оттук нищо
не се добавя, не се сменя, не се изнася и на никого не се праща.

Адресът е под ADMIN_PATH (виж config/urls.py).
"""

from django.contrib import admin
from django.core.exceptions import PermissionDenied
from django.template.response import TemplateResponse
from django.utils.translation import gettext_lazy as _
from django.views.decorators.http import require_safe

from apps.directory.models import ServiceCategory
from apps.weddings.outside_firms import suggested


def may_see_suggested_firms(user) -> bool:
    """Който одобрява фирми: главният администратор и групата „moderator“.

    Групата „billing“ само гледа фирмите, затова тук правото е за промяна.
    """
    return user.has_perm("directory.change_business")


@require_safe
def _suggested_firms(request):
    if not may_see_suggested_firms(request.user):
        raise PermissionDenied
    kinds = dict(ServiceCategory.choices)
    firms = [
        {
            "name": firm.name,
            # Затворен вид си има надпис; за непознат остава записаното.
            "kind": kinds.get(firm.category, firm.category),
            "city": firm.city,
            "weddings": firm.weddings,
        }
        # Редът идва готов: най-често вписваните най-отпред, после по име.
        for firm in suggested()
    ]
    context = {
        **admin.site.each_context(request),
        "title": _("Suggested firms"),
        "subtitle": None,
        "firms": firms,
    }
    return TemplateResponse(request, "admin/suggested_firms.html", context)


# Само за екипа: другите отиват на страницата за вход в таблото.
suggested_firms = admin.site.admin_view(_suggested_firms)
