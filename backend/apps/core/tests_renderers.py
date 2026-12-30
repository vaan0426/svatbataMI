"""Проби за apps/core/renderers.py: половин знак в заявката не бива да чупи отговора."""

import json

from django.test import SimpleTestCase
from django.utils.translation import gettext_lazy as _
from rest_framework import renderers
from rest_framework.settings import api_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.weddings.models import Wedding

from .renderers import JSONRenderer

HALF = "\ud800"


class JSONRendererTests(SimpleTestCase):
    def test_every_address_uses_it(self):
        self.assertEqual(api_settings.DEFAULT_RENDERER_CLASSES, [JSONRenderer])

    def test_an_ordinary_reply_is_the_same_byte_for_byte(self):
        data = {"title": "Калина и Стоян", "rows": [1, None, "€ 🎉 \u2028"], "text": _("Month")}
        for accepted in ("application/json", "application/json; indent=4"):
            with self.subTest(accepted=accepted):
                written = JSONRenderer().render(data, accepted)
                self.assertEqual(written, renderers.JSONRenderer().render(data, accepted))
                self.assertIn("Калина и Стоян".encode(), written)
        self.assertEqual(JSONRenderer().render(None), b"")

    def test_half_a_character_is_written_with_codes(self):
        renderer = JSONRenderer()
        written = renderer.render({"role": [f"Калина {HALF}"]})
        self.assertTrue(written.isascii())
        self.assertEqual(json.loads(written), {"role": [f"Калина {HALF}"]})
        # Следващият отговор пак е с истински букви.
        self.assertIn("Калина".encode(), renderer.render({"title": "Калина"}))


class HalfACharacterTests(APITestCase):
    def refused(self, path, field, **body):
        # json.dumps пише половината знак като код — така го праща и чужда програма.
        response = self.client.post(path, json.dumps(body), content_type="application/json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertEqual(list(response.json()), [field])
        self.assertIsInstance(response.json()[field][0], str)

    def test_registration_answers_400(self):
        good = {
            "email": "nov@example.com",
            "password": "parola-dulga-19",
            "account_kind": "business",
            "role": "venue",
            "accept_terms": True,
        }
        for field in ("role", "account_kind"):
            with self.subTest(field=field):
                self.refused("/api/auth/register/", field, **{**good, field: HALF})
        self.assertFalse(User.objects.exists())

    def test_a_new_wedding_answers_400(self):
        self.client.force_authenticate(make_user("dvoyka@example.com"))
        self.refused("/api/weddings/", "date_form", title="Наша", date_form=HALF)
        self.assertFalse(Wedding.objects.exists())
