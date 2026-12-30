"""Проби за началната страница на таблото („Чакат вас“) и за „Предложени фирми“."""

import re
from datetime import timedelta
from decimal import Decimal

from django.core import mail
from django.test import TestCase
from django.utils import timezone, translation

from apps.accounts.models import User
from apps.accounts.testing import make_staff, make_user
from apps.directory.models import CategoryPolicy, PageChange, ServiceCategory
from apps.directory.testing import make_business
from apps.inquiries.models import Message, Offer
from apps.inquiries.testing import make_inquiry
from apps.weddings.models import OutsideFirm, Wedding

from .models import EmailLog, Report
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
        # Една чакаща промяна; върнатата не чака екипа и не се брои.
        for firm_name, state in (("С чакаща", "waiting"), ("С върната", "returned")):
            firm = make_business(owner, firm_name, status="approved")
            PageChange.objects.create(
                business=firm, name="Ново име", state=state, sent_at=now, waiting_since=now
            )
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
            return make_inquiry(wedding, cls.firm, **extra).recipients.get()

        # Реплика на двойката не е отговор.
        Message.objects.create(recipient=inquiry(), sender=cls.couple, text="Има ли някой?")
        Offer.objects.create(recipient=inquiry(), status="sent", final_price=Decimal("100"))
        Message.objects.create(recipient=inquiry(), sender=owner, text="Да")
        inquiry(is_open=False)
        # Две различни вписани фирми; първата е вписана два пъти в една сватба.
        for name in ("Златар Иво", "златар иво", "Шивачка Дора"):
            OutsideFirm.objects.create(wedding=wedding, name=name, city="Перник")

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
                (1, "/admin/directory/pagechange/"),
                (3, "/admin/core/report/?state=open"),
                (2, "/admin/core/report/?state=overdue"),
                (2, "/admin/suggested-firms/"),
                (1, "/admin/inquiries/inquiry/?unanswered=1"),
            ],
        )

    def test_links_only_to_what_the_person_may_open(self):
        for user, linked in ((self.moderator, 6), (self.billing, 3)):
            with self.subTest(user=user.email):
                numbers = self.numbers(user)
                self.assertEqual([number for number, _url in numbers], [3, 2, 1, 3, 2, 2, 1])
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
                    # „Предложени фирми“ не е списък на записи, а своя страница.
                    if "cl" in page.context:
                        found = page.context["cl"].result_count
                    else:
                        found = len(page.context["firms"])
                    self.assertEqual(found, number)

    def test_the_home_page_shows_the_counters_above_the_usual_list(self):
        self.client.force_login(self.moderator)
        page = self.client.get("/admin/")
        self.assertContains(page, 'id="team-counters"')
        self.assertContains(page, "/admin/core/report/?state=overdue")
        self.assertContains(page, 'href="/admin/directory/business/"')


