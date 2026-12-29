"""Редовете в единствения списък със задачи: добавяне, махане и срокове.

    create_task_row(wedding, origin="CER", template_key="civil.medical", title=…)

Това е единственото място, през което друг модул добавя задача.
Кой кои редове вижда, решава само privacy.py.
"""

from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.exceptions import Denied
from apps.core.services import country_time_zone

from .models import (
    CLOSED_STATUSES,
    ORIGIN_COUPLE,
    ORIGIN_READY_SET,
    REMOVABLE_ORIGINS,
    RemovedTaskKey,
    Task,
    TaskTemplate,
    TaskTrack,
    Wedding,
    last_day_of_month,
)
from .privacy import private_by_default


class ModuleRowStays(Denied):
    default_code = "module_row_stays"
    default_detail = _("This task cannot be deleted. Mark it as not needed instead.")


def today_for(wedding) -> date:
    """Днешната дата по часовника на държавата на сватбата."""
    return timezone.now().astimezone(country_time_zone(wedding.country)).date()


def due_date_from(wedding, days_before: int, days_after: int = 0) -> tuple[date | None, bool]:
    """Срокът спрямо датата на сватбата и дали е приблизителен. Без дата — без срок.

    Известен само месецът: брои се от последния му ден. Няколко възможни дни, период или
    сезони: брои се от най-ранния възможен ден, за да не се покаже срок твърде късно. И в
    двата случая срокът е приблизителен.
    Срок, който излиза извън календара (дата на сватбата в неговия край), също
    го няма: записът на сватбата не бива да пада заради него.
    """
    if wedding.date is not None:
        anchor, approximate = wedding.date, wedding.date_month_only
        if approximate:
            anchor = last_day_of_month(anchor)
    elif wedding.date_from is not None:
        anchor, approximate = wedding.date_from, True
    else:
        return None, False
    try:
        due_date = anchor + timedelta(days=days_after - days_before)
    except OverflowError:
        return None, False
    return due_date, approximate


def create_task_row(wedding, *, origin: str, title: str, created_by=None, **fields) -> Task | None:
    """Добавя ред в списъка на сватбата и го връща.

    `origin` казва кой го добавя: „couple“, „ready_set“ или съкращението на
    модул. Останалите полета са тези на Task.

    С `template_key` редът е един за сватбата: има ли го вече, връща се той,
    без да се пипа; изтрила ли го е двойката — не се прави нов и се връща None.

    Без `is_private` ред в личен списък следва избора на собственика му
    (privacy.private_by_default). Ред в общия списък не може да е скрит.
    """
    if "is_private" not in fields:
        track = fields.get("track", TaskTrack.BOTH)
        fields["is_private"] = private_by_default(wedding, track, created_by)
    if origin == ORIGIN_COUPLE and fields.get("due_date"):
        # Срок, написан от двойката, не се мести от платформата.
        fields.setdefault("date_is_manual", True)
    task = Task(wedding=wedding, origin=origin, title=title, created_by=created_by, **fields)
    with transaction.atomic():
        if task.template_key:
            # Редът на сватбата се заключва, за да не добавят две заявки
            # наведнъж един и същ ред.
            Wedding.objects.select_for_update().filter(pk=wedding.pk).first()
            key = {"wedding": wedding, "origin": origin, "template_key": task.template_key}
            if RemovedTaskKey.objects.filter(**key).exists():
                return None
            existing = Task.objects.filter(**key).first()
            if existing is not None:
                return existing
        task.full_clean(validate_unique=False, validate_constraints=False)
        task.save()
    return task


def remove_task(task: Task) -> None:
    """Изтрива ред; ред от готов набор се помни, за да не се появи отново.

    Ред, добавен от модул, не се трие — само се отбелязва „не ни трябва“.
    """
    if task.origin not in REMOVABLE_ORIGINS:
        raise ModuleRowStays()
    with transaction.atomic():
        if task.template_key:
            RemovedTaskKey.objects.get_or_create(
                wedding_id=task.wedding_id, origin=task.origin, template_key=task.template_key
            )
        task.delete()


def recompute_due_dates(wedding, task: Task | None = None) -> None:
    """Мести сроковете от готовите набори след смяна на датата на сватбата.

    С `task` — само на този ред: отворен наново, той настига датата, сменена
    докато е бил приключен.

    Само отворени редове със срок, който никой не е пипал на ръка. Маха ли се
    датата, махат се и тези срокове. Редовете на модулите имат свои дати и не
    се пипат тук. Вика се от Wedding.save и при отваряне на приключен ред.
    """
    queryset = Task.objects.filter(wedding=wedding, origin=ORIGIN_READY_SET, date_is_manual=False)
    if task is not None:
        queryset = queryset.filter(pk=task.pk)
    rows = list(queryset.exclude(status__in=CLOSED_STATUSES).exclude(template_key=""))
    if not rows:
        return
    templates = {
        template.key: template
        for template in TaskTemplate.objects.filter(
            country=wedding.country, key__in=[row.template_key for row in rows]
        )
    }
    now = timezone.now()
    changed = []
    for row in rows:
        template = templates.get(row.template_key)
        if template is None:
            continue
        row.due_date, row.date_is_approximate = due_date_from(
            wedding, template.days_before, template.days_after
        )
        row.updated_at = now
        changed.append(row)
    Task.objects.bulk_update(changed, ["due_date", "date_is_approximate", "updated_at"])
