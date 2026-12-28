"""Проби за apps/core/throttling.py: кой е посетителят при броенето на опитите."""

import hmac
import re
from unittest import mock

from django.conf import settings
from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from rest_framework.test import APITestCase
from rest_framework.throttling import ScopedRateThrottle as DrfScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import User

from . import throttling
from .middleware import AdminLoginThrottle
from .throttling import client_ip, from_trusted_website, shared_website_request, visitor_address

KEY = "klyuch-na-sayta-za-probite-0123456789"
WEBSITE = "203.0.113.50"  # адресът на сървъра на сайта, както го записва посредникът
TOKEN = "/api/auth/token/"


def request(**headers):
    return RequestFactory().get("/", **headers)


class VisitorAddressTests(SimpleTestCase):
    def test_without_the_key_nothing_changes(self):
        # Както досега: последният адрес от X-Forwarded-For (NUM_PROXIES = 1).
        made_up = request(HTTP_X_FORWARDED_FOR=f"1.2.3.4, {WEBSITE}", HTTP_X_CLIENT_IP="9.9.9.9")
        self.assertEqual(visitor_address(made_up), WEBSITE)
        self.assertEqual(visitor_address(request(REMOTE_ADDR="198.51.100.3")), "198.51.100.3")
        with override_settings(FRONTEND_PROXY_KEY=KEY):
            self.assertEqual(visitor_address(made_up), WEBSITE)

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_the_website_with_the_right_key_says_who_the_visitor_is(self):
        trusted = request(
            HTTP_X_FORWARDED_FOR=WEBSITE, HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP=" 198.51.100.7 "
        )
        self.assertEqual(visitor_address(trusted), "198.51.100.7")
        ipv6 = request(HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP="2001:DB8:0:0::1")
        self.assertEqual(visitor_address(ipv6), "2001:db8::1")

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_wrong_or_missing_key_is_ignored(self):
        for key in ("", "greshen", KEY[:-1], KEY + "x", KEY.upper(), f" {KEY}"):
            with self.subTest(key=key):
                made_up = request(
                    HTTP_X_FORWARDED_FOR=WEBSITE, HTTP_X_FRONTEND_KEY=key, HTTP_X_CLIENT_IP="9.9.9.9"
                )
                self.assertEqual(visitor_address(made_up), WEBSITE)
        no_key = request(HTTP_X_FORWARDED_FOR=WEBSITE, HTTP_X_CLIENT_IP="9.9.9.9")
        self.assertEqual(visitor_address(no_key), WEBSITE)

    def test_empty_key_on_the_server_trusts_no_one(self):
        for key in ("", None):
            with self.subTest(key=key), override_settings(FRONTEND_PROXY_KEY=key):
                given = request(
                    HTTP_X_FORWARDED_FOR=WEBSITE, HTTP_X_FRONTEND_KEY="", HTTP_X_CLIENT_IP="9.9.9.9"
                )
                self.assertFalse(from_trusted_website(given))
                self.assertEqual(visitor_address(given), WEBSITE)

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_the_right_key_with_a_bad_address_counts_as_before(self):
        for value in ("", "nyama", "1.2.3", "1.2.3.4, 5.6.7.8", "999.1.1.1", "1" * 60, "<script>"):
            with self.subTest(value=value):
                given = request(
                    HTTP_X_FORWARDED_FOR=WEBSITE, HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP=value
                )
                self.assertIsNone(client_ip(given))
                self.assertEqual(visitor_address(given), WEBSITE)

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_the_key_is_compared_in_constant_time(self):
        with mock.patch.object(
            throttling.hmac, "compare_digest", wraps=hmac.compare_digest
        ) as compared:
            self.assertTrue(from_trusted_website(request(HTTP_X_FRONTEND_KEY=KEY)))
            self.assertFalse(from_trusted_website(request(HTTP_X_FRONTEND_KEY="x")))
        self.assertEqual(compared.call_count, 2)

    def test_the_key_is_off_in_tests_and_comes_from_the_environment(self):
        self.assertEqual(settings.FRONTEND_PROXY_KEY, "")
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        self.assertIn(
            'FRONTEND_PROXY_KEY = "" if TESTING else os.environ.get("FRONTEND_PROXY_KEY", "")',
            source,
        )

    def test_every_counter_asks_the_one_place(self):
        for counter in (
            throttling.AnonRateThrottle,
            throttling.UserRateThrottle,
            throttling.WebsiteRateThrottle,
            throttling.ScopedRateThrottle,
            AdminLoginThrottle,
        ):
            with self.subTest(counter=counter.__name__):
                self.assertTrue(issubclass(counter, throttling.VisitorMixin))
                self.assertIs(counter.get_ident, throttling.VisitorMixin.get_ident)
        source = (settings.BASE_DIR / "config" / "settings.py").read_text(encoding="utf-8")
        self.assertIn('"apps.core.throttling.AnonRateThrottle"', source)
        self.assertIn('"apps.core.throttling.UserRateThrottle"', source)
        self.assertIn('"apps.core.throttling.WebsiteRateThrottle"', source)
        self.assertNotIn('"rest_framework.throttling.', source)

    def test_no_other_file_uses_the_counters_of_drf_directly(self):
        # Иначе някой брояч би решавал сам кой е посетителят.
        found = []
        for path in (settings.BASE_DIR / "apps").rglob("*.py"):
            relative = path.relative_to(settings.BASE_DIR).as_posix()
            name = path.name
            if relative == "apps/core/throttling.py" or "/migrations/" in relative:
                continue
            if name.startswith("tests") or name == "testing.py":
                continue
            text = path.read_text(encoding="utf-8")
            if re.search(r"rest_framework\.throttling|from rest_framework import .*throttling", text):
                found.append(relative)
        self.assertEqual(found, [])


