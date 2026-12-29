"""Второ търсене без „ул.“ и по-строго приемане на отговорите.

Пазените отговори отпреди това са съдени по старото правило (един резултат, без
проверка на номера): „не е намерен“ би спрял втория въпрос, а „намерен“ може да е
друго място със същото име. Затова се махат — следващият запис на адреса пита
наново. Точките, вече записани при фирмите, не се пипат.
"""

from django.db import migrations, models


def forget_old_answers(apps, schema_editor):
    lookups = apps.get_model("directory", "PlaceLookup").objects
    lookups.filter(outcome__in=("found", "not_found", "refused")).delete()


class Migration(migrations.Migration):
    dependencies = [("directory", "0016_seed_owner_limits")]

    operations = [
        migrations.AddField(
            model_name="placelookup",
            name="repeat",
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.RunPython(forget_old_answers, migrations.RunPython.noop),
    ]
