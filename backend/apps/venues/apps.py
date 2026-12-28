from django.apps import AppConfig


class VenuesConfig(AppConfig):
    name = "apps.venues"

    def ready(self):
        from . import signals  # noqa: F401
