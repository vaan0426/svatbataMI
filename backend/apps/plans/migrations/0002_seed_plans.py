"""Началните части, планове и таблицата „план × част“.

Числата са предложения: сменят се от екипа в таблото (Plans → Plans), без
промяна в кода. Цените и дължината на периода за фирмите още не са решени и
затова остават празни.
"""

from django.db import migrations

FEATURES = [
    # (ключ, за кого, вид, заглавие)
    ("budget_detailed", "wedding", "switch", "Detailed budget"),
    ("guest_details", "wedding", "limit", "Detailed guest list (guests with details)"),
    ("invitations", "wedding", "limit", "Invitations and place cards (guests with an invitation)"),
    ("seating", "wedding", "limit", "Hall plan and seating (tables)"),
    ("ai_hall_decor", "wedding", "limit", "Picture of the hall with the chosen decor (pictures)"),
    ("ai_tryon", "wedding", "limit", "Picture with the chosen dress or suit (pictures)"),
    ("helpers", "wedding", "limit", "Access for the wedding sponsors and parents (people)"),
    ("ads_site", "business", "limit", "Advert on the site (adverts running at the same time)"),
    ("ads_external", "business", "switch", "Advert on other platforms"),
    ("client_manager", "business", "switch", "Detailed client manager"),
    ("shop_products", "business", "limit", "Online shop (products for sale)"),
    ("industry_module", "business", "switch", "Industry management module"),
]

# Стойност в таблицата: (включено, число). Празно число при включено = без граница.
ON = (True, None)
OFF = (False, None)
UNLIMITED = (True, None)
NONE = (False, 0)


def up_to(number):
    return (True, number)


PLANS = [
    {
        "code": "wedding_free",
        "audience": "wedding",
        "billing": "free",
        "features": {
            "budget_detailed": OFF,
            "guest_details": up_to(10),
            "invitations": up_to(10),
            "seating": up_to(2),
            "ai_hall_decor": NONE,
            "ai_tryon": NONE,
            "helpers": NONE,
        },
    },
    {
        # Една такса за сватбата. Важи до обяд на деня след сватбата
        # (grace_days=1), но не повече от 18 месеца (548 дни) след включването.
        "code": "wedding_package",
        "audience": "wedding",
        "billing": "one_time",
        "grace_days": 1,
        "max_valid_days": 548,
        "features": {
            "budget_detailed": ON,
            "guest_details": up_to(300),
            "invitations": up_to(300),
            "seating": UNLIMITED,
            "ai_hall_decor": up_to(10),
            "ai_tryon": up_to(20),
            "helpers": up_to(5),
        },
    },
    {
        "code": "business_free",
        "audience": "business",
        "billing": "free",
        "features": {
            "ads_site": NONE,
            "ads_external": OFF,
            "client_manager": OFF,
            "shop_products": NONE,
            "industry_module": OFF,
        },
    },
    {
        "code": "business_ads",
        "audience": "business",
        "billing": "period",
        "features": {
            "ads_site": up_to(2),
            "ads_external": ON,
            "client_manager": OFF,
            "shop_products": NONE,
            "industry_module": OFF,
        },
    },
    {
        "code": "business_workplace",
        "audience": "business",
        "billing": "period",
        "features": {
            "ads_site": NONE,
            "ads_external": OFF,
            "client_manager": ON,
            "shop_products": NONE,
            "industry_module": ON,
        },
    },
    {
        "code": "business_shop",
        "audience": "business",
        "billing": "period",
        "features": {
            "ads_site": NONE,
            "ads_external": OFF,
            "client_manager": OFF,
            "shop_products": up_to(100),
            "industry_module": OFF,
        },
    },
]


def add_plans(apps, schema_editor):
    Feature = apps.get_model("plans", "Feature")
    Plan = apps.get_model("plans", "Plan")
    PlanFeature = apps.get_model("plans", "PlanFeature")

    features = {}
    for key, audience, kind, title in FEATURES:
        features[key], _created = Feature.objects.get_or_create(
            key=key, defaults={"audience": audience, "kind": kind, "title": title}
        )

    for row in PLANS:
        plan, _created = Plan.objects.get_or_create(
            code=row["code"],
            defaults={
                "audience": row["audience"],
                "billing": row["billing"],
                "grace_days": row.get("grace_days", 0),
                "max_valid_days": row.get("max_valid_days"),
            },
        )
        for key, (enabled, limit) in row["features"].items():
            PlanFeature.objects.get_or_create(
                plan=plan, feature=features[key], defaults={"enabled": enabled, "limit": limit}
            )


class Migration(migrations.Migration):
    dependencies = [("plans", "0001_initial")]

    operations = [migrations.RunPython(add_plans, migrations.RunPython.noop)]
