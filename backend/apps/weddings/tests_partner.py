"""Поканата към другия от двойката: кой кани, кой приема, кой какво научава и как се излиза."""

import logging
import re
from datetime import datetime, time, timedelta
from unittest import mock

from django.conf import settings
from django.core import mail as django_mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.test import APITestCase

from apps.accounts.answers import packed
from apps.accounts.models import AccountKind, User
from apps.accounts.services import confirm_email, set_new_password
from apps.accounts.testing import make_user
from apps.core.exceptions import EmailNotVerified
from apps.core.models import EmailLog, Setting
from apps.deals.models import Deal
from apps.directory.testing import make_business
from apps.guests.models import Guest, GuestPart
from apps.inquiries.testing import make_inquiry

from . import partner
from .models import (
    MemberPreset,
    PartnerInvitation,
    PartnerInvitationSend,
    Task,
    Wedding,
    WeddingMember,
)
from .partner_tokens import find_by_token, token_of
from .tests_tasks import DAY, at_today

LOOK = "/api/partner-invitations/look/"
ACCEPT = "/api/partner-invitations/accept/"
MINE = "/api/partner-invitations/mine/"
GUEST_EMAIL = "ivan@example.com"


class PartnerTestCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = make_user("maria@example.com", first_name="Мария", last_name="Петрова")
        cls.wedding = Wedding.objects.create(owner=cls.owner, title="Наша", date=DAY)

    def setUp(self):
        at_today(self)

    def login(self, user):
        self.client.force_authenticate(user)

    def url(self, path="", wedding=None):
        return f"/api/weddings/{(wedding or self.wedding).pk}/partner/{path}"

    def invite(self, email=GUEST_EMAIL, user=None, wedding=None):
        self.login(user or self.owner)
        return self.client.post(
            self.url("invitation/", wedding), {"email": email}, format="json"
        )

    def invited(self, email=GUEST_EMAIL, **kwargs):
        response = self.invite(email, **kwargs)
        self.assertEqual(response.status_code, 201, response.data)
        return token_of(PartnerInvitation.objects.order_by("-id").first())

    def look(self, token, user=None):
        self.client.force_authenticate(user)
        return self.client.post(LOOK, {"token": token}, format="json")

    def accept(self, token, user):
        self.login(user)
        return self.client.post(ACCEPT, {"token": token}, format="json")

    def joined(self):
        guest = make_user(GUEST_EMAIL, first_name="Иван")
        token = self.invited()
        self.assertEqual(self.accept(token, guest).status_code, 200)
        return guest

    def assertRefused(self, response, code, status=403):
        self.assertEqual(
            (response.status_code, response.data.get("code")), (status, code), response.data
        )

    def state(self, user=None):
        self.login(user or self.owner)
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200, response.data)
        return response.data


