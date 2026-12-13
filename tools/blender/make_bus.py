"""Build the game's Dhaka city bus (our own model): game/assets/vehicles/bus.glb and bus_cabin.glb.

A 10.6 m front-engined local bus as it runs in Dhaka: a boxy body with a crowned roof, two open doorways on the left
(kerb) side, sliding windows with bars, a raked split windscreen under a route board, big "rabbit ear" mirrors, a ladder
up the back, painted stripes, and a little dirt along the bottom. Everything is built from code, no source model.

bus.glb (the vehicle contract, models.js loadVehicleGLB): Paint (the body panels: each bus takes its own colour), Trim,
Glass (see-through when driven), Head and Tail lamps; scene extras dhaka_vehicle: wheels, lamps, plates, bounds, and
`signs` (planes the game draws with its Bangla route boards and company name, models.js).
bus_cabin.glb (models.js loadCabinGLB, like the sedan's): mesh Cabin (floor and door steps, inner walls, ceiling with
tube lights and fans, the driver's seat and dashboard, the engine hump, 2 + 2 rows of seats with a back bench, grab
rails and poles, a fringe of tassels over the windscreen) and mesh Wheel (the big, nearly flat steering wheel, its
node at the hub turning about its local x); scene extras dhaka_cabin: where the lit dials go.
The game's seats (main.js SEATS.bus) and first-person eye are taken from the same numbers (see SEATS below).

Axes: points are written in three.js axes (+x forward, y up, z to the right = the driver's side) and stored in
Blender's (x, -z, y); the glTF export with +Y up turns them back.

  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --python tools\\blender\\make_bus.py
"""
import bpy, os, sys, json, math
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _meshkit import Part  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'game', 'assets', 'vehicles', 'bus.glb')
OUT_CABIN = os.path.join(ROOT, 'game', 'assets', 'vehicles', 'bus_cabin.glb')

# ---------------------------------------------------------------- measurements (three.js axes, metres)
X0, X1, HW = -5.3, 5.3, 1.25                 # length -5.3..5.3, half width
YB, YS, YW, YR, YC = 0.42, 1.55, 2.45, 2.95, 3.08   # body bottom, window sill, window top, roof edge, roof crown
FL = 0.95                                    # floor (top)
WR, WY = 0.5, 0.5                            # wheel radius and centre height
AXLES = (3.4, -3.2)                          # front and rear axle x; wheels at z = +/-1.12
ARCH = 0.62                                  # wheel arch radius
DOORS = ((4.3, 5.1), (-1.6, -0.7))           # doorways on the left side (z = -HW): x from, to
WS_X0, WS_X1, WS_Y0, WS_Y1 = 5.3, 5.2, 1.45, 2.5   # windscreen: bottom edge at x 5.3, top edge at x 5.2
# seats: (x, z) of each cushion centre; cushion top 1.40 m (driver 1.45); the game sits a character 0.51 m lower
ROWS = (3.55, 2.83, 2.11, 1.39, 0.67, -0.05, -0.77, -1.49, -2.21, -2.93, -3.65, -4.37)
PAIRS = (-0.93, -0.47, 0.47, 0.93)
BENCH_X, BENCH = -4.95, (-0.95, -0.48, 0.0, 0.48, 0.95)
DRIVER = (4.45, 0.68)
HUB = Vector((4.82, 1.62, 0.68))             # steering wheel hub

# sRGB colours
WHITE, CREAM, GREY, DGREY, BLACK = (0.97, 0.96, 0.94), (0.93, 0.9, 0.82), (0.62, 0.63, 0.64), (0.25, 0.26, 0.27), (0.06, 0.06, 0.07)
CHROME, RUBBER, GLASS = (0.8, 0.82, 0.84), (0.1, 0.1, 0.1), (0.16, 0.21, 0.25)
RED, YELLOW, GREEN, BLUE, ORANGE, PINK, TEAL = (0.82, 0.12, 0.14), (0.98, 0.8, 0.1), (0.1, 0.58, 0.25), (0.13, 0.36, 0.78), (0.98, 0.5, 0.1), (0.95, 0.35, 0.6), (0.1, 0.62, 0.6)
SEAT, SEAT2, COVER, FLOOR, WALL, CEIL = (0.12, 0.3, 0.62), (0.1, 0.24, 0.5), (0.92, 0.9, 0.86), (0.2, 0.22, 0.22), (0.72, 0.82, 0.8), (0.95, 0.93, 0.86)
HEADLAMP, TAILLAMP = (0.92, 0.93, 0.9), (0.6, 0.05, 0.05)


