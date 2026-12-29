"""Проби за страницата на фирмата, която собственикът държи сам: нова фирма, кой
какво вижда и прави, промяната, новата проверка, изпращането, причината на
екипа и триенето на чернова. Услугите са в tests_packages.py, а заетите дни —
в tests_busy_dates.py."""

import datetime
from decimal import Decimal
from unittest import mock

from django.core import mail as django_mail
from django.db import connection
from django.db.models import ProtectedError
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import AccountKind, Role, User
from apps.accounts.testing import make_staff, make_user
from apps.core.models import AdminAction, Setting
from apps.inquiries.testing import make_inquiry
from apps.venues.models import Hall, HallLayout, HallTable, Menu, MenuItem
from apps.weddings.models import Wedding

from . import approval, owner_page
from .models import (
    Business,
    BusinessPhoto,
    BusinessStatus,
    BusyDate,
    City,
    ServiceCategory,
    ServicePackage,
    VenueFacts,
)
from .testing import city, make_business

NEW_FIRM = "/api/my/businesses/"
ALL_STATUSES = ["draft", "pending", "approved", "returned", "hidden"]
PAGE_KEYS = {
    "id",
    "name",
    "category",
    "city",
    "address",
    "description",
    "phone",
    "website",
    "currency",
    "price_from",
    "price_to",
    "has_location",
    "latitude",
    "longitude",
    "place_source",
    "place_by_address",
    "place_reason",
    "status",
    "is_listed",
    "submitted_at",
    "decision",
    "missing",
    "can_submit",
    "can_delete",
    "photos",
    "menu_price_from",
    "is_demo",
    "sent_for_check",
}
# Публичната страница: точно каквото работещият сайт вече чете.
PUBLIC_DETAIL_KEYS = {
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
    "photos",
    "packages",
    "coverage",
}
# Всичко задължително за одобрение.
COMPLETE = {
    "description": "Зала с градина.",
    "phone": "02 000 000",
    "address": "ул. Липа 1",
    "price_from": Decimal("40.00"),
}


def business_user(email: str, *, verified: bool = True, role=Role.VENUE) -> User:
    return make_user(email, account_kind=AccountKind.BUSINESS, role=role, verified=verified)


def setting(key: str, value: int) -> None:
    Setting.objects.update_or_create(key=key, defaults={"value_int": value})


