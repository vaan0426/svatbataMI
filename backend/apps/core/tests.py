from django.test import SimpleTestCase, TestCase

from .geo import bounding_box, distance_km

SOFIA = (42.6977, 23.3219)
PLOVDIV = (42.1354, 24.7453)


class GeoTests(SimpleTestCase):
    def test_distance_sofia_plovdiv(self):
        self.assertAlmostEqual(distance_km(*SOFIA, *PLOVDIV), 133, delta=3)

    def test_distance_to_same_point_is_zero(self):
        self.assertEqual(distance_km(*SOFIA, *SOFIA), 0)

    def test_box_contains_points_inside_radius(self):
        min_lat, max_lat, min_lon, max_lon = bounding_box(*SOFIA, 150)
        self.assertTrue(min_lat <= PLOVDIV[0] <= max_lat)
        self.assertTrue(min_lon <= PLOVDIV[1] <= max_lon)

    def test_box_excludes_far_points(self):
        min_lat, max_lat, min_lon, max_lon = bounding_box(*SOFIA, 20)
        inside = min_lat <= PLOVDIV[0] <= max_lat and min_lon <= PLOVDIV[1] <= max_lon
        self.assertFalse(inside)

    def test_box_near_pole_and_date_line_takes_all_longitudes(self):
        self.assertEqual(bounding_box(89.9, 10, 50)[2:], (-180.0, 180.0))
        self.assertEqual(bounding_box(0, 179.9, 50)[2:], (-180.0, 180.0))


class HealthTests(TestCase):
    def test_healthz_answers_for_any_host(self):
        response = self.client.get("/healthz", HTTP_HOST="internal.invalid")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"ok")

    def test_root_names_the_service(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["name"], "svatbataMI")
