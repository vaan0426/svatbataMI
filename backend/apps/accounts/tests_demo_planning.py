"""Проби за подготовката на пробната сватба (demo_planning.py и weddings/demo.py):
какво има в нея, кой го вижда, кога се прави и как се маха."""

from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.apps import apps as django_apps
from django.core import mail as django_mail
from django.test import TestCase, override_settings
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime, parse_time
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.models import EmailLog, Setting
from apps.core.templatetags.team_home import waiting_for
from apps.deals import services as deals
from apps.deals.models import Deal, DealPayment, DealVersion, ImmutableError, Instalment
from apps.directory.models import Business, BusinessStatus, CategoryPolicy
from apps.directory.testing import make_business
from apps.favourites import demo as favourites_demo
from apps.favourites.models import Favourite
from apps.guests.models import Guest
from apps.inquiries import services as inquiries
from apps.inquiries.models import Inquiry, InquiryRecipient, OfferStatus
from apps.inquiries.testing import make_inquiry
from apps.venues.models import Menu
from apps.weddings import outside_firms
from apps.weddings.models import OutsideFirm, ScenarioBlock, Task, TaskTemplate, Wedding
from apps.weddings.programme import offset

from . import demo, demo_planning
from .models import User
from .testing import make_user
from .tests_demo import make_deal, run, today_bg

SECRET = "Георги пее за Елена"


def everything() -> dict:
    """Всеки ред във всяка наша таблица — за сравнение преди и след."""
    return {
        model._meta.label: list(model._base_manager.order_by("pk").values())
        for model in django_apps.get_models()
        if model.__module__.startswith("apps.")
    }


def trial_wedding() -> Wedding:
    return Wedding.objects.get(owner__email=demo.DEMO_COUPLE_EMAIL)


def seed_without_planning() -> None:
    """Пробните данни, каквито са ги правили по-старите версии."""
    with mock.patch.object(demo_planning, "ensure", return_value=None):
        demo.seed()


class PlanningCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        demo.seed()
        cls.couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        cls.restaurant = User.objects.get(email=demo.DEMO_VENUE_EMAIL)
        cls.firm = Business.objects.get(name=demo.DEMO_VENUE_FIRM)
        cls.wedding = trial_wedding()
        cls.base = f"/api/weddings/{cls.wedding.pk}/"
        cls.firm_base = f"/api/businesses/{cls.firm.pk}/"

    def enter(self, user):
        token = RefreshToken.for_user(user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.access_token}")

    def read(self, path):
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200, path)
        return response.json()

    def task(self, key) -> Task:
        return self.wedding.tasks.get(template_key=key)


# --- Какво вижда пробната двойка --------------------------------------------------------


