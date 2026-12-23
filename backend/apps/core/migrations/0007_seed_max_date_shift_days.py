"""С колко дни най-много двойката мести сама датата на платена сватба.

Числото е предложение: още никой не го е уговорил. Сменя се от екипа в
таблото (Core → Settings), без промяна в кода.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "max_date_shift_days",
        365,
        "By how many days at most a couple may move the date of a paid wedding on their own "
        "in one change (earlier or later). A bigger move is made by the team. "
        "Provisional number: none has been agreed yet — confirm or change it.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0006_adminaction_details")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
