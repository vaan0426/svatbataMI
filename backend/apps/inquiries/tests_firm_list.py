"""„Чака ли отговор“ в адресите на фирмата — по него списъкът на сайта отбелязва реда."""

from .models import RecipientStatus, Side
from .testing import make_inquiry
from .tests_api import InquiryCase, couple_url, firm_url


class FirmAwaitsReplyTests(InquiryCase):
    def setUp(self):
        self.inquiry = make_inquiry(self.wedding, self.firm_a, self.firm_b)
        self.row, self.other = self.inquiry.recipients.order_by("id")

    def listed(self):
        self.login(self.owner_a)
        response = self.client.get(firm_url(self.firm_a))
        self.assertEqual(response.status_code, 200, response.data)
        return response.data["results"][0]

    def couple_writes(self, recipient, text="А в неделя?"):
        self.login(self.couple)
        url = couple_url(self.wedding, self.inquiry.pk, "recipients", recipient.pk, "messages")
        response = self.client.post(url, {"text": text}, format="json")
        self.assertEqual(response.status_code, 201, response.data)

    def firm_writes(self, text="Свободни сме."):
        self.login(self.owner_a)
        url = firm_url(self.firm_a, self.row.pk, "messages")
        response = self.client.post(url, {"text": text}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def test_a_new_and_an_opened_inquiry_wait(self):
        self.assertIs(self.listed()["awaits_reply"], True)
        opened = self.client.get(firm_url(self.firm_a, self.row.pk))
        self.assertEqual(opened.data["status"], RecipientStatus.SEEN)
        self.assertIs(opened.data["awaits_reply"], True)

    def test_the_couple_writing_after_the_answer_makes_it_wait_again(self):
        self.assertIs(self.firm_writes()["awaits_reply"], False)
        self.assertIs(self.listed()["awaits_reply"], False)
        self.couple_writes(self.row)
        row = self.listed()
        self.assertEqual(row["status"], RecipientStatus.ANSWERED)
        self.assertIs(row["awaits_reply"], True)
        self.assertIs(self.firm_writes("И в неделя.")["awaits_reply"], False)

    def test_what_the_couple_writes_to_another_firm_does_not_count(self):
        self.firm_writes()
        self.couple_writes(self.other)
        self.assertIs(self.listed()["awaits_reply"], False)

    def test_a_declined_inquiry_does_not_wait_even_if_the_couple_writes(self):
        self.login(self.owner_a)
        self.client.post(firm_url(self.firm_a, self.row.pk, "decline"))
        self.couple_writes(self.row)
        self.assertEqual(self.row.messages.last().side, Side.COUPLE)
        self.assertIs(self.listed()["awaits_reply"], False)
