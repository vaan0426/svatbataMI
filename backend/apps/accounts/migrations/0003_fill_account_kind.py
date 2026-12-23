"""Заварените профили получават вид според старата си роля.

Ресторант, доставчик и агенция стават служебни профили. Младоженците и
администраторите остават лични — това е и стойността по подразбиране на
новото поле, затова тук се пипат само служебните.
"""

from django.db import migrations

BUSINESS_ROLES = ["venue", "vendor", "agency"]


def fill_account_kind(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    User.objects.filter(role__in=BUSINESS_ROLES).update(account_kind="business")


class Migration(migrations.Migration):
    dependencies = [("accounts", "0002_account_kind_and_email_consent")]

    operations = [migrations.RunPython(fill_account_kind, migrations.RunPython.noop)]
