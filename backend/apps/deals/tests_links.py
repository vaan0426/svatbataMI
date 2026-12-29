"""What the fields that link inquiries, deals, tasks and the budget give away, and to whom."""

import json
from datetime import timedelta
from decimal import Decimal

from django.core import mail as django_mail
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts import demo
from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.budget.models import BudgetLine
from apps.budget.services import summarize
from apps.core.sql_depth import MAX_NESTING, nesting
from apps.directory.models import Business
from apps.inquiries import services
from apps.inquiries.models import Inquiry, Offer, OfferStatus, Side
from apps.inquiries.testing import make_inquiry, offer_fields
from apps.inquiries.tests_api import couple_url, firm_url
from apps.weddings.models import MemberPreset, Task, Wedding, WeddingMember

from .models import Deal, Instalment
from .services import cancel
from .tests import couple_deals, firm_deals
from .tests_tracks import TrackCase
from .visibility import visible_deals

SECRET = "Flight over the balcony"


def text_of(response) -> str:
    return json.dumps(response.json(), ensure_ascii=False)


class TaskTitleTests(TrackCase):
    """The name of the task goes only to the one who sees the task itself."""

    def setUp(self):
        super().setUp()
        self.task = Task.objects.create(
            wedding=self.wedding, title=SECRET, track="bride", is_private=True
        )
        self.sent = self.recipient(task=self.task)
        self.deal = self.deal_from(self.sent)

    def everything_for(self, user):
        """Every address that says something about an inquiry, a deal or the costs."""
        self.login(user)
        inquiry, wedding = self.sent.inquiry_id, self.wedding
        return [
            self.client.get(url)
            for url in (
                couple_url(wedding),
                couple_url(wedding, inquiry),
                couple_deals(wedding),
                couple_deals(wedding, self.deal.pk),
                f"/api/weddings/{wedding.pk}/budget/",
                firm_url(self.firm_a),
                firm_url(self.firm_a, self.sent.pk),
                firm_deals(self.firm_a),
                firm_deals(self.firm_a, self.deal.pk),
            )
        ]

    def title_for(self, user):
        self.login(user)
        (row,) = self.client.get(couple_url(self.wedding)).data["results"]
        one = self.client.get(couple_url(self.wedding, self.sent.inquiry_id)).data
        self.assertEqual(row["task_title"], one["task_title"])
        return row["task_title"]

    def test_only_its_owner_reads_the_name(self):
        self.assertEqual(self.title_for(self.couple), SECRET)
        people = [self.partner, self.owner_a, self.owner_b, self.stranger]
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            helper = make_user(f"{preset}@example.com")
            WeddingMember.objects.create(
                wedding=self.wedding, user=helper, preset=preset, side="bride"
            )
            people.append(helper)
        for user in people:
            for response in self.everything_for(user):
                with self.subTest(user=user.email, url=response.request["PATH_INFO"]):
                    self.assertNotIn(SECRET, text_of(response))

    def test_a_shared_task_hidden_later_takes_its_name_away(self):
        Task.objects.filter(pk=self.task.pk).update(is_private=False)
        self.assertEqual(self.title_for(self.partner), SECRET)
        self.hide(self.task, "bride")
        for response in self.everything_for(self.partner):
            self.assertNotIn(SECRET, text_of(response))

    def test_a_deleted_task_leaves_no_name(self):
        self.task.delete()
        self.assertIsNone(self.title_for(self.couple))
        self.login(self.partner)
        self.assertEqual(self.client.get(couple_url(self.wedding)).data["count"], 0)

    def test_the_answers_to_a_write_carry_the_same_and_no_more(self):
        self.login(self.couple)
        parts = (self.sent.inquiry_id, "recipients", self.sent.pk, "messages")
        wrote = self.client.post(couple_url(self.wedding, *parts), {"text": "?"})
        self.assertEqual((wrote.status_code, wrote.data["task_title"]), (201, SECRET))
        self.login(self.owner_a)
        url = firm_url(self.firm_a, self.sent.pk, "messages")
        self.assertNotIn(SECRET, text_of(self.client.post(url, {"text": "!"})))

    def test_no_letter_names_the_task(self):
        django_mail.outbox.clear()
        self.deal_from(self.sent, final_price="1300.00")
        self.assertTrue(django_mail.outbox)
        for letter in django_mail.outbox:
            self.assertNotIn(SECRET, letter.subject + letter.body)


