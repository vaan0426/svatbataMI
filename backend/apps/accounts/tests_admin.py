"""Проби за профилите и групите на екипа в таблото: никой не вдига сам правата си."""

import importlib

from django.apps import apps as django_apps
from django.contrib.admin.utils import flatten_fieldsets
from django.contrib.auth.management import _get_builtin_permissions
from django.contrib.auth.models import Group, Permission
from django.test import TestCase

from .admin import RIGHTS_FIELDS
from .models import User
from .testing import make_staff, make_user

PASSWORD = "Dobra-parola-2026"
NEW_PASSWORD = "Oshte-po-dobra-2027"

staff_groups = importlib.import_module("apps.accounts.migrations.0004_staff_groups")


def rights_of(group_name: str) -> set[str]:
    group = Group.objects.get(name=group_name)
    return {
        f"{app_label}.{codename}"
        for app_label, codename in group.permissions.values_list(
            "content_type__app_label", "codename"
        )
    }


def profile_form(user, **changes) -> dict:
    """Страницата на един профил, както я праща човек от екипа, без нищо сменено."""
    data = {
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "phone": user.phone,
        "country": user.country,
        "language": user.language,
        "is_active": "on",
        "email_verified_at_0": "",
        "email_verified_at_1": "",
        "last_login_0": "",
        "last_login_1": "",
        "date_joined_0": user.date_joined.strftime("%Y-%m-%d"),
        "date_joined_1": user.date_joined.strftime("%H:%M:%S"),
    }
    return data | changes


class StaffGroupsTests(TestCase):
    """Двете групи на екипа идват с базата и дават точно уговореното."""

    MODERATOR = {
        "directory.view_business",
        "directory.change_business",
        "directory.view_businessphoto",
        "directory.change_businessphoto",
        "directory.view_city",
        "directory.change_city",
        "accounts.view_user",
        "core.view_report",
        "core.change_report",
    }
    BILLING = {
        "plans.view_plan",
        "plans.view_planfeature",
        "plans.view_feature",
        "plans.add_entitlement",
        "plans.change_entitlement",
        "plans.view_entitlement",
        "weddings.view_wedding",
        "directory.view_business",
    }

    def test_moderator_group_has_exactly_the_agreed_rights(self):
        self.assertEqual(rights_of("moderator"), self.MODERATOR)

    def test_billing_group_has_exactly_the_agreed_rights(self):
        self.assertEqual(rights_of("billing"), self.BILLING)

    def test_no_group_may_delete_anything_or_touch_private_data(self):
        for name in ("moderator", "billing"):
            for right in rights_of(name):
                with self.subTest(group=name, right=right):
                    app_label, codename = right.split(".")
                    self.assertFalse(codename.startswith("delete_"))
                    self.assertNotIn(app_label, {"guests", "inquiries", "budget", "auth"})
                    # От core екипът пипа само сигналите — не числата и дневниците.
                    if app_label == "core":
                        self.assertEqual((name, codename.split("_")[1]), ("moderator", "report"))

    def test_there_are_only_these_two_groups(self):
        names = set(Group.objects.values_list("name", flat=True))
        self.assertEqual(names, {"moderator", "billing"})

    def test_migration_can_run_again_and_keeps_what_was_added_by_hand(self):
        extra = Permission.objects.get(
            content_type__app_label="directory", codename="view_servicepackage"
        )
        Group.objects.get(name="moderator").permissions.add(extra)
        permissions = Permission.objects.count()

        staff_groups.add_groups(django_apps, None)
        staff_groups.add_groups(django_apps, None)

        self.assertEqual(Group.objects.count(), 2)
        self.assertEqual(Permission.objects.count(), permissions)
        self.assertEqual(rights_of("moderator"), self.MODERATOR | {"directory.view_servicepackage"})
        self.assertEqual(rights_of("billing"), self.BILLING)

    def test_migration_fills_a_group_that_lost_its_rights(self):
        Group.objects.get(name="billing").permissions.clear()
        staff_groups.add_groups(django_apps, None)
        self.assertEqual(rights_of("billing"), self.BILLING)

    def test_rights_made_by_the_migration_are_the_ones_django_itself_makes(self):
        # Миграцията прави липсващите права сама; имената им са като на Django,
        # за да не се появи второ право за същото нещо.
        for rights in staff_groups.GROUPS.values():
            for app_label, model_name, actions in rights:
                model = django_apps.get_model(app_label, model_name)
                expected = dict(_get_builtin_permissions(model._meta))
                for action in actions:
                    with self.subTest(model=model_name, action=action):
                        stored = Permission.objects.get(
                            content_type__app_label=app_label, codename=f"{action}_{model_name}"
                        )
                        self.assertEqual(stored.name, expected[stored.codename])