class TrialCoupleTests(PlanningCase):
    def setUp(self):
        self.enter(self.couple)

    def test_the_ready_sets_with_a_believable_state(self):
        ready = TaskTemplate.objects.filter(
            set_code__in=("bride", "common"), condition="always", country="BG"
        )
        self.assertEqual(
            set(self.wedding.tasks.values_list("template_key", flat=True)),
            set(ready.values_list("key", flat=True)),
        )
        home = self.read(self.base + "home/")
        self.assertEqual((home["done"], home["overdue"]), (8, 0))
        status = dict(self.wedding.tasks.values_list("template_key", "status"))
        self.assertEqual(status["common.photo"], "doing")
        self.assertEqual(status["common.decor"], "waiting")
        self.assertEqual(status["common.video"], "skipped")
        self.assertEqual(list(status.values()).count("doing"), 2)
        self.assertGreater(list(status.values()).count("todo"), 20)

        host = self.task("common.host")
        self.assertEqual(host.business.name, demo_planning.HOST_FIRM)
        self.assertTrue(host.business.is_demo)
        rings = self.task("common.rings")
        self.assertIn("Примерно", rings.outside_firm.name)
        self.assertEqual(rings.budget_line.agreed, Decimal("620.00"))
        self.assertTrue(self.read(self.base + "tracks/")["tracks"][0]["mine"])

    def test_deadlines_are_those_of_the_ready_sets(self):
        templates = {row.key: row for row in TaskTemplate.objects.all()}
        moved = []
        for task in self.wedding.tasks.all():
            template = templates[task.template_key]
            wanted = self.wedding.date + timedelta(
                days=template.days_after - template.days_before
            )
            if task.due_date != wanted:
                moved.append((task.template_key, task.date_is_manual))
        # Срокът за фотографа е днешният ден: двойката си е дала още време.
        self.assertEqual(moved, [("common.photo", True)])

    def test_the_programme_is_tidy_and_keeps_the_surprise(self):
        response = self.client.get(self.base + "programme/")
        self.assertNotIn(SECRET, response.content.decode())
        events = response.json()["events"]
        self.assertEqual([event["kind"] for event in events], ["pickup", "civil", "venue"])
        blocks = [block for event in events for block in event["blocks"]]
        self.assertTrue(9 <= len(blocks) <= 12, len(blocks))
        self.assertTrue(all(block["overlaps"] == [] for block in blocks))
        # Подредени по час и през границата между две части на деня.
        minutes = [offset(parse_time(block["planned_start"])) for block in blocks]
        self.assertEqual(minutes, sorted(minutes))
        for before, after, block in zip(minutes, minutes[1:], blocks):
            self.assertLessEqual(before + block["duration_min"], after, block["title"])
        self.assertEqual([row["title"] for row in blocks if row["is_surprise"]], ["Изненада"])
        self.assertEqual(sum(bool(row["is_fixed_time"]) for row in blocks), 1)
        self.assertGreaterEqual(sum(bool(row["for_guests"]) for row in blocks), 4)
        self.assertEqual(blocks[-1]["planned_start"], "00:30:00")
        self.assertIn("Кумът Николай", [row["lead_name"] for row in blocks])
        self.assertEqual(ScenarioBlock.objects.get(hidden_from="bride").title, SECRET)

    def test_the_printed_sheets(self):
        for query, surprise in (("", True), ("?for=guests", False)):
            with self.subTest(query=query):
                response = self.client.get(f"{self.base}programme/print/{query}")
                text = response.content.decode()
                self.assertEqual("Изненада" in text, surprise)
                self.assertNotIn(SECRET, text)
                self.assertEqual(len(response.json()["events"]), 3)

    def test_the_inquiries_and_the_offers(self):
        rows = self.read(self.base + "inquiries/")["results"]
        # Най-новото отгоре.
        self.assertEqual([row["category"] for row in rows], ["decor", "photo", "dj", "venue"])
        found = {}
        for row in rows:
            card = self.read(f"{self.base}inquiries/{row['id']}/")
            found[row["category"]] = card
            self.assertEqual(card["event_date"], self.wedding.date.isoformat())
            self.assertEqual(card["task"], self.task(f"common.{row['category']}").pk)
        states = {
            kind: [recipient["status"] for recipient in card["recipients"]]
            for kind, card in found.items()
        }
        self.assertEqual(
            states,
            {
                "venue": ["accepted", "declined"],
                "dj": ["accepted"],
                "photo": ["offer", "offer", "answered"],
                "decor": ["seen"],
            },
        )
        # Третата оферта на фотографите е отказана от двойката и никоя друга.
        self.assertEqual(
            {
                kind: [recipient["offer_declined"] for recipient in card["recipients"]]
                for kind, card in found.items()
            },
            {
                "venue": [False, False],
                "dj": [False],
                "photo": [False, False, True],
                "decor": [False],
            },
        )
        (declined,) = found["photo"]["recipients"][2]["offers"]
        self.assertEqual(declined["status"], "declined")
        first, second = (row["offers"][0] for row in found["photo"]["recipients"][:2])
        self.assertEqual((first["status"], second["status"]), ("sent", "sent"))
        self.assertNotEqual(first["final_price"], second["final_price"])
        self.assertNotEqual(first["included"], second["included"])
        for offer in (first, second):
            # Не изтича, преди подготовката да се направи отначало.
            self.assertEqual(
                parse_date(offer["valid_until"]),
                self.wedding.date - timedelta(days=demo.WEDDING_DAYS_MIN_AHEAD),
            )

    def test_the_conversations_look_like_they_took_days(self):
        now = timezone.now()
        for recipient in InquiryRecipient.objects.all():
            steps = [message.created_at for message in recipient.messages.all()]
            offers = [offer.sent_at for offer in recipient.offers.all()]
            self.assertEqual(steps, sorted(steps))
            self.assertEqual(len({moment.date() for moment in steps}), len(steps))
            self.assertTrue(all(recipient.created_at < at < now for at in [*steps, *offers]))
            if recipient.first_reply_at:
                self.assertEqual(recipient.first_reply_at, min([*steps, *offers]))
            if offers and len(steps) > 2:
                # Офертата е точно преди последната дума на двойката.
                couple = [m.created_at for m in recipient.messages.all() if m.side == "couple"]
                self.assertEqual(min(at for at in steps if at > offers[0]), couple[-1])

    def test_the_deals_and_their_instalments(self):
        rows = self.read(self.base + "deals/")["results"]
        cards = {row["category"]: self.read(f"{self.base}deals/{row['id']}/") for row in rows}
        self.assertEqual(set(cards), {"venue", "dj"})
        venue, dj = cards["venue"], cards["dj"]
        self.assertEqual(venue["business"]["name"], demo.DEMO_VENUE_FIRM)
        for card, state in ((venue, "one_side"), (dj, "both_sides")):
            deposit, rest = card["instalments"]
            (mark,) = deposit["marks"]
            self.assertEqual((deposit["kind"], mark["state"]), ("deposit", state))
            self.assertEqual((deposit["left"], rest["marks"]), ("0.00", []))
            self.assertEqual(rest["due_date"], self.wedding.date.isoformat())
            self.assertLessEqual(parse_date(mark["moved_on"]), today_bg())
        waiting = venue["instalments"][0]["marks"][0]
        self.assertIsNotNone(waiting["couple_marked_at"])
        self.assertIsNone(waiting["firm_marked_at"])
        confirmed = dj["instalments"][0]["marks"][0]
        self.assertLess(
            parse_datetime(confirmed["firm_marked_at"]),
            parse_datetime(confirmed["couple_marked_at"]),
        )

    def test_the_budget_agrees_with_the_offers(self):
        data = self.read(self.base + "budget/")
        menu = Menu.objects.get(business=self.firm, name=demo_planning.VENUE_MENU)
        venue_deal = Deal.objects.get(category="venue")
        price = venue_deal.versions.get().snapshot["offer"]["final_price"]
        self.assertEqual(Decimal(price), menu.price_per_person * demo.WEDDING_GUESTS)
        self.assertEqual(data["food"], price)
        self.assertEqual(
            {line["category"]: line["agreed"] for line in data["lines"] if line["task"]},
            {"dj": "850.00", "host": "600.00", "other": "620.00"},
        )
        # Вписаните на ръка: само планувани, едната — изненада на булката.
        typed = {line["category"]: line for line in data["lines"] if not line["task"]}
        self.assertEqual(
            {kind: (line["planned"], line["agreed"], line["is_private"]) for kind, line in typed.items()},
            {
                "flowers": ("900.00", "0.00", False),
                "gifts": ("250.00", "0.00", True),
                "transport": ("300.00", "0.00", False),
            },
        )
        self.assertEqual(data["services_agreed"], "2070.00")
        self.assertEqual(data["services_planned"], "1450.00")
        self.assertEqual(data["services"], "3520.00")
        self.assertEqual(
            [group["category"] for group in data["groups"]],
            ["dj", "host", "gifts", "flowers", "transport", "other"],
        )
        self.assertFalse(data["over_budget"] or data["hall_on_request"])
        self.assertGreater(Decimal(data["budget_left"]), 0)
        self.assertEqual(data["deals"]["agreed"], "8290.00")
        self.assertEqual(data["deals"]["marked_by_both"], "200.00")

    def test_nothing_of_it_can_be_changed(self):
        inquiry = Inquiry.objects.get(category="photo")
        recipient = inquiry.recipients.first()
        deal = Deal.objects.get(category="venue")
        rest = Instalment.objects.get(version__deal=deal, kind="rest")
        block = ScenarioBlock.objects.first()
        before = everything()
        for method, tail in (
            ("patch", f"tasks/{self.task('common.photo').pk}/"),
            ("delete", f"programme/blocks/{block.pk}/"),
            ("post", f"inquiries/{inquiry.pk}/recipients/{recipient.pk}/messages/"),
            ("post", f"inquiries/{inquiry.pk}/offers/{recipient.offers.get().pk}/accept/"),
            ("post", f"deals/{deal.pk}/cancel/"),
            ("post", f"deals/{deal.pk}/instalments/{rest.pk}/marks/"),
        ):
            with self.subTest(tail=tail):
                response = getattr(self.client, method)(self.base + tail, {}, format="json")
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(everything(), before)


