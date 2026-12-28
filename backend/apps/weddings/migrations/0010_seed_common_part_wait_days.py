"""Колко дни след първия готов се отваря общата част и без втория.

Числото идва от плана („до 7 дни“) и още не е потвърдено. Сменя се от екипа в
таблото (Core → Settings), без промяна в кода.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "common_part_wait_days",
        7,
        "How many days after the first of the couple has arranged their personal list the "
        "common tasks appear even if the partner has not arranged theirs. "
        "Provisional number: proposed in the plan — confirm or change it.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0001_initial"),
        ("weddings", "0009_wedding_common_opened_at"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