class SuggestedFirmsPageTests(TestCase):
    """„Предложени фирми“: кой я вижда, какво показва и че от нея нищо не тръгва."""

    URL = "/admin/suggested-firms/"

    @classmethod
    def setUpTestData(cls):
        cls.boss = User.objects.create_superuser(email="boss@example.com", password="x")
        cls.moderator = make_staff("moderator@example.com", "moderator")
        cls.billing = make_staff("billing@example.com", "billing")
        cls.nobody = make_staff("nobody@example.com")
        cls.weddings = [
            Wedding.objects.create(
                owner=make_user(f"dvoika{number}@example.com", first_name="Гергана"),
                title=f"Сватбата на Гергана {number}",
            )
            for number in range(3)
        ]

    def add(self, number, name, category="photo", city="Русе", **extra):
        wedding = self.weddings[number]
        return OutsideFirm.objects.create(
            wedding=wedding,
            name=name,
            category=category,
            city=city,
            created_by=wedding.owner,
            **extra,
        )

    def open_page(self, user=None):
        self.client.force_login(user or self.moderator)
        page = self.client.get(self.URL)
        self.assertEqual(page.status_code, 200)
        return page

    def rows(self, page):
        """Клетките на таблицата, ред по ред — както ги вижда човекът."""
        table = re.search(r"<tbody>(.*?)</tbody>", page.content.decode(), re.DOTALL)
        if table is None:
            return []
        return [
            tuple(cell.strip() for cell in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", row, re.DOTALL))
            for row in re.findall(r"<tr>(.*?)</tr>", table.group(1), re.DOTALL)
        ]

    def test_the_main_administrator_and_the_moderator_see_it(self):
        self.add(0, "Студио Ръж")
        for user in (self.boss, self.moderator):
            with self.subTest(user=user.email):
                self.assertContains(self.open_page(user), "Студио Ръж")

    def test_billing_and_staff_without_a_group_are_refused(self):
        self.add(0, "Студио Ръж")
        for user in (self.billing, self.nobody):
            with self.subTest(user=user.email):
                self.client.force_login(user)
                response = self.client.get(self.URL)
                self.assertNotContains(response, "Студио Ръж", status_code=403)

    def test_outside_the_team_one_is_sent_to_the_login_page(self):
        self.add(0, "Студио Ръж")
        for user in (None, self.weddings[0].owner):
            with self.subTest(user=user):
                self.client.logout()
                if user:
                    self.client.force_login(user)
                response = self.client.get(self.URL)
                self.assertEqual(response.status_code, 302)
                self.assertTrue(response["Location"].startswith("/admin/login/"))

    def test_the_home_page_links_to_it_only_for_who_may_open_it(self):
        self.add(0, "Студио Ръж")
        for user, linked in ((self.boss, True), (self.moderator, True), (self.billing, False)):
            with self.subTest(user=user.email):
                self.client.force_login(user)
                home = self.client.get("/admin/")
                self.assertContains(home, "Предложени фирми")
                self.assertEqual(f'href="{self.URL}"' in home.content.decode(), linked)

    def test_most_often_typed_in_first_then_by_name(self):
        self.add(0, "Яна Декор", category="decor")
        self.add(0, "Бистра", category="flowers", city="Варна")
        self.add(0, "Ана Торти", category="cake")
        self.add(1, "яна декор", category="decor")
        self.add(2, "ЯНА ДЕКОР", category="decor")
        self.assertEqual(
            self.rows(self.open_page()),
            [
                ("Яна Декор", "Украса", "Русе", "3"),
                ("Ана Торти", "Торта и сладкиши", "Русе", "1"),
                ("Бистра", "Цветя", "Варна", "1"),
            ],
        )

    def test_every_kind_has_a_bulgarian_name(self):
        # Иначе колоната „Вид фирма“ излиза наполовина на английски.
        for kind in ServiceCategory:
            with self.subTest(kind=kind.value):
                with translation.override("bg"):
                    self.assertRegex(str(kind.label), "[а-я]")

    def test_a_closed_an_unknown_and_an_empty_kind_and_an_empty_city(self):
        CategoryPolicy.objects.update_or_create(
            category="transport", defaults={"is_open": False}
        )
        self.add(0, "А Лимузини", category="transport")
        self.add(0, "Б Гълъби", category="doves")
        self.add(0, "В Халки", category="")
        self.add(0, "Г Баница", category="catering", city="")
        self.assertEqual(
            self.rows(self.open_page()),
            [
                ("А Лимузини", "Превоз", "Русе", "1"),
                ("Б Гълъби", "doves", "Русе", "1"),
                ("В Халки", "", "Русе", "1"),
                ("Г Баница", "Кетъринг", "", "1"),
            ],
        )

    def test_nothing_about_the_couple_or_the_contacts_is_shown(self):
        self.add(0, "Студио Ръж", phone="0888123456", note="лично", website="https://ex.org/r")
        page = self.open_page()
        for secret in ("Гергана", "dvoika", "0888123456", "лично", "ex.org"):
            self.assertNotContains(page, secret)

    def test_it_only_shows_and_nothing_is_sent(self):
        self.add(0, "Студио Ръж")
        page = self.open_page(self.boss)
        content = page.content.decode()
        start, end = content.index('id="suggested-firms"'), content.index("suggested-firms-end")
        for tag in ("<form", "<button", "<input", "<select", "<a "):
            self.assertNotIn(tag, content[start:end])
        for method in (self.client.post, self.client.put, self.client.patch, self.client.delete):
            self.assertEqual(method(self.URL).status_code, 405)
        self.assertEqual(OutsideFirm.objects.count(), 1)
        self.assertEqual(mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())

    def test_the_page_says_the_firms_are_not_on_the_site(self):
        sentence = (
            "Тези фирми не са в сайта — младоженците са ги вписали на ръка — "
            "и нищо не им се изпраща."
        )
        # И когато още няма нито една.
        page = self.open_page()
        self.assertContains(page, sentence)
        self.assertContains(page, "Още няма вписани фирми.")
        self.assertEqual(self.rows(page), [])
