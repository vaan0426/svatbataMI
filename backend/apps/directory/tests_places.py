"""Мястото на фирмата на картата от адреса ѝ (places.py, geocoder.py).

Истинската услуга не се пита никога: пробите подменят geocoder._fetch и
time.sleep, а при пробите самият _fetch отказва (виж GuardTests).
"""

import json
import os
from datetime import timedelta
from unittest import mock
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, unquote_plus, urlsplit

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from apps.accounts import demo
from apps.accounts.models import Role, User
from apps.accounts.testing import make_staff
from apps.core.models import Setting
from config.settings import env_geocoder, env_geocoder_url

from . import geocoder, places
from .models import Business, City, LookupOutcome, PlaceLookup, PlaceSource
from .testing import city, make_business

ADDRESS = "ул. „Шипка“ 6"
OTHER_ADDRESS = "бул. Витоша 15"
# Две точки в София, близо до центъра.
HERE = (42.690123, 23.320456)
THERE = (42.701, 23.33)
NOWHERE = (None, None, "")
LOGGER = "apps.directory.places"


def row(latitude=HERE[0], longitude=HERE[1], rank=30, number="6", road="Шипка",
        **extra) -> dict:
    """Един резултат — като на Nominatim (jsonv2 с addressdetails). Без `number`
    адресът на резултата е без номер, без `road` — без улица."""
    address = {"city": "София", "country_code": "bg"}
    if road:
        address["road"] = road
    if number:
        address["house_number"] = number
    return {"lat": str(latitude), "lon": str(longitude), "place_rank": rank,
            "address": address, **extra}


def answers(*rows) -> bytes:
    return json.dumps(list(rows)).encode()


def answer(latitude=HERE[0], longitude=HERE[1], rank=30, number="6", road="Шипка") -> bytes:
    """Отговор на услугата с един резултат."""
    return answers(row(latitude, longitude, rank, number, road))


def http_error(code: int) -> HTTPError:
    return HTTPError("https://geocoder.invalid/search?q=x", code, "no", {}, None)


@override_settings(GEOCODER="nominatim")
class LookUpTestCase(TestCase):
    """Основа: услугата е включена, но подменена, и нищо не чака."""

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(
            email="zala@example.com", role=Role.VENUE, phone="0888123456"
        )

    def setUp(self):
        self.fetch = self.patch("apps.directory.geocoder._fetch", return_value=answer())
        self.sleep = self.patch("apps.directory.places.time.sleep")

    def patch(self, target, **kwargs):
        patcher = mock.patch(target, **kwargs)
        mocked = patcher.start()
        self.addCleanup(patcher.stop)
        return mocked

    def new_firm(self, name="Ресторант Липите", **extra):
        extra.setdefault("address", ADDRESS)
        with self.captureOnCommitCallbacks(execute=True):
            firm = make_business(self.owner, name, **extra)
        firm.refresh_from_db()
        return firm

    def save(self, firm, update_fields=None, **changes):
        for name, value in changes.items():
            setattr(firm, name, value)
        with self.captureOnCommitCallbacks(execute=True):
            firm.save(update_fields=update_fields)
        firm.refresh_from_db()
        return firm

    def place(self, firm):
        row = Business.objects.values_list("latitude", "longitude", "place_source")
        return row.get(pk=firm.pk)

    def queries(self) -> list[str]:
        """Какво е питано, по реда."""
        return [parse_qs(urlsplit(call.args[0]).query)["q"][0] for call in self.fetch.call_args_list]

    def outcomes(self) -> list[str]:
        return list(PlaceLookup.objects.order_by("id").values_list("outcome", flat=True))


