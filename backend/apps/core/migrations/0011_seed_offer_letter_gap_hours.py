"""Колко често двойката получава писмо за нова оферта от една и съща фирма.

„offer_letter_gap_hours“ в core.Setting. Одобреният план не дава число, затова
е 24 часа — предложение; сменя се от таблото.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "offer_letter_gap_hours",
        24,
        "For how many hours after a firm's offer a new offer from the same firm on the same "
        "inquiry sends the couple no letter, unless they have answered one in between. "
        "0 = every offer sends a letter. Provisional number: the plan gives none — "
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
    dependencies = [("core", "0010_report_answer_days_and_rights")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
