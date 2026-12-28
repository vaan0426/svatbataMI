"""Старите връзки се махат, получателят става задължителен и офертата — една."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [("inquiries", "0005_fill_recipients")]

    operations = [
        migrations.RemoveField(model_name="inquiry", name="businesses"),
        migrations.RemoveField(model_name="message", name="business"),
        migrations.RemoveField(model_name="message", name="inquiry"),
        migrations.RemoveField(model_name="offer", name="business"),
        migrations.RemoveField(model_name="offer", name="inquiry"),
        migrations.AlterField(
            model_name="message",
            name="recipient",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="messages",
                to="inquiries.inquiryrecipient",
            ),
        ),
        migrations.AlterField(
            model_name="offer",
            name="recipient",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="offers",
                to="inquiries.inquiryrecipient",
            ),
        ),
        migrations.AddConstraint(
            model_name="offer",
            constraint=models.UniqueConstraint(
                condition=models.Q(("status", "withdrawn"), _negated=True),
                fields=("recipient",),
                name="one_live_offer_per_recipient",
                violation_error_message=(
                    "There is already an offer for this inquiry. Withdraw it before "
                    "making a new one."
                ),
            ),
        ),
    ]
