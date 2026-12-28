"""Сигналите (core.Report)."""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0008_seed_module_switches"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Report",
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
                    "target_type",
                    models.CharField(
                        choices=[("business", "Firm"), ("wedding", "Couple")],
                        max_length=16,
                        verbose_name="about",
                    ),
                ),
                ("target_id", models.PositiveBigIntegerField()),
                (
                    "kind",
                    models.CharField(
                        choices=[
                            ("wrong_info", "Wrong or misleading information"),
                            ("illegal", "Illegal content"),
                            ("rights", "Uses my photos, text or name without permission"),
                            ("offensive", "Insulting or offensive"),
                            ("not_for_me", "This invitation is not for me"),
                            ("other", "Something else"),
                        ],
                        default="other",
                        max_length=16,
                        verbose_name="kind of report",
                    ),
                ),
                ("text", models.TextField(max_length=2000, verbose_name="what was reported")),
                (
                    "reporter_email",
                    models.EmailField(
                        blank=True, max_length=254, verbose_name="e-mail for the answer"
                    ),
                ),
                (
                    "against_couple",
                    models.BooleanField(default=False, verbose_name="against a couple"),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("new", "New"),
                            ("in_work", "In work"),
                            ("decided", "Upheld"),
                            ("rejected", "Rejected"),
                        ],
                        default="new",
                        max_length=10,
                        verbose_name="status",
                    ),
                ),
                ("due_at", models.DateTimeField(verbose_name="answer due by")),
                (
                    "acknowledged_at",
                    models.DateTimeField(
                        blank=True, null=True, verbose_name="receipt confirmed on"
                    ),
                ),
                (
                    "decision",
                    models.CharField(
                        blank=True,
                        choices=[("upheld", "Upheld"), ("rejected", "Rejected")],
                        max_length=10,
                        verbose_name="decision",
                    ),
                ),
                (
                    "statement_of_reasons",
                    models.TextField(blank=True, verbose_name="reasons for the decision"),
                ),
                (
                    "decided_at",
                    models.DateTimeField(blank=True, null=True, verbose_name="decided on"),
                ),
                (
                    "reporter",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="reports",
                        to=settings.AUTH_USER_MODEL,
                        verbose_name="reported by",
                    ),
                ),
            ],
            options={
                "verbose_name": "report",
                "verbose_name_plural": "reports",
                "ordering": ["due_at", "id"],
                "indexes": [
                    models.Index(fields=["status", "due_at"], name="core_report_status_ce93df_idx"),
                    models.Index(
                        fields=["target_type", "target_id"], name="core_report_target__59216f_idx"
                    ),
                ],
            },
        ),
    ]
