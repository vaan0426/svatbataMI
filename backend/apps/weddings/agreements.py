"""„Уговорено“: фирма на задачата, задачата е готова и цената влиза в сметката.

    agree(task, user, business=…, amounts=…)     # фирма от платформата
    agree(task, user, firm=…, amounts=…)         # вписана на ръка, вече записана
    agree(task, user, details=…, amounts=…)      # вписана на ръка, с данните ѝ

Кой има право и коя фирма се приема, се проверява преди това (task_views и
agreement_serializers).
"""

from django.db import transaction

from apps.budget.services import save_task_line

from .models import Task, TaskStatus
from .outside_firms import find_or_create


def agree(task, user, *, business=None, firm=None, details=None, amounts=None):
    """Връща задачата и реда ѝ в сметката.

    За залата и храната ред не се прави: None, освен ако задачата вече има
    ред с платено по него (виж budget.services.save_task_line).

    На задачата стои една фирма: от платформата или вписаната на ръка.
    """
    with transaction.atomic():
        # Заключената задача не дава две заявки да направят два реда.
        task = Task.objects.select_for_update().get(pk=task.pk)
        if details is not None:
            firm = find_or_create(task, user, **details)
        task.business = business
        task.outside_firm = firm
        if task.status != TaskStatus.DONE:
            task.status = TaskStatus.DONE
            task.completed_by = user
        task.save()
        chosen = business or firm
        line = save_task_line(task, category=chosen.category, **(amounts or {}))
    return task, line
