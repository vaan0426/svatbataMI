"""Проби за таблото на екипа след страницата, която фирмата държи сама: кога е
изпратена за одобрение и това, че голям календар не пречи на записа."""

from html.parser import HTMLParser

from django.utils import formats, timezone

from apps.accounts.testing import make_staff

from . import owner_page
from .models import Business, BusyDate
from .tests_owner_page import OwnerData


class AdminForm(HTMLParser):
    """Какво би изпратил браузърът, ако натисне „Запис“ на отворената страница."""

    def __init__(self, html: str):
        super().__init__()
        self.data: list[tuple[str, str]] = []
        self.form = self.select = self.textarea = None
        self.options: list[tuple[str, bool]] = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form":
            self.form = attrs.get("id")
        if self.form != "business_form":
            return
        name, kind = attrs.get("name"), attrs.get("type", "text")
        if tag == "input" and name and kind not in ("submit", "button", "file"):
            box = kind in ("checkbox", "radio")
            if not box or "checked" in attrs:
                self.data.append((name, attrs.get("value", "on" if box else "")))
        elif tag == "select":
            self.select, self.options = name, []
        elif tag == "option" and self.select:
            self.options.append((attrs.get("value", ""), "selected" in attrs))
        elif tag == "textarea":
            self.textarea = [name, ""]

    def handle_data(self, text):
        if self.textarea:
            self.textarea[1] += text

    def handle_endtag(self, tag):
        if tag == "select" and self.select:
            chosen = [value for value, selected in self.options if selected]
            first = [value for value, _ in self.options[:1]]
            self.data.extend((self.select, value) for value in chosen or first)
            self.select = None
        elif tag == "textarea" and self.textarea:
            name, value = self.textarea
            self.data.append((name, value.removeprefix("\n")))
            self.textarea = None
        elif tag == "form":
            self.form = None

    def body(self) -> dict:
        body: dict[str, list[str]] = {}
        for name, value in self.data:
            body.setdefault(name, []).append(value)
        return body


class TeamAdminTests(OwnerData):
    def change_page(self) -> str:
        return f"/admin/directory/business/{self.firm.pk}/change/"

    def test_the_team_saves_a_firm_that_marked_its_whole_calendar(self):
        """Целият позволен период са над хиляда дни — повече полета от обичайната
        граница на Django за една форма."""
        self.login(self.owner)
        today, last_day = owner_page.calendar_bounds(self.firm)
        marked = self.client.post(
            self.url("busy-dates/"),
            {"date_from": today.isoformat(), "date_to": last_day.isoformat()},
            format="json",
        )
        self.assertEqual(marked.status_code, 200, marked.content)
        self.assertGreater(marked.json()["added"], 1000)
        boss = make_staff("shef@example.com", is_superuser=True)
        self.client.force_authenticate(None)
        self.client.force_login(boss)
        shown = self.client.get(self.change_page())
        self.assertEqual(shown.status_code, 200)
        body = AdminForm(shown.content.decode()).body()
        body["phone"] = ["02 111 111"]
        saved = self.client.post(self.change_page(), body, format="multipart")
        self.assertEqual(saved.status_code, 302, saved.content[:2000])
        self.assertEqual(Business.objects.get(pk=self.firm.pk).phone, "02 111 111")
        self.assertEqual(
            BusyDate.objects.filter(business=self.firm).count(), marked.json()["added"]
        )
        # Дните се гледат от отделен списък, до който води връзка от фирмата.
        days = f"/admin/directory/busydate/?business__id__exact={self.firm.pk}"
        self.assertIn(f'href="{days}"', shown.content.decode())
        listed = self.client.get(days)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.context["cl"].result_count, marked.json()["added"])
        self.assertEqual(len(listed.context["cl"].result_list), 100)

    def test_the_team_sees_when_the_page_was_sent(self):
        self.put("draft")
        self.login(self.owner)
        self.assertEqual(self.client.post(self.url("submit/")).status_code, 200)
        sent = Business.objects.get(pk=self.firm.pk).submitted_at
        day = formats.date_format(timezone.localtime(sent), "DATETIME_FORMAT")
        self.client.force_authenticate(None)
        self.client.force_login(self.moderator)

        listed = self.client.get("/admin/directory/business/").content.decode()
        self.assertIn("column-submitted_at", listed)
        self.assertRegex(listed, rf'class="field-submitted_at[^"]*">{day}')

        page = self.client.get(self.change_page()).content.decode()
        self.assertIn("field-submitted_at", page)
        self.assertIn(day, page)
        self.assertNotIn('name="submitted_at', page)
        # Модераторът няма права за заетите дни — и връзка към тях не получава.
        self.assertNotIn("/admin/directory/busydate/", page)