class TrustedWebsiteThrottleTests(APITestCase):
    """С ключа всеки посетител зад сайта има свой брояч; без ключа — нищо не се сменя."""

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        patcher = mock.patch.dict(DrfScopedRateThrottle.THROTTLE_RATES, {"auth_token": "2/min"})
        patcher.start()
        self.addCleanup(patcher.stop)

    def login(self, **headers):
        data = {"email": "nyama@example.com", "password": "greshna"}
        return self.client.post(
            TOKEN, data, format="json", HTTP_X_FORWARDED_FOR=WEBSITE, **headers
        ).status_code

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_each_visitor_behind_the_website_has_their_own_counter(self):
        for visitor in ("198.51.100.1", "198.51.100.2"):
            statuses = [
                self.login(HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP=visitor) for _ in range(3)
            ]
            self.assertEqual(statuses, [401, 401, 429], visitor)

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_made_up_visitor_without_the_key_shares_the_counter_of_its_real_address(self):
        statuses = [self.login(HTTP_X_CLIENT_IP=f"198.51.100.{n}") for n in range(4)]
        self.assertEqual(statuses, [401, 401, 429, 429])
        wrong = [
            self.login(HTTP_X_FRONTEND_KEY="greshen", HTTP_X_CLIENT_IP=f"192.0.2.{n}")
            for n in range(2)
        ]
        self.assertEqual(wrong, [429, 429])

    def test_without_a_key_on_the_server_the_header_means_nothing(self):
        statuses = [
            self.login(HTTP_X_FRONTEND_KEY="", HTTP_X_CLIENT_IP=f"198.51.100.{n}") for n in range(3)
        ]
        self.assertEqual(statuses, [401, 401, 429])


@override_settings(FRONTEND_PROXY_KEY=KEY)
class TrustedWebsiteAdminLoginTests(TestCase):
    """Входът в таблото пита същото място."""

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        patcher = mock.patch.dict(AdminLoginThrottle.THROTTLE_RATES, {"admin_login": "1/min"})
        patcher.start()
        self.addCleanup(patcher.stop)
        User.objects.create_superuser(email="boss@example.com", password="vyarna-parola")

    def attempt(self, **headers):
        data = {"username": "boss@example.com", "password": "greshna"}
        return self.client.post("/admin/login/", data, HTTP_X_FORWARDED_FOR=WEBSITE, **headers)

    def test_counted_per_visitor_only_with_the_key(self):
        trusted = {"HTTP_X_FRONTEND_KEY": KEY}
        self.assertEqual(self.attempt(HTTP_X_CLIENT_IP="198.51.100.1", **trusted).status_code, 200)
        self.assertEqual(self.attempt(HTTP_X_CLIENT_IP="198.51.100.1", **trusted).status_code, 429)
        self.assertEqual(self.attempt(HTTP_X_CLIENT_IP="198.51.100.2", **trusted).status_code, 200)
        # Без ключа: адресът на сайта, все едно какво пише в X-Client-IP.
        self.assertEqual(self.attempt(HTTP_X_CLIENT_IP="198.51.100.3").status_code, 200)
        self.assertEqual(self.attempt(HTTP_X_CLIENT_IP="198.51.100.4").status_code, 429)


