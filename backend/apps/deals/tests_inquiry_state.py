"""The state of the deal inside an inquiry: who reads it and whether the server keeps to it."""

from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts import demo
from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.directory.models import Business
from apps.inquiries import services
from apps.inquiries.models import Offer, OfferStatus, Side
from apps.inquiries.testing import make_inquiry, offer_fields
from apps.inquiries.tests_api import couple_url, firm_url
from apps.weddings.models import MemberPreset, Task, Wedding, WeddingMember

from .models import Deal
from .services import cancel
from .tests_tracks import TrackCase


class SilentCase(TrackCase):
    """Compares whole answers, byte for byte, before and after what must stay secret."""

    def answers(self, user) -> dict:
        """The list of the couple's inquiries and every single one of them, as sent."""
        self.login(user)
        listed = self.client.get(couple_url(self.wedding))
        numbers = [row["id"] for row in listed.json()["results"]]
        self.assertTrue(numbers)
        ones = {pk: self.client.get(couple_url(self.wedding, pk)).content for pk in numbers}
        return {"list": listed.content, **ones}

    def step(self, name, user, before):
        with self.subTest(after=name, user=user.email):
            self.assertEqual(self.answers(user), before)


class HiddenEventsTests(SilentCase):
    def directions(self):
        return (
            (self.couple, self.partner, "bride", self.hers),
            (self.partner, self.couple, "groom", self.his),
        )

    def test_a_surprise_with_the_same_firm_changes_no_byte_for_the_other(self):
        shared = make_inquiry(self.wedding, self.firm_a, self.firm_b, task=self.task)
        agreed = shared.recipients.get(business=self.firm_a)
        self.deal_from(agreed)
        self.send_offer(agreed, final_price="1300.00")
        self.send_offer(self.recipient())
        for hider, other, track, task in self.directions():
            before = self.answers(other)
            first = self.recipient(task=task)
            deal = self.deal_from(first, user=hider)
            self.step("agreed", other, before)
            self.send_offer(first, final_price="900.00")
            self.assertEqual(self.cancel_firm(deal).status_code, 200)
            self.step("cancelled", other, before)
            second = self.recipient(task=self.secret(track, "Another one"))
            self.assertEqual(self.deal_from(second, user=hider), deal)
            self.step("agreed again and replaced", other, before)
            self.assertEqual(self.cancel_couple(deal, user=hider).status_code, 200)
            self.step("cancelled again", other, before)
            second.inquiry.task.delete()
            self.step("its task deleted", other, before)
            second.inquiry.delete()
            first.offers.all().delete()
            first.inquiry.delete()
            self.step("everything deleted", other, before)

    def test_a_deal_hidden_later_changes_no_byte_after_that(self):
        for hider, other, track, _task in self.directions():
            began = self.recipient()
            deal = self.deal_from(began)
            later = Task.objects.create(wedding=self.wedding, title="Later")
            second = self.recipient(task=later)
            self.assertEqual(self.deal_from(second), deal)
            self.send_offer(began, final_price="1250.00")
            self.hide(later, track)
            self.assert_absent(deal, other)
            before = self.answers(other)
            self.assertEqual(self.deal_from(second, user=hider, final_price="999.00"), deal)
            self.step("a new version", other, before)
            self.assertEqual(self.cancel_firm(deal).status_code, 200)
            self.step("cancelled", other, before)
            third = self.recipient(task=self.secret(track, "Third"))
            self.deal_from(third, user=hider)
            self.step("agreed again", other, before)
            later.delete()
            self.step("its task deleted", other, before)
            second.inquiry.delete()
            third.inquiry.delete()
            self.step("its inquiries deleted", other, before)
            # The next direction starts with a firm that has no shared deal.
            began.inquiry.delete()

    def test_an_inquiry_deleted_after_its_offer_keeps_the_deal_hidden(self):
        """Both are deleted from the team panel; the task is hidden in between."""
        began = self.recipient()
        deal = self.deal_from(began)
        second = self.recipient(task=self.task)
        self.assertEqual(self.deal_from(second), deal)
        second.offers.all().delete()
        self.hide(self.task, "bride")
        self.assert_absent(deal, self.partner)
        before = self.answers(self.partner)
        second.inquiry.delete()
        self.step("the hidden inquiry deleted", self.partner, before)
        self.assert_absent(deal, self.partner)
        self.assertEqual(self.ids(self.couple), [deal.pk])