class InviteTests(PartnerTestCase):
    def test_the_owner_invites_and_sees_the_link(self):
        response = self.invite("  Ivan@Example.com ")
        self.assertEqual(response.status_code, 201, response.data)
        row = PartnerInvitation.objects.get()
        self.assertEqual((row.email, row.preset, row.invited_by), (GUEST_EMAIL, "partner", self.owner))
        self.assertEqual(response.data["state"], "waiting")
        link = response.data["invitation"]["link"]
        self.assertEqual(link, f"{settings.FRONTEND_URL}/zaedno/{token_of(row)}")
        self.assertRegex(link.rsplit("/", 1)[1], r"^[0-9a-f]{64}$")
        self.assertEqual((response.data["sends_left"], response.data["days"]), (2, 14))
        self.assertIs(response.data["letter_sent"], True)
        # До края на последния ден по българско време: сайтът пише само датата.
        last = (timezone.now() + timedelta(days=14)).date()
        self.assertEqual(
            timezone.localtime(row.expires_at, partner.SITE_ZONE).replace(tzinfo=None),
            datetime.combine(last, time.max),
        )
        self.assertIn(f"най-късно до {last:%d.%m.%Y} г. включително", django_mail.outbox[0].body)
        self.assertEqual(self.state()["invitation"]["link"], link)

    def test_who_cannot_invite(self):
        guest = make_user(GUEST_EMAIL)
        kum = make_user("kum@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=kum, preset="kum")
        self.assertRefused(self.invite("a@example.com", user=kum), "owner_only")
        self.assertEqual(self.invite("a@example.com", user=guest).status_code, 404)
        self.login(kum)
        self.assertRefused(self.client.get(self.url()), "couple_only")
        self.login(guest)
        self.assertEqual(self.client.get(self.url()).status_code, 404)
        unverified = make_user("new@example.com", verified=False)
        own = Wedding.objects.create(owner=unverified, title="Нова")
        response = self.invite("a@example.com", user=unverified, wedding=own)
        self.assertRefused(response, "email_not_verified")
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.url()).status_code, 401)
        self.assertFalse(PartnerInvitation.objects.exists())

    def test_addresses_that_are_refused(self):
        kum = make_user("kum@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=kum, preset="kum")
        self.assertRefused(self.invite("MARIA@example.com"), "own_address")
        self.assertRefused(self.invite("kum@example.com"), "already_in_wedding")
        for email in ("", "не-е-имейл", "demo@svatbatami.example", "X@SvatbataMI.example"):
            with self.subTest(email=email):
                response = self.invite(email)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(list(response.data), ["email"])
        self.assertFalse(PartnerInvitationSend.objects.exists())
        self.assertEqual(django_mail.outbox, [])

    def test_one_waiting_invitation_and_one_partner(self):
        self.invited()
        self.assertRefused(self.invite("treti@example.com"), "invitation_waiting")
        PartnerInvitation.objects.update(expires_at=timezone.now())
        self.assertEqual(self.state()["state"], "expired")
        self.assertIsNone(self.state()["invitation"]["link"])
        self.invited("treti@example.com")
        states = list(PartnerInvitation.objects.values_list("state", flat=True))
        self.assertEqual(states, ["waiting", "expired"])
        member = make_user("treti@example.com")
        self.assertEqual(self.accept(self.current_token(), member).status_code, 200)
        self.assertRefused(self.invite("nov@example.com"), "partner_exists")

    def current_token(self):
        return token_of(PartnerInvitation.objects.order_by("-id").first())

    def test_a_passed_wedding_and_a_partner_elsewhere_do_not_invite(self):
        other = Wedding.objects.create(owner=make_user("druga@example.com"), title="Друга")
        member = WeddingMember.objects.create(wedding=other, user=self.owner, preset="partner")
        self.assertEqual(self.state()["blocked"], "partner_elsewhere")
        self.assertRefused(self.invite(), "partner_elsewhere")
        member.delete()
        Wedding.objects.filter(pk=self.wedding.pk).update(date=timezone.now().date().replace(2020))
        self.assertEqual(self.state()["blocked"], "wedding_passed")
        self.assertRefused(self.invite(), "wedding_passed")

    def test_the_daily_limit_counts_every_sending_of_the_person(self):
        self.invited()
        self.login(self.owner)
        again = self.url("invitation/again/")
        self.assertEqual(self.client.post(again).status_code, 200)
        self.assertEqual(self.client.post(again).data["sends_left"], 0)
        self.assertRefused(self.client.post(again), "invitation_daily_limit")
        self.assertEqual(self.client.delete(self.url("invitation/")).status_code, 204)
        self.assertRefused(self.invite(), "invitation_daily_limit")
        self.assertEqual(len(django_mail.outbox), 3)
        # Изтритата сватба не нулира броя.
        self.login(self.owner)
        self.assertEqual(self.client.delete(f"/api/weddings/{self.wedding.pk}/").status_code, 204)
        new = Wedding.objects.create(owner=self.owner, title="Нова")
        self.assertRefused(self.invite(wedding=new), "invitation_daily_limit")
        # След денонощие — пак.
        PartnerInvitationSend.objects.update(sent_at=timezone.now() - timedelta(hours=25))
        self.invited(wedding=new)

    def test_the_numbers_come_from_the_settings(self):
        Setting.objects.filter(key="partner_invitations_per_day").update(value_int=1)
        Setting.objects.filter(key="partner_invitation_days").update(value_int=2)
        from apps.core.services import clear_settings_cache

        clear_settings_cache()
        self.addCleanup(clear_settings_cache)
        data = self.invite().data
        self.assertEqual((data["sends_left"], data["days"]), (0, 2))
        last = (timezone.now() + timedelta(days=2)).date()
        self.assertIn(f"до {last:%d.%m.%Y} г.", django_mail.outbox[0].body)

    def test_on_the_last_day_it_is_still_accepted(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL)
        last = PartnerInvitation.objects.get().expires_at
        with mock.patch.object(timezone, "now", return_value=last + timedelta(seconds=1)):
            self.assertEqual(self.accept(token, guest).status_code, 404)
            self.assertEqual(self.state()["state"], "expired")
        with mock.patch.object(timezone, "now", return_value=last - timedelta(minutes=1)):
            self.assertEqual(self.state()["state"], "waiting")
            self.assertEqual(self.accept(token, guest).status_code, 200)

    def test_the_date_is_never_after_the_wedding(self):
        """След деня на сватбата поканата не важи; писмото не издава, че сватба има скоро."""
        soon = timezone.now().date() + timedelta(days=3)
        Wedding.objects.filter(pk=self.wedding.pk).update(date=soon)
        data = self.invite().data["invitation"]
        end = datetime.combine(soon, time.max, tzinfo=partner.SITE_ZONE)
        self.assertEqual(datetime.fromisoformat(data["expires_at"]), end)
        guest = make_user(GUEST_EMAIL)
        shown = self.look(data["link"].rsplit("/", 1)[1], guest).data["expires_at"]
        self.assertEqual(datetime.fromisoformat(shown), end)
        usual = (timezone.now() + timedelta(days=14)).date()
        (letter,) = django_mail.outbox
        self.assertIn(f"{usual:%d.%m.%Y}", letter.body)
        self.assertNotIn(f"{soon:%d.%m.%Y}", letter.body)

    def test_zero_a_day_counts_as_one(self):
        from apps.core.services import clear_settings_cache

        self.addCleanup(clear_settings_cache)
        Setting.objects.filter(key="partner_invitations_per_day").update(value_int=0)
        clear_settings_cache()
        self.assertEqual(self.state()["sends_left"], 1)
        self.assertEqual(self.invite().data["sends_left"], 0)

    def test_an_address_that_grows_when_cleaned(self):
        """„İ“ става два знака: 254 написани са повече в базата — 400, не 500."""
        domain = "@" + ".".join(["а" * 60] * 3) + ".bg"
        fits = "a" * 60 + "@" + ".".join(["b" * 60] * 3) + ".bg"
        self.assertEqual(self.invite(fits).status_code, 201)
        self.client.delete(self.url("invitation/"))
        long = "a@" + "İ." * 124 + "bg"
        self.assertLessEqual(len(long), 254)
        self.assertGreater(len(long.lower()), 254)
        for email in (long, "İ" + "a" * 10 + domain):
            with self.subTest(email=email[:12]):
                response = self.invite(email)
                self.assertEqual((response.status_code, list(response.data)), (400, ["email"]))
        self.assertEqual(PartnerInvitation.objects.count(), 1)

    def test_a_mistyped_number_of_days_does_not_stop_the_inviting(self):
        from apps.core.services import clear_settings_cache

        self.addCleanup(clear_settings_cache)
        for typed in (3_000_000, 2_000_000_000):
            with self.subTest(typed=typed):
                Setting.objects.filter(key="partner_invitation_days").update(value_int=typed)
                clear_settings_cache()
                self.invited()
                self.assertEqual(self.state()["days"], partner.DAYS_MOST)
                again = self.client.post(self.url("invitation/again/"))
                self.assertEqual(again.status_code, 200, again.data)
                self.client.delete(self.url("invitation/"))
                PartnerInvitationSend.objects.all().delete()

    def test_sending_again_keeps_the_link_and_renews_the_days(self):
        token = self.invited()
        PartnerInvitation.objects.update(expires_at=timezone.now() + timedelta(days=1))
        self.login(self.owner)
        data = self.client.post(self.url("invitation/again/")).data
        self.assertEqual(data["invitation"]["link"].rsplit("/", 1)[1], token)
        row = PartnerInvitation.objects.get()
        self.assertGreater(row.expires_at, timezone.now() + timedelta(days=13))
        self.client.delete(self.url("invitation/"))
        self.assertRefused(self.client.post(self.url("invitation/again/")), "invitation_not_waiting")
        self.assertRefused(self.client.delete(self.url("invitation/")), "invitation_not_waiting")

    def test_withdrawn_and_a_new_one_has_a_new_link(self):
        first = self.invited()
        self.login(self.owner)
        self.client.delete(self.url("invitation/"))
        self.assertEqual(self.state()["state"], "none")
        self.assertNotEqual(self.invited(), first)
        self.assertEqual(self.look(first).status_code, 404)

    def test_without_letters_the_link_is_still_given(self):
        with mock.patch("apps.core.mail.can_send", return_value=False):
            response = self.invite()
            self.assertEqual(response.status_code, 201)
            self.assertIs(response.data["letter_sent"], False)
            self.assertTrue(response.data["invitation"]["link"])
            self.assertRefused(self.client.post(self.url("invitation/again/")), "letters_off")
        self.assertEqual(django_mail.outbox, [])
        self.assertFalse(EmailLog.objects.exists())

    def test_the_answer_does_not_tell_whether_the_address_has_a_profile(self):
        make_user("ima@example.com", language="en")
        answers = []
        for number, email in enumerate(("ima@example.com", "niama@example.com")):
            owner = make_user(f"owner{number}@example.com")
            wedding = Wedding.objects.create(owner=owner, title="Наша", date=DAY)
            response = self.invite(email, user=owner, wedding=wedding)
            data = dict(response.data)
            data["invitation"] = sorted(data["invitation"])
            answers.append((response.status_code, data))
        self.assertEqual(answers[0], answers[1])
        first, second = django_mail.outbox
        self.assertEqual(first.subject, second.subject)

        def without_link(letter):
            return re.sub(r"http\S+", "", letter.body)

        self.assertEqual(without_link(first), without_link(second))

    def test_the_letter_names_nobody(self):
        token = self.invited()
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, [GUEST_EMAIL])
        self.assertEqual(letter.subject, "Покана да планирате сватба заедно")
        self.assertIn(f"\n{settings.FRONTEND_URL}/zaedno/{token}\n", letter.body)
        for secret in ("Мария", "Петрова", "maria@example.com", "Наша", GUEST_EMAIL):
            self.assertNotIn(secret, letter.body)
        stored = " ".join(str(row) for row in EmailLog.objects.values_list())
        self.assertNotIn(token, stored)
        self.assertNotIn("zaedno", stored)