def log(*a):
    print('[bus]', *a, flush=True)


def h(*k):                                     # a repeatable "random" number in [0, 1) from a few numbers
    v = math.sin(sum(x * (12.9898 + 7.233 * i) for i, x in enumerate(k))) * 43758.5453
    return v - math.floor(v)


def bottom(x):                                 # the body's lower edge: straight, except over the wheel arches
    y = YB
    for xc in AXLES:
        if abs(x - xc) < ARCH:
            y = max(y, WY + math.sqrt(ARCH ** 2 - (x - xc) ** 2))
    return y


def spans(a, b, holes):                        # [a, b] minus the hole intervals
    out, s = [], a
    for h0, h1 in sorted(holes):
        if h1 <= s or h0 >= b:
            continue
        if h0 > s:
            out.append((s, h0))
        s = max(s, h1)
    if s < b:
        out.append((s, b))
    return out


def dirt(x, y, z):                             # paint colour (white = the bus's own colour): grime low down, a few dull panels
    g = 1.0 - 0.28 * max(0.0, (0.9 - y) / 0.5) - (0.08 if h(round(x * 2), round(y * 3), z) > 0.8 else 0.0)
    return (g, g, g)


# ================================================================ the body
def build_body():
    paint, trim, glass, head, tail = (Part(n, three=True) for n in ('Paint', 'Trim', 'Glass', 'Head', 'Tail'))
    xa, xb = X0, WS_X0
    # ---- sides: lower panels (around the arches and doorways), stripes, the window band, the band under the roof
    for side in (1, -1):                       # +1 right (driver's side), -1 left (doors)
        z = side * HW
        holes = list(DOORS) if side < 0 else []
        for s0, s1 in spans(xa, xb, holes):
            n = max(2, int((s1 - s0) / 0.12))
            paint.surface(lambda s, t, s0=s0, s1=s1: (s0 + (s1 - s0) * s, bottom(s0 + (s1 - s0) * s) + (YS - bottom(s0 + (s1 - s0) * s)) * t, z), n, 4,
                          lambda s, t, s0=s0, s1=s1: dirt(s0 + (s1 - s0) * s, YB + t, z), smooth=False, flip=side < 0)
            # painted stripes: yellow, red and green bands with a swoosh
            def stripe(s, t, s0=s0, s1=s1):
                x = s0 + (s1 - s0) * s
                k = t + 0.25 * math.sin(x * 0.55)
                return YELLOW if k < 0.33 else RED if k < 0.66 else GREEN
            zz = z + side * 0.005
            trim.surface(lambda s, t, s0=s0, s1=s1: (s0 + (s1 - s0) * s, 1.16 + 0.26 * t, zz), max(2, int((s1 - s0) / 0.2)), 3, stripe, smooth=False, flip=side < 0)
            trim.box((s0, YS - 0.03, z - 0.03), (s1, YS + 0.02, z + 0.03), CHROME)          # sill rail
        # window band: pillars (paint), glass bays (double-sided), bars outside
        bays, x = [], -5.08
        while x < 4.2:
            bays.append((x, min(x + 0.98, 4.22))); x += 1.1
        bays.append((4.32, 5.16) if side > 0 else None)              # the driver's window (right side only)
        bays = [b for b in bays if b and not (side < 0 and any(b[0] < d1 and b[1] > d0 for d0, d1 in DOORS))]
        for b0, b1 in bays:                                           # glass seen from both sides: a pane facing +z, one facing -z
            q = [(b0, YS + 0.03, z), (b1, YS + 0.03, z), (b1, YW - 0.03, z), (b0, YW - 0.03, z)]
            glass.face([(x, y, zz + 0.002) for x, y, zz in q], GLASS)
            glass.face([(x, y, zz - 0.002) for x, y, zz in q[::-1]], GLASS)
            for yb in (1.8, 2.05):
                trim.tube((b0 + 0.02, yb, z + side * 0.035), (b1 - 0.02, yb, z + side * 0.035), 0.011, CHROME, seg=5)
        # pillars between the bays (and the ends), skipping the doorways
        solid = spans(X0, WS_X1, [(b0, b1) for b0, b1 in bays] + (list(DOORS) if side < 0 else []))
        for p0, p1 in solid:
            if p1 - p0 > 0.005:
                paint.box((p0, YS, z - 0.04), (p1, YW, z + 0.04), WHITE)
        # band under the roof (over the doorways too)
        paint.surface(lambda s, t: (X0 + (WS_X1 - X0) * s, YW + (YR - YW) * t, z), 30, 1, lambda s, t: WHITE, smooth=False, flip=side < 0)
        trim.box((X0, YW - 0.02, z - 0.03), (WS_X1, YW + 0.02, z + 0.03), CHROME)
        # door frames and handrails (left side)
        if side < 0:
            for d0, d1 in DOORS:
                for xx in (d0, d1):
                    trim.box((xx - 0.04, YB, z - 0.05), (xx + 0.04, YW, z + 0.05), RUBBER)
                    trim.tube((xx + (0.1 if xx == d0 else -0.1), 0.7, z + 0.08), (xx + (0.1 if xx == d0 else -0.1), 2.2, z + 0.08), 0.018, CHROME)
                trim.box((d0, YW - 0.06, z - 0.05), (d1, YW, z + 0.05), RUBBER)
        # wheel arch liners (black), so the arches are not see-through
        for xc in AXLES:
            for rr, fl in ((ARCH, side > 0), (ARCH + 0.004, side < 0)):   # both faces, 4 mm apart
                trim.surface(lambda s, t, xc=xc, rr=rr: (xc + rr * math.cos(math.pi * s), WY + rr * math.sin(math.pi * s), z - side * 0.38 * t), 10, 1, lambda s, t: BLACK, smooth=True, flip=fl)
    # ---- roof (crowned), hatches, gutters
    trim.surface(lambda s, t: (X0 + (WS_X1 - X0) * s, YR + (YC - YR) * math.sin(math.pi * t), -HW + 2 * HW * t), 12, 10, lambda s, t: (0.86, 0.86, 0.84), smooth=True, flip=True)
    for xh in (2.2, -1.8):
        trim.box((xh - 0.45, YC - 0.02, -0.4), (xh + 0.45, YC + 0.1, 0.4), GREY)
    # ---- front: lower panel, grille, lamps, bumper, windscreen, header with the route board, mirrors, wipers
    paint.face([(X1, YB, HW), (X1, YB, -HW), (X1, WS_Y0, -HW), (X1, WS_Y0, HW)], WHITE)
    trim.panel((X1 + 0.004, 0.72, -0.55), (0, 0, 1.1), (0, 0.46, 0), 1, 9, lambda s, t: DGREY if int(t * 9) % 2 else BLACK)
    trim.box((X1, 0.42, -1.22), (X1 + 0.16, 0.66, 1.22), DGREY)                                   # bumper
    for zs in (1, -1):
        head.disc((X1 + 0.01, 0.92, zs * 0.86), (1, 0, 0), 0.12, HEADLAMP, seg=14)
        head.disc((X1 + 0.01, 0.92, zs * 0.6), (1, 0, 0), 0.09, HEADLAMP, seg=12)
        trim.box((X1, 0.86, zs * 1.04), (X1 + 0.02, 0.98, zs * 1.18), ORANGE)                     # indicators
        trim.box((X1 - 0.05, WS_Y0, zs * HW - 0.07), (X1 + 0.02, YR, zs * HW + 0.02 * zs), BLACK)  # corner pillars
    for zs in ((-HW + 0.06, -0.04), (0.04, HW - 0.06)):                                          # the split windscreen
        z0, z1 = zs
        for o in (0.0, -0.02):
            q = [(WS_X0 + o, WS_Y0, z1), (WS_X0 + o, WS_Y0, z0), (WS_X1 + o, WS_Y1, z0), (WS_X1 + o, WS_Y1, z1)]
            glass.face(q if o == 0 else q[::-1], GLASS)
    trim.box((WS_X1 - 0.03, WS_Y0, -0.04), (WS_X0 + 0.02, WS_Y1, 0.04), BLACK)                    # centre pillar
    trim.box((WS_X1 - 0.03, WS_Y0 - 0.04, -HW), (WS_X0 + 0.03, WS_Y0 + 0.02, HW), BLACK)          # lower frame
    paint.face([(WS_X1, WS_Y1, HW), (WS_X1, WS_Y1, -HW), (WS_X1, YR, -HW), (WS_X1, YR, HW)], WHITE)  # header (route board)
    # the raked strip between windscreen and the sides (both sides), closing the corner
    for zs in (1, -1):
        q = [(WS_X0, WS_Y0, zs * HW), (WS_X1, WS_Y0, zs * HW), (WS_X1, WS_Y1, zs * HW)]
        paint.face(q if zs > 0 else q[::-1], WHITE)
    for zs in (1, -1):                                                                          # rabbit-ear mirrors
        trim.poly([(5.22, 2.7, zs * 1.2), (5.5, 2.75, zs * 1.42), (5.62, 2.35, zs * 1.48)], 0.018, BLACK)
        trim.box((5.56, 1.92, zs * 1.48 - 0.12), (5.66, 2.36, zs * 1.48 + 0.12), BLACK)
        trim.box((5.555, 1.95, zs * 1.48 - 0.1), (5.56, 2.33, zs * 1.48 + 0.1), (0.55, 0.62, 0.68))
    for zw in (-0.6, 0.6):                                                                      # wipers
        trim.tube((WS_X0 + 0.02, WS_Y0 + 0.05, zw), (WS_X0 - 0.05, WS_Y0 + 0.6, zw + 0.25), 0.012, BLACK, seg=4)
    # ---- rear: panel around the back window, window, lamps, bumper, ladder
    rb = [(X0, YB, -HW, X0, YR, -1.0), (X0, YB, 1.0, X0, YR, HW), (X0, YB, -1.0, X0, 1.7, 1.0), (X0, 2.4, -1.0, X0, YR, 1.0)]
    for x0_, y0, z0, x1_, y1, z1 in rb:
        paint.face([(X0, y0, z0), (X0, y0, z1), (X0, y1, z1), (X0, y1, z0)], WHITE)
    for o in (0.0, 0.02):
        q = [(X0 + o, 1.7, -1.0), (X0 + o, 1.7, 1.0), (X0 + o, 2.4, 1.0), (X0 + o, 2.4, -1.0)]
        glass.face(q if o == 0 else q[::-1], GLASS)
    trim.box((X0 - 0.15, 0.42, -1.22), (X0, 0.64, 1.22), DGREY)
    for zs in (1, -1):
        tail.box((X0 - 0.02, 0.76, zs * 0.92 - 0.12), (X0, 1.16, zs * 0.92 + 0.12), TAILLAMP)
        trim.box((X0 - 0.05, YB, zs * HW - 0.07 * zs), (X0 + 0.02, YR, zs * HW), BLACK)
    for zl in (0.62, 0.92):
        trim.tube((X0 - 0.12, 0.7, zl), (X0 - 0.12, YR + 0.05, zl), 0.016, DGREY)
        trim.tube((X0 - 0.12, YR + 0.05, zl), (X0 + 0.15, YC, zl), 0.016, DGREY)
    for k in range(8):
        y = 0.9 + 0.27 * k
        trim.tube((X0 - 0.12, y, 0.62), (X0 - 0.12, y, 0.92), 0.012, DGREY, seg=4)
    # underside (dark), so the body is closed from below
    trim.face([(X0, YB, -HW), (X0, YB, HW), (X1, YB, HW), (X1, YB, -HW)], BLACK)
    obs = [p.finish() for p in (paint, trim, glass, head, tail)]
    return obs


