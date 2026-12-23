"""Заварените хора с достъп получават набор според ролята, която са имали.

Досега помощникът виждаше и променяше всичко в сватбата. Най-близкият набор
до това е „кум“; агенцията остава само да гледа, докато дойде модулът за
агенции. Ролите не се променят.
"""

from django.db import migrations

PRESET_FOR_ROLE = {
    "partner": "partner",
    "helper": "kum",
    "agency": "viewer",
}


def fill_presets(apps, schema_editor):
    WeddingMember = apps.get_model("weddings", "WeddingMember")
    # Ред с друга роля (такива не би трябвало да има) остава с „само гледа“,
    # както го е оставила предишната миграция.
    for role, preset in PRESET_FOR_ROLE.items():
        WeddingMember.objects.filter(role=role).update(preset=preset)


class Migration(migrations.Migration):
    dependencies = [("weddings", "0002_weddingmember_preset_side")]

    operations = [migrations.RunPython(fill_presets, migrations.RunPython.noop)]
