"""Пазенето на поканите към другия от двойката: базата, настройките и таблото."""

from datetime import timedelta

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.testing import make_staff, make_user
from apps.core.models import Setting

from .models import MemberPreset, PartnerInvitation, Wedding, WeddingMember


def invitation(wedding, **fields):
    fields = {
        "email": "drug@example.com",
        "nonce": f"{PartnerInvitation.objects.count():032x}",
        "expires_at": timezone.now() + timedelta(days=14),
        **fields,
    }
    return PartnerInvitation.objects.create(wedding=wedding, **fields)


class ConstraintTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("maria@example.com")
        cls.wedding = Wedding.objects.create(owner=cls.owner, title="Наша")

    def test_a_wedding_has_one_partner(self):
        WeddingMember.objects.create(
            wedding=self.wedding, user=make_user("ivan@example.com"), preset=MemberPreset.PARTNER
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            WeddingMember.objects.create(
                wedding=self.wedding, user=make_user("nov@example.com"), preset="partner"
            )
        # Помощниците не са ограничени от това правило.
        for email in ("kum@example.com", "kuma@example.com"):
            WeddingMember.objects.create(wedding=self.wedding, user=make_user(email), preset="kum")

    def test_a_wedding_has_one_waiting_invitation(self):
        first = invitation(self.wedding)
        with self.assertRaises(IntegrityError), transaction.atomic():
            invitation(self.wedding, email="treti@example.com")
        first.state = "withdrawn"
        first.save()
        invitation(self.wedding)
        self.assertEqual(str(first), f"#{first.pk}")

    def test_the_numbers_are_settings(self):
        self.assertEqual(Setting.objects.get(key="partner_invitation_days").value_int, 14)
        self.assertEqual(Setting.objects.get(key="partner_invitations_per_day").value_int, 3)


class AdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="ekip@example.com")
        cls.wedding = Wedding.objects.create(owner=make_user("maria@example.com"), title="Наша")
        cls.row = invitation(cls.wedding, nonce="abcdef0123456789abcdef0123456789")

    def test_only_the_superuser_sees_the_invitations(self):
        self.client.force_login(make_staff("mod@example.com", every_permission=True))
        for url in (
            reverse("admin:weddings_partnerinvitation_changelist"),
            reverse("admin:weddings_partnerinvitation_change", args=[self.row.pk]),
        ):
            self.assertEqual(self.client.get(url).status_code, 403, url)

    def test_the_link_is_not_shown_and_cannot_be_asked_for(self):
        self.client.force_login(self.boss)
        for url in (
            reverse("admin:weddings_partnerinvitation_changelist"),
            reverse("admin:weddings_partnerinvitation_change", args=[self.row.pk]),
        ):
            page = self.client.get(url)
            self.assertContains(page, "drug@example.com")
            self.assertNotContains(page, self.row.nonce)
            self.assertNotContains(page, "zaedno/")
        listing = reverse("admin:weddings_partnerinvitation_changelist")
        for lookup in ("nonce", "nonce__startswith"):
            self.assertEqual(self.client.get(f"{listing}?{lookup}=abc").status_code, 400, lookup)
        add = reverse("admin:weddings_partnerinvitation_add")
        self.assertEqual(self.client.get(add).status_code, 403)


class MigrationTests(TransactionTestCase):
    """Заварените сватби и хората с достъп остават; настройките се появяват."""

    BEFORE = [("weddings", "0014_seed_wedding_date_choices_max")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_a_wedding_with_a_partner_passes(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        users = old.get_model("accounts", "User").objects
        wedding = old.get_model("weddings", "Wedding").objects.create(
            owner=users.create(email="maria@example.com"), title="Стара"
        )
        old.get_model("weddings", "WeddingMember").objects.create(
            wedding=wedding,
            user=users.create(email="ivan@example.com"),
            role="partner",
            preset="partner",
        )

        self.to_latest()

        self.assertEqual(WeddingMember.objects.get().preset, "partner")
        self.assertFalse(PartnerInvitation.objects.exists())
        keys = ("partner_invitation_days", "partner_invitations_per_day")
        self.assertEqual(Setting.objects.filter(key__in=keys).count(), 2)