class TeamRightsAdminTests(TestCase):
    """Полетата за права вижда и сменя само главният администратор."""

    # Всичко, с което човек би си дал права, пратено наведнъж.
    GRAB = {"is_superuser": "on", "is_staff": "on", "role": "admin", "account_kind": "business"}

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        cls.moderator = make_staff("moderator@example.com", "moderator")
        # Човек от екипа, на когото главният администратор е дал и правото да
        # добавя, променя и трие профили.
        cls.editor = make_staff("redaktor@example.com", "moderator")
        cls.editor.user_permissions.set(
            Permission.objects.filter(
                content_type__app_label="accounts",
                codename__in=["add_user", "change_user", "delete_user"],
            )
        )
        cls.colleague = make_staff("kolega@example.com", "billing", password=PASSWORD)
        cls.customer = make_user("maria@example.com", password=PASSWORD)
        cls.grab = cls.GRAB | {
            "groups": [Group.objects.get(name="billing").pk],
            "user_permissions": list(Permission.objects.values_list("pk", flat=True)[:5]),
        }

    def page(self, user):
        return f"/admin/accounts/user/{user.pk}/change/"

    def assertNoMoreRights(self, user, groups, permissions=0):
        user = User.objects.get(pk=user.pk)
        self.assertFalse(user.is_superuser)
        self.assertEqual(set(user.groups.values_list("name", flat=True)), set(groups))
        self.assertEqual(user.user_permissions.count(), permissions)
        self.assertEqual((user.role, user.account_kind), ("couple", "personal"))
        return user

    # --- Група „moderator“: само гледа профилите ---

    def test_moderator_looks_at_profiles_without_the_rights_fields(self):
        self.client.force_login(self.moderator)
        self.assertEqual(self.client.get("/admin/accounts/user/").status_code, 200)
        for user in (self.customer, self.moderator, self.boss):
            with self.subTest(user=user.email):
                response = self.client.get(self.page(user))
                self.assertEqual(response.status_code, 200)
                shown = set(flatten_fieldsets(response.context["adminform"].fieldsets))
                self.assertEqual(shown & RIGHTS_FIELDS, set())
                self.assertIn("email", shown)
                # Само за четене: нито едно поле за писане.
                self.assertNotContains(response, 'name="email"')
                self.assertNotContains(response, 'name="_save"')

    def test_moderator_does_not_see_passwords(self):
        self.client.force_login(self.moderator)
        response = self.client.get(self.page(self.customer))
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("password", flatten_fieldsets(response.context["adminform"].fieldsets))
        # Няма и следа от записа на паролата: нито цял, нито началото на отпечатъка му.
        stored = User.objects.get(pk=self.customer.pk).password
        fingerprint = stored.rsplit("$", 1)[-1]
        self.assertTrue(fingerprint)
        self.assertNotContains(response, stored)
        self.assertNotContains(response, fingerprint[:6])
        self.assertNotContains(response, "../password/")

    def test_moderator_cannot_make_themselves_superuser(self):
        self.client.force_login(self.moderator)
        response = self.client.post(
            self.page(self.moderator), profile_form(self.moderator, **self.grab)
        )
        self.assertEqual(response.status_code, 403)
        self.assertNoMoreRights(self.moderator, groups={"moderator"})

    def test_moderator_cannot_change_add_or_delete_a_profile(self):
        self.client.force_login(self.moderator)
        changed = self.client.post(
            self.page(self.customer), profile_form(self.customer, first_name="Друго")
        )
        self.assertEqual(changed.status_code, 403)
        password = self.client.post(
            f"/admin/accounts/user/{self.customer.pk}/password/",
            {"password1": NEW_PASSWORD, "password2": NEW_PASSWORD, "usable_password": "true"},
        )
        self.assertEqual(password.status_code, 403)
        self.assertEqual(self.client.get("/admin/accounts/user/add/").status_code, 403)
        deleted = self.client.post(
            f"/admin/accounts/user/{self.customer.pk}/delete/", {"post": "yes"}
        )
        self.assertEqual(deleted.status_code, 403)
        customer = User.objects.get(pk=self.customer.pk)
        self.assertEqual(customer.first_name, "")
        self.assertTrue(customer.check_password(PASSWORD))

    # --- Човек от екипа с право да променя профили ---

    def test_rights_fields_are_not_in_the_form_of_a_team_member(self):
        self.client.force_login(self.editor)
        for user in (self.editor, self.customer):
            with self.subTest(user=user.email):
                response = self.client.get(self.page(user))
                self.assertEqual(response.status_code, 200)
                self.assertContains(response, 'name="first_name"')
                for name in (*sorted(RIGHTS_FIELDS), "is_staff"):
                    self.assertNotContains(response, f'name="{name}"')
                shown = set(flatten_fieldsets(response.context["adminform"].fieldsets))
                self.assertEqual(shown & RIGHTS_FIELDS, set())

    def test_rights_columns_and_filters_are_not_in_the_list_of_a_team_member(self):
        self.client.force_login(self.editor)
        listed = self.client.get("/admin/accounts/user/").context["cl"]
        self.assertEqual({*listed.list_display, *listed.list_filter} & RIGHTS_FIELDS, set())
        self.assertIn("email", listed.list_display)

    def test_list_cannot_be_sifted_by_a_hidden_field_through_the_address(self):
        # Отсяването също е гледане: така би се разбрало кой какви права има.
        hidden = (
            {"is_superuser__exact": "1"},
            {"role__exact": "admin"},
            {"account_kind__exact": "business"},
            {"groups__id__exact": "1"},
            {"user_permissions__isnull": "False"},
        )
        for who in (self.moderator, self.editor):
            self.client.force_login(who)
            for lookup in hidden:
                with self.subTest(who=who.email, lookup=lookup):
                    response = self.client.get("/admin/accounts/user/", lookup)
                    self.assertEqual(response.status_code, 400)
            shown = self.client.get("/admin/accounts/user/", {"is_active__exact": "1"})
            self.assertEqual(shown.status_code, 200)

        self.client.force_login(self.boss)
        for lookup in hidden[:3]:
            with self.subTest(who="main administrator", lookup=lookup):
                self.assertEqual(self.client.get("/admin/accounts/user/", lookup).status_code, 200)

    def test_nobody_sifts_the_list_by_password(self):
        for who in (self.moderator, self.editor, self.boss):
            self.client.force_login(who)
            with self.subTest(who=who.email):
                response = self.client.get("/admin/accounts/user/", {"password__startswith": "md5"})
                self.assertEqual(response.status_code, 400)

    def test_team_member_cannot_raise_their_own_rights(self):
        self.client.force_login(self.editor)
        response = self.client.post(
            self.page(self.editor), profile_form(self.editor, first_name="Нов", **self.grab)
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        editor = self.assertNoMoreRights(self.editor, groups={"moderator"}, permissions=3)
        # Останалото от формата е записано: отказани са само правата.
        self.assertEqual(editor.first_name, "Нов")

    def test_team_member_cannot_raise_the_rights_of_someone_else(self):
        self.client.force_login(self.editor)
        response = self.client.post(
            self.page(self.customer), profile_form(self.customer, first_name="Мария", **self.grab)
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        customer = self.assertNoMoreRights(self.customer, groups=set())
        self.assertFalse(customer.is_staff)
        self.assertEqual(customer.first_name, "Мария")

    def test_team_member_cannot_touch_a_colleague_or_the_main_administrator(self):
        self.client.force_login(self.editor)
        for user in (self.boss, self.colleague):
            with self.subTest(user=user.email):
                # Вижда профила, но не го променя.
                opened = self.client.get(self.page(user))
                self.assertEqual(opened.status_code, 200)
                self.assertNotContains(opened, 'name="email"')
                changed = self.client.post(
                    self.page(user), profile_form(user, email="moy@example.com")
                )
                self.assertEqual(changed.status_code, 403)
                # Смяната на чужда парола би била път към чуждите права.
                password = self.client.post(
                    f"/admin/accounts/user/{user.pk}/password/",
                    {
                        "password1": NEW_PASSWORD,
                        "password2": NEW_PASSWORD,
                        "usable_password": "true",
                    },
                )
                self.assertEqual(password.status_code, 403)
                deleted = self.client.post(
                    f"/admin/accounts/user/{user.pk}/delete/", {"post": "yes"}
                )
                self.assertEqual(deleted.status_code, 403)
                stored = User.objects.get(pk=user.pk)
                self.assertEqual(stored.email, user.email)
                self.assertTrue(stored.check_password(PASSWORD))

    def test_team_member_cannot_delete_a_colleague_through_the_list_either(self):
        self.client.force_login(self.editor)
        chosen = {
            "action": "delete_selected",
            "_selected_action": [self.boss.pk, self.colleague.pk],
            "post": "yes",
        }
        response = self.client.post("/admin/accounts/user/", chosen)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(User.objects.filter(pk__in=chosen["_selected_action"]).count(), 2)

    def test_profile_added_by_a_team_member_gets_no_rights(self):
        self.client.force_login(self.editor)
        blank = self.client.get("/admin/accounts/user/add/")
        self.assertEqual(blank.status_code, 200)
        for name in ("account_kind", "role", "is_staff", "is_superuser", "groups"):
            self.assertNotContains(blank, f'name="{name}"')
        response = self.client.post(
            "/admin/accounts/user/add/",
            {
                "email": "nov@example.com",
                "usable_password": "true",
                "password1": PASSWORD,
                "password2": PASSWORD,
                **self.grab,
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        added = self.assertNoMoreRights(User.objects.get(email="nov@example.com"), groups=set())
        self.assertFalse(added.is_staff)

    # --- Главният администратор ---

    def test_main_administrator_sees_and_changes_the_rights_fields(self):
        self.client.force_login(self.boss)
        response = self.client.get(self.page(self.customer))
        for name in (*sorted(RIGHTS_FIELDS), "is_staff"):
            self.assertContains(response, f'name="{name}"')
        listed = self.client.get("/admin/accounts/user/").context["cl"]
        self.assertIn("role", listed.list_display)
        self.assertIn("account_kind", listed.list_filter)

        moderators = Group.objects.get(name="moderator")
        response = self.client.post(
            self.page(self.customer),
            profile_form(
                self.customer,
                is_staff="on",
                groups=[moderators.pk],
                role="admin",
                account_kind="personal",
            ),
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        customer = User.objects.get(pk=self.customer.pk)
        self.assertTrue(customer.is_staff)
        self.assertEqual(list(customer.groups.all()), [moderators])
        self.assertEqual(customer.role, "admin")

    # --- Групите ---

    def test_groups_are_arranged_only_by_the_main_administrator(self):
        billing = Group.objects.get(name="billing")
        page = f"/admin/auth/group/{billing.pk}/change/"
        everything = list(Permission.objects.values_list("pk", flat=True))

        self.client.force_login(make_staff("vsichko@example.com", every_permission=True))
        self.assertEqual(self.client.get("/admin/auth/group/").status_code, 403)
        self.assertEqual(self.client.get(page).status_code, 403)
        changed = self.client.post(page, {"name": "billing", "permissions": everything})
        self.assertEqual(changed.status_code, 403)
        added = self.client.post(
            "/admin/auth/group/add/", {"name": "moya", "permissions": everything}
        )
        self.assertEqual(added.status_code, 403)
        self.assertEqual(rights_of("billing"), StaffGroupsTests.BILLING)
        self.assertFalse(Group.objects.filter(name="moya").exists())

        self.client.force_login(self.boss)
        self.assertEqual(self.client.get("/admin/auth/group/").status_code, 200)
        self.assertEqual(self.client.get(page).status_code, 200)