class SaveRuleTests(LookUpTestCase):
    """Кога мястото се търси, кога остава и кога печели точката, поставена на ръка."""

    def test_a_new_firm_with_an_address_is_looked_up_once(self):
        firm = self.new_firm()
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.queries(), ["ул. Шипка 6, София"])
        self.assertEqual(self.outcomes(), [LookupOutcome.FOUND])

    def test_the_place_is_rounded_to_six_decimals(self):
        self.fetch.return_value = answer("42.69012345678", "23.32045649999")
        self.assertEqual(self.place(self.new_firm())[:2], (42.690123, 23.320456))

    def test_saving_again_asks_nothing(self):
        firm = self.new_firm()
        self.save(firm)
        self.save(firm, name="Друго име")
        self.save(firm, update_fields=["address"])
        self.assertEqual(self.fetch.call_count, 1)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_a_new_firm_without_an_address_is_not_looked_up(self):
        for address in ("", "   "):
            with self.subTest(address=address):
                self.assertEqual(self.place(self.new_firm(address=address)), NOWHERE)
        self.fetch.assert_not_called()

    def test_a_changed_address_clears_the_place_and_looks_the_new_one_up(self):
        firm = self.new_firm()
        self.fetch.return_value = answer(*THERE, number="15", road="бул. Витоша")
        self.save(firm, address=OTHER_ADDRESS)
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.ADDRESS))
        self.assertEqual(self.queries()[-1], "бул. Витоша 15, София")

    def test_a_changed_town_is_looked_up_again(self):
        firm = self.new_firm()
        self.fetch.return_value = answer(42.15, 24.75)
        self.save(firm, city=city("plovdiv"))
        self.assertEqual(self.place(firm), (42.15, 24.75, PlaceSource.ADDRESS))
        self.assertEqual(self.queries()[-1], "ул. Шипка 6, Пловдив")

    def test_extra_spaces_in_the_address_are_not_a_change(self):
        firm = self.new_firm(latitude=THERE[0], longitude=THERE[1])
        self.save(firm, address=f"  {ADDRESS.replace(' ', '  ')} ")
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))
        self.fetch.assert_not_called()

    def test_typed_numbers_are_a_pin_placed_by_hand(self):
        firm = self.new_firm()
        self.save(firm, latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_new_firm_with_both_numbers_is_not_looked_up(self):
        firm = self.new_firm(latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))
        self.fetch.assert_not_called()

    def test_a_new_address_drops_the_old_pin(self):
        firm = self.new_firm(latitude=THERE[0], longitude=THERE[1])
        self.fetch.return_value = answer(number="15", road="бул. Витоша")
        self.save(firm, address=OTHER_ADDRESS)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_pin_sent_together_with_a_new_address_wins(self):
        firm = self.new_firm()
        self.save(firm, address=OTHER_ADDRESS, latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_removed_pin_takes_the_place_from_the_saved_answer(self):
        firm = self.new_firm()
        self.save(firm, latitude=THERE[0], longitude=THERE[1])
        self.save(firm, latitude=None, longitude=None)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_half_a_place_is_not_a_pin(self):
        firm = self.new_firm(address="", latitude=THERE[0])
        self.assertEqual(self.place(firm), (THERE[0], None, ""))
        self.save(firm)
        self.assertEqual(self.place(firm), (THERE[0], None, ""))
        self.save(firm, latitude=None, longitude=THERE[1])
        self.assertEqual(self.place(firm), (None, THERE[1], ""))
        self.fetch.assert_not_called()
        # Нов адрес: половината отпада и мястото идва от адреса.
        self.save(firm, address=ADDRESS)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_the_same_pin_sent_back_rounded_stays_looked_up(self):
        firm = self.new_firm()
        self.save(firm, latitude=HERE[0] + 0.000001, longitude=HERE[1] - 0.000001)
        self.assertEqual(self.place(firm)[2], PlaceSource.ADDRESS)
        self.save(firm, latitude=HERE[0] + 0.00001)
        self.assertEqual(self.place(firm)[2], PlaceSource.MANUAL)
        self.assertEqual(self.fetch.call_count, 1)

    def test_numbers_given_as_text_are_understood(self):
        firm = self.new_firm(latitude=str(THERE[0]), longitude=str(THERE[1]))
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))

    def test_update_fields_without_the_watched_ones_reads_and_changes_nothing(self):
        firm = self.new_firm()
        firm.status = "hidden"
        firm.address = "незаписан адрес"
        firm.latitude = None
        with self.captureOnCommitCallbacks() as callbacks, self.assertNumQueries(1):
            firm.save(update_fields=["status", "updated_at"])
        self.assertEqual(callbacks, [])
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_update_fields_with_the_address_saves_the_place_too(self):
        firm = self.new_firm()
        firm.address = OTHER_ADDRESS
        self.fetch.return_value = answer(number="15", road="бул. Витоша")
        with self.captureOnCommitCallbacks() as callbacks:
            firm.save(update_fields=["address"])
        # Старата точка пада още със записа, не чак когато дойде отговорът.
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertEqual(len(callbacks), 1)
        callbacks[0]()
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_the_answer_for_the_old_address_cannot_stay_with_the_new_one(self):
        with self.captureOnCommitCallbacks():
            firm = make_business(self.owner, "Зала", address=ADDRESS)
        settle = places.settle_place

        def then_the_old_answer_comes(business, update_fields=None):
            result = settle(business, update_fields)
            # Между прочетеното и записа търсенето по стария адрес свършва.
            places.look_up(firm.pk)
            self.fetch.return_value = answer(*THERE, number="15", road="бул. Витоша")
            return result

        with mock.patch("apps.directory.places.settle_place", then_the_old_answer_comes):
            self.save(firm, update_fields=["address"], address=OTHER_ADDRESS)
        self.assertEqual(self.queries(), ["ул. Шипка 6, София", "бул. Витоша 15, София"])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.ADDRESS))

    def test_update_fields_with_the_numbers_saves_the_source_too(self):
        firm = self.new_firm()
        self.save(firm, update_fields=["latitude", "longitude"], latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))

    def test_an_unsaved_change_outside_update_fields_is_not_counted(self):
        firm = self.new_firm()
        firm.address = "незаписан адрес"
        self.save(firm, update_fields=["city"])
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_partly_loaded_firm_keeps_its_place(self):
        firm = self.new_firm()
        partly = Business.objects.only("name").get(pk=firm.pk)
        partly.name = "Друго име"
        with self.captureOnCommitCallbacks(execute=True):
            partly.save()
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_copy_read_before_the_answer_does_not_lose_the_place(self):
        with self.captureOnCommitCallbacks():
            firm = make_business(self.owner, "Зала", address=ADDRESS)
        stale = Business.objects.get(pk=firm.pk)
        places.look_up(firm.pk)
        self.save(stale, phone="0888 1")
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_nothing_is_asked_before_the_change_is_final(self):
        with self.captureOnCommitCallbacks() as callbacks:
            make_business(self.owner, "Зала", address=ADDRESS)
        self.assertEqual(len(callbacks), 1)
        self.fetch.assert_not_called()

    def test_a_change_that_is_rolled_back_asks_nothing(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with self.assertRaises(ZeroDivisionError), transaction.atomic():
                make_business(self.owner, "Зала", address=ADDRESS)
                1 / 0
        self.assertEqual(callbacks, [])
        self.fetch.assert_not_called()
        self.assertFalse(PlaceLookup.objects.exists())


class AnswerTests(LookUpTestCase):
    """Кой отговор се приема. Записът на фирмата остава при всеки."""

    def check(self, outcome, *, body=None, error=None, kind=None):
        PlaceLookup.objects.all().delete()
        self.fetch.side_effect = error
        self.fetch.return_value = body
        address = f"ул. Проба {Business.objects.count() + 6}"
        with self.assertLogs(LOGGER) if kind else self.assertNoLogs(LOGGER) as logs:
            firm = self.new_firm(address=address)
        self.assertEqual(firm.address, address)
        self.assertEqual(self.place(firm), NOWHERE)
        # Двата въпроса: редът на търсенето носи изхода.
        lookups = PlaceLookup.objects.filter(repeat=False)
        self.assertEqual([lookup.outcome for lookup in lookups], [outcome])
        if kind:
            (line,) = logs.output
            self.assertIn(f"№{firm.pk}", line)
            self.assertIn(kind, line)
            self.assertNotIn("Проба", line)

    def test_nothing_found(self):
        self.check(LookupOutcome.NOT_FOUND, body=b"[]")

    def test_only_a_town_or_a_quarter_is_refused(self):
        for rank in (8, 16, 20, 25):
            with self.subTest(rank=rank):
                number = str(Business.objects.count() + 6)
                body = answer(rank=rank, number=number)
                self.check(LookupOutcome.REFUSED, body=body)

    def test_a_street_is_accepted(self):
        self.fetch.return_value = answer(rank=26)
        self.assertEqual(self.place(self.new_firm())[2], PlaceSource.ADDRESS)

    def test_a_place_far_from_the_town_is_refused(self):
        self.check(LookupOutcome.REFUSED, body=answer(42.69, 24.5))
        self.assertEqual(self.fetch.call_args.args[0].count("q="), 1)

    def test_a_place_outside_the_country_is_refused(self):
        border = City.objects.create(slug="granitsa", name="Граница", latitude=41.3, longitude=23.3)
        self.fetch.return_value = answer(41.1, 23.3)
        firm = self.new_firm(city=border)
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertEqual(self.outcomes()[0], LookupOutcome.REFUSED)

    def test_the_distance_allowed_is_a_number_of_the_team(self):
        Setting.objects.filter(key="place_max_km_from_town").update(value_int=1)
        self.check(LookupOutcome.REFUSED, body=answer(42.72, 23.36))

    def test_an_answer_that_cannot_be_read(self):
        bodies = (
            b"<html>busy</html>",
            b'{"error": "no"}',
            b'[{"lat": "42.69", "lon": "23.32"}]',
            b'[{"lat": "nan", "lon": "23.32", "place_rank": 30}]',
            b'[{"lat": "north", "lon": "23.32", "place_rank": 30}]',
            b'[{"lat": "42.69", "lon": "23.32", "place_rank": 30, "address": "Sofia"}]',
            b"[null]",
            b"\xff\xfe",
        )
        for body in bodies:
            with self.subTest(body=body):
                self.check(LookupOutcome.FAILED, body=body, kind="broken answer")

    def test_a_huge_answer_is_not_read(self):
        body = b" " * geocoder.MAX_BYTES + answer()
        self.check(LookupOutcome.FAILED, body=body, kind="answer too large")

    def test_the_service_does_not_answer(self):
        cases = (
            (TimeoutError(), "TimeoutError"),
            (URLError(OSError("no route")), "URLError"),
            (http_error(429), "HTTP 429"),
            (http_error(503), "HTTP 503"),
            # Пренасочване не се следва.
            (http_error(301), "HTTP 301"),
            (UnicodeEncodeError("ascii", "ул. Проба", 0, 1, "no"), "UnicodeEncodeError"),
        )
        for error, kind in cases:
            with self.subTest(kind=kind):
                self.check(LookupOutcome.FAILED, error=error, kind=kind)

    def test_a_crash_inside_the_look_up_stays_out_of_the_save(self):
        self.patch("apps.directory.places._ask", side_effect=ZeroDivisionError(ADDRESS))
        with self.assertLogs(LOGGER) as logs:
            firm = self.new_firm()
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertIn("ZeroDivisionError", logs.output[0])
        self.assertNotIn("Шипка", logs.output[0])


class SavedAnswerTests(LookUpTestCase):
    def test_the_same_address_of_another_firm_is_not_asked_again(self):
        self.new_firm()
        second = self.new_firm("Втора зала", address="ул. Шипка №6, гр. София")
        self.assertEqual(self.place(second), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_nothing_found_and_refused_are_remembered_too(self):
        for body in (b"[]", answer(rank=12)):
            with self.subTest(body=body):
                PlaceLookup.objects.all().delete()
                self.fetch.reset_mock()
                self.fetch.return_value = body
                first = self.new_firm()
                self.save(first)
                self.assertEqual(self.place(self.new_firm("Втора")), NOWHERE)
                # Двата въпроса на първото търсене и нито един след него.
                self.assertEqual(self.fetch.call_count, 2)

    def test_a_failure_is_asked_again_when_the_address_is_saved_again(self):
        self.fetch.side_effect = TimeoutError()
        with self.assertLogs(LOGGER):
            firm = self.new_firm()
        self.fetch.side_effect = None
        # Запис, който не е на адреса, не пита.
        self.save(firm, update_fields=["is_demo"])
        self.assertEqual(self.fetch.call_count, 1)
        self.save(firm)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 2)

    def test_a_look_up_that_never_finished_blocks_nothing(self):
        # Сървърът е заспал по средата: редът е останал „без отговор“.
        with self.captureOnCommitCallbacks():
            firm = make_business(self.owner, "Зала", address=ADDRESS)
        PlaceLookup.objects.create(
            business=firm, city=firm.city, query="ул. Шипка 6, София", slot=1
        )
        self.save(firm)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_a_pin_placed_while_the_look_up_runs_is_not_overwritten(self):
        def meanwhile(*args):
            firm = Business.objects.get()
            firm.latitude, firm.longitude = THERE
            firm.save()
            return answer()

        self.fetch.side_effect = meanwhile
        firm = self.new_firm()
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))

    def test_an_address_changed_while_the_look_up_runs_is_not_given_the_old_place(self):
        def meanwhile(*args):
            Business.objects.update(address=OTHER_ADDRESS)
            return answer()

        self.fetch.side_effect = meanwhile
        self.assertEqual(self.place(self.new_firm()), NOWHERE)


