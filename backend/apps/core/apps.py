from django.apps import AppConfig


class CoreConfig(AppConfig):
    name = "apps.core"

    def ready(self):
        from . import signals  # noqa: F401
        from . import sql_depth  # noqa: F401
        from . import sqlite_like  # noqa: F401
