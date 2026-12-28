"""Проби за weddings.services.venue_terms — единствената врата, през която другите
модули четат условията на ресторанта."""

from django.test import TestCase

from apps.accounts.testing import make_user
from apps.directory.models import ServiceCategory
from apps.directory.testing import make_business
from apps.venues.models import VenueTerms

from .models import Wedding
from .services import venue_terms


class VenueTermsOfAWeddingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.couple = make_user("dvoika@example.com")
        cls.venue = make_business(make_user("restorant@example.com"), "Ресторантът")
        cls.other = make_business(make_user("drug@example.com"), "Другият")
        cls.wedding = Wedding.objects.create(owner=cls.couple, title="Нашата", venue=cls.venue)

    def test_no_venue_no_terms(self):
        VenueTerms.objects.create(business=self.venue, has_kitchen=True)
        wedding = Wedding.objects.create(owner=self.couple, title="Без ресторант")
        self.assertIsNone(venue_terms(wedding))

    def test_a_venue_that_has_said_nothing(self):
        # Условията на друг ресторант не са на тази сватба.
        VenueTerms.objects.create(business=self.other, has_kitchen=True)
        self.assertIsNone(venue_terms(self.wedding))
        VenueTerms.objects.create(business=self.venue)
        self.assertIsNone(venue_terms(self.wedding))

    def test_the_terms_of_the_chosen_venue(self):
        VenueTerms.objects.create(business=self.other, own_drinks="free")
        VenueTerms.objects.create(business=self.venue, has_kitchen=False)
        terms = venue_terms(self.wedding)
        self.assertEqual(terms.business_id, self.venue.pk)
        self.assertIs(terms.has_kitchen, False)
        self.assertEqual(terms.own_drinks, "")

    def test_a_firm_that_is_no_longer_a_venue(self):
        VenueTerms.objects.create(business=self.venue, own_drinks="free")
        type(self.venue).objects.filter(pk=self.venue.pk).update(category=ServiceCategory.PHOTO)
        self.assertIsNone(venue_terms(self.wedding))
