from django.apps import AppConfig


class DealsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.deals"

    def ready(self):
        from . import signals  # noqa: F401 — сигналът се записва при внасянето.
