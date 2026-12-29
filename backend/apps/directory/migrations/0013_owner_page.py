"""Страницата на фирмата от собственика: кога е пратена за проверка и мястото
на услугата в списъка.

Безопасна за база с редове: новото поле на фирмата е празно, а услугите
получават 0 и пазят досегашния си ред по номер. „order“ има стойност и в самата
база — докато се качва новата версия, старата още добавя услуги.
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('directory', '0012_remove_business_is_approved'),
    ]

    operations = [
        migrations.AlterModelOptions(
            name='servicepackage',
            options={'ordering': ['order', 'id']},
        ),
        migrations.AddField(
            model_name='business',
            name='submitted_at',
            field=models.DateTimeField(blank=True, null=True, verbose_name='sent for approval on'),
        ),
        migrations.AddField(
            model_name='servicepackage',
            name='order',
            field=models.PositiveSmallIntegerField(db_default=0, default=0, verbose_name='place in the list'),
        ),
    ]
