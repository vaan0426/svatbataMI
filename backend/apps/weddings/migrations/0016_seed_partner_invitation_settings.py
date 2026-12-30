"""Колко дни може да се приеме поканата към другия и колко изпращания на ден има човек.

Писмото тръгва до адрес, който човек сам е написал, затова броят е ограничен. Числата
се сменят от екипа в таблото (Core → Settings), без промяна в кода.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "partner_invitation_days",
        14,
        "Provisional. How many days an invitation to the other of the couple can be accepted. "
        "From 1 to 365: any other number is brought back to the nearest of the two.",
    ),
    (
        "partner_invitations_per_day",
        3,
        "Provisional. How many invitations to the other of the couple one person can send in 24 hours, "
        "repeated letters included. At least 1: zero and below count as 1.",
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
        ("core", "0001_initial"),
        ("weddings", "0015_partner_invitation"),
    ]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
