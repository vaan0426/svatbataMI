"""Заварените задачи получават състояние според отметката си.

Всички досегашни редове са писани на ръка: сроковете им се водят пипани на
ръка. Кога точно е свършена една задача не е пазено — взима се последната
ѝ промяна.
"""

from django.db import migrations
from django.db.models import F


def done_to_status(apps, schema_editor):
    Task = apps.get_model("weddings", "Task")
    # „Не е свършена“ не иска запис: новото поле тръгва с „todo“.
    Task.objects.filter(done=True).update(status="done", completed_at=F("updated_at"))
    Task.objects.filter(due_date__isnull=False).update(date_is_manual=True)


def status_to_done(apps, schema_editor):
    Task = apps.get_model("weddings", "Task")
    Task.objects.filter(status="done").update(done=True)


class Migration(migrations.Migration):
    dependencies = [("weddings", "0005_task_final_shape")]

    operations = [migrations.RunPython(done_to_status, status_to_done)]
