"""Проби за условията на ресторанта (VenueTerms): кой ги вижда и пише, какво се
отказва и как „още нищо не е казано“ се различава от истински отговор."""

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Role, User
from apps.accounts.testing import make_user
from apps.directory.models import ServiceCategory
from apps.directory.testing import hide_business, make_business

from .models import VenueTerms

NOT_SAID = {
    "answered": False,
    "own_drinks": "",
    "corkage_unit": "",
    "corkage_fee": None,
    "outside_cake": "",
    "outside_catering": "",
    "outside_food_fee": None,
    "final_count_days": None,
    "has_kitchen": None,
}

FULL = {
    "own_drinks": "fee",
    "corkage_unit": "per_bottle",
    "corkage_fee": "5.50",
    "outside_cake": "fee",
    "outside_catering": "not_allowed",
    "outside_food_fee": "30.00",
    "final_count_days": 7,
    "has_kitchen": True,
}


class TermsData(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("moite@example.com", role=Role.VENUE)
        cls.other_owner = make_user("chuzhdi@example.com", role=Role.VENUE)
        cls.couple = make_user("dvoika@example.com")
        cls.venue = make_business(cls.owner, "Моят ресторант")
        cls.foreign = make_business(cls.other_owner, "Чуждият ресторант")

    def url(self, business=None) -> str:
        return f"/api/businesses/{(business or self.venue).pk}/terms/"

    def login(self, user):
        self.client.force_authenticate(user)

    def put(self, data, business=None, **extra):
        extra.setdefault("format", "json")
        return self.client.put(self.url(business), data, **extra)

    def assert_nothing_saved(self):
        self.assertFalse(VenueTerms.objects.exists())


class OwnerKeepsTermsTests(TermsData):
    def setUp(self):
        self.login(self.owner)

    def test_before_the_first_save_nothing_is_said(self):
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), NOT_SAID)
        self.assert_nothing_saved()

    def test_options_describes_the_address(self):
        for saved in (False, True):
            with self.subTest(saved=saved):
                if saved:
                    self.assertEqual(self.put(FULL).status_code, 200)
                response = self.client.options(self.url())
                self.assertEqual(response.status_code, 200, response.content)
                self.assertIn("own_drinks", response.json()["actions"]["PUT"])
        self.assertEqual(self.client.options(self.url(self.foreign)).status_code, 404)

    def test_save_read_and_replace(self):
        response = self.put(FULL)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {"answered": True, **FULL})
        self.assertEqual(self.client.get(self.url()).json(), {"answered": True, **FULL})
        row = VenueTerms.objects.get(business=self.venue)
        self.assertEqual(row.corkage_fee, Decimal("5.50"))

        # PUT заменя всичко: неизпратеното пак е „не е казано“.
        response = self.put({"own_drinks": "free"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {**NOT_SAID, "answered": True, "own_drinks": "free"})
        self.assertEqual(VenueTerms.objects.filter(business=self.venue).count(), 1)

    def test_what_was_read_can_be_sent_back(self):
        self.assertEqual(self.put(NOT_SAID).status_code, 200)
        self.assertEqual(self.client.get(self.url()).json(), NOT_SAID)

    def test_no_kitchen_is_an_answer(self):
        response = self.put({"has_kitchen": False})
        self.assertEqual(response.json(), {**NOT_SAID, "answered": True, "has_kitchen": False})

    def test_a_form_does_not_turn_the_unsaid_into_no(self):
        response = self.put({"own_drinks": "ask", "corkage_fee": ""}, format="multipart")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {**NOT_SAID, "answered": True, "own_drinks": "ask"})

    def test_one_fee_covers_cake_and_catering(self):
        for cake, catering in (("fee", "fee"), ("ask", "fee"), ("fee", "")):
            with self.subTest(cake=cake, catering=catering):
                sent = {"outside_cake": cake, "outside_catering": catering}
                response = self.put({**sent, "outside_food_fee": "15"})
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json()["outside_food_fee"], "15.00")

    def test_fees_that_do_not_fit_the_answers_are_refused(self):
        cases = (
            ({"own_drinks": "fee"}, {"corkage_fee", "corkage_unit"}),
            ({"own_drinks": "fee", "corkage_fee": "5"}, {"corkage_unit"}),
            ({"own_drinks": "fee", "corkage_unit": "per_guest"}, {"corkage_fee"}),
            ({"own_drinks": "free", "corkage_fee": "5"}, {"corkage_fee"}),
            ({"own_drinks": "ask", "corkage_unit": "per_guest"}, {"corkage_unit"}),
            ({"corkage_fee": "0"}, {"corkage_fee"}),
            ({"outside_cake": "fee"}, {"outside_food_fee"}),
            ({"outside_catering": "fee"}, {"outside_food_fee"}),
            ({"outside_cake": "free", "outside_food_fee": "10"}, {"outside_food_fee"}),
            ({"outside_food_fee": "10"}, {"outside_food_fee"}),
        )
        for sent, fields in cases:
            with self.subTest(sent=sent):
                response = self.put(sent)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(set(response.json()), fields)
        self.assert_nothing_saved()

    def test_the_refusal_is_said_in_bulgarian(self):
        response = self.put({"own_drinks": "fee", "corkage_unit": "per_guest"})
        self.assertEqual(response.json(), {"corkage_fee": ["Напишете колко е таксата „тапа“."]})

    def test_bad_values_are_refused(self):
        fee = {"own_drinks": "fee", "corkage_unit": "per_guest"}
        food = {"outside_cake": "fee"}
        for sent, field in (
            ({"own_drinks": "maybe"}, "own_drinks"),
            ({"outside_cake": "yes"}, "outside_cake"),
            ({"outside_catering": "yes"}, "outside_catering"),
            ({**fee, "corkage_unit": "per_table"}, "corkage_unit"),
            ({**fee, "corkage_fee": "-1"}, "corkage_fee"),
            ({**fee, "corkage_fee": "1.234"}, "corkage_fee"),
            ({**food, "outside_food_fee": "-1"}, "outside_food_fee"),
            ({**food, "outside_food_fee": 10**12}, "outside_food_fee"),
            ({"final_count_days": 0}, "final_count_days"),
            ({"final_count_days": -3}, "final_count_days"),
            ({"final_count_days": 366}, "final_count_days"),
            ({"final_count_days": "седем"}, "final_count_days"),
            ({"has_kitchen": "сигурно"}, "has_kitchen"),
        ):
            with self.subTest(sent=sent):
                response = self.put(sent)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(field, response.json())
        self.assertEqual(self.put([1]).status_code, 400)
        self.assert_nothing_saved()

    def test_a_refused_change_leaves_the_saved_terms(self):
        self.put(FULL)
        self.assertEqual(self.put({"own_drinks": "fee"}).status_code, 400)
        self.assertEqual(self.client.get(self.url()).json(), {"answered": True, **FULL})

    def test_only_get_and_put(self):
        for method in ("post", "patch", "delete"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(self.url(), {}, format="json")
                self.assertEqual(response.status_code, 405)

    def test_only_a_venue_can_have_terms(self):
        studio = make_business(self.owner, "Студио", ServiceCategory.PHOTO)
        response = self.put({"has_kitchen": True}, studio)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(
            response.json(), {"business": ["Само ресторант или зала може да има условия."]}
        )
        self.assert_nothing_saved()

    def test_the_owner_keeps_terms_before_approval(self):
        hide_business(self.venue)
        self.assertEqual(self.put(FULL).status_code, 200)
        self.assertEqual(self.client.get(self.url()).json(), {"answered": True, **FULL})


class WhoMayWriteTests(TermsData):
    def test_without_a_sign_in_nothing_is_written(self):
        self.assertEqual(self.put(FULL).status_code, 401)
        self.assert_nothing_saved()

    def test_foreign_and_missing_firms_sound_the_same(self):
        for user in (self.owner, self.couple):
            with self.subTest(user=user.email):
                self.login(user)
                foreign = self.put(FULL, self.foreign)
                missing = self.client.put(
                    "/api/businesses/999999/terms/", FULL, format="json"
                )
                self.assertEqual(foreign.status_code, 404)
                self.assertEqual(missing.status_code, 404)
                self.assertEqual(missing.json(), foreign.json())
        self.assert_nothing_saved()

    def test_without_a_confirmed_email_the_owner_only_looks(self):
        User.objects.filter(pk=self.owner.pk).update(email_verified_at=None)
        self.login(User.objects.get(pk=self.owner.pk))
        response = self.put(FULL)
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assert_nothing_saved()

    def test_the_demo_profile_is_refused(self):
        demo_owner = make_user("probna-zala@svatbatami.example", role=Role.VENUE)
        venue = make_business(demo_owner, "Примерен ресторант")
        token = RefreshToken.for_user(demo_owner).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        response = self.put(FULL, venue)
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(self.client.get(self.url(venue)).status_code, 200)
        self.assert_nothing_saved()


class PublicReadTests(TermsData):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        VenueTerms.objects.create(business=cls.venue, own_drinks="free", final_count_days=10)

    def shown(self):
        return {**NOT_SAID, "answered": True, "own_drinks": "free", "final_count_days": 10}

    def test_everyone_reads_the_terms_of_a_shown_firm(self):
        for user in (None, self.couple, self.other_owner):
            with self.subTest(user=user and user.email):
                self.login(user)
                response = self.client.get(self.url())
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json(), self.shown())
                self.assertEqual(self.client.head(self.url()).status_code, 200)

    def test_a_firm_without_terms_says_nothing(self):
        self.assertEqual(self.client.get(self.url(self.foreign)).json(), NOT_SAID)
        self.assertEqual(VenueTerms.objects.count(), 1)

    def test_a_hidden_and_a_missing_firm_are_the_same_404(self):
        hide_business(self.venue)
        missing = self.client.get("/api/businesses/999999/terms/")
        self.assertEqual(missing.status_code, 404)
        for user in (None, self.couple, self.other_owner):
            with self.subTest(user=user and user.email):
                self.login(user)
                response = self.client.get(self.url())
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), missing.json())

    def test_a_firm_that_is_no_longer_a_venue_shows_no_terms(self):
        type(self.venue).objects.filter(pk=self.venue.pk).update(category=ServiceCategory.PHOTO)
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), NOT_SAID)


