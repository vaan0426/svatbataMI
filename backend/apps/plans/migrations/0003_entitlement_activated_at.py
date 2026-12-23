"""Кога включеното платено е станало действащо.

Новото поле казва дали един запис изобщо е бил платен и потвърден. Запис,
който никога не е бил действащ, не се брои за платено и когато е отбелязан
като „свършил“ или „върнати пари“.

Заварените записи: действащите са били действащи; за свършилите и за тези с
върнати пари вече няма как да се разбере, затова се приемат за такива — така
за тях нищо не се променя.
"""

from django.db import migrations, models
from django.db.models import F

WERE_ACTIVE = ("active", "ended", "refunded")


def fill_activated_at(apps, schema_editor):
    Entitlement = apps.get_model("plans", "Entitlement")
    Entitlement.objects.filter(status__in=WERE_ACTIVE, activated_at__isnull=True).update(
        activated_at=F("starts_at")
    )


class Migration(migrations.Migration):

    dependencies = [
        ("plans", "0002_seed_plans"),
    ]

    operations = [
        migrations.AddField(
            model_name="entitlement",
            name="activated_at",
            field=models.DateTimeField(blank=True, editable=False, null=True),
        ),
        migrations.RunPython(fill_activated_at, migrations.RunPython.noop),
    ]
