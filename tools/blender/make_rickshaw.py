"""Build the game's cycle rickshaw (a Dhaka rickshaw, our own model): game/assets/vehicles/rickshaw.glb.

Built from code (no source model): the bicycle front (fork, handlebar with grips, bell and mirrors, sprung saddle, crank,
pedals and chain), the carriage (frame, leaf springs, footboard, the seat box with a tin panel in front, a padded bench
for two with backrest and armrests), the folding hood on its hoops with a patterned lining, a fringed front band and
tassels, and painted rickshaw art on the back panel (a peacock among flowers). Vertex colours only (the game's vehicles
are vertex coloured: one draw call for every parked rickshaw).

It keeps the measurements the game is built around (models.js buildRickshaw, main.js SEATS.rick, physics.js rick):
wheels r = 0.36 at front (0.8, 0) and rear (-0.8, +/-0.6); the rider's saddle at x 0.15, about 1.03 m up; the
passenger bench at x -0.8, cushion top 0.975 m; so the pedalling rider and the two passengers sit where they did.

Meshes (the vehicle contract, models.js loadVehicleGLB): Paint (seat box sides and the hood: each rickshaw takes its own
colour) and Trim (everything else, in its own colours). Scene extras dhaka_vehicle: wheelR, wheelW, wheelPos, head/tail
(none), plates (none), bounds.
Axes: Blender +x forward, +y the left side, z up -> glTF/three +x forward, y up, z = -Blender y.

  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --python tools\\blender\\make_rickshaw.py
"""
import bpy, bmesh, os, json, math
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'game', 'assets', 'vehicles', 'rickshaw.glb')
R = 0.36                                    # wheel radius
WF, WR = (0.8, 0.0), (-0.8, 0.6)            # front wheel (x, y), rear wheels (x, +/-y)

# sRGB colours
CHROME, STEEL, BLACK, RUBBER = (0.78, 0.8, 0.82), (0.42, 0.45, 0.48), (0.08, 0.08, 0.09), (0.12, 0.11, 0.1)
WOOD, LEATHER, RED, DEEPRED = (0.5, 0.33, 0.18), (0.36, 0.2, 0.1), (0.82, 0.1, 0.14), (0.55, 0.05, 0.1)
GOLD, YELLOW, PINK, GREEN, TEAL, BLUE, NAVY, WHITE = (0.9, 0.7, 0.2), (0.98, 0.82, 0.1), (0.95, 0.35, 0.6), (0.1, 0.6, 0.25), (0.1, 0.65, 0.63), (0.15, 0.4, 0.85), (0.06, 0.1, 0.3), (0.97, 0.96, 0.93)
ORANGE, PURPLE = (0.98, 0.5, 0.1), (0.45, 0.2, 0.6)


def log(*a):
    print('[rickshaw]', *a, flush=True)