# --- Общите заявки на сайта (с ключа, без X-Client-IP) ---------------------------------

CITIES = "/api/cities/"
ALL_COUNTERS = [
    throttling.AnonRateThrottle,
    throttling.UserRateThrottle,
    throttling.WebsiteRateThrottle,
]


@override_settings(FRONTEND_PROXY_KEY=KEY)
class SharedWebsiteRequestTests(SimpleTestCase):
    def test_only_the_right_key_without_a_visitor_address_is_shared(self):
        shared = request(HTTP_X_FRONTEND_KEY=KEY)
        bad_address = request(HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP="nyama")
        visitor = request(HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP="198.51.100.7")
        wrong_key = request(HTTP_X_FRONTEND_KEY="greshen")
        no_key = request()
        self.assertTrue(shared_website_request(shared))
        self.assertTrue(shared_website_request(bad_address))
        for given in (visitor, wrong_key, no_key):
            self.assertFalse(shared_website_request(given))
        with override_settings(FRONTEND_PROXY_KEY=""):
            self.assertFalse(shared_website_request(request(HTTP_X_FRONTEND_KEY="")))

    def test_each_counter_counts_only_its_own_requests(self):
        shared = request(HTTP_X_FRONTEND_KEY=KEY)
        visitor = request(HTTP_X_FRONTEND_KEY=KEY, HTTP_X_CLIENT_IP="198.51.100.7")
        for given in (shared, visitor):
            given.user = AnonymousUser()
        self.assertIsNone(throttling.AnonRateThrottle().get_cache_key(shared, None))
        self.assertIsNone(throttling.UserRateThrottle().get_cache_key(shared, None))
        self.assertIn("website", throttling.WebsiteRateThrottle().get_cache_key(shared, None))
        self.assertIsNone(throttling.WebsiteRateThrottle().get_cache_key(visitor, None))
        self.assertIn("198.51.100.7", throttling.AnonRateThrottle().get_cache_key(visitor, None))

    def test_the_website_scope_has_its_own_generous_rate(self):
        rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        self.assertIn("website", rates)
        number, per = rates["website"].split("/")
        anon_number, anon_per = rates["anon"].split("/")
        self.assertEqual(per, anon_per)
        self.assertGreaterEqual(int(number), 20 * int(anon_number))


class SharedWebsiteThrottleTests(APITestCase):
    """Обиколка през истински публичен адрес с включените броячи (на сървъра)."""

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        for patcher in (
            mock.patch.dict(
                DrfScopedRateThrottle.THROTTLE_RATES, {"anon": "2/min", "website": "5/min"}
            ),
            mock.patch.object(APIView, "throttle_classes", ALL_COUNTERS),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def get(self, **headers):
        return self.client.get(CITIES, HTTP_X_FORWARDED_FOR=WEBSITE, **headers).status_code

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_shared_requests_do_not_use_up_the_visitors_counter(self):
        trusted = {"HTTP_X_FRONTEND_KEY": KEY}
        # Повече от границата за един посетител (2) — общите заявки минават.
        self.assertEqual([self.get(**trusted) for _ in range(4)], [200] * 4)
        # Посетителят зад сайта има своя брояч, непокътнат от общите заявки.
        visitor = {**trusted, "HTTP_X_CLIENT_IP": "198.51.100.9"}
        self.assertEqual([self.get(**visitor) for _ in range(3)], [200, 200, 429])
        # Изчерпаният посетител не спира общите заявки за всички.
        self.assertEqual(self.get(**trusted), 200)
        # Общият брояч има своя (висока) граница.
        self.assertEqual(self.get(**trusted), 429)

    @override_settings(FRONTEND_PROXY_KEY=KEY)
    def test_without_the_key_nothing_changes(self):
        statuses = [self.get() for _ in range(3)]
        self.assertEqual(statuses, [200, 200, 429])
        wrong = [self.get(HTTP_X_FRONTEND_KEY="greshen") for _ in range(2)]
        self.assertEqual(wrong, [429, 429])
