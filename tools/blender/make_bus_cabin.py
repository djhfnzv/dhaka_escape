"""The inside of the Dhaka bus: game/assets/vehicles/bus_cabin.glb, a drop-in for the file make_bus.py writes (same places for
seats, doors and walls, same three meshes the loader reads: Cabin, Wheel, WheelPad). Vertex colours only, no textures.

The driver's place follows a photo of a working bus: a big wheel bound in black with coloured bands, a dial panel under a
hood, a steel switch panel and knobs to the left, a tray to the right, cloths and water bottles on the dash, red covers with
yellow fans, a long bent gear lever, a plank floor. Behind it 2 + 2 seats in the same covers, rails, straps, fans.

  python3 make_bus_cabin.py OUT_FILE BLEND_FILE
Axes: +x forward, y up, +z the driver's (right) side, metres.
"""
import sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
OUT, BLEND = sys.argv[1:3]; tau = 2 * math.pi; rnd = random.Random(11)
# from make_bus.py: the body this cabin sits in
X0, HW, YB, YS, YW, FL = -5.3, 1.25, .42, 1.55, 2.45, .95; AXLES = (3.4, -3.2); ARCH = .62; DOORS = ((4.3, 5.1), (-1.6, -.7))
ROWS = (3.55, 2.83, 2.11, 1.39, .67, -.05, -.77, -1.49, -2.21, -2.93, -3.65, -4.37); PAIRS = (-.93, -.47, .47, .93); BENCH_X, BENCH = -4.95, (-.95, -.48, 0, .48, .95)
DX, DZ = 4.45, .68; HUB = Vector((4.80, 1.60, DZ)); TILT = math.radians(38); RIM = .24; PX = 4.97     # wheel hub, its tilt back from flat, rim; the dial panel's x
GAUGE = [.33, .11, PX - .012, 1.632, .725]                                                              # where the game draws its live dials: w, h, x, y, z
DASH, DASH2, BLACK, DGREY, GREY, STEEL, CHROME = (.23, .24, .27), (.14, .145, .16), (.055, .055, .06), (.25, .26, .27), (.55, .56, .57), (.76, .77, .77), (.80, .82, .84)
CREAM, WALL, CEIL, RED, REDD, YEL, WHT = (.90, .87, .76), (.84, .86, .78), (.95, .93, .86), (.76, .06, .08), (.52, .04, .06), (.97, .74, .10), (.96, .92, .84)
GREEN, BLUE, ORANGE, PINK, YPOLE = (.1, .58, .25), (.13, .36, .78), (.98, .5, .1), (.95, .35, .6), (.96, .76, .12)
WOOD = ((.60, .33, .15), (.66, .38, .18), (.54, .29, .13), (.70, .42, .21))

c = RPart('Cabin', rough=.9); wheel = RPart('Wheel', rough=.6); pad = RPart('WheelPad', rough=.6)
for q in (c, wheel, pad): q.bone = 'Root'

def quad(P, col, out, p=c, smooth=False):              # a face that looks towards `out`
    P = [Vector(v) for v in P]; n = (P[1] - P[0]).cross(P[2] - P[0]); p.face(P if n.dot(Vector(out)) > 0 else P[::-1], col if not isinstance(col, list) or n.dot(Vector(out)) > 0 else col[::-1], smooth)
def frame(o, n, up=(0, 1, 0)):                         # local axes on a slanted panel: x along it to the right, y up it, z out of it
    n = Vector(n).normalized(); u = Vector(up).cross(n).normalized(); v = n.cross(u); return Matrix(((u.x, v.x, n.x, o[0]), (u.y, v.y, n.y, o[1]), (u.z, v.z, n.z, o[2]), (0, 0, 0, 1)))
class on:                                              # with on(frame): everything is built in the panel's own axes
    def __init__(s, M, p=c): s.M, s.p = M, p
    def __enter__(s): s.p.xf = s.M; return s.p
    def __exit__(s, *a): s.p.xf = None
def extrude(prof, z0, z1, col, nz=1, caps=True, p=c):  # a profile in the x-y plane pulled along z; faces look away from the profile's middle
    cx, cy = sum(a for a, _ in prof) / len(prof), sum(b for _, b in prof) / len(prof)
    for (a, b), (e, f) in zip(prof, prof[1:] + prof[:1]):
        for k in range(nz): u, v = lerp(z0, z1, k / nz), lerp(z0, z1, (k + 1) / nz); quad([(a, b, u), (e, f, u), (e, f, v), (a, b, v)], col, ((a + e) / 2 - cx, (b + f) / 2 - cy, 0), p)
    if caps: [quad([(a, b, z) for a, b in prof], col, (0, 0, s), p) for z, s in ((z0, -1), (z1, 1))]

