"""Хората с достъп до сватбата получават набор права, страна, кой ги е поканил и кога.

Тук са само новите колони. Наборът на заварените редове се попълва в
следващата миграция, а ограничението идва в третата — поотделно, за да не се
смесват промени по таблицата и промени по редовете в една операция към базата.
"""

import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('weddings', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AlterField(
            model_name='weddingmember',
            name='role',
            field=models.CharField(choices=[('partner', 'Partner'), ('helper', 'Helper'), ('agency', 'Wedding agency')], default='helper', max_length=16),
        ),
        migrations.AddField(
            model_name='weddingmember',
            name='preset',
            # Временна стойност за заварените редове — най-малкото право.
            # Истинската идва от ролята в следващата миграция.
            field=models.CharField(choices=[('partner', 'Partner'), ('kum', 'Wedding sponsor'), ('parent', 'Parent'), ('viewer', 'View only')], default='viewer', max_length=8),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name='weddingmember',
            name='side',
            field=models.CharField(blank=True, choices=[('bride', "Bride's side"), ('groom', "Groom's side"), ('both', 'Both')], max_length=8),
        ),
        migrations.AddField(
            model_name='weddingmember',
            name='invited_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='invited_wedding_members', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='weddingmember',
            name='created_at',
            # Заварените редове нямат записан ден: приема се денят на миграцията.
            field=models.DateTimeField(auto_now_add=True, default=django.utils.timezone.now),
            preserve_default=False,
        ),
    ]
