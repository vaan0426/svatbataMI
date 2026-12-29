"""Точката на картата, която фирмата поставя сама (PATCH …/page/).

Правилото при запис и търсенето по адрес са в tests_places.py; тук е само пътят
от адреса на собственика до тях. Услугата за адреси е подменена навсякъде.
"""

import json
from unittest import mock

from django.test import override_settings
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts import demo
from apps.accounts.models import User
from apps.core.models import Setting

from .models import Business, City, PlaceSource
from .testing import city
from .tests_owner_page import OwnerData, business_user

# Две точки в София и една в Пловдив.
HERE = (42.690123, 23.320456)
THERE = (42.701, 23.33)
PLOVDIV = (42.15, 24.75)
NOWHERE = (None, None, "")


class PinData(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def patch(self, business=None, **body):
        return self.client.patch(self.url("page/", business), body, format="json")

    def pin(self, place, **body):
        return self.patch(latitude=place[0], longitude=place[1], **body)

    def place(self, business=None):
        rows = Business.objects.values_list("latitude", "longitude", "place_source")
        return rows.get(pk=(business or self.firm).pk)


class OwnerPinTests(PinData):
    def test_a_pin_is_stored_as_placed_by_hand_and_given_back(self):
        response = self.pin(HERE)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.place(), (*HERE, PlaceSource.MANUAL))
        body = response.json()
        self.assertEqual(
            (body["latitude"], body["longitude"], body["place_source"], body["has_location"]),
            (*HERE, "manual", True),
        )
        # Числата може да дойдат и като текст от формата.
        self.assertEqual(self.pin(("42.701", "23.33")).status_code, 200)
        self.assertEqual(self.place(), (*THERE, PlaceSource.MANUAL))

    def test_moving_only_the_pin_does_not_send_an_approved_page_for_a_check(self):
        response = self.pin(HERE)
        body = response.json()
        self.assertEqual((body["status"], body["sent_for_check"]), ("approved", False))
        self.assertIsNone(self.fresh().submitted_at)
        self.assertTrue(Business.objects.approved().filter(pk=self.firm.pk).exists())

    def test_each_refusal_stands_on_the_pin_and_nothing_is_saved(self):
        self.pin(HERE)
        before = self.everything()
        cases = (
            ({"latitude": 42.7}, "place_incomplete"),
            ({"longitude": 23.3}, "place_incomplete"),
            ({"latitude": None}, "place_incomplete"),
            ({"latitude": 42.7, "longitude": ""}, "place_incomplete"),
            # Разменени числа, Атина и нещо, което не е място на земята.
            ({"latitude": 23.3, "longitude": 42.7}, "place_outside_country"),
            ({"latitude": 37.98, "longitude": 23.73}, "place_outside_country"),
            ({"latitude": 142.7, "longitude": 23.3}, "place_outside_country"),
            ({"latitude": PLOVDIV[0], "longitude": PLOVDIV[1]}, "place_too_far"),
        )
        for body, code in cases:
            with self.subTest(body=body):
                response = self.patch(name="Друго име", **body)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json(), {"latitude": [code]})
        for wrong in ("тук", "nan"):
            response = self.patch(latitude=wrong, longitude=23.3)
            self.assertEqual((response.status_code, set(response.json())), (400, {"latitude"}))
        self.assertEqual(self.everything(), before)

    def test_the_pin_is_checked_against_the_town_of_the_same_request(self):
        # Чернова: на одобрена новият град чака (tests_page_changes.py).
        self.put("draft")
        self.assertEqual(self.pin(PLOVDIV).json(), {"latitude": ["place_too_far"]})
        response = self.pin(PLOVDIV, city="plovdiv")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.place(), (*PLOVDIV, PlaceSource.MANUAL))
        self.assertEqual(
            self.pin(HERE, city="plovdiv").json(), {"latitude": ["place_too_far"]}
        )

    def test_a_removed_pin_leaves_the_firm_without_a_place(self):
        for empty in ((None, None), ("", "")):
            with self.subTest(empty=empty):
                self.pin(HERE)
                self.assertEqual(self.pin(empty).status_code, 200)
                self.assertEqual(self.place(), NOWHERE)

    def test_the_same_pin_sent_back_survives_the_other_changes(self):
        self.pin(HERE)
        # Формата праща и точката с всеки запис.
        self.pin(HERE, name="Зала Липите")
        self.pin(HERE, address="  ул.  Липа 1 ")
        self.patch(phone="0888 111 222")
        self.assertEqual(self.place(), (*HERE, PlaceSource.MANUAL))

    def test_a_new_address_or_town_drops_the_old_pin_but_not_a_new_one(self):
        self.put("draft")
        self.pin(HERE)
        self.assertEqual(self.pin(HERE, address="ул. Друга 2").status_code, 200)
        self.assertEqual(self.place(), NOWHERE)
        # Преместена заедно с адреса — печели тя.
        self.pin(THERE, address="ул. Трета 3")
        self.assertEqual(self.place(), (*THERE, PlaceSource.MANUAL))
        # Старата точка е далеч от новия град, но не е поставена за него: пада, не спира записа.
        response = self.pin(THERE, city="plovdiv")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.place(), NOWHERE)

    def test_an_old_pin_outside_the_limit_does_not_stop_another_change(self):
        self.pin(HERE)
        Setting.objects.update_or_create(
            key="place_max_km_from_town", defaults={"value_int": 0}
        )
        self.assertEqual(self.pin(HERE, name="Зала Липите").status_code, 200)
        self.assertEqual(self.place(), (*HERE, PlaceSource.MANUAL))
        self.assertEqual(self.pin(THERE).json(), {"latitude": ["place_too_far"]})

    def test_where_the_place_comes_from_is_never_taken_from_the_owner(self):
        self.patch(place_source="address", is_demo=True)
        self.assertEqual(self.place(), NOWHERE)
        self.pin(HERE, place_source="sample", is_demo=True)
        self.assertEqual(self.place(), (*HERE, PlaceSource.MANUAL))
        self.assertIs(self.fresh().is_demo, False)

    def test_a_foreign_and_a_missing_firm_are_the_same_404(self):
        before = self.everything()
        missing = Business(pk=self.foreign.pk + 1000)
        answers = [
            self.patch(business, latitude=HERE[0], longitude=HERE[1])
            for business in (self.foreign, missing)
        ]
        self.assertEqual([answer.status_code for answer in answers], [404, 404])
        self.assertEqual(answers[0].json(), answers[1].json())
        self.assertEqual(self.everything(), before)

    def test_without_a_confirmed_email_or_a_sign_in_nothing_is_written(self):
        waiting = business_user("chaka@example.com", verified=False)
        Business.objects.filter(pk=self.firm.pk).update(owner=waiting)
        for user, expected in ((waiting, 403), (None, 401)):
            with self.subTest(expected=expected):
                self.login(user)
                self.assertEqual(self.pin(HERE).status_code, expected)
        self.assertEqual(self.place(), NOWHERE)