# ---------------------------------------------------------------- the covers: red cloth with rows of yellow and white fans
def cover(o, U, L, N, nu, nv, n, col=RED, scale=.085, seed=0, e=7, both=False):
    """A padded surface from corner o over U x L, swelling along N, with fans printed on it (n = columns, rows)."""
    o, U, L, N = (Vector(v) for v in (o, U, L, N)); nn = N.normalized(); h = lambda s, t: math.sqrt(max(0, (1 - abs(2 * s - 1) ** e) * (1 - abs(2 * t - 1) ** e))) * (1 + .22 * (1 - (2 * s - 1) ** 2) * (1 - (2 * t - 1) ** 2)) / 1.22
    F = lambda s, t: o + U * s + L * t + N * h(s, t); g = lambda x: .5 - .5 * math.copysign(abs(math.cos(math.pi * x)) ** .8, math.cos(math.pi * x)); flip = U.cross(L).dot(N) < 0
    c.surface(lambda s, t: F(g(s), g(t)), nu, nv, lambda s, t: mix(col, REDD, .35 * hsh(round(s * nu), round(t * nv), seed)), True, flip)
    lu, ll = U.length, L.length; r = random.Random(seed)
    for i in range(n[0]):
        for j in range(n[1]):
            cu, cv = (i + .5 + (.25 if j % 2 else -.25)) / n[0], (j + .5) / n[1]; a = r.choice((0, .5, -.5, math.pi)) + r.uniform(-.15, .15); k = scale * r.uniform(.85, 1.1); pal = [(YEL, WHT, YEL, WHT), (YEL, YEL, WHT, YEL), (WHT, YEL, YEL, WHT)][(i + j) % 3]
            arc = [(-.52, .06), (-.30, .36), (0, .46), (.30, .36), (.52, .06)]
            fan = []
            for m in range(4):                         # four blades from the foot of the fan, red showing between them
                T3 = [(0, -.5), arc[m], arc[m + 1]]; mx, my = sum(p[0] for p in T3) / 3, sum(p[1] for p in T3) / 3; P = []
                for x, y in T3: x, y = lerp(mx, x, .84) * k, lerp(my, y, .90) * k; X, Y = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a); P.append((cu + X / lu, cv + Y / ll))
                fan.append((P, pal[m]))
            if all(.035 < s < .965 and .035 < t < .965 for P, _ in fan for s, t in P): [quad([F(s, t) + nn * .0025 for s, t in P], q, nn) for P, q in fan]

# ---------------------------------------------------------------- shell: floor, steps, walls, ceiling
def spans(a, b, holes):
    out, s = [], a
    for h0, h1 in sorted(holes):
        if h0 > s: out.append((s, h0))
        s = max(s, h1)
    if s < b: out.append((s, b))
    return out
def shell():
    F1, RIB = (.27, .29, .29), (.42, .44, .43)
    for s0, s1 in spans(X0 + .05, 5.2, DOORS): c.box((s0, .8, -HW + .04), (s1, FL, HW - .04), F1)
    for d0, d1 in DOORS:
        c.box((d0, .8, -.55), (d1, FL, HW - .04), F1); c.box((d0, YB, -HW + .04), (d1, .62, -.9), DGREY); c.box((d0, YB, -.9), (d1, .8, -.55), DGREY)
        for y, z in ((.62, -HW + .04), (.80, -.9), (FL, -.55)): c.box((d0, y, z), (d1, y + .012, z + .05), YPOLE); [c.box((x, y, z + .07), (x + .02, y + .006, z + .29), GREY) for x in [d0 + .08 + .1 * k for k in range(int((d1 - d0 - .1) / .1))] if y < FL]
    for x in [X0 + .3 + .3 * k for k in range(31)]:
        if x < 4.0 and not any(a - .1 < x < b + .1 for a, b in DOORS): c.box((x, FL, -.22), (x + .035, FL + .006, .22), RIB, ('ny',))
    for z in (-.235, .225): c.box((X0 + .5, FL, z), (4.0, FL + .008, z + .012), CHROME, ('ny',))
    for sd in (1, -1):
        z = sd * (HW - .03); out = (0, 0, -sd)
        for s0, s1 in spans(X0 + .05, 5.15, DOORS if sd < 0 else []):
            n = max(1, round((s1 - s0) / 1.1))
            for k in range(n): a, b = lerp(s0, s1, k / n), lerp(s0, s1, (k + 1) / n); quad([(a, FL, z), (b, FL, z), (b, YS, z), (a, YS, z)], CREAM if a > 4 else WALL, out); c.box((b - .012, FL, z - sd * .008), (b + .012, YS, z), STEEL) if k < n - 1 else None
            c.box((s0, YS - .02, z - sd * .10), (s1, YS + .03, z), GREY, bevel=.008); c.box((s0, FL, z - sd * .02), (s1, FL + .09, z), DGREY)
        for k in range(12): a, b = lerp(X0 + .05, 5.15, k / 12), lerp(X0 + .05, 5.15, (k + 1) / 12); quad([(a, YW, z), (b, YW, z), (b, 2.86, z), (a, 2.86, z)], CEIL, out); c.box((b - .01, YW, z - sd * .006), (b + .01, 2.86, z), STEEL)
        bays, x = [], -5.08                                                                     # the body's pillars, lined inside in cream (same bays as make_bus.py)
        while x < 4.2: bays.append((x, min(x + .98, 4.22))); x += 1.1
        if sd > 0: bays.append((4.32, 5.16))
        holes = [b for b in bays if not (sd < 0 and any(b[0] < q and b[1] > p for p, q in DOORS))] + (list(DOORS) if sd < 0 else [])
        for a, b in spans(X0 + .03, 5.17, holes):
            if b - a > .01: zz = sd * (HW - .046); c.box((a - .004, YS, zz), (b + .004, YW, zz + sd * .012), CREAM, ('pz' if sd > 0 else 'nz',))
        c.box((X0 + .05, YW - .01, z - sd * .05), (5.15, YW + .03, z), RED)                     # a red rail over the windows
        for xc in AXLES: z0, z1 = sorted((sd * (HW - .42), sd * (HW - .03))); c.box((xc - ARCH, FL, z0), (xc + ARCH, 1.18, z1), DGREY, bevel=.03)
    c.box((X0 + .03, 2.86, -HW + .02), (5.18, 2.92, HW - .02), CEIL)
    for k in range(9): x = lerp(X0 + .4, 4.9, k / 8); c.box((x - .012, 2.85, -HW + .03), (x + .012, 2.86, HW - .03), STEEL, ('py',))
    for x in (-4.2, -2.4, -.6, 1.2, 3.0):
        for z in (-.62, .62): c.box((x - .62, 2.835, z - .055), (x + .62, 2.86, z + .055), (.8, .8, .78), ('py',)); c.tube((x - .57, 2.825, z), (x + .57, 2.825, z), .016, (1, 1, .97), 6)
    for y0, y1, z0, z1 in ((FL, 1.7, -HW + .02, HW - .02), (2.4, 2.9, -HW + .02, HW - .02), (1.7, 2.4, -HW + .02, -1.0), (1.7, 2.4, 1.0, HW - .02)): c.box((X0 + .022, y0, z0), (X0 + .04, y1, z1), WALL)
    for x in (2.6, -.4, -3.4):                         # small caged fans
        p = Vector((x, 2.72, 0)); c.tube(p, (x, 2.86, 0), .016, DGREY, 6); c.disc(p, (0, 1, 0), .055, DGREY, 10, .07)
        for k in range(3): a = k * tau / 3; d, n = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a))); b = [p + d * .05 + n * .03, p + d * .20 + n * .065 + Vector((0, .02, 0)), p + d * .20 - n * .05 - Vector((0, .02, 0)), p + d * .05 - n * .03]; quad(b, (.30, .52, .74), (0, 1, 0)); quad(b, (.30, .52, .74), (0, -1, 0))
        for R, y in ((.225, 0), (.15, -.045), (.225, .04)): c.poly([p + Vector((R * math.cos(tau * i / 16), y, R * math.sin(tau * i / 16))) for i in range(16)], .004, CHROME, 3, closed=True)
        [c.tube(p + Vector((0, -.055, 0)), p + Vector((.225 * math.cos(tau * i / 8), 0, .225 * math.sin(tau * i / 8))), .003, CHROME, 3) for i in range(8)]

