from django.apps import AppConfig


class VenuesConfig(AppConfig):
    name = "apps.venues"

    def ready(self):
        from apps.accounts.demo import register_firm_part
        from apps.directory.models import ServiceCategory

        from . import demo, signals  # noqa: F401

        # Пробните данни (seed_demo, BE) не знаят за залите и менютата: RES сам
        # им казва какво да прави за примерните ресторанти.
        register_firm_part(ServiceCategory.VENUE, services=demo.offers, fill=demo.fill)
