"""Колко възможни дни може да назове двойката, докато не е избрала дата.

Пет — по одобреното предложение („повече вече е период“). Сменя се от екипа в таблото
(Core → Settings), без промяна в кода.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "wedding_date_choices_max",
        5,
        "How many possible days a couple can name for a wedding without a chosen date. "
        "More than that is a period.",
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
        ("weddings", "0013_wedding_ranges"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