# --- Какво вижда ресторантът и какво — никой друг ---------------------------------------


class OthersTests(PlanningCase):
    def test_the_trial_restaurant_sees_its_own_part(self):
        real = make_user("istinska@example.com")
        wedding = Wedding.objects.create(owner=real, title="Истинска")
        real_deal = make_deal(wedding, self.firm, real)
        self.enter(self.restaurant)
        (row,) = self.read(self.firm_base + "inquiries/")["results"]
        card = self.read(f"{self.firm_base}inquiries/{row['id']}/")
        self.assertEqual(card["status"], "accepted")
        sides = [message["side"] for message in card["messages"]]
        # Последна пише фирмата: до „Приета оферта“ няма „Чака отговора ви“.
        self.assertEqual(sides, ["firm", "couple", "firm", "couple", "firm"])
        self.assertEqual(card["messages"][-1]["text"], demo_planning.LAST_WORD)
        self.assertIs(row["awaits_reply"], False)
        self.assertIs(card["awaits_reply"], False)
        self.assertEqual([offer["status"] for offer in card["offers"]], ["accepted"])
        (row,) = self.read(self.firm_base + "deals/")["results"]
        response = self.client.get(f"{self.firm_base}deals/{row['id']}/")
        self.assertEqual(response.json()["instalments"][0]["marked_by_one"], "1500.00")
        for secret in ("Елена", "Георги", demo.DEMO_COUPLE_EMAIL, "Бялата роза"):
            self.assertNotIn(secret, response.content.decode() + str(card))
        self.assertEqual(
            self.client.get(f"{self.firm_base}deals/{real_deal.pk}/").status_code, 404
        )

    def test_nobody_else_sees_the_planning(self):
        self.enter(make_user("istinska@example.com"))
        for tail in ("", "tasks/", "programme/", "inquiries/", "deals/", "budget/"):
            with self.subTest(tail=tail):
                self.assertEqual(self.client.get(self.base + tail).status_code, 404)

    def test_the_numbers_for_the_team_leave_it_out(self):
        boss = User.objects.create_superuser("glaven@example.com", "Silna-Parola-2026")

        def numbers():
            return [row["number"] for row in waiting_for(boss)]

        self.assertTrue(OutsideFirm.objects.exists())
        self.assertEqual(outside_firms.suggested(), [])
        self.assertEqual(numbers(), [0, 0, 0, 0, 0])
        # Истинските се броят както досега.
        real = Wedding.objects.create(owner=boss, title="Истинска")
        make_inquiry(real, self.firm)
        OutsideFirm.objects.create(wedding=real, name="Златар", city="София")
        self.assertEqual(numbers(), [0, 0, 0, 1, 1])


