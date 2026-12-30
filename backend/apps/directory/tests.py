from datetime import date, timedelta
from decimal import Decimal

from django.contrib import messages
from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import AnonymousUser
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff
from apps.core.models import AdminAction
from apps.weddings.models import MemberPreset, Wedding, WeddingMember

from .models import Business, BusinessPhoto, BusyDate, City, ServiceCategory, ServicePackage
from .testing import city, make_business

SOFIA = {"lat": 42.6977, "lon": 23.3219}


class SearchTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.boyana = make_business(
            cls.owner, "Ресторант Бояна", latitude=42.6447, longitude=23.2660, address="ул. Първа 1"
        )
        cls.plovdiv = make_business(
            cls.owner, "Ресторант Тракия", city=city("plovdiv"), latitude=42.1354, longitude=24.7453
        )
        cls.varna = make_business(
            cls.owner, "Ресторант Море", city=city("varna"), latitude=43.2141, longitude=27.9147
        )
        cls.hidden = make_business(
            cls.owner, "Неодобрен", latitude=42.70, longitude=23.33, is_approved=False
        )
        cls.photo = make_business(
            cls.owner, "Фото студио", ServiceCategory.PHOTO, latitude=42.69, longitude=23.32
        )
        cls.dj = make_business(cls.owner, "DJ Иван", ServiceCategory.DJ)

    def names(self, **params):
        response = self.client.get("/api/businesses/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row["name"] for row in response.data["results"]]

    def test_search_by_city_and_category(self):
        self.assertEqual(self.names(city="sofia", category="venue"), ["Ресторант Бояна"])
        self.assertEqual(self.names(city="plovdiv"), ["Ресторант Тракия"])
        self.assertEqual(self.names(city="sofia", category="dj"), ["DJ Иван"])

    def test_search_by_part_of_the_name(self):
        self.assertEqual(self.names(q="Тракия"), ["Ресторант Тракия"])

    def test_search_by_name_ignores_capital_letters(self):
        # Телефонът пише първата буква главна, а името в базата може да е
        # всякакво — и в двете бази (SQLite и PostgreSQL) трябва да се намира.
        for q in ("тракия", "ТРАКИЯ", "тРАКИЯ", "ресторант тракия", "Ресторант ТРАКИЯ"):
            with self.subTest(q=q):
                self.assertEqual(self.names(q=q), ["Ресторант Тракия"])
        self.assertEqual(self.names(q="dj иван"), ["DJ Иван"])
        self.assertEqual(self.names(q="ФОТО"), ["Фото студио"])

    def test_percent_and_underscore_in_the_search_are_plain_signs(self):
        make_business(self.owner, "Зала 100% любов")
        self.assertEqual(self.names(q="100%"), ["Зала 100% любов"])
        self.assertEqual(self.names(q="%"), ["Зала 100% любов"])
        self.assertEqual(self.names(q="_"), [])

    def test_result_carries_address_city_and_cover_photo(self):
        BusinessPhoto.objects.create(
            business=self.boyana, image_url="https://example.com/2.jpg", order=2
        )
        BusinessPhoto.objects.create(
            business=self.boyana, image_url="https://example.com/1.jpg", order=1
        )
        response = self.client.get("/api/businesses/", {"q": "Бояна"})
        row = response.data["results"][0]
        self.assertEqual(row["address"], "ул. Първа 1")
        self.assertEqual(row["city"]["slug"], "sofia")
        self.assertEqual(row["cover_photo"], "https://example.com/1.jpg")

        detail = self.client.get(f"/api/businesses/{self.boyana.pk}/")
        self.assertEqual(len(detail.data["photos"]), 2)

    def test_near_returns_only_what_is_inside_the_radius(self):
        self.assertEqual(self.names(**SOFIA, radius_km=50, category="venue"), ["Ресторант Бояна"])

    def test_near_sorts_from_closest_and_reports_distance(self):
        response = self.client.get("/api/businesses/", {**SOFIA, "radius_km": 200})
        rows = response.data["results"]
        self.assertEqual(
            [row["name"] for row in rows], ["Фото студио", "Ресторант Бояна", "Ресторант Тракия"]
        )
        self.assertAlmostEqual(rows[2]["distance_km"], 133, delta=3)

    def test_unapproved_business_is_never_listed(self):
        self.assertNotIn("Неодобрен", self.names())
        self.assertNotIn("Неодобрен", self.names(**SOFIA, radius_km=500))
        self.assertEqual(self.client.get(f"/api/businesses/{self.hidden.pk}/").status_code, 404)

    def test_switched_off_city_hides_its_businesses(self):
        City.objects.filter(slug="varna").update(is_active=False)
        self.assertNotIn("Ресторант Море", self.names())

    def test_busy_date_hides_the_business_for_that_day_only(self):
        BusyDate.objects.create(business=self.boyana, date=date(2027, 6, 12))
        self.assertNotIn("Ресторант Бояна", self.names(free_on="2027-06-12"))
        self.assertIn("Ресторант Бояна", self.names(free_on="2027-06-13"))

    def test_lat_without_lon_is_an_error(self):
        self.assertEqual(self.client.get("/api/businesses/", {"lat": 42}).status_code, 400)

    def test_detail_shows_only_active_packages(self):
        ServicePackage.objects.create(business=self.photo, name="8 часа", price=Decimal("900"))
        ServicePackage.objects.create(
            business=self.photo, name="Стар пакет", price=Decimal("500"), is_active=False
        )
        response = self.client.get(f"/api/businesses/{self.photo.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([p["name"] for p in response.data["packages"]], ["8 часа"])

    def test_cities_come_with_the_number_of_visible_businesses(self):
        response = self.client.get("/api/cities/")
        self.assertEqual(response.status_code, 200)
        counts = {row["slug"]: row["business_count"] for row in response.data}
        self.assertEqual(counts["sofia"], 3)
        self.assertEqual(counts["plovdiv"], 1)
        self.assertEqual(counts["burgas"], 0)

    def test_cities_come_in_the_order_they_were_added(self):
        # Големите градове са първи. Без изричен ред PostgreSQL ги връща
        # разбъркани (SQLite случайно ги пази наредени).
        response = self.client.get("/api/cities/")
        slugs = [row["slug"] for row in response.data]
        in_order = City.objects.filter(is_active=True).order_by("id")
        self.assertEqual(slugs, list(in_order.values_list("slug", flat=True)))
        self.assertEqual(slugs[:4], ["sofia", "plovdiv", "varna", "burgas"])

    def test_packages_stay_in_the_order_they_were_added_after_an_edit(self):
        names = ["Първа", "Втора", "Трета", "Четвърта"]
        for name in names:
            ServicePackage.objects.create(business=self.photo, name=name, price=Decimal("100"))
        # Промяната на по-стара услуга не я мести накрая (PostgreSQL го прави,
        # ако редът не е казан).
        for name in ("Първа", "Втора"):
            package = ServicePackage.objects.get(business=self.photo, name=name)
            package.description = "Променена"
            package.save()
        response = self.client.get(f"/api/businesses/{self.photo.pk}/")
        self.assertEqual([p["name"] for p in response.data["packages"]], names)
        self.assertTrue(ServicePackage.objects.all().ordered)

    def test_categories_are_public(self):
        response = self.client.get("/api/categories/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("venue", [row["value"] for row in response.data])


class BusinessRulesTests(APITestCase):
    def test_price_from_cannot_be_above_price_to(self):
        owner = User.objects.create_user(email="x@example.com", role=Role.VENDOR)
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_business(owner, "Грешна", price_from=Decimal("500"), price_to=Decimal("100"))


class ManagedByTests(TestCase):
    """Business.objects.managed_by: кой управлява фирмата."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.other_owner = User.objects.create_user(email="foto@example.com", role=Role.VENDOR)
        cls.venue = make_business(cls.owner, "Ресторант")
        cls.waiting = make_business(cls.owner, "Нов ресторант", is_approved=False)
        cls.studio = make_business(cls.other_owner, "Фото студио", ServiceCategory.PHOTO)

    def names(self, user):
        return sorted(Business.objects.managed_by(user).values_list("name", flat=True))

    def test_owner_manages_the_own_businesses_also_before_approval(self):
        self.assertEqual(self.names(self.owner), ["Нов ресторант", "Ресторант"])
        self.assertEqual(self.names(self.other_owner), ["Фото студио"])

    def test_nobody_else_manages_them(self):
        couple = User.objects.create_user(email="maria@example.com")
        staff = User.objects.create_superuser(email="ekip@example.com")
        for user in (couple, staff, AnonymousUser(), None):
            with self.subTest(user=str(user)):
                self.assertEqual(self.names(user), [])

    def test_people_of_a_wedding_in_the_venue_do_not_manage_it(self):
        couple = User.objects.create_user(email="maria@example.com")
        partner = User.objects.create_user(email="ivan@example.com")
        wedding = Wedding.objects.create(owner=couple, title="Наша", venue=self.venue)
        WeddingMember.objects.create(wedding=wedding, user=partner, preset=MemberPreset.PARTNER)
        self.assertEqual(self.names(couple), [])
        self.assertEqual(self.names(partner), [])

    def test_it_combines_with_the_other_filters(self):
        approved = Business.objects.approved().managed_by(self.owner)
        self.assertEqual([business.name for business in approved], ["Ресторант"])


class ApprovalAdminTests(TestCase):
    """Одобряване и скриване на фирма от таблото: само с писмена причина и със запис."""

    LIST = "/admin/directory/business/"

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.billing = make_staff("billing@example.com", "billing")
        cls.new = make_business(cls.owner, "Нова зала", is_approved=False)
        cls.also_new = make_business(cls.owner, "Нова градина", is_approved=False)
        cls.old = make_business(cls.owner, "Стара зала")
        # „Последна промяна“ на всички фирми е отдавна — за да се види кога се сменя.
        cls.long_ago = timezone.now() - timedelta(days=30)
        Business.objects.update(updated_at=cls.long_ago)

    def setUp(self):
        self.client.force_login(self.moderator)

    def choose(self, action, *businesses, **confirmation):
        """Избира действието за тези фирми; с `reason=` — потвърждава го от междинната страница."""
        data = {"action": action, "_selected_action": [business.pk for business in businesses]}
        if confirmation:
            data |= {"apply": "Confirm", **confirmation}
        return self.client.post(self.LIST, data)

    def state(self, business):
        row = Business.objects.values_list("status", "updated_at").get(pk=business.pk)
        return row[0] == "approved", row[1]

    def test_choosing_the_action_first_asks_for_a_reason(self):
        response = self.choose("approve", self.new)
        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "admin/action_with_reason.html")
        self.assertContains(response, "Нова зала")
        self.assertContains(response, 'name="reason"')
        self.assertContains(response, 'name="apply"')
        self.assertContains(response, f'name="_selected_action" value="{self.new.pk}"')
        self.assertContains(response, 'name="action" value="approve"')
        # Още нищо не е станало.
        self.assertEqual(self.state(self.new), (False, self.long_ago))
        self.assertFalse(AdminAction.objects.exists())

    def test_approving_without_a_reason_is_refused(self):
        for reason in ("", "   ", "\n\t"):
            with self.subTest(reason=reason):
                response = self.choose("approve", self.new, reason=reason)
                self.assertEqual(response.status_code, 200)
                self.assertIn("reason", response.context["form"].errors)
                self.assertEqual(self.state(self.new), (False, self.long_ago))
        # И когато полето изобщо липсва в пратеното.
        response = self.client.post(
            self.LIST, {"action": "approve", "_selected_action": [self.new.pk], "apply": "Confirm"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.state(self.new), (False, self.long_ago))
        self.assertFalse(AdminAction.objects.exists())
        self.assertFalse(LogEntry.objects.exists())

    def test_approving_with_a_reason_is_done_and_written_down(self):
        response = self.choose("approve", self.new, reason="  Проверена по телефона.  ")
        self.assertEqual(response.status_code, 302)
        approved, updated_at = self.state(self.new)
        self.assertTrue(approved)
        self.assertGreater(updated_at, self.long_ago)
        self.assertIn(self.new, Business.objects.approved())

        row = AdminAction.objects.get()
        self.assertEqual(row.actor, self.moderator)
        self.assertEqual(row.action, "business_approved")
        self.assertEqual(
            (row.target_type, row.target_id, row.target_text),
            ("directory.business", str(self.new.pk), "Нова зала"),
        )
        self.assertEqual(row.reason, "Проверена по телефона.")
        # И в историята на самата фирма в таблото.
        history = LogEntry.objects.get()
        self.assertEqual((history.user, history.object_id), (self.moderator, str(self.new.pk)))
        self.assertIn("Проверена по телефона.", history.change_message)

    def test_hiding_needs_a_reason_too(self):
        self.assertEqual(self.choose("hide", self.old, reason="").status_code, 200)
        self.assertEqual(self.state(self.old), (True, self.long_ago))
        self.assertFalse(AdminAction.objects.exists())

        response = self.choose("hide", self.old, reason="Сигнал за чужди снимки.")
        self.assertEqual(response.status_code, 302)
        approved, updated_at = self.state(self.old)
        self.assertFalse(approved)
        self.assertGreater(updated_at, self.long_ago)
        self.assertNotIn(self.old, Business.objects.approved())
        row = AdminAction.objects.get()
        self.assertEqual(
            (row.actor, row.action, row.target_id, row.reason),
            (self.moderator, "business_hidden", str(self.old.pk), "Сигнал за чужди снимки."),
        )

    def test_every_business_gets_its_own_record(self):
        response = self.choose("approve", self.new, self.also_new, reason="Проверени.")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            set(AdminAction.objects.values_list("action", "target_id", "reason")),
            {
                ("business_approved", str(self.new.pk), "Проверени."),
                ("business_approved", str(self.also_new.pk), "Проверени."),
            },
        )
        self.assertEqual(LogEntry.objects.count(), 2)

    def test_business_already_in_that_state_is_left_alone(self):
        response = self.choose("approve", self.new, self.old, reason="Проверена.")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.state(self.old), (True, self.long_ago))
        self.assertEqual(
            list(AdminAction.objects.values_list("target_id", flat=True)), [str(self.new.pk)]
        )

    def test_approval_is_not_a_tick_in_the_form(self):
        page = f"{self.LIST}{self.new.pk}/change/"
        opened = self.client.get(page)
        self.assertContains(opened, 'name="name"')
        self.assertNotContains(opened, 'name="status"')
        response = self.client.post(
            page,
            {
                "owner": self.owner.pk,
                "category": "venue",
                "name": "Нова зала „Бояна“",
                "description": "",
                "city": city().pk,
                "address": "",
                "latitude": "",
                "longitude": "",
                "currency": "EUR",
                "price_from": "",
                "price_to": "",
                "phone": "",
                "website": "",
                "status": "approved",
                "photos-TOTAL_FORMS": 0,
                "photos-INITIAL_FORMS": 0,
                "photos-MIN_NUM_FORMS": 0,
                "photos-MAX_NUM_FORMS": 1000,
            },
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.new.refresh_from_db()
        # Останалото е записано; одобрението — не.
        self.assertEqual(self.new.name, "Нова зала „Бояна“")
        self.assertFalse(self.new.is_approved)
        self.assertFalse(AdminAction.objects.exists())

    def test_team_member_who_only_views_businesses_cannot_approve_or_hide(self):
        self.client.force_login(self.billing)
        self.assertEqual(self.client.get(self.LIST).status_code, 200)
        self.choose("approve", self.new, reason="Аз реших.")
        self.choose("hide", self.old, reason="Аз реших.")
        self.assertEqual(self.state(self.new), (False, self.long_ago))
        self.assertEqual(self.state(self.old), (True, self.long_ago))
        self.assertFalse(AdminAction.objects.exists())

    def test_moderator_does_not_add_or_delete_businesses(self):
        self.assertEqual(self.client.get(f"{self.LIST}add/").status_code, 403)
        deleted = self.client.post(f"{self.LIST}{self.old.pk}/delete/", {"post": "yes"})
        self.assertEqual(deleted.status_code, 403)
        chosen = {"action": "delete_selected", "_selected_action": [self.old.pk], "post": "yes"}
        self.client.post(self.LIST, chosen)
        self.assertTrue(Business.objects.filter(pk=self.old.pk).exists())

    def test_main_administrator_gives_a_reason_too(self):
        boss = User.objects.create_superuser(email="boss@example.com", password="x")
        self.client.force_login(boss)
        self.assertEqual(self.choose("approve", self.new, reason="").status_code, 200)
        self.assertEqual(self.state(self.new), (False, self.long_ago))
        self.assertEqual(self.choose("approve", self.new, reason="Позната фирма.").status_code, 302)
        self.assertEqual(AdminAction.objects.get().actor, boss)


class HiddenAfterApprovalAdminTests(TestCase):
    """Одобрена фирма, която пак не се вижда от младоженците: таблото го казва."""

    LIST = "/admin/directory/business/"

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.venue = make_business(cls.owner, "Нова зала", is_approved=False)
        cls.pyro = make_business(cls.owner, "Ново пиро", "pyro", is_approved=False)

    def setUp(self):
        self.client.force_login(self.moderator)

    def warnings(self, action, *businesses, query=""):
        data = {
            "action": action,
            "_selected_action": [business.pk for business in businesses],
            "apply": "Confirm",
            "reason": "Проверени.",
        }
        response = self.client.post(self.LIST + query, data, follow=True)
        self.assertEqual(response.status_code, 200)
        return [str(m) for m in response.context["messages"] if m.level == messages.WARNING]

    def test_approving_a_firm_of_a_closed_kind_warns_and_names_it(self):
        # И когато списъкът е отсят по „неодобрени“: след записа фирмата вече не е в него.
        for query in ("", "?status__exact=pending"):
            with self.subTest(query=query):
                Business.objects.update(status="pending")
                (warning,) = self.warnings("approve", self.venue, self.pyro, query=query)
                self.assertIn("Ново пиро", warning)
                self.assertNotIn("Нова зала", warning)

    def test_choosing_an_already_approved_hidden_firm_warns_too(self):
        Business.objects.update(status="approved")
        found = self.warnings("approve", self.pyro)
        self.assertTrue(any("Ново пиро" in warning for warning in found), found)

    def test_a_firm_in_a_switched_off_city_is_hidden_as_well(self):
        City.objects.filter(pk=self.venue.city_id).update(is_active=False)
        (warning,) = self.warnings("approve", self.venue)
        self.assertIn("Нова зала", warning)

    def test_no_warning_for_a_firm_that_is_shown_or_hidden_on_purpose(self):
        self.assertEqual(self.warnings("approve", self.venue), [])
        Business.objects.update(status="approved")
        self.assertEqual(self.warnings("hide", self.venue, self.pyro), [])


class OwnerAdminTests(TestCase):
    """Чия е фирмата, решава само главният администратор — с причина и със запис."""

    LIST = "/admin/directory/business/"

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.other = User.objects.create_user(email="drug@example.com")
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.everything = make_staff("vsichko@example.com", every_permission=True)
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.business = make_business(cls.owner, "Ресторант Бояна")
        cls.page = f"{cls.LIST}{cls.business.pk}/change/"

    def form(self, inlines=("photos",), **changes) -> dict:
        """Каквото праща страницата на фирмата, без нищо променено."""
        data = {
            "owner": self.owner.pk,
            "category": "venue",
            "name": "Ресторант Бояна",
            "description": "",
            "city": city().pk,
            "address": "",
            "latitude": "",
            "longitude": "",
            "currency": "EUR",
            "price_from": "",
            "price_to": "",
            "phone": "",
            "website": "",
        }
        for prefix in inlines:
            data |= {
                f"{prefix}-TOTAL_FORMS": 0,
                f"{prefix}-INITIAL_FORMS": 0,
                f"{prefix}-MIN_NUM_FORMS": 0,
                f"{prefix}-MAX_NUM_FORMS": 1000,
            }
        return data | changes

    ALL_INLINES = ("photos", "packages", "busy_dates")

    def owner_now(self):
        return Business.objects.values_list("owner", flat=True).get(pk=self.business.pk)

    def test_team_member_sees_the_owner_but_cannot_change_it(self):
        self.client.force_login(self.moderator)
        opened = self.client.get(self.page)
        self.assertEqual(opened.status_code, 200)
        self.assertContains(opened, "zala@example.com")
        self.assertContains(opened, 'name="name"')
        self.assertNotContains(opened, 'name="owner"')
        self.assertNotContains(opened, 'name="reason"')

    def test_moderator_cannot_make_a_business_their_own(self):
        self.client.force_login(self.moderator)
        attempts = {
            "themselves": self.moderator.pk,
            "someone else": self.other.pk,
        }
        for name, new_owner in attempts.items():
            with self.subTest(owner=name):
                response = self.client.post(
                    self.page, self.form(owner=new_owner, reason="Аз реших.", phone="0888 1")
                )
                self.assertEqual(response.status_code, 302, getattr(response, "context", None))
                # Останалото е записано; собственикът — не.
                self.business.refresh_from_db()
                self.assertEqual(self.business.phone, "0888 1")
                self.assertEqual(self.owner_now(), self.owner.pk)
        self.assertFalse(AdminAction.objects.exists())
        self.assertFalse(Business.objects.managed_by(self.moderator).exists())
        self.assertEqual(list(Business.objects.managed_by(self.owner)), [self.business])

    def test_every_permission_given_by_hand_does_not_open_the_owner_either(self):
        self.client.force_login(self.everything)
        response = self.client.post(
            self.page, self.form(self.ALL_INLINES, owner=self.everything.pk, reason="Аз реших.")
        )
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.assertEqual(self.owner_now(), self.owner.pk)
        self.assertFalse(AdminAction.objects.exists())

    def test_main_administrator_changes_the_owner_only_with_a_reason(self):
        self.client.force_login(self.boss)
        opened = self.client.get(self.page)
        self.assertContains(opened, 'name="owner"')
        self.assertContains(opened, 'name="reason"')
        for reason in (None, "", "   ", "\n\t"):
            with self.subTest(reason=reason):
                data = self.form(self.ALL_INLINES, owner=self.other.pk)
                if reason is not None:
                    data["reason"] = reason
                response = self.client.post(self.page, data)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(list(response.context["adminform"].form.errors), ["reason"])
                self.assertEqual(self.owner_now(), self.owner.pk)
        self.assertFalse(AdminAction.objects.exists())

    def test_change_of_owner_is_written_in_the_log_of_actions(self):
        self.client.force_login(self.boss)
        data = self.form(self.ALL_INLINES, owner=self.other.pk, reason="  Продадена, по договор.  ")
        response = self.client.post(self.page, data)
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.assertEqual(self.owner_now(), self.other.pk)
        row = AdminAction.objects.get()
        self.assertEqual(
            (row.actor, row.action, row.reason),
            (self.boss, "business_owner_changed", "Продадена, по договор."),
        )
        self.assertEqual(
            (row.target_type, row.target_id, row.target_text),
            ("directory.business", str(self.business.pk), "Ресторант Бояна"),
        )
        # Кой е бил и кой е станал — по номер, без имена и имейли.
        self.assertEqual(row.details, f"owner: user #{self.owner.pk} → user #{self.other.pk}")
        self.assertEqual(list(Business.objects.managed_by(self.other)), [self.business])
        self.assertFalse(Business.objects.managed_by(self.owner).exists())

    def test_other_changes_by_the_main_administrator_need_no_reason(self):
        self.client.force_login(self.boss)
        response = self.client.post(self.page, self.form(self.ALL_INLINES, phone="0888 2"))
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.business.refresh_from_db()
        self.assertEqual((self.business.phone, self.business.owner), ("0888 2", self.owner))
        self.assertFalse(AdminAction.objects.exists())

    def test_new_business_gets_its_first_owner_without_a_reason(self):
        self.client.force_login(self.boss)
        data = self.form(self.ALL_INLINES, name="Нова градина", owner=self.other.pk)
        response = self.client.post(f"{self.LIST}add/", data)
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        self.assertEqual(Business.objects.get(name="Нова градина").owner, self.other)
        self.assertFalse(AdminAction.objects.exists())


class DemoMarkTests(APITestCase):
    """Знакът „примерна фирма“ (is_demo): в отговорите е само за четене, в таблото — филтър."""

    LIST = "/admin/directory/business/"
    FIELDS = {
        "id",
        "name",
        "category",
        "description",
        "city",
        "address",
        "latitude",
        "longitude",
        "currency",
        "price_from",
        "price_to",
        "phone",
        "website",
        "cover_photo",
        "distance_km",
        "is_demo",
        "venue_facts",
        "has_service_price",
    }

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        cls.real = make_business(cls.owner, "Истински ресторант")
        cls.sample = make_business(cls.owner, "Примерен ресторант „Липите“", is_demo=True)
        cls.moderator = make_staff("moderator@example.com", "moderator")

    def test_a_new_business_is_not_a_demo_one(self):
        self.assertFalse(make_business(self.owner, "Нова").is_demo)
        self.assertTrue(Business._meta.get_field("is_demo").has_db_default())

    def test_list_and_detail_carry_is_demo_and_nothing_else_changed(self):
        rows = {row["name"]: row for row in self.client.get("/api/businesses/").json()["results"]}
        self.assertEqual(set(rows["Истински ресторант"]), self.FIELDS)
        self.assertIs(rows["Истински ресторант"]["is_demo"], False)
        self.assertIs(rows["Примерен ресторант „Липите“"]["is_demo"], True)
        detail = self.client.get(f"/api/businesses/{self.sample.pk}/").json()
        self.assertEqual(set(detail), self.FIELDS | {"photos", "packages", "coverage"})
        self.assertIs(detail["is_demo"], True)

    def test_is_demo_is_read_only_in_the_serializer(self):
        from .serializers import BusinessDetailSerializer, BusinessSerializer

        for serializer in (BusinessSerializer, BusinessDetailSerializer):
            with self.subTest(serializer=serializer.__name__):
                self.assertTrue(serializer().fields["is_demo"].read_only)

    def test_the_team_can_filter_but_not_tick_it(self):
        self.client.force_login(self.moderator)
        shown = self.client.get(self.LIST, {"is_demo__exact": "1"})
        self.assertEqual(shown.status_code, 200)
        self.assertEqual([row.pk for row in shown.context["cl"].result_list], [self.sample.pk])
        hidden = self.client.get(self.LIST, {"is_demo__exact": "0"})
        self.assertNotIn(self.sample.pk, [row.pk for row in hidden.context["cl"].result_list])
        page = self.client.get(f"{self.LIST}{self.real.pk}/change/")
        self.assertEqual(page.status_code, 200)
        self.assertNotContains(page, 'name="is_demo"')