# ================================================================ the cabin
def seat(c, x, z, w=0.44, top=1.40):
    c.box((x - 0.22, top - 0.1, z - w / 2), (x + 0.22, top, z + w / 2), SEAT)                 # cushion
    c.box((x - 0.29, top - 0.05, z - w / 2), (x - 0.2, top + 0.58, z + w / 2), SEAT2)          # backrest
    c.box((x - 0.3, top + 0.42, z - w / 2 + 0.03), (x - 0.19, top + 0.6, z + w / 2 - 0.03), COVER)  # head cloth
    for zz in (z - w / 2 + 0.05, z + w / 2 - 0.05):
        c.tube((x + 0.12, FL, zz), (x + 0.12, top - 0.1, zz), 0.016, DGREY, seg=4)


def build_cabin():
    c, wheel = Part('Cabin', three=True), Part('Wheel', three=True)
    # floor (dark, ribbed) with step wells at the doorways
    cuts = [(d0, d1) for d0, d1 in DOORS]
    for s0, s1 in spans(X0 + 0.05, 5.15, cuts):
        c.box((s0, 0.8, -HW + 0.04), (s1, FL, HW - 0.04), FLOOR)
    for d0, d1 in DOORS:
        c.box((d0, 0.8, -0.55), (d1, FL, HW - 0.04), FLOOR)
        c.box((d0, YB, -HW + 0.04), (d1, 0.62, -0.9), DGREY)                                   # first step
        c.box((d0, YB, -0.9), (d1, 0.8, -0.55), DGREY)                                         # second step
        c.box((d0, 0.62, -HW + 0.04), (d1, 0.64, -1.1), YELLOW)                                # step edge
    for x in [X0 + 0.3 + 0.6 * k for k in range(17)]:
        if not any(d0 - 0.1 < x < d1 + 0.1 for d0, d1 in DOORS):
            c.box((x, FL, -0.22), (x + 0.03, FL + 0.005, 0.22), (0.3, 0.32, 0.3))            # ribs in the aisle
    # inner walls below the windows and under the roof, the ceiling with tube lights, the back wall
    for side in (1, -1):
        z = side * (HW - 0.03)
        for s0, s1 in spans(X0 + 0.05, 5.15, list(DOORS) if side < 0 else []):
            c.surface(lambda s, t, s0=s0, s1=s1: (s0 + (s1 - s0) * s, FL + (YS - FL) * t, z), max(1, int((s1 - s0) / 0.8)), 1, lambda s, t: WALL, smooth=False, flip=side > 0)
            c.box((s0, YS - 0.02, z - side * 0.1), (s1, YS + 0.03, z), GREY)                  # window ledge
        c.surface(lambda s, t: (X0 + 0.05 + (5.15 - X0 - 0.05) * s, YW + (2.86 - YW) * t, z), 20, 1, lambda s, t: CEIL, smooth=False, flip=side > 0)
        for xc in AXLES:                                                                       # wheel arch humps
            z0, z1 = (HW - 0.42, HW - 0.03) if side > 0 else (-HW + 0.03, -HW + 0.42)
            c.box((xc - ARCH, FL, z0), (xc + ARCH, 1.18, z1), DGREY)
    c.box((X0 + 0.02, 2.86, -HW), (5.2, 2.92, HW), CEIL)                                       # ceiling
    for x in (-4.2, -2.4, -0.6, 1.2, 3.0):
        for zz in (-0.62, 0.62):
            c.box((x - 0.6, 2.82, zz - 0.04), (x + 0.6, 2.86, zz + 0.04), (1.0, 1.0, 0.97))    # tube lights
    for x0_, y0, y1, z0, z1 in ((X0 + 0.03, FL, 1.7, -HW, HW), (X0 + 0.03, 2.4, 2.9, -HW, HW), (X0 + 0.03, 1.7, 2.4, -HW, -1.0), (X0 + 0.03, 1.7, 2.4, 1.0, HW)):
        c.box((X0 + 0.01, y0, z0), (X0 + 0.04, y1, z1), WALL)
    # ceiling fans
    for x in (2.6, -0.4, -3.4):
        c.disc((x, 2.78, 0), (0, 1, 0), 0.09, DGREY, seg=10, thick=0.08)
        c.tube((x, 2.82, 0), (x, 2.86, 0), 0.02, DGREY, seg=5)
        for k in range(3):
            a = k * 2 * math.pi / 3
            p = Vector((x, 2.76, 0)); d = Vector((math.cos(a), 0, math.sin(a)))
            n = Vector((-d.z, 0, d.x))                                                          # blade: a flat quad, both faces
            blade = [p + d * 0.08 + n * 0.05, p + d * 0.5 + n * 0.06, p + d * 0.5 - n * 0.06, p + d * 0.08 - n * 0.05]
            c.face([tuple(v) for v in blade], (0.85, 0.85, 0.82))
            c.face([tuple(v - Vector((0, 0.003, 0))) for v in reversed(blade)], (0.85, 0.85, 0.82))
    # passenger seats: 2 + 2 rows (no left pair beside the rear doorway), a bench across the back
    for x in ROWS:
        for z in PAIRS:
            if z < 0 and any(d0 - 0.25 < x < d1 + 0.25 for d0, d1 in DOORS):
                continue
            seat(c, x, z)
    for z in BENCH:
        seat(c, BENCH_X, z, w=0.46)
    # grab rails along the ceiling, poles by the aisle and at the doors
    for zz in (-0.42, 0.42):
        c.tube((-5.0, 2.5, zz), (4.0, 2.5, zz), 0.017, CHROME, seg=6)
        for x in (-5.0, 4.0):
            c.tube((x, 2.5, zz), (x, 2.86, zz), 0.012, CHROME, seg=5)
    for x in (3.2, 1.75, 0.3, -2.57, -4.0):
        for zz in (-0.26, 0.26):
            c.tube((x, FL, zz), (x, 2.5, zz * 1.6), 0.018, YELLOW, seg=6)
    for d0, d1 in DOORS:
        c.tube((d0 + 0.12, FL, -0.6), (d0 + 0.12, 2.5, -0.6), 0.02, YELLOW, seg=6)
    # driver: raised seat, partition rail, dashboard and binnacle, column, gear lever on the engine hump
    dx, dz = DRIVER
    c.box((dx - 0.25, FL, dz - 0.25), (dx + 0.25, 1.3, dz + 0.25), DGREY)
    c.box((dx - 0.25, 1.3, dz - 0.25), (dx + 0.25, 1.45, dz + 0.25), (0.15, 0.15, 0.16))
    c.box((dx - 0.33, 1.4, dz - 0.25), (dx - 0.24, 2.1, dz + 0.25), (0.15, 0.15, 0.16))
    c.poly([(4.05, FL, 0.32), (4.05, 1.85, 0.32), (4.05, 1.85, HW - 0.05)], 0.02, CHROME)
    c.tube((4.05, 1.3, 0.32), (4.05, 1.3, HW - 0.05), 0.016, CHROME)
    c.box((4.95, FL, -HW + 0.04), (5.28, 1.42, HW - 0.04), DGREY)                             # dashboard
    c.box((4.92, 1.42, -HW + 0.04), (5.3, 1.48, HW - 0.04), BLACK)
    c.box((4.88, 1.42, dz - 0.24), (5.02, 1.72, dz + 0.24), BLACK)                            # binnacle
    c.tube((5.0, 1.25, dz), (HUB.x + 0.03, HUB.y - 0.04, HUB.z), 0.04, BLACK)                  # column
    c.box((4.25, FL, -0.42), (4.98, 1.55, 0.3), (0.35, 0.36, 0.37))                           # engine hump
    c.box((4.27, 1.55, -0.4), (4.96, 1.62, 0.28), RED)                                        # its cushion
    c.tube((4.62, 1.62, 0.2), (4.55, 1.95, 0.2), 0.012, DGREY, seg=5)
    c.disc((4.55, 1.97, 0.2), (0, 1, 0), 0.03, BLACK, seg=8, thick=0.04)
    # sun visor and a fringe of tassels across the top of the windscreen
    c.box((5.02, 2.42, -HW + 0.05), (5.18, 2.47, HW - 0.05), (0.5, 0.1, 0.12))
    c.box((5.14, 2.47, -HW + 0.03), (5.18, 2.9, HW - 0.03), CEIL)                             # inside of the header (route board)
    for k in range(23):
        z = -HW + 0.12 + k * 0.1
        p = (5.12, 2.42, z)
        c.cone((5.12, 2.33, z), p, 0.022, (RED, YELLOW, GREEN, PINK, BLUE, ORANGE)[k % 6], seg=5)
    # the steering wheel: built about its local x axis (rim in the y-z plane), placed by its node
    R0 = 0.24
    rim = [(0.0, R0 * math.cos(2 * math.pi * k / 20), R0 * math.sin(2 * math.pi * k / 20)) for k in range(21)]
    wheel.poly(rim, 0.022, BLACK, seg=6)
    wheel.disc((0, 0, 0), (1, 0, 0), 0.07, DGREY, seg=12, thick=0.05)
    for k in range(3):
        a = math.pi / 2 + k * 2 * math.pi / 3
        wheel.tube((0, 0, 0), (0, R0 * math.cos(a), R0 * math.sin(a)), 0.014, DGREY, seg=5, caps=False)
    cab, wob = c.finish(), wheel.finish()
    # node: hub position; local x along the column, tipped 35 degrees back from upright towards the driver
    d = Vector((-math.sin(math.radians(35)), math.cos(math.radians(35)), 0))
    th = math.atan2(d.y, d.x)
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))                # three -> Blender
    wob.matrix_world = C @ (Matrix.Translation(HUB) @ Matrix.Rotation(th, 4, 'Z')) @ C.inverted()
    return [cab, wob]


