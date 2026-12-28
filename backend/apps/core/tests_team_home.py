"""Проби за началната страница на таблото: „Чакат вас“."""

from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.testing import make_staff, make_user
from apps.directory.testing import make_business
from apps.inquiries.models import Inquiry, Message, Offer
from apps.weddings.models import Wedding

from .models import Report
from .templatetags.team_home import waiting_for


class TeamHomeTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        owner = make_user("zala@example.com")
        cls.couple = make_user("maria@example.com")
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.billing = make_staff("billing@example.com", "billing")
        for number, status in enumerate(["pending"] * 3 + ["returned"] * 2 + ["approved"]):
            cls.firm = make_business(owner, f"Фирма {number}", status=status)
        now = timezone.now()
        for days, status in ((2, "new"), (-1, "new"), (-2, "in_work"), (-3, "decided")):
            Report.objects.create(
                target_type="business",
                target_id=cls.firm.pk,
                text="x",
                status=status,
                due_at=now + timedelta(days=days),
            )

        wedding = Wedding.objects.create(owner=cls.couple, title="Мария и Иван")

        def inquiry(**extra):
            row = Inquiry.objects.create(
                wedding=wedding, category="venue", message="Здравейте", **extra
            )
            row.businesses.add(cls.firm)
            return row

        cls.waiting = inquiry()
        # Реплика на двойката не е отговор.
        Message.objects.create(
            inquiry=cls.waiting, business=cls.firm, sender=cls.couple, text="Има ли някой?"
        )
        Offer.objects.create(inquiry=inquiry(), business=cls.firm, price=Decimal("100"))
        Message.objects.create(inquiry=inquiry(), business=cls.firm, sender=owner, text="Да")
        inquiry(is_open=False)

    def numbers(self, user):
        found = {}
        for counter in waiting_for(user):
            for row in (counter, counter.get("more")):
                if row:
                    found[str(row["label"])] = (row["number"], row["url"])
        return list(found.values())

    def test_numbers_and_links(self):
        firms = "/admin/directory/business/?status__exact="
        self.assertEqual(
            self.numbers(self.boss),
            [
                (3, f"{firms}pending"),
                (2, f"{firms}returned"),
                (3, "/admin/core/report/?state=open"),
                (2, "/admin/core/report/?state=overdue"),
                (None, ""),
                (1, "/admin/inquiries/inquiry/?unanswered=1"),
            ],
        )

    def test_links_only_to_what_the_person_may_open(self):
        for user, linked in ((self.moderator, 4), (self.billing, 2)):
            with self.subTest(user=user.email):
                numbers = self.numbers(user)
                self.assertEqual([number for number, _url in numbers], [3, 2, 3, 2, None, 1])
                urls = [url for _number, url in numbers if url]
                self.assertEqual(len(urls), linked)
                self.assertFalse([url for url in urls if "inquir" in url])

    def test_every_link_opens_the_filtered_list(self):
        self.client.force_login(self.boss)
        for number, url in self.numbers(self.boss):
            if url:
                with self.subTest(url=url):
                    page = self.client.get(url)
                    self.assertEqual(page.status_code, 200)
                    self.assertEqual(page.context["cl"].result_count, number)

    def test_the_home_page_shows_the_counters_above_the_usual_list(self):
        self.client.force_login(self.moderator)
        page = self.client.get("/admin/")
        self.assertContains(page, 'id="team-counters"')
        self.assertContains(page, "/admin/core/report/?state=overdue")
        self.assertContains(page, 'href="/admin/directory/business/"')
