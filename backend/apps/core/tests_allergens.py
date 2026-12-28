"""Проби за списъка с 14-те алергена (apps/core/allergens.py) и адреса му."""

from django.core.exceptions import ValidationError
from django.test import SimpleTestCase
from django.utils import translation
from rest_framework.test import APITestCase

from .allergens import ALLERGEN_CODES, allergens_with_labels, clean_allergens

# Приложение II на Регламент (ЕС) 1169/2011 — в неговия ред.
ANNEX_II = (
    "gluten",
    "crustaceans",
    "eggs",
    "fish",
    "peanuts",
    "soy",
    "milk",
    "nuts",
    "celery",
    "mustard",
    "sesame",
    "sulphites",
    "lupin",
    "molluscs",
)


class AllergenListTests(SimpleTestCase):
    def test_the_fourteen_of_annex_two_in_its_order(self):
        self.assertEqual(ALLERGEN_CODES, ANNEX_II)

    def test_codes_come_back_in_the_order_of_the_list(self):
        self.assertEqual(clean_allergens(["molluscs", "milk", "gluten"]), ["gluten", "milk", "molluscs"])
        self.assertEqual(clean_allergens([]), [])
        self.assertEqual(clean_allergens(list(reversed(ANNEX_II))), list(ANNEX_II))

    def test_what_is_refused(self):
        for bad, code in (
            (["milk", "chocolate"], "unknown_allergen"),
            (["Milk"], "unknown_allergen"),
            ([""], "unknown_allergen"),
            (["milk", "milk"], "duplicate_allergen"),
            ("milk", "not_a_list"),
            (None, "not_a_list"),
            ({"milk": True}, "not_a_list"),
            ([1], "not_a_list"),
        ):
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError) as caught:
                    clean_allergens(bad)
                self.assertEqual(caught.exception.code, code)

    def test_codes_with_labels(self):
        with translation.override("en"):
            self.assertEqual(
                allergens_with_labels(["milk", "eggs"]),
                [{"code": "eggs", "label": "Eggs"}, {"code": "milk", "label": "Milk"}],
            )
            self.assertEqual(allergens_with_labels([]), [])
            self.assertEqual([row["code"] for row in allergens_with_labels()], list(ANNEX_II))

    def test_every_allergen_has_a_bulgarian_name(self):
        with translation.override("en"):
            english = [row["label"] for row in allergens_with_labels()]
        with translation.override("bg"):
            bulgarian = [row["label"] for row in allergens_with_labels()]
        for name, translated in zip(english, bulgarian, strict=True):
            with self.subTest(name=name):
                self.assertNotEqual(translated, name)
                self.assertRegex(translated, "[а-я]")


class AllergenAddressTests(APITestCase):
    def test_everyone_reads_the_fourteen_in_order(self):
        response = self.client.get("/api/allergens/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["code"] for row in response.json()], list(ANNEX_II))
        self.assertEqual(response.json()[6], {"code": "milk", "label": "Мляко"})

    def test_the_names_follow_the_language_of_the_request(self):
        response = self.client.get("/api/allergens/", HTTP_ACCEPT_LANGUAGE="en")
        self.assertEqual(response.json()[6], {"code": "milk", "label": "Milk"})

    def test_an_old_login_key_does_not_matter(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer nyama-takav-kluch")
        self.assertEqual(self.client.get("/api/allergens/").status_code, 200)

    def test_only_for_reading(self):
        self.assertEqual(self.client.post("/api/allergens/", {}).status_code, 405)
