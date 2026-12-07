# WGS84 lat/lon -> PUWG 1992 (EPSG:2180) easting/northing. Transverse Mercator on GRS80, lon0 = 19°, k0 = 0.9993.
import math

A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F); EP2 = E2 / (1 - E2)
K0, LON0, FE, FN = 0.9993, math.radians(19), 500000.0, -5300000.0

def _m(phi):
    e4, e6 = E2 * E2, E2 ** 3
    return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * math.sin(2 * phi)
                + (15 * e4 / 256 + 45 * e6 / 1024) * math.sin(4 * phi) - (35 * e6 / 3072) * math.sin(6 * phi))

def to2180(lat, lon):
    phi, lam = math.radians(lat), math.radians(lon)
    n = A / math.sqrt(1 - E2 * math.sin(phi) ** 2); t = math.tan(phi) ** 2; c = EP2 * math.cos(phi) ** 2
    a = math.cos(phi) * (lam - LON0)
    e = FE + K0 * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5 / 120)
    nn = FN + K0 * (_m(phi) + n * math.tan(phi) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6 / 720))
    return e, nn

if __name__ == '__main__':
    # self-check: on the central meridian easting is exactly FE; real alignment is checked against OSM footprints in tools/dsm.py
    e, n = to2180(54.0, 19.0)
    assert abs(e - FE) < 1e-6 and 680000 < n < 690000, (e, n)
    print('ok', round(e), round(n))