class VenueTermsModelTests(TermsData):
    """Правилата важат и за таблото: то проверява с full_clean."""

    def test_the_same_rules_hold_outside_the_api(self):
        for values, fields in (
            ({"own_drinks": "fee"}, {"corkage_fee", "corkage_unit"}),
            ({"corkage_fee": Decimal("5")}, {"corkage_fee"}),
            ({"outside_catering": "fee"}, {"outside_food_fee"}),
            ({"final_count_days": 0}, {"final_count_days"}),
        ):
            with self.subTest(values=values):
                with self.assertRaises(ValidationError) as raised:
                    VenueTerms(business=self.venue, **values).full_clean()
                self.assertEqual(set(raised.exception.message_dict), fields)
        VenueTerms(business=self.venue).full_clean()

    def test_only_a_venue(self):
        studio = make_business(self.owner, "Студио", ServiceCategory.PHOTO)
        with self.assertRaises(ValidationError) as raised:
            VenueTerms(business=studio).full_clean()
        self.assertIn("business", raised.exception.message_dict)

    def test_one_row_per_firm(self):
        VenueTerms.objects.create(business=self.venue)
        with self.assertRaises(IntegrityError), transaction.atomic():
            VenueTerms.objects.create(business=self.venue)


class VenueTermsAdminTests(TermsData):
    def setUp(self):
        admin = User.objects.create_superuser(email="glaven@example.com", password="x-12345-parola")
        self.client.force_login(admin)

    def send(self, **values):
        data = {name: "" for name in NOT_SAID if name not in ("answered", "has_kitchen")}
        data.update(business=self.venue.pk, has_kitchen="unknown", **values)
        return self.client.post("/admin/venues/venueterms/add/", data)

    def test_the_team_adds_terms_and_sees_them_listed(self):
        response = self.send(own_drinks="fee", corkage_unit="per_guest", corkage_fee="3")
        self.assertEqual(response.status_code, 302, response.content)
        row = VenueTerms.objects.get(business=self.venue)
        self.assertIsNone(row.has_kitchen)
        listed = self.client.get("/admin/venues/venueterms/")
        self.assertContains(listed, "Моят ресторант")

    def test_the_admin_refuses_a_fee_without_an_amount(self):
        response = self.send(own_drinks="fee")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.context["adminform"].form.errors), {"corkage_fee", "corkage_unit"}
        )
        self.assert_nothing_saved()