# --- Кога се прави ----------------------------------------------------------------------


class WhenItIsMadeTests(TestCase):
    def assertNoLetters(self):
        self.assertEqual(django_mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())

    def test_a_second_run_changes_nothing(self):
        first = demo.seed()
        before = everything()
        second = demo.seed()
        self.assertEqual((first.planning_made, second.planning_made), (True, False))
        self.assertEqual(everything(), before)

    def test_a_wedding_from_an_older_version_gets_it_on_the_next_run(self):
        seed_without_planning()
        wedding = trial_wedding()
        self.assertFalse(wedding.tasks.exists())
        with override_settings(DEMO_DATA=True):
            out, err = run("--sync")
        self.assertIn("Пробна сватба: направени са", out)
        self.assertEqual(err, "")
        self.assertEqual(trial_wedding().pk, wedding.pk)
        self.assertEqual(wedding.deals.count(), 2)

    def test_an_older_wedding_that_is_already_close_has_nothing_overdue(self):
        seed_without_planning()
        today = today_bg()
        for days in (demo.WEDDING_DAYS_MIN_AHEAD, 100, 265):
            with self.subTest(days=days):
                wedding = trial_wedding()
                demo_planning._clear(wedding)
                Wedding.objects.filter(pk=wedding.pk).update(date=today + timedelta(days=days))
                self.assertIs(demo.seed(today=today).planning_made, True)
                late = wedding.tasks.filter(due_date__lt=today)
                self.assertFalse(late.exclude(status__in=("done", "skipped")).exists())
                self.assertEqual(wedding.deals.count(), 2)

    def test_any_planning_of_another_kind_is_left_alone(self):
        seed_without_planning()
        Task.objects.create(wedding=trial_wedding(), title="Наша задача")
        before = everything()
        demo.seed()
        self.assertEqual(everything(), before)

    def test_a_moved_date_makes_it_from_the_start(self):
        demo.seed()
        wedding = trial_wedding()
        guest = Guest.objects.create(wedding=wedding, full_name="Гост на екипа")
        old = {
            model: set(model._base_manager.values_list("pk", flat=True))
            for model in (Task, Inquiry, Deal, DealVersion, Instalment, DealPayment, OutsideFirm)
        }
        old_date = wedding.date
        later = timezone.now() + timedelta(days=demo.WEDDING_DAYS_AHEAD - 30)
        with mock.patch("django.utils.timezone.now", return_value=later):
            out, _ = run("--force")
            before = everything()
            demo.seed()
            self.assertEqual(everything(), before)
        self.assertIn("moved ahead", out)
        self.assertIn("Пробна сватба: направени са", out)
        wedding.refresh_from_db()
        self.assertGreater(wedding.date, old_date)
        for model, numbers in old.items():
            with self.subTest(model=model.__name__):
                now = set(model._base_manager.values_list("pk", flat=True))
                self.assertEqual(len(now), len(numbers))
                self.assertFalse(now & numbers)
        # Нито една стара дата.
        self.assertFalse(Inquiry.objects.exclude(event_date=wedding.date).exists())
        open_tasks = wedding.tasks.exclude(status__in=("done", "skipped"))
        self.assertFalse(open_tasks.filter(due_date__lt=later.date()).exists())
        for deal in Deal.objects.all():
            terms = deal.versions.get().snapshot["offer"]
            self.assertEqual(terms["performance_date"], wedding.date.isoformat())
        self.assertEqual(wedding.budget_lines.count(), 6)
        # Добавеното от екипа не е от подготовката.
        self.assertTrue(Guest.objects.filter(pk=guest.pk).exists())
        self.assertNoLetters()

    def test_no_letter_is_sent_or_left_waiting(self):
        for background in (False, True):
            with self.subTest(background=background):
                with override_settings(MAIL_IN_BACKGROUND=background):
                    with self.captureOnCommitCallbacks() as waiting:
                        demo.seed()
                        Wedding.objects.update(date=today_bg())
                        self.assertIs(demo.seed().wedding_moved, True)
                        demo.remove()
                self.assertEqual(waiting, [])
                self.assertNoLetters()

    def test_the_limits_are_kept_and_the_rest_is_still_made(self):
        # Ресторантите са два, фотографите — трима: при дневна граница четири
        # отпадат само фотографите (2 + 1 + 3 > 4), а украсата още влиза.
        Setting.objects.update_or_create(
            key="inquiry_recipients_per_day", defaults={"value_int": 4}
        )
        with override_settings(DEMO_DATA=True):
            _, err = run()
            self.assertIn("common.photo", err)
            self.assertNotIn("common.dj", err)
            before = everything()
            run()
        self.assertEqual(everything(), before)
        kinds = set(Inquiry.objects.values_list("category", flat=True))
        self.assertEqual(kinds, {"venue", "dj", "decor"})
        self.assertEqual(Deal.objects.count(), 2)

    def test_a_closed_kind_does_not_stop_the_rest(self):
        CategoryPolicy.objects.filter(category__in=("dj", "venue")).update(is_open=False)
        report = demo.seed()
        self.assertEqual(report.planning_skipped, ("common.venue", "common.dj"))
        wedding = trial_wedding()
        self.assertFalse(Deal.objects.exists())
        self.assertIsNone(wedding.venue)
        self.assertEqual(wedding.events.count(), 3)
        self.assertEqual(wedding.inquiries.count(), 2)


