"""Проби за смяната на име, град или адрес на одобрена фирма: тя остава видима с
одобрените данни, а новите чакат екипа. Действията от таблото са в
tests_owner_admin.py."""

import json
from datetime import timedelta
from unittest import mock

from django.core import mail as django_mail
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from apps.core.models import AdminAction
from apps.inquiries import services as inquiry_services
from apps.inquiries.testing import make_inquiry, offer_fields
from apps.weddings.models import Wedding

from . import approval
from .models import Business, BusinessStatus, PageChange, PageChangeState
from .testing import city, make_business
from .tests_owner_page import OwnerData, business_user

# Две точки в София и една в Пловдив.
HERE = (42.695, 23.315)
THERE = (42.701, 23.33)
PLOVDIV = (42.1467, 24.7581)

# Нищо от това не бива да стигне до двойките, докато екипът не го одобри.
NEW_NAME = "Зала Непроверена"
NEW_ADDRESS = "ул. Невидима 77"
UNSEEN = ("Непроверена", "Невидима", "42.1467", "24.7581")


class ChangeData(OwnerData):
    def setUp(self):
        self.login(self.owner)

    def patch(self, **body):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.patch(self.url("page/"), body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def row(self) -> PageChange | None:
        return PageChange.objects.filter(business=self.firm).first()

    def live(self):
        return Business.objects.values(
            "name", "city__slug", "address", "latitude", "longitude", "status", "submitted_at"
        ).get(pk=self.firm.pk)

    def team(self, *, approve: bool, change_id=None, reason="Проверихме.") -> str:
        with self.captureOnCommitCallbacks(execute=True):
            return approval.decide_change(
                change_id or self.row().pk, approve=approve, actor=self.moderator, reason=reason
            )

    def decide_page(self, to: str) -> str:
        with self.captureOnCommitCallbacks(execute=True):
            return approval.decide(self.firm.pk, to, actor=self.moderator, reason="Спор.")


class WaitingTests(ChangeData):
    def test_a_new_name_town_or_address_waits_and_the_firm_stays_visible(self):
        before = self.live()
        cases = (
            ({"name": "Зала Рози"}, ["name"]),
            ({"city": "plovdiv"}, ["city"]),
            ({"address": "ул. Друга 5"}, ["address"]),
        )
        for body, fields in cases:
            with self.subTest(body=body):
                PageChange.objects.all().delete()
                answer = self.patch(**body)
                self.assertEqual(
                    (answer["status"], answer["sent_for_check"], answer["is_listed"]),
                    ("approved", True, True),
                )
                self.assertEqual(
                    (answer["name"], answer["address"], answer["city"]["slug"]),
                    ("Зала Липа", "ул. Липа 1", "sofia"),
                )
                self.assertEqual(
                    (answer["change"]["state"], answer["change"]["fields"]), ("waiting", fields)
                )
                self.assertIsNone(answer["change"]["decision"])
                self.assertEqual(self.live(), before)
                self.assertEqual(
                    self.client.get(f"/api/businesses/{self.firm.pk}/").status_code, 200
                )
        # Ходът на собственика не е действие на екипа и не праща писмо.
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_the_other_fields_go_live_with_the_same_save(self):
        answer = self.patch(name=NEW_NAME, phone="0888 000 000", price_to="90")
        self.assertEqual((answer["phone"], answer["price_to"]), ("0888 000 000", "90.00"))
        public = self.client.get(f"/api/businesses/{self.firm.pk}/").json()
        self.assertEqual((public["name"], public["phone"]), ("Зала Липа", "0888 000 000"))
        self.assertEqual(answer["change"]["name"], NEW_NAME)
        # Услуги и заети дни не чакат.
        added = self.client.post(
            self.url("packages/"), {"name": "Зала", "price": "10.00"}, format="json"
        )
        self.assertEqual(added.status_code, 201, added.content)
        busy = self.client.put(self.url(f"busy-dates/{self.day.isoformat()}/"), {}, format="json")
        self.assertEqual(busy.status_code, 200, busy.content)
        self.assertEqual(self.row().name, NEW_NAME)

    def test_only_other_spaces_is_written_at_once(self):
        answer = self.patch(name="Зала  Липа ", address="ул.  Липа 1")
        self.assertEqual((answer["sent_for_check"], answer["change"]), (False, None))
        self.assertIsNone(self.row())

    def test_typing_the_old_values_back_withdraws_the_change(self):
        Business.objects.filter(pk=self.firm.pk).update(
            latitude=HERE[0], longitude=HERE[1], place_source="manual"
        )
        self.patch(address=NEW_ADDRESS, latitude="", longitude="")
        # Формата показва чакащите стойности: празна точка за новия адрес.
        answer = self.patch(address="ул. Липа 1", latitude="", longitude="")
        self.assertEqual(
            (answer["change"], answer["change_withdrawn"], answer["sent_for_check"]),
            (None, True, False),
        )
        self.assertIsNone(self.row())
        self.assertEqual((self.live()["latitude"], self.live()["longitude"]), HERE)

    def test_a_second_change_replaces_the_first_and_keeps_its_place_in_the_queue(self):
        self.patch(name=NEW_NAME)
        first = self.row()
        # Само адресът: името от чакащата промяна остава.
        self.patch(address=NEW_ADDRESS)
        second = self.row()
        self.assertNotEqual(second.pk, first.pk)
        self.assertEqual(
            (second.name, second.address, second.replaced, second.waiting_since),
            (NEW_NAME, NEW_ADDRESS, 1, first.waiting_since),
        )
        self.patch(name="Зала Трета")
        third = self.row()
        self.assertEqual((third.replaced, third.waiting_since), (2, first.waiting_since))
        # Същият запис пак, или само описанието, не прави нов ред.
        self.patch(name="Зала Трета", address=NEW_ADDRESS)
        answer = self.patch(description="Друго описание")
        self.assertEqual((self.row().pk, answer["sent_for_check"]), (third.pk, False))

    def test_what_the_team_has_already_typed_does_not_make_a_new_change(self):
        for field, value in (("name", "Зала Рози"), ("address", "ул. Друга 5")):
            with self.subTest(typed=field):
                Business.objects.filter(pk=self.firm.pk).update(
                    name="Зала Липа", address="ул. Липа 1"
                )
                PageChange.objects.all().delete()
                self.patch(name="Зала Рози", address="ул. Друга 5")
                first = self.row()
                firm = Business.objects.get(pk=self.firm.pk)
                setattr(firm, field, value)
                firm.save()
                answer = self.patch(description=f"Ново описание след {field}.")
                self.assertFalse(answer["sent_for_check"])
                self.assertEqual((self.row().pk, self.row().replaced), (first.pk, 0))

    def test_a_new_change_takes_nothing_from_one_with_nothing_left(self):
        """Старата вече е на страницата: новата не чака от нейната дата."""
        self.patch(name=NEW_NAME)
        long_ago = timezone.now() - timedelta(days=60)
        PageChange.objects.filter(business=self.firm).update(
            waiting_since=long_ago, sent_at=long_ago, replaced=3
        )
        Business.objects.filter(pk=self.firm.pk).update(name=NEW_NAME)
        self.assertTrue(self.patch(name="Съвсем нова")["sent_for_check"])
        row = self.row()
        self.assertEqual((row.name, row.replaced), ("Съвсем нова", 0))
        self.assertEqual(row.waiting_since, row.sent_at)
        self.assertGreater(row.waiting_since, long_ago)

    def test_a_pin_of_a_typed_address_does_not_replace_the_one_on_the_page(self):
        self.patch(name="Зала Рози", address="ул. Друга 5", latitude=HERE[0], longitude=HERE[1])
        firm = Business.objects.get(pk=self.firm.pk)
        firm.address, firm.latitude, firm.longitude = "ул. Друга 5", *THERE
        firm.save()
        answer = self.patch(description="Ново описание.")
        self.assertFalse(answer["sent_for_check"])
        self.assertEqual(
            (answer["change"]["moves_place"], answer["change"]["latitude"]), (False, None)
        )
        self.team(approve=True)
        live = self.live()
        self.assertEqual((live["name"], live["latitude"], live["longitude"]), ("Зала Рози", *THERE))

    def test_every_other_state_saves_directly(self):
        for status in ("draft", "pending", "returned", "hidden"):
            with self.subTest(status=status):
                self.put(status, name="Зала Липа")
                answer = self.patch(name=NEW_NAME)
                self.assertEqual(
                    (answer["name"], answer["sent_for_check"], answer["change"]),
                    (NEW_NAME, False, None),
                )
                self.assertIsNone(self.row())

    def test_the_withdraw_address(self):
        self.patch(name=NEW_NAME)
        answer = self.client.delete(self.url("page/change/")).json()
        self.assertEqual((answer["change"], answer["change_withdrawn"]), (None, True))
        self.assertIsNone(self.row())
        again = self.client.delete(self.url("page/change/"))
        self.assertEqual((again.status_code, again.json()["change_withdrawn"]), (200, False))

    def test_who_may_withdraw(self):
        self.patch(name=NEW_NAME)
        missing = self.client.delete("/api/businesses/999999/page/change/")
        self.login(self.other_owner)
        foreign = self.client.delete(self.url("page/change/"))
        self.assertEqual((foreign.status_code, missing.status_code), (404, 404))
        self.assertEqual(foreign.json(), missing.json())
        waiting = business_user("chaka@example.com", verified=False)
        Business.objects.filter(pk=self.firm.pk).update(owner=waiting)
        for user, expected in ((waiting, 403), (None, 401)):
            with self.subTest(expected=expected):
                self.login(user)
                response = self.client.delete(self.url("page/change/"))
                self.assertEqual(response.status_code, expected)
        self.assertIsNotNone(self.row())

    def test_the_list_of_my_firms_says_what_waits(self):
        def state():
            (firm,) = self.client.get("/api/auth/me/").json()["businesses"]
            return firm["change_state"]

        self.assertEqual(state(), "")
        self.patch(name=NEW_NAME)
        self.assertEqual(state(), "waiting")
        self.team(approve=False)
        self.assertEqual(state(), "returned")

    def test_a_row_must_change_something(self):
        now = timezone.now()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PageChange.objects.create(business=self.firm, sent_at=now, waiting_since=now)


class NothingUncheckedReachesCouplesTests(ChangeData):
    def setUp(self):
        super().setUp()
        self.wedding = Wedding.objects.create(owner=self.couple, title="Мария и Иван")

    def public_answers(self) -> dict:
        self.login(self.couple)
        pk, wedding = self.firm.pk, self.wedding.pk
        urls = (
            "/api/businesses/",
            f"/api/businesses/{pk}/",
            "/api/businesses/map/",
            "/api/businesses/?city=plovdiv",
            "/api/businesses/?city=sofia",
            "/api/businesses/?q=Липа",
            "/api/businesses/?q=Непроверена",
            "/api/cities/",
            f"/api/weddings/{wedding}/favourites/",
            f"/api/weddings/{wedding}/inquiries/",
            f"/api/weddings/{wedding}/deals/",
        )
        answers = {}
        for url in urls:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200, url)
            answers[url] = response.content.decode()
        self.login(self.owner)
        return answers

    def test_search_map_page_favourites_and_deals_keep_the_old_data(self):
        inquiry = make_inquiry(self.wedding, self.firm)
        recipient = inquiry.recipients.get()
        self.login(self.couple)
        added = self.client.post(
            f"/api/weddings/{self.wedding.pk}/favourites/",
            {"business": self.firm.pk},
            format="json",
        )
        self.assertEqual(added.status_code, 201, added.content)
        self.login(self.owner)
        before = self.public_answers()

        self.patch(name=NEW_NAME, address=NEW_ADDRESS, city="plovdiv",
                   latitude=PLOVDIV[0], longitude=PLOVDIV[1])
        self.assertEqual(self.public_answers(), before)

        # Фирмата отговаря, праща оферта и тя се приема, докато промяната чака.
        inquiry_services.create_offer(recipient, offer_fields())
        offer = inquiry_services.send_offer(recipient)
        inquiry_services.accept_offer(offer, by=self.couple)
        for url, content in self.public_answers().items():
            for unseen in UNSEEN:
                if "q=" in url and unseen == "Непроверена":
                    continue
                self.assertNotIn(unseen, content, url)
        deals = self.public_answers()[f"/api/weddings/{self.wedding.pk}/deals/"]
        self.assertIn("Зала Липа", deals)
        found = self.client.get("/api/businesses/?q=Непроверена").json()
        self.assertEqual(found["count"], 0)