def export(objs, path, key, extras):
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.context.scene[key] = json.dumps(extras)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT', export_extras=True,
                              export_vertex_color='ACTIVE', export_animations=False, export_cameras=False, export_lights=False)
    del bpy.context.scene[key]
    tri = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs}
    log('wrote', path, os.path.getsize(path), 'bytes; triangles', tri, 'total', sum(tri.values()))


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = build_body()
    allv = [o.matrix_world @ v.co for o in body for v in o.data.vertices]
    bounds = [[round(min(p.x for p in allv), 3), round(min(p.z for p in allv), 3), round(min(-p.y for p in allv), 3)],
              [round(max(p.x for p in allv), 3), round(max(p.z for p in allv), 3), round(max(-p.y for p in allv), 3)]]
    ex = dict(wheelR=WR, wheelW=0.3, wheelPos=[[AXLES[0], WY, -1.12], [AXLES[0], WY, 1.12], [AXLES[1], WY, -1.12], [AXLES[1], WY, 1.12]],
              head=[[X1 + 0.02, 0.92, 0.86], [X1 + 0.02, 0.92, -0.86]], tail=[[X0 - 0.02, 0.96, 0.92], [X0 - 0.02, 0.96, -0.92]],
              plates=[[X1 + 0.17, 0.54, 0.0, 1], [X0 - 0.16, 0.53, 0.0, -1]], bounds=bounds,
              # boards the game paints (models.js): centre, width, height, facing (+1 / -1 along x or z), which picture
              signs=[dict(c=[WS_X1 + 0.004, 2.73, 0.0], w=2.1, h=0.32, f='+x', k='route'), dict(c=[X0 - 0.004, 2.68, 0.0], w=1.7, h=0.26, f='-x', k='route'),
                     dict(c=[0.2, 2.7, -HW - 0.006], w=3.4, h=0.3, f='-z', k='name'), dict(c=[0.2, 2.7, HW + 0.006], w=3.4, h=0.3, f='+z', k='name'),
                     dict(c=[-3.2, 1.29, -HW - 0.008], w=1.1, h=0.24, f='-z', k='local'), dict(c=[-3.2, 1.29, HW + 0.008], w=1.1, h=0.24, f='+z', k='local')],
              seats=[[DRIVER[0], 0.94, DRIVER[1]]] + [[ROWS[r], 0.89, z] for r in (0, 1) for z in PAIRS],
              eye=[DRIVER[0] + 0.01, 0.94 + 1.16, DRIVER[1]])
    log('extras', ex)
    export(body, OUT, 'dhaka_vehicle', ex)
    cabin = build_cabin()
    export(cabin, OUT_CABIN, 'dhaka_cabin', dict(gauge=[0.36, 0.12, 4.875, 1.6, DRIVER[1]], screen=None, glow=0.07))


main()