# --- Махането ---------------------------------------------------------------------------


class RemovalTests(TestCase):
    def test_nothing_is_left_behind(self):
        real = make_user("istinska@example.com")
        firm = make_business(real, "Истинска фирма", "photo")
        wedding = Wedding.objects.create(owner=real, title="Истинска")
        make_deal(wedding, firm, real)
        django_mail.outbox.clear()
        before = everything()
        demo.seed()
        self.assertEqual(Deal.objects.count(), 3)
        report = demo.remove()
        self.assertEqual((report.firms, report.accounts, report.kept_hidden), (60, 3, 0))
        self.assertEqual(everything(), before)
        self.assertEqual(django_mail.outbox, [])

    def test_only_a_deal_with_two_sample_sides_can_be_deleted(self):
        demo.seed()
        couple = User.objects.get(email=demo.DEMO_COUPLE_EMAIL)
        sample_firm = Business.objects.get(name="Примерен фотограф „Миг“")
        real = make_user("istinska@example.com")
        real_wedding = Wedding.objects.create(owner=real, title="Истинска")
        real_firm = make_business(real, "Истинско студио", "photo")
        # Друг профил в домейна не е пробната двойка.
        other = make_user("drug@svatbatami.example")
        other_wedding = Wedding.objects.create(owner=other, title="Друга")
        orphan_wedding = Wedding.objects.create(owner=real, title="Изтрита")
        orphan = make_deal(orphan_wedding, sample_firm, real)
        orphan_wedding.delete()
        orphan.refresh_from_db()
        kept = {
            "истинска двойка, примерна фирма": make_deal(real_wedding, sample_firm, real),
            "пробна двойка, истинска фирма": make_deal(trial_wedding(), real_firm, couple),
            "друг профил в домейна": make_deal(other_wedding, sample_firm, other),
            "без сватба": orphan,
        }
        for name, deal in kept.items():
            with self.subTest(name):
                before = everything()
                with self.assertRaises(ImmutableError):
                    deals.delete_sample_deal(deal)
                self.assertEqual(everything(), before)

        report = demo.remove()
        self.assertEqual(report.kept_hidden, 1)
        self.assertEqual(set(Deal.objects.all()), set(kept.values()))
        sample_firm.refresh_from_db()
        self.assertEqual(sample_firm.status, BusinessStatus.HIDDEN)

    def test_a_version_is_still_locked_for_everybody_else(self):
        demo.seed()
        version = DealVersion.objects.first()
        with self.assertRaises(ImmutableError):
            version.delete()
        with self.assertRaises(ImmutableError):
            DealVersion.objects.all().delete()

    def test_only_the_sample_conversations_move_in_time(self):
        demo.seed()
        real = make_user("istinska@example.com")
        wedding = Wedding.objects.create(owner=real, title="Истинска")
        inquiry = make_inquiry(wedding, Business.objects.get(name=demo.DEMO_VENUE_FIRM))
        before = everything()
        with self.assertRaises(ValueError):
            inquiries.spread_sample(inquiry, days=5)
        self.assertEqual(everything(), before)

    def test_a_real_couple_still_gets_its_letters(self):
        demo.seed()
        real = make_user("istinska@example.com")
        wedding = Wedding.objects.create(owner=real, title="Истинска")
        deal = make_deal(wedding, Business.objects.get(name=demo.DEMO_VENUE_FIRM), real)
        self.assertEqual(deal.versions.get().offer.status, OfferStatus.ACCEPTED)
        self.assertEqual([letter.to for letter in django_mail.outbox], [[real.email]])