class NextDueTests(TrackCase):
    """The sum for the earliest day holds only what the reader sees."""

    def setUp(self):
        super().setUp()
        self.day = timezone.localdate() + timedelta(days=60)
        self.shared = self.on_day(self.firm_a, self.task, "1000.00", self.day)

    def on_day(self, firm, task, price, day, deposit="0.00") -> Deal:
        return self.deal_from(
            self.recipient(firm, task=task),
            final_price=price,
            deposit_amount=deposit,
            performance_date=str(day),
        )

    def due(self, user):
        """As the address of the budget says it."""
        self.login(user)
        response = self.client.get(f"/api/weddings/{self.wedding.pk}/budget/")
        row = response.data["deals"]["next_due"]
        return row and (row["date"], row["amount"])

    def test_a_surprise_on_the_same_day_is_only_in_the_sum_of_its_owner(self):
        self.on_day(self.firm_b, self.hers, "70.00", self.day)
        self.assertEqual(self.due(self.couple), (str(self.day), "1070.00"))
        self.assertEqual(self.due(self.partner), (str(self.day), "1000.00"))

    def test_a_surprise_on_an_earlier_day_does_not_move_the_day_of_the_other(self):
        sooner = self.day - timedelta(days=20)
        surprise = self.on_day(self.firm_b, self.hers, "70.00", sooner)
        self.assertEqual(self.due(self.couple), (str(sooner), "70.00"))
        self.assertEqual(self.due(self.partner), (str(self.day), "1000.00"))
        # Still so without the task, the offer and the whole inquiry.
        self.hers.delete()
        self.assertEqual(self.due(self.partner), (str(self.day), "1000.00"))
        surprise.recipient.inquiry.delete()
        self.assertEqual(self.due(self.partner), (str(self.day), "1000.00"))
        self.assertEqual(self.due(self.couple), (str(sooner), "70.00"))

    def test_marks_cancelling_and_a_deposit_without_a_day(self):
        other = self.on_day(self.firm_b, None, "500.00", self.day, deposit="200.00")
        self.assertEqual(self.due(self.partner), (str(self.day), "1300.00"))
        # What one side alone has marked is no longer "not marked".
        self.assertEqual(self.mark(self.shared, self.owner_a, "400.00").status_code, 201)
        self.assertEqual(self.due(self.partner), (str(self.day), "900.00"))
        self.assertEqual(self.mark(self.shared, self.couple, "600.00").status_code, 201)
        self.assertEqual(self.due(self.partner), (str(self.day), "300.00"))
        cancel(other, by=self.couple, side=Side.COUPLE, reason="No.")
        self.assertIsNone(self.due(self.partner))

    def test_a_deal_whose_inquiry_is_deleted_still_counts(self):
        self.shared.recipient.inquiry.delete()
        for user in (self.couple, self.partner):
            self.assertEqual(self.due(user), (str(self.day), "1000.00"))

    def test_an_older_version_and_another_wedding_do_not_count(self):
        self.deal_from(
            self.shared.recipient,
            final_price="1100.00",
            deposit_amount="0.00",
            performance_date=str(self.day),
        )
        other = Wedding.objects.create(owner=self.stranger, title="Other")
        make_inquiry(other, self.firm_a)
        self.assertEqual(self.due(self.couple), (str(self.day), "1100.00"))
        self.assertIsNone(summarize(other, self.stranger).deals.next_due)
        self.assertIsNone(summarize(self.wedding, self.stranger).deals.next_due)
        self.assertIsNone(summarize(self.wedding).deals.next_due)

    def test_no_helper_gets_a_sum(self):
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            helper = make_user(f"{preset}@example.com")
            WeddingMember.objects.create(
                wedding=self.wedding, user=helper, preset=preset, side="bride"
            )
            self.login(helper)
            response = self.client.get(f"/api/weddings/{self.wedding.pk}/budget/")
            self.assertIn(response.status_code, (403, 404))
            self.assertIsNone(summarize(self.wedding, helper).deals.next_due)


