"""Откъде е мястото на фирмите, които вече са в базата, и двете числа за търсенето.

Фирма с двете координати: примерна — „sample“; друга — „manual“ (писани са от
човек в таблото). Останалите остават празни. Назад няма какво да се връща —
полето пада с 0013.

Числата са тук, а не в core, за да не се сблъскват с миграциите на другите части.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "place_lookups_per_firm_day",
        5,
        "How many times in 24 hours the address of one firm is sent to the address "
        "service to find its place on the map. 0 = never. Provisional number: confirm "
        "or change it.",
    ),
    (
        "place_max_km_from_town",
        40,
        "How far (in kilometres) from the centre of the firm's town a place on the map "
        "may be, both for a looked-up address and for a pin placed by hand. Provisional "
        "number: confirm or change it.",
    ),
]


def forward(apps, schema_editor):
    Business = apps.get_model("directory", "Business")
    placed = Business.objects.filter(latitude__isnull=False, longitude__isnull=False)
    placed.filter(is_demo=True).update(place_source="sample")
    placed.filter(is_demo=False).update(place_source="manual")
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [
        ("directory", "0013_place_source"),
        ("core", "0011_seed_offer_letter_gap_hours"),
    ]

    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