# ---------------------------------------------------------------- passengers: seats, rails, straps
def seat(x, z, w=.44, top=1.40, k=0):
    h = w / 2; SH = (.32, .34, .37); c.box((x - .22, top - .12, z - h), (x + .23, top - .055, z + h), SH)
    cover((x - .22, top - .06, z - h), (0, 0, w), (.46, 0, 0), (0, .062, 0), 6, 6, (3, 3), seed=k, scale=.105)
    quad([(x + .235, top - .12, z - h), (x + .235, top - .055, z - h), (x + .235, top - .055, z + h), (x + .235, top - .12, z + h)], REDD, (1, 0, 0))
    cover((x - .20, top - .03, z - h), (0, 0, w), (-.075, .62, 0), (.055, .008, 0), 6, 6, (3, 4), seed=k + 50, scale=.105)
    L = lambda y, d: (x - .20 - .075 * (y - top + .03) / .62 - d, y)                                       # the back shell leans with it
    for zz in (z - h, z + h): quad([(*L(top - .03, .0), zz), (*L(top + .59, .0), zz), (*L(top + .59, .035), zz), (*L(top - .10, .035), zz)], SH, (0, 0, zz - z))
    quad([(*L(top - .10, .035), z - h), (*L(top - .10, .035), z + h), (*L(top + .59, .035), z + h), (*L(top + .59, .035), z - h)], SH, (-1, 0, 0)); quad([(*L(top + .59, 0), z - h), (*L(top + .59, 0), z + h), (*L(top + .59, .035), z + h), (*L(top + .59, .035), z - h)], SH, (0, 1, 0))
    P = [L(top + .45, -.064), L(top + .605, -.062), L(top + .605, .045), L(top + .40, .045)]                 # a white head cloth with a red edge
    for a, b, o in ((0, 1, (1, 0, 0)), (1, 2, (0, 1, 0)), (2, 3, (-1, 0, 0))): quad([(*P[a], z - h + .025), (*P[a], z + h - .025), (*P[b], z + h - .025), (*P[b], z - h + .025)], WHT, o)
    q = [L(top + .45, -.066), L(top + .472, -.066)]; quad([(*q[0], z - h + .025), (*q[0], z + h - .025), (*q[1], z + h - .025), (*q[1], z - h + .025)], RED, (1, 0, 0))
    c.poly([(*L(top + .59, .02), z - h + .06), (*L(top + .645, .02), z - h + .07), (*L(top + .645, .02), z + h - .07), (*L(top + .59, .02), z + h - .06)], .011, CHROME, 5)
    for zz in (z - h + .05, z + h - .05): c.poly([(x + .16, FL, zz), (x + .16, top - .11, zz)], .014, DGREY, 4); c.tube((x - .19, FL, zz), (x - .17, top - .11, zz), .014, DGREY, 4)
    c.tube((x + .16, FL + .12, z - h + .05), (x + .16, FL + .12, z + h - .05), .009, DGREY, 4)