class ReplacedTests(TrackCase):
    """`deal`, `deal_replaced`, `deal_cancelled` for both sides and `inquiry_recipient`."""

    def setUp(self):
        super().setUp()
        self.first = self.recipient()
        self.deal = self.deal_from(self.first)

    def seen(self, recipient) -> tuple:
        self.login(recipient.business.owner)
        rows = self.client.get(firm_url(recipient.business)).data["results"]
        (row,) = [row for row in rows if row["id"] == recipient.pk]
        one = self.client.get(firm_url(recipient.business, recipient.pk)).data
        self.assertNotIn("deal", row)
        state = one["deal_replaced"], one["deal_cancelled"]
        self.assertEqual((row["deal_replaced"], row["deal_cancelled"]), state)
        # Nothing here is hidden, so the two of the couple read the same as the firm.
        if recipient.inquiry.wedding == self.wedding:
            for user in (self.couple, self.partner):
                self.assertEqual(self.couple_reads(recipient, user), state)
        return one["deal"], *state

    def couple_reads(self, recipient, user) -> tuple:
        """(deal_replaced, deal_cancelled), the same in the list and in the inquiry."""
        self.login(user)
        rows = self.client.get(couple_url(self.wedding)).data["results"]
        one = self.client.get(couple_url(self.wedding, recipient.inquiry_id)).data
        (listed,) = [row for row in rows if row["id"] == recipient.inquiry_id]
        states = []
        for inquiry in (listed, one):
            (row,) = [row for row in inquiry["recipients"] if row["id"] == recipient.pk]
            self.assertNotIn("deal", row)
            states.append((row["deal_replaced"], row["deal_cancelled"]))
        self.assertEqual(states[0], states[1])
        return states[0]

    def test_a_hidden_deal_says_nothing_in_the_shared_inquiry_it_began_from(self):
        """The newer inquiry is hidden after the yes: the partner must not learn of it."""
        second = self.recipient(task=self.task)
        self.assertEqual(self.deal_from(second), self.deal)
        self.assertEqual(self.couple_reads(self.first, self.partner), (True, False))
        self.hide(self.task, "bride")
        self.assert_absent(self.deal, self.partner)
        self.assertEqual(self.couple_reads(self.first, self.couple), (True, False))
        self.assertEqual(self.couple_reads(self.first, self.partner), (False, False))
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        self.assertEqual(self.couple_reads(self.first, self.couple), (True, True))
        self.assertEqual(self.couple_reads(self.first, self.partner), (False, False))
        # Still so without the task and without the whole hidden inquiry.
        self.task.delete()
        self.assertEqual(self.couple_reads(self.first, self.partner), (False, False))
        second.inquiry.delete()
        self.assertEqual(self.couple_reads(self.first, self.partner), (False, False))

    def test_three_versions_in_the_same_conversation_replace_nothing(self):
        self.deal_from(self.first, final_price="1300.00")
        self.assertEqual(self.deal_from(self.first, final_price="1400.00"), self.deal)
        self.assertEqual(self.deal.versions.count(), 3)
        self.assertEqual(self.seen(self.first), (self.deal.pk, False, False))

    def test_the_conversation_of_the_last_of_three_versions_is_in_force(self):
        second = self.recipient()
        self.assertEqual(self.deal_from(second), self.deal)
        self.assertEqual(self.seen(self.first), (self.deal.pk, True, False))
        self.assertEqual(self.seen(second), (self.deal.pk, False, False))
        self.assertEqual(self.deal_from(self.first, final_price="1400.00"), self.deal)
        self.assertEqual(self.seen(self.first), (self.deal.pk, False, False))
        self.assertEqual(self.seen(second), (self.deal.pk, True, False))

    def test_a_deleted_offer_of_the_same_conversation_is_not_another_one(self):
        self.deal_from(self.first, final_price="1300.00")
        self.first.offers.get(final_price="1300.00").delete()
        self.assertEqual(self.seen(self.first), (self.deal.pk, False, False))

    def test_replaced_stays_when_the_newer_conversation_is_deleted(self):
        second = self.recipient()
        self.deal_from(second)
        second.inquiry.delete()
        self.assertEqual(self.seen(self.first), (self.deal.pk, True, False))
        card = self.card(self.deal).data
        self.assertEqual((card["inquiry"], card["inquiry_recipient"]), (None, None))

    def test_cancelled_and_agreed_again_from_another_conversation(self):
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        self.assertEqual(self.seen(self.first), (self.deal.pk, False, True))
        second = self.recipient()
        self.assertEqual(self.deal_from(second), self.deal)
        self.assertEqual(self.seen(self.first), (self.deal.pk, True, False))
        self.assertEqual(self.seen(second), (self.deal.pk, False, False))
        self.assertEqual(self.cancel_firm(self.deal).status_code, 200)
        self.assertEqual(self.seen(self.first), (self.deal.pk, True, True))
        self.assertEqual(self.seen(second), (self.deal.pk, False, True))

    def test_another_firm_and_another_wedding_change_nothing_here(self):
        inquiry = make_inquiry(self.wedding, self.firm_a, self.firm_b)
        own, others = inquiry.recipients.order_by("id")
        theirs = self.deal_from(others)
        self.assertEqual(self.seen(own), (None, False, False))
        self.assertEqual(self.seen(others), (theirs.pk, False, False))
        self.assertEqual(self.cancel_firm(theirs).status_code, 200)
        self.assertEqual(self.seen(own), (None, False, False))
        self.assertEqual(self.seen(self.first), (self.deal.pk, False, False))

        other = Wedding.objects.create(owner=self.stranger, title="Other")
        foreign = make_inquiry(other, self.firm_a).recipients.get()
        self.login(self.stranger)
        self.assertEqual(self.client.get(couple_deals(other)).data["count"], 0)
        for url in (couple_deals(other, self.deal.pk), couple_deals(self.wedding, self.deal.pk)):
            self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.seen(foreign), (None, False, False))

    def test_a_deleted_wedding_leaves_the_firm_its_deal_and_no_inquiry(self):
        self.wedding.delete()
        self.login(self.owner_a)
        self.assertEqual(self.client.get(firm_url(self.firm_a)).data["count"], 0)
        card = self.client.get(firm_deals(self.firm_a, self.deal.pk))
        self.assertEqual((card.status_code, card.data["inquiry"]), (200, None))

    def test_a_deal_never_points_to_an_inquiry_its_reader_does_not_see(self):
        """The offer is deleted from the team panel and only then the task is hidden."""
        sent = self.recipient(self.firm_b, task=self.task)
        deal = self.deal_from(sent)
        self.assertEqual(self.card(deal, self.partner).data["inquiry_recipient"], sent.pk)
        sent.offers.all().delete()
        self.hide(self.task, "bride")
        self.login(self.partner)
        url = couple_url(self.wedding, sent.inquiry_id)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assert_absent(deal, self.partner)
        self.assertIs(self.card(deal).data["hidden_from_partner"], True)


