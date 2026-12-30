"""Обхватът на фирмата и чакащата ѝ промяна заедно: докато нов град чака, всичко върви по
одобрения; какво става с обхвата след одобрение и скриване; триене на фирма с двете."""

from django.core import mail as django_mail

from apps.accounts.testing import make_staff

from . import approval
from .coverage import reach_of
from .models import Business, BusinessCoverage, City, CoverageScope, PageChange
from .testing import city
from .tests_coverage import CoverageData, cover, town_slugs


class MovingData(CoverageData):
    """Фотограф от София, който се мести в Пловдив."""

    def setUp(self):
        self.login(self.photo_owner)

    def move(self, slug="plovdiv", **body):
        """Собственикът сменя града; връща чакащия ред."""
        self.client.force_authenticate(self.photo_owner)
        response = self.client.patch(
            self.url("page/", self.photo), {"city": slug, **body}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        return PageChange.objects.get(business=self.photo)

    def team(self, *, approve: bool):
        with self.captureOnCommitCallbacks(execute=True):
            result = approval.decide_change(
                PageChange.objects.get(business=self.photo).pk,
                approve=approve,
                actor=self.moderator,
                reason="Проверихме.",
            )
        self.assertEqual(result, approval.DONE)

    def state(self, to: str):
        with self.captureOnCommitCallbacks(execute=True):
            result = approval.decide(
                self.photo.pk, to, actor=self.moderator, reason="Проверихме."
            )
        self.assertEqual(result, approval.DONE)

    def found(self, town: str) -> str:
        """"local", "visiting" или "" — еднакво в списъка и на картата."""
        params = {"city": town, "visiting": "1", "category": "photo"}
        found = self.client.get("/api/businesses/", params).json()
        spots = self.client.get("/api/businesses/map/", params).json()
        self.assertEqual(
            [row["id"] for row in found["results"]], [firm["id"] for firm in spots["firms"]]
        )
        for row, spot in zip(found["results"], spots["firms"], strict=True):
            self.assertEqual(row["city"]["slug"], spot["city"])
            if row["id"] == self.photo.pk:
                return "local" if row["city"]["slug"] == town else "visiting"
        return ""

    def public(self) -> dict:
        response = self.client.get(f"/api/businesses/{self.photo.pk}/")
        self.assertEqual(response.status_code, 200)
        return response.json()


class WaitingTownTests(MovingData):
    def test_everything_follows_the_approved_town_while_the_new_one_waits(self):
        cases = (
            # Обхват, избрани градове, как излиза в София, Пловдив и Варна.
            ("town", (), ("local", "", "")),
            ("towns", ("varna",), ("local", "", "visiting")),
            ("towns", ("plovdiv",), ("local", "visiting", "")),
            ("country", (), ("local", "visiting", "visiting")),
        )
        for scope, towns, expected in cases:
            with self.subTest(scope=scope, towns=towns):
                PageChange.objects.all().delete()
                cover(self.photo, scope, *towns)
                before = self.public()
                self.move(name="Фото Непроверено")
                self.assertEqual(
                    tuple(self.found(town) for town in ("sofia", "plovdiv", "varna")), expected
                )
                self.assertEqual(self.public(), before)
                self.assertEqual(before["coverage"]["towns"][0]["slug"], "sofia")
                # Формата на фирмата също казва одобрения град, а новият се вижда на page/.
                own = self.client.get(self.address()).json()["own_town"]
                self.assertEqual(own, {"slug": "sofia", "name": "София"})
                change = self.client.get(self.url("page/", self.photo)).json()["change"]
                self.assertEqual((change["fields"], change["city"]["slug"]),
                                 (["name", "city"], "plovdiv"))

    def test_the_coverage_can_be_saved_and_does_not_touch_the_change(self):
        row = self.move()
        # Новият град още не е свой: може да се избере и важи веднага като гостуване.
        response = self.save("towns", ["plovdiv", "varna"])
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["towns"], ["plovdiv", "varna"])
        self.assertEqual(self.found("plovdiv"), "visiting")
        self.assertEqual(PageChange.objects.get().pk, row.pk)

    def test_a_returned_or_withdrawn_change_leaves_the_coverage_as_it_was(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        self.move()
        self.team(approve=False)
        self.assertEqual(town_slugs(self.photo), ["sofia", "varna"])
        self.move("burgas")
        self.assertEqual(self.client.delete(self.url("page/change/", self.photo)).status_code, 200)
        self.assertEqual(town_slugs(self.photo), ["sofia", "varna"])


class ApprovedTownTests(MovingData):
    """Новият град е одобрен: своят град е той, а старият е вътре само ако обхватът го казва."""

    def approved(self, scope, *towns) -> list[str]:
        cover(self.photo, scope, *towns)
        self.move()
        django_mail.outbox.clear()
        self.team(approve=True)
        shown = self.public()["coverage"]
        reach = reach_of(Business.objects.get(pk=self.photo.pk))
        self.assertEqual(shown["scope"], reach["scope"])
        # Своят град е пръв и нито един не се повтаря.
        slugs = [town["slug"] for town in shown["towns"]]
        self.assertEqual((slugs[0], len(slugs)), ("plovdiv", len(set(slugs))))
        # Формата на фирмата показва същото.
        form = self.client.get(self.address()).json()
        self.assertEqual((form["scope"], form["own_town"]["slug"]), (shown["scope"], "plovdiv"))
        if form["scope"] == "towns":
            self.assertEqual(form["towns"], slugs[1:])
        return slugs

    def letter(self) -> str:
        (letter,) = django_mail.outbox
        return letter.body

    LEFT = "Градът на фирмата Ви вече е Пловдив, а София вече не е сред градовете"

    def test_only_its_own_town(self):
        self.assertEqual(self.approved("town"), ["plovdiv"])
        self.assertEqual((self.found("sofia"), self.found("plovdiv")), ("", "local"))
        self.assertIn(self.LEFT, self.letter())

    def test_chosen_towns_without_the_new_one(self):
        self.assertEqual(self.approved("towns", "varna"), ["plovdiv", "varna"])
        self.assertEqual((self.found("sofia"), self.found("varna")), ("", "visiting"))
        self.assertIn(self.LEFT, self.letter())

    def test_chosen_towns_with_the_new_one_among_them(self):
        self.assertEqual(self.approved("towns", "plovdiv", "varna"), ["plovdiv", "varna"])
        self.assertEqual(self.found("plovdiv"), "local")
        self.assertIn(self.LEFT, self.letter())

    def test_only_the_new_town_was_chosen(self):
        # „Избрани градове“, от които остава само своят, е „само в своя град“.
        self.assertEqual(self.approved("towns", "plovdiv"), ["plovdiv"])
        self.assertEqual(self.public()["coverage"]["scope"], "town")
        # Избраното не е изтрито: ако фирмата се върне в София, Пловдив пак е вътре.
        self.move("sofia")
        django_mail.outbox.clear()
        self.team(approve=True)
        self.assertEqual(town_slugs(self.photo), ["sofia", "plovdiv"])
        self.assertNotIn("не е сред градовете", self.letter())

    def test_the_whole_country_keeps_the_old_town(self):
        self.assertIn("sofia", self.approved("country"))
        self.assertEqual((self.found("sofia"), self.found("plovdiv")), ("visiting", "local"))
        self.assertNotIn("не е сред градовете", self.letter())

    def test_the_letter_says_nothing_of_towns_when_the_town_stays_or_is_switched_off(self):
        self.client.patch(self.url("page/", self.photo), {"name": "Фото Нова"}, format="json")
        self.team(approve=True)
        self.assertNotIn("Градът на фирмата", self.letter())
        django_mail.outbox.clear()
        self.move()
        City.objects.filter(slug="sofia").update(is_active=False)
        self.team(approve=True)
        self.assertNotIn("Градът на фирмата", self.letter())

    def test_a_restaurant_is_not_told_about_towns(self):
        self.login(self.owner)
        self.client.patch(self.url("page/"), {"city": "plovdiv"}, format="json")
        with self.captureOnCommitCallbacks(execute=True):
            approval.decide_change(
                PageChange.objects.get(business=self.firm).pk,
                approve=True,
                actor=self.moderator,
                reason="Да.",
            )
        self.assertNotIn("Градът на фирмата", self.letter())


class HiddenFirmTests(MovingData):
    def test_hiding_drops_the_change_and_keeps_the_coverage_out_of_sight(self):
        cover(self.photo, CoverageScope.TOWNS, "varna")
        self.move()
        self.state("hidden")
        self.assertFalse(PageChange.objects.exists())
        self.assertEqual(self.client.get(f"/api/businesses/{self.photo.pk}/").status_code, 404)
        for town in ("sofia", "plovdiv", "varna"):
            self.assertEqual(self.found(town), "")
        # Собственикът пак вижда избора си и може да го смени — двойките пак нищо не виждат.
        self.assertEqual(self.client.get(self.address()).json()["towns"], ["varna"])
        self.assertEqual(self.save("towns", ["varna", "burgas"]).status_code, 200)
        self.assertEqual(self.found("burgas"), "")
        self.state("approved")
        self.assertEqual(town_slugs(self.photo), ["sofia", "varna", "burgas"])
        self.assertEqual(
            [self.found(town) for town in ("sofia", "plovdiv", "varna", "burgas")],
            ["local", "", "visiting", "visiting"],
        )


class DeletedFirmTests(MovingData):
    """Главният администратор трие фирма с обхват и с промяна, поотделно и заедно."""

    def test_every_combination_from_the_page_and_from_the_list(self):
        boss = make_staff("shef@example.com", is_superuser=True)
        cases = [
            (covered, change, bulk)
            for covered in (False, True)
            for change in ("", "waiting", "returned")
            for bulk in (False, True)
        ]
        for covered, change, bulk in cases:
            with self.subTest(covered=covered, change=change, bulk=bulk):
                firm = self.photo = Business.objects.create(
                    owner=self.photo_owner,
                    name="За триене",
                    category="photo",
                    city=city("sofia"),
                    status="approved",
                )
                if covered:
                    cover(firm, CoverageScope.TOWNS, "varna", "burgas")
                if change:
                    self.move()
                if change == "returned":
                    self.team(approve=False)
                self.client.force_authenticate(None)
                self.client.force_login(boss)
                url = f"/admin/directory/business/{firm.pk}/delete/"
                body = {"post": "yes"}
                if bulk:
                    url = "/admin/directory/business/"
                    body |= {"action": "delete_selected", "_selected_action": [str(firm.pk)]}
                asked = {name: value for name, value in body.items() if name != "post"}
                page = self.client.post(url, asked) if bulk else self.client.get(url)
                self.assertEqual(page.status_code, 200)
                if covered:
                    self.assertContains(page, "В избрани градове")
                self.assertEqual(self.client.post(url, body).status_code, 302)
                self.assertFalse(Business.objects.filter(pk=firm.pk).exists())
        self.assertFalse(PageChange.objects.exists())
        self.assertFalse(BusinessCoverage.objects.exists())
        self.assertFalse(BusinessCoverage.towns.through.objects.exists())
