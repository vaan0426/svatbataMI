from django.apps import AppConfig


class InquiriesConfig(AppConfig):
    name = "apps.inquiries"

    def ready(self):
        from . import signals  # noqa: F401 — сигналът се записва при внасянето.
