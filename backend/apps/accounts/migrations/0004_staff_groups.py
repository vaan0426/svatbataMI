"""Двете групи на екипа: „moderator“ (фирмите в търсачката) и „billing“ (платеното).

Човек от екипа получава достъп до таблото и се слага в група; групата му дава
точно толкова, колкото му трябва. Главният администратор не е в група.

Може да се пусне отново: нищо не се прави втори път, а което екипът е добавил
на ръка към група, остава.
"""

from django.db import migrations

GROUPS = {
    # име на групата: [(част, модел, права)]
    "moderator": [
        ("directory", "business", ("view", "change")),
        ("directory", "businessphoto", ("view", "change")),
        ("directory", "city", ("view", "change")),
        ("accounts", "user", ("view",)),
    ],
    "billing": [
        ("plans", "plan", ("view",)),
        # Таблицата „план × част“ се вижда в страницата на плана.
        ("plans", "planfeature", ("view",)),
        ("plans", "feature", ("view",)),
        ("plans", "entitlement", ("add", "change", "view")),
        ("weddings", "wedding", ("view",)),
        ("directory", "business", ("view",)),
    ],
}


def add_groups(apps, schema_editor):
    Group = apps.get_model("auth", "Group")
    Permission = apps.get_model("auth", "Permission")
    ContentType = apps.get_model("contenttypes", "ContentType")
    for name, rights in GROUPS.items():
        group, _created = Group.objects.get_or_create(name=name)
        for app_label, model, actions in rights:
            # Django записва правата едва след края на всички миграции и на
            # нова база тях още ги няма. Затова липсващите се правят тук, със
            # същите имена; после Django ги намира готови и не ги повтаря.
            content_type, _created = ContentType.objects.get_or_create(
                app_label=app_label, model=model
            )
            verbose_name = apps.get_model(app_label, model)._meta.verbose_name_raw
            for action in actions:
                permission, _created = Permission.objects.get_or_create(
                    content_type=content_type,
                    codename=f"{action}_{model}",
                    defaults={"name": f"Can {action} {verbose_name}"},
                )
                group.permissions.add(permission)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0003_fill_account_kind"),
        ("auth", "0012_alter_user_first_name_max_length"),
        ("contenttypes", "0002_remove_content_type_name"),
        ("directory", "0002_seed_cities"),
        ("plans", "0002_seed_plans"),
        ("weddings", "0004_member_role_follows_preset"),
    ]

    operations = [migrations.RunPython(add_groups, migrations.RunPython.noop)]
