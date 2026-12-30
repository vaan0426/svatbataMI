"""Началната страница на таблото: „Чакат вас“ — пет числа.

Числата ги вижда целият екип; връзка към списъка получава само този, който
има право да го отвори.
"""

from django import template
from django.urls import reverse
from django.utils.translation import gettext as _

from apps.core.admin_pages import may_see_suggested_firms
from apps.core.models import Report
from apps.directory.models import Business, BusinessStatus, PageChange, PageChangeState
from apps.inquiries.models import Inquiry
from apps.weddings.outside_firms import suggested

register = template.Library()


def _count(label, queryset, *, allowed: bool, page: str, query: str = "") -> dict:
    url = reverse(f"admin:{page}_changelist") if allowed else ""
    if url and query:
        url = f"{url}?{query}"
    return {"label": label, "number": queryset.count(), "url": url}


def waiting_for(user) -> list[dict]:
    """Петте числа; под някои има и още едно — по-спешното или върнатото."""
    firms = user.has_perm("directory.view_business")
    reports = user.has_perm("core.view_report")
    return [
        {
            **_count(
                _("Firms waiting for approval"),
                Business.objects.filter(status=BusinessStatus.PENDING),
                allowed=firms,
                page="directory_business",
                query=f"status__exact={BusinessStatus.PENDING}",
            ),
            "more": _count(
                _("Returned for corrections"),
                Business.objects.filter(status=BusinessStatus.RETURNED),
                allowed=firms,
                page="directory_business",
                query=f"status__exact={BusinessStatus.RETURNED}",
            ),
        },
        _count(
            _("Changes of approved firms waiting"),
            PageChange.objects.filter(
                state=PageChangeState.WAITING, business__status=BusinessStatus.APPROVED
            ),
            allowed=firms,
            page="directory_pagechange",
        ),
        {
            **_count(
                _("Open reports"),
                Report.objects.open(),
                allowed=reports,
                page="core_report",
                query="state=open",
            ),
            "more": _count(
                _("Overdue reports"),
                Report.objects.overdue(),
                allowed=reports,
                page="core_report",
                query="state=overdue",
            ),
        },
        # Вписаните на ръка фирми: не са записи на BE, затова броят идва от MG.
        {
            "label": _("Suggested firms"),
            "number": len(suggested()),
            "url": reverse("suggested-firms") if may_see_suggested_firms(user) else "",
        },
        # Запитванията са лични данни: списъка отваря само главният администратор.
        _count(
            _("Inquiries without an answer"),
            Inquiry.objects.unanswered(),
            allowed=user.is_superuser,
            page="inquiries_inquiry",
            query="unanswered=1",
        ),
    ]


@register.inclusion_tag("admin/team_counters.html", takes_context=True)
def team_counters(context):
    return {"counters": waiting_for(context["request"].user)}