# --- Списъкът с хора в пробната сватба --------------------------------------------------


class SamplePeopleTests(PlanningCase):
    def setUp(self):
        self.enter(self.couple)

    def test_the_trial_couple_sees_people_from_both_sides_and_several_families(self):
        data = self.read(self.base + "people/")
        counts = data["counts"]
        self.assertEqual(counts["total"], len(data["people"]))
        self.assertTrue(20 <= counts["total"] <= 40, counts)
        self.assertTrue(all(counts[side] >= 3 for side in ("bride", "groom", "both")), counts)
        self.assertEqual(counts["unset"], 0)
        self.assertTrue(6 <= counts["families"] <= 7, counts)
        self.assertTrue(any(row["family"] is None for row in data["people"]))
        # Кумът от програмата на деня е в списъка.
        self.assertTrue(any("Николай" in row["full_name"] for row in data["people"]))

    def test_they_are_fewer_than_expected_so_the_food_stays_as_in_the_offer(self):
        data = self.read(self.base + "budget/")
        self.assertEqual(data["guest_count"], demo.WEDDING_GUESTS)

    def test_the_restaurant_learns_no_name(self):
        self.enter(self.restaurant)
        names = [row.full_name for row in Guest.objects.without_partners()]
        for tail in ("inquiries/", "deals/"):
            rows = self.read(self.firm_base + tail)["results"]
            text = self.client.get(f"{self.firm_base}{tail}{rows[0]['id']}/").content.decode()
            self.assertEqual([name for name in names if name in text], [], tail)
        self.assertEqual(self.client.get(self.base + "people/").status_code, 404)

    def test_the_trial_profile_cannot_change_the_list(self):
        person = Guest.objects.without_partners().first()
        before = everything()
        for method, tail in (
            ("post", "people/"),
            ("patch", f"people/{person.pk}/"),
            ("delete", f"people/{person.pk}/"),
        ):
            with self.subTest(method=method):
                body = {"names": ["Чужд"], "side": "bride", "full_name": "Чужд"}
                response = getattr(self.client, method)(self.base + tail, body, format="json")
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(everything(), before)


