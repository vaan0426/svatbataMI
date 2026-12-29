"""Колко любими побира една сватба: „favourites_per_wedding“ в core.Setting.

Одобреният план не дава число, затова е 200 — предложение; сменя се от таблото.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "favourites_per_wedding",
        200,
        "How many businesses one person can see in the favourites of a wedding (the shared "
        "ones and their own hidden ones) before adding more is refused. The other one's "
        "hidden favourites are not counted. Provisional number: the plan gives none — "
        "confirm or change it.",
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
        ("favourites", "0001_initial"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
