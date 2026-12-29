"""Границата за вложени заявки, която пази по-старите версии на SQLite (sql_depth)."""

from django.db import connection
from django.test import SimpleTestCase, TestCase

from .sql_depth import MAX_NESTING, QueryTooDeep, nesting, refuse_too_deep


def nested(levels: int) -> str:
    """Заявка, вложена точно на толкова нива."""
    sql = "SELECT 1"
    for _ in range(levels - 1):
        sql = f"SELECT 1 WHERE 1 IN ({sql})"
    return sql


class NestingTests(SimpleTestCase):
    def test_a_plain_query_is_one_level(self):
        self.assertEqual(nesting("SELECT id FROM t WHERE id = ?"), 1)

    def test_each_query_inside_a_query_is_one_level_more(self):
        for levels in (1, 2, 5, 9):
            with self.subTest(levels=levels):
                self.assertEqual(nesting(nested(levels)), levels)

    def test_brackets_that_open_no_query_are_not_counted(self):
        sql = 'SELECT COUNT(*) FROM t WHERE (a = ? OR (b IN (?, ?) AND NOT (c = ?)))'
        self.assertEqual(nesting(sql), 1)

    def test_queries_side_by_side_are_not_added_up(self):
        sql = "SELECT 1 WHERE a IN (SELECT 1) AND EXISTS(SELECT 2) AND b IN (SELECT 3)"
        self.assertEqual(nesting(sql), 2)

    def test_space_and_small_letters_after_the_bracket_count_too(self):
        self.assertEqual(nesting("SELECT 1 WHERE a IN (\n  select 1 WHERE b IN ( SELECT 2))"), 3)

    def test_a_column_that_only_starts_like_the_word_is_not_a_query(self):
        self.assertEqual(nesting("SELECT 1 WHERE a IN (selected, other)"), 1)


class GuardTests(TestCase):
    def test_every_connection_of_the_tests_is_guarded(self):
        connection.ensure_connection()
        self.assertIn(refuse_too_deep, connection.execute_wrappers)

    def test_a_query_at_the_limit_goes_through(self):
        with connection.cursor() as cursor:
            cursor.execute(nested(MAX_NESTING))
            self.assertEqual(cursor.fetchall(), [(1,)])

    def test_a_deeper_query_is_stopped_before_the_database(self):
        with self.assertRaises(QueryTooDeep) as stopped, connection.cursor() as cursor:
            cursor.execute(nested(MAX_NESTING + 1))
        self.assertIn(str(MAX_NESTING + 1), str(stopped.exception))

    def test_the_limit_is_what_an_old_sqlite_still_takes(self):
        # Заявка със скоби и „или“ вътре е отказана от старите версии още на шест
        # нива (мерено на 3.27 до 3.45). По-висока граница иска ново измерване със
        # стара библиотека, не само промяна на числото.
        self.assertLessEqual(MAX_NESTING, 5)
