"""Разстояния по картата — основата на локатора.

Работи с обикновени числа (ширина и дължина в градуси), затова върви еднакво
на местната база за проби и на PostgreSQL в Neon.
"""

from math import asin, cos, degrees, radians, sin, sqrt

EARTH_RADIUS_KM = 6371.0088


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Разстояние по права линия върху земното кълбо, в километри."""
    phi1, phi2 = radians(lat1), radians(lat2)
    d_phi = phi2 - phi1
    d_lambda = radians(lon2 - lon1)
    a = sin(d_phi / 2) ** 2 + cos(phi1) * cos(phi2) * sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * asin(min(1.0, sqrt(a)))


def bounding_box(lat: float, lon: float, radius_km: float) -> tuple[float, float, float, float]:
    """Правоъгълник (мин. ширина, макс. ширина, мин. дължина, макс. дължина),
    който със сигурност съдържа кръга с този радиус.

    Служи за бързо първо отсяване в базата; точното разстояние се смята после.
    Когато кръгът стига полюс или линията на датите, връща всички дължини.
    """
    angular = radius_km / EARTH_RADIUS_KM
    d_lat = degrees(angular)
    min_lat, max_lat = lat - d_lat, lat + d_lat
    if min_lat <= -90 or max_lat >= 90:
        return max(min_lat, -90.0), min(max_lat, 90.0), -180.0, 180.0

    ratio = sin(angular) / cos(radians(lat))
    if ratio >= 1:
        return min_lat, max_lat, -180.0, 180.0
    d_lon = degrees(asin(ratio))
    min_lon, max_lon = lon - d_lon, lon + d_lon
    if min_lon < -180 or max_lon > 180:
        return min_lat, max_lat, -180.0, 180.0
    return min_lat, max_lat, min_lon, max_lon