class TokenTests(PartnerTestCase):
    def test_nothing_in_the_database_is_the_link(self):
        token = self.invited()
        stored = " ".join(str(value) for value in PartnerInvitation.objects.values_list().get())
        self.assertNotIn(token, stored)
        self.assertNotIn(token[32:], stored)

    def test_only_the_exact_link_opens(self):
        token = self.invited()
        self.assertEqual(self.look(token).data, {"state": "sign_in"})
        missing = self.look("0" * 64)
        self.assertEqual(missing.status_code, 404)
        other = "0" if token[-1] != "0" else "1"
        for wrong in (token[:-1] + other, token[:-1], token.upper(), token + "a", "", None, 5):
            with self.subTest(wrong=wrong):
                response = self.look(wrong)
                self.assertEqual((response.status_code, response.data), (404, missing.data))
        with override_settings(SECRET_KEY="drug-klyuch-" * 5):
            self.assertIsNone(find_by_token(token))

    def test_the_link_stays_out_of_the_server_log(self):
        token = self.invited()
        self.client.raise_request_exception = False
        with mock.patch("apps.weddings.partner.look", side_effect=RuntimeError("boom")):
            with self.assertLogs("django.request", level=logging.ERROR) as logs:
                self.assertEqual(self.look(token).status_code, 500)
        self.assertNotIn(token, "\n".join(logs.output))