class WhoReadsTests(SilentCase):
    def test_helpers_and_strangers_get_no_state_at_all(self):
        recipient = self.recipient()
        self.deal_from(recipient)
        people = [self.stranger, self.owner_a, self.owner_b]
        for preset in (MemberPreset.KUM, MemberPreset.PARENT, MemberPreset.VIEWER):
            for side in ("bride", "groom"):
                helper = make_user(f"{preset}-{side}@example.com")
                WeddingMember.objects.create(
                    wedding=self.wedding, user=helper, preset=preset, side=side
                )
                people.append(helper)
        for user in people:
            self.login(user)
            for url in (
                couple_url(self.wedding),
                couple_url(self.wedding, recipient.inquiry_id),
            ):
                with self.subTest(user=user.email, url=url):
                    response = self.client.get(url)
                    self.assertIn(response.status_code, (403, 404))
                    self.assertNotIn(b"deal", response.content)

    def firm_answers(self, firm, recipient) -> tuple:
        """The row in the list and the single inquiry of a firm."""
        self.login(firm.owner)
        rows = self.client.get(firm_url(firm)).json()["results"]
        (row,) = [row for row in rows if row["id"] == recipient.pk]
        return row, self.client.get(firm_url(firm, recipient.pk)).json()

    def test_a_firm_learns_nothing_of_another_firm_or_another_wedding(self):
        inquiry = make_inquiry(self.wedding, self.firm_a, self.firm_b)
        own, others = inquiry.recipients.order_by("id")
        self.deal_from(own)
        other_wedding = Wedding.objects.create(owner=self.stranger, title="Other")
        foreign = make_inquiry(other_wedding, self.firm_a).recipients.get()
        before = [
            self.firm_answers(self.firm_a, own),
            self.firm_answers(self.firm_a, foreign),
        ]
        # The other firm of the same inquiry: agreed, replaced and cancelled.
        theirs = self.deal_from(others)
        self.assertEqual(self.deal_from(self.recipient(self.firm_b)), theirs)
        self.assertEqual(self.cancel_firm(theirs).status_code, 200)
        self.assertEqual(self.firm_answers(self.firm_a, own), before[0])
        # The same firm for another couple: the same three.
        for sent in (foreign, make_inquiry(other_wedding, self.firm_a).recipients.get()):
            offer = self.send_offer(sent)
            services.accept_offer(offer, by=self.stranger)
        deal = Deal.objects.get(wedding=other_wedding)
        self.assertIs(self.firm_answers(self.firm_a, foreign)[0]["deal_replaced"], True)
        cancel(deal, by=self.stranger, side=Side.COUPLE, reason="No.")
        self.assertEqual(self.firm_answers(self.firm_a, own), before[0])
        self.assertIs(before[1][0]["deal_replaced"], False)


class TrialRestaurantStateTests(TrackCase):
    def test_a_real_couple_changes_nothing_in_its_inquiries(self):
        demo.seed()
        restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        firm = Business.objects.get(owner=restaurant)
        token = RefreshToken.for_user(restaurant)

        def read() -> list:
            self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")
            listed = self.client.get(firm_url(firm))
            rows = listed.json()["results"]
            self.assertTrue(rows)
            return [
                listed.content,
                *(self.client.get(firm_url(firm, row["id"])).content for row in rows),
            ]

        before = read()
        for _again in range(2):
            offer = Offer.objects.create(
                recipient=make_inquiry(self.wedding, firm).recipients.get(),
                status=OfferStatus.SENT,
                sent_at=timezone.now(),
                **offer_fields(),
            )
            services.accept_offer(offer, by=self.couple)
            self.assertEqual(read(), before)
            deal = Deal.objects.get(versions__offer=offer)
            cancel(deal, by=self.couple, side=Side.COUPLE, reason="No.")
            self.assertEqual(read(), before)


