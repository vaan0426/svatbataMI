"""Колко често страната получава писмо за чакащи отметки по една и съща сделка.

„deal_mark_letter_minutes“ в core.Setting. Одобреният план не дава число, затова
е 60 минути — предложение; сменя се от таблото.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "deal_mark_letter_minutes",
        60,
        "For how many minutes after a letter about a sum marked on a deal, still waiting for "
        "the other side, new marks by the same side on the same deal send no letter, unless "
        "the other side has confirmed one in between. 0 = every mark sends a letter. "
        "Provisional number: the plan gives none — confirm or change it.",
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
        ("deals", "0003_payments"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
