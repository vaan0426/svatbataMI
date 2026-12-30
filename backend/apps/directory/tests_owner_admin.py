"""Проби за таблото на екипа след страницата, която фирмата държи сама: кога е
изпратена за одобрение, това, че голям календар не пречи на записа, и чакащите
промени на одобрени фирми."""

from datetime import timedelta
from html.parser import HTMLParser
from unittest import mock

from django.utils import formats, timezone

from apps.accounts.testing import make_staff
from apps.core.models import AdminAction
from apps.core.templatetags.team_home import waiting_for

from . import approval, owner_page
from .models import Business, BusyDate, PageChange, ServicePackage
from .testing import make_business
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

    def test_the_team_reads_and_keeps_a_service_on_request(self):
        row = ServicePackage.objects.create(business=self.firm, name="Изнесена", price=None)
        self.client.force_login(make_staff("shef@example.com", is_superuser=True))
        page = self.client.get(self.change_page()).content.decode()
        self.assertIn("При запитване (без цена)", page)
        self.assertIn("40.00 EUR на човек", page)
        # Цената е веднага след името: широкото описание я изкарваше извън екрана.
        name, shown, price, about = (
            page.index(f'class="column-{field}')
            for field in ("name ", 'price_shown"', 'price"', 'description"')
        )
        self.assertTrue(name < shown < price < about)
        body = AdminForm(page).body()
        body["phone"] = ["02 111 111"]
        saved = self.client.post(self.change_page(), body, format="multipart")
        self.assertEqual(saved.status_code, 302, saved.content[:2000])
        row.refresh_from_db()
        self.assertEqual((row.price, row.unit), (None, ""))
        # Екипът също може да махне цената: остава „при запитване“, без мярка.
        prefix = next(
            name.removesuffix("-name")
            for name, values in body.items()
            if name.startswith("packages-") and name.endswith("-name") and values == ["Меню"]
        )
        body[f"{prefix}-price"] = [""]
        saved = self.client.post(self.change_page(), body, format="multipart")
        self.assertEqual(saved.status_code, 302, saved.content[:2000])
        self.package.refresh_from_db()
        self.assertEqual((self.package.price, self.package.unit), (None, ""))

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


