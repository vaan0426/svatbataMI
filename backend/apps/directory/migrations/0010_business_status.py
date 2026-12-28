"""Състоянието на фирмата (status) — новото поле; данните се пренасят в следващата миграция."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("directory", "0009_venue_facts")]

    operations = [
        migrations.AddField(
            model_name="business",
            name="status",
            field=models.CharField(
                choices=[
                    ("draft", "Draft"),
                    ("pending", "Waiting for approval"),
                    ("approved", "Approved"),
                    ("returned", "Returned for corrections"),
                    ("hidden", "Hidden"),
                ],
                default="pending",
                max_length=10,
                verbose_name="status",
            ),
        ),
    ]