class SameNameTownTests(LookUpTestCase):
    """Имената на градовете не са уникални: Бяла има и край Варна, и край Русе."""

    ADDRESS = "ул. Хан Аспарух 1"
    BY_VARNA = (42.875, 27.889)
    BY_RUSE = (43.461, 25.731)

    def setUp(self):
        super().setUp()
        self.by_varna = City.objects.create(
            slug="byala-varna", name="Бяла", latitude=42.874, longitude=27.888
        )
        self.by_ruse = City.objects.create(
            slug="byala-ruse", name="Бяла", latitude=43.46, longitude=25.73
        )

    def firm_in(self, town, name="Зала"):
        return self.new_firm(name, city=town, address=self.ADDRESS)

    def test_a_found_place_stays_in_its_own_town(self):
        self.fetch.return_value = answer(*self.BY_VARNA, number="1")
        first = self.firm_in(self.by_varna)
        self.fetch.return_value = answer(*self.BY_RUSE, number="1")
        second = self.firm_in(self.by_ruse, "Втора")
        self.assertEqual(self.place(first), (*self.BY_VARNA, PlaceSource.ADDRESS))
        self.assertEqual(self.place(second), (*self.BY_RUSE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 2)
        # В същия град отговорът пак се ползва, без нова заявка.
        third = self.firm_in(self.by_ruse, "Трета")
        self.assertEqual(self.place(third), (*self.BY_RUSE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 2)

    def test_nothing_found_in_one_town_does_not_block_the_other(self):
        for body in (b"[]", answer(rank=12, number="1")):
            with self.subTest(body=body):
                PlaceLookup.objects.all().delete()
                self.fetch.return_value = body
                self.firm_in(self.by_varna)
                self.fetch.return_value = answer(*self.BY_RUSE, number="1")
                second = self.firm_in(self.by_ruse, "Втора")
                self.assertEqual(self.place(second), (*self.BY_RUSE, PlaceSource.ADDRESS))

    def test_a_firm_that_moves_does_not_take_its_old_answer_along(self):
        self.fetch.return_value = answer(*self.BY_VARNA, number="1")
        firm = self.firm_in(self.by_varna)
        self.fetch.return_value = answer(*self.BY_RUSE, number="1")
        self.save(firm, city=self.by_ruse)
        self.assertEqual(self.place(firm), (*self.BY_RUSE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 2)

    def test_a_saved_place_is_checked_again_before_it_is_written(self):
        self.new_firm()
        Setting.objects.filter(key="place_max_km_from_town").update(value_int=0)
        second = self.new_firm("Втора")
        self.assertEqual(self.place(second), NOWHERE)
        self.assertEqual(self.fetch.call_count, 1)


class GateTests(LookUpTestCase):
    """Една заявка на две секунди за всички и дневна граница за фирма."""

    def setUp(self):
        super().setUp()
        self.patch("apps.directory.places.time.time", return_value=1000.5)

    def test_every_look_up_gets_its_own_window_and_waits_for_it(self):
        self.new_firm()
        self.fetch.return_value = answer(number="15", road="бул. Витоша")
        self.new_firm("Втора", address=OTHER_ADDRESS)
        slots = list(PlaceLookup.objects.order_by("id").values_list("slot", flat=True))
        self.assertEqual(slots, [501, 502])
        self.assertEqual([call.args for call in self.sleep.call_args_list], [(1.5,), (3.5,)])

    def test_with_ten_windows_taken_nothing_is_sent(self):
        other = make_business(self.owner, "Друга")
        for slot in range(501, 511):
            PlaceLookup.objects.create(
                business=other, city=other.city, query=f"q{slot}", slot=slot
            )
        with self.assertLogs(LOGGER) as logs:
            firm = self.new_firm()
        self.fetch.assert_not_called()
        self.sleep.assert_not_called()
        self.assertIn("no free window", logs.output[0])
        lookup = firm.place_lookups.get()
        self.assertEqual((lookup.slot, lookup.outcome), (None, LookupOutcome.FAILED))

    def test_one_firm_has_a_limit_for_the_day(self):
        Setting.objects.filter(key="place_lookups_per_firm_day").update(value_int=2)
        firm = self.new_firm()
        self.fetch.return_value = answer(number="2")
        self.save(firm, address="ул. Втора 2")
        self.fetch.return_value = answer(number="3")
        self.save(firm, address="ул. Трета 3")
        self.assertEqual(self.fetch.call_count, 2)
        self.assertEqual(self.place(firm), NOWHERE)
        # Друга фирма не плаща за нея.
        self.fetch.return_value = answer(number="4")
        self.new_firm("Друга", address="ул. Четвърта 4")
        self.assertEqual(self.fetch.call_count, 3)
        # След денонощието пак може.
        PlaceLookup.objects.update(asked_at=timezone.now() - timedelta(hours=25))
        self.fetch.return_value = answer(number="3")
        self.save(firm)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_zero_a_day_means_never(self):
        Setting.objects.filter(key="place_lookups_per_firm_day").update(value_int=0)
        self.new_firm()
        self.fetch.assert_not_called()


class MissedWindowTests(LookUpTestCase):
    """Заявка тръгва само в своя прозорец — с часовник, който върви."""

    def setUp(self):
        super().setUp()
        self.now = 1000.5
        self.late = []
        self.sent = []
        self.patch("apps.directory.places.time.time", side_effect=lambda: self.now)
        self.sleep.side_effect = self.wake_up
        self.fetch.side_effect = self.send

    def wake_up(self, seconds):
        self.now += seconds + (self.late.pop(0) if self.late else 0)

    def send(self, url, *args):
        self.sent.append(self.now)
        if "15" in unquote_plus(url):
            return answer(number="15", road="бул. Витоша")
        return answer()

    def slots(self):
        return list(PlaceLookup.objects.order_by("id").values_list("slot", flat=True))

    def test_a_window_missed_while_the_row_was_being_written(self):
        write = PlaceLookup.save

        def slow_the_first_time(row, *args, **kwargs):
            first = row.pk is None and not PlaceLookup.objects.exists()
            write(row, *args, **kwargs)
            if first:
                # Базата е била заета: прозорец 501 (1002–1004) вече е минал.
                self.now = 1005.5

        with mock.patch.object(PlaceLookup, "save", autospec=True) as save:
            save.side_effect = slow_the_first_time
            self.new_firm()
            self.new_firm("Втора", address=OTHER_ADDRESS)
        self.assertEqual(self.sent, [1006.0, 1008.0])
        self.assertEqual(self.slots(), [503, 504])

    def test_a_thread_that_wakes_up_too_late_takes_a_new_window(self):
        self.late = [5]
        firm = self.new_firm()
        self.assertEqual(self.sent, [1008.0])
        self.assertEqual(self.slots(), [504])
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_a_little_late_is_still_inside_the_window(self):
        self.late = [0.9]
        self.new_firm()
        self.assertEqual(self.slots(), [501])
        self.assertEqual(len(self.sent), 1)

    def test_more_than_a_second_late_is_too_close_to_the_next_window(self):
        self.late = [1.1]
        self.new_firm()
        self.assertEqual(self.slots(), [502])
        self.assertEqual(self.sent, [1004.0])

    def test_always_late_nothing_is_sent(self):
        self.late = [5] * 20
        with self.assertLogs(LOGGER) as logs:
            firm = self.new_firm()
        self.assertEqual(self.sent, [])
        self.assertLessEqual(self.sleep.call_count, places.WINDOWS_TO_TRY)
        self.assertIn("no free window", logs.output[0])
        lookup = firm.place_lookups.get()
        self.assertEqual((lookup.slot, lookup.outcome), (None, LookupOutcome.FAILED))


class RequestTests(LookUpTestCase):
    """Какво точно напуска сървъра."""

    @override_settings(
        GEOCODER_URL="https://geocoder.invalid",
        GEOCODER_USER_AGENT="svatbataMI/1.0 (+https://svatbatami.invalid)",
    )
    def test_only_the_address_and_the_town_of_the_firm_leave_the_server(self):
        self.new_firm("Зала Тайна", phone="0877000111", website="https://taina.invalid")
        ((url, headers, timeout), _) = self.fetch.call_args
        parts = urlsplit(url)
        self.assertEqual(
            (parts.scheme, parts.netloc, parts.path), ("https", "geocoder.invalid", "/search")
        )
        params = {key: values[0] for key, values in parse_qs(parts.query).items()}
        box = params.pop("viewbox")
        self.assertEqual(
            params,
            {
                "format": "jsonv2",
                "limit": "10",
                "countrycodes": "bg",
                "accept-language": "bg",
                "addressdetails": "1",
                "q": "ул. Шипка 6, София",
                "bounded": "1",
            },
        )
        # Правоъгълникът: дължина, ширина, дължина, ширина — около центъра на града.
        west, north, east, south = (float(number) for number in box.split(","))
        town = city()
        self.assertTrue(west < town.longitude < east and south < town.latitude < north)
        self.assertAlmostEqual(north - town.latitude, 40 / 111.2, places=2)
        self.assertEqual(
            headers,
            {
                "User-Agent": "svatbataMI/1.0 (+https://svatbatami.invalid)",
                "Accept": "application/json",
            },
        )
        self.assertEqual(timeout, 5)
        sent = unquote_plus(url) + str(headers)
        for secret in ("Тайна", "0877000111", "0888123456", "taina", "zala@", "example.com"):
            with self.subTest(secret=secret):
                self.assertNotIn(secret, sent)

    def test_a_phone_written_in_the_address_stays_on_the_server(self):
        self.fetch.return_value = b"[]"
        self.new_firm(address="ул. Шипка 6, 0888 123 456, тел. 02/987-65-43, 877 000 111")
        self.assertEqual(self.queries(), ["ул. Шипка 6, София", "Шипка 6, София"])
        for call in self.fetch.call_args_list:
            sent = unquote_plus(call.args[0])
            for digits in ("888", "123", "456", "987", "877", "000", "111"):
                with self.subTest(digits=digits):
                    self.assertNotIn(digits, sent.split("q=")[1].split("&")[0])

    def test_the_default_name_of_the_server_has_no_person_in_it(self):
        self.assertEqual(
            settings.GEOCODER_USER_AGENT, f"svatbataMI/1.0 (+{settings.FRONTEND_URL})"
        )
        self.assertNotIn("@", settings.GEOCODER_USER_AGENT)


class HouseNumberTests(SimpleTestCase):
    """Кога адресът е пълен: кое число в него е номерът на къщата."""

    def test_the_table(self):
        for address, number in HOUSE_NUMBERS.items():
            with self.subTest(address=address):
                self.assertEqual(places.house_number(address), number)


HOUSE_NUMBERS = {
    "ул. Шипка 6": "6",
    "ул. „Шипка“ № 15": "15",
    "бул. Витоша №15": "15",
    "Александровска 21": "21",
    "ул. Шипка 15А": "15А",
    "ул. Шипка 15а": "15А",
    "ул. Шипка 15 А": "15А",
    "ул. Шипка 15-А": "15А",
    "ул. Шипка 15A": "15А",  # латинска буква
    "ул. Шипка 15 А, ет. 2": "15А",
    "ул. Шипка 15-17": "15-17",
    "ул. Шипка 15 – 17": "15-17",
    "ул. Шипка 15/2": "15/2",
    "ул. Шипка 6 в центъра": "6",
    # Блок, вход, етаж и апартамент не са номер на къща.
    "ул. Шипка 6, бл. 12, вх. Б": "6",
    "ул. Шипка 6, бл.12А, вх.Б, ет. 3, ап. 7": "6",
    "ул. Шипка 6 блок 2 вход 1 етаж 4 апартамент 9": "6",
    "ул. Шипка 6, 3 етаж": "6",
    "ул. Шипка 6, 2-ри етаж, офис 14": "6",
    "бл. 12, вх. Б": "",
    "ж.к. Младост 1, бл. 5, вх. А, ет. 3, ап. 7": "",
    "Младост 1, бл. 5А": "",
    "ет. 3": "",
    "ап. 7": "",
    # Пощенски код, телефон и километър.
    "1000 София, ул. Шипка 6": "6",
    "ул. Шипка 6, 1000": "6",
    "ул. Шипка 6, п.к. 9000": "6",
    "ул. Шипка, 1000": "",
    "ул. Шипка 6, тел. 02 987 65 43": "6",
    "ул. Шипка 6, 0888 123 456": "6",
    "ул. Шипка 6, +359 88 812 3456": "6",
    "ул. Шипка, тел: 0888/12-34-56": "",
    "Околовръстен път, км 5": "",
    # Без номер.
    "": "",
    "ул. Шипка": "",
    "кв. Лозенец": "",
    "в центъра": "",
    # Квартал с число не е номер; с „№“ или след улицата — е.
    "ж.к. Младост 1": "",
    "кв. Овча купел 2": "",
    "жк Люлин 10, ул. Шипка 6": "6",
    "ул. Шипка 6, ж.к. Младост 1": "6",
    "кв. Лозенец № 15": "15",
    "кв. Лозенец, ул. Шипка 6": "6",
    # Число в името на улицата.
    "ул. 6-ти септември 12": "12",
    "ул. 6-ти септември": "",
    "ул. 6ти септември": "",
    "ул. 6 септември": "",
    "ул. 9 септември 3": "3",
    "бул. 3 март 15": "15",
    "ул. 1-ви май": "",
    "ул. 8-ми март 4А": "4А",
    "ул. 13-та 5": "5",
    # Числото е името на самата улица.
    "ул. 202": "",
    "ул. 202, София": "",
    "ул. 202 № 5": "5",
    "ул. 8 Приморски полк": "",
    "ул. 8 Приморски полк 128": "128",
    "гр. София ул. 202": "",
    # Рядък ред на думите: по-добре да се поиска номер, отколкото да се гадае.
    "Стара ул. 6": "",
    # Написаното след номера не го заменя.
    "ул. Гурко 34, зала 2": "34",
    "ул. Гурко 34, салон 2": "34",
    "ул. Цар Калоян № 6, стая 301": "6",
    "бул. Ломско шосе 159, склад 3": "159",
    "ул. Гурко 34, корпус 3": "34",
    "ул. Шипка 6, Младост 1": "6",
    "бул. Царица Йоанна 15, Люлин 5": "15",
    "ул. Любен Каравелов 34, 2 ет": "34",
    "ул. Хаджи Димитър 5, 1 вход": "5",
    "ул. Шипка 6 (бившата 9)": "6",
    "ул. Шипка 6, работно време 9-18": "6",
    "ul. Shipka 6, et. 2, ap. 5": "6",
    "Shipka Str. 6, floor 2": "6",
    "ул. Гурко 34 вх Б": "34",
    "ул. Гурко 34 вход Б": "34",
    "ул. Гурко 34 вход от двора": "34",
    "ул. Гурко 34 987 65 43": "34",
    "ул. Шипка, № 6": "6",
    "Гурко 34, до пл. Славейков": "34",
    # Число, което не е номер, когато номер няма.
    "ул. Гурко, зала 2": "",
    "ул. Любен Каравелов, 2 ет": "",
    "ul. Shipka, et. 2, ap. 5": "",
    "Цариградско шосе 7 км": "",
    "Цариградско шосе, 7-ми километър": "",
    "ул. Шипка, 888 123 456": "",
    "ул. Шипка, 987 65 43": "",
    "Бизнес Парк, сграда 4, ет. 1": "",
}


class PlaceQueryTests(SimpleTestCase):
    def test_quotes_number_signs_and_a_repeated_town_are_dropped(self):
        cases = {
            "ул. „Шипка“ 6": "ул. Шипка 6, София",
            'бул. "Витоша"  №1': "бул. Витоша 1, София",
            "ул. Шипка 6, гр. София": "ул. Шипка 6, София",
            "ул. Шипка 6, София.": "ул. Шипка 6, София",
            "ул. Шипка 6 град София": "ул. Шипка 6, София",
            "ж.к. Младост 1, бл. 5А, гр.софия": "ж.к. Младост 1, бл. 5А, София",
            # Името на града като име на улица остава.
            "ул. София": "ул. София, София",
            "ул. Стара София 4": "ул. Стара София 4, София",
            # Телефонът не се праща.
            "ул. Шипка 6, 0888 123 456": "ул. Шипка 6, София",
            "ул. Шипка 6 (0888/12-34-56)": "ул. Шипка 6, София",
            "ул. Шипка 6, +359 88 812 3456, ет. 2": "ул. Шипка 6, ет. 2, София",
            "ул. Шипка 6, GSM: 888123456": "ул. Шипка 6, София",
            "ул. Шипка 6 987 65 43": "ул. Шипка 6, София",
            "0888 123 456": "",
            "ул. Шипка 6 тел.: (02) 987 65 43": "ул. Шипка 6, София",
            "ул. Шипка 15-17, 1000": "ул. Шипка 15-17, 1000, София",
            # Само градът не е адрес.
            "София": "",
            "гр. София": "",
            "„“": "",
            "": "",
        }
        for address, query in cases.items():
            with self.subTest(address=address):
                self.assertEqual(places.place_query(address, "София"), query)


# Четирите вида отговори от пробата на ръка с истинската услуга (29.12.2026).
# Подлез на метрото, кръстен на квартала — за „кв. Лозенец, София“.
SUBWAY = [row(rank=30, number="", category="railway", type="subway_entrance",
              name="кв. Лозенец")]
# Хотел и магазин на номер 21 — за „Александровска 21, Бургас“.
AT_21 = [
    row(42.4936, 27.4721, number="21", category="tourism", type="hotel"),
    row(42.4937, 27.4722, number="21", category="shop", type="massage"),
]
# Сграда и два магазина на номер 15 — за „бул. Витоша 15, София“.
AT_15 = [
    row(42.6935, 23.3206, number="15", road="бул. Витоша",
        category="building", type="apartments"),
    row(42.6936, 23.3207, number="15", road="бул. Витоша",
        category="amenity", type="fast_food"),
    row(42.6937, 23.3208, number="15", road="бул. Витоша",
        category="shop", type="optician"),
]
# „ул. Александровска 21“, „улица …“ и улица, която я няма: нищо.
NOTHING = []


class RecordedAnswerTests(LookUpTestCase):
    """Кое от записаните отговори се приема."""

    def reply(self, by_query: dict):
        def fetch(url, *args):
            query = parse_qs(urlsplit(url).query)["q"][0]
            return json.dumps(by_query[query]).encode()

        self.fetch.side_effect = fetch

    def test_a_neighbourhood_is_never_sent(self):
        self.fetch.return_value = answers(*SUBWAY)
        firm = self.new_firm(address="кв. Лозенец")
        self.fetch.assert_not_called()
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertFalse(PlaceLookup.objects.exists())

    def test_an_answer_without_a_house_number_is_refused(self):
        self.fetch.return_value = answers(*SUBWAY)
        firm = self.new_firm(address="кв. Лозенец № 5")
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertEqual(self.outcomes(), [LookupOutcome.REFUSED])

    def test_the_street_is_found_without_its_word(self):
        self.reply({"ул. Александровска 21, Бургас": NOTHING,
                    "Александровска 21, Бургас": AT_21})
        firm = self.new_firm(city=city("burgas"), address="ул. Александровска 21")
        self.assertEqual(self.place(firm), (42.4936, 27.4721, PlaceSource.ADDRESS))
        self.assertEqual(
            self.queries(),
            ["ул. Александровска 21, Бургас", "Александровска 21, Бургас"],
        )
        lookup = firm.place_lookups.get(repeat=False)
        self.assertEqual(
            (lookup.query, lookup.outcome, lookup.latitude),
            ("ул. Александровска 21, Бургас", LookupOutcome.FOUND, 42.4936),
        )

    def test_a_building_with_shops_at_the_number(self):
        self.reply({"бул. Витоша 15, София": AT_15})
        firm = self.new_firm(address=OTHER_ADDRESS)
        self.assertEqual(self.place(firm), (42.6935, 23.3206, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_nothing_in_either_question(self):
        self.fetch.return_value = answers(*NOTHING)
        firm = self.new_firm(address="ул. Несъществуваща Измислена 999")
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertEqual(
            self.queries(),
            ["ул. Несъществуваща Измислена 999, София",
             "Несъществуваща Измислена 999, София"],
        )
        self.assertEqual(
            firm.place_lookups.get(repeat=False).outcome, LookupOutcome.NOT_FOUND
        )

    def test_another_house_number_is_refused(self):
        self.fetch.return_value = answer(number="12")
        firm = self.new_firm(address="Шипка 21")
        self.assertEqual(self.place(firm), NOWHERE)
        self.assertEqual(self.outcomes(), [LookupOutcome.REFUSED])

    def test_the_first_of_three_that_passes_all_is_taken(self):
        self.fetch.return_value = answers(
            row(number="12"), row(rank=20), row(*THERE), row(THERE[0] + 0.001, THERE[1])
        )
        self.assertEqual(self.place(self.new_firm())[:2], THERE)

    def test_a_far_namesake_gives_way_to_the_next_answer(self):
        self.fetch.return_value = answers(row(42.69, 24.5), row(*THERE))
        self.assertEqual(self.place(self.new_firm())[:2], THERE)

    def test_an_eleventh_answer_is_not_read(self):
        self.fetch.return_value = answers(*[row(number="1")] * 10, row())
        self.assertEqual(self.place(self.new_firm()), NOWHERE)

    def test_the_tenth_answer_is_read(self):
        self.fetch.return_value = answers(*[row(number="1")] * 9, row())
        self.assertEqual(self.place(self.new_firm())[:2], HERE)

    def test_the_letter_of_the_number_is_the_same_however_written(self):
        for address, answered in (
            ("Шипка 15А", "15 а"),
            ("Шипка 15 а", "15A"),  # латинска
            ("Шипка 15A", "15А"),
            ("Шипка 15-17", "17"),
            ("Шипка 16", "14-16"),
            ("Шипка 18", "18;20"),
        ):
            with self.subTest(address=address, answered=answered):
                PlaceLookup.objects.all().delete()
                self.fetch.return_value = answer(number=answered)
                firm = self.new_firm(address=address)
                self.assertEqual(self.place(firm)[2], PlaceSource.ADDRESS)

    def test_a_number_with_a_letter_is_not_the_number_without_it(self):
        self.fetch.return_value = answer(number="15", road="бул. Витоша")
        self.assertEqual(self.place(self.new_firm(address="Шипка 15А")), NOWHERE)


class ShortQueryTests(SimpleTestCase):
    """Какво се пита втори път: само улицата с номера ѝ и градът."""

    def test_the_table(self):
        cases = {
            "ул. Шипка 6, ет. 2, ап. 5": "Шипка 6, София",
            "бул. България 102, бл. 3, вх. А, ет. 2": "България 102, София",
            "гр. София ул. Шипка 6": "Шипка 6, София",
            "ж.к. Люлин 5 ул. Шипка 6": "Шипка 6, София",
            "Витоша 15, ет. 2, ап. 5": "Витоша 15, София",
            "ул. 6-ти септември 152": "6-ти септември 152, София",
            "ул. 3-ти март 15-17": "3-ти март 15-17, София",
            "ул. Иван Вазов № 5А": "Иван Вазов 5А, София",
            "ул. Граф Игнатиев 2, гр. София": "Граф Игнатиев 2, София",
            "ул. Гурко 34, зала 2": "Гурко 34, София",
            "ул. Шипка 6, 0888 123 456": "Шипка 6, София",
            # Номерът е в следващата част: двете остават, както са писани.
            "ул. Шипка, 6": "Шипка, 6, София",
            # Думата за вид улица във всичките ѝ изписвания.
            "ул Шипка 6": "Шипка 6, София",
            "ул.Шипка 6": "Шипка 6, София",
            "УЛИЦА Шипка 6": "Шипка 6, София",
            "бул Витоша 15": "Витоша 15, София",
            "Булевард Витоша 15": "Витоша 15, София",
            "пл. Независимост 1": "Независимост 1, София",
            "пл Независимост 1": "Независимост 1, София",
            "площад Независимост 1": "Независимост 1, София",
            "ul. Shipka 6, et. 2, ap. 5": "Shipka 6, София",
            "ул. ул. Шипка 6": "Шипка 6, София",
            "кв. Изток, ул. Шипка 6": "Шипка 6, София",
            "кв. Изток ул. 6-ти септември 12": "6-ти септември 12, София",
            "ул. 8 Приморски полк 128": "8 Приморски полк 128, София",
            # Без думата за улица: „гр. София“ отпред и празните скоби отпадат.
            "гр. София Шипка 6": "Шипка 6, София",
            "Шипка 6 (ет. 2)": "Шипка 6, София",
            # Улица, чието име е само число, остава с думата си.
            "ул. 202 № 5, ет. 2": "ул. 202 5, София",
            "ул. 202 № 5": "",
            # Няма какво ново да се пита.
            "Витоша 15": "",
            "Улуците 6": "",
            "Площадна 6": "",
            # Без номер.
            "кв. Лозенец": "",
            "Стара ул. 6": "",
            "": "",
        }
        for address, query in cases.items():
            with self.subTest(address=address):
                self.assertEqual(places.short_query(address, "София"), query)

    def test_other_towns(self):
        cases = (
            ("ул. Александровска 21", "Бургас", "Александровска 21, Бургас"),
            ("ул. „Княз Александър I“ 28", "Пловдив", "Княз Александър I 28, Пловдив"),
            ("пл. Свобода 4", "Русе", "Свобода 4, Русе"),
            ("с. Марково ул. Първа 7", "Пловдив", "Първа 7, Пловдив"),
        )
        for address, town, query in cases:
            with self.subTest(address=address):
                self.assertEqual(places.short_query(address, town), query)

    def test_the_masks_keep_the_parts_of_the_address(self):
        # На това разчита _read_address: i-тата част на двата текста е една и съща.
        for address in (*HOUSE_NUMBERS, "ул. 6-ти септември, 9 май; ул. 202 (1-ви май"):
            with self.subTest(address=address):
                masked = places._mask_name_numbers(address)
                self.assertEqual(
                    places._PARTS.findall(masked), places._PARTS.findall(address)
                )

    def test_every_address_of_the_number_table(self):
        for address, number in HOUSE_NUMBERS.items():
            with self.subTest(address=address):
                query = places.short_query(address, "София")
                if not number:
                    self.assertEqual(query, "")
                elif query:
                    for detail in ("ет.", "ап.", "бл.", "вх.", "0888", "987", "812"):
                        self.assertNotIn(detail, query)


# Пробата на ръка за „Витоша 15, София“ (29.12.2026): едноименна улица в
# Горубляне, на 10 км, стои преди булеварда и сградата с магазин на него.
NAMESAKE = (42.6297, 23.4085)
BOULEVARD = (42.6935, 23.3206)
VITOSHA = [
    row(*NAMESAKE, number="15", road="Витоша"),
    row(*BOULEVARD, number="15", road="бул. Витоша"),
    row(42.6936, 23.3207, number="15", road="бул. Витоша"),
]


class StreetKindTests(SimpleTestCase):
    def test_the_table(self):
        cases = {
            "ул. Шипка 6": "ул",
            "улица Шипка 6": "ул",
            "ul. Shipka 6": "ул",
            "бул. Витоша 15": "бул",
            "булевард България 102": "бул",
            "bul. Vitosha 15": "бул",
            "пл. Свобода 4": "пл",
            "площад Свобода 4": "пл",
            "pl. Svoboda 4": "пл",
            "Витоша 15": "",
            "Пловдивско шосе 15": "",
            "Гурко 34, до пл. Славейков": "",
            "гр. София ул. Шипка 6": "ул",
            "ул. 202 № 5": "ул",
            # Видът е на улицата, до чието име стои номерът.
            "пл. Славейков, ул. Шипка 6": "ул",
            "ул. Шипка, бул. Витоша 15": "бул",
            "ул. Шипка 6, пл. Славейков": "ул",
        }
        for address, kind in cases.items():
            with self.subTest(address=address):
                self.assertEqual(places.street_kind(address), kind)


class RoadTests(SimpleTestCase):
    def test_the_road_is_read_from_the_address(self):
        cases = (
            ({"road": "Шипка", "pedestrian": "Друга"}, "Шипка"),
            ({"pedestrian": "бул. Витоша"}, "бул. Витоша"),
            ({"square": "пл. Свобода"}, "пл. Свобода"),
            ({"road": 7, "square": "пл. Свобода"}, "пл. Свобода"),
            ({"road": ["Шипка"]}, ""),
            ({}, ""),
        )
        for address, road in cases:
            with self.subTest(address=address):
                body = [{"lat": "42", "lon": "23", "place_rank": 30, "address": address}]
                self.assertEqual(geocoder._answers(json.dumps(body).encode())[0].road, road)

    def test_ten_rows_are_read(self):
        body = answers(*[row()] * 11)
        self.assertEqual(len(geocoder._answers(body)), 10)


class NamesakeStreetTests(LookUpTestCase):
    """Едноименна улица не е мястото на фирмата."""

    def looked_up(self, address, *rows):
        PlaceLookup.objects.all().delete()
        self.fetch.return_value = answers(*rows)
        return self.place(self.new_firm(address=address))

    def refused(self, address, *rows):
        with self.subTest(address=address, rows=rows):
            self.assertEqual(self.looked_up(address, *rows), NOWHERE)
            self.assertEqual(
                PlaceLookup.objects.get(repeat=False).outcome, LookupOutcome.REFUSED
            )

    def found(self, address, where, *rows):
        with self.subTest(address=address, rows=rows):
            self.assertEqual(
                self.looked_up(address, *rows), (*where, PlaceSource.ADDRESS)
            )

    def test_the_boulevard_and_the_street_with_one_name(self):
        self.found("бул. Витоша 15, ет. 2", BOULEVARD, *VITOSHA)
        self.found("ул. Витоша 15", NAMESAKE, *VITOSHA)
        # Без дума за улица не се знае коя от двете е.
        self.refused("Витоша 15", *VITOSHA)

    def test_the_short_question_follows_the_same_rule(self):
        self.fetch.side_effect = [b"[]", answers(*VITOSHA)]
        firm = self.new_firm(address="бул. Витоша 15, ет. 2")
        self.assertEqual(self.place(firm), (*BOULEVARD, PlaceSource.ADDRESS))

    def test_the_kind_of_the_road_is_that_of_the_address(self):
        plain = row(number="4", road="Свобода")
        square = row(number="4", road="пл. Свобода")
        self.refused("пл. Свобода 4", plain)
        self.found("пл. Свобода 4", HERE, square)
        self.refused("ул. Свобода 4", square)
        self.refused("ул. Х 5", row(number="5", road="бул. Х"))
        self.found("ул. Х 5", HERE, row(number="5", road="ул. Х"))
        self.found("bul. Vitosha 15", HERE, row(number="15", road="bul. Vitosha"))

    def test_an_answer_without_a_road(self):
        bare = row(road="")
        self.refused("ул. Шипка 6", bare)
        self.found("Шипка 6", HERE, bare)

    def test_two_places_far_from_each_other_are_not_guessed(self):
        # Един градус ширина е около 111 км.
        for metres, accepted in ((100, True), (2000, False)):
            other = row(HERE[0] + metres / 111_200, HERE[1])
            if accepted:
                self.found("ул. Шипка 6", HERE, row(), other)
            else:
                self.refused("ул. Шипка 6", row(), other)

    def test_an_answer_that_does_not_fit_does_not_count_for_the_distance(self):
        far = row(HERE[0] + 0.05, HERE[1], number="8")
        self.found("ул. Шипка 6", HERE, row(), far)


class SecondQuestionTests(LookUpTestCase):
    def test_the_second_address_in_the_url_is_the_short_one(self):
        self.fetch.side_effect = [b"[]", answer(number="102", road="бул. България")]
        firm = self.new_firm(
            address="бул. България 102, бл. 3, вх. А, ет. 2, тел. 0888 123 456"
        )
        self.assertEqual(
            self.queries(),
            ["бул. България 102, бл. 3, вх. А, ет. 2, София", "България 102, София"],
        )
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(
            firm.place_lookups.get(repeat=False).outcome, LookupOutcome.FOUND
        )
        for call in self.fetch.call_args_list:
            sent = parse_qs(urlsplit(call.args[0]).query)["q"][0]
            for digits in ("0888", "123", "456"):
                self.assertNotIn(digits, sent)

    def test_details_without_a_street_word_are_left_out_too(self):
        self.fetch.side_effect = [b"[]", answer(number="15", road="бул. Витоша")]
        firm = self.new_firm(address="Витоша 15, ет. 2, ап. 5")
        self.assertEqual(
            self.queries(), ["Витоша 15, ет. 2, ап. 5, София", "Витоша 15, София"]
        )
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_not_asked_when_the_first_answer_is_good(self):
        self.new_firm()
        self.assertEqual(self.fetch.call_count, 1)

    def test_not_asked_without_a_street_word(self):
        self.fetch.return_value = b"[]"
        self.new_firm(address="Шипка 6")
        self.assertEqual(self.fetch.call_count, 1)

    def test_not_asked_after_a_failure(self):
        self.fetch.side_effect = TimeoutError()
        with self.assertLogs(LOGGER):
            self.new_firm()
        self.assertEqual(self.fetch.call_count, 1)

    def test_never_a_third(self):
        self.fetch.return_value = b"[]"
        self.new_firm(address="ул. ул. Шипка 6")
        self.assertEqual(self.fetch.call_count, 2)

    def test_both_go_through_the_gate_and_count_as_one_look_up(self):
        self.patch("apps.directory.places.time.time", return_value=1000.5)
        Setting.objects.filter(key="place_lookups_per_firm_day").update(value_int=2)
        self.fetch.return_value = b"[]"
        firm = self.new_firm()
        rows = PlaceLookup.objects.order_by("id").values_list("slot", "repeat")
        self.assertEqual(list(rows), [(501, False), (502, True)])
        self.assertEqual([call.args for call in self.sleep.call_args_list], [(1.5,), (3.5,)])
        # Едно търсене от двете за деня: второто още минава, и то с двата въпроса.
        self.save(firm, address="ул. Втора 2")
        self.assertEqual(self.fetch.call_count, 4)
        self.save(firm, address="ул. Трета 3")
        self.assertEqual(self.fetch.call_count, 4)

    def test_a_failed_second_question_is_asked_again_next_time(self):
        self.fetch.side_effect = [b"[]", TimeoutError()]
        with self.assertLogs(LOGGER) as logs:
            firm = self.new_firm()
        self.assertNotIn("Шипка", logs.output[0])
        self.assertEqual(
            firm.place_lookups.get(repeat=False).outcome, LookupOutcome.FAILED
        )
        self.fetch.side_effect = None
        self.save(firm)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_without_a_window_for_the_second_question_nothing_more_is_sent(self):
        self.patch("apps.directory.places.time.time", return_value=1000.5)
        other = make_business(self.owner, "Друга")
        for slot in range(502, 512):
            PlaceLookup.objects.create(business=other, city=other.city, query="q", slot=slot)
        self.fetch.return_value = b"[]"
        with self.assertLogs(LOGGER) as logs:
            firm = self.new_firm()
        self.assertEqual(self.fetch.call_count, 1)
        self.assertIn("no free window", logs.output[0])
        lookup = firm.place_lookups.get(repeat=False)
        self.assertEqual((lookup.slot, lookup.outcome), (501, LookupOutcome.FAILED))


class NoNumberTests(LookUpTestCase):
    def test_nothing_is_sent_and_the_firm_is_told_why(self):
        for address in ("кв. Лозенец", "ул. Шипка", "ул. 6-ти септември", "Младост 1, бл. 5"):
            with self.subTest(address=address):
                firm = self.new_firm(address=address)
                self.assertEqual(self.place(firm), NOWHERE)
                self.assertEqual(
                    places.place_state(firm),
                    {"source": "", "has_place": False, "can_look_up": False,
                     "reason": "no_number"},
                )
        self.fetch.assert_not_called()
        self.assertFalse(PlaceLookup.objects.exists())

    def test_a_firm_with_a_pin_is_told_too_that_its_address_has_no_number(self):
        # Махне ли точката, по такъв адрес нова няма да дойде.
        pinned = self.new_firm(address="кв. Лозенец", latitude=HERE[0], longitude=HERE[1])
        self.assertEqual(places.place_state(pinned)["reason"], places.NO_NUMBER)
        self.fetch.assert_not_called()

    def test_no_reason_when_the_address_is_full_or_nothing_is_looked_up(self):
        bare = self.new_firm(address="")
        sample = self.new_firm(address="кв. Лозенец", is_demo=True)
        full = self.new_firm()
        for firm in (bare, sample, full):
            with self.subTest(firm=firm.address):
                self.assertEqual(places.place_state(firm)["reason"], "")
        firm = self.new_firm(address="кв. Лозенец")
        with override_settings(GEOCODER="off"):
            self.assertEqual(places.place_state(firm)["reason"], "")

    def test_an_address_that_gets_its_number_is_looked_up(self):
        firm = self.new_firm(address="ул. Шипка")
        self.save(firm, address=ADDRESS)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))


class OldAnswersMigrationTests(TransactionTestCase):
    """Отговорите отпреди по-строгото правило се забравят."""

    BEFORE = [("directory", "0016_seed_owner_limits")]
    AFTER = [("directory", "0017_place_lookup_repeat")]

    def migrate(self, target):
        executor = MigrationExecutor(connection)
        executor.migrate(target)
        executor.loader.build_graph()
        return executor.loader.project_state(target).apps

    def test_answers_are_forgotten_and_the_rest_stays(self):
        latest = MigrationExecutor(connection).loader.graph.leaf_nodes()
        self.addCleanup(self.migrate, latest)
        old = self.migrate(self.BEFORE)
        town = old.get_model("directory", "City").objects.create(
            slug="proba", name="Проба", latitude=42, longitude=23
        )
        owner = old.get_model("accounts", "User").objects.create(email="m@example.com")
        firm = old.get_model("directory", "Business").objects.create(
            owner=owner, name="Зала", category="venue", city=town, latitude=42, longitude=23,
            place_source="address",
        )
        lookups = old.get_model("directory", "PlaceLookup").objects
        for slot, outcome in enumerate(("found", "not_found", "refused", "failed", "waiting")):
            lookups.create(business=firm, city=town, query="q", slot=slot, outcome=outcome)
        new = self.migrate(self.AFTER)
        rows = new.get_model("directory", "PlaceLookup").objects
        self.assertEqual(
            sorted(rows.values_list("outcome", flat=True)), ["failed", "waiting"]
        )
        kept = new.get_model("directory", "Business").objects.get(pk=firm.pk)
        self.assertEqual((kept.latitude, kept.place_source), (42, "address"))


class GuardTests(SimpleTestCase):
    def test_the_look_up_is_off_in_tests(self):
        self.assertEqual(settings.GEOCODER, "off")
        self.assertFalse(settings.PLACES_IN_BACKGROUND)

    def test_the_real_door_refuses_in_tests(self):
        with self.assertRaises(geocoder.NetworkNotAllowed):
            geocoder._fetch("https://geocoder.invalid/search", {}, 5)
        with self.assertRaises(geocoder.NetworkNotAllowed):
            geocoder.search("ул. Шипка 6, София", (42.0, 43.0, 23.0, 24.0))

    @override_settings(TESTING=False)
    def test_the_real_door_reads_little_and_follows_no_redirect(self):
        # Самата мрежа пак е подменена: нищо не излиза.
        with mock.patch.object(geocoder.urllib.request, "build_opener") as build:
            response = build.return_value.open.return_value.__enter__.return_value
            response.read.return_value = b"[]"
            body = geocoder._fetch("https://geocoder.invalid/x", {"User-Agent": "проба"}, 5)
            self.assertEqual(body, b"[]")
            build.assert_called_once_with(geocoder._NoRedirects)
            self.assertEqual(build.return_value.open.call_args.kwargs, {"timeout": 5})
            response.read.assert_called_once_with(64 * 1024 + 1)
            build.reset_mock()
            with self.assertRaises(ValueError):
                geocoder._fetch("http://geocoder.invalid/x", {}, 5)
            build.assert_not_called()
        redirect = geocoder._NoRedirects().redirect_request(
            None, None, 302, "Found", {}, "https://other.invalid/"
        )
        self.assertIsNone(redirect)

    def test_the_setting_chooses_the_service(self):
        cases = (("", True, "off"), ("", False, "nominatim"), (" OFF\n", False, "off"),
                 ('"nominatim"', True, "nominatim"))
        for raw, debug, chosen in cases:
            with self.subTest(raw=raw, debug=debug):
                with mock.patch.dict(os.environ, {"GEOCODER": raw}):
                    self.assertEqual(env_geocoder(debug), chosen)

    def test_an_unknown_service_stops_the_start_with_an_explanation(self):
        with mock.patch.dict(os.environ, {"GEOCODER": "google"}):
            with self.assertRaisesMessage(ImproperlyConfigured, "nominatim или off"):
                env_geocoder(False)

    def test_the_address_of_the_service_is_https_only(self):
        with mock.patch.dict(os.environ, {"GEOCODER_URL": ""}):
            self.assertEqual(env_geocoder_url(), "https://nominatim.openstreetmap.org")
        with mock.patch.dict(os.environ, {"GEOCODER_URL": " https://geo.invalid/osm/ "}):
            self.assertEqual(env_geocoder_url(), "https://geo.invalid/osm")
        for raw in ("http://geo.invalid", "geo.invalid", "https://geo .invalid"):
            with self.subTest(raw=raw), mock.patch.dict(os.environ, {"GEOCODER_URL": raw}):
                with self.assertRaisesMessage(ImproperlyConfigured, "GEOCODER_URL"):
                    env_geocoder_url()


class UserAgentTests(SimpleTestCase):
    """Отива в заглавка на заявка: само латински знаци на един ред."""

    SITE = "https://svatbatami.example"

    def agent(self, raw: str, site: str = SITE) -> str:
        from config.settings import env_geocoder_user_agent

        with mock.patch.dict(os.environ, {"GEOCODER_USER_AGENT": raw}):
            return env_geocoder_user_agent(site)

    def test_the_default_is_built_from_the_address_of_the_site(self):
        self.assertEqual(self.agent(""), f"svatbataMI/1.0 (+{self.SITE})")
        self.assertEqual(self.agent(" probe/2 "), "probe/2")

    def test_a_site_address_in_cyrillic_is_written_in_latin_letters(self):
        agent = self.agent("", "https://сватбатами.бг:8443/начало")
        self.assertTrue(agent.startswith("svatbataMI/1.0 (+https://xn--"), agent)
        self.assertIn(".xn--90ae:8443/%D0%BD", agent)
        agent.encode("ascii")

    def test_a_value_a_header_cannot_carry_stops_the_start(self):
        for raw in ("сватбатами/1.0", "svatbataMI/1.0 (+https://сватбатами.бг)", "a\r\nb", "a\tb"):
            with self.subTest(raw=raw):
                with self.assertRaisesMessage(ImproperlyConfigured, "GEOCODER_USER_AGENT"):
                    self.agent(raw)


@override_settings(GEOCODER="nominatim")
class ForgottenStubTests(TestCase):
    def test_a_test_that_forgets_to_replace_the_service_fails_loudly(self):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        with mock.patch("apps.directory.places.time.sleep"):
            with self.assertRaises(geocoder.NetworkNotAllowed):
                with self.captureOnCommitCallbacks(execute=True):
                    make_business(owner, "Зала", address=ADDRESS)


class SwitchTests(LookUpTestCase):
    @override_settings(GEOCODER="off")
    def test_switched_off_nothing_is_sent_or_written_down(self):
        firm = self.new_firm()
        self.save(firm, address=OTHER_ADDRESS)
        places.look_up(firm.pk)
        self.fetch.assert_not_called()
        self.assertFalse(PlaceLookup.objects.exists())

    def test_a_town_outside_bulgaria_is_not_asked_about(self):
        abroad = City.objects.create(
            country="RO", slug="giurgiu", name="Гюргево", latitude=43.9, longitude=25.97
        )
        self.new_firm(city=abroad)
        self.fetch.assert_not_called()

    @override_settings(PLACES_IN_BACKGROUND=True)
    def test_on_the_server_the_look_up_runs_in_its_own_thread(self):
        thread = self.patch("apps.directory.places.threading.Thread")
        firm = self.new_firm()
        thread.assert_called_once_with(
            target=places._look_up_and_close, args=(firm.pk,), name=f"place-{firm.pk}"
        )
        thread.return_value.start.assert_called_once_with()
        self.fetch.assert_not_called()

    @override_settings(PLACES_IN_BACKGROUND=True)
    def test_a_thread_that_cannot_start_does_not_undo_the_save(self):
        thread = self.patch("apps.directory.places.threading.Thread")
        thread.return_value.start.side_effect = RuntimeError("can't start new thread")
        with self.assertLogs(LOGGER):
            firm = self.new_firm()
        self.assertEqual(firm.address, ADDRESS)

    def test_the_thread_closes_its_connection_to_the_database(self):
        close = self.patch("apps.directory.places.connections.close_all")
        with self.captureOnCommitCallbacks():
            firm = make_business(self.owner, "Зала", address=ADDRESS)
        places._look_up_and_close(firm.pk)
        close.assert_called_once_with()
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))

    def test_a_firm_that_is_gone_is_not_asked_about(self):
        places.look_up(999999)
        self.fetch.assert_not_called()


class SmallDatabaseTests(SimpleTestCase):
    def test_a_writer_waits_for_the_look_up_instead_of_failing(self):
        # Без това SQLite отказва веднага с „database is locked“ на операция,
        # която е чела и тръгва да пише, докато нишката на търсенето пише.
        database = settings.DATABASES["default"]
        if not database["ENGINE"].endswith("sqlite3"):
            self.skipTest("Само за малката база.")
        self.assertEqual(database["OPTIONS"]["transaction_mode"], "IMMEDIATE")


class SampleFirmTests(LookUpTestCase):
    def test_seeding_the_sample_data_asks_nothing(self):
        with self.captureOnCommitCallbacks(execute=True):
            demo.seed()
            demo.seed()
        self.fetch.assert_not_called()
        self.assertFalse(PlaceLookup.objects.exists())
        sample = Business.objects.filter(is_demo=True)
        self.assertEqual(sample.count(), 60)
        self.assertEqual(sample.filter(place_source=PlaceSource.SAMPLE).count(), 60)

    def test_seeding_brings_back_the_mark_of_a_sample_place(self):
        demo.seed()
        sample = Business.objects.filter(is_demo=True)
        sample.update(place_source="")
        report = demo.seed()
        self.assertEqual(report.firms.updated, 60)
        self.assertEqual(sample.filter(place_source=PlaceSource.SAMPLE).count(), 60)

    def test_a_sample_firm_is_never_looked_up(self):
        firm = self.new_firm("Примерна зала", is_demo=True)
        self.assertEqual(self.place(firm), NOWHERE)
        self.save(firm, address=OTHER_ADDRESS, latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.SAMPLE))
        places.look_up(firm.pk)
        self.fetch.assert_not_called()

    def test_a_firm_that_stops_being_a_sample_keeps_the_numbers_as_its_pin(self):
        firm = self.new_firm(is_demo=True, latitude=THERE[0], longitude=THERE[1])
        self.save(firm, is_demo=False)
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))