class WaitingChangesAdminTests(OwnerData):
    """„Чакащи промени“: сегашното и новото, одобряване и връщане с причина."""

    LIST = "/admin/directory/pagechange/"

    def ask(self, firm=None, owner=None, **body):
        firm = firm or self.firm
        self.client.force_authenticate(owner or firm.owner)
        response = self.client.patch(self.url("page/", firm), body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.client.force_authenticate(None)
        return PageChange.objects.get(business=firm)

    def act(self, action, rows, user=None, **extra):
        self.client.force_login(user or self.moderator)
        body = {"action": action, "_selected_action": [str(row.pk) for row in rows], **extra}
        body.setdefault("index", "0")
        return self.client.post(self.LIST, body, follow=True)

    def apply(self, action, rows, reason="Проверихме."):
        return self.act(action, rows, apply="1", reason=reason)

    def messages(self, response) -> str:
        return " ".join(str(message) for message in response.context["messages"])

    def test_the_old_and_the_new_stand_side_by_side(self):
        Business.objects.filter(pk=self.foreign.pk).update(name="<b>Чужда</b>")
        second = self.ask(self.foreign, name="<i>Нова</i>")
        first = self.ask(name="Зала Рози", address="")
        self.ask(address="ул. Друга 5")
        PageChange.objects.filter(pk=second.pk).update(
            waiting_since=timezone.now() + timedelta(days=1)
        )
        self.client.force_login(self.moderator)
        response = self.client.get(self.LIST)
        page = response.content.decode()
        self.assertIn("<h1>Чакащи промени</h1>", page)
        # Две колони една до друга: сега и новото, по ред на поле.
        self.assertIn('<td class="field-on_the_page">име: Зала Липа<br>адрес: ул. Липа 1</td>', page)
        self.assertIn(
            '<td class="field-asked">име: Зала Рози<br>адрес: ул. Друга 5<br>'
            "<strong>сменяна, докато чака: 1 път</strong></td>",
            page,
        )
        for heading in ("column-firm", "column-on_the_page", "column-asked", "column-since"):
            self.assertIn(heading, page)
        self.assertNotIn("column-changed_again", page)
        self.assertNotIn("<i>Нова</i>", page)
        self.assertNotIn("<b>Чужда</b>", page)
        self.assertIn("&lt;i&gt;Нова&lt;/i&gt;", page)
        # Датата е изписана както в останалите списъци на таблото.
        waiting_since = timezone.localtime(PageChange.objects.get(business=self.firm).waiting_since)
        self.assertIn(formats.date_format(waiting_since, "DATETIME_FORMAT"), page)
        rows = response.context["cl"].result_list
        self.assertEqual([row.business_id for row in rows], [self.firm.pk, self.foreign.pk])
        self.assertNotEqual(rows[0].pk, first.pk)
        actions = dict(response.context["action_form"].fields["action"].choices)
        self.assertEqual(set(actions) - {""}, {"approve_changes", "return_changes"})

    def test_both_decisions_ask_for_a_reason(self):
        for action, name, outcome in (
            ("approve_changes", "Зала Рози", "Зала Рози"),
            ("return_changes", "Зала Друга", "Зала Рози"),
        ):
            with self.subTest(action=action):
                row = self.ask(name=name)
                asked = self.act(action, [row])
                self.assertContains(asked, 'name="reason"')
                self.assertContains(asked, f"→ {name}")
                self.apply(action, [row], reason="")
                self.assertTrue(PageChange.objects.filter(pk=row.pk, state="waiting").exists())
                self.apply(action, [row])
                self.assertEqual(self.fresh().name, outcome)
                self.assertFalse(PageChange.objects.filter(pk=row.pk, state="waiting").exists())

    def test_a_replaced_row_is_reported_at_both_steps(self):
        old = self.ask(name="Зала Рози")
        new = self.ask(name="Зала Подменена")
        for step in (self.act, self.apply):
            with self.subTest(step=step.__name__):
                response = step("approve_changes", [old])
                self.assertIn("вече не чака", self.messages(response))
                self.assertEqual(self.fresh().name, "Зала Липа")
        self.assertTrue(PageChange.objects.filter(pk=new.pk, state="waiting").exists())
        self.assertFalse(AdminAction.objects.exists())

    def test_a_change_the_team_has_typed_itself_is_not_in_the_list(self):
        row = self.ask(name="Зала Рози")
        other = self.ask(self.foreign, name="Нова")
        Business.objects.filter(pk=self.firm.pk).update(name="Зала Рози")
        self.client.force_login(self.moderator)
        listed = self.client.get(self.LIST).context["cl"].result_list
        self.assertEqual([item.pk for item in listed], [other.pk])
        numbers = [item["number"] for item in waiting_for(self.moderator)]
        self.assertEqual(numbers[1], 1)
        # Отметната в стар списък: казва се защо, и не се пипа нищо.
        said = self.messages(self.apply("return_changes", [row]))
        self.assertIn("на страницата вече са същите данни", said)
        self.assertFalse(AdminAction.objects.exists())

    def save_firm(self, **values) -> str:
        """„Запис“ във формата на фирмата; връща какво е казано на екипа."""
        url = f"/admin/directory/business/{self.firm.pk}/change/"
        self.client.force_login(self.moderator)
        body = AdminForm(self.client.get(url).content.decode()).body()
        body.update({name: [value] for name, value in values.items()})
        response = self.client.post(url, body, format="multipart", follow=True)
        self.assertEqual(response.redirect_chain[-1][1], 302, response.content[:2000])
        return self.messages(response)

    def test_a_change_the_team_has_typed_itself_does_not_come_back(self):
        """Иначе следващата поправка на екипа би я върнала като чакаща от стара дата."""
        for state, said in (
            ("waiting", "вече не чака преглед"),
            ("returned", "По-рано върнатата промяна"),
        ):
            with self.subTest(state=state):
                row = self.ask(name=f"Зала Рози {state}")
                if state == "returned":
                    self.apply("return_changes", [row])
                # Друго поле не засяга промяната.
                self.assertNotIn(said, self.save_firm(phone="02 111 111"))
                self.assertEqual(PageChange.objects.get(business=self.firm).state, state)

                self.assertIn(said, self.save_firm(name=f"Зала Рози {state}"))
                self.assertFalse(PageChange.objects.filter(business=self.firm).exists())

                self.assertNotIn(said, self.save_firm(name=f"Трето име {state}"))
                self.assertFalse(PageChange.objects.filter(business=self.firm).exists())
                listed = self.client.get(self.LIST).context["cl"].result_list
                self.assertEqual(list(listed), [])
                self.client.post(
                    "/admin/directory/business/",
                    {
                        "action": "return_for_corrections",
                        "_selected_action": [str(self.firm.pk)],
                        "apply": "1",
                        "reason": "Да.",
                    },
                )
                self.assertEqual(self.fresh().status, "returned")
                self.assertEqual(self.fresh().name, f"Трето име {state}")
                log = AdminAction.objects.order_by("-id").first()
                self.assertEqual(log.details, "status: approved → returned")
                Business.objects.filter(pk=self.firm.pk).update(status="approved")

    def test_what_still_differs_keeps_waiting_after_the_team_saves(self):
        row = self.ask(name="Зала Рози", address="ул. Друга 5")
        self.assertNotIn("вече не чака", self.save_firm(name="Зала Рози"))
        self.client.force_login(self.moderator)
        listed = self.client.get(self.LIST).context["cl"].result_list
        self.assertEqual([item.pk for item in listed], [row.pk])

    def test_both_screens_take_the_firms_in_one_order(self):
        """Иначе двама от екипа върху едни и същи фирми се чакат взаимно и единият
        получава грешка (PostgreSQL: deadlock detected)."""
        second = self.ask(self.foreign, name="Нова")
        first = self.ask(name="Зала Рози")
        # По-новата фирма чака отпреди: в списъка е първа.
        PageChange.objects.filter(pk=second.pk).update(
            waiting_since=timezone.now() - timedelta(days=1)
        )
        ordered = sorted([self.firm.pk, self.foreign.pk])
        taken = []

        def business_of(row_id, **kwargs):
            taken.append(PageChange.objects.get(pk=row_id).business_id)
            return approval.GONE

        with mock.patch.object(approval, "decide_change", business_of):
            self.apply("approve_changes", [second, first])
        self.assertEqual(taken, ordered)

        with mock.patch.object(approval, "decide", return_value=approval.SAME) as decide:
            self.client.post(
                "/admin/directory/business/",
                {
                    "action": "hide",
                    "_selected_action": [str(pk) for pk in ordered],
                    "apply": "1",
                    "reason": "Да.",
                },
            )
        self.assertEqual([call.args[0] for call in decide.call_args_list], ordered)

    def test_billing_only_looks_and_nothing_can_be_edited_or_deleted(self):
        row = self.ask(name="Зала Рози")
        billing = make_staff("smetki@example.com", "billing")
        self.client.force_login(billing)
        self.assertEqual(self.client.get(self.LIST).status_code, 200)
        self.act("approve_changes", [row], user=billing, apply="1", reason="Да.")
        self.assertEqual(self.fresh().name, "Зала Липа")
        boss = make_staff("shef@example.com", is_superuser=True)
        for user in (self.moderator, billing, boss):
            with self.subTest(user=user.email):
                self.client.force_login(user)
                page = self.client.get(f"{self.LIST}{row.pk}/change/")
                self.assertNotIn(b'name="_save"', page.content)
                self.assertEqual(self.client.get(f"{self.LIST}{row.pk}/delete/").status_code, 403)
                self.assertEqual(self.client.get(f"{self.LIST}add/").status_code, 403)

    def test_the_page_of_the_firm_shows_what_waits(self):
        url = f"/admin/directory/business/{self.firm.pk}/change/"
        self.client.force_login(self.moderator)
        self.assertNotContains(self.client.get(url), "field-waiting_change")
        self.ask(name="Зала Рози")
        self.client.force_login(self.moderator)
        page = self.client.get(url)
        self.assertContains(page, "име: Зала Липа → Зала Рози")
        self.assertContains(page, f'href="{self.LIST}"')

    def test_actions_on_the_firm_point_to_the_list(self):
        self.ask(name="Зала Рози")
        self.client.force_login(self.moderator)
        for action in ("approve", "return_for_corrections"):
            with self.subTest(action=action):
                response = self.client.post(
                    "/admin/directory/business/",
                    {
                        "action": action,
                        "_selected_action": [str(self.firm.pk)],
                        "apply": "1",
                        "reason": "Да.",
                    },
                    follow=True,
                )
                self.assertIn("Чакащи промени", self.messages(response))
                self.assertEqual(self.fresh().status, "approved")
                self.assertEqual(self.fresh().name, "Зала Липа")

    def test_a_firm_with_a_change_can_still_be_deleted(self):
        boss = make_staff("shef@example.com", is_superuser=True)
        for state, action in (
            ("waiting", None),
            ("returned", "return_changes"),
        ):
            for bulk in (False, True):
                with self.subTest(state=state, bulk=bulk):
                    firm = make_business(self.owner, name=f"За триене {state} {bulk}")
                    row = self.ask(firm, name="Друго име")
                    if action:
                        self.apply(action, [row])
                    self.assertEqual(PageChange.objects.get(business=firm).state, state)
                    self.client.force_login(boss)
                    if bulk:
                        url = "/admin/directory/business/"
                        body = {
                            "action": "delete_selected",
                            "_selected_action": [str(firm.pk)],
                            "post": "yes",
                        }
                    else:
                        url = f"/admin/directory/business/{firm.pk}/delete/"
                        body = {"post": "yes"}
                    self.assertEqual(self.client.post(url, body).status_code, 302)
                    self.assertFalse(Business.objects.filter(pk=firm.pk).exists())
                    self.assertFalse(PageChange.objects.filter(pk=row.pk).exists())
