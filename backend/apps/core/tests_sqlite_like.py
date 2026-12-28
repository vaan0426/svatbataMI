"""Сравняването без оглед на главни и малки букви в малката база (sqlite_like)."""

from unittest import skipUnless

from django.db import connection
from django.test import SimpleTestCase, TestCase

from .sqlite_like import unicode_like


class UnicodeLikeTests(SimpleTestCase):
    def test_bulgarian_letters_match_whatever_their_case(self):
        self.assertEqual(unicode_like("%ресторант%", "Примерен РЕСТОРАНТ „Липите“"), 1)
        self.assertEqual(unicode_like("%РЕСТОРАНТ%", "примерен ресторант"), 1)
        self.assertEqual(unicode_like("ресторант%", "Ресторант Тракия"), 1)
        self.assertEqual(unicode_like("%тракия", "Ресторант ТРАКИЯ"), 1)

    def test_latin_letters_still_match_whatever_their_case(self):
        self.assertEqual(unicode_like("%dj иван%", "DJ Иван"), 1)

    def test_other_text_does_not_match(self):
        self.assertEqual(unicode_like("%море%", "Ресторант Тракия"), 0)
        # Без „%“ се сравнява цялата стойност, не част от нея.
        self.assertEqual(unicode_like("ресторант", "Ресторант Тракия"), 0)
        self.assertEqual(unicode_like("ресторант тракия", "Ресторант Тракия"), 1)

    def test_percent_is_anything_and_underscore_is_one_sign(self):
        self.assertEqual(unicode_like("р%т", "Ресторант"), 1)
        self.assertEqual(unicode_like("%", ""), 1)
        self.assertEqual(unicode_like("зал_", "Зала"), 1)
        self.assertEqual(unicode_like("зал_", "Зал"), 0)
        self.assertEqual(unicode_like("зал_", "Залата"), 0)

    def test_escaped_signs_are_taken_as_written(self):
        self.assertEqual(unicode_like("%100\\%%", "Зала 100% любов", "\\"), 1)
        self.assertEqual(unicode_like("%100\\%%", "Зала 1000 рози", "\\"), 0)
        self.assertEqual(unicode_like("%a\\_b%", "x a_b y", "\\"), 1)
        self.assertEqual(unicode_like("%a\\_b%", "x aXb y", "\\"), 0)
        self.assertEqual(unicode_like("%\\\\%", "път\\име", "\\"), 1)
        # Без знак за буквално четене обратната черта е обикновен знак.
        self.assertEqual(unicode_like("a\\%", "a\\bc"), 1)

    def test_signs_with_a_meaning_in_a_regex_are_plain_text(self):
        self.assertEqual(unicode_like("%(.*)%", "Зала (.*) любов"), 1)
        self.assertEqual(unicode_like("%(.*)%", "Зала любов"), 0)
        self.assertEqual(unicode_like("%[а-я]+%", "ресторант"), 0)
        self.assertEqual(unicode_like("%а.б%", "аxб"), 0)

    def test_text_on_several_lines_is_matched_whole(self):
        self.assertEqual(unicode_like("%втори%", "първи ред\nВтори ред"), 1)

    def test_empty_value_gives_empty_answer(self):
        self.assertIsNone(unicode_like(None, "Ресторант"))
        self.assertIsNone(unicode_like("%ресторант%", None))

    def test_numbers_and_bytes_are_compared_as_text(self):
        self.assertEqual(unicode_like("12%", 123), 1)
        self.assertEqual(unicode_like("%зала%", "Голяма Зала".encode()), 1)


@skipUnless(connection.vendor == "sqlite", "Само за малката база (SQLite).")
class SqliteLikeTests(TestCase):
    """Самата база ползва нашето сравняване — и с „ESCAPE“, както го пише Django."""

    def ask(self, sql, params=()):
        with connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()[0]

    def test_like_ignores_case_for_bulgarian_letters(self):
        self.assertEqual(self.ask("SELECT %s LIKE %s", ["Ресторант Тракия", "%ресторант%"]), 1)
        self.assertEqual(self.ask("SELECT %s LIKE %s", ["Ресторант Тракия", "%море%"]), 0)

    def test_like_with_escape(self):
        sql = "SELECT %s LIKE %s ESCAPE '\\'"
        self.assertEqual(self.ask(sql, ["Зала 100% любов", "%100\\%%"]), 1)
        self.assertEqual(self.ask(sql, ["Зала 1000 рози", "%100\\%%"]), 0)

    def test_like_with_an_empty_value(self):
        self.assertIsNone(self.ask("SELECT NULL LIKE %s", ["%а%"]))
