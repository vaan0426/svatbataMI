"""Коя версия на общите условия важи за нова сделка: „deal_terms_version“ в core.Setting.

Стои тук, а не при числата на core: числото е само на сделките.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "deal_terms_version",
        1,
        "Which version of the general terms a new deal version records. Raise it when the "
        "terms change; deals already made keep the number they were accepted with.",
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
        ("core", "0011_seed_offer_letter_gap_hours"),
        ("deals", "0001_initial"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