class TeamDecisionTests(ChangeData):
    def test_approving_puts_the_new_values_on_the_page(self):
        self.patch(name=NEW_NAME, address=NEW_ADDRESS)
        # Екипът поправя друго поле от таблото, докато промяната чака.
        Business.objects.filter(pk=self.firm.pk).update(city=city("varna"), phone="032 1")
        django_mail.outbox.clear()
        self.assertEqual(self.team(approve=True), approval.DONE)
        firm = self.fresh()
        self.assertEqual(
            (firm.name, firm.address, firm.city.slug, firm.phone, firm.status),
            (NEW_NAME, NEW_ADDRESS, "varna", "032 1", "approved"),
        )
        self.assertIsNone(self.row())
        log = AdminAction.objects.get()
        self.assertEqual(
            (log.actor, log.action, log.reason, log.details),
            (
                self.moderator,
                AdminAction.BUSINESS_CHANGE_APPROVED,
                "Проверихме.",
                f"name: Зала Липа → {NEW_NAME}; address",
            ),
        )
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, [self.owner.email])
        self.assertIn("Проверихме.", letter.body)
        self.assertIn(NEW_NAME, letter.body)

    def test_returning_leaves_the_page_and_tells_the_owner_why(self):
        before = self.live()
        self.patch(name=NEW_NAME, city="plovdiv")
        django_mail.outbox.clear()
        self.assertEqual(self.team(approve=False, reason="Името не е ясно."), approval.DONE)
        self.assertEqual(self.live(), before)
        page = self.client.get(self.url("page/")).json()
        self.assertEqual(
            (page["change"]["state"], page["change"]["decision"]["reason"]),
            ("returned", "Името не е ясно."),
        )
        self.assertEqual((page["change"]["name"], page["name"]), (NEW_NAME, "Зала Липа"))
        log = AdminAction.objects.get()
        self.assertEqual(
            (log.action, log.details),
            (
                AdminAction.BUSINESS_CHANGE_RETURNED,
                f"name: Зала Липа → {NEW_NAME}; town: София → Пловдив",
            ),
        )
        (letter,) = django_mail.outbox
        self.assertIn("Зала Липа", letter.body)
        self.assertIn("Името не е ясно.", letter.body)
        self.assertNotIn(NEW_NAME, letter.body)
        # Върната промяна не се пълни в запис на друго поле и не изчезва.
        self.patch(phone="0888 000 000")
        self.assertEqual(self.row().state, PageChangeState.RETURNED)
        # Нова промяна след връщане започва начисто.
        answer = self.patch(name="Зала Друга")
        self.assertEqual((answer["sent_for_check"], answer["change"]["state"]), (True, "waiting"))
        self.assertEqual((self.row().replaced, self.row().city_id), (0, None))

    def test_the_team_cannot_approve_what_it_has_not_seen(self):
        self.patch(name=NEW_NAME)
        seen = self.row().pk
        self.patch(name="Зала Подменена")
        self.assertEqual(self.team(approve=True, change_id=seen), approval.GONE)
        self.assertEqual(self.fresh().name, "Зала Липа")
        newest = self.row().pk
        self.client.delete(self.url("page/change/"))
        self.assertEqual(self.team(approve=True, change_id=newest), approval.GONE)
        self.patch(name=NEW_NAME)
        decided = self.row().pk
        self.assertEqual(self.team(approve=False, change_id=decided), approval.DONE)
        self.assertEqual(self.team(approve=True, change_id=decided), approval.GONE)
        self.assertEqual(AdminAction.objects.count(), 1)
        self.assertEqual(self.fresh().name, "Зала Липа")

    def test_a_firm_that_is_not_approved_is_not_changed(self):
        self.patch(name=NEW_NAME)
        Business.objects.filter(pk=self.firm.pk).update(status=BusinessStatus.HIDDEN)
        self.assertEqual(self.team(approve=True), approval.REFUSED)
        self.assertEqual(self.fresh().name, "Зала Липа")

    def test_the_page_is_not_returned_while_a_change_waits(self):
        self.patch(name=NEW_NAME)
        django_mail.outbox.clear()
        result = approval.decide(
            self.firm.pk, BusinessStatus.RETURNED, actor=self.moderator, reason="Не."
        )
        self.assertEqual(result, approval.CHANGE_WAITS)
        self.assertEqual(self.fresh().status, BusinessStatus.APPROVED)
        self.assertIsNotNone(self.row())
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_hiding_drops_the_change_and_a_later_approval_shows_the_old_data(self):
        self.patch(name=NEW_NAME)
        django_mail.outbox.clear()
        with self.captureOnCommitCallbacks(execute=True):
            approval.decide(
                self.firm.pk, BusinessStatus.HIDDEN, actor=self.moderator, reason="Спор."
            )
        self.assertIsNone(self.row())
        self.assertIn("waiting change dropped", AdminAction.objects.get().details)
        (letter,) = django_mail.outbox
        self.assertIn("отпада", letter.body)
        approval.decide(
            self.firm.pk, BusinessStatus.APPROVED, actor=self.moderator, reason="Уредено."
        )
        self.assertEqual((self.fresh().name, self.row()), ("Зала Липа", None))

    def test_what_the_team_has_typed_itself_leaves_nothing_to_decide(self):
        for approve in (True, False):
            with self.subTest(approve=approve):
                self.patch(name=f"{NEW_NAME} {approve}")
                Business.objects.filter(pk=self.firm.pk).update(name=f"{NEW_NAME}  {approve}")
                django_mail.outbox.clear()
                self.assertEqual(self.team(approve=approve), approval.GONE)
                self.assertIsNone(self.row())
        self.assertFalse(AdminAction.objects.exists())
        self.assertEqual(django_mail.outbox, [])
        self.assertEqual(self.fresh().name, f"{NEW_NAME}  False")

    def test_a_change_with_nothing_left_does_not_stop_the_return_or_hiding(self):
        for to in (BusinessStatus.RETURNED, BusinessStatus.HIDDEN):
            with self.subTest(to=to):
                self.patch(name=f"{NEW_NAME} {to}")
                Business.objects.filter(pk=self.firm.pk).update(name=f"{NEW_NAME} {to}")
                self.assertEqual(self.decide_page(to), approval.DONE)
                self.assertIsNone(self.row())
                log = AdminAction.objects.order_by("-id").first()
                self.assertEqual(log.details, f"status: approved → {to}")
                self.assertNotIn("Промяната на името", django_mail.outbox[-1].body)
                Business.objects.filter(pk=self.firm.pk).update(status=BusinessStatus.APPROVED)

    def test_a_returned_change_is_not_dropped_without_a_word(self):
        for to in (BusinessStatus.HIDDEN, BusinessStatus.RETURNED):
            with self.subTest(to=to):
                self.patch(name=NEW_NAME)
                self.team(approve=False)
                django_mail.outbox.clear()
                self.assertEqual(self.decide_page(to), approval.DONE)
                self.assertIsNone(self.row())
                log = AdminAction.objects.order_by("-id").first()
                self.assertEqual(
                    log.details, f"status: approved → {to}; returned change dropped"
                )
                (letter,) = django_mail.outbox
                self.assertIn("която екипът не прие, вече не се пази.", letter.body)
                self.assertNotIn("чакаше преглед", letter.body)
                Business.objects.filter(pk=self.firm.pk).update(status=BusinessStatus.APPROVED)

    def test_a_sample_firm_gets_no_letter(self):
        Business.objects.filter(pk=self.firm.pk).update(is_demo=True)
        self.patch(name=NEW_NAME)
        django_mail.outbox.clear()
        self.assertEqual(self.team(approve=True), approval.DONE)
        self.assertEqual(django_mail.outbox, [])


