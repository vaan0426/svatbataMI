"""Сигналите: приемане и решение — единственото място, което ги записва.

Приет сигнал получава срок за отговор (числото „report_answer_days“ в
core.Setting) и подалият — писмо за потвърждение. Решението има писмени
мотиви: отиват при подалия и, при сигнал за фирма, при собственика ѝ.
Нищо не става само: сигналът не скрива фирма и не спира двойка. При сигнал
срещу двойка на двойката не се праща нищо — остава знак за екипа.
"""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.directory.models import Business

from . import mail
from .models import AdminAction, Report, ReportDecision, ReportStatus, ReportTarget
from .services import country_time_zone, get_setting

# Ключът в core.Setting: за колко дни се отговаря на сигнал.
ANSWER_DAYS_KEY = "report_answer_days"
ANSWER_DAYS_IF_MISSING = 3


def file_report(*, target_type, target_id, kind, text, reporter=None, email="") -> Report:
    """Записва сигнала и праща потвърждението, ако има на кого.

    Кой има право да подаде и за какво, е проверено преди това (views.py).
    """
    now = timezone.now()
    days = get_setting(ANSWER_DAYS_KEY, ANSWER_DAYS_IF_MISSING)
    with transaction.atomic():
        report = Report.objects.create(
            target_type=target_type,
            target_id=target_id,
            kind=kind,
            text=text,
            reporter=reporter,
            reporter_email=email,
            against_couple=target_type == ReportTarget.WEDDING,
            due_at=now + timedelta(days=days),
            acknowledged_at=now if email else None,
        )
        if email:
            due_on = report.due_at.astimezone(country_time_zone("BG")).date()
            _write(email, reporter, "report_received", {"number": report.pk, "due_on": due_on})
    return report


def decide(report_id: int, *, upheld: bool, actor, reason: str) -> bool:
    """Решава сигнала с писмени мотиви. False — вече е решен и не се пипа."""
    reason = reason.strip()
    with transaction.atomic():
        report = Report.objects.select_for_update().get(pk=report_id)
        if not report.is_open:
            return False
        report.status = ReportStatus.DECIDED if upheld else ReportStatus.REJECTED
        report.decision = ReportDecision.UPHELD if upheld else ReportDecision.REJECTED
        report.statement_of_reasons = reason
        report.decided_at = timezone.now()
        report.save(
            update_fields=[
                "status",
                "decision",
                "statement_of_reasons",
                "decided_at",
                "updated_at",
            ]
        )
        AdminAction.record(
            actor=actor,
            action=AdminAction.REPORT_UPHELD if upheld else AdminAction.REPORT_REJECTED,
            target=report,
            reason=reason,
            details=f"{report.target_type} #{report.target_id}",
        )
        context = {"number": report.pk, "upheld": upheld, "reason": reason}
        if report.reporter_email:
            _write(report.reporter_email, report.reporter, "report_decision", context)
        _tell_the_reported_firm(report, context)
    return True


def _tell_the_reported_firm(report: Report, context: dict) -> None:
    """Писмото до собственика на фирмата — без нищо за подалия сигнала."""
    if report.target_type != ReportTarget.BUSINESS:
        return
    business = Business.objects.filter(pk=report.target_id).select_related("owner").first()
    # Изтрита фирма няма на кого да се пише, а примерна — никой не чете.
    if business is None or business.is_demo:
        return
    letter = {"firm": business.name, "upheld": context["upheld"], "reason": context["reason"]}
    _write(business.owner.email, business.owner, "report_decision_firm", letter)


def _write(to: str, person, letter: str, context: dict) -> None:
    # Гост няма профил и език — писмото е на езика на сайта.
    language = person.language if person else ""
    mail.send_later(letter, to, context, language=language)
