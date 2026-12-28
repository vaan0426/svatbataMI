"""Проба на миграцията directory 0008: модулът на диджея става „Музика“.

Базата се връща преди нея, пълни се както на живо (фирма, запитване и ред в
сметката от вид „music“, правило и изключвател, пипнати от екипа), после се
мести напред и пак назад.
"""

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase

BEFORE = [("directory", "0007_music_module_kinds")]
AFTER = [("directory", "0008_music_module")]
NEW_KINDS = ["orchestra", "singer", "singer_orchestra"]


class MusicModuleMigrationTests(TransactionTestCase):
    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        executor = MigrationExecutor(connection)
        # Моделите, както са в базата в този момент — всички части наведнъж.
        applied = list(executor.loader.applied_migrations)
        nodes = [node for node in applied if node in executor.loader.graph.nodes]
        return executor.loader.project_state(nodes).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def fill(self, apps):
        """Заварена база: по един ред на всяко място, където се пази вид фирма."""
        User = apps.get_model("accounts", "User")
        City = apps.get_model("directory", "City")
        Business = apps.get_model("directory", "Business")
        Wedding = apps.get_model("weddings", "Wedding")

        owner = User.objects.create(email="muzika@example.com")
        town, _ = City.objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        wedding = Wedding.objects.create(owner=owner, title="Наша")
        self.music = Business.objects.create(
            owner=owner, city=town, name="Ритъм", category="music", is_approved=True
        ).pk
        self.photo = Business.objects.create(
            owner=owner, city=town, name="Кадър", category="photo"
        ).pk
        self.inquiry = (
            apps.get_model("inquiries", "Inquiry")
            .objects.create(wedding=wedding, category="music", message="Търсим DJ.")
            .pk
        )
        self.line = (
            apps.get_model("budget", "BudgetLine")
            .objects.create(wedding=wedding, category="music", title="Музика")
            .pk
        )
        # Екипът е затворил вида и е изключил модула.
        self.rule = (
            apps.get_model("directory", "CategoryPolicy")
            .objects.update_or_create(
                category="music",
                defaults={
                    "is_open": False,
                    "withdrawal_right": "applies",
                    "approval_checklist": "Разрешение.",
                },
            )[0]
            .pk
        )
        apps.get_model("core", "Setting").objects.update_or_create(
            key="module_on_dj", defaults={"value_int": 0}
        )

    def kinds(self, apps) -> list[str]:
        """Видът на фирмата с музика, на запитването и на реда в сметката."""
        return [
            apps.get_model(app, model).objects.get(pk=pk).category
            for app, model, pk in (
                ("directory", "Business", self.music),
                ("inquiries", "Inquiry", self.inquiry),
                ("budget", "BudgetLine", self.line),
            )
        ]

    def assert_rule_kept(self, apps, category: str):
        rule = apps.get_model("directory", "CategoryPolicy").objects.get(category=category)
        self.assertEqual(
            (rule.pk, rule.is_open, rule.withdrawal_right, rule.approval_checklist),
            (self.rule, False, "applies", "Разрешение."),
        )

    def switches(self, apps) -> dict[str, int]:
        Setting = apps.get_model("core", "Setting")
        keys = ["module_on_dj", "module_on_muz"]
        return dict(Setting.objects.filter(key__in=keys).values_list("key", "value_int"))

    def test_existing_rows_move_to_the_new_names_and_back(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(BEFORE)
        self.fill(old)
        CategoryPolicy = old.get_model("directory", "CategoryPolicy")
        self.assertFalse(CategoryPolicy.objects.filter(category__in=NEW_KINDS).exists())

        new = self.migrate(AFTER)

        self.assertEqual(self.kinds(new), ["dj", "dj", "dj"])
        Business = new.get_model("directory", "Business")
        self.assertEqual(Business.objects.get(pk=self.photo).category, "photo")
        self.assert_rule_kept(new, "dj")
        rules = new.get_model("directory", "CategoryPolicy").objects
        self.assertFalse(rules.filter(category="music").exists())
        self.assertEqual(
            sorted(
                rules.filter(category__in=NEW_KINDS, is_open=True).values_list(
                    "category", flat=True
                )
            ),
            NEW_KINDS,
        )
        self.assertEqual(self.switches(new), {"module_on_muz": 0})
        # Фирма от нов вид, записана преди връщането назад.
        singer = Business.objects.create(
            owner_id=Business.objects.get(pk=self.music).owner_id,
            city_id=Business.objects.get(pk=self.music).city_id,
            name="Славей",
            category="singer",
        ).pk

        back = self.migrate(BEFORE)

        self.assertEqual(self.kinds(back), ["music", "music", "music"])
        self.assert_rule_kept(back, "music")
        rules = back.get_model("directory", "CategoryPolicy").objects
        self.assertFalse(rules.filter(category__in=["dj", *NEW_KINDS]).exists())
        self.assertEqual(self.switches(back), {"module_on_dj": 0})
        # Певецът не се преправя на нещо друго и не се губи.
        Business = back.get_model("directory", "Business")
        self.assertEqual(Business.objects.get(pk=singer).category, "singer")