def saloon():
    k = 0
    for x in ROWS:
        for z in PAIRS:
            if not (z < 0 and any(a - .25 < x < b + .25 for a, b in DOORS)): seat(x, z, k=k)
            k += 1
        for z in (-.245, .245):                        # aisle arm rests
            if not (z < 0 and any(a - .25 < x < b + .25 for a, b in DOORS)): c.poly([(x - .22, 1.42, z), (x - .20, 1.58, z), (x + .10, 1.58, z), (x + .14, 1.40, z)], .012, DGREY, 5)
    for z in BENCH: seat(BENCH_X, z, .46, k=k); k += 1
    for z in (-.42, .42):
        c.tube((-5.0, 2.5, z), (4.0, 2.5, z), .017, CHROME, 7); [c.tube((x, 2.5, z), (x, 2.86, z), .012, CHROME, 5) for x in (-5, -2.7, -.5, 1.8, 4)]
        for i in range(17):                            # hanging straps
            x = -4.6 + i * .5
            if min(abs(x - v) for v in (3.2, 1.75, .3, -2.57, -4.0)) < .1: continue
            c.box((x - .012, 2.33, z - .003), (x + .012, 2.505, z + .003), (.12, .12, .13)); R = .045; c.poly([Vector((x + R * math.sin(tau * j / 8), 2.29 + R * math.cos(tau * j / 8), z)) for j in range(8)], .007, YPOLE, 4, closed=True)
    for x in (3.2, 1.75, .3, -2.57, -4.0):
        for z in (-.26, .26): c.tube((x, FL, z), (x, 2.5, z * 1.6), .018, YPOLE, 7)
    for a, b in DOORS: c.tube((a + .12, FL, -.6), (a + .12, 2.86, -.6), .02, YPOLE, 8); c.disc((a + .12, FL + .01, -.6), (0, 1, 0), .045, CHROME, 8, .02)

# ---------------------------------------------------------------- the driver's place
def planks():
    z, i = .30, 0
    while z < HW - .05: w = .115; c.box((4.02, FL, z), (5.17, FL + .016, min(z + w - .006, HW - .05)), WOOD[i % 4], ('ny',), .003); [c.disc((x, FL + .0175, z + w / 2), (0, 1, 0), .005, STEEL, 5) for x in (4.10, 5.0)]; z += w; i += 1
def driver_seat():
    x, z = DX, DZ; c.box((x - .20, FL, z - .19), (x + .20, FL + .06, z + .19), DGREY, bevel=.01)
    for k in range(4): e = .015 * (k % 2); c.box((x - .17 + e, FL + .06 + k * .055, z - .17 + e), (x + .17 - e, FL + .115 + k * .055, z + .17 - e), BLACK, ('ny', 'py'))      # suspension bellows
    c.box((x - .25, 1.28, z - .25), (x + .25, 1.375, z + .25), (.16, .16, .17), bevel=.015); cover((x - .25, 1.37, z - .255), (0, 0, .51), (.52, 0, 0), (0, .085, 0), 12, 12, (6, 6), seed=201)
    c.box((x + .262, 1.30, z - .245), (x + .272, 1.39, z + .245), REDD, bevel=.004)
    cover((x - .235, 1.40, z - .25), (0, 0, .50), (-.10, .68, 0), (.07, .010, 0), 10, 12, (6, 8), seed=202); q = [(x - .235, 1.38), (x - .335, 2.08), (x - .375, 2.07), (x - .285, 1.36)]
    extrude(q, z - .25, z + .25, REDD); c.poly([(x + .27, 1.33, z + .12), (x + .34, 1.32, z + .12)], .008, STEEL, 5); c.sphere((x + .35, 1.32, z + .12), .016, BLACK, 7, 5)
def hump():
    x0, x1, z0, z1 = 4.18, 4.90, -.42, .22                                                                     # the engine cover beside him, padded and covered as a seat
    c.box((x0, FL, z0), (x1, 1.34, z1), (.36, .37, .39), bevel=.03); [c.box((x0 + .05, y, z1), (x1 - .05, y + .012, z1 + .006), BLACK) for y in (1.02, 1.07, 1.12)]
    for z in (z0 + .1, z1 - .12): c.box((x0 - .012, 1.22, z), (x0, 1.31, z + .03), STEEL, bevel=.004)
    c.box((x0 + .01, 1.33, z0 + .01), (x1 - .01, 1.375, z1 - .01), REDD, bevel=.012); cover((x0 + .005, 1.37, z0 + .005), (0, 0, z1 - z0 - .01), (x1 - x0 - .01, 0, 0), (0, .06, 0), 12, 12, (7, 8), seed=203)
def lever():
    c.box((4.60, FL + .015, .245), (4.88, FL + .03, .34), STEEL, bevel=.006); c.sphere((4.76, FL + .03, .29), .05, BLACK, 10, 5, (1, .9, .8), 0, .5)                       # floor plate, boot
    c.poly([(4.76, .98, .29), (4.765, 1.10, .29), (4.755, 1.24, .283), (4.72, 1.38, .268), (4.66, 1.50, .245), (4.61, 1.57, .225), (4.585, 1.62, .215)], .0115, (.17, .17, .18), 8); c.sphere((4.58, 1.645, .213), .031, BLACK, 12, 8)
    c.box((4.70, 1.436, .13), (4.86, 1.446, .19), STEEL, bevel=.003); [c.box((x, 1.446, .142), (x + .012, 1.450, .178), BLACK) for x in (4.725, 4.765, 4.805)]                   # the steel gate plate on the cover's edge
    c.poly([(4.32, .97, 1.08), (4.36, 1.16, 1.08), (4.40, 1.30, 1.075)], .013, BLACK, 7); c.tube((4.39, 1.27, 1.076), (4.42, 1.37, 1.072), .019, (.62, .07, .07), 8)               # hand brake