class OwnerData(APITestCase):
    """Две фирми на двама собственици, с по една услуга и един зает ден."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = business_user("moite@example.com")
        cls.other_owner = business_user("chuzhdi@example.com")
        cls.couple = make_user("dvoika@example.com")
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.firm = make_business(cls.owner, "Зала Липа", **COMPLETE)
        cls.foreign = make_business(cls.other_owner, "Чужда зала", **COMPLETE)
        cls.package = ServicePackage.objects.create(
            business=cls.firm, name="Меню", price=Decimal("40.00"), unit="person"
        )
        cls.foreign_package = ServicePackage.objects.create(
            business=cls.foreign, name="Чуждо меню", price=Decimal("50.00")
        )
        cls.day = owner_page.calendar_bounds(cls.firm)[0] + datetime.timedelta(days=40)
        BusyDate.objects.create(business=cls.foreign, date=cls.day, note="Чужда бележка")

    def url(self, tail: str, business=None) -> str:
        return f"/api/businesses/{(business or self.firm).pk}/{tail}"

    def login(self, user):
        self.client.force_authenticate(user)

    def put(self, status: str, business=None, **fields) -> Business:
        """Слага фирмата в това състояние, без да минава по правилата."""
        business = business or self.firm
        Business.objects.filter(pk=business.pk).update(status=status, **fields)
        return Business.objects.get(pk=business.pk)

    def fresh(self, business=None) -> Business:
        return Business.objects.get(pk=(business or self.firm).pk)

    def decide(self, status: str, reason: str = "Липсва нещо.") -> None:
        approval.decide(self.firm.pk, status, actor=self.moderator, reason=reason)

    def addresses(self, package):
        """Всички адреси на собственика: (частта от адреса, какви заявки приема)."""
        day = self.day.isoformat()
        return [
            ("page/", ("get", "patch", "delete")),
            ("submit/", ("post",)),
            ("packages/", ("get", "post")),
            (f"packages/{package.pk}/", ("get", "patch", "delete")),
            (f"packages/{package.pk}/move/", ("post",)),
            ("busy-dates/", ("get", "post")),
            (f"busy-dates/{day}/", ("put", "delete")),
        ]

    def everything(self):
        """Всичко, което тези адреси могат да променят."""
        return [
            list(Business.objects.order_by("pk").values()),
            list(ServicePackage.objects.order_by("pk").values()),
            list(BusyDate.objects.order_by("pk").values()),
        ]

    def check_all(self, expected: int, business, package, *, methods=None, code=None):
        for tail, accepted in self.addresses(package):
            for method in accepted:
                if methods is not None and method not in methods:
                    continue
                with self.subTest(method=method, tail=tail):
                    send = getattr(self.client, method)
                    body = {"name": "X", "date_from": self.day.isoformat(), "price": "1.00"}
                    response = send(self.url(tail, business), body, format="json")
                    self.assertEqual(response.status_code, expected, response.content)
                    if code:
                        self.assertEqual(response.json()["code"], code)


# --- Кой може ---------------------------------------------------------------------------


class AccessTests(OwnerData):
    def test_a_foreign_firm_is_404_for_every_address_and_method(self):
        self.login(self.owner)
        before = self.everything()
        self.check_all(404, self.foreign, self.foreign_package)
        self.assertEqual(self.everything(), before)

    def test_a_missing_firm_sounds_the_same_as_a_foreign_one(self):
        self.login(self.owner)
        for tail in ("page/", "packages/", "busy-dates/"):
            with self.subTest(tail=tail):
                foreign = self.client.get(self.url(tail, self.foreign))
                missing = self.client.get(f"/api/businesses/999999/{tail}")
                self.assertEqual(missing.status_code, 404)
                self.assertEqual(missing.json(), foreign.json())

    def test_a_foreign_service_under_my_firm_is_404(self):
        self.login(self.owner)
        before = self.everything()
        for tail, method in (
            (f"packages/{self.foreign_package.pk}/", "get"),
            (f"packages/{self.foreign_package.pk}/", "patch"),
            (f"packages/{self.foreign_package.pk}/", "delete"),
            (f"packages/{self.foreign_package.pk}/move/", "post"),
            ("packages/999999/", "get"),
        ):
            with self.subTest(method=method, tail=tail):
                send = getattr(self.client, method)
                response = send(self.url(tail), {"direction": "later"}, format="json")
                self.assertEqual(response.status_code, 404, response.content)
        self.assertEqual(self.everything(), before)

    def test_a_couple_gets_404_and_without_a_sign_in_401(self):
        before = self.everything()
        self.check_all(401, self.firm, self.package)
        self.login(self.couple)
        self.check_all(404, self.firm, self.package)
        self.assertEqual(self.everything(), before)

    def test_without_a_confirmed_email_the_owner_only_looks(self):
        User.objects.filter(pk=self.owner.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.owner.pk))
        before = self.everything()
        self.check_all(200, self.firm, self.package, methods={"get"})
        writes = {"post", "patch", "put", "delete"}
        self.check_all(403, self.firm, self.package, methods=writes, code="email_not_verified")
        self.assertEqual(self.everything(), before)

    def test_the_trial_profile_reads_everything_and_writes_nothing(self):
        owner = business_user("probna@svatbatami.example")
        firm = make_business(owner, "Примерен ресторант", is_demo=True, **COMPLETE)
        package = ServicePackage.objects.create(business=firm, name="Меню", price=Decimal("1.00"))
        token = RefreshToken.for_user(owner).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        before = self.everything()
        self.check_all(200, firm, package, methods={"get"})
        writes = {"post", "patch", "put", "delete"}
        self.check_all(403, firm, package, methods=writes, code="demo_read_only")
        response = self.client.post(
            NEW_FIRM, {"name": "Нова", "category": "venue", "city": "sofia"}, format="json"
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(self.everything(), before)

    def test_asking_what_an_address_accepts_does_not_break_it(self):
        self.login(self.owner)
        for tail, _methods in self.addresses(self.package):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.options(self.url(tail)).status_code, 200)
        self.assertEqual(self.client.options(NEW_FIRM).status_code, 200)

    def test_the_public_answers_keep_their_shape(self):
        detail = self.client.get(f"/api/businesses/{self.firm.pk}/").json()
        self.assertNotIn("submitted_at", detail)
        self.assertNotIn("status", detail)
        # Точката е за всички, а откъде е — само за самата фирма.
        self.assertNotIn("place_source", detail)
        self.assertNotIn("place_by_address", detail)
        self.assertNotIn("place_reason", detail)
        self.assertEqual(set(detail), PUBLIC_DETAIL_KEYS)
        (row,) = self.client.get("/api/businesses/", {"q": self.firm.name}).json()["results"]
        self.assertEqual(set(row), PUBLIC_DETAIL_KEYS - {"photos", "packages", "coverage"})
        self.assertEqual(set(detail["packages"][0]), {"id", "name", "description", "price", "unit"})


# --- Нова фирма ---------------------------------------------------------------------------


class CreateTests(APITestCase):
    def setUp(self):
        self.owner = business_user("nova@example.com")
        self.client.force_authenticate(self.owner)

    def add(self, **extra):
        body = {"name": "  Зала Нова  ", "category": "venue", "city": "plovdiv", **extra}
        return self.client.post(NEW_FIRM, body, format="json")

    def test_a_new_firm_is_a_draft_of_this_person_that_couples_do_not_see(self):
        response = self.add()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(set(body), PAGE_KEYS)
        firm = Business.objects.get()
        self.assertEqual(firm.pk, body["id"])
        self.assertEqual(
            (firm.owner, firm.name, firm.category, firm.city.slug, firm.status),
            (self.owner, "Зала Нова", "venue", "plovdiv", BusinessStatus.DRAFT),
        )
        self.assertIsNone(firm.submitted_at)
        town = City.objects.get(slug="plovdiv")
        self.assertEqual(
            body["city"],
            {
                "slug": "plovdiv",
                "name": "Пловдив",
                "latitude": town.latitude,
                "longitude": town.longitude,
            },
        )
        self.assertEqual(body["missing"], ["description", "phone", "address", "price"])
        self.assertEqual(
            (body["is_listed"], body["can_submit"], body["can_delete"], body["decision"]),
            (False, False, True, None),
        )
        self.assertFalse(Business.objects.approved().exists())
        self.assertEqual(self.client.get(f"/api/businesses/{firm.pk}/").status_code, 404)
        (mine,) = self.client.get("/api/auth/me/").json()["businesses"]
        self.assertEqual((mine["id"], mine["status"], mine["is_listed"]), (firm.pk, "draft", False))

    def test_the_state_owner_and_other_fields_are_not_taken_from_the_body(self):
        other = business_user("drug@example.com")
        response = self.add(
            status="approved",
            owner=other.pk,
            is_demo=True,
            currency="USD",
            price_from="5.00",
            description="Друго",
        )
        self.assertEqual(response.status_code, 201, response.content)
        firm = Business.objects.get()
        self.assertEqual(
            (firm.status, firm.owner, firm.is_demo, firm.currency, firm.price_from),
            (BusinessStatus.DRAFT, self.owner, False, "EUR", None),
        )
        self.assertEqual(firm.description, "")

    def test_only_an_open_kind_and_an_active_city(self):
        City.objects.filter(slug="varna").update(is_active=False)
        cases = (
            ({"category": "winery"}, "category"),
            ({"category": "nothing"}, "category"),
            ({"city": "varna"}, "city"),
            ({"city": "nyama"}, "city"),
            ({"name": "   "}, "name"),
            ({"name": "я" * 161}, "name"),
        )
        for extra, field in cases:
            with self.subTest(extra=extra):
                response = self.add(**extra)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {field})
        setting("module_on_res", 0)
        self.assertEqual(set(self.add().json()), {"category"})
        self.assertFalse(Business.objects.exists())
        empty = self.client.post(NEW_FIRM, {}, format="json")
        self.assertEqual(set(empty.json()), {"name", "category", "city"})

    def test_who_may_add_a_firm(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.add().status_code, 401)
        self.client.force_authenticate(make_user("licen@example.com"))
        response = self.add()
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "business_account_required")
        self.client.force_authenticate(business_user("nepotv@example.com", verified=False))
        response = self.add()
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertFalse(Business.objects.exists())

    def test_the_number_of_firms_of_one_profile_is_limited(self):
        setting("firms_per_account", 2)
        self.assertEqual(self.add().status_code, 201)
        self.assertEqual(self.add().status_code, 201)
        response = self.add()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "firm_limit_reached")
        self.assertEqual(Business.objects.count(), 2)
        self.client.force_authenticate(business_user("drug@example.com"))
        self.assertEqual(self.add().status_code, 201)

    def test_the_firms_are_counted_only_after_the_profile_is_locked(self):
        # Двойно натискане: другата заявка е записала фирмата си, докато тази
        # чака заключването на профила.
        setting("firms_per_account", 1)
        lock = owner_page.lock_owner

        def after_another_request(user):
            lock(user)
            make_business(user, "От другата заявка", status="draft")

        with mock.patch.object(owner_page, "lock_owner", side_effect=after_another_request):
            response = self.add()
        self.assertEqual(response.json()["code"], "firm_limit_reached")


# --- Страницата ---------------------------------------------------------------------------


class PageTests(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def patch(self, **body):
        return self.client.patch(self.url("page/"), body, format="json")

    def test_the_answer(self):
        BusinessPhoto.objects.create(
            business=self.firm, image_url="https://example.com/1.jpg", caption="Залата"
        )
        body = self.client.get(self.url("page/")).json()
        self.assertEqual(set(body), PAGE_KEYS)
        self.assertEqual(
            {name: body[name] for name in ("status", "is_listed", "can_submit", "can_delete")},
            {"status": "approved", "is_listed": True, "can_submit": False, "can_delete": False},
        )
        self.assertEqual(
            (body["price_from"], body["price_to"], body["menu_price_from"]),
            ("40.00", None, None),
        )
        self.assertEqual(body["missing"], [])
        self.assertIs(body["sent_for_check"], False)
        self.assertIs(body["has_location"], False)
        self.assertEqual([photo["caption"] for photo in body["photos"]], ["Залата"])

    def test_approved_but_of_a_closed_kind_is_not_listed(self):
        setting("module_on_res", 0)
        body = self.client.get(self.url("page/")).json()
        self.assertEqual((body["status"], body["is_listed"]), ("approved", False))

    def test_whether_the_firm_has_a_point_on_the_map_is_only_read(self):
        Business.objects.filter(pk=self.firm.pk).update(latitude=42.7, longitude=23.3)
        self.assertIs(self.client.get(self.url("page/")).json()["has_location"], True)

    def test_the_lowest_menu_price_of_a_restaurant(self):
        Menu.objects.create(business=self.firm, name="Основно", price_per_person=Decimal("55"))
        self.assertEqual(self.client.get(self.url("page/")).json()["menu_price_from"], "55.00")

    def test_only_the_sent_fields_change(self):
        before = Business.objects.values().get(pk=self.firm.pk)
        response = self.patch(phone="0888 111 222", price_to="90")
        self.assertEqual(response.status_code, 200, response.content)
        after = Business.objects.values().get(pk=self.firm.pk)
        changed = {name for name in before if before[name] != after[name]}
        self.assertEqual(changed, {"phone", "price_to", "updated_at"})
        self.assertEqual(response.json()["price_to"], "90.00")
        self.assertEqual(response.json()["phone"], "0888 111 222")

    def test_nothing_new_changes_nothing(self):
        before = self.everything()
        for body in ({}, {"phone": "02 000 000", "price_from": "40", "city": "sofia"}):
            with self.subTest(body=body):
                self.assertEqual(self.patch(**body).status_code, 200)
        self.assertEqual(self.everything(), before)

    def test_fields_the_owner_does_not_decide_are_ignored(self):
        response = self.patch(
            category="dj",
            status="draft",
            owner=self.other_owner.pk,
            is_demo=True,
            currency="USD",
            submitted_at="2020-01-01T00:00:00Z",
            place_source="manual",
            place_by_address=True,
            has_location=True,
        )
        self.assertEqual(response.status_code, 200, response.content)
        firm = self.fresh()
        self.assertEqual(
            (firm.category, firm.status, firm.owner, firm.is_demo, firm.currency),
            ("venue", "approved", self.owner, False, "EUR"),
        )
        self.assertEqual((firm.submitted_at, firm.latitude, firm.longitude), (None, None, None))
        self.assertEqual(firm.place_source, "")

    def test_wrong_values_are_refused_on_their_field(self):
        cases = (
            ({"name": ""}, "name"),
            ({"city": "nyama"}, "city"),
            ({"website": "zala.bg"}, "website"),
            ({"website": "ftp://zala.example.com"}, "website"),
            ({"website": "javascript:alert(1)"}, "website"),
            ({"phone": "1" * 33}, "phone"),
            ({"address": "я" * 256}, "address"),
            ({"description": "я" * 5001}, "description"),
            ({"price_from": "-1"}, "price_from"),
            ({"price_to": "abc"}, "price_to"),
            ({"price_from": "1.234"}, "price_from"),
        )
        before = self.everything()
        for body, field in cases:
            with self.subTest(body=str(body)[:60]):
                response = self.patch(**body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {field})
        self.assertEqual(self.everything(), before)

    def test_the_lower_price_is_never_above_the_higher_one(self):
        before = self.everything()
        for body in ({"price_from": "50", "price_to": "10"}, {"price_to": "10"}):
            with self.subTest(body=body):
                response = self.patch(**body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), {"price_to"})
        self.assertEqual(self.everything(), before)
        self.assertEqual(self.patch(price_to="60").status_code, 200)
        self.assertEqual(self.patch(price_from="70").status_code, 400)
        cleared = self.patch(price_from=None, price_to=None).json()
        self.assertEqual((cleared["price_from"], cleared["price_to"]), (None, None))

    def test_the_prices_are_compared_under_the_lock(self):
        lock = owner_page.lock_firm

        def after_another_request(user, business_id):
            Business.objects.filter(pk=business_id).update(price_to=Decimal("45"))
            return lock(user, business_id)

        with mock.patch.object(owner_page, "lock_firm", side_effect=after_another_request):
            response = self.patch(price_from="50")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(self.fresh().price_from, Decimal("40.00"))

    def test_a_firm_keeps_its_switched_off_city_but_cannot_move_to_another_one(self):
        City.objects.filter(slug__in=["sofia", "varna"]).update(is_active=False)
        self.assertEqual(self.patch(city="sofia", phone="1234").status_code, 200)
        self.assertEqual(set(self.patch(city="varna").json()), {"city"})

    def test_the_firm_is_saved_through_the_model(self):
        # Правилата за адреса живеят в Business.save(): заобиколи ли се, не важат.
        saved = []
        save = Business.save

        def spy(business, *args, **kwargs):
            saved.append(business.address)
            return save(business, *args, **kwargs)

        with mock.patch.object(Business, "save", spy):
            self.assertEqual(self.patch(address="ул. Нова 2").status_code, 200)
        self.assertEqual(saved, ["ул. Нова 2"])

    def test_the_answer_costs_the_same_with_few_and_many_rows(self):
        def count() -> int:
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get(self.url("page/")).status_code, 200)
            return len(queries)

        def fill(number: int):
            for index in range(number):
                ServicePackage.objects.create(business=self.firm, name=f"У{index}", price=1)
                BusinessPhoto.objects.create(
                    business=self.firm, image_url=f"https://example.com/{index}.jpg"
                )

        fill(2)
        few = count()
        fill(20)
        self.assertEqual(count(), few)

    def test_nothing_about_couples_is_in_any_answer(self):
        couple = make_user(
            "tayni@example.com", first_name="Невяна", last_name="Тайнова", phone="0899 999 999"
        )
        wedding = Wedding.objects.create(
            owner=couple, title="Тайната сватба", date=datetime.date(2031, 6, 21)
        )
        make_inquiry(wedding, self.firm, message="Скрито съобщение")
        secrets = ("tayni@example.com", "Невяна", "Тайнова", "0899", "Тайната", "2031", "Скрито")
        for tail in ("page/", "packages/", "busy-dates/"):
            with self.subTest(tail=tail):
                response = self.client.get(self.url(tail))
                self.assertEqual(response.status_code, 200)
                for secret in secrets:
                    self.assertNotIn(secret, response.content.decode())


# --- Новата проверка ----------------------------------------------------------------------


class RecheckTests(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def patch(self, **body):
        return self.client.patch(self.url("page/"), body, format="json")

    def test_a_new_name_city_or_address_takes_an_approved_page_off_the_search(self):
        for body in ({"name": "Зала Рози"}, {"city": "plovdiv"}, {"address": "ул. Друга 5"}):
            with self.subTest(body=body):
                self.put("approved", submitted_at=None)
                response = self.patch(**body)
                self.assertEqual(response.status_code, 200, response.content)
                answer = response.json()
                self.assertEqual(
                    (answer["status"], answer["sent_for_check"], answer["is_listed"]),
                    ("pending", True, False),
                )
                self.assertIsNotNone(answer["submitted_at"])
                firm = self.fresh()
                self.assertEqual(firm.status, BusinessStatus.PENDING)
                self.assertIsNotNone(firm.submitted_at)
                self.assertFalse(Business.objects.approved().filter(pk=firm.pk).exists())
                self.assertEqual(self.client.get(f"/api/businesses/{firm.pk}/").status_code, 404)
        # Ходът на собственика не е действие на екипа и не праща писмо.
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_the_same_value_or_only_other_spaces_is_not_a_change(self):
        for body in (
            {"name": "Зала Липа", "city": "sofia", "address": "ул. Липа 1"},
            {"name": "  Зала   Липа "},
            {"address": "ул.  Липа 1  "},
        ):
            with self.subTest(body=body):
                answer = self.patch(**body).json()
                self.assertEqual(
                    (answer["status"], answer["sent_for_check"], answer["submitted_at"]),
                    ("approved", False, None),
                )

    def test_the_other_fields_go_live_at_once(self):
        response = self.patch(
            description="Ново описание",
            phone="0888 000 000",
            website="https://zala.example.com",
            price_from="35",
            price_to="80",
        )
        answer = response.json()
        self.assertEqual(
            (answer["status"], answer["sent_for_check"], answer["is_listed"]),
            ("approved", False, True),
        )
        public = self.client.get(f"/api/businesses/{self.firm.pk}/").json()
        self.assertEqual(public["description"], "Ново описание")
        self.assertEqual(public["website"], "https://zala.example.com")

    def test_the_other_states_do_not_move(self):
        for status in ALL_STATUSES:
            if status == "approved":
                continue
            with self.subTest(status=status):
                self.put(status, name="Зала Липа", submitted_at=None)
                answer = self.patch(name="Зала Рози").json()
                self.assertEqual((answer["status"], answer["sent_for_check"]), (status, False))
                self.assertIsNone(self.fresh().submitted_at)


# --- Изпращането --------------------------------------------------------------------------


class SubmitTests(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def submit(self):
        return self.client.post(self.url("submit/"))

    def test_every_start_state(self):
        expected = {
            "draft": (200, None, "pending"),
            "returned": (200, None, "pending"),
            "pending": (200, None, "pending"),
            "approved": (400, "page_not_sendable", "approved"),
            "hidden": (400, "page_hidden", "hidden"),
        }
        for start, (code, error, after) in expected.items():
            with self.subTest(start=start):
                self.put(start, submitted_at=None)
                response = self.submit()
                self.assertEqual(response.status_code, code, response.content)
                self.assertEqual(response.json().get("code"), error)
                firm = self.fresh()
                self.assertEqual(firm.status, after)
                sent = start in ("draft", "returned")
                self.assertEqual(firm.submitted_at is not None, sent)
                if code == 200:
                    self.assertEqual(set(response.json()), PAGE_KEYS)
                    self.assertIs(response.json()["can_submit"], False)
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_a_second_send_is_harmless(self):
        self.put("draft")
        self.assertEqual(self.submit().status_code, 200)
        first = self.fresh()
        self.assertEqual(self.submit().status_code, 200)
        self.assertEqual(self.fresh().submitted_at, first.submitted_at)

    def assertMissing(self, codes: list):
        """Черновата казва точно това в страницата и отказва със същото."""
        self.put("draft")
        page = self.client.get(self.url("page/")).json()
        self.assertEqual(page["missing"], codes)
        self.assertIs(page["can_submit"], not codes)
        response = self.submit()
        if not codes:
            self.assertEqual(response.status_code, 200, response.content)
            return
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json()["code"], "page_incomplete")
        self.assertEqual(response.json()["missing"], codes)
        self.assertEqual(self.fresh().status, "draft")

    def test_each_thing_that_is_missing(self):
        self.package.delete()
        for field, value, code in (
            ("description", "  ", "description"),
            ("phone", "", "phone"),
            ("address", "", "address"),
            ("price_from", None, "price"),
        ):
            with self.subTest(field=field):
                Business.objects.filter(pk=self.firm.pk).update(**COMPLETE | {field: value})
                self.assertMissing([code])
        Business.objects.filter(pk=self.firm.pk).update(**COMPLETE)
        self.assertMissing([])

    def test_only_a_restaurant_must_give_an_address(self):
        Business.objects.filter(pk=self.firm.pk).update(category="photo", address="")
        self.assertMissing([])

    def test_what_counts_as_a_price(self):
        self.package.delete()
        Business.objects.filter(pk=self.firm.pk).update(price_from=None, price_to=Decimal("90"))
        # Само „до“ не е цена „от“.
        self.assertMissing(["price"])
        hidden = ServicePackage.objects.create(
            business=self.firm, name="Скрита", price=1, is_active=False
        )
        self.assertMissing(["price"])
        ServicePackage.objects.filter(pk=hidden.pk).update(is_active=True)
        self.assertMissing([])
        hidden.delete()

        menu = Menu.objects.create(
            business=self.firm, name="Спряно", price_per_person=50, is_active=False
        )
        self.assertMissing(["price"])
        menu.is_active = True
        menu.save()
        self.assertEqual(VenueFacts.objects.get(business=self.firm).price_per_person_from, 50)
        self.assertMissing([])

    def test_returned_sent_again_and_approved_by_the_team(self):
        self.put("pending")
        self.decide(BusinessStatus.RETURNED)
        self.assertEqual(self.submit().json()["status"], "pending")
        self.decide(BusinessStatus.APPROVED)
        page = self.client.get(self.url("page/")).json()
        self.assertEqual((page["status"], page["is_listed"]), ("approved", True))

    def test_the_state_is_read_under_the_lock(self):
        # Екипът скрива страницата, докато заявката чака реда.
        self.put("draft")
        lock = owner_page.lock_firm

        def after_the_team(user, business_id):
            self.decide(BusinessStatus.HIDDEN)
            return lock(user, business_id)

        with mock.patch.object(owner_page, "lock_firm", side_effect=after_the_team):
            response = self.submit()
        # Отказът връща цялата операция, заедно с „чуждия“ ход в пробата —
        # важното е, че скрита страница не тръгва за одобрение.
        self.assertEqual(response.json()["code"], "page_hidden")
        self.assertNotEqual(self.fresh().status, "pending")


# --- Причината на екипа -------------------------------------------------------------------


class ReasonTests(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def decision(self):
        return self.client.get(self.url("page/")).json()["decision"]

    def test_the_reason_is_shown_while_the_page_is_returned_or_hidden(self):
        self.assertIsNone(self.decision())
        self.put("pending")
        self.decide(BusinessStatus.RETURNED, "Напишете точния адрес.")
        shown = self.decision()
        self.assertEqual(set(shown), {"reason", "decided_at"})
        self.assertEqual(shown["reason"], "Напишете точния адрес.")
        self.client.post(self.url("submit/"))
        self.assertIsNone(self.decision())
        self.decide(BusinessStatus.HIDDEN, "Подвеждаща страница.")
        self.assertEqual(self.decision()["reason"], "Подвеждаща страница.")
        self.decide(BusinessStatus.APPROVED, "Всичко е наред.")
        self.assertIsNone(self.decision())

    def test_only_the_latest_reason_of_this_state_and_never_who(self):
        self.put("pending")
        self.decide(BusinessStatus.RETURNED, "Първа причина")
        self.client.post(self.url("submit/"))
        self.decide(BusinessStatus.RETURNED, "Втора причина")
        AdminAction.record(
            actor=self.moderator,
            action=AdminAction.BUSINESS_OWNER_CHANGED,
            target=self.firm,
            reason="Вътрешна бележка на екипа",
            details="owner: user #1 → user #2",
        )
        response = self.client.get(self.url("page/"))
        self.assertEqual(response.json()["decision"]["reason"], "Втора причина")
        text = response.content.decode()
        for secret in ("Вътрешна", "owner:", "moderator", "Първа причина"):
            self.assertNotIn(secret, text)

    def test_the_letter_about_a_return_says_where_to_correct_it(self):
        self.put("pending")
        self.decide(BusinessStatus.RETURNED)
        (letter,) = django_mail.outbox
        self.assertIn("Поправете я в „Моята фирма“ на сайта", letter.body)

    def test_the_reason_of_another_firm_is_never_shown(self):
        approval.decide(
            self.foreign.pk, BusinessStatus.HIDDEN, actor=self.moderator, reason="Чужда причина"
        )
        self.put("returned")
        self.assertIsNone(self.decision())


# --- Триенето на чернова ------------------------------------------------------------------


class DeleteTests(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def delete(self):
        return self.client.delete(self.url("page/"))

    def assertKept(self, response):
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json()["code"], "page_not_deletable")
        self.assertTrue(Business.objects.filter(pk=self.firm.pk).exists())

    def test_a_draft_that_was_never_sent_goes_with_everything_in_it(self):
        self.put("draft")
        hall = Hall.objects.create(business=self.firm, name="Зала")
        layout = HallLayout.objects.create(hall=hall, name="Маси")
        HallTable.objects.create(layout=layout, label="1", seats=8)
        menu = Menu.objects.create(business=self.firm, name="Меню", price_per_person=40)
        MenuItem.objects.create(menu=menu, name="Салата", course="starter")
        BusyDate.objects.create(business=self.firm, date=self.day)
        response = self.delete()
        self.assertEqual(response.status_code, 204, response.content)
        self.assertFalse(Business.objects.filter(pk=self.firm.pk).exists())
        self.assertFalse(Hall.objects.exists())
        self.assertFalse(VenueFacts.objects.filter(business_id=self.firm.pk).exists())
        self.assertFalse(ServicePackage.objects.filter(business_id=self.firm.pk).exists())
        self.assertTrue(Business.objects.filter(pk=self.foreign.pk).exists())

    def test_every_other_page_stays(self):
        for status in ALL_STATUSES:
            if status == "draft":
                continue
            with self.subTest(status=status):
                self.put(status)
                self.assertKept(self.delete())

    def test_a_draft_that_was_sent_once_stays(self):
        self.put("draft", submitted_at=datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC))
        self.assertIs(self.client.get(self.url("page/")).json()["can_delete"], False)
        self.assertKept(self.delete())

    def test_a_firm_that_something_protects_stays(self):
        self.put("draft")
        with mock.patch.object(Business, "delete", side_effect=ProtectedError("x", set())):
            self.assertKept(self.delete())


class ServiceKindsTests(APITestCase):
    def test_every_open_kind_can_be_added(self):
        setting("firms_per_account", 100)
        self.client.force_authenticate(business_user("vsichko@example.com"))
        closed = {"winery", "drinks_trade", "pyro"}
        for kind in ServiceCategory.values:
            with self.subTest(kind=kind):
                response = self.client.post(
                    NEW_FIRM,
                    {"name": kind, "category": kind, "city": city().slug},
                    format="json",
                )
                self.assertEqual(response.status_code, 400 if kind in closed else 201)