class PinTests(TestCase):
    """check_pin и place_state — за адреса, с който фирмата редактира страницата си."""

    def test_the_codes_of_a_pin(self):
        town = city()
        cases = (
            ((None, None), None),
            (HERE, None),
            ((HERE[0], None), "place_incomplete"),
            ((None, HERE[1]), "place_incomplete"),
            ((44.43, 26.1), "place_outside_country"),
            ((23.32, 42.69), "place_outside_country"),
            ((float("nan"), 23.32), "place_outside_country"),
            ((42.69, 24.5), "place_too_far"),
        )
        for (latitude, longitude), code in cases:
            with self.subTest(latitude=latitude, longitude=longitude):
                self.assertEqual(places.check_pin(town, latitude, longitude), code)

    def test_the_distance_of_a_pin_is_a_number_of_the_team(self):
        Setting.objects.filter(key="place_max_km_from_town").update(value_int=200)
        self.assertIsNone(places.check_pin(city(), 42.69, 24.5))

    def test_the_state_of_the_place(self):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        bare = make_business(owner, "Без адрес")
        pinned = make_business(owner, "С точка", address=ADDRESS, latitude=HERE[0], longitude=HERE[1])
        sample = make_business(owner, "Примерна", address=ADDRESS, is_demo=True)
        state = places.place_state
        nothing = {"source": "", "has_place": False, "can_look_up": False, "reason": ""}
        self.assertEqual(state(bare), nothing)
        # Услугата е изключена в пробите: нищо не се търси.
        self.assertFalse(state(pinned)["can_look_up"])
        with override_settings(GEOCODER="nominatim"):
            self.assertEqual(
                state(pinned),
                {"source": "manual", "has_place": True, "can_look_up": True, "reason": ""},
            )
            self.assertEqual(
                state(sample),
                {"source": "", "has_place": False, "can_look_up": False, "reason": ""},
            )


