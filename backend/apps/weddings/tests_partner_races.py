"""Две заявки в един и същ миг: приемане, оттегляне, триене, две покани.

Само върху PostgreSQL: малката база пуска записите един по един (IMMEDIATE),
а при пробите е в паметта. Всяка нишка си отваря своя връзка и я затваря.
"""

import threading
from unittest import skipUnless

from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.exceptions import NotFound

from apps.accounts.models import User
from apps.accounts.testing import make_user
from apps.core.exceptions import Denied

from . import partner
from .models import PartnerInvitation, PartnerInvitationSend, Wedding, WeddingMember
from .partner_tokens import token_of


def together(*jobs):
    """Пуска задачите наведнъж; връща какво е станало с всяка: „ok“ или кода на отказа."""
    barrier = threading.Barrier(len(jobs))
    results = [None] * len(jobs)

    def run(number, job):
        try:
            barrier.wait(timeout=10)
            job()
            results[number] = "ok"
        except NotFound:
            results[number] = "not_found"
        except Denied as error:
            results[number] = error.default_code
        except Exception as error:  # noqa: BLE001 — пробата трябва да го покаже
            results[number] = repr(error)
        finally:
            connections.close_all()

    threads = [threading.Thread(target=run, args=item) for item in enumerate(jobs)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=60)
    return results


@skipUnless(connection.vendor == "postgresql", "нужни са две връзки към PostgreSQL")
class RaceTests(TransactionTestCase):
    def couple(self, number=0):
        owner = make_user(f"owner{number}@example.com")
        wedding = Wedding.objects.create(owner=owner, title=f"Сватба {number}")
        guest = make_user(f"guest{number}@example.com")
        invitation = partner.invite(wedding, owner, guest.email)
        return owner, wedding, guest, token_of(invitation)

    def accepting(self, user, token):
        return lambda: partner.accept(User.objects.get(pk=user.pk), token)

    def test_the_same_link_twice(self):
        for round_number in range(5):
            _owner, wedding, guest, token = self.couple(round_number)
            results = together(self.accepting(guest, token), self.accepting(guest, token))
            self.assertEqual(sorted(results), ["not_found", "ok"])
            self.assertEqual(WeddingMember.objects.filter(wedding=wedding).count(), 1)

    def test_accept_and_withdraw(self):
        for round_number in range(8):
            _owner, wedding, guest, token = self.couple(round_number)
            results = together(
                self.accepting(guest, token), lambda wedding=wedding: partner.withdraw(wedding)
            )
            members = WeddingMember.objects.filter(wedding=wedding).count()
            state = PartnerInvitation.objects.get(wedding=wedding).state
            self.assertIn(
                (results, members, state),
                (
                    (["ok", "invitation_not_waiting"], 1, "accepted"),
                    (["not_found", "ok"], 0, "withdrawn"),
                ),
            )

    def test_two_who_invite_each_other(self):
        for round_number in range(8):
            first = make_user(f"a{round_number}@example.com")
            second = make_user(f"b{round_number}@example.com")
            tokens = []
            for owner, other in ((first, second), (second, first)):
                wedding = Wedding.objects.create(owner=owner, title="Своя")
                tokens.append(token_of(partner.invite(wedding, owner, other.email)))
            results = together(
                self.accepting(second, tokens[0]), self.accepting(first, tokens[1])
            )
            self.assertEqual(sorted(results), ["not_found", "ok"])
            members = WeddingMember.objects.filter(user__in=(first, second))
            self.assertEqual(members.count(), 1)

    def test_accept_and_deleting_the_wedding(self):
        for round_number in range(8):
            _owner, wedding, guest, token = self.couple(round_number)

            def delete(pk=wedding.pk):
                from django.db import transaction

                with transaction.atomic():
                    Wedding.objects.select_for_update().filter(pk=pk).first()
                    Wedding.objects.get(pk=pk).delete()

            results = together(self.accepting(guest, token), delete)
            self.assertIn(results, (["ok", "ok"], ["not_found", "ok"]))
            self.assertFalse(Wedding.objects.filter(pk=wedding.pk).exists())
            self.assertFalse(WeddingMember.objects.filter(user=guest).exists())

    def test_two_invitations_at_once(self):
        for round_number in range(5):
            owner = make_user(f"c{round_number}@example.com")
            wedding = Wedding.objects.create(owner=owner, title="Своя")
            results = together(
                lambda w=wedding, o=owner: partner.invite(w, o, "x@example.com"),
                lambda w=wedding, o=owner: partner.invite(w, o, "y@example.com"),
            )
            self.assertEqual(sorted(results), ["invitation_waiting", "ok"])
            self.assertEqual(PartnerInvitation.objects.filter(wedding=wedding).count(), 1)

    def test_the_daily_limit_over_several_weddings_at_once(self):
        """Границата е на човека: с много сватби наведнъж не се пращат повече писма."""
        for round_number in range(4):
            owner = make_user(f"d{round_number}@example.com")
            weddings = [Wedding.objects.create(owner=owner, title=f"{i}") for i in range(8)]
            results = together(
                *(
                    lambda w=wedding, o=owner: partner.invite(w, o, f"x{w.pk}@example.com")
                    for wedding in weddings
                )
            )
            self.assertEqual(sorted(results), ["invitation_daily_limit"] * 5 + ["ok"] * 3)
            self.assertEqual(PartnerInvitationSend.objects.filter(sent_by=owner).count(), 3)
