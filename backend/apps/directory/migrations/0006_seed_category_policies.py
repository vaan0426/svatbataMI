"""По един ред „какво е позволено“ за всеки вид фирма.

Винарните, борсите за напитки и пиро ефектите идват затворени: чакат писмен
отговор от юрист. Останалите са отворени. Ред, който вече го има, не се пипа —
каквото екипът е решил, остава.
"""

from django.db import migrations

# (вид, отворен ли е) — в реда на видовете към тази миграция.
KINDS = [
    ("venue", True),
    ("decor", True),
    ("music", True),
    ("host", True),
    ("dress", True),
    ("suit", True),
    ("makeup_hair", True),
    ("manicure", True),
    ("photo", True),
    ("video", True),
    ("gifts", True),
    ("flowers", True),
    ("invitations", True),
    ("agency", True),
    ("catering", True),
    ("cake", True),
    ("transport", True),
    ("winery", False),
    ("drinks_trade", False),
    ("pyro", False),
    ("other", True),
]


def add_policies(apps, schema_editor):
    CategoryPolicy = apps.get_model("directory", "CategoryPolicy")
    for category, is_open in KINDS:
        CategoryPolicy.objects.get_or_create(category=category, defaults={"is_open": is_open})


class Migration(migrations.Migration):
    dependencies = [("directory", "0005_firm_kinds")]

    operations = [migrations.RunPython(add_policies, migrations.RunPython.noop)]