class PlaceAdminTests(LookUpTestCase):
    """Екипът вижда откъде е мястото и какво е търсено; поправя го с двете числа."""

    LIST = "/admin/directory/business/"
    LIMIT = "търсенията за едно денонощие"

    def setUp(self):
        super().setUp()
        self.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        self.client.force_login(self.boss)

    def form(self, firm, **changes):
        data = {
            "owner": firm.owner_id,
            "category": firm.category,
            "name": firm.name,
            "description": "",
            "city": firm.city_id,
            "address": firm.address,
            "latitude": "" if firm.latitude is None else firm.latitude,
            "longitude": "" if firm.longitude is None else firm.longitude,
            "currency": "EUR",
            "price_from": "",
            "price_to": "",
            "phone": "",
            "website": "",
        }
        for prefix in ("photos", "packages", "busy_dates"):
            data |= {f"{prefix}-TOTAL_FORMS": 0, f"{prefix}-INITIAL_FORMS": 0}
        return data | changes

    def post(self, firm, **changes):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"{self.LIST}{firm.pk}/change/", self.form(firm, **changes))
        self.assertEqual(response.status_code, 302, getattr(response, "context", None))
        firm.refresh_from_db()

    def test_the_source_and_the_look_ups_are_only_shown(self):
        firm = self.new_firm()
        page = self.client.get(f"{self.LIST}{firm.pk}/change/")
        self.assertContains(page, "Намерено по адреса")
        self.assertContains(page, "Намерено място")
        self.assertContains(page, "Изпразнете и двете")
        self.assertContains(page, 'name="latitude"')
        self.assertNotContains(page, 'name="place_source"')

    def test_a_firm_without_a_place_says_so(self):
        firm = self.new_firm(address="")
        page = self.client.get(f"{self.LIST}{firm.pk}/change/")
        self.assertContains(page, "Няма точно място")
        self.assertContains(page, "Адресът не е търсен.")
        self.assertEqual(self.client.get(f"{self.LIST}add/").status_code, 200)

    def test_typed_numbers_are_a_pin_and_emptied_numbers_go_back_to_the_address(self):
        firm = self.new_firm()
        self.post(firm, latitude=THERE[0], longitude=THERE[1], place_source="sample")
        self.assertEqual(self.place(firm), (*THERE, PlaceSource.MANUAL))
        self.post(firm, latitude="", longitude="")
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_saving_the_page_unchanged_keeps_the_looked_up_place(self):
        firm = self.new_firm()
        self.post(firm)
        self.assertEqual(self.place(firm), (*HERE, PlaceSource.ADDRESS))
        self.assertEqual(self.fetch.call_count, 1)

    def test_the_list_can_be_filtered_by_where_the_place_comes_from(self):
        looked_up = self.new_firm()
        pinned = self.new_firm("С точка", latitude=THERE[0], longitude=THERE[1])
        bare = self.new_firm("Без адрес", address="")
        for value, expected in (
            ("address", looked_up),
            ("manual", pinned),
            ("none", bare),
        ):
            with self.subTest(value=value):
                shown = self.client.get(self.LIST, {"place": value})
                self.assertEqual([row.pk for row in shown.context["cl"].result_list], [expected.pk])
        self.assertEqual(len(self.client.get(self.LIST).context["cl"].result_list), 3)

    def test_the_moderator_sees_it_too(self):
        firm = self.new_firm()
        self.client.force_login(make_staff("moderator@example.com", "moderator"))
        page = self.client.get(f"{self.LIST}{firm.pk}/change/")
        self.assertContains(page, "Намерено по адреса")


    def open(self, firm) -> str:
        return self.client.get(f"{self.LIST}{firm.pk}/change/").content.decode()

    def test_every_look_up_says_which_address_was_asked(self):
        firm = self.new_firm()
        self.fetch.return_value = answer(number="15", road="бул. Витоша")
        self.post(firm, address=OTHER_ADDRESS)
        page = self.open(firm)
        self.assertIn("— ул. Шипка 6, София — Намерено място", page)
        self.assertIn("— бул. Витоша 15, София — Намерено място", page)

    def test_the_page_says_that_the_limit_of_the_day_is_reached(self):
        Setting.objects.filter(key="place_lookups_per_firm_day").update(value_int=2)
        firm = self.new_firm()
        self.post(firm, address="ул. Втора 2")
        # Границата е стигната, но мястото го има: няма какво да се казва.
        self.assertNotIn(self.LIMIT, self.open(firm))
        self.post(firm, address="ул. Трета 3")
        page = self.open(firm)
        self.assertIn(self.LIMIT, page)
        self.assertIn("(2)", page)
        # Адрес, по който вече е отговорено, не го спира границата.
        self.fetch.return_value = b"[]"
        PlaceLookup.objects.create(
            business=firm,
            city=firm.city,
            query="ул. Трета 3, София",
            outcome=LookupOutcome.NOT_FOUND,
        )
        self.assertNotIn(self.LIMIT, self.open(firm))

    def test_an_answer_taken_from_another_firm_is_said(self):
        self.new_firm()
        second = self.new_firm("Втора")
        page = self.open(second)
        self.assertIn("по-ранно търсене на същия адрес", page)
        self.assertIn("„Намерено място“", page)
        self.assertNotIn("Адресът не е търсен.", page)

    def test_an_address_without_a_number_says_that_it_is_not_sent(self):
        firm = self.new_firm(address="кв. Лозенец")
        page = self.open(firm)
        self.assertIn("Адресът е без номер, затова не се праща никъде.", page)
        self.assertNotIn("Адресът не е търсен.", page)

    def test_a_pin_on_an_address_without_a_number_is_not_called_not_sent(self):
        firm = self.new_firm(address="кв. Лозенец", latitude=HERE[0], longitude=HERE[1])
        self.assertNotIn("Адресът е без номер", self.open(firm))

    def test_the_second_question_is_not_a_second_look_up_on_the_page(self):
        self.fetch.return_value = b"[]"
        page = self.open(self.new_firm())
        self.assertIn("— ул. Шипка 6, София — Адресът не е намерен", page)
        self.assertNotIn("— Шипка 6, София", page)

    def test_a_sample_firm_says_that_it_is_never_looked_up(self):
        firm = self.new_firm("Примерна", is_demo=True)
        self.assertIn("Примерните фирми не се търсят по адрес.", self.open(firm))

    def refused(self, firm, **changes) -> str:
        """Грешката под „latitude“; фирмата остава, каквато е била."""
        before = self.place(firm)
        response = self.client.post(f"{self.LIST}{firm.pk}/change/", self.form(firm, **changes))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.place(firm), before)
        errors = response.context["adminform"].form.errors
        self.assertEqual(list(errors), ["latitude"])
        return " ".join(errors["latitude"])

    def test_a_pin_that_cannot_be_right_is_not_saved(self):
        firm = self.new_firm()
        for latitude, longitude, words in (
            (HERE[1], HERE[0], "извън държавата"),
            (HERE[0], "", "и двете числа"),
            ("", HERE[1], "и двете числа"),
            (42.69, 24.5, "повече от 40 км"),
        ):
            with self.subTest(latitude=latitude, longitude=longitude):
                error = self.refused(firm, latitude=latitude, longitude=longitude)
                self.assertIn(words, error)

    def test_the_pin_is_measured_from_the_town_chosen_on_the_page(self):
        firm = self.new_firm()
        error = self.refused(firm, city=city("plovdiv").pk, latitude=THERE[0], longitude=THERE[1])
        self.assertIn("повече от 40 км", error)

    def test_a_new_firm_with_swapped_numbers_is_not_added(self):
        firm = self.new_firm()
        data = self.form(firm, name="Нова", latitude=HERE[1], longitude=HERE[0])
        response = self.client.post(f"{self.LIST}add/", data)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(Business.objects.filter(name="Нова").exists())

    def test_numbers_that_were_not_touched_are_not_checked(self):
        firm = self.new_firm(latitude=THERE[0], longitude=THERE[1])
        Setting.objects.filter(key="place_max_km_from_town").update(value_int=0)
        # Друго поле се записва, макар точката вече да е „далеч“.
        self.post(firm, phone="0888 1")
        self.assertEqual(firm.phone, "0888 1")
        # Примерна фирма: числата ѝ са измислени и не се проверяват.
        sample = self.new_firm("Примерна", is_demo=True)
        self.post(sample, latitude=HERE[1], longitude=HERE[0])


