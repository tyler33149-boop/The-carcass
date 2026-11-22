"""The home-screen icon: an orange gear on the factory's dark steel, drawn in pure Python."""

import math
import struct
import zlib
from functools import lru_cache

BG = (13, 15, 18)
STEEL = (30, 35, 43)
ORANGE = (255, 122, 26)


def _mix(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def _cov(d, aa):
    """Coverage of a signed distance (negative = inside) with an antialiased edge."""
    return max(0.0, min(1.0, 0.5 - d / aa))


@lru_cache(maxsize=8)
def factory_icon_png(size: int) -> bytes:
    c = size / 2
    aa = max(1.0, size / 256)
    teeth = 10
    r_body, r_tooth, r_hole = 0.30 * size, 0.38 * size, 0.12 * size
    plate = 0.44 * size  # steel disc behind the gear
    rows = bytearray()
    for y in range(size):
        rows.append(0)  # filter: none
        for x in range(size):
            dx, dy = x + 0.5 - c, y + 0.5 - c
            r = math.hypot(dx, dy)
            px = BG
            px = _mix(px, STEEL, _cov(r - plate, aa))
            # gear outline: body circle plus square-ish teeth
            ang = (math.atan2(dy, dx) / (2 * math.pi)) * teeth % 1.0
            edge = 0.5 - abs(ang - 0.5)  # 0 at tooth centre, 0.5 between teeth
            outer = r_tooth if edge > 0.22 else r_body
            gear = _cov(r - outer, aa) if r > r_body else 1.0
            gear *= 1 - _cov(r - r_hole, aa)  # punch the axle hole
            px = _mix(px, ORANGE, gear)
            rows += bytes(px)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
            + chunk(b"IEND", b""))