def dash():
    lo = [(5.20, FL), (5.12, 1.10), (5.055, 1.26), (4.995, 1.35), (4.965, 1.40), (4.965, 1.445), (4.99, 1.475), (5.272, 1.493), (5.272, FL)]
    extrude(lo, -HW + .04, HW - .04, DASH, 10)
    c.box((4.955, 1.405, -HW + .05), (4.968, 1.44, .02), DASH2, bevel=.004); c.poly([(4.985, 1.478, z) for z in (-HW + .05, -.6, .02)], .010, BLACK, 6)                                 # a rubber lip
    c.box((5.045, 1.10, -1.12), (5.10, 1.32, -.55), DASH2, bevel=.012); c.box((5.035, 1.27, -.88), (5.05, 1.29, -.78), STEEL, bevel=.003)                                                # glove box
    # ---- the dial hood: a rounded shell open towards the driver, the panel inside it
    z0, z1, yb, yt = .425, .955, 1.47, 1.708; mz, my = (z0 + z1) / 2, (yb + yt) / 2
    def ring(k, x, r=.05): pts = []; w, h = (z1 - z0) / 2 - k, (yt - yb) / 2 - k; r = max(.012, r - k); [pts.append((x, my + sy * (h - r) + r * math.sin(a), mz + sz * (w - r) + r * math.cos(a))) for sz, sy, a0 in ((1, 1, 0), (-1, 1, math.pi / 2), (-1, -1, math.pi), (1, -1, 1.5 * math.pi)) for a in [a0 + math.pi / 2 * i / 4 for i in range(5)]]; return pts
    R = [ring(.004, 5.24), ring(0, 5.10), ring(0, 4.945), ring(.006, 4.938), ring(.016, 4.938), ring(.022, 4.946), ring(.026, PX)]; M = Vector((5.0, my, mz))
    for i, (a, b) in enumerate(zip(R, R[1:])):
        for j in range(20): q = [a[j], a[(j + 1) % 20], b[(j + 1) % 20], b[j]]; m = sum((Vector(v) for v in q), Vector()) / 4 - M; m.x = 0; quad(q, (DASH if i < 3 else DASH2), m if i < 2 else (-1, 0, 0) if i in (2, 3) else (-m if i > 3 else m), smooth=i < 2)
    c.face(R[-1] if (Vector(R[-1][1]) - Vector(R[-1][0])).cross(Vector(R[-1][2]) - Vector(R[-1][0])).x < 0 else R[-1][::-1], BLACK)
    face = lambda y, z, d=0: Vector((PX - .002 - d, y, z)); nx = (-1, 0, 0)
    def dial(y, z, r, n, needle, col=(.93, .94, .90), red=None):
        c.disc(face(y, z), nx, r, (.10, .105, .12), 24, .002); c.poly([face(y + r * math.cos(tau * i / 24), z + r * math.sin(tau * i / 24), .003) for i in range(24)], .0022, CHROME, 4, closed=True)
        for i in range(n):
            a = lerp(-2.3, 2.3, i / (n - 1)); u, v = Vector((0, math.cos(a), math.sin(a))), Vector((0, -math.sin(a), math.cos(a))); L = .16 if i % 2 else .26; q = [face(y, z, .0025) + u * r * k + v * s for k, s in ((.92, .0011), (.92, -.0011), (.92 - L, -.0009), (.92 - L, .0009))]; quad(q, (.95, .2, .12) if red and i >= red else col, nx)
        u, v = Vector((0, math.cos(needle), math.sin(needle))), Vector((0, -math.sin(needle), math.cos(needle))); o = face(y, z, .004); quad([o + v * .003, o - v * .003, o + u * r * .8 - v * .0008, o + u * r * .8 + v * .0008], (1, .36, .1), nx); c.disc(o, nx, r * .13, BLACK, 8, .003)
    gy, gz = GAUGE[3], GAUGE[4]; dial(gy, gz - .083, .048, 13, -1.5, red=10); dial(gy, gz + .083, .052, 13, -2.2)      # revs and speed: the game's live dials cover these two
    for y, a in ((1.660, -.4), (1.594, .5)): dial(y, .497, .027, 7, a)                                                    # fuel, water
    for i, col in enumerate(((.9, .15, .1), (.95, .6, .1), (.2, .75, .3), (.95, .6, .1), (.2, .45, .95), (.9, .15, .1), (.2, .75, .3), (.95, .6, .1))): c.box(face(1.538, .578 + i * .040), face(1.550, .600 + i * .040, .003), mix(col, BLACK, .25))
    # ---- rocker switches under the hood, ignition key
    for i in range(5): z = .50 + i * .05 + (.13 if i > 2 else 0); c.box((4.948, 1.408, z), (4.966, 1.440, z + .034), BLACK, bevel=.004); c.box((4.945, 1.427, z + .012), (4.949, 1.432, z + .022), [(.9, .3, .1), (.3, .8, .4), (.9, .8, .2)][i % 3])
    c.disc((5.02, 1.31, .86), (-.8, .5, 0), .016, CHROME, 10, .012); c.box((4.985, 1.325, .857), (5.012, 1.337, .863), STEEL); c.tube((4.985, 1.325, .86), (4.985, 1.25, .865), .003, (.8, .2, .5), 4)
    # ---- left of the wheel: the console turned to the driver, a steel switch panel, two square units, a row of knobs
    M = frame((4.945, 1.545, .235), (-.80, .34, .46))
    with on(M) as p:
        p.box((-.20, -.17, -.22), (.155, .115, 0), DASH, bevel=.022); p.box((-.012, -.085, 0), (.140, .100, .007), STEEL, bevel=.003)
        [p.disc((x, y, .0075), (0, 0, 1), .0035, DGREY, 6, .002) for x in (-.004, .132) for y in (-.077, .092)]
        for i in range(4):
            for j in range(5):
                x, y = .018 + i * .031, -.058 + j * .034; k = (i * 5 + j * 3) % 7
                if j == 4: p.disc((x, y, .010), (0, 0, 1), .007, (.85, .12, .1) if i % 2 else (.1, .55, .2), 8, .006)       # lamps
                elif j == 3: p.disc((x, y, .010), (0, 0, 1), .007, CHROME, 8, .005); p.tube((x, y, .012), (x, y + .008, .030), .0028, CHROME, 5)   # toggles
                else: p.box((x - .009, y - .008, .007), (x + .009, y + .008, .015), [(.12, .12, .13), (.12, .12, .13), (.70, .12, .10), (.12, .12, .13), (.90, .88, .80), (.12, .12, .13), (.15, .3, .6)][k], bevel=.002)
        for y0, y1 in ((.012, .092), (-.078, .002)): p.box((-.105, y0, 0), (-.025, y1, .008), BLACK, bevel=.004); p.box((-.095, y0 + .012, .008), (-.035, y1 - .012, .0095), (.05, .09, .11)); p.disc((-.040, y0 + .009, .010), (0, 0, 1), .005, STEEL, 8, .004)
        p.box((-.09, .040, .0095), (-.05, .056, .0105), (.95, .35, .08))
        p.disc((-.152, .055, .004), (0, 0, 1), .033, BLACK, 14, .008); [p.box((-.176, .037 + k * .011, .008), (-.128, .041 + k * .011, .011), DGREY) for k in range(4)]; p.disc((-.152, -.035, .004), (0, 0, 1), .026, BLACK, 12, .01); p.disc((-.152, -.035, .010), (0, 0, 1), .012, DGREY, 8, .004)
        for i in range(7): p.disc((-.165 + i * .047, -.128, .008), (0, 0, 1), .0125, BLACK, 10, .016); p.disc((-.165 + i * .047, -.128, .0165), (0, 0, 1), .007, [(.8, .8, .78), (.75, .12, .1), (.8, .8, .78)][i % 3], 8, .002)
    # ---- right of the wheel: a rounded pod with an open tray, a round vent under it
    x0, x1, zc0, zc1, y0, y1 = 4.90, 5.26, .972, HW - .05, 1.40, 1.66
    for a, b in (((x0, y1 - .03, zc0), (x1, y1, zc1)), ((x0, y0, zc0), (x1, y0 + .035, zc1)), ((x0, y0, zc0), (x1, y1, zc0 + .025)), ((x0, y0, zc1 - .025), (x1, y1, zc1))): c.box(a, b, DASH, bevel=.010)
    c.box((5.08, y0 + .02, zc0 + .02), (5.10, y1 - .02, zc1 - .02), DASH2); c.sphere((4.955, 1.345, 1.085), .042, BLACK, 12, 8); [c.box((4.908, 1.325 + k * .012, 1.06), (4.918, 1.330 + k * .012, 1.11), DGREY) for k in range(4)]
    c.poly([(4.945, 1.437, 1.04), (4.945, 1.475, 1.04), (4.98, 1.475, 1.12), (5.05, 1.44, 1.12)], .006, (.85, .6, .15), 5)          # prayer beads left in the tray