class PublicAnswerTests(TestCase):
    def test_the_source_of_the_place_is_not_public(self):
        owner = User.objects.create_user(email="zala@example.com", role=Role.VENUE)
        firm = make_business(owner, "Зала", latitude=HERE[0], longitude=HERE[1])
        for url in ("/api/businesses/", f"/api/businesses/{firm.pk}/", "/api/businesses/map/"):
            with self.subTest(url=url):
                body = self.client.get(url).content.decode()
                for key in ("place_source", "place_reason", "no_number"):
                    self.assertNotIn(key, body)


class PlaceMigrationTests(TransactionTestCase):
    """directory 0014 върху база с редове: кое място откъде е и двете числа."""

    BEFORE = [("directory", "0012_remove_business_is_approved")]
    AFTER = [("directory", "0014_fill_place_source")]

    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        executor = MigrationExecutor(connection)
        applied = list(executor.loader.applied_migrations)
        nodes = [node for node in applied if node in executor.loader.graph.nodes]
        return executor.loader.project_state(nodes).apps

    def to_latest(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_the_places_already_saved_get_their_source(self):
        self.addCleanup(self.to_latest)
        old = self.migrate(self.BEFORE)
        owner = old.get_model("accounts", "User").objects.create(email="staro@example.com")
        town, _ = old.get_model("directory", "City").objects.get_or_create(
            slug="sofia", defaults={"name": "София", "latitude": 42.7, "longitude": 23.3}
        )
        Business = old.get_model("directory", "Business")
        rows = {
            "sample": {"is_demo": True, "latitude": 42.7, "longitude": 23.3},
            "manual": {"latitude": 42.7, "longitude": 23.3},
            "none": {"address": ADDRESS},
            "half": {"latitude": 42.7},
            "sample without": {"is_demo": True},
        }
        ids = {
            name: Business.objects.create(
                owner=owner, city=town, name=name, category="venue", **extra
            ).pk
            for name, extra in rows.items()
        }
        numbers = old.get_model("core", "Setting").objects
        numbers.filter(key__startswith="place_").delete()
        # Число, което екипът вече е сменил, не се презаписва.
        numbers.create(key="place_max_km_from_town", value_int=10, description="x")

        new = self.migrate(self.AFTER)

        sources = new.get_model("directory", "Business").objects.in_bulk(ids.values())
        self.assertEqual(
            {name: sources[pk].place_source for name, pk in ids.items()},
            {"sample": "sample", "manual": "manual", "none": "", "half": "", "sample without": ""},
        )
        self.assertEqual(
            dict(
                new.get_model("core", "Setting")
                .objects.filter(key__startswith="place_")
                .values_list("key", "value_int")
            ),
            {"place_lookups_per_firm_day": 5, "place_max_km_from_town": 10},
        )

    def test_the_field_has_a_value_in_the_database_itself(self):
        # Старата версия прави фирми, докато новата се качва, и не познава полето.
        self.assertTrue(Business._meta.get_field("place_source").has_db_default())