# --- Любимите на пробната двойка --------------------------------------------------------


class TrialFavouriteTests(PlanningCase):
    """Примерните „Любими“ (apps/favourites/demo.py): има какво да се разгледа, и само това."""

    def setUp(self):
        self.enter(self.couple)

    def rows(self) -> dict:
        return {row["business"]["name"]: row for row in self.read(self.base + "favourites/")}

    def test_the_sample_list(self):
        rows = self.rows()
        self.assertEqual(len(rows), 7)
        self.assertTrue(all(row["business"]["is_demo"] for row in rows.values()))
        hidden = [name for name, row in rows.items() if row["is_private"]]
        self.assertEqual(hidden, ["Примерен салон за рокли „Дантела“"])
        noted = sorted(name for name, row in rows.items() if row["note"])
        self.assertEqual(len(noted), 3)
        self.assertIn("Примерно фото студио „Светлина“", noted)
        asked = sorted(name for name, row in rows.items() if row["asked"])
        self.assertEqual(
            asked,
            sorted(
                [
                    demo.DEMO_VENUE_FIRM,
                    "Примерна зала „Бялата роза“",
                    "Примерно фото студио „Светлина“",
                    "Примерен фотограф „Миг“",
                ]
            ),
        )
        self.assertEqual(len(self.read(self.base + "favourites/marks/")), 7)

    def test_nothing_of_it_can_be_changed(self):
        row = self.rows()[demo.DEMO_VENUE_FIRM]
        one = f"{self.base}favourites/{row['id']}/"
        firm = make_business(make_user("nov@example.com"), "Нова", "photo")
        before = everything()
        for response in (
            self.client.post(self.base + "favourites/", {"business": firm.pk}, format="json"),
            self.client.patch(one, {"note": "x"}, format="json"),
            self.client.delete(one),
        ):
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()["code"], "demo_read_only")
        self.assertEqual(everything(), before)

    def test_the_trial_restaurant_does_not_see_them(self):
        self.enter(self.restaurant)
        for url in ("favourites/", "favourites/marks/"):
            self.assertEqual(self.client.get(self.base + url).status_code, 404)


class TrialFavouriteMakingTests(TestCase):
    def test_a_wedding_that_has_its_planning_gets_them_on_the_next_run(self):
        demo.seed()
        Favourite.objects.all().delete()
        self.assertIs(demo.seed().planning_made, False)
        self.assertEqual(trial_wedding().favourites.count(), 7)

    def test_what_is_there_is_left_alone(self):
        demo.seed()
        kept = Favourite.objects.order_by("pk").first()
        Favourite.objects.exclude(pk=kept.pk).delete()
        demo.seed()
        self.assertEqual(list(Favourite.objects.all()), [kept])

    def test_a_firm_that_is_not_shown_is_simply_missing(self):
        demo.seed()
        Favourite.objects.all().delete()
        Business.objects.filter(name=demo.DEMO_VENUE_FIRM).update(status=BusinessStatus.HIDDEN)
        CategoryPolicy.objects.filter(category="dress").update(is_open=False)
        self.assertIs(favourites_demo.ensure(trial_wedding().owner), True)
        self.assertEqual(trial_wedding().favourites.count(), 5)

    def test_without_her_own_list_the_surprise_is_not_made_at_all(self):
        # Общ ред за роклята би я показал на другия.
        seed_without_planning()
        names = set(Business.objects.filter(
            pk__in=trial_wedding().favourites.values("business_id")
        ).values_list("name", flat=True))
        self.assertEqual(len(names), 6)
        self.assertNotIn("Примерен салон за рокли „Дантела“", names)

    def test_removing_the_sample_data_takes_them(self):
        demo.seed()
        demo.remove()
        self.assertFalse(Favourite.objects.exists())
