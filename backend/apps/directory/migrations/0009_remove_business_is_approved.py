"""Старата отметка is_approved отпада — заменя я състоянието (status)."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("directory", "0008_copy_approval_to_status")]

    operations = [
        migrations.RemoveIndex(model_name="business", name="directory_b_city_id_7c17e8_idx"),
        migrations.RemoveField(model_name="business", name="is_approved"),
        migrations.AddIndex(
            model_name="business",
            index=models.Index(
                fields=["city", "category", "status"], name="directory_b_city_id_03e116_idx"
            ),
        ),
    ]
