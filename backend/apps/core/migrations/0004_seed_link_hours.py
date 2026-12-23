"""Колко часа важат връзките от писмата за вход.

Това са предложения: сменят се от екипа в таблото (Core → Settings), без
промяна в кода.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "verify_email_link_hours",
        48,
        "Hours during which the link for confirming an e-mail address works. "
        "Provisional number: none has been agreed yet — confirm or change it.",
    ),
    (
        "password_reset_link_hours",
        2,
        "Hours during which the link for a new password works. "
        "Provisional number: none has been agreed yet — confirm or change it.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0003_emaillog")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
