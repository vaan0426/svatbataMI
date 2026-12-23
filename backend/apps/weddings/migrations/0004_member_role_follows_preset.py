"""Базата сама пази правилото: партньор е точно този с набор „партньор“."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('weddings', '0003_fill_member_presets'),
    ]

    operations = [
        migrations.AddConstraint(
            model_name='weddingmember',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('preset', 'partner'), ('role', 'partner')), models.Q(models.Q(('role', 'partner'), _negated=True), ('preset__in', ['kum', 'parent', 'viewer'])), _connector='OR'), name='member_role_follows_preset', violation_error_message='The role and the set of rights do not match: only the partner has the partner\'s rights.'),
        ),
    ]
