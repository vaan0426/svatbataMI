"""Какво вижда другият от двойката в първия ден — и какво остава скрито, когато си тръгне.

Изречението преди поканата в сайта („Какво ще вижда и може“) се държи за тези проби.
"""

from apps.accounts.testing import make_user
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.inquiries import services as inquiries
from apps.inquiries.models import Offer
from apps.inquiries.testing import make_inquiry, offer_fields

from .models import PartnerInvitationSend, Wedding
from .tests_partner import GUEST_EMAIL, PartnerTestCase


class PartnerSeesTests(PartnerTestCase):
    """Собственикът е сам, с личен списък „булка“, и чак тогава кани."""

    def setUp(self):
        super().setUp()
        firms = make_user("firmi@example.com")
        self.studio = make_business(firms, "Студио", ServiceCategory.PHOTO)
        self.florist = make_business(firms, "Цветарница", ServiceCategory.FLOWERS)
        self.hall = make_business(firms, "Зала", ServiceCategory.VENUE)
        Wedding.objects.filter(pk=self.wedding.pk).update(budget_total=9000, expected_guests=80)
        self.login(self.owner)
        self.post("tracks/bride/start/", {"default_private": False}, 200)
        self.shared = self.task(title="обща", notes="бележка към общата")
        self.open_own = self.task(title="моя видима", track="bride")
        self.secret = self.task(title="изненада", track="bride", is_private=True)
        outside = {"name": "Майстор Гошо", "city": "София"}
        self.post(f"tasks/{self.shared}/outside-firm/", outside)
        self.line(title="Покани на хартия")
        self.line(title="Подарък за него", is_private=True)
        self.post("people/", {"names": ["Баба Пена"], "side": "bride"})
        self.post("favourites/", {"business": self.studio.pk})
        self.post("favourites/", {"business": self.florist.pk})
        row = self.wedding.favourites.get(business=self.florist)
        response = self.client.patch(
            self.path(f"favourites/{row.pk}/"), {"is_private": True}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        inquiry = make_inquiry(self.wedding, self.studio, message="общо запитване")
        self.accepted_offer(inquiry)
        hidden = make_inquiry(
            self.wedding, self.florist, message="скрито запитване", task_id=self.secret
        )
        self.accepted_offer(hidden)
        event = self.post("programme/events/", {"kind": "venue", "event_time": "18:00"})
        self.post("programme/blocks/", self.block(event["id"], "Торта", "22:00"))
        self.post(
            "programme/blocks/",
            self.block(event["id"], "Танц изненада", "23:00", hidden_from="groom"),
        )

    def path(self, tail=""):
        return f"/api/weddings/{self.wedding.pk}/{tail}"

    def post(self, tail, data, code=None):
        response = self.client.post(self.path(tail), data, format="json")
        self.assertIn(response.status_code, (code,) if code else (200, 201), response.data)
        return response.data

    def task(self, **data):
        return self.post("tasks/", data, 201)["id"]

    def line(self, **data):
        self.post("budget/lines/", {"category": "gifts", "planned": "100", **data}, 201)

    def block(self, event, title, start, **more):
        return {"event": event, "title": title, "planned_start": start, **more}

    def accepted_offer(self, inquiry):
        recipient = inquiry.recipients.get()
        fields = offer_fields()
        inquiries.create_offer(recipient, fields)
        inquiries.send_offer(recipient)
        inquiries.accept_offer(Offer.objects.get(recipient=recipient), by=self.owner)

    def rows(self, tail):
        """Отговорът на адреса; списък на страници се чете докрай."""
        url, rows = self.path(tail), []
        while url:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200, (tail, response.data))
            data = response.data
            if not (isinstance(data, dict) and "results" in data):
                return data
            rows, url = rows + data["results"], data["next"]
        return rows

    def seen(self):
        """Всичко, което този вход получава за сватбата, като един текст."""
        parts = (
            "",
            "tasks/",
            "budget/",
            "people/",
            "favourites/",
            "inquiries/",
            "deals/",
            "programme/",
        )
        return {part.split("/")[0]: str(self.rows(part)) for part in parts}

    def join(self, email=GUEST_EMAIL, user=None):
        guest = user or make_user(email, first_name="Иван")
        token = self.invited(email)
        self.assertEqual(self.accept(token, guest).status_code, 200)
        self.login(guest)
        return guest

    def test_the_first_day(self):
        self.join()
        seen = self.seen()
        self.assertIn("9000", seen[""])
        for text in ("моя видима", "обща", "бележка към общата", "Майстор Гошо"):
            self.assertIn(text, seen["tasks"])
        self.assertIn("Покани на хартия", seen["budget"])
        self.assertIn("Баба Пена", seen["people"])
        self.assertIn(str(self.studio.pk), seen["favourites"])
        self.assertIn("общо запитване", seen["inquiries"])
        self.assertIn("Студио", seen["deals"])
        self.assertIn("Торта", seen["programme"])
        everything = " ".join(seen.values())
        for hidden in ("изненада'", "Подарък за него", "Цветарница", "скрито запитване", "Танц"):
            self.assertNotIn(hidden, everything)
        self.assertEqual(self.client.get(self.path(f"tasks/{self.secret}/")).status_code, 404)
        self.assertEqual(len(self.rows("favourites/")), 1)
        self.assertEqual(len(self.rows("inquiries/")), 1)
        self.assertEqual(len(self.rows("deals/")), 1)
        # Скрит от него ред в програмата: само часът.
        blocks = self.rows("programme/")["events"][0]["blocks"]
        self.assertEqual(len(blocks), 2)
        self.assertIn("23:00", str(blocks[1]))

    def test_what_was_hidden_by_the_one_who_left_stays_hidden(self):
        guest = self.join()
        self.post("tracks/groom/start/", {"default_private": False}, 200)
        his = self.task(title="негова тайна", track="groom", is_private=True)
        common = self.task(title="добавена от него")
        self.line(title="неговият подарък", is_private=True)
        inquiry = make_inquiry(
            self.wedding, self.hall, message="неговото запитване", task_id=his
        )
        self.assertIn("неговото запитване", self.seen()["inquiries"])
        self.post("partner/leave/", {}, 204)

        secrets = ("негова тайна", "неговият подарък", "неговото запитване")

        def sees_nothing_of_his():
            everything = " ".join(self.seen().values())
            for text in secrets:
                self.assertNotIn(text, everything)
            self.assertIn("добавена от него", everything)
            self.assertEqual(self.client.get(self.path(f"tasks/{his}/")).status_code, 404)
            self.assertEqual(self.client.get(self.path(f"tasks/{common}/")).status_code, 200)
            self.assertEqual(
                self.client.get(self.path(f"inquiries/{inquiry.pk}/")).status_code, 404
            )

        self.login(self.owner)
        sees_nothing_of_his()

        newcomer = self.join("nov@example.com")
        sees_nothing_of_his()
        response = self.client.post(
            self.path("tracks/groom/start/"), {"default_private": False}, format="json"
        )
        self.assertEqual((response.status_code, response.data["code"]), (403, "track_taken"))
        self.assertEqual(self.rows("tracks/")["can_start"], [])

        # Същият, поканен пак, си ги намира.
        self.post("partner/leave/", {}, 204)
        self.assertNotEqual(newcomer, guest)
        PartnerInvitationSend.objects.all().delete()
        self.join(user=guest)
        everything = " ".join(self.seen().values())
        for text in secrets:
            self.assertIn(text, everything)

    def test_what_is_already_shared_cannot_simply_be_hidden(self):
        """Изключението в изречението за изненадите преди поканата."""
        self.login(self.owner)
        lines = self.rows("budget/")["lines"]
        (row,) = [line for line in lines if line["title"] == "Покани на хартия"]
        url = self.path(f"budget/lines/{row['id']}/")
        response = self.client.patch(url, {"is_private": True}, format="json")
        self.assertEqual((response.status_code, list(response.data)), (400, ["is_private"]))
        # Както пише: изтрива го и го вписва отново като скрит.
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.line(title="Покани на хартия", is_private=True)
        self.join()
        seen = self.seen()
        self.assertNotIn("Покани на хартия", seen["budget"])
        self.assertIn("общо запитване", seen["inquiries"])

    def test_a_surprise_in_the_programme_stays_after_the_one_who_hid_it_leaves(self):
        """Затова преди напускане и премахване сайтът съветва редът първо да се махне."""
        guest = self.join()
        self.post("tracks/groom/start/", {"default_private": False}, 200)
        event = self.rows("programme/")["events"][0]["id"]
        blocks = [
            self.post("programme/blocks/", self.block(event, title, start, hidden_from="bride"))
            for title, start in (("Песен за нея", "21:00"), ("Още една", "21:30"))
        ]
        left, removed = (self.path(f"programme/blocks/{block['id']}/") for block in blocks)
        # Който го е скрил, може да го изтрие, преди да напусне.
        self.assertEqual(self.client.delete(removed).status_code, 204)
        self.post("partner/leave/", {}, 204)

        self.login(self.owner)
        programme = str(self.rows("programme/"))
        self.assertIn("21:00", programme)
        self.assertNotIn("21:30", programme)
        self.assertNotIn("Песен за нея", programme)
        part = self.path(f"programme/events/{event}/")
        for response in (
            self.client.patch(left, {"title": "x"}, format="json"),
            self.client.delete(left),
            self.client.delete(part),
        ):
            self.assertEqual((response.status_code, response.data["code"]), (403, "surprise"))
        self.assertFalse(self.wedding.members.filter(user=guest).exists())