class StoppedOfferTests(TrackCase):
    """`deal_over` of a waiting offer says what accepting it would answer."""

    def read(self, offer, user) -> bool:
        self.login(user)
        url = couple_url(self.wedding, offer.recipient.inquiry_id)
        firms = self.client.get(url).json()["recipients"]
        (row,) = [row for firm in firms for row in firm["offers"] if row["id"] == offer.pk]
        return row["deal_over"]

    def assert_stopped(self, offer, user=None):
        user = user or self.couple
        self.assertIs(self.read(offer, user), True)
        refused = self.answer(offer, "accept", user)
        self.assertEqual((refused.status_code, refused.data["code"]), (400, "deal_cancelled"))

    def assert_open(self, offer, user=None):
        user = user or self.couple
        self.assertIs(self.read(offer, user), False)
        self.accept(offer, user)
        self.assertIs(self.read(offer, user), False)

    def test_in_the_conversation_of_the_cancelled_deal_and_after_it_is_agreed_again(self):
        first = self.recipient()
        deal = self.deal_from(first)
        waiting = self.send_offer(first, final_price="1300.00")
        self.assertIs(self.read(waiting, self.couple), False)
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        for user in (self.couple, self.partner):
            self.assert_stopped(waiting, user)
        self.assertEqual(self.deal_from(self.recipient()), deal)
        for user in (self.couple, self.partner):
            self.assert_stopped(waiting, user)
        self.assertEqual(self.answer(waiting, "decline").status_code, 200)
        self.assertIs(self.read(waiting, self.couple), False)
        self.assertEqual(self.offer_action(first, "withdraw").status_code, 200)
        # What the firm sends after the cancelling is accepted in the same conversation.
        self.assert_open(self.send_offer(first, final_price="1400.00"))

    def test_in_another_conversation_only_the_offers_from_before_the_cancel(self):
        deal = self.deal_from(self.recipient())
        old = self.send_offer(self.recipient())
        elsewhere = self.send_offer(self.recipient(self.firm_b))
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assert_stopped(old)
        self.assert_open(elsewhere)
        self.assert_open(self.send_offer(self.recipient()))
        self.assert_stopped(old)

    def test_a_cancel_in_a_hidden_deal_is_told_only_to_who_sees_it(self):
        first = self.recipient()
        deal = self.deal_from(first)
        self.assertEqual(self.deal_from(self.recipient(task=self.task)), deal)
        waiting = self.send_offer(first, final_price="500.00")
        self.hide(self.task, "bride")
        self.assertEqual(self.cancel_firm(deal).status_code, 200)
        self.assertIs(self.read(waiting, self.partner), False)
        refused = self.answer(waiting, "accept", self.partner)
        self.assertEqual(refused.data["code"], "offer_not_open")
        self.assert_stopped(waiting)

    def test_a_cancel_in_the_other_list_stops_nothing(self):
        shared = self.deal_from(self.recipient(task=self.task))
        hidden = self.deal_from(self.recipient(task=self.hers))
        for deal, recipient in (
            (shared, self.recipient(task=self.hers)),
            (hidden, self.recipient()),
        ):
            waiting = self.send_offer(recipient)
            self.assertEqual(self.cancel_firm(deal).status_code, 200)
            self.assert_open(waiting)

    def test_the_firm_does_not_get_it(self):
        recipient = self.recipient()
        self.send_offer(recipient)
        self.login(self.owner_a)
        answer = self.client.get(firm_url(self.firm_a, recipient.pk))
        self.assertNotIn(b"deal_over", answer.content)
