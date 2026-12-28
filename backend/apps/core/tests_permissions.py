"""Проби за проверките на достъпа: apps/core/permissions.py и apps/core/viewsets.py.

Истинските адреси за гости, задачи, покани и за страницата на фирмата идват в
следващи стъпки. Затова тук има няколко малки адреса само за пробите. Те
наследяват същите основи и показват какво пускат и какво спират.
"""

from datetime import timedelta
from decimal import Decimal

from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings
from django.urls import path
from django.utils import timezone
from rest_framework import generics, mixins, serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.test import APITestCase
from rest_framework.views import APIView

from apps.accounts.models import Role, User
from apps.accounts.testing import make_user
from apps.directory.models import Business, ServiceCategory, ServicePackage
from apps.directory.testing import make_business
from apps.plans.models import EntitlementStatus
from apps.plans.testing import switch_on
from apps.weddings.models import MemberPreset, Side, Task, Wedding, WeddingMember
from apps.weddings.rights import Section

from .permissions import IsBusinessManager, IsVerifiedEmail, IsWeddingMember
from .viewsets import BusinessScopedViewSet, WeddingScopedViewSet

# --- Адреси само за пробите -------------------------------------------------


class WeddingProbe(WeddingScopedViewSet):
    """Празен адрес в сватба: до него стига само който е минал проверките."""

    def list(self, request, **kwargs):
        return Response(
            {
                "wedding": self.wedding.pk,
                "my_role": self.rights.my_role,
                "guest_side": self.rights.guest_side,
            }
        )

    def create(self, request, **kwargs):
        return Response({"saved": True}, status=201)


class OpenWeddingProbe(WeddingProbe):
    """Наследник, който е написал свой permission_classes и е „отворил“ адреса."""

    section = Section.TASKS
    permission_classes = [AllowAny]


class TaskSerializer(serializers.ModelSerializer):
    class Meta:
        model = Task
        fields = ["id", "title", "status", "wedding"]
        # Сватбата нарочно може да се прати в заявката: основата не бива да я слуша.
        extra_kwargs = {"wedding": {"required": False}}