class LookTests(PartnerTestCase):
    def test_before_ready_nothing_is_told(self):
        token = self.invited()
        unverified = make_user(GUEST_EMAIL, verified=False)
        other_unverified = make_user("x@example.com", verified=False)
        other = make_user("y@example.com")
        firm = make_user("firma@example.com", account_kind=AccountKind.BUSINESS)
        for user, state in (
            (None, "sign_in"),
            (self.owner, "own"),
            (firm, "business"),
            (unverified, "not_confirmed"),
            (other_unverified, "not_confirmed"),
            (other, "other_address"),
        ):
            with self.subTest(state=state):
                self.assertEqual(self.look(token, user).data, {"state": state})

    def test_ready(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL)
        data = self.look(token, guest).data
        self.assertEqual(
            set(data),
            {"state", "inviter", "wedding", "expires_at", "own_wedding", "blocked"},
        )
        self.assertEqual(data["inviter"], {"name": "Мария Петрова", "email": "maria@example.com"})
        self.assertEqual(data["wedding"], {"title": "Наша", "date": DAY.isoformat()})
        self.assertEqual((data["own_wedding"], data["blocked"]), (None, ""))
        # Само месецът: денят не е избран и не се казва.
        Wedding.objects.filter(pk=self.wedding.pk).update(date_month_only=True)
        self.assertIsNone(self.look(token, guest).data["wedding"]["date"])

    def test_one_and_the_same_answer_for_every_dead_link(self):
        missing = self.look("0" * 64).data

        def dead(token):
            response = self.look(token)
            self.assertEqual((response.status_code, response.data), (404, missing))

        token = self.invited()
        row = PartnerInvitation.objects.get()
        for change in (
            {"state": "withdrawn"},
            {"state": "accepted"},
            {"state": "expired"},
            {"expires_at": timezone.now()},
            {"invited_by": None},
        ):
            with self.subTest(change=change):
                PartnerInvitation.objects.update(**change)
                dead(token)
                row.save()
        self.assertEqual(self.look(token).status_code, 200)
        Wedding.objects.filter(pk=self.wedding.pk).update(owner=make_user("nov@example.com"))
        dead(token)

    def test_mine_is_only_for_the_confirmed_invited_profile(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL, verified=False)
        for user, expected in (
            (guest, None),
            (make_user("y@example.com"), None),
            (self.owner, None),
        ):
            self.login(user)
            self.assertEqual(self.client.get(MINE).data, {"token": expected})
        guest.mark_email_verified()
        self.login(guest)
        self.assertEqual(self.client.get(MINE).data, {"token": token})
        guest.account_kind = AccountKind.BUSINESS
        guest.save()
        self.assertEqual(self.client.get(MINE).data, {"token": None})

    def test_mine_is_silent_when_the_own_wedding_already_has_a_partner(self):
        self.joined()
        stranger = make_user("chuzhd@example.com")
        other = Wedding.objects.create(owner=stranger, title="Чужда")
        token = self.invited(self.owner.email, user=stranger, wedding=other)
        self.login(self.owner)
        self.assertEqual(self.client.get(MINE).data, {"token": None})
        # Щом мястото в своята се освободи, поканата вече може да се приеме.
        self.client.delete(self.url())
        self.assertEqual(self.client.get(MINE).data, {"token": token})


