"""Отговорите от въпросите за сватбата минават по правилата на самата сватба."""

from datetime import timedelta
from unittest import mock

from django.utils import timezone
from rest_framework import serializers
from rest_framework.test import APITestCase

from apps.accounts.testing import make_user

from . import from_answers
from .create import ActiveWeddingExists, PersonalAccountRequired
from .models import Wedding


def ahead(days=200):
    return timezone.localdate() + timedelta(days=days)


class AnswersRulesTests(APITestCase):
    def setUp(self):
        self.user = make_user("maria@example.com")

    def test_answers_follow_the_rules_of_a_wedding(self):
        day = ahead().isoformat()
        bad = [
            {"guests_from": 80},
            {"guests_from": 90, "expected_guests": 80},
            {"budget_from": 100},
            {"budget_from": 200, "budget_total": 100},
            {"date_form": "dates", "date_choices": [day]},
            {"date_form": "seasons", "date_choices": ["2001-summer"]},
            {"date_form": "period", "date_from": day, "date_to": day},
            {"date": "2001-05-31", "date_month_only": True},
            {"city": "no-such-town"},
            {"expected_guests": -1},
        ]
        self.client.force_authenticate(self.user)
        for data in bad:
            with self.subTest(data=data):
                answers = {"title": "Нашата сватба", **data}
                refused = self.client.post("/api/weddings/", answers, format="json")
                self.assertEqual(refused.status_code, 400)
                with self.assertRaises(serializers.ValidationError) as caught:
                    from_answers.cleaned(answers)
                self.assertEqual(set(caught.exception.detail), set(refused.json()))
                self.assertEqual(set(from_answers.problems(answers)), set(refused.json()))
        self.assertFalse(Wedding.objects.exists())

    def test_cleaned_answers_are_plain_and_can_be_checked_again(self):
        day = ahead()
        for when in (
            {"date": day.isoformat()},
            {"date": day.isoformat(), "date_month_only": True},
            {"date_form": "dates", "date_choices": [day.isoformat(), ahead(210).isoformat()]},
            {"date_form": "period", "date_from": day.isoformat(), "date_to": ahead(230).isoformat()},
            {"date_form": "seasons", "date_choices": [f"{day.year + 1}-summer"]},
        ):
            with self.subTest(when=when):
                data = from_answers.cleaned(
                    {"title": "Нашата сватба", "budget_total": 9000, "owner": 999, **when}
                )
                self.assertNotIn("owner", data)
                self.assertEqual(from_answers.cleaned(data), data)
                self.assertEqual(from_answers.problems(data), {})

    def test_a_passed_exact_day_is_not_made(self):
        data = {"title": "Нашата сватба", "date": ahead(-3).isoformat()}
        self.assertIn("date", from_answers.problems(data))
        with self.assertRaises(serializers.ValidationError):
            from_answers.make(self.user, data)
        self.assertFalse(Wedding.objects.exists())

    def test_the_passed_day_is_judged_by_the_country_of_the_settings(self):
        data = {"title": "Нашата сватба", "date": ahead().isoformat()}
        with (
            self.settings(DEFAULT_COUNTRY="RO"),
            mock.patch.object(from_answers, "Wedding", wraps=Wedding) as judged,
        ):
            self.assertEqual(from_answers.problems(data), {})
        self.assertEqual(judged.call_args.kwargs["country"], "RO")

    def test_only_one_active_wedding_of_a_personal_account(self):
        wedding = from_answers.make(self.user, {"title": "Нашата сватба"})
        self.assertEqual(wedding.owner, self.user)
        with self.assertRaises(ActiveWeddingExists):
            from_answers.make(self.user, {"title": "Втора"})
        firm = make_user("firm@example.com", account_kind="business")
        with self.assertRaises(PersonalAccountRequired):
            from_answers.make(firm, {"title": "Нашата сватба"})
