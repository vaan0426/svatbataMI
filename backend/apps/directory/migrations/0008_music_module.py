"""Модулът на диджея става модул „Музика“ (DJ -> MUZ) — прехвърля записаното.

Напред:
- видът „music“ става „dj“ навсякъде, където се пази вид фирма;
- правилото за „music“ става правило за „dj“ (отворен ли е и останалото се
  запазват), а трите нови вида получават отворени правила;
- изключвателят на модула „module_on_dj“ става „module_on_muz“ със същото число.

Назад: правилото и изключвателят си връщат старите имена, а „dj“ става пак
„music“. Фирмите от трите нови вида не се преправят на други: правилата им се
махат и по стария код те са от затворен вид — не се виждат, но нищо не се губи.
"""

from django.db import migrations

# Където се пази вид фирма.
STORED_KINDS = [("directory", "Business"), ("inquiries", "Inquiry"), ("budget", "BudgetLine")]
NEW_KINDS = ("singer", "orchestra", "singer_orchestra")

OLD_SWITCH = "module_on_dj"
NEW_SWITCH = "module_on_muz"


def switch_description(code: str, firms: str) -> str:
    """Обяснението на изключвателя, както го пише core 0008."""
    return (
        f"1 = the firms of module {code} are shown to couples ({firms}); 0 = all of them "
        "are hidden. Changed on its own page, with a written reason."
    )


OLD_DESCRIPTION = switch_description("DJ", "DJs and hosts")
NEW_DESCRIPTION = switch_description("MUZ", "DJs, singers, orchestras and hosts")


def rename_kind(apps, old: str, new: str) -> None:
    for app_label, model_name in STORED_KINDS:
        apps.get_model(app_label, model_name).objects.filter(category=old).update(category=new)
    rules = apps.get_model("directory", "CategoryPolicy").objects
    if rules.filter(category=old).exists():
        # Правило с новото име няма откъде да дойде; ако все пак има, отстъпва
        # на стария ред — решението на екипа е в него.
        rules.filter(category=new).delete()
        rules.filter(category=old).update(category=new)


def rename_switch(apps, old: str, new: str, old_text: str, new_text: str) -> None:
    Setting = apps.get_model("core", "Setting")
    switch = Setting.objects.filter(key=old).first()
    # Липсващ ред значи включен модул: няма какво да се пренася.
    if switch is None:
        return
    Setting.objects.filter(key=new).delete()
    switch.key = new
    # Обяснение, което екипът е сменил, не се пипа.
    if switch.description == old_text:
        switch.description = new_text
    switch.save(update_fields=["key", "description"])


def forward(apps, schema_editor):
    rename_kind(apps, "music", "dj")
    CategoryPolicy = apps.get_model("directory", "CategoryPolicy")
    for category in NEW_KINDS:
        CategoryPolicy.objects.get_or_create(category=category, defaults={"is_open": True})
    rename_switch(apps, OLD_SWITCH, NEW_SWITCH, OLD_DESCRIPTION, NEW_DESCRIPTION)


def backward(apps, schema_editor):
    rename_switch(apps, NEW_SWITCH, OLD_SWITCH, NEW_DESCRIPTION, OLD_DESCRIPTION)
    apps.get_model("directory", "CategoryPolicy").objects.filter(category__in=NEW_KINDS).delete()
    rename_kind(apps, "dj", "music")


class Migration(migrations.Migration):
    dependencies = [
        ("directory", "0007_music_module_kinds"),
        ("inquiries", "0003_music_module_kinds"),
        ("budget", "0003_music_module_kinds"),
        ("core", "0008_seed_module_switches"),
    ]

    operations = [migrations.RunPython(forward, backward)]