@override_settings(GEOCODER="nominatim")
class ChangedPlaceTests(ChangeData):
    """Мястото на картата: услугата е включена, но подменена."""

    def setUp(self):
        super().setUp()
        Business.objects.filter(pk=self.firm.pk).update(
            latitude=HERE[0], longitude=HERE[1], place_source="manual"
        )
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

    def point(self):
        rows = Business.objects.values_list("latitude", "longitude", "place_source")
        return rows.get(pk=self.firm.pk)

    def test_the_new_address_is_looked_up_only_after_approval(self):
        self.patch(address="ул. Шипка 6", latitude=HERE[0], longitude=HERE[1])
        self.assertEqual(self._fetch.call_count, 0)
        self.assertEqual(self.point(), (*HERE, "manual"))
        self.team(approve=True)
        self.assertEqual(self._fetch.call_count, 1)
        self.assertEqual(self.point(), (*THERE, "address"))

    def test_without_a_number_or_with_only_a_new_name_nothing_is_asked(self):
        answer = self.patch(name=NEW_NAME)
        self.assertEqual(answer["change"]["place_reason"], "")
        self.team(approve=True)
        self.assertEqual(self.point(), (*HERE, "manual"))
        answer = self.patch(address="кв. Лозенец")
        self.assertEqual(answer["change"]["place_reason"], "no_number")
        self.team(approve=True)
        self.assertEqual(self._fetch.call_count, 0)
        self.assertEqual(self.point(), (None, None, ""))

    def test_with_only_a_new_name_a_moved_pin_is_live_at_once(self):
        self.patch(name=NEW_NAME, latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(self.point(), (*THERE, "manual"))
        self.assertIsNone(self.row().latitude)

    def test_a_pin_for_a_new_address_waits_with_it(self):
        answer = self.patch(address="ул. Шипка 6", latitude=THERE[0], longitude=THERE[1])
        self.assertEqual(
            (answer["latitude"], answer["change"]["latitude"]), (HERE[0], THERE[0])
        )
        self.assertEqual(self.point(), (*HERE, "manual"))
        # Преместена още веднъж, докато чака: нова версия.
        self.patch(latitude=42.71, longitude=23.34)
        self.assertEqual((self.row().latitude, self.row().replaced), (42.71, 1))
        self.assertEqual(self.point(), (*HERE, "manual"))
        self.team(approve=True)
        self.assertEqual(self.point(), (42.71, 23.34, "manual"))
        self.assertEqual(self._fetch.call_count, 0)

    def test_a_removed_pin_of_a_waiting_address_leaves_the_live_one(self):
        self.patch(address=NEW_ADDRESS, latitude=THERE[0], longitude=THERE[1])
        self.patch(latitude="", longitude="")
        self.assertIsNone(self.row().latitude)
        self.assertEqual(self.point(), (*HERE, "manual"))

    def test_the_old_pin_sent_with_a_new_address_is_not_its_pin(self):
        self.patch(address=NEW_ADDRESS, latitude=HERE[0], longitude=HERE[1])
        self.assertIsNone(self.row().latitude)

    def test_the_pin_is_checked_against_the_waiting_town(self):
        self.patch(city="plovdiv")
        response = self.client.patch(
            self.url("page/"), {"latitude": THERE[0], "longitude": THERE[1]}, format="json"
        )
        self.assertEqual(response.json(), {"latitude": ["place_too_far"]})
        self.patch(latitude=PLOVDIV[0], longitude=PLOVDIV[1])
        self.assertEqual((self.row().latitude, self.point()), (PLOVDIV[0], (*HERE, "manual")))

    def test_a_pin_beyond_a_lowered_limit_is_dropped_at_approval(self):
        self.patch(address="ул. Шипка 6", latitude=THERE[0], longitude=THERE[1])
        with mock.patch("apps.directory.places.check_pin", return_value="place_too_far"):
            with self.captureOnCommitCallbacks(execute=False):
                approval.decide_change(
                    self.row().pk, approve=True, actor=self.moderator, reason="Да."
                )
        self.assertEqual(self.point(), (None, None, ""))


class PageChangeMigrationTests(TransactionTestCase):
    """Миграцията само добавя таблица: напред и назад, без да пипа фирмите."""

    def migrate(self, targets) -> set[str]:
        MigrationExecutor(connection).migrate(targets)
        return set(connection.introspection.table_names())

    def test_forward_and_back(self):
        latest = MigrationExecutor(connection).loader.graph.leaf_nodes()
        try:
            before = self.migrate([("directory", "0018_business_coverage")])
            self.assertNotIn("directory_pagechange", before)
            after = self.migrate([("directory", "0019_page_change")])
            self.assertEqual(after - before, {"directory_pagechange"})
        finally:
            self.migrate(latest)