def bottle(o, d, r=.031, L=.215):
    o, d = Vector(o), Vector(d).normalized(); S = [(0, .7), (.012, 1), (.05, .98), (.055, 1.02), (.125, 1.02), (.13, .98), (.165, .9), (.19, .42), (.195, .42)]; col = [(.66, .80, .88)] * 3 + [(.10, .35, .75)] * 2 + [(.70, .84, .92)] * 4
    c.poly([o + d * (a / .195 * (L - .02)) for a, _ in S], [k * r for _, k in S], col[0], 10, True, cols=col); c.tube(o + d * (L - .022), o + d * L, r * .46, (.12, .38, .8), 8)
def clutter():
    def cloth(x0, x1, z0, z1, y, col, seed, stripe=None, fold=.012):
        F = lambda s, t: (lerp(x0, x1, t) + .012 * math.sin(9 * s + seed), y + fold * (math.sin(13 * s + 5 * t + seed) * .5 + math.sin(23 * s - 9 * t + seed * 2) * .35 + .7) * math.sin(math.pi * min(1, max(0, t * 1.0))) ** .4 + .003, lerp(z0, z1, s) + .015 * math.sin(7 * t + seed))
        c.surface(F, 22, 8, lambda s, t: stripe if stripe and (t < .12 or t > .88 or int(s * 22) % 11 == 0) else mix(col, tuple(v * .72 for v in col), .5 + .5 * math.sin(13 * s + 5 * t + seed)), True, True, True)
    cloth(5.00, 5.20, -1.12, -.62, 1.497, (.36, .44, .56), 1.3); cloth(4.995, 5.13, -.98, -.52, 1.512, (.25, .30, .42), 4.1, (.75, .78, .82)); cloth(5.05, 5.26, .10, .46, 1.497, (.36, .20, .44), 2.2, (.75, .16, .20), .016)
    cloth(4.985, 5.20, .47, .915, 1.711, (.42, .24, .50), 5.2, (.78, .20, .24), .009)                                                  # over the hood
    bottle((5.12, 1.528, -.56), (.25, .02, 1)); bottle((5.07, 1.528, -.26), (-.12, .02, 1))
    with on(frame((5.185, 1.63, -.17), (-.93, .37, 0))) as p: p.box((-.215, -.135, -.004), (.215, .135, .004), (.80, .82, .84), bevel=.003); p.box((-.215, .122, .004), (.215, .135, .009), GREY); p.box((-.215, -.135, .004), (.215, -.122, .009), GREY)     # an aluminium flap against the glass
