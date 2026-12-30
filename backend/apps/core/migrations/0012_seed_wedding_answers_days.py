"""Колко дни чакат отговорите за сватбата, пратени с регистрацията.

„wedding_answers_keep_days“ в core.Setting; 30 е предложение (колкото живее и
бисквитката на сайта) — сменя се от таблото.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "wedding_answers_keep_days",
        30,
        "Days during which the answers about a wedding, sent with a registration, wait in "
        "the new profile. Counted from the registration; older ones are deleted. "
        "0 means they are not kept at all. Provisional number.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0011_seed_offer_letter_gap_hours")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
