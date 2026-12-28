"""Срокът за отговор на сигнал и кой от екипа вижда сигналите.

Срокът: „report_answer_days“ в core.Setting. Одобреният план не дава общо
число, затова е 3 дни — предложение; сменя се от таблото.

Сигналите ги вижда и решава групата „moderator“ (същите, които одобряват
фирми). Може да се пусне отново: нищо не се прави втори път.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "report_answer_days",
        3,
        "In how many days a report has to be answered. Counted from the moment it is sent; "
        "reports already sent keep their date. Provisional number: the plan gives none — "
        "confirm or change it.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


def add_rights(apps, schema_editor):
    Group = apps.get_model("auth", "Group")
    Permission = apps.get_model("auth", "Permission")
    ContentType = apps.get_model("contenttypes", "ContentType")
    group, _created = Group.objects.get_or_create(name="moderator")
    # Django записва правата чак след всички миграции — както при групите на
    # екипа (accounts 0004), липсващите се правят тук със същите имена.
    content_type, _created = ContentType.objects.get_or_create(app_label="core", model="report")
    for action in ("view", "change"):
        permission, _created = Permission.objects.get_or_create(
            content_type=content_type,
            codename=f"{action}_report",
            defaults={"name": f"Can {action} report"},
        )
        group.permissions.add(permission)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0009_report"),
        ("auth", "0012_alter_user_first_name_max_length"),
        ("contenttypes", "0002_remove_content_type_name"),
    ]

    operations = [
        migrations.RunPython(add_settings, migrations.RunPython.noop),
        migrations.RunPython(add_rights, migrations.RunPython.noop),
    ]
