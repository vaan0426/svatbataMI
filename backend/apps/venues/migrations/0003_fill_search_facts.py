"""Фактите за търсачката за залите и менютата, които вече ги има в базата."""

from django.db import migrations
from django.db.models import Max, Min, Sum


def fill(apps, schema_editor):
    Business = apps.get_model("directory", "Business")
    VenueFacts = apps.get_model("directory", "VenueFacts")
    HallLayout = apps.get_model("venues", "HallLayout")
    Menu = apps.get_model("venues", "Menu")
    for business in Business.objects.filter(category="venue").order_by("id"):
        values = (
            HallLayout.objects.filter(hall__business_id=business.pk)
            .annotate(total=Sum("tables__seats"))
            .aggregate(seats_min=Min("total"), seats_max=Max("total"))
        )
        values.update(
            Menu.objects.filter(business_id=business.pk, is_active=True).aggregate(
                price_per_person_from=Min("price_per_person")
            )
        )
        if any(value is not None for value in values.values()):
            VenueFacts.objects.update_or_create(business_id=business.pk, defaults=values)


class Migration(migrations.Migration):
    dependencies = [
        ("directory", "0009_venue_facts"),
        ("venues", "0002_is_head_and_order"),
    ]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
