"""Началните готови набори за България (apps/weddings/ready_set_data.py)."""

from django.db import migrations

from apps.weddings.ready_set_data import load_templates


def seed(apps, schema_editor):
    load_templates(apps.get_model("weddings", "TaskTemplate"))


class Migration(migrations.Migration):
    dependencies = [("weddings", "0007_remove_task_done")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