def pedals():
    for z, col in ((.55, BLACK), (.79, BLACK)):
        c.poly([(5.10, 1.32, z), (5.075, 1.20, z), (5.045, 1.115, z)], .010, DGREY, 6)
        with on(frame((5.035, 1.10, z), (-.86, .50, 0))) as p: p.box((-.040, -.034, -.006), (.040, .034, .006), col, bevel=.004); [p.box((-.034, -.026 + k * .013, .006), (.034, -.021 + k * .013, .009), (.22, .22, .23)) for k in range(5)]
    with on(frame((5.03, 1.045, .905), (-.72, .69, 0))) as p: p.box((-.040, -.105, -.007), (.040, .105, .007), BLACK, bevel=.004); [p.box((-.032, -.092 + k * .020, .007), (.032, -.084 + k * .020, .010), (.24, .24, .25)) for k in range(10)]
    ax = Vector((math.sin(TILT), -math.cos(TILT), 0)); a = HUB + ax * .055; b = HUB + ax * .30; c.tube(HUB + ax * .02, a, .026, DGREY, 10); c.tube(a, b, .043, DASH2, 12, r1=.050); c.tube(b, (5.08, FL + .02, DZ - .01), .036, BLACK, 10, r1=.046); c.disc((5.08, FL + .025, DZ - .01), (0, 1, 0), .075, BLACK, 14, .02)
    s = HUB + ax * .085; c.poly([s, s + Vector((.01, .012, -.09)), s + Vector((.0, .03, -.175))], .0075, BLACK, 7); c.tube(s + Vector((.0, .028, -.165)), s + Vector((-.004, .037, -.215)), .012, BLACK, 8)              # stalks
    c.poly([s, s + Vector((.02, .010, .10)), s + Vector((.03, .02, .20))], .006, CHROME, 7); c.tube(s + Vector((.03, .019, .19)), s + Vector((.034, .024, .24)), .011, BLACK, 8)
def around():
    z = HW - .045                                      # the driver's window: black frame, sliding pane, latch
    for a, b in (((4.30, 1.58, z), (5.17, 1.615, z + .03)), ((4.30, 2.40, z), (5.17, 2.44, z + .03)), ((4.30, 1.58, z), (4.335, 2.44, z + .03)), ((5.135, 1.58, z), (5.17, 2.44, z + .03)), ((4.745, 1.6, z - .008), (4.775, 2.42, z + .02))): c.box(a, b, BLACK, bevel=.004)
    c.box((4.73, 1.90, z - .022), (4.79, 1.96, z - .008), DGREY, bevel=.004); c.box((4.742, 1.915, z - .034), (4.755, 1.945, z - .022), (.75, .12, .10), bevel=.003)
    for s in (1, -1): quad([(5.285, 1.45, s * (HW - .10)), (5.285, 1.45, s * (HW - .03)), (5.18, 2.47, s * (HW - .03)), (5.18, 2.47, s * (HW - .10))], BLACK, (-1, 0, 0)); quad([(5.285, 1.45, s * (HW - .10)), (5.31, 1.45, s * (HW - .10)), (5.205, 2.47, s * (HW - .10)), (5.18, 2.47, s * (HW - .10))], BLACK, (0, 0, -s))
    c.poly([(4.02, FL, .32), (4.02, 1.95, .32), (4.02, 1.95, HW - .05)], .018, CHROME, 7); c.box((4.01, FL + .05, .34), (4.03, 1.35, HW - .06), CREAM, bevel=.006); [c.tube((4.02, y, .32), (4.02, y, HW - .05), .010, CHROME, 5) for y in (1.50, 1.65, 1.80)]     # the rail behind him
    c.box((5.14, 2.47, -HW + .03), (5.18, 2.9, HW - .03), CEIL); c.box((5.02, 2.42, -HW + .05), (5.18, 2.47, HW - .05), (.55, .07, .10), bevel=.01)                                                                                                                            # header, valance
    n = 34
    for k in range(n): z = lerp(-HW + .09, HW - .09, k / (n - 1)); col = (RED, YPOLE, GREEN, PINK, BLUE, ORANGE)[k % 6]; c.tube((5.035, 2.42, z), (5.035, 2.375, z), .004, YPOLE, 4); c.tube((5.035, 2.38, z), (5.035, 2.325, z), .008, col, 6, r1=.019)
    c.box((5.03, 2.235, -.16), (5.05, 2.355, .24), BLACK, bevel=.012); quad([(5.0285, 2.25, -.145), (5.0285, 2.25, .225), (5.0285, 2.34, .225), (5.0285, 2.34, -.145)], (.58, .66, .72), (-1, 0, 0)); c.tube((5.05, 2.33, .04), (5.12, 2.44, .04), .010, BLACK, 6)                     # inside mirror
    for k in range(15): t = (k / 14 - .5) * 2; c.sphere((5.02 - .012 * (k % 2), 2.235 - .13 * (1 - t * t), .04 + t * .075), .0155, ORANGE if k % 3 else YPOLE, 6, 4)                                                                                         # a marigold garland on it
    c.disc((4.72, 2.84, .72), (0, -1, 0), .09, DGREY, 14, .04); c.poly([(4.72 + .075 * math.cos(tau * i / 16), 2.817, .72 + .075 * math.sin(tau * i / 16)) for i in range(16)], .004, CHROME, 3, closed=True)                                                     # speaker
    c.box((4.10, 1.62, HW - .10), (4.24, 1.95, HW - .035), (.80, .10, .10), bevel=.02); c.tube((4.17, 1.95, HW - .068), (4.17, 1.99, HW - .068), .016, BLACK, 8)                                                                                                  # extinguisher box

