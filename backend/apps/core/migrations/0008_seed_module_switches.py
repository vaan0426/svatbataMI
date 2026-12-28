"""Изключвателите на модулите с фирми: „module_on_<съкращение>“, 1 = включен.

Идват готови, за да ги вижда екипът в таблото и да не пише ключа на ръка.
Всички са включени; липсващ ред също значи включен модул. BE няма изключвател:
„Превоз“ и „Друго“ се затварят по вид.
"""

from django.db import migrations

# (съкращение, чии фирми скрива)
MODULES = [
    ("res", "restaurants and venues"),
    ("dj", "DJs and hosts"),
    ("ag", "wedding agencies"),
    ("mag", "dresses, suits, makeup and hair, manicure"),
    ("fv", "photo and video"),
    ("pc", "decoration, gifts, flowers, invitations"),
    ("ap", "wineries, drinks trade, pyrotechnics (each kind must also be open)"),
    ("ket", "catering, cakes and sweets"),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for code, firms in MODULES:
        Setting.objects.get_or_create(
            key=f"module_on_{code}",
            defaults={
                "value_int": 1,
                "description": (
                    f"1 = the firms of module {code.upper()} are shown to couples "
                    f"({firms}); 0 = all of them are hidden. Changed on its own page, "
                    "with a written reason."
                ),
            },
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0007_seed_max_date_shift_days")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
