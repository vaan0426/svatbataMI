"""Пренася отметката „одобрена“ в състоянието: одобрените — approved, другите — pending.

Връщането назад прави обратното: само одобрените остават с отметка.
"""

from django.db import migrations


def to_status(apps, schema_editor):
    Business = apps.get_model("directory", "Business")
    Business.objects.filter(is_approved=True).update(status="approved")
    Business.objects.filter(is_approved=False).update(status="pending")


def to_flag(apps, schema_editor):
    Business = apps.get_model("directory", "Business")
    Business.objects.filter(status="approved").update(is_approved=True)
    Business.objects.exclude(status="approved").update(is_approved=False)


class Migration(migrations.Migration):
    dependencies = [("directory", "0010_business_status")]

    operations = [migrations.RunPython(to_status, to_flag)]
