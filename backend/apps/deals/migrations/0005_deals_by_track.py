"""С една фирма може да има обща сделка и по една скрита на всеки от двойката.

Кога приета оферта продължава съществуваща сделка, казва apps/deals/services.py.
"""

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("deals", "0004_seed_mark_letter_minutes")]

    operations = [
        migrations.RemoveConstraint(model_name="deal", name="one_deal_per_firm_and_kind"),
    ]