class Part:
    """One mesh being built: faces carry a palette index (face int layer), smooth flag per face."""
    def __init__(self, name):
        self.name, self.bm, self.pal = name, bmesh.new(), []
        self.ci = self.bm.faces.layers.int.new('ci')

    def colour(self, faces, rgb, smooth=False):
        if rgb not in self.pal:
            self.pal.append(rgb)
        k = self.pal.index(rgb)
        for f in faces:
            f[self.ci] = k
            f.smooth = smooth

    def face(self, pts, rgb, smooth=False):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        self.colour([f], rgb, smooth)
        return f

    def box(self, lo, hi, rgb, skip=()):
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        P = lambda x, y, z: (x, y, z)
        quads = {
            'px': [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], 'nx': [P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)],
            'py': [P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], 'ny': [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)],
            'pz': [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], 'nz': [P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0)],
        }
        return [self.face(q, rgb) for k, q in quads.items() if k not in skip]

    def tube(self, p0, p1, r, rgb, seg=6, caps=True):
        p0, p1 = Vector(p0), Vector(p1)
        d = (p1 - p0).normalized()
        a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(a).normalized(); v = d.cross(u).normalized()
        ring = lambda c: [c + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        A, B = ring(p0), ring(p1)
        for k in range(seg):
            k2 = (k + 1) % seg
            self.face([A[k], A[k2], B[k2], B[k]], rgb, smooth=True)
        if caps:
            self.face(list(reversed(A)), rgb); self.face(B, rgb)

    def poly(self, pts, r, rgb, seg=6):
        for a, b in zip(pts, pts[1:]):
            self.tube(a, b, r, rgb, seg, caps=False)

    def disc(self, c, axis, r, rgb, seg=16, thick=0.0):
        c, n = Vector(c), Vector(axis).normalized()
        a = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
        u = n.cross(a).normalized(); v = n.cross(u).normalized()
        pts = [c + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        if thick:
            off = n * thick / 2
            self.face([p + off for p in pts], rgb); self.face([p - off for p in reversed(pts)], rgb)
            for k in range(seg):
                k2 = (k + 1) % seg
                self.face([pts[k] - off, pts[k2] - off, pts[k2] + off, pts[k] + off], rgb, smooth=True)
        else:
            self.face(pts, rgb); self.face(list(reversed(pts)), rgb)

    def cone(self, tip, base, r, rgb, seg=6):
        tip, base = Vector(tip), Vector(base)
        d = (tip - base).normalized(); a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(a).normalized(); v = d.cross(u).normalized()
        ring = [base + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        for k in range(seg):
            self.face([ring[k], ring[(k + 1) % seg], tip], rgb, smooth=True)
        self.face(list(reversed(ring)), rgb)

    def surface(self, F, nu, nv, colfn, smooth=True, flip=False):
        """F(s, t) -> (x, y, z) over s, t in [0, 1]; colfn(s, t) -> rgb at the face centre."""
        G = [[Vector(F(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv):
                q = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]]
                if flip:
                    q.reverse()
                self.face(q, colfn((i + 0.5) / nu, (j + 0.5) / nv), smooth)

    def panel(self, origin, du, dv, nu, nv, colfn):
        """A flat picture: origin + s du + t dv, coloured per face by colfn(s, t)."""
        o, du, dv = Vector(origin), Vector(du), Vector(dv)
        self.surface(lambda s, t: o + du * s + dv * t, nu, nv, colfn, smooth=False)

    def finish(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        ci = [p for p in me.attributes['ci'].data]
        ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        for p, c in zip(me.polygons, ci):
            rgb = self.pal[c.value]
            for li in p.loop_indices:
                ca.data[li].color_srgb = (rgb[0], rgb[1], rgb[2], 1.0)
        me.color_attributes.active_color = ca
        me.attributes.remove(me.attributes['ci'])
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.new(self.name + 'Mat'); me.materials.append(m)
        self.bm.free()
        return ob


# ---------------------------------------------------------------- pictures (rickshaw art), s across (left to right as seen), t up
def peacock_art(s, t):
    x, y = s * 2.6, t                            # panel aspect about 2.6 : 1
    # yellow and red frame
    if s < 0.035 or s > 0.965 or t < 0.08 or t > 0.92:
        return RED if (int(s * 60) + int(t * 20)) % 2 else YELLOW
    # tail fan: a half disc of eye feathers behind the bird
    cx, cy = 1.45, 0.22
    d = math.hypot(x - cx, (y - cy) * 1.25)
    if d < 0.62 and y > 0.16:
        a = math.atan2(y - cy, x - cx)
        ring = (d * 9) % 1.0
        spoke = (a * 9 / math.pi) % 1.0
        if 0.35 < spoke < 0.65 and 0.3 < ring < 0.75 and d > 0.18:
            return NAVY if ring < 0.5 else GOLD
        return GREEN if (int(d * 9) % 2) else TEAL
    # body and neck
    if math.hypot((x - 1.12) / 0.2, (y - 0.33) / 0.14) < 1:
        return BLUE
    if math.hypot((x - 0.98) / 0.07, (y - 0.55) / 0.2) < 1:
        return BLUE
    if math.hypot(x - 0.95, y - 0.76) < 0.055:
        return BLUE if math.hypot(x - 0.935, y - 0.775) > 0.018 else WHITE
    if 0.93 < x < 0.97 and 0.8 < y < 0.9 and int(x * 120) % 2:
        return GOLD                              # crest
    if 0.86 < x < 0.9 and 0.74 < y < 0.77:
        return ORANGE                            # beak
    # flowers in the corners and along the bottom
    for fx, fy, fc in ((0.28, 0.7, PINK), (0.45, 0.3, RED), (2.3, 0.72, PINK), (2.1, 0.3, PURPLE), (0.25, 0.25, ORANGE), (2.42, 0.28, RED)):
        fd = math.hypot(x - fx, y - fy)
        if fd < 0.035:
            return YELLOW
        if fd < 0.1 + 0.03 * math.cos(6 * math.atan2(y - fy, x - fx)):
            return fc
    if y < 0.2 and abs(math.sin(x * 7)) < 0.25:
        return GREEN                             # leaves
    return (0.08, 0.16, 0.42) if y > 0.5 else (0.1, 0.24, 0.5)


def diamonds(s, t):                          # the tin panel facing the rider
    if t < 0.12 or t > 0.88:
        return GOLD
    k = (int(s * 14) + int(t * 4)) % 4
    return (RED, YELLOW, GREEN, BLUE)[k] if (abs((s * 14) % 1 - 0.5) + abs((t * 4) % 1 - 0.5)) < 0.5 else WHITE


def lining(s, t):                            # hood lining: stripes and a border
    if s < 0.12:
        return RED if int(t * 24) % 2 else YELLOW
    return (DEEPRED, (0.9, 0.85, 0.75), DEEPRED, NAVY)[int(t * 16) % 4]


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    paint, trim = Part('Paint'), Part('Trim')

    # ------------------------------------------------ bicycle front
    fx, fy = WF
    head_lo, head_hi = Vector((0.74, 0, 0.86)), Vector((0.71, 0, 1.06))
    for sy in (-0.055, 0.055):
        trim.tube((fx, sy, R), (head_lo.x + 0.01, sy * 0.6, head_lo.z), 0.016, CHROME)               # fork legs
    trim.tube((fx, -0.06, R), (fx, 0.06, R), 0.012, STEEL)                                          # front axle
    trim.tube(head_lo, head_hi, 0.028, NAVY)                                                         # head tube
    trim.tube(head_hi, (0.72, 0, 1.2), 0.018, CHROME)                                                # stem
    bar = [(0.64, 0.33, 1.2), (0.72, 0.3, 1.23), (0.76, 0.15, 1.24), (0.76, -0.15, 1.24), (0.72, -0.3, 1.23), (0.64, -0.33, 1.2)]
    trim.poly(bar, 0.014, CHROME)
    for sy in (1, -1):
        trim.tube((0.66, sy * 0.33, 1.2), (0.56, sy * 0.34, 1.19), 0.02, RED)                        # grips
        trim.tube((0.72, sy * 0.3, 1.23), (0.7, sy * 0.36, 1.42), 0.006, CHROME)                     # mirror stalks
        trim.disc((0.7, sy * 0.365, 1.45), (1, 0, 0.2), 0.045, CHROME, seg=10, thick=0.01)           # mirrors
        trim.tube((0.68, sy * 0.36, 1.42), (0.66, sy * 0.36, 1.62), 0.005, STEEL)                    # flag poles
        trim.face([(0.66, sy * 0.36, 1.62), (0.66, sy * 0.36, 1.52), (0.52, sy * 0.36, 1.57)], GREEN if sy > 0 else RED)
        trim.face([(0.52, sy * 0.36, 1.57), (0.66, sy * 0.36, 1.52), (0.66, sy * 0.36, 1.62)], GREEN if sy > 0 else RED)
    trim.disc((0.77, 0.12, 1.27), (0, 0, 1), 0.03, CHROME, seg=10, thick=0.025)                       # bell
    for k in range(7):                                                                               # plastic flowers on the bar
        a = k / 6
        p = Vector((0.76, -0.14 + 0.28 * a, 1.255))
        trim.disc(p, (1, 0, 0.3), 0.022, (PINK, YELLOW, RED, ORANGE)[k % 4], seg=6)
    # front mudguard
    trim.surface(lambda s, t: (fx + (R + 0.05) * math.cos(math.radians(30 + 120 * s)), -0.05 + 0.1 * t, R + (R + 0.05) * math.sin(math.radians(30 + 120 * s))), 10, 1, lambda s, t: BLACK, smooth=True)
    trim.surface(lambda s, t: (fx + (R + 0.05) * math.cos(math.radians(30 + 120 * s)), 0.05 - 0.1 * t, R + (R + 0.05) * math.sin(math.radians(30 + 120 * s))), 10, 1, lambda s, t: BLACK, smooth=True)
    # frame: top tube, down tube, seat post, a long spine back to the carriage
    crank = Vector((0.2, 0, 0.38))
    trim.tube((0.72, 0, 1.0), (0.17, 0, 0.9), 0.022, NAVY)
    trim.tube(head_lo, crank, 0.024, NAVY)
    trim.tube(crank, (0.14, 0, 0.94), 0.02, NAVY)
    trim.tube(crank, (-0.38, 0, 0.47), 0.026, NAVY)
    # saddle on two springs
    trim.box((0.04, -0.1, 0.97), (0.26, 0.1, 1.03), LEATHER)                                       # top at 1.03 m, as the old seat
    trim.box((0.22, -0.05, 0.97), (0.32, 0.05, 1.02), LEATHER)
    for sy in (-0.06, 0.06):
        trim.tube((0.08, sy, 0.92), (0.08, sy, 0.97), 0.018, CHROME)
    trim.tube((0.14, -0.07, 0.93), (0.14, 0.07, 0.93), 0.01, CHROME)
    # crank, chainring, pedals, chain (right side = -y)
    trim.disc(crank + Vector((0, -0.06, 0)), (0, 1, 0), 0.1, STEEL, seg=16, thick=0.008)
    trim.tube(crank + Vector((0, -0.075, 0)), crank + Vector((0, 0.075, 0)), 0.014, STEEL)
    for sy, ang in ((-1, 0.6), (1, 0.6 + math.pi)):
        e = crank + Vector((0.16 * math.cos(ang), sy * 0.08, 0.16 * math.sin(ang)))
        trim.tube(crank + Vector((0, sy * 0.075, 0)), e, 0.01, CHROME)
        trim.box(e + Vector((-0.05, sy * 0.01, -0.012)), e + Vector((0.05, sy * 0.1, 0.012)), BLACK)
    spr = Vector((WR[0], -0.07, R))
    trim.disc(spr, (0, 1, 0), 0.045, STEEL, seg=10, thick=0.006)
    for dz in (0.098, -0.098):
        trim.tube(crank + Vector((0, -0.065, dz)), spr + Vector((0, 0.005, dz * 0.46)), 0.006, BLACK, seg=4, caps=False)

    # ------------------------------------------------ carriage frame, axle, springs, footboard
    rx, ry = WR
    trim.tube((rx, -ry - 0.02, R), (rx, ry + 0.02, R), 0.02, STEEL)                                  # rear axle
    for sy in (1, -1):
        trim.tube((-0.38, sy * 0.06, 0.47), (-0.5, sy * 0.42, 0.52), 0.02, NAVY)                     # fork of the spine
        trim.tube((-0.5, sy * 0.42, 0.52), (-1.18, sy * 0.42, 0.52), 0.022, NAVY)                    # side rails
        trim.box((rx - 0.28, sy * 0.4 - 0.03, R + 0.03), (rx + 0.28, sy * 0.4 + 0.03, R + 0.06), STEEL)  # leaf spring
        trim.box((rx - 0.03, sy * 0.4 - 0.03, R), (rx + 0.03, sy * 0.4 + 0.03, 0.52), STEEL)
        # rear mudguards: a quarter shell over each wheel
        wy = sy * ry
        paint.surface(lambda s, t, wy=wy: (rx + (R + 0.06) * math.cos(math.radians(20 + 140 * s)), wy + 0.06 - 0.12 * t, R + (R + 0.06) * math.sin(math.radians(20 + 140 * s))), 12, 2, lambda s, t: WHITE, smooth=True)  # underside
        paint.surface(lambda s, t, wy=wy: (rx + (R + 0.06) * math.cos(math.radians(20 + 140 * s)), wy - 0.06 + 0.12 * t, R + (R + 0.06) * math.sin(math.radians(20 + 140 * s))), 12, 2, lambda s, t: WHITE, smooth=True)
    trim.tube((-0.5, -0.42, 0.52), (-0.5, 0.42, 0.52), 0.02, NAVY)
    trim.tube((-1.18, -0.42, 0.52), (-1.18, 0.42, 0.52), 0.02, NAVY)
    trim.box((-0.52, -0.42, 0.5), (-0.2, 0.42, 0.535), WOOD)                                         # footboard
    trim.box((-0.22, -0.42, 0.535), (-0.2, 0.42, 0.58), GOLD)

    # ------------------------------------------------ seat box, bench, backrest, armrests
    bx0, bx1, by, bz0, bz1 = -1.15, -0.52, 0.55, 0.54, 0.9
    paint.box((bx0, -by, bz0), (bx1, by, bz1), WHITE, skip=('pz', 'nz'))                             # sides (the rickshaw's colour)
    trim.box((bx0 + 0.01, -by + 0.01, bz0), (bx1 - 0.01, by - 0.01, bz0 + 0.01), BLACK)
    for z in (0.6, 0.84):                                                                            # chrome strips along the sides
        for sy in (1, -1):
            trim.box((bx0, sy * by - 0.004, z), (bx1, sy * by + 0.004, z + 0.02), CHROME)
    trim.panel((bx1 + 0.006, -by + 0.02, bz0 + 0.02), (0, 2 * by - 0.04, 0), (0, 0, bz1 - bz0 - 0.04), 28, 7, diamonds)  # tin panel (faces the rider: du x dv = +x)
    # bench cushion (piped), backrest
    trim.box((-1.12, -0.56, bz1), (-0.5, 0.56, 0.975), RED)
    trim.box((-0.52, -0.565, 0.955), (-0.49, 0.565, 0.98), WHITE)
    trim.surface(lambda s, t: (-1.1 + 0.05 * t, -0.55 + 1.1 * s, 0.975 + 0.3 * t), 8, 4, lambda s, t: RED if int(s * 8) % 2 else DEEPRED, smooth=False)  # padded backrest (front)
    trim.box((-1.2, -0.56, 0.9), (-1.12, 0.56, 1.28), DEEPRED)
    for sy in (1, -1):
        trim.tube((-1.12, sy * 0.58, 1.17), (-0.55, sy * 0.58, 1.12), 0.018, CHROME)                 # armrests
        trim.tube((-0.57, sy * 0.58, 1.12), (-0.57, sy * 0.56, 0.9), 0.014, CHROME)
    # back panel art (peacock) and a municipal plate under it
    trim.panel((bx0 - 0.006, 0.5, 0.56), (0, -1.0, 0), (0, 0, 0.38), 52, 20, peacock_art)  # faces -x (backwards); s runs from the viewer's left
    trim.box((bx0 - 0.03, -0.12, 0.44), (bx0 - 0.01, 0.12, 0.53), WHITE)
    trim.box((bx0 - 0.035, -0.1, 0.46), (bx0 - 0.03, 0.1, 0.51), (0.15, 0.2, 0.25))
    for sy in (1, -1):
        trim.disc((bx0 - 0.012, sy * 0.42, 0.62), (-1, 0, 0), 0.035, RED, seg=8)                      # reflectors

    # ------------------------------------------------ the hood: hoops, shell (outside: the rickshaw's colour), lining, band, tassels
    piv = Vector((-1.0, 0, 1.17))
    def hood(s, t, inset=0.0):
        # s: 0 front hoop .. 1 back; t: 0 right side .. 1 left side over the top
        x = -0.46 - 0.76 * s ** 1.15
        w = 0.62 - 0.03 * s - inset
        h = 0.74 - 0.16 * s ** 2 - inset
        a = math.pi * t
        back = max(0.0, s - 0.82) / 0.18                                                            # the back curves down
        return (x - 0.08 * back * math.sin(a), -w * math.cos(a), piv.z + h * math.sin(a) * (1 - 0.35 * back))
    paint.surface(lambda s, t: hood(s, t), 12, 16, lambda s, t: WHITE, smooth=True, flip=True)
    trim.surface(lambda s, t: hood(s, t, 0.012), 12, 16, lining, smooth=True)
    # back cap: close the last hoop down to the backrest
    last = [Vector(hood(1.0, j / 16)) for j in range(17)]
    for j in range(16):
        paint.face([last[j], last[j + 1], (-1.24, 0, 1.3)], WHITE, smooth=True)
        paint.face([(-1.245, 0, 1.3), last[j + 1] + Vector((-0.004, 0, 0)), last[j] + Vector((-0.004, 0, 0))], WHITE, smooth=True)
        trim.face([(-1.22, 0, 1.3), last[j + 1] + Vector((0.01, 0, -0.01)), last[j] + Vector((0.01, 0, -0.01))], DEEPRED)
    # hoops (ribs) and the folding struts
    for s in (0.0, 0.33, 0.66):
        pts = [Vector(hood(s, j / 12)) + Vector((0, 0, 0.004)) for j in range(13)]
        trim.poly(pts, 0.012, BLACK, seg=5)
    for sy in (1, -1):
        trim.tube((-0.46, sy * 0.62, piv.z), (-0.98, sy * 0.6, 1.17), 0.012, CHROME)
        trim.tube((-0.98, sy * 0.6, 1.17), (-1.12, sy * 0.58, 0.95), 0.012, CHROME)
    # front band: a patterned strip along the front hoop, with a fringe of tassels
    centre = Vector((-0.46, 0, piv.z))
    def band(s, t):                          # from the front hoop inwards (towards the hoop's centre) by 9 cm
        p = Vector(hood(0, t))
        return p + Vector((0.01, 0, 0)) - (p - centre).normalized() * 0.09 * s
    trim.surface(band, 2, 24, lambda s, t: (YELLOW, RED, GREEN, BLUE)[int(t * 24) % 4], smooth=False)
    trim.surface(band, 2, 24, lambda s, t: (YELLOW, RED, GREEN, BLUE)[int(t * 24) % 4], smooth=False, flip=True)
    for k in range(1, 14):
        p = Vector(hood(0, k / 14)) + Vector((0.015, 0, 0))
        trim.tube(p, p + Vector((0, 0, -0.08)), 0.004, GOLD, seg=4, caps=False)
        trim.cone(p + Vector((0, 0, -0.16)), p + Vector((0, 0, -0.08)), 0.022, (RED, YELLOW, PINK, GREEN, ORANGE)[k % 5], seg=6)

    for P in (paint, trim):
        P.finish()

    # extras (three.js axes: z = -Blender y)
    allv = [o.matrix_world @ v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
    bounds = [[round(min(p.x for p in allv), 3), round(min(p.z for p in allv), 3), round(min(-p.y for p in allv), 3)],
              [round(max(p.x for p in allv), 3), round(max(p.z for p in allv), 3), round(max(-p.y for p in allv), 3)]]
    ex = dict(wheelR=R, wheelW=0.05, wheelPos=[[WF[0], R, 0.0], [WR[0], R, -WR[1]], [WR[0], R, WR[1]]], head=[], tail=[], plates=None,
              seats=[[0.15, 0.03, 0], [-0.8, 0.47, 0.27], [-0.8, 0.47, -0.27]], bounds=bounds)
    bpy.context.scene['dhaka_vehicle'] = json.dumps(ex)
    report = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}
    log('triangles', report, 'total', sum(report.values()))
    log('extras', ex)
    for o in bpy.context.scene.objects:
        o.select_set(o.type == 'MESH')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT', export_extras=True,
                              export_vertex_color='ACTIVE', export_animations=False, export_cameras=False, export_lights=False)
    log('wrote', OUT, os.path.getsize(OUT), 'bytes')


main()