# ---------------------------------------------------------------- the wheel, about its own axis: x down the column, y up the wheel's face, z right
def steering():
    B1 = (.075, .075, .08); n = 96; bands = {}         # coloured tape: angle from the top (degrees, right = +), colour
    for a, col in ((-46, YPOLE), (-54, GREEN), (-66, RED), (-72, YPOLE), (24, RED), (43, YPOLE), (50, GREEN), (58, RED), (150, RED), (157, YPOLE), (184, YPOLE), (190, RED)): bands[round(a / 360 * n) % n] = col
    P, R, C = [], [], []
    for i in range(n): a = tau * i / n; P.append(Vector((0, RIM * math.cos(a), RIM * math.sin(a)))); R.append(.0192 if i % 4 else .0168); C.append(bands.get(i, B1 if i % 4 else (.02, .02, .022)))
    wheel.poly(P, R, B1, 9, cols=C, closed=True)
    lace = []
    for i in range(n): a = tau * i / n; k = RIM - .0185 + (.004 if i % 2 else -.001); lace.append(Vector((-.006 if i % 2 else .006, k * math.cos(a), k * math.sin(a))))
    wheel.poly(lace, .0017, (.62, .62, .60), 3, closed=True)
    SP, SP2 = (.60, .61, .63), (.44, .45, .47)
    for a0, w0, w1 in ((math.radians(118), .050, .026), (math.radians(-118), .050, .026)):                      # two broad arms down to the rim
        S = []
        for t in (0, .25, .5, .75, 1): r = lerp(.028, RIM - .010, t); w = lerp(w0, w1, t) * (1 - .25 * math.sin(math.pi * t)); d, e = Vector((0, math.cos(a0), math.sin(a0))), Vector((0, -math.sin(a0), math.cos(a0))); x = .026 * (1 - t) ** 1.5; o = d * r + Vector((x, 0, 0)); S.append([o + e * w + Vector((.006, 0, 0)), o + e * w * .8 - Vector((.009, 0, 0)), o - e * w * .8 - Vector((.009, 0, 0)), o - e * w + Vector((.006, 0, 0))])
        wheel.loft(S, lambda i, j: SP if j == 1 else SP2, smooth=False)
    for sg in (1, -1): wheel.loft([[Vector((x + dx, y + dy, sg * z)) for dx, dy in ((-.006, .014 * k), (-.006, -.014 * k), (.006, -.014 * k), (.006, .014 * k))] for x, y, z, k in ((.022, .018, .03, 1.5), (.014, .030, .10, 1.1), (.004, .042, .17, .9), (.0, .050, .233, .8))], SP2, smooth=False)      # two thin ones up to it
    wheel.disc((.028, 0, 0), (1, 0, 0), .050, DGREY, 16, .05)
    prof = [(.046, -.062), (.050, .062), (.022, .098), (-.030, .072), (-.050, .034), (-.050, -.034), (-.030, -.072), (.022, -.098)]             # the horn pad: (up, right)
    S = [[Vector((x, u * k, r * k)) for u, r in prof] for x, k in ((.014, 1.0), (-.010, 1.0), (-.020, .90))]; pad.loft(S, SP, smooth=False); pad.disc((-.0215, .004, 0), (-1, 0, 0), .021, SP2, 16, .003); pad.disc((-.0225, .004, 0), (-1, 0, 0), .015, (.70, .71, .73), 14, .003)

if __name__ == '__main__':
    reset(); shell(); saloon(); planks(); driver_seat(); hump(); lever(); dash(); clutter(); pedals(); around(); steering()
    cab = c.finish(); W = [wheel.finish(), pad.finish()]; bake_ao(W, .12, 24, .55, floor=False, lo=.5)
    bake_ao([cab], .55, 26, .62, floor=False, lo=.34)
    th = TILT - math.pi / 2; C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))); M = C @ (Matrix.Translation(HUB) @ Matrix.Rotation(th, 4, 'Z')) @ C.inverted()
    for o in W: o.matrix_world = M
    for o in [cab] + W: o.vertex_groups.clear()
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT, BLEND, {n: dict(pbr=dict(roughnessFactor=r, metallicFactor=0)) for n, r in (('Cabin', .9), ('Wheel', .6), ('WheelPad', .6))}, {'dhaka_cabin': dict(gauge=GAUGE, screen=None, glow=.018)}, anim=False)