class AcceptTests(PartnerTestCase):
    def test_accepting(self):
        guest = make_user("Ivan@Example.com")
        token = self.invited(GUEST_EMAIL.upper())
        django_mail.outbox.clear()
        response = self.accept(token, guest)
        self.assertEqual((response.status_code, response.data), (200, {"wedding": self.wedding.pk}))
        member = WeddingMember.objects.get()
        self.assertEqual(
            (member.user, member.preset, member.role, member.invited_by),
            (guest, "partner", "partner", self.owner),
        )
        row = PartnerInvitation.objects.get()
        self.assertEqual((row.state, row.accepted_by), ("accepted", guest))
        (letter,) = django_mail.outbox
        self.assertEqual(letter.to, [self.owner.email])
        self.assertEqual(letter.subject, "Поканата ви е приета")
        self.assertNotIn(GUEST_EMAIL, letter.body)
        self.assertNotIn("zaedno", letter.body)
        self.assertEqual(self.accept(token, guest).status_code, 404)
        data = self.state()
        self.assertEqual(
            (data["state"], data["partner"]["name"], data["partner"]["email"]),
            ("joined", "", GUEST_EMAIL),
        )
        mine = self.state(guest)
        self.assertEqual(mine["owner"], {"name": "Мария Петрова", "email": "maria@example.com"})
        self.assertEqual(set(mine), {"state", "owner", "since"})

    def test_who_cannot_accept(self):
        token = self.invited()
        firm = make_user("firma@example.com", account_kind=AccountKind.BUSINESS)
        other = make_user("y@example.com")
        unverified = make_user(GUEST_EMAIL, verified=False)
        self.assertRefused(self.accept(token, firm), "personal_account_required")
        self.assertRefused(self.accept(token, unverified), "email_not_verified")
        self.assertRefused(self.accept(token, other), "invitation_other_address")
        self.assertRefused(self.accept(token, self.owner), "already_in_wedding")
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(ACCEPT, {"token": token}).status_code, 401)
        self.assertFalse(WeddingMember.objects.exists())
        self.assertEqual(PartnerInvitation.objects.get().state, "waiting")

    def test_a_profile_deleted_in_the_meantime(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL)
        User.objects.filter(pk=guest.pk).delete()
        with self.assertRaises(NotFound):
            partner.accept(guest, token)
        self.assertFalse(WeddingMember.objects.exists())
        self.assertEqual(PartnerInvitation.objects.get().state, "waiting")

    def test_the_profile_is_judged_as_it_is_now(self):
        """Профилът е сменен от екипа, след като входът е прочетен: важи новото."""
        token = self.invited()
        guest = make_user(GUEST_EMAIL)
        for change, refusal in (
            ({"account_kind": AccountKind.BUSINESS}, partner.PersonalAccountOnly),
            ({"email_verified_at": None}, EmailNotVerified),
            ({"email": "drug@example.com"}, partner.OtherAddress),
        ):
            with self.subTest(change=change):
                read_at_sign_in = User.objects.get(pk=guest.pk)
                User.objects.filter(pk=guest.pk).update(**change)
                with self.assertRaises(refusal):
                    partner.accept(read_at_sign_in, token)
                guest.save()
        self.assertFalse(WeddingMember.objects.exists())

    def test_waiting_answers_stay_and_no_wedding_is_made(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL, terms_accepted_at=timezone.now())
        stored = packed({"city": "sofia"}, guest.terms_accepted_at)
        User.objects.filter(pk=guest.pk).update(wedding_answers=stored)
        guest.refresh_from_db()
        self.assertEqual(self.accept(token, guest).status_code, 200)
        guest.refresh_from_db()
        self.assertEqual(guest.wedding_answers, stored)
        self.assertEqual(Wedding.objects.count(), 1)

    def with_answers(self, **fields):
        """Поканеният се е регистрирал с отговори и още не е потвърдил имейла си."""
        now = timezone.now()
        return make_user(
            GUEST_EMAIL,
            verified=False,
            terms_accepted_at=now,
            date_joined=now,
            wedding_answers=packed({"title": "От отговорите", "date": "2099-06-14"}, now),
            **fields,
        )

    def test_answers_confirmed_and_then_the_invitation(self):
        """Първо става своята сватба, после човекът влиза в общата; своята е запазена."""
        token = self.invited()
        guest = self.with_answers()
        self.assertRefused(self.accept(token, guest), "email_not_verified")
        self.assertEqual(confirm_email(guest), "saved")
        guest.refresh_from_db()
        ready = self.look(token, guest).data
        self.assertEqual((ready["own_wedding"], ready["blocked"]), ({"title": "От отговорите"}, ""))
        self.assertEqual(self.accept(token, guest).status_code, 200)
        guest.refresh_from_db()
        self.assertEqual(guest.wedding_answers, {"saved": True})
        self.assertEqual(Wedding.objects.get(owner=guest).title, "От отговорите")
        # Другият не научава за нея.
        self.login(self.owner)
        shown = self.client.get("/api/weddings/").data["results"]
        self.assertEqual([row["title"] for row in shown], ["Наша"])

    def test_a_new_password_and_then_the_invitation(self):
        """„Нова парола“ потвърждава имейла и изхвърля отговорите: своя сватба не става."""
        token = self.invited()
        guest = self.with_answers()
        self.assertEqual(set_new_password(guest, "nova-parola-po-pismo-7"), "expired")
        guest = User.objects.get(pk=guest.pk)
        self.assertEqual(self.accept(token, guest).status_code, 200)
        self.assertIsNone(User.objects.get(pk=guest.pk).wedding_answers)
        self.assertFalse(Wedding.objects.filter(owner=guest).exists())

    def own_wedding(self, guest, **fields):
        return Wedding.objects.create(owner=guest, title="Моя", **fields)

    def test_an_own_wedding_is_kept_and_its_waiting_invitation_withdrawn(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL)
        own = self.own_wedding(guest)
        self.invited("drug@example.com", user=guest, wedding=own)
        self.assertEqual(self.look(token, guest).data["own_wedding"], {"title": "Моя"})
        self.assertEqual(self.accept(token, guest).status_code, 200)
        self.assertTrue(Wedding.objects.filter(pk=own.pk).exists())
        self.assertEqual(
            PartnerInvitation.objects.get(wedding=own).state, "withdrawn"
        )
        self.assertRefused(
            self.invite("drug@example.com", user=guest, wedding=own), "partner_elsewhere"
        )

    def test_each_reason_that_blocks(self):
        token = self.invited()
        guest = make_user(GUEST_EMAIL)

        def blocked(code):
            self.assertEqual(self.look(token, guest).data["blocked"], code)
            self.assertRefused(self.accept(token, guest), code)

        elsewhere = Wedding.objects.create(owner=make_user("t@example.com"), title="Трета")
        row = WeddingMember.objects.create(wedding=elsewhere, user=guest, preset="partner")
        blocked("partner_elsewhere")
        row.delete()

        own = self.own_wedding(guest)
        row = WeddingMember.objects.create(
            wedding=own, user=make_user("p@example.com"), preset="partner"
        )
        blocked("own_wedding_has_partner")
        row.delete()

        business = make_business(make_user("zala@example.com"), "Зала")
        inquiry = make_inquiry(own, business)
        blocked("own_wedding_has_firms")
        inquiry.delete()
        deal = Deal.objects.create(wedding=own, business=business, category=business.category)
        blocked("own_wedding_has_firms")

        # Минала сватба със сделка не пречи.
        Wedding.objects.filter(pk=own.pk).update(date=timezone.now().date().replace(2020))
        self.assertEqual(self.accept(token, guest).status_code, 200)
        self.assertEqual(deal.wedding_id, own.pk)

    def test_what_a_former_partner_hid_does_not_block_and_does_not_show(self):
        guest = make_user(GUEST_EMAIL)
        own = self.own_wedding(guest)
        for side, user in (("bride", guest), ("groom", make_user("bivsh@example.com"))):
            Guest.objects.create(
                wedding=own, full_name=side, part=GuestPart.PARTNER, side=side, user=user
            )
        his, hers = (
            Task.objects.create(wedding=own, title="Тайна", track=track, is_private=True)
            for track in ("groom", "bride")
        )
        firm = make_business(make_user("zala@example.com"), "Зала")
        kind = {"business": firm, "category": firm.category}
        rows = {
            "his inquiry": lambda track, task: make_inquiry(own, firm, task=task),
            "his inquiry, the task deleted": lambda track, task: make_inquiry(
                own, firm, private_of=track
            ),
            "his deal": lambda track, task: Deal.objects.create(
                wedding=own, private_of=track, **kind
            ),
            "his deal from a hidden inquiry": lambda track, task: Deal.objects.create(
                wedding=own, recipient=make_inquiry(own, firm, task=task).recipients.get(), **kind
            ),
        }
        token = self.invited()
        for name, make in rows.items():
            with self.subTest(name):
                make("groom", his)
                self.assertEqual(self.look(token, guest).data["blocked"], "")
                # Своето скрито тя вижда и може да го приключи: то пречи.
                mine = make("bride", hers)
                self.assertEqual(self.look(token, guest).data["blocked"], "own_wedding_has_firms")
                self.assertRefused(self.accept(token, guest), "own_wedding_has_firms")
                mine.delete()
                own.inquiries.filter(task=hers).delete()
        self.assertEqual((own.inquiries.count(), own.deals.count()), (3, 2))
        self.assertEqual(self.accept(token, guest).status_code, 200)


