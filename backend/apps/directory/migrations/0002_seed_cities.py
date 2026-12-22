"""Първите градове, в които платформата работи.

Списъкът после се променя от администратора в таблото — нов град се добавя
или изключва там, без промяна в кода.
"""

from django.db import migrations

CITIES = [
    # (адрес в сайта, име, име на английски, ширина, дължина)
    ("sofia", "София", "Sofia", 42.6977, 23.3219),
    ("plovdiv", "Пловдив", "Plovdiv", 42.1354, 24.7453),
    ("varna", "Варна", "Varna", 43.2141, 27.9147),
    ("burgas", "Бургас", "Burgas", 42.5048, 27.4626),
    ("ruse", "Русе", "Ruse", 43.8356, 25.9657),
    ("stara-zagora", "Стара Загора", "Stara Zagora", 42.4258, 25.6345),
    ("pleven", "Плевен", "Pleven", 43.4170, 24.6067),
    ("veliko-tarnovo", "Велико Търново", "Veliko Tarnovo", 43.0757, 25.6172),
    ("blagoevgrad", "Благоевград", "Blagoevgrad", 42.0209, 23.0943),
]


def add_cities(apps, schema_editor):
    City = apps.get_model("directory", "City")
    for slug, name, name_en, latitude, longitude in CITIES:
        City.objects.get_or_create(
            slug=slug,
            defaults={
                "country": "BG",
                "name": name,
                "name_en": name_en,
                "latitude": latitude,
                "longitude": longitude,
            },
        )


class Migration(migrations.Migration):
    dependencies = [("directory", "0001_initial")]

    operations = [migrations.RunPython(add_cities, migrations.RunPython.noop)]