class TaskViewSet(
    WeddingScopedViewSet,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    queryset = Task.objects.all()
    serializer_class = TaskSerializer
    pagination_class = None
    section = Section.TASKS


class LeakyTaskViewSet(TaskViewSet):
    """Наследник, който е пренаписал списъка и е забравил да отсее по сватбата."""

    def get_queryset(self):
        return Task.objects.all()


class PlainTaskView(generics.RetrieveUpdateAPIView):
    """Обикновен адрес извън основата: правото се проверява за самия обект."""

    queryset = Task.objects.all()
    serializer_class = TaskSerializer
    permission_classes = [IsWeddingMember]
    section = Section.TASKS


class BusinessProbe(BusinessScopedViewSet):
    """Празен адрес във фирма: до него стига само който я управлява."""

    def list(self, request, **kwargs):
        return Response({"business": self.business.pk})

    def create(self, request, **kwargs):
        return Response({"saved": True}, status=201)


class PackageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServicePackage
        fields = ["id", "name", "price", "business"]
        extra_kwargs = {"business": {"required": False}}


class PackageViewSet(
    BusinessScopedViewSet,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
):
    queryset = ServicePackage.objects.all()
    serializer_class = PackageSerializer
    pagination_class = None


class BusinessNameSerializer(serializers.ModelSerializer):
    class Meta:
        model = Business
        fields = ["id", "name"]


class BusinessPageView(generics.RetrieveUpdateAPIView):
    """Обикновен адрес извън основата: фирмата се намира по номер, правото е за обекта."""

    queryset = Business.objects.all()
    serializer_class = BusinessNameSerializer
    permission_classes = [IsBusinessManager]


class VerifiedProbe(APIView):
    """Адрес, който пази само проверката „потвърден имейл“."""

    permission_classes = [IsVerifiedEmail]

    def get(self, request):
        return Response({"seen": True})

    def post(self, request):
        return Response({"saved": True}, status=201)

    put = patch = delete = post


PROBE = {"get": "list", "post": "create"}
DETAIL = {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}

urlpatterns = [
    *[
        path(
            f"t/weddings/<int:wedding_pk>/sections/{section.value}/",
            WeddingProbe.as_view(PROBE, section=section),
        )
        for section in Section
    ],
    path(
        "t/weddings/<int:wedding_pk>/sections/unknown/",
        WeddingProbe.as_view(PROBE, section="no_such_section"),
    ),
    path("t/weddings/<int:wedding_pk>/no-section/", WeddingProbe.as_view(PROBE)),
    path("t/weddings/<int:wedding_pk>/open/", OpenWeddingProbe.as_view(PROBE)),
    path(
        "t/weddings/<int:wedding_pk>/paid-budget/",
        WeddingProbe.as_view(PROBE, section=Section.BUDGET, feature="budget_detailed"),
    ),
    path(
        "t/weddings/<int:wedding_pk>/guest-details/",
        WeddingProbe.as_view(PROBE, section=Section.GUESTS, feature="guest_details"),
    ),
    path("t/weddings/<int:wedding_pk>/tasks/", TaskViewSet.as_view(PROBE)),
    path("t/weddings/<int:wedding_pk>/tasks/<int:pk>/", TaskViewSet.as_view(DETAIL)),
    path("t/weddings/<int:wedding_pk>/leaky-tasks/<int:pk>/", LeakyTaskViewSet.as_view(DETAIL)),
    path("t/tasks/<int:pk>/", PlainTaskView.as_view()),
    path("t/businesses/<int:business_pk>/", BusinessProbe.as_view(PROBE)),
    path(
        "t/businesses/<int:business_pk>/clients/",
        BusinessProbe.as_view(PROBE, feature="client_manager"),
    ),
    path("t/businesses/<int:business_pk>/packages/", PackageViewSet.as_view(PROBE)),
    path("t/businesses/<int:business_pk>/packages/<int:pk>/", PackageViewSet.as_view(DETAIL)),
    path("t/business-page/<int:pk>/", BusinessPageView.as_view()),
    path("t/verified/", VerifiedProbe.as_view()),
]

MISSING = 999999

# Какво трябва да пуска всеки набор през адресите: "rw" — гледа и променя,
# "r" — само гледа, "" — нищо. Написано на ръка, отделно от таблицата в кода.
ALLOWED = {
    MemberPreset.PARTNER: dict.fromkeys(Section, "rw"),
    MemberPreset.KUM: {
        Section.PROFILE: "r",
        Section.BUDGET: "",
        Section.GUESTS: "rw",
        Section.SEATING: "rw",
        Section.INVITATIONS: "rw",
        Section.TASKS: "rw",
        Section.INQUIRIES: "",
    },
    MemberPreset.PARENT: {
        Section.PROFILE: "r",
        Section.BUDGET: "",
        Section.GUESTS: "rw",
        Section.SEATING: "",
        Section.INVITATIONS: "",
        Section.TASKS: "r",
        Section.INQUIRIES: "",
    },
    MemberPreset.VIEWER: {
        Section.PROFILE: "r",
        Section.BUDGET: "",
        Section.GUESTS: "",
        Section.SEATING: "",
        Section.INVITATIONS: "",
        Section.TASKS: "r",
        Section.INQUIRIES: "",
    },
}


@override_settings(ROOT_URLCONF="apps.core.tests_permissions")
class ScopedTestCase(APITestCase):
    """Обща основа: сватба в ресторант, нейният собственик, поканен в нея, чужд
    човек, човек от екипа и собственикът на ресторанта."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="maria@example.com")
        cls.invited = User.objects.create_user(email="drug@example.com")
        cls.stranger = User.objects.create_user(email="chuzhd@example.com")
        cls.staff = User.objects.create_superuser(email="ekip@example.com")
        cls.venue_owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.venue = make_business(cls.venue_owner, "Ресторант")
        cls.wedding = Wedding.objects.create(owner=cls.owner, title="Наша", venue=cls.venue)

    def invite(self, preset, **member):
        """Кани „поканения“ с този набор и влиза от негово име."""
        if preset == MemberPreset.PARENT:
            member.setdefault("side", Side.BRIDE)
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.invited, preset=preset, **member
        )
        self.client.force_authenticate(self.invited)

    def section_url(self, section, wedding_id=None):
        return f"/t/weddings/{wedding_id or self.wedding.pk}/sections/{Section(section).value}/"

    def wedding_url(self, tail, wedding_id=None):
        return f"/t/weddings/{wedding_id or self.wedding.pk}/{tail}"

    def assert_section_denied(self, response):
        """403 заради раздела — обикновен отказ, не „купи пакета“."""
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["detail"], str(IsWeddingMember.message))
        self.assertNotIn("code", response.data)

    def assert_feature_locked(self, response, feature, mode):
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], "feature_locked")
        self.assertEqual(response.data["feature"], feature)
        self.assertEqual(response.data["mode"], mode)
        self.assertIn("detail", response.data)


class WeddingSectionTests(ScopedTestCase):
    """Първите две проверки: 404 за чуждия, 403 за затворения раздел."""

    def assert_preset_through_the_addresses(self, preset):
        self.invite(preset)
        for section, allowed in ALLOWED[preset].items():
            url = self.section_url(section)
            with self.subTest(section=section.value, method="GET"):
                response = self.client.get(url)
                if "r" in allowed:
                    self.assertEqual(response.status_code, 200)
                else:
                    self.assert_section_denied(response)
            with self.subTest(section=section.value, method="POST"):
                response = self.client.post(url, {}, format="json")
                if "w" in allowed:
                    self.assertEqual(response.status_code, 201)
                else:
                    self.assert_section_denied(response)

    def test_kum_through_the_addresses(self):
        self.assert_preset_through_the_addresses(MemberPreset.KUM)

    def test_parent_through_the_addresses(self):
        self.assert_preset_through_the_addresses(MemberPreset.PARENT)

    def test_viewer_through_the_addresses(self):
        self.assert_preset_through_the_addresses(MemberPreset.VIEWER)

    def test_partner_passes_everywhere(self):
        self.assert_preset_through_the_addresses(MemberPreset.PARTNER)

    def test_owner_passes_everywhere(self):
        self.client.force_authenticate(self.owner)
        for section in Section:
            with self.subTest(section=section.value):
                shown = self.client.get(self.section_url(section))
                self.assertEqual(shown.status_code, 200)
                self.assertEqual(shown.data["my_role"], "owner")
                self.assertEqual(shown.data["wedding"], self.wedding.pk)
                saved = self.client.post(self.section_url(section), {}, format="json")
                self.assertEqual(saved.status_code, 201)

    def test_every_other_way_of_changing_counts_as_a_change(self):
        # Адресът не познава PUT, PATCH и DELETE (405), но раздел, който е
        # само за гледане, отказва преди това — с 403.
        self.invite(MemberPreset.VIEWER)
        url = self.section_url(Section.TASKS)
        for method in ("put", "patch", "delete"):
            with self.subTest(method=method):
                self.assert_section_denied(getattr(self.client, method)(url, {}, format="json"))
        self.assertEqual(self.client.head(url).status_code, 200)
        self.assertEqual(self.client.options(url).status_code, 200)

    def test_stranger_gets_404_as_if_the_wedding_did_not_exist(self):
        self.client.force_authenticate(self.stranger)
        for section in Section:
            with self.subTest(section=section.value):
                missing = self.client.get(self.section_url(section, MISSING))
                self.assertEqual(missing.status_code, 404)
                hidden = self.client.get(self.section_url(section))
                self.assertEqual(hidden.status_code, 404)
                # Нищо в отговора не издава, че сватбата съществува.
                self.assertEqual(hidden.data, missing.data)
                changed = self.client.post(self.section_url(section), {}, format="json")
                self.assertEqual(changed.status_code, 404)
                self.assertEqual(changed.data, missing.data)

    def test_owning_the_venue_or_being_staff_opens_no_wedding(self):
        # Проверката за сватба не пита чия е фирмата, нито дали човекът е от екипа.
        for user in (self.venue_owner, self.staff):
            self.client.force_authenticate(user)
            for section in Section:
                with self.subTest(user=user.email, section=section.value):
                    self.assertEqual(self.client.get(self.section_url(section)).status_code, 404)

    def test_member_of_another_wedding_gets_404_here(self):
        elsewhere = Wedding.objects.create(owner=self.stranger, title="Друга")
        WeddingMember.objects.create(
            wedding=elsewhere, user=self.invited, preset=MemberPreset.PARTNER
        )
        self.client.force_authenticate(self.invited)
        self.assertEqual(
            self.client.get(self.section_url(Section.TASKS, elsewhere.pk)).status_code, 200
        )
        self.assertEqual(self.client.get(self.section_url(Section.TASKS)).status_code, 404)

    def test_visitor_without_login_gets_401(self):
        for wedding_id in (self.wedding.pk, MISSING):
            for section in Section:
                with self.subTest(wedding=wedding_id, section=section.value):
                    url = self.section_url(section, wedding_id)
                    self.assertEqual(self.client.get(url).status_code, 401)
                    self.assertEqual(self.client.post(url, {}, format="json").status_code, 401)

    def test_parent_side_reaches_the_view(self):
        self.invite(MemberPreset.PARENT, side=Side.GROOM)
        response = self.client.get(self.section_url(Section.GUESTS))
        self.assertEqual(
            response.data,
            {"wedding": self.wedding.pk, "my_role": "helper", "guest_side": "groom"},
        )

    def test_parent_without_a_clear_side_is_stopped_at_the_guests(self):
        self.invite(MemberPreset.PARENT, side="")
        self.assert_section_denied(self.client.get(self.section_url(Section.GUESTS)))
        self.assertEqual(self.client.get(self.section_url(Section.TASKS)).status_code, 200)

    def test_unknown_section_is_closed_for_everyone(self):
        self.client.force_authenticate(self.owner)
        self.assert_section_denied(self.client.get(self.wedding_url("sections/unknown/")))

    def test_address_without_a_section_is_a_mistake_in_the_code_not_an_open_door(self):
        self.client.force_authenticate(self.owner)
        with self.assertRaises(ImproperlyConfigured):
            self.client.get(self.wedding_url("no-section/"))
        # И тук чуждият научава само, че „няма такова“.
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get(self.wedding_url("no-section/")).status_code, 404)

    def test_own_permission_classes_cannot_switch_the_check_off(self):
        url = self.wedding_url("open/")
        self.assertEqual(self.client.get(url).status_code, 401)
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.invite(MemberPreset.VIEWER)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assert_section_denied(self.client.post(url, {}, format="json"))

    def test_the_checks_cost_one_or_two_queries(self):
        url = self.section_url(Section.TASKS)
        self.client.force_authenticate(self.owner)
        with self.assertNumQueries(1):  # сватбата
            self.client.get(url)
        self.invite(MemberPreset.KUM)
        with self.assertNumQueries(2):  # сватбата и наборът на поканения
            self.client.get(url)


class WeddingFeatureTests(ScopedTestCase):
    """Третата проверка: платената част."""

    PAID = "paid-budget/"  # раздел „сметка“, част budget_detailed — затворена в безплатния план
    TRIAL = "guest-details/"  # раздел „гости“, част guest_details — с проба в безплатния план

    def switch_on_package(self, wedding_in_days):
        today = timezone.localdate()
        self.wedding.date = today + timedelta(days=wedding_in_days)
        self.wedding.save()
        return switch_on(
            "wedding_package", wedding=self.wedding, starts_at=timezone.now() - timedelta(days=60)
        )

    def test_locked_feature_answers_403_feature_locked(self):
        self.client.force_authenticate(self.owner)
        url = self.wedding_url(self.PAID)
        self.assert_feature_locked(self.client.get(url), "budget_detailed", "off")
        written = self.client.post(url, {}, format="json")
        self.assert_feature_locked(written, "budget_detailed", "off")

    def test_paid_feature_opens_reading_and_writing(self):
        self.switch_on_package(wedding_in_days=30)
        self.client.force_authenticate(self.owner)
        url = self.wedding_url(self.PAID)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 201)

    def test_after_the_wedding_reading_stays_and_writing_is_feature_locked(self):
        self.switch_on_package(wedding_in_days=-5)
        self.client.force_authenticate(self.owner)
        url = self.wedding_url(self.PAID)
        self.assertEqual(self.client.get(url).status_code, 200)
        written = self.client.post(url, {}, format="json")
        self.assert_feature_locked(written, "budget_detailed", "read")

    def test_requested_but_unpaid_package_opens_nothing(self):
        self.wedding.date = timezone.localdate() + timedelta(days=30)
        self.wedding.save()
        switch_on("wedding_package", wedding=self.wedding, status=EntitlementStatus.REQUESTED)
        self.client.force_authenticate(self.owner)
        self.assert_feature_locked(
            self.client.get(self.wedding_url(self.PAID)), "budget_detailed", "off"
        )

    def test_package_of_another_wedding_opens_nothing_here(self):
        other = Wedding.objects.create(
            owner=self.owner, title="Друга", date=timezone.localdate() + timedelta(days=30)
        )
        switch_on("wedding_package", wedding=other)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(self.wedding_url(self.PAID, other.pk)).status_code, 200)
        self.assert_feature_locked(
            self.client.get(self.wedding_url(self.PAID)), "budget_detailed", "off"
        )

    def test_trial_part_of_the_free_plan_passes(self):
        self.client.force_authenticate(self.owner)
        url = self.wedding_url(self.TRIAL)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 201)

    def test_order_is_404_then_section_then_feature(self):
        url = self.wedding_url(self.PAID)
        # Чуждият не научава нищо — нито че сватбата я има, нито че частта е платена.
        self.client.force_authenticate(self.stranger)
        missing = self.client.get(self.wedding_url(self.PAID, MISSING))
        hidden = self.client.get(url)
        self.assertEqual((hidden.status_code, hidden.data), (404, missing.data))
        # Кумът няма право в сметката: спира го разделът, не плащането.
        self.invite(MemberPreset.KUM)
        self.assert_section_denied(self.client.get(url))
        self.assert_section_denied(self.client.post(url, {}, format="json"))

    def test_partner_with_the_right_is_stopped_only_by_the_feature(self):
        self.invite(MemberPreset.PARTNER)
        self.assert_feature_locked(
            self.client.get(self.wedding_url(self.PAID)), "budget_detailed", "off"
        )

    def test_paid_feature_does_not_widen_the_rights_of_a_helper(self):
        self.switch_on_package(wedding_in_days=30)
        self.invite(MemberPreset.VIEWER)
        self.assert_section_denied(self.client.get(self.wedding_url(self.PAID)))
        self.assert_section_denied(self.client.get(self.wedding_url(self.TRIAL)))


class WeddingScopedRowsTests(ScopedTestCase):
    """Редовете: списъкът е само от тази сватба, новият ред отива в нея."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.task = Task.objects.create(wedding=cls.wedding, title="Торта")
        # Втора сватба на същия човек — и до нея има достъп, но през друг адрес.
        cls.second = Wedding.objects.create(owner=cls.owner, title="Втора")
        cls.second_task = Task.objects.create(wedding=cls.second, title="Музика")

    def test_list_shows_only_the_rows_of_this_wedding(self):
        self.client.force_authenticate(self.owner)
        listed = self.client.get(self.wedding_url("tasks/"))
        self.assertEqual([row["title"] for row in listed.data], ["Торта"])
        other = self.client.get(self.wedding_url("tasks/", self.second.pk))
        self.assertEqual([row["title"] for row in other.data], ["Музика"])

    def test_row_of_another_wedding_is_404_through_this_address(self):
        self.client.force_authenticate(self.owner)
        url = self.wedding_url(f"tasks/{self.second_task.pk}/")
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {"status": "done"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.second_task.refresh_from_db()
        self.assertFalse(self.second_task.done)

    def test_new_row_goes_to_the_wedding_from_the_address(self):
        self.client.force_authenticate(self.owner)
        created = self.client.post(
            self.wedding_url("tasks/"),
            {"title": "Цветя", "wedding": self.second.pk},
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(Task.objects.get(pk=created.data["id"]).wedding, self.wedding)
        self.assertEqual(self.second.tasks.count(), 1)

    def test_changed_row_cannot_be_moved_to_another_wedding(self):
        self.client.force_authenticate(self.owner)
        changed = self.client.patch(
            self.wedding_url(f"tasks/{self.task.pk}/"),
            {"status": "done", "wedding": self.second.pk},
            format="json",
        )
        self.assertEqual(changed.status_code, 200, changed.data)
        self.task.refresh_from_db()
        self.assertEqual((self.task.wedding, self.task.done), (self.wedding, True))

    def test_base_must_come_before_the_drf_mixins(self):
        # Иначе записът би минал покрай закачането за сватбата.
        with self.assertRaises(ImproperlyConfigured):

            class CreateFirst(mixins.CreateModelMixin, WeddingScopedViewSet):
                pass

        with self.assertRaises(ImproperlyConfigured):

            class UpdateFirst(mixins.UpdateModelMixin, BusinessScopedViewSet):
                pass

        class ReadOnly(mixins.ListModelMixin, mixins.RetrieveModelMixin, WeddingScopedViewSet):
            pass

    def test_subclass_that_forgot_to_filter_still_answers_404(self):
        self.client.force_authenticate(self.owner)
        missing = self.client.get(self.wedding_url(f"leaky-tasks/{MISSING}/"))
        url = self.wedding_url(f"leaky-tasks/{self.second_task.pk}/")
        leaked = self.client.get(url)
        self.assertEqual((leaked.status_code, leaked.data), (404, missing.data))
        self.assertEqual(self.client.patch(url, {"status": "done"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertTrue(Task.objects.filter(pk=self.second_task.pk, status="todo").exists())
        # Своят ред през същия адрес се вижда.
        own = self.client.get(self.wedding_url(f"leaky-tasks/{self.task.pk}/"))
        self.assertEqual(own.status_code, 200)

    def test_viewer_reads_the_rows_but_cannot_add_change_or_delete(self):
        self.invite(MemberPreset.VIEWER)
        url = self.wedding_url(f"tasks/{self.task.pk}/")
        self.assertEqual(len(self.client.get(self.wedding_url("tasks/")).data), 1)
        self.assertEqual(self.client.get(url).data["title"], "Торта")
        added = self.client.post(self.wedding_url("tasks/"), {"title": "Още"}, format="json")
        self.assert_section_denied(added)
        self.assert_section_denied(self.client.patch(url, {"status": "done"}, format="json"))
        self.assert_section_denied(self.client.delete(url))
        rows = list(self.wedding.tasks.values_list("title", "status"))
        self.assertEqual(rows, [("Торта", "todo")])

    def test_kum_adds_changes_and_deletes_the_rows(self):
        self.invite(MemberPreset.KUM)
        url = self.wedding_url(f"tasks/{self.task.pk}/")
        added = self.client.post(self.wedding_url("tasks/"), {"title": "Още"}, format="json")
        self.assertEqual(added.status_code, 201)
        self.assertEqual(self.client.patch(url, {"status": "done"}, format="json").status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(list(self.wedding.tasks.values_list("title", flat=True)), ["Още"])

    def test_stranger_learns_nothing_about_the_rows(self):
        self.client.force_authenticate(self.stranger)
        missing = self.client.get(self.wedding_url(f"tasks/{MISSING}/", MISSING))
        for url in (self.wedding_url("tasks/"), self.wedding_url(f"tasks/{self.task.pk}/")):
            response = self.client.get(url)
            self.assertEqual((response.status_code, response.data), (404, missing.data))


class PlainWeddingObjectTests(ScopedTestCase):
    """IsWeddingMember извън основата: правото се проверява за обекта."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.task = Task.objects.create(wedding=cls.wedding, title="Торта")
        cls.url = f"/t/tasks/{cls.task.pk}/"

    def test_viewer_reads_but_does_not_change(self):
        self.invite(MemberPreset.VIEWER)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assert_section_denied(self.client.patch(self.url, {"status": "done"}, format="json"))

    def test_kum_changes(self):
        self.invite(MemberPreset.KUM)
        changed = self.client.patch(self.url, {"status": "done"}, format="json")
        self.assertEqual(changed.status_code, 200)
        self.task.refresh_from_db()
        self.assertTrue(self.task.done)

    def test_stranger_venue_owner_and_staff_are_refused(self):
        for user in (self.stranger, self.venue_owner, self.staff):
            with self.subTest(user=user.email):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get(self.url).status_code, 403)
                changed = self.client.patch(self.url, {"status": "done"}, format="json")
                self.assertEqual(changed.status_code, 403)
        self.task.refresh_from_db()
        self.assertFalse(self.task.done)

    def test_visitor_without_login_gets_401(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)


class BusinessScopedTests(ScopedTestCase):
    """Адресите вътре във фирма: само за хората, които я управляват."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.other_owner = User.objects.create_user(email="foto@example.com", role=Role.VENDOR)
        cls.other_business = make_business(cls.other_owner, "Фото студио", ServiceCategory.PHOTO)
        cls.package = ServicePackage.objects.create(
            business=cls.venue, name="Украса на залата", price=Decimal("300")
        )
        cls.other_package = ServicePackage.objects.create(
            business=cls.other_business, name="Фотограф — 8 часа", price=Decimal("900")
        )

    def business_url(self, tail="", business_id=None):
        return f"/t/businesses/{business_id or self.venue.pk}/{tail}"

    def assert_hidden(self, user):
        """404 — същият отговор като за фирма, която я няма."""
        self.client.force_authenticate(user)
        missing = self.client.get(self.business_url(business_id=MISSING))
        self.assertEqual(missing.status_code, 404)
        for tail in ("", "packages/", f"packages/{self.package.pk}/", "clients/"):
            with self.subTest(user=user.email, tail=tail):
                shown = self.client.get(self.business_url(tail))
                self.assertEqual((shown.status_code, shown.data), (404, missing.data))
        # И адрес, който сам не поглежда фирмата, не се стига.
        probed = self.client.post(self.business_url(), {}, format="json")
        self.assertEqual((probed.status_code, probed.data), (404, missing.data))
        changed = self.client.post(self.business_url("packages/"), {"name": "Мое", "price": "1"})
        self.assertEqual(changed.status_code, 404)
        removed = self.client.delete(self.business_url(f"packages/{self.package.pk}/"))
        self.assertEqual(removed.status_code, 404)
        self.assertEqual(self.venue.packages.count(), 1)

    def test_owner_manages_the_business(self):
        self.client.force_authenticate(self.venue_owner)
        shown = self.client.get(self.business_url())
        self.assertEqual((shown.status_code, shown.data), (200, {"business": self.venue.pk}))
        self.assertEqual(self.client.post(self.business_url(), {}, format="json").status_code, 201)

    def test_owner_manages_the_business_before_it_is_approved_too(self):
        waiting = make_business(self.venue_owner, "Нов ресторант", is_approved=False)
        self.client.force_authenticate(self.venue_owner)
        shown = self.client.get(self.business_url(business_id=waiting.pk))
        self.assertEqual(shown.status_code, 200)

    def test_couple_is_denied(self):
        self.assert_hidden(self.stranger)

    def test_another_business_owner_is_denied(self):
        self.assert_hidden(self.other_owner)

    def test_staff_is_denied(self):
        self.assert_hidden(self.staff)

    def test_people_of_a_wedding_in_the_venue_are_denied(self):
        # Проверката за фирма не пита кой е в сватбата — дори тя да е в тази зала.
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.invited, preset=MemberPreset.PARTNER
        )
        self.assert_hidden(self.owner)
        self.assert_hidden(self.invited)

    def test_visitor_without_login_gets_401(self):
        for business_id in (self.venue.pk, MISSING):
            url = self.business_url(business_id=business_id)
            self.assertEqual(self.client.get(url).status_code, 401)
            self.assertEqual(self.client.post(url, {}, format="json").status_code, 401)

    def test_list_shows_only_the_rows_of_this_business(self):
        self.client.force_authenticate(self.venue_owner)
        listed = self.client.get(self.business_url("packages/"))
        self.assertEqual([row["name"] for row in listed.data], ["Украса на залата"])

    def test_row_of_another_business_is_404_through_this_address(self):
        self.client.force_authenticate(self.venue_owner)
        url = self.business_url(f"packages/{self.other_package.pk}/")
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {"price": "1"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.other_package.refresh_from_db()
        self.assertEqual(self.other_package.price, Decimal("900"))

    def test_changed_row_cannot_be_moved_to_another_business(self):
        self.client.force_authenticate(self.venue_owner)
        changed = self.client.patch(
            self.business_url(f"packages/{self.package.pk}/"),
            {"price": "350.00", "business": self.other_business.pk},
            format="json",
        )
        self.assertEqual(changed.status_code, 200, changed.data)
        self.package.refresh_from_db()
        self.assertEqual((self.package.business, self.package.price), (self.venue, Decimal("350")))

    def test_new_row_goes_to_the_business_from_the_address(self):
        self.client.force_authenticate(self.venue_owner)
        created = self.client.post(
            self.business_url("packages/"),
            {"name": "Торта", "price": "150.00", "business": self.other_business.pk},
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(ServicePackage.objects.get(pk=created.data["id"]).business, self.venue)
        self.assertEqual(self.other_business.packages.count(), 1)

    # --- Платената част на фирмата ---

    def test_locked_feature_answers_403_feature_locked(self):
        self.client.force_authenticate(self.venue_owner)
        url = self.business_url("clients/")
        self.assert_feature_locked(self.client.get(url), "client_manager", "off")
        written = self.client.post(url, {}, format="json")
        self.assert_feature_locked(written, "client_manager", "off")

    def test_paid_feature_opens_reading_and_writing(self):
        switch_on("business_workplace", business=self.venue)
        self.client.force_authenticate(self.venue_owner)
        url = self.business_url("clients/")
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 201)

    def test_ended_paid_feature_keeps_reading_and_refuses_writing(self):
        switch_on("business_workplace", business=self.venue, status=EntitlementStatus.ENDED)
        self.client.force_authenticate(self.venue_owner)
        url = self.business_url("clients/")
        self.assertEqual(self.client.get(url).status_code, 200)
        written = self.client.post(url, {}, format="json")
        self.assert_feature_locked(written, "client_manager", "read")

    def test_paid_feature_of_another_business_opens_nothing_here(self):
        switch_on("business_workplace", business=self.other_business)
        self.client.force_authenticate(self.venue_owner)
        self.assert_feature_locked(
            self.client.get(self.business_url("clients/")), "client_manager", "off"
        )

    def test_the_check_costs_one_query(self):
        self.client.force_authenticate(self.venue_owner)
        with self.assertNumQueries(1):  # фирмата
            self.client.get(self.business_url())


class PlainBusinessObjectTests(ScopedTestCase):
    """IsBusinessManager извън основата: правото се проверява за обекта."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.other_owner = User.objects.create_user(email="foto@example.com", role=Role.VENDOR)
        cls.url = f"/t/business-page/{cls.venue.pk}/"

    def test_owner_reads_and_changes(self):
        self.client.force_authenticate(self.venue_owner)
        self.assertEqual(self.client.get(self.url).data["name"], "Ресторант")
        changed = self.client.patch(self.url, {"name": "Ресторант Бояна"}, format="json")
        self.assertEqual(changed.status_code, 200)

    def assert_refused(self, user):
        self.client.force_authenticate(user)
        shown = self.client.get(self.url)
        self.assertEqual(shown.status_code, 403)
        self.assertEqual(shown.data["detail"], str(IsBusinessManager.message))
        changed = self.client.patch(self.url, {"name": "Мой"}, format="json")
        self.assertEqual(changed.status_code, 403)
        self.venue.refresh_from_db()
        self.assertEqual(self.venue.name, "Ресторант")

    def test_couple_is_denied(self):
        self.assert_refused(self.stranger)

    def test_another_business_owner_is_denied(self):
        self.assert_refused(self.other_owner)

    def test_people_of_a_wedding_in_the_venue_and_staff_are_denied(self):
        WeddingMember.objects.create(
            wedding=self.wedding, user=self.invited, preset=MemberPreset.PARTNER
        )
        for user in (self.owner, self.invited, self.staff):
            with self.subTest(user=user.email):
                self.assert_refused(user)

    def test_visitor_without_login_gets_401(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)


# --- IsVerifiedEmail ----------------------------------------------------------


@override_settings(ROOT_URLCONF="apps.core.tests_permissions")
class IsVerifiedEmailTests(APITestCase):
    """Без потвърден имейл профилът само разглежда."""

    URL = "/t/verified/"
    WRITES = ("post", "put", "patch", "delete")

    @classmethod
    def setUpTestData(cls):
        cls.verified = make_user("maria@example.com")
        cls.unverified = make_user("nov@example.com", verified=False)

    def test_unverified_account_reads(self):
        self.client.force_authenticate(self.unverified)
        self.assertEqual(self.client.get(self.URL).status_code, 200)
        self.assertEqual(self.client.options(self.URL).status_code, 200)

    def test_unverified_account_changes_nothing(self):
        self.client.force_authenticate(self.unverified)
        for method in self.WRITES:
            with self.subTest(method=method):
                response = getattr(self.client, method)(self.URL)
                self.assertEqual(response.status_code, 403)
                # Кодът е и в отговора: по него лицевата част казва какво да се направи.
                self.assertEqual(response.data["code"], "email_not_verified")
                self.assertIn("detail", response.data)

    def test_verified_account_reads_and_changes(self):
        self.client.force_authenticate(self.verified)
        self.assertEqual(self.client.get(self.URL).status_code, 200)
        for method in self.WRITES:
            with self.subTest(method=method):
                self.assertEqual(getattr(self.client, method)(self.URL).status_code, 201)

    def test_visitor_without_login_only_reads(self):
        self.assertEqual(self.client.get(self.URL).status_code, 200)
        for method in self.WRITES:
            with self.subTest(method=method):
                response = getattr(self.client, method)(self.URL)
                self.assertEqual(response.status_code, 401)
                self.assertNotIn("saved", response.data)

    def test_staff_without_a_verified_email_is_no_exception(self):
        staff = User.objects.create_superuser(email="ekip@example.com")
        self.client.force_authenticate(staff)
        self.assertEqual(self.client.post(self.URL).status_code, 403)
