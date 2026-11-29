"""Centimetre-scale architecture for the alley. Return mesh buffers grouped by building and finish."""

from collections import defaultdict
from itertools import pairwise
from math import cos, pi, sin, sqrt

REPEAT_CM = {
    "Brick": 128,
    "Paving": 155,
    "Carving": 242,
    "Ochre": 293,
    "Verdigris": 257,
    "Coral": 281,
    "Iron": 153,
    "Timber": 137,
    "Slate": 146,
}


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def unit(a):
    length = sqrt(sum(x * x for x in a))
    return tuple(x / length for x in a)


class Street:
    def __init__(self):
        self.district = "Street"
        self.meshes = defaultdict(lambda: ([], [], [], []))

    def face(self, material, points, outward):
        normal = unit(cross(sub(points[1], points[0]), sub(points[2], points[0])))
        if sum(n * d for n, d in zip(normal, outward)) < 0:
            points = list(reversed(points))
            normal = tuple(-n for n in normal)
        vertices, normals, uvs, triangles = self.meshes[self.district, material]
        i = len(vertices)
        vertices.extend(points)
        normals.extend([normal] * len(points))
        tile = REPEAT_CM.get(material, 150)
        axis = max(range(3), key=lambda k: abs(normal[k]))
        for x, y, z in points:
            if axis == 2:
                u, v = y, -x
            elif axis == 1:
                u, v = (-x if normal[1] > 0 else x), -z
            else:
                u, v = (y if normal[0] > 0 else -y), -z
            uvs.append((u / tile, v / tile))
        # Unreal's front faces have clockwise winding.
        triangles.extend((i, i + k + 1, i + k) for k in range(1, len(points) - 1))

    def box(self, mat, x0, x1, y0, y1, z0, z1):
        x0, x1 = sorted((x0, x1))
        y0, y1 = sorted((y0, y1))
        z0, z1 = sorted((z0, z1))
        a, b, c, d = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]
        A, B, C, D = [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        for quad, out in [
            ((a, b, c, d), (0, 0, -1)),
            ((A, B, C, D), (0, 0, 1)),
            ((a, b, B, A), (0, -1, 0)),
            ((b, c, C, B), (1, 0, 0)),
            ((c, d, D, C), (0, 1, 0)),
            ((d, a, A, D), (-1, 0, 0)),
        ]:
            self.face(mat, quad, out)

    def rod(self, mat, start, end, radius, sides=6, end_radius=None):
        axis = unit(sub(end, start))
        helper = (0, 0, 1) if abs(axis[2]) < 0.9 else (1, 0, 0)
        a = unit(cross(axis, helper))
        b = cross(axis, a)
        rings = []
        for center, r in [
            (start, radius),
            (end, radius if end_radius is None else end_radius),
        ]:
            rings.append(
                [
                    tuple(
                        center[k]
                        + r
                        * (
                            a[k] * cos(i * 2 * pi / sides)
                            + b[k] * sin(i * 2 * pi / sides)
                        )
                        for k in range(3)
                    )
                    for i in range(sides)
                ]
            )
        for i in range(sides):
            j = (i + 1) % sides
            self.face(
                mat,
                (rings[0][i], rings[0][j], rings[1][j], rings[1][i]),
                sub(rings[0][i], start),
            )
        self.face(mat, rings[0], tuple(-v for v in axis))
        self.face(mat, rings[1], axis)

    def section(self, mat, x0, x1, yz):
        """A convex profile extruded along the street, used for voussoirs and awnings."""
        rings = [[(x, y, z) for y, z in yz] for x in (x0, x1)]
        self.face(mat, rings[0], (-1, 0, 0))
        self.face(mat, rings[1], (1, 0, 0))
        cy, cz = [sum(p[i] for p in yz) / len(yz) for i in (0, 1)]
        for i, (y, z) in enumerate(yz):
            j = (i + 1) % len(yz)
            self.face(
                mat,
                [rings[0][i], rings[1][i], rings[1][j], rings[0][j]],
                (0, (y + yz[j][0]) / 2 - cy, (z + yz[j][1]) / 2 - cz),
            )

    def facade(self, name, x0, x1, y, height, paint, bays, brick, balcony):
        self.district = name
        s = 1 if y < 0 else -1

        def box(mat, a, b, inset, front, bottom, top):
            self.box(mat, a, b, y + s * inset, y + s * front, bottom, top)

        def rod(mat, x, d, z, X, D, Z, r):
            self.rod(mat, (x, y + s * d, z), (X, y + s * D, Z), r)

        box(paint, x0, x1, -380, -26, -8, height)
        base = "Brick" if brick else paint
        floors = [(13, 230, base), (308, 484, paint)]
        if height > 735:
            floors.append((580, 738, paint))
        prev = -5
        for row, (bot, top, wall) in enumerate(floors):
            box(wall, x0, x1, -26, 0, prev, bot)
            last = x0
            for idx, cx in enumerate(bays):
                door = row == 0 and idx == (len(bays) - 1 if s == 1 else 0)
                w = 55 if door else 51
                sill = bot if door or row else 87
                box(wall, last, cx - w, -26, 0, bot, top)
                if sill > bot:
                    box(wall, cx - w, cx + w, -26, 0, bot, sill)
                # Carved reveals, stepped sill and lintel frame the recessed opening.
                for sign in (-1, 1):
                    a = cx + sign * (w + 5)
                    box("Carving", a - 5, a + 5, -5, 5, sill - 2, top + 7)
                box("Carving", cx - w - 11, cx + w + 11, -5, 9, top, top + 10)
                box("Carving", cx - w - 15, cx + w + 15, -3, 12, top + 10, top + 14)
                box("Carving", cx - w - 10, cx + w + 10, -12, 13, sill - 7, sill)
                if door:
                    box("Timber", cx - w, cx + w, -21, -15, sill, top)
                    for z in (sill + 19, sill + 87, top - 47):
                        box("Timber", cx - w + 3, cx + w - 3, -15, -10, z, z + 7)
                    for xx in (cx - w + 5, cx, cx + w - 5):
                        box("Timber", xx - 3, xx + 3, -15, -9, sill, top)
                    box("Brass", cx + 31, cx + 35, -11, -5, 103, 119)
                else:
                    box("Window", cx - w, cx + w, -24, -20, sill, top)
                    for xx in (cx - w + 2, cx, cx + w - 2):
                        box("Timber", xx - 2, xx + 2, -21, -11, sill, top)
                    for zz in (sill + 3, (sill + top) * 0.5, top - 5):
                        box("Timber", cx - w, cx + w, -21, -11, zz, zz + 4)
                    for sign in (-1, 1):
                        sx = cx + sign * (w + 30)
                        box("Iron", sx - 16, sx + 16, 1, 5, sill + 3, top - 2)
                        for zz in range(int(sill + 11), int(top - 5), 13):
                            box("Iron", sx - 14, sx + 14, 5, 9, zz, zz + 4)
                last = cx + w
            box(wall, last, x1, -26, 0, bot, top)
            prev = top
        box(paint, x0, x1, -26, 0, prev, height)
        for z, reach, thick in [
            (7, 5, 7),
            (253, 7, 7),
            (263, 4, 4),
            (height - 22, 9, 9),
            (height - 13, 15, 9),
            (height - 4, 21, 7),
        ]:
            box("Carving", x0 - 2, x1 + 2, -5, reach, z, z + thick)
        # Cut stones at the corners give the facades a human-scale rhythm.
        for z in range(28, int(height - 35), 34):
            length = 27 if (z - 28) // 34 % 2 else 44
            box("Carving", x0, x0 + length, -2, 4, z, z + 30)
        # Downpipes step over the string course, with raised collars.
        px = x1 - 18
        rod("Iron", px, 8, 12, px, 8, height - 10, 3.6)
        for zz in range(28, int(height - 12), 87):
            rod("Brass", px, 8, zz, px, 8, zz + 3, 4.8)
        if balcony:
            cx = bays[len(bays) // 2]
            l, r = cx - 92, cx + 92
            box("Carving", l - 5, r + 5, -4, 71, 293, 308)
            for xx in (l + 15, r - 15):
                rod("Iron", xx, 3, 239, xx, 64, 294, 4)
            for depth in (6, 66):
                rod("Iron", l, depth, 380, r, depth, 380, 2.8)
            for xx in (l, r):
                rod("Iron", xx, 3, 380, xx, 66, 380, 2.8)
            rod("Iron", l, 66, 322, r, 66, 322, 2)
            for xx in range(int(l), int(r + 1), 13):
                rod("Iron", xx, 66, 308, xx, 66, 380, 1.8)
            for i in range(6):
                cx = l + 18 + i * 29
                for k in range(4):
                    ang = k * pi / 2
                    rod(
                        "Iron",
                        cx + 11 * cos(ang),
                        66,
                        350 + 17 * sin(ang),
                        cx + 11 * cos(ang + pi / 2),
                        66,
                        350 + 17 * sin(ang + pi / 2),
                        1.2,
                    )

    def awning(self, x, y, side):
        self.district = "Market"
        for i in range(13):
            mat = "CanvasRed" if i % 2 else "CanvasLinen"
            xx = x + i * 15
            yz = [(y, 289), (y + side * 101, 264), (y + side * 101, 261), (y, 286)]
            self.section(mat, xx, xx + 15, yz)
            self.box(
                mat, xx, xx + 15, y + side * 100, y + side * 102, 249 + 3 * (i % 2), 264
            )
        for xx in (x + 2, x + 193):
            self.rod("Iron", (xx, y, 206), (xx, y + side * 100, 261), 2.2)

    def gate(self):
        self.district = "Loggia"
        x, radius, spring, outer = 1360, 175, 206, 203
        for s in (-1, 1):
            self.box("Ochre", x, x + 178, s * radius, s * 318, -4, 518)
            self.box("Carving", x - 8, x + 186, s * radius, s * 220, 0, 26)
            self.box(
                "Carving",
                x - 9,
                x + 185,
                s * (radius - 4),
                s * 221,
                spring - 12,
                spring,
            )
        # Stone ring and solid spandrels above a walkable elliptical-shadowed opening.
        segments = 19
        for i in range(segments):
            a, b = i * pi / segments, (i + 1) * pi / segments
            key = i == segments // 2
            r = outer + (9 if key else 0)

            def arc(angle, rad):
                return rad * cos(angle), spring + rad * sin(angle)

            self.section(
                "Carving",
                x - (12 if key else 7),
                x + 181,
                [
                    arc(a + 0.002, radius),
                    arc(b - 0.002, radius),
                    arc(b - 0.002, r),
                    arc(a + 0.002, r),
                ],
            )
            ya, za = arc(a, radius + 24)
            yb, zb = arc(b, radius + 24)
            self.section(
                "Coral", x, x + 178, [(ya, za), (yb, zb), (yb, 520), (ya, 520)]
            )
        for z, lip in [(434, 8), (448, 4), (515, 12)]:
            self.box("Carving", x - lip, x + 178 + lip, -297, 297, z, z + 9)
        for yy in range(-252, 253, 42):
            self.box("Carving", x + 2, x + 24, yy - 6, yy + 6, 525, 572)
        self.box("Carving", x - 3, x + 31, -296, 296, 570, 579)
        # Weathered enamel over the crown of the arch.
        self.box("Iron", x - 10, x - 2, -75, 75, 469, 504)

    def tower(self):
        self.district = "Belvedere"
        x, y = 3390, 253
        self.box("Ochre", x - 164, x + 170, y - 144, y + 144, -5, 706)
        for z, lip, h in [(415, 9, 15), (679, 7, 10), (699, 20, 14)]:
            self.box(
                "Carving",
                x - 164 - lip,
                x + 170 + lip,
                y - 144 - lip,
                y + 144 + lip,
                z,
                z + h,
            )
        for yy in (-85, 0, 85):
            self.box("Window", x - 166, x - 165, yy - 21, yy + 21, 491, 628)
            self.box("Carving", x - 172, x - 163, yy - 26, yy + 26, 625, 635)
        for xx in (x - 126, x + 126):
            for yy in (y - 105, y + 105):
                self.box("Carving", xx - 15, xx + 15, yy - 15, yy + 15, 711, 850)
        self.box("Carving", x - 150, x + 150, y - 134, y + 134, 849, 868)
        self.rod("Iron", (x, y, 868), (x, y, 956), 184, 8, 48)
        self.rod("Brass", (x, y, 956), (x, y, 998), 7, 8, 2)

    def waterfront(self):
        self.district = "Quayside"
        self.box("Paving", 2560, 3400, -920, 790, -18, 1)
        for i in range(6):
            self.box("Carving", 2570 + i * 32, 2950, -170, 184, 0, 9 + i * 9)
        self.box("Paving", 2762, 3310, -177, 188, 0, 54)
        for yy in (-192, 202):
            self.box("Coral", 2550, 2960, yy - 10, yy + 10, 0, 76)
            self.box("Carving", 2547, 2963, yy - 14, yy + 14, 76, 84)
        for x, y, w, h, mat in [
            (3060, -553, 510, 370, "Verdigris"),
            (3155, -81, 431, 555, "Ochre"),
            (3068, 299, 332, 392, "Coral"),
            (3280, 757, 584, 492, "Ochre"),
        ]:
            self.box(mat, x, x + 292, y - w / 2, y + w / 2, 0, h)
            for z in (248, h - 12, h):
                self.box(
                    "Carving", x - 10, x + 298, y - w / 2 - 4, y + w / 2 + 4, z, z + 8
                )
            for k in (-1, 0, 1):
                yy = y + k * w * 0.30
                for z, top in [(36, 205), (284, min(h - 28, 408))]:
                    self.box("Window", x - 2, x - 1, yy - 23, yy + 23, z, top)
                    self.box("Timber", x - 6, x - 2, yy - 2, yy + 2, z, top)
                    self.box(
                        "Timber",
                        x - 6,
                        x - 2,
                        yy - 23,
                        yy + 23,
                        (z + top) / 2,
                        (z + top) / 2 + 4,
                    )
                    for s in (-1, 1):
                        self.box("Iron", x - 5, x - 2, yy + s * 24, yy + s * 39, z, top)
                    self.box("Carving", x - 9, x - 2, yy - 27, yy + 27, z - 6, z)
                if h > 490:
                    self.box("Iron", x - 2, x - 1, yy - 11, yy + 11, h - 71, h - 38)
        # Parapet screens the horizon down the two side streets.
        self.box("Verdigris", 3398, 3430, -2700, 3000, 0, 167)
        self.box("Carving", 3392, 3436, -2700, 3000, 167, 181)

    def wares(self):
        self.district = "Chandler"

        def crate(x, y, z, w, d, h):
            self.box("Timber", x, x + w, y, y + d, z, z + h)
            for end in (x - 2, x + w):
                for zz in (z + 3, z + h - 6):
                    self.box("Timber", end - 2, end + 2, y - 2, y + d + 2, zz, zz + 5)
                self.rod(
                    "Timber", (end, y + 4, z + 6), (end, y + d - 4, z + h - 6), 3.3, 4
                )
            for yy in (y, y + d):
                for xx in (x + 3, x + w - 3):
                    self.box(
                        "Iron", xx - 2, xx + 2, yy - 1.2, yy + 1.2, z + 1, z + h - 1
                    )

        def cask(x, y, z, r, h):
            levels = [
                (0, 0.80),
                (0.12, 0.91),
                (0.47, 1),
                (0.64, 1),
                (0.92, 0.87),
                (1, 0.81),
            ]
            for (a, ra), (b, rb) in pairwise(levels):
                self.rod(
                    "Timber", (x, y, z + a * h), (x, y, z + b * h), ra * r, 14, rb * r
                )
            for t, rr in [(0.09, 0.90), (0.27, 0.96), (0.72, 0.99), (0.91, 0.89)]:
                self.rod(
                    "Iron", (x, y, z + h * t), (x, y, z + h * t + 3.4), r * rr + 1.2, 14
                )

        crate(221, 169, 1, 66, 49, 45)
        crate(238, 181, 46, 48, 39, 36)
        cask(321, 199, 1, 28, 86)
        cask(545, -180, 1, 25, 69)
        crate(598, -215, 10, 88, 48, 52)
        crate(612, -203, 62, 55, 35, 31)
        cask(1184, 197, 1, 30, 85)
        # Double-sided enamel blade hanging clear of the right-hand frontage.
        x = 309
        self.rod("Iron", (x, 251, 371), (x, 127, 371), 3.5)
        self.rod("Iron", (x, 248, 337), (x, 180, 370), 2.4)
        for yy in (137, 198):
            self.rod("Brass", (x, yy, 371), (x, yy, 350), 1.3)
        self.box("Brass", x - 3, x + 3, 126, 210, 301, 351)
        self.box("Iron", x - 4, x + 4, 129, 207, 304, 348)
        for yy in (133, 203):
            for zz in (308, 344):
                self.rod("Brass", (x - 4.8, yy, zz), (x - 3.8, yy, zz), 1.2)
        # Fan-shaped agaves in clay jars, at thresholds rather than on the walking line.
        for x, y, z, r in [
            (175, -209, 10, 21),
            (754, 208, 2, 23),
            (1738, -208, 10, 17),
        ]:
            for a, b, ra, rb in [
                (0, 0.23, 0.65, 0.93),
                (0.23, 0.69, 0.93, 1),
                (0.69, 0.95, 1, 0.78),
                (0.95, 1, 0.78, 0.84),
            ]:
                self.rod(
                    "Clay", (x, y, z + 48 * a), (x, y, z + 48 * b), r * ra, 12, r * rb
                )
            for k in range(15):
                angle = k * 2.40
                dx, dy = cos(angle), sin(angle)
                length = 21 + (k % 5) * 4
                tip = (x + dx * length, y + dy * length, z + 63 + (k % 4) * 9)
                base = (x + dx * 3, y + dy * 3, z + 41)
                center = (x + dx * length * 0.48, y + dy * length * 0.48, z + 62)
                for sign in (-1, 1):
                    edge = (
                        center[0] - dy * sign * 4,
                        center[1] + dx * sign * 4,
                        center[2] - 3,
                    )
                    self.face("Agave", (base, edge, center), (0, 0, 1))
                    self.face("Agave", (center, edge, tip), (0, 0, 1))

    def dress(self):
        self.district = "Fittings"
        for x, y, s in [(224, -235, 1), (810, 237, -1), (1650, -251, 1)]:
            self.rod("Iron", (x, y, 341), (x, y + s * 70, 341), 3)
            self.rod("Iron", (x, y, 315), (x, y + s * 49, 341), 2)
            self.rod("Iron", (x, y + s * 64, 342), (x, y + s * 64, 310), 1.7)
            self.rod("Iron", (x, y + s * 64, 310), (x, y + s * 64, 300), 3, 4, 14)
            self.rod("LampGlass", (x, y + s * 64, 275), (x, y + s * 64, 300), 8, 4, 12)
            self.rod("Iron", (x, y + s * 64, 269), (x, y + s * 64, 275), 3, 4, 9)
            for dx, dy in ((0, -1), (0, 1), (1, 0), (-1, 0)):
                self.rod(
                    "Iron",
                    (x + dx * 8, y + s * 64 + dy * 8, 275),
                    (x + dx * 12, y + s * 64 + dy * 12, 301),
                    1,
                )
        # Utility drops between opposing upper storeys.
        for x0, x1, z0, z1, sag in [
            (160, 479, 654, 609, 75),
            (188, 505, 661, 608, 86),
            (738, 642, 547, 631, 92),
            (1600, 1850, 624, 680, 89),
        ]:
            points = [
                (
                    x0 + (x1 - x0) * t,
                    -260 + 530 * t,
                    z0 + (z1 - z0) * t - 4 * sag * t * (1 - t),
                )
                for t in (k / 14 for k in range(15))
            ]
            for start, end in pairwise(points):
                self.rod("Iron", start, end, 1.25, 5)


def build_street():
    g = Street()
    g.box("Paving", -820, 3500, -432, 440, -27, 0)
    for side in (-1, 1):
        g.box("Slate", -790, 2770, side * 181, side * 211, -2, 1.2)
        g.box("Carving", -790, 2770, side * 211, side * 327, -2, 10)
    for x in (104, 936, 1880):
        g.box("Iron", x - 23, x + 23, -205, -184, 1.3, 2.5)
        for xx in range(x - 18, x + 20, 6):
            g.box("Window", xx, xx + 2, -202, -187, 2.5, 2.9)
    for args in [
        (
            "WestMasons",
            -630,
            330,
            -235,
            758,
            "Ochre",
            [-468, -235, 38, 243],
            True,
            True,
        ),
        ("WestMarket", 330, 994, -250, 603, "Verdigris", [444, 655, 874], False, True),
        ("WestArcade", 994, 1582, -240, 811, "Ochre", [1103, 1303, 1480], True, False),
        (
            "WestCourt",
            1582,
            2490,
            -251,
            632,
            "Coral",
            [1704, 1932, 2164, 2384],
            False,
            True,
        ),
        (
            "EastCustoms",
            -642,
            538,
            251,
            675,
            "Coral",
            [-512, -249, 7, 273, 460],
            False,
            True,
        ),
        ("EastChandlery", 538, 1112, 237, 813, "Ochre", [647, 830, 1013], True, True),
        (
            "EastLodging",
            1112,
            1774,
            253,
            662,
            "Verdigris",
            [1226, 1440, 1650],
            False,
            False,
        ),
        (
            "EastCourt",
            1774,
            2685,
            279,
            759,
            "Ochre",
            [1912, 2133, 2351, 2570],
            True,
            True,
        ),
    ]:
        g.facade(*args)
    g.awning(539, -250, 1)
    g.awning(1890, 279, -1)
    g.gate()
    g.tower()
    g.waterfront()
    g.wares()
    g.dress()
    return g.meshes