class TrialRestaurantTests(APITestCase):
    """The new fields show the trial restaurant nothing of a real couple."""

    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        cls.couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        cls.firm = Business.objects.get(owner=cls.restaurant)
        person = make_user("real@example.com")
        wedding = Wedding.objects.create(owner=person, title="Real")
        cls.real = make_inquiry(wedding, cls.firm).recipients.get()
        offer = Offer.objects.create(
            recipient=cls.real,
            status=OfferStatus.SENT,
            sent_at=timezone.now(),
            **offer_fields(),
        )
        services.accept_offer(offer, by=person)
        cls.deal = Deal.objects.get(versions__offer=offer)

    def log_in(self, user):
        token = RefreshToken.for_user(user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def test_only_the_sample_couple_is_in_the_inquiries(self):
        self.log_in(self.restaurant)
        rows = self.client.get(firm_url(self.firm)).json()["results"]
        self.assertTrue(rows)
        self.assertNotIn(self.real.pk, [row["id"] for row in rows])
        sample = {deal.pk for deal in Deal.objects.filter(wedding__owner=self.couple)}
        for row in rows:
            one = self.client.get(firm_url(self.firm, row["id"])).json()
            self.assertIn(one["deal"], sample | {None})
            self.assertNotEqual(one["deal"], self.deal.pk)
        missing = self.client.get(firm_url(self.firm, 10**9))
        hidden = self.client.get(firm_url(self.firm, self.real.pk))
        self.assertEqual((hidden.status_code, hidden.json()), (404, missing.json()))

    def test_the_trial_couple_reads_the_new_fields_and_marks_nothing(self):
        self.log_in(self.couple)
        wedding = Wedding.objects.get(owner=self.couple)
        rows = self.client.get(couple_url(wedding)).json()["results"]
        self.assertTrue(any(row["task_title"] for row in rows))
        for row in self.client.get(couple_deals(wedding)).json()["results"]:
            parts = (row["inquiry"], "recipients", row["inquiry_recipient"], "messages")
            url = couple_url(wedding, *parts)
            refused = self.client.post(url, {"text": "?"}, format="json")
            self.assertEqual((refused.status_code, refused.json()["code"]), (403, "demo_read_only"))


class QueryCountTests(TrackCase):
    """The lists ask the database the same number of times for two rows and for six."""

    def fill(self, number):
        for index in range(number):
            task = Task.objects.create(
                wedding=self.wedding,
                title=f"Task {index}",
                track="bride",
                is_private=index % 2 == 0,
            )
            # The lines of the budget: one of the task and one written by hand.
            private_of = "bride" if index % 2 == 0 else ""
            for extra in ({"task": task}, {}):
                BudgetLine.objects.create(
                    wedding=self.wedding,
                    category="photo",
                    title=f"Line {index}",
                    planned=Decimal("1.00"),
                    private_of=private_of,
                    **extra,
                )
            inquiry = make_inquiry(self.wedding, self.firm_a, self.firm_b, task=task)
            for recipient in inquiry.recipients.all():
                offer = Offer.objects.create(recipient=recipient, **offer_fields())
                deal = Deal.objects.create(
                    wedding=self.wedding,
                    business=recipient.business,
                    category="photo",
                    recipient=recipient,
                )
                version = deal.versions.create(
                    number=1,
                    snapshot={
                        "offer": {
                            "final_price": "1.00",
                            "currency": "EUR",
                            "performance_date": "2030-01-01",
                        }
                    },
                    content_hash="x",
                    terms_version=1,
                    accepted_at=timezone.now(),
                    offer=offer,
                )
                Instalment.objects.create(
                    version=version,
                    kind="rest",
                    amount=Decimal("1.00"),
                    due_date=timezone.localdate(),
                )

    def count(self, user, url) -> int:
        self.login(user)
        with CaptureQueriesContext(connection) as queries:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)
        return len(queries)

    def test_more_rows_cost_no_more_queries(self):
        lists = (
            (self.couple, couple_url(self.wedding)),
            (self.owner_a, firm_url(self.firm_a)),
            (self.couple, couple_deals(self.wedding)),
            (self.owner_a, firm_deals(self.firm_a)),
            (self.couple, f"/api/weddings/{self.wedding.pk}/budget/"),
            # The other one of the couple has rows hidden from him: the list of those is
            # read once, whatever its length.
            (self.partner, couple_url(self.wedding)),
            (self.partner, couple_deals(self.wedding)),
        )
        self.fill(2)
        before = [self.count(*address) for address in lists]
        self.fill(4)
        for address, expected in zip(lists, before, strict=True):
            with self.subTest(url=address[1]):
                self.assertEqual(self.count(*address), expected)
        self.assertEqual(Inquiry.objects.count(), 6)

    def test_the_inquiries_of_some_tasks_with_declined_offers_cost_no_more_queries(self):
        def filtered(user):
            numbers = ",".join(str(pk) for pk in Task.objects.values_list("pk", flat=True))
            self.login(user)
            with CaptureQueriesContext(connection) as queries:
                response = self.client.get(f"{couple_url(self.wedding)}?task={numbers}")
            self.assertEqual(response.status_code, 200, response.data)
            self.assertLessEqual(max(nesting(query["sql"]) for query in queries), MAX_NESTING)
            declined = [
                recipient["offer_declined"]
                for row in response.data["results"]
                for recipient in row["recipients"]
            ]
            self.assertIn(True, declined)
            return len(queries)

        def fill(number):
            self.fill(number)
            # Една от двете оферти на всяко запитване е отказана от двойката.
            for offer in Offer.objects.filter(recipient__business=self.firm_a):
                offer.status = OfferStatus.DECLINED
                offer.save()

        fill(2)
        before = [filtered(user) for user in (self.couple, self.partner)]
        fill(4)
        self.assertEqual([filtered(user) for user in (self.couple, self.partner)], before)

    def test_the_deals_one_sees_stay_shallow_inside_another_query(self):
        # An older SQLite (before 3.46) refuses a query nested nine levels deep: that was the
        # couple's list of inquiries, which puts the visible deals inside two more queries.
        self.fill(2)
        for user in (self.couple, self.partner):
            with self.subTest(user=user.email):
                deals = visible_deals(user, self.wedding, Deal.objects.filter(wedding=self.wedding))
                self.assertLessEqual(nesting(str(deals.values("pk").query)), 3)
        self.login(self.partner)
        for url in (couple_url(self.wedding), couple_deals(self.wedding)):
            with self.subTest(url=url), CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get(url).status_code, 200)
            deepest = max(nesting(query["sql"]) for query in queries)
            self.assertLessEqual(deepest, MAX_NESTING)
