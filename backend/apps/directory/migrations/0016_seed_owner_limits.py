"""Границите на страницата, която фирмата държи сама, в core.Setting.

Одобрените документи не дават числа: тези пазят само от прекаляване и се сменят
от таблото. Важат еднакво за всяка фирма — услугите и заетите дни не са платени.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "firms_per_account",
        5,
        "How many firms one business profile may add itself on the site. Provisional "
        "number: the plan gives none — confirm or change it.",
    ),
    (
        "packages_per_firm",
        40,
        "How many services with prices one firm may list. Provisional number: the plan "
        "gives none — confirm or change it.",
    ),
    (
        "busy_dates_months_ahead",
        36,
        "How many months ahead a firm may mark busy days. Provisional number: the plan "
        "gives none — confirm or change it.",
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
        ("directory", "0015_owner_page"),
        ("core", "0011_seed_offer_letter_gap_hours"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