@override_settings(GEOCODER="nominatim")
class OwnerPinAndLookUpTests(PinData):
    """Заедно с търсенето по адрес — услугата е включена, но подменена."""

    def setUp(self):
        super().setUp()
        row = {
            "lat": str(THERE[0]),
            "lon": str(THERE[1]),
            "place_rank": 30,
            "address": {"road": "Шипка", "house_number": "6"},
        }
        for target, extra in (
            ("apps.directory.geocoder._fetch", {"return_value": json.dumps([row]).encode()}),
            ("apps.directory.places.time.sleep", {}),
        ):
            patcher = mock.patch(target, **extra)
            setattr(self, target.rsplit(".", 1)[1], patcher.start())
            self.addCleanup(patcher.stop)
        # Чернова: на одобрена новият адрес чака и се търси чак след одобрението.
        self.put("draft")

    def save(self, **body):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.patch(**body)
        self.assertEqual(response.status_code, 200, response.content)
        return self.client.get(self.url("page/")).json()

    def test_a_new_address_finds_its_place_and_a_pin_by_hand_wins_over_it(self):
        page = self.save(address="ул. Шипка 6", latitude="", longitude="")
        self.assertEqual((page["latitude"], page["place_source"]), (THERE[0], "address"))
        self.assertIs(page["place_by_address"], True)
        page = self.save(address="ул. Шипка 6", latitude=HERE[0], longitude=HERE[1])
        self.assertEqual((page["latitude"], page["place_source"]), (HERE[0], "manual"))
        # Точката е поставена заедно с нов адрес: по него не се търси.
        page = self.save(address="ул. Нова 7", latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(page["place_source"], "manual")
        self.assertEqual(self._fetch.call_count, 1)

    def test_a_removed_pin_takes_the_place_from_the_address_again(self):
        self.save(address="ул. Шипка 6", latitude=HERE[0], longitude=HERE[1])
        page = self.save(latitude=None, longitude=None)
        self.assertEqual((page["latitude"], page["place_source"]), (THERE[0], "address"))
        self.assertEqual(self._fetch.call_count, 1)

    def test_the_owner_is_told_whether_the_address_is_looked_up_at_all(self):
        self.assertIs(self.client.get(self.url("page/")).json()["place_by_address"], True)
        with override_settings(GEOCODER="off"):
            self.assertIs(self.client.get(self.url("page/")).json()["place_by_address"], False)


class TrialRestaurantPinTests(PinData):
    def test_the_trial_restaurant_sees_its_invented_place_and_cannot_move_it(self):
        demo.seed()
        firm = Business.objects.get(name=demo.DEMO_VENUE_FIRM)
        # С ключ, както на живо: записът на пробния профил се отказва още при входа.
        token = RefreshToken.for_user(User.objects.get(email=demo.DEMO_VENUE_EMAIL))
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
        page = self.client.get(self.url("page/", firm)).json()
        self.assertEqual((page["place_source"], page["place_by_address"]), ("sample", False))
        self.assertIsNotNone(page["latitude"])
        before = self.place(firm)
        response = self.patch(firm, latitude=HERE[0], longitude=HERE[1])
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(self.place(firm), before)


class InactiveTownPinTests(PinData):
    def test_a_firm_in_a_switched_off_town_still_gets_the_centre_of_its_town(self):
        town = city("sofia")
        City.objects.filter(pk=town.pk).update(is_active=False)
        page = self.client.get(self.url("page/")).json()
        self.assertEqual(
            page["city"],
            {
                "slug": "sofia",
                "name": town.name,
                "latitude": town.latitude,
                "longitude": town.longitude,
            },
        )