class EndingTests(PartnerTestCase):
    def test_the_owner_removes(self):
        guest = self.joined()
        self.login(guest)
        self.assertRefused(self.client.delete(self.url()), "owner_only")
        self.assertRefused(self.invite("a@example.com", user=guest), "owner_only")
        self.login(self.owner)
        self.assertRefused(self.client.post(self.url("leave/")), "partner_only")
        self.assertEqual(self.client.delete(self.url()).status_code, 204)
        self.assertRefused(self.client.delete(self.url()), "nobody_to_remove")
        self.assertEqual(self.state()["state"], "ended")
        self.assert_nothing_is_open_to(guest)

    def test_the_partner_leaves(self):
        guest = self.joined()
        django_mail.outbox.clear()
        self.login(guest)
        self.assertEqual(self.client.post(self.url("leave/")).status_code, 204)
        self.assertEqual(self.client.post(self.url("leave/")).status_code, 404)
        self.assertEqual(self.state()["state"], "ended")
        self.assertEqual(django_mail.outbox, [])
        self.assert_nothing_is_open_to(guest)

    def assert_nothing_is_open_to(self, guest):
        """Същият, все още годен вход: всичко от сватбата липсва веднага."""
        self.login(guest)
        base = f"/api/weddings/{self.wedding.pk}/"
        for path in (
            "",
            "budget/",
            "tasks/",
            "home/",
            "tracks/",
            "programme/",
            "people/",
            "inquiries/",
            "deals/",
            "favourites/",
            "partner/",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(base + path).status_code, 404)
        self.assertEqual(self.client.get("/api/weddings/").data["results"], [])

    def test_removed_while_his_block_is_being_read(self):
        """Правата са прочетени, а достъпът е спрян преди второто четене: 404 като навсякъде."""
        guest = self.joined()
        newer = WeddingMember(
            wedding=self.wedding, user=make_user("nov@example.com"), preset="partner"
        )
        self.login(guest)
        for found in (None, newer):
            with self.subTest(found=found):
                with mock.patch("apps.weddings.partner.partner_of", return_value=found):
                    self.assertEqual(self.client.get(self.url()).status_code, 404)

    def test_leaving_does_not_remove_a_newer_partner(self):
        guest = make_user(GUEST_EMAIL)
        newer = make_user("nov@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=newer, preset="partner")
        with self.assertRaises(partner.NobodyToRemove):
            partner.end_access(self.wedding, user=guest)
        self.assertEqual(WeddingMember.objects.get().user, newer)

    def test_a_deleted_profile_leaves_no_half_state(self):
        guest = self.joined()
        guest.delete()
        self.assertFalse(WeddingMember.objects.exists())
        self.assertEqual(self.state()["state"], "ended")
        self.invited("nov@example.com")
        self.owner.delete()
        self.assertFalse(Wedding.objects.exists())
        self.assertFalse(PartnerInvitation.objects.exists())

    def test_the_helpers_are_left_alone(self):
        kum = make_user("kum@example.com")
        WeddingMember.objects.create(wedding=self.wedding, user=kum, preset="kum")
        self.joined()
        self.login(self.owner)
        self.client.delete(self.url())
        self.assertEqual(list(WeddingMember.objects.values_list("preset", flat=True)), ["kum"])
        self.assertEqual(MemberPreset.KUM, "kum")
