"""Добавянето на готовите набори със задачи в сватба (образците — ready_set_data.py)."""

from django.db import transaction

from .models import (
    ORIGIN_READY_SET,
    PERSONAL_TRACKS,
    ReadySet,
    Task,
    TaskTemplate,
    TemplateCondition,
    Wedding,
)
from .privacy import private_by_default
from .task_rows import create_task_row, due_date_from

# Чии задачи се искат -> кой набор: общите са на двамата.
SET_FOR_TRACK = {"bride": ReadySet.BRIDE, "groom": ReadySet.GROOM, "both": ReadySet.COMMON}


def apply_ready_set(wedding, track: str, *, conditions=(), created_by=None) -> list[Task]:
    """Добавя в сватбата редовете от набора, които тя още няма; връща добавените.

    `track` е „bride“, „groom“ или „both“ (може и „common“ — общият набор).
    `conditions` са условията, които важат за сватбата (напр. „church“); редовете
    „винаги“ влизат без тях. Ред, който сватбата вече има (и отбелязан „не ни
    трябва“) или който двойката е изтрила, не се добавя отново.

    Скрит е ред от личен списък, ако образецът е такъв или собственикът е избрал
    „скрито по подразбиране“; общите редове не са скрити никога.
    """
    set_code = SET_FOR_TRACK.get(track, track)
    if set_code not in ReadySet.values:
        raise ValueError(f"Няма готов набор за „{track}“.")
    wanted = {TemplateCondition.ALWAYS, *conditions}
    added = []
    with transaction.atomic():
        # Заключената сватба не дава две заявки да добавят набора наведнъж и е с
        # датата, която е в базата сега.
        wedding = Wedding.objects.select_for_update().get(pk=wedding.pk)
        here = set(
            wedding.tasks.filter(origin=ORIGIN_READY_SET).values_list("template_key", flat=True)
        )
        here.update(
            wedding.removed_task_keys.filter(origin=ORIGIN_READY_SET).values_list(
                "template_key", flat=True
            )
        )
        templates = TaskTemplate.objects.filter(
            country=wedding.country, set_code=set_code, is_active=True, condition__in=wanted
        ).order_by("order", "id")
        hide_all = {name: private_by_default(wedding, name) for name in PERSONAL_TRACKS}
        for template in templates:
            if template.key in here:
                continue
            due_date, approximate = due_date_from(
                wedding, template.days_before, template.days_after
            )
            added.append(
                create_task_row(
                    wedding,
                    origin=ORIGIN_READY_SET,
                    template_key=template.key,
                    title=template.title,
                    track=template.track,
                    stage=template.stage,
                    kind=template.kind,
                    category=template.category,
                    is_private=template.track in PERSONAL_TRACKS
                    and (template.default_private or hide_all[template.track]),
                    due_date=due_date,
                    date_is_approximate=approximate,
                    created_by=created_by,
                )
            )
    return added
