"""Получателите на запитванията и новите полета — първата от трите стъпки.

Новите връзки към получателя тук още могат да са празни: пълни ги 0004, а 0005
маха старите и ги прави задължителни.
"""

from decimal import Decimal

import django.core.validators
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("directory", "0001_initial"),
        ("inquiries", "0003_music_module_kinds"),
        ("weddings", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="InquiryRecipient",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True, primary_key=True, serialize=False, verbose_name="ID"
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("new", "New"),
                            ("seen", "Seen"),
                            ("answered", "Answered"),
                            ("offer", "Offer sent"),
                            ("accepted", "Offer accepted"),
                            ("declined", "Declined by the firm"),
                            ("closed", "Closed"),
                        ],
                        default="new",
                        max_length=10,
                        verbose_name="status",
                    ),
                ),
                ("seen_at", models.DateTimeField(blank=True, null=True, verbose_name="seen on")),
                (
                    "first_reply_at",
                    models.DateTimeField(blank=True, null=True, verbose_name="first answer on"),
                ),
                (
                    "business",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="inquiry_recipients",
                        to="directory.business",
                    ),
                ),
                (
                    "inquiry",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="recipients",
                        to="inquiries.inquiry",
                    ),
                ),
            ],
            options={
                "verbose_name": "inquiry recipient",
                "verbose_name_plural": "inquiry recipients",
                "ordering": ["id"],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("inquiry", "business"), name="one_recipient_per_business"
                    )
                ],
            },
        ),
        migrations.AddField(
            model_name="inquiry",
            name="details",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="inquiry",
            name="task",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="inquiries",
                to="weddings.task",
            ),
        ),
        migrations.AlterModelOptions(
            name="message",
            options={"ordering": ["created_at", "id"]},
        ),
        migrations.AlterModelOptions(
            name="offer",
            options={"ordering": ["-created_at", "-id"]},
        ),
        migrations.AddField(
            model_name="message",
            name="recipient",
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="messages",
                to="inquiries.inquiryrecipient",
            ),
        ),
        migrations.AddField(
            model_name="message",
            name="side",
            field=models.CharField(
                blank=True, choices=[("couple", "Couple"), ("firm", "Firm")], max_length=6
            ),
        ),
        migrations.AddField(
            model_name="offer",
            name="recipient",
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="offers",
                to="inquiries.inquiryrecipient",
            ),
        ),
        # Досегашната цена е крайната цена; сумата на реда се запазва.
        migrations.RenameField(model_name="offer", old_name="price", new_name="final_price"),
        migrations.AlterField(
            model_name="offer",
            name="final_price",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                max_digits=12,
                null=True,
                validators=[django.core.validators.MinValueValidator(Decimal("0"))],
                verbose_name="final price",
            ),
        ),
        migrations.AddField(
            model_name="offer",
            name="included",
            field=models.TextField(blank=True, verbose_name="what is included"),
        ),
        migrations.AddField(
            model_name="offer",
            name="deposit_amount",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                max_digits=12,
                null=True,
                validators=[django.core.validators.MinValueValidator(Decimal("0"))],
                verbose_name="deposit",
            ),
        ),
        migrations.AddField(
            model_name="offer",
            name="performance_date",
            field=models.DateField(
                blank=True, null=True, verbose_name="date of the performance"
            ),
        ),
        migrations.AddField(
            model_name="offer",
            name="withdrawal_note",
            field=models.TextField(blank=True, verbose_name="cancellation terms"),
        ),
        migrations.AddField(
            model_name="offer",
            name="sent_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="sent on"),
        ),
        migrations.AddField(
            model_name="offer",
            name="decided_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="answered on"),
        ),
        migrations.AlterField(
            model_name="offer",
            name="valid_until",
            field=models.DateField(blank=True, null=True, verbose_name="valid until"),
        ),
        migrations.AlterField(
            model_name="offer",
            name="status",
            field=models.CharField(
                choices=[
                    ("draft", "Draft"),
                    ("sent", "Sent"),
                    ("accepted", "Accepted"),
                    ("declined", "Declined"),
                    ("withdrawn", "Withdrawn"),
                ],
                default="draft",
                max_length=10,
            ),
        ),
    ]
