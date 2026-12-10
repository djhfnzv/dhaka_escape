"""Procedural character builder for the Dhaka game (Blender 5.x, background mode).

Builds from nothing (no downloaded assets, no add-ons) and exports:
  game/assets/characters/human_m.glb   adult man, 1.70 m
  game/assets/characters/human_f.glb   adult woman, 1.58 m
  game/assets/characters/nishi.glb     night spirit (Float, Attack)
and renders QA previews into docs/previews/.

Run (from anywhere):
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup ^
      --python D:\\gameBuild\\tools\\blender\\make_characters.py -- [--no-previews] [--only m,f,n]

Conventions: metres, feet at the origin, the character faces Blender -Y (= glTF +Z),
character's left is +X. Everything is deterministic (fixed seeds only).
"""
import bpy, math, os, sys, random, bisect, runpy
import numpy as np
from math import sin, cos, pi, radians, sqrt, atan2, exp, asin, copysign
from mathutils import Vector, Matrix, Quaternion, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(ROOT, 'game', 'assets', 'characters')
PREV_DIR = os.path.join(ROOT, 'docs', 'previews')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
NO_PREVIEWS = '--no-previews' in ARGS
ONLY = None
if '--only' in ARGS:
    ONLY = set(ARGS[ARGS.index('--only') + 1].split(','))
FPS = 30

BONES = ['Hips', 'Spine', 'Chest', 'Neck', 'Head',
         'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Hand.L',
         'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Hand.R',
         'UpperLeg.L', 'LowerLeg.L', 'Foot.L', 'UpperLeg.R', 'LowerLeg.R', 'Foot.R']


# ============================================================================ small maths
def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smoothstep(e0, e1, x):
    if e0 == e1:
        return 1.0 if x >= e1 else 0.0
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def gauss(x, s):
    return exp(-0.5 * (x / s) ** 2)


def wrap_pi(a):
    return (a + pi) % (2 * pi) - pi


def P(x, f, z):
    """Character space (x = character's left, f = forward, z = up) to Blender world."""
    return Vector((x, -f, z))


def srgb_to_lin(c):
    return ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92


def hexcol(h):
    return tuple(srgb_to_lin(((h >> s) & 255) / 255.0) for s in (16, 8, 0))


class Table:
    """Rows (key, v1, v2, ...) sorted by key; smooth cubic (Catmull-Rom) interpolation, clamped ends."""

    def __init__(self, rows):
        rows = sorted(rows, key=lambda r: r[0])
        self.z = [float(r[0]) for r in rows]
        self.v = [[float(x) for x in r[1:]] for r in rows]
        self.n = len(rows)

    def __call__(self, z):
        zs, vs, n = self.z, self.v, self.n
        if z <= zs[0]:
            return list(vs[0])
        if z >= zs[-1]:
            return list(vs[-1])
        i = bisect.bisect_right(zs, z) - 1
        z0, z1 = zs[i], zs[i + 1]
        h = z1 - z0
        t = (z - z0) / h
        t2, t3 = t * t, t * t * t
        out = []
        for k in range(len(vs[0])):
            p0, p1 = vs[i][k], vs[i + 1][k]
            m0 = (vs[i + 1][k] - vs[i - 1][k]) / (zs[i + 1] - zs[i - 1]) if i > 0 else (p1 - p0) / h
            m1 = (vs[i + 2][k] - vs[i][k]) / (zs[i + 2] - zs[i]) if i + 2 < n else (p1 - p0) / h
            # limit tangents a little to avoid overshoot between flat neighbours
            sl = (p1 - p0) / h
            if sl == 0:
                m0 = m1 = 0.0
            out.append((2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * h * m0 +
                       (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * h * m1)
        return out


def sexy2(phi, W, F, B, nf, nb):
    """Superellipse cross-section. phi = 0 front, +pi/2 = +x. Returns (x, f)."""
    s, c = sin(phi), cos(phi)
    n = nf if c >= 0 else nb
    e = 2.0 / n
    x = W * copysign(abs(s) ** e, s)
    f = (F if c >= 0 else B) * copysign(abs(c) ** e, c)
    return x, f


def chain(x, joints, bones, widths):
    t = [smoothstep(j - b, j + b, x) for j, b in zip(joints, widths)]
    w = {}
    for i, bn in enumerate(bones):
        a = t[i - 1] if i > 0 else 1.0
        c = 1.0 - t[i] if i < len(t) else 1.0
        v = a * c
        if v > 1e-5:
            w[bn] = w.get(bn, 0.0) + v
    return w


def wscale(w, s):
    return {k: v * s for k, v in w.items()}


def wadd(a, b):
    out = dict(a)
    for k, v in b.items():
        out[k] = out.get(k, 0.0) + v
    return out


def catmull(pts, sub):
    """Catmull-Rom resample of a list of tuples (open curve)."""
    out = []
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[max(i - 1, 0)]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[min(i + 2, n - 1)]
        for k in range(sub):
            t = k / sub
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 +
                                    (-a + 3 * b - 3 * c + d) * t3) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(tuple(pts[-1]))
    return out


# ============================================================================ mesh builder
class MB:
    def __init__(self):
        self.v, self.w, self.uv, self.f, self.fm = [], [], [], [], []

    def vert(self, co, w, uv=(0.02, 0.02)):
        self.v.append(Vector(co))
        self.w.append(w)
        self.uv.append(uv)
        return len(self.v) - 1

    def face(self, idx, m=0):
        idx = tuple(dict.fromkeys(idx))
        if len(idx) >= 3:
            self.f.append(idx)
            self.fm.append(m)

    def bridge(self, A, B, m=0, closed=True):
        n = len(A)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            self.face((A[i], A[j], B[j], B[i]), m)

    def cap_end(self, ring, pole, m=0):
        n = len(ring)
        for i in range(n):
            self.face((ring[i], ring[(i + 1) % n], pole), m)

    def cap_start(self, ring, pole, m=0):
        n = len(ring)
        for i in range(n):
            self.face((ring[(i + 1) % n], ring[i], pole), m)

    def tris(self):
        return sum(len(f) - 2 for f in self.f)


def build_object(name, mb, mats, rig, uv=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in mb.v], [], mb.f)
    me.polygons.foreach_set('material_index', mb.fm)
    for m in mats:
        me.materials.append(m)
    if uv:
        uvl = me.uv_layers.new(name='UVMap')
        flat = []
        for poly in me.polygons:
            us = [mb.uv[me.loops[li].vertex_index] for li in poly.loop_indices]
            umin = min(u for u, v in us)
            umax = max(u for u, v in us)
            if umax - umin > 0.5:   # seam across the back of the head: wrap
                us = [(u + 1.0 if u < 0.5 else u, v) for u, v in us]
            for u, v in us:
                flat += [u, v]
        uvl.data.foreach_set('uv', flat)
    me.shade_smooth()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = rig
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    groups = {b.name: ob.vertex_groups.new(name=b.name) for b in rig.data.bones}
    for i, w in enumerate(mb.w):
        items = sorted(((k, v) for k, v in w.items() if v > 1e-4), key=lambda kv: (-kv[1], kv[0]))[:4]
        tot = sum(v for k, v in items) or 1.0
        for k, v in items:
            groups[k].add([i], v / tot, 'REPLACE')
    return ob


# ============================================================================ materials & textures
def make_image(name, w, h, rgb):
    """rgb: numpy (h, w, 3) in sRGB 0..1, row 0 = bottom."""
    img = bpy.data.images.new(name, w, h, alpha=False)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[:, :, :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.file_format = 'PNG'
    img.pack()
    return img


def make_mat(name, hexc, rough=0.85, tex=None, double=False, emit=None):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    col = hexcol(hexc) + (1.0,)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0
    m.diffuse_color = col
    m.roughness = rough
    m.use_backface_culling = not double
    if tex is not None:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = tex
        tn.interpolation = 'Linear'
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[7].default_value = col
        nt.links.new(tn.outputs['Color'], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = col
    if emit is not None:
        bsdf.inputs['Emission Color'].default_value = hexcol(emit) + (1.0,)
        bsdf.inputs['Emission Strength'].default_value = 4.0
    return m


def face_texture(S):
    """Multiplicative face detail (white = no change): lips, lash lines, nostrils.
    Mapped with u = 0.5 + 0.48 sin(phi/2), v = z / TEX_H (head-local z from the chin)."""
    Wt, Ht = 512, 256
    u = (np.arange(Wt) + 0.5) / Wt
    v = (np.arange(Ht) + 0.5) / Ht
    U, V = np.meshgrid(u, v)
    Z = V * S['tex_h']
    s = np.clip((U - 0.5) / 0.48, -1, 1)
    phi = 2 * np.arcsin(s)
    X = np.zeros_like(Z)
    for j in range(Ht):
        cf, F, B, W, nf = S['head'](Z[j, 0])
        sp = np.sin(phi[j])
        X[j] = W * np.sign(sp) * np.abs(sp) ** (2.0 / nf)
    front = np.cos(phi) > 0.2
    ax = np.abs(X)
    col = np.ones((Ht, Wt, 3))

    def apply(mask, rgb):
        mask = np.clip(mask, 0, 1) * front
        for k in range(3):
            col[:, :, k] *= 1 - mask * (1 - rgb[k])

    def band(d, half, soft):
        return np.clip((half + soft - np.abs(d)) / soft, 0, 1)

    lz, lw = S['lip_z'], S['lip_w']
    xn = np.clip(ax / lw, 0, 1.5)
    inside = np.clip(1 - xn ** 2, 0, 1)
    zline = lz + 0.0007 * xn ** 2                                   # mouth line, corners slightly up
    # vermilion borders: upper with a cupid's bow, lower fuller in the middle
    zu = zline + S['lip_h_up'] * inside ** 0.65 - 0.0011 * np.exp(-0.5 * (ax / 0.0035) ** 2)         + 0.0006 * np.exp(-0.5 * ((ax - 0.0055) / 0.003) ** 2)
    zd = zline - S['lip_h_lo'] * inside ** 0.55
    soft = 0.0007
    up = np.clip((zu - Z) / soft, 0, 1) * np.clip((Z - zline) / soft + 1, 0, 1) * (xn < 1.0)
    lo = np.clip((Z - zd) / soft, 0, 1) * np.clip((zline - Z) / soft + 1, 0, 1) * (xn < 1.0)
    apply(up, S['lip_col_up'])
    apply(lo, S['lip_col_lo'])
    apply(band(Z - zline, 0.00035, 0.0006) * np.clip((1.02 - xn) / 0.12, 0, 1), (0.50, 0.34, 0.32))
    # lash lines / lid creases around each eye
    ex, ez = S['eye_pos']
    erx, erz = S['eye_r'][0], S['eye_r'][2]
    xr = (ax - ex) / (erx * 0.96)
    inside = np.clip(1 - xr ** 2, 0, 1)
    zl = ez + S['lid_h'] * np.sqrt(inside)
    wing = S.get('wing', 0.0)
    lash = band(Z - zl - 0.0004, S['lash_w'] * 0.5, 0.0007) * ((np.abs(xr) < 1.0) | ((xr > 0) & (xr < 1.0 + wing)))
    apply(lash, (0.22, 0.16, 0.15))
    crease = band(Z - (ez + S['lid_h'] * 1.55 * np.sqrt(inside) + 0.0015), 0.0006, 0.0008) * (np.abs(xr) < 0.95)
    apply(crease * 0.45, (0.62, 0.48, 0.44))
    lower = band(Z - (ez - S['lid_h'] * 0.85 * np.sqrt(inside) - 0.0006), 0.0005, 0.0007) * (np.abs(xr) < 0.85)
    apply(lower * 0.5, (0.55, 0.42, 0.40))
    # nostrils (seen from the front/below)
    nx, nz = S['nostril']
    apply(0.35 * np.clip((0.0026 - np.hypot(ax - nx, (Z - nz) * 1.6)) / 0.0012, 0, 1), (0.55, 0.42, 0.40))
    # soft shading under the brow ridge and beside the nose
    apply(0.25 * np.exp(-0.5 * (((ax - ex) / 0.018) ** 2 + ((Z - ez - 0.013) / 0.004) ** 2)), (0.80, 0.70, 0.66))
    return make_image('FaceTex_' + S['sex'], Wt, Ht, col)


def eye_texture():
    n = 64
    u = (np.arange(n) + 0.5) / n
    U, V = np.meshgrid(u, u)
    r = np.hypot(U - 0.5, V - 0.5)
    col = np.ones((n, n, 3)) * np.array([0.93, 0.91, 0.88])
    iris = np.clip((0.215 - r) / 0.015, 0, 1)[..., None]
    ir = np.array([0.30, 0.17, 0.08]) * (0.70 + 0.30 * np.clip(r / 0.21, 0, 1))[..., None]
    col = col * (1 - iris) + ir * iris
    pupil = np.clip((0.085 - r) / 0.012, 0, 1)[..., None]
    col = col * (1 - pupil) + np.array([0.03, 0.02, 0.02]) * pupil
    hl = np.clip((0.035 - np.hypot(U - 0.56, V - 0.57)) / 0.01, 0, 1)[..., None]
    col = col * (1 - hl) + hl
    return make_image('EyeTex', n, n, col)


def check_texture():
    """Gamchha check: bright base, two-tone stripes (multiplies the Hat colour). Pixel (3,3) stays white."""
    n = 64
    i = np.arange(n)
    a = ((i % 16) >= 7) & ((i % 16) <= 11)
    b = (i % 16) == 13
    su = np.where(a, 0.42, np.where(b, 0.70, 1.0))
    U = su[None, :]
    V = su[:, None]
    m = np.minimum(U, V) * np.where((U < 1) & (V < 1), 0.75, 1.0)
    col = np.repeat(m[..., None], 3, axis=2)
    return make_image('CheckTex', n, n, col)


# ============================================================================ body specification
MAN_HEAD = [  # z (from chin), centre f, front half-depth, back half-depth, half-width, front exponent
    (0.000, 0.040, 0.018, 0.018, 0.012, 2.2),
    (0.012, 0.031, 0.043, 0.036, 0.034, 2.3),
    (0.030, 0.019, 0.064, 0.040, 0.051, 2.4),
    (0.048, 0.008, 0.075, 0.042, 0.060, 2.5),
    (0.064, 0.002, 0.083, 0.052, 0.064, 2.5),
    (0.080, 0.000, 0.090, 0.073, 0.067, 2.5),
    (0.098, 0.000, 0.087, 0.090, 0.0705, 2.5),
    (0.116, 0.000, 0.084, 0.097, 0.0725, 2.5),
    (0.132, 0.000, 0.085, 0.101, 0.0735, 2.5),
    (0.148, 0.000, 0.087, 0.103, 0.0745, 2.4),
    (0.165, -0.001, 0.083, 0.104, 0.0750, 2.3),
    (0.182, -0.003, 0.075, 0.100, 0.0730, 2.2),
    (0.198, -0.005, 0.064, 0.091, 0.0680, 2.1),
    (0.212, -0.007, 0.050, 0.080, 0.0600, 2.05),
    (0.222, -0.009, 0.034, 0.062, 0.0460, 2.0),
    (0.228, -0.011, 0.018, 0.040, 0.0280, 2.0),
]
HEAD_ROWS_M = [0.012, 0.030, 0.042, 0.051, 0.058, 0.064, 0.070, 0.0765, 0.083, 0.090, 0.098,
               0.107, 0.116, 0.124, 0.132, 0.141, 0.151, 0.163, 0.177, 0.192, 0.205, 0.216, 0.2245]
HEAD_COLS = [radians(a) for a in (-155, -130, -108, -90, -73, -58, -45, -33, -22, -12, -5, 0, 5, 12, 22, 33, 45,
                                  58, 73, 90, 108, 130, 155, 180)]


def make_spec(sex):
    S = dict(sex=sex)
    if sex == 'm':
        S.update(name='human_m', H=1.70, hip=(0.092, 0.92), knee=(0.090, -0.006, 0.495),
                 ankle=(0.088, 0.010, 0.082), toe=(0.100, 0.150, 0.022),
                 spine_z=(0.95, 1.05, 1.22, 1.455, 1.555), chin_z=1.47, head_h=0.230,
                 shoulder=(0.176, 0.0, 1.398), clav=(0.030, 0.0, 1.395),
                 alpha=14.0, Lu=0.285, Lf=0.250, zb=0.84, loop_rise=0.035, zc=0.795, hip_max_z=0.89)
        S['torso'] = Table([  # Z, half-width, front, back, centre f, exponent
            (0.84, 0.163, 0.092, 0.108, 0.0, 2.35), (0.90, 0.170, 0.094, 0.114, 0.0, 2.35),
            (0.96, 0.164, 0.095, 0.108, 0.0, 2.35), (1.02, 0.153, 0.097, 0.095, 0.0, 2.35),
            (1.08, 0.150, 0.099, 0.090, 0.0, 2.35), (1.15, 0.155, 0.101, 0.092, 0.0, 2.35),
            (1.22, 0.162, 0.104, 0.097, 0.0, 2.35), (1.29, 0.168, 0.106, 0.102, 0.0, 2.35),
            (1.35, 0.180, 0.096, 0.102, 0.0, 2.4), (1.395, 0.192, 0.074, 0.094, 0.0, 2.6),
            (1.425, 0.168, 0.056, 0.078, 0.0, 2.4), (1.45, 0.098, 0.050, 0.064, 0.002, 2.1),
            (1.468, 0.064, 0.050, 0.057, 0.003, 2.0),
            (1.485, 0.059, 0.050, 0.056, 0.004, 2.0), (1.52, 0.055, 0.047, 0.053, 0.006, 2.0),
            (1.56, 0.052, 0.042, 0.050, 0.008, 2.0)])
        S['torso_rows'] = [0.90, 0.96, 1.02, 1.08, 1.15, 1.22, 1.29, 1.35, 1.395, 1.425, 1.45, 1.468, 1.495, 1.53, 1.56]
        S['bumps'] = [('front', 0.075, 1.29, 0.050, 0.045, 0.040, 0.010),   # pectorals
                      ('front', 0.0, 1.06, 0.070, 0.060, 0.060, 0.006),     # belly
                      ('back', 0.066, 0.885, 0.055, 0.060, 0.050, 0.018),   # buttocks
                      ('back', 0.085, 1.31, 0.045, 0.060, 0.060, 0.006)]    # shoulder blades
        S['legs'] = Table([  # Z, r_out, r_in, r_front, r_back
            (0.76, 0.088, 0.080, 0.085, 0.090), (0.66, 0.080, 0.071, 0.078, 0.080),
            (0.57, 0.067, 0.060, 0.066, 0.064), (0.51, 0.057, 0.054, 0.059, 0.053),
            (0.46, 0.052, 0.050, 0.054, 0.051), (0.40, 0.053, 0.050, 0.046, 0.060),
            (0.33, 0.050, 0.048, 0.042, 0.061), (0.25, 0.043, 0.041, 0.038, 0.049),
            (0.17, 0.035, 0.034, 0.032, 0.037), (0.11, 0.032, 0.032, 0.030, 0.033)])
        S['leg_rows'] = [0.76, 0.66, 0.57, 0.51, 0.46, 0.40, 0.33, 0.25, 0.17, 0.11]
        S['leg_cap'] = 0.075
        S['arms'] = Table([  # t along the arm from the shoulder joint, r_front, r_side
            (-0.012, 0.024, 0.024), (-0.004, 0.034, 0.034), (0.012, 0.042, 0.043), (0.040, 0.047, 0.050), (0.075, 0.046, 0.051),
            (0.115, 0.043, 0.046), (0.170, 0.041, 0.042), (0.240, 0.037, 0.037), (0.285, 0.035, 0.036),
            (0.325, 0.039, 0.040), (0.390, 0.036, 0.034), (0.460, 0.030, 0.026), (0.525, 0.026, 0.019),
            (0.550, 0.033, 0.017), (0.600, 0.042, 0.018), (0.645, 0.044, 0.015), (0.685, 0.040, 0.013),
            (0.718, 0.032, 0.011)])
        S['arm_rows'] = [-0.012, -0.004, 0.012, 0.040, 0.075, 0.115, 0.170, 0.240, 0.285, 0.325, 0.390, 0.460,
                         0.525, 0.550, 0.600, 0.645, 0.685, 0.718]
        S['arm_poles'] = (-0.018, 0.738)
        S['foot'] = Table([  # s from heel, half-width, top z, bottom z
            (0.010, 0.022, 0.055, 0.016), (0.030, 0.031, 0.075, 0.012), (0.065, 0.034, 0.088, 0.012),
            (0.105, 0.037, 0.078, 0.012), (0.150, 0.043, 0.060, 0.012), (0.195, 0.048, 0.042, 0.012),
            (0.230, 0.045, 0.033, 0.013), (0.250, 0.036, 0.027, 0.014)])
        S['foot_rows'] = [0.010, 0.030, 0.065, 0.105, 0.150, 0.195, 0.230, 0.250]
        S['foot_len'] = 0.262
        S['heel_f'] = -0.062
        S['head'] = Table(MAN_HEAD)
        S['head_rows'] = HEAD_ROWS_M
        S['eye_pos'] = (0.0325, 0.124)
        S['eye_r'] = (0.0150, 0.0105, 0.0080)
        S['nose'] = Table([(0.070, 0.000, 0.012), (0.077, 0.012, 0.010), (0.084, 0.028, 0.0115),
                           (0.092, 0.029, 0.0105), (0.102, 0.022, 0.009), (0.114, 0.015, 0.0085),
                           (0.126, 0.008, 0.009), (0.136, 0.004, 0.011), (0.146, 0.000, 0.013)])
        S['alae'] = 0.008
        S['alae_x'] = 0.0165
        S['alae_z'] = 0.082
        S['socket'] = 0.009
        S['lip_z'] = 0.0645
        S['lip_w'] = 0.0255
        S['lip_up'] = 0.0035
        S['lip_lo'] = 0.0045
        S['lip_h_up'] = 0.0060
        S['lip_h_lo'] = 0.0078
        S['lip_col_up'] = (0.80, 0.62, 0.60)
        S['lip_col_lo'] = (0.87, 0.68, 0.65)
        S['chin'] = 0.008
        S['lid_h'] = 0.0060
        S['lash_w'] = 0.0013
        S['nostril'] = (0.0085, 0.0795)
        S['brow'] = dict(x0=0.011, x1=0.058, z0=0.1445, zp=0.1505, z1=0.1455, th0=0.0068, th1=0.0035, lift=0.0028)
        S['ear'] = dict(z=0.122, f=-0.004, scale=1.0)
        S['tex_h'] = 0.24
    else:
        S.update(name='human_f', H=1.58, hip=(0.088, 0.855), knee=(0.084, -0.006, 0.460),
                 ankle=(0.080, 0.010, 0.075), toe=(0.090, 0.135, 0.020),
                 spine_z=(0.885, 0.985, 1.135, 1.355, 1.448), chin_z=1.365, head_h=0.215,
                 shoulder=(0.157, 0.0, 1.300), clav=(0.028, 0.0, 1.297),
                 alpha=14.0, Lu=0.265, Lf=0.232, zb=0.78, loop_rise=0.035, zc=0.737, hip_max_z=0.83)
        S['torso'] = Table([
            (0.78, 0.168, 0.090, 0.112, 0.0, 2.35), (0.83, 0.178, 0.093, 0.122, 0.0, 2.35),
            (0.89, 0.166, 0.090, 0.110, 0.0, 2.3), (0.95, 0.141, 0.084, 0.088, 0.0, 2.3),
            (1.00, 0.132, 0.082, 0.082, 0.0, 2.3), (1.06, 0.135, 0.086, 0.084, 0.0, 2.3),
            (1.12, 0.141, 0.089, 0.087, 0.0, 2.3), (1.19, 0.147, 0.089, 0.090, 0.0, 2.3),
            (1.25, 0.155, 0.084, 0.092, 0.0, 2.35), (1.295, 0.168, 0.068, 0.086, 0.0, 2.55),
            (1.325, 0.148, 0.052, 0.068, 0.0, 2.35), (1.348, 0.088, 0.046, 0.056, 0.002, 2.05),
            (1.366, 0.058, 0.045, 0.051, 0.003, 2.0),
            (1.385, 0.050, 0.044, 0.049, 0.004, 2.0), (1.42, 0.047, 0.041, 0.046, 0.006, 2.0),
            (1.455, 0.045, 0.036, 0.044, 0.008, 2.0)])
        S['torso_rows'] = [0.83, 0.89, 0.95, 1.00, 1.06, 1.12, 1.19, 1.25, 1.295, 1.325, 1.348, 1.366, 1.392, 1.425, 1.455]
        S['bumps'] = [('front', 0.073, 1.188, 0.042, 0.050, 0.034, 0.047),   # breasts
                      ('back', 0.068, 0.825, 0.055, 0.060, 0.050, 0.022),    # buttocks
                      ('back', 0.080, 1.22, 0.040, 0.050, 0.050, 0.004)]
        S['legs'] = Table([
            (0.70, 0.090, 0.083, 0.085, 0.088), (0.60, 0.078, 0.070, 0.074, 0.074),
            (0.52, 0.063, 0.057, 0.060, 0.058), (0.465, 0.053, 0.050, 0.054, 0.050),
            (0.42, 0.050, 0.048, 0.050, 0.050), (0.36, 0.050, 0.047, 0.043, 0.057),
            (0.29, 0.046, 0.044, 0.040, 0.055), (0.21, 0.038, 0.036, 0.035, 0.042),
            (0.14, 0.031, 0.030, 0.029, 0.032), (0.10, 0.029, 0.029, 0.027, 0.030)])
        S['leg_rows'] = [0.70, 0.60, 0.52, 0.465, 0.42, 0.36, 0.29, 0.21, 0.14, 0.10]
        S['leg_cap'] = 0.068
        man = make_spec('m')
        ts, rs = (0.265 + 0.232) / (0.285 + 0.250), 0.86
        S['arms'] = Table([(t * ts, a * rs, b * rs) for (t, (a, b)) in zip(man['arms'].z, man['arms'].v)])
        S['arm_rows'] = [t * ts for t in man['arm_rows']]
        S['arm_poles'] = (man['arm_poles'][0] * ts, man['arm_poles'][1] * ts)
        fs = 0.90
        S['foot'] = Table([(s * fs, a * 0.92, b * 0.93, c) for (s, (a, b, c)) in zip(man['foot'].z, man['foot'].v)])
        S['foot_rows'] = [s * fs for s in man['foot_rows']]
        S['foot_len'] = man['foot_len'] * fs
        S['heel_f'] = man['heel_f'] * fs
        hz = 0.215 / 0.230
        rows = []
        for (z, cf, F, B, W, nf) in MAN_HEAD:
            jaw = lerp(0.875, 1.0, smoothstep(0.03, 0.12, z))
            fj = lerp(0.95, 1.0, smoothstep(0.03, 0.09, z))
            rows.append((z * hz, cf * 0.95, F * 0.95 * fj, B * 0.965, W * 0.955 * jaw, nf))
        S['head'] = Table(rows)
        S['head_rows'] = [z * hz for z in HEAD_ROWS_M]
        S['eye_pos'] = (0.0308, 0.1165)
        S['eye_r'] = (0.0156, 0.0104, 0.0090)
        S['nose'] = Table([(z * hz, a * 0.72, w * 0.85) for (z, (a, w)) in zip(man['nose'].z, man['nose'].v)])
        S['alae'] = 0.006
        S['alae_x'] = 0.0145
        S['alae_z'] = 0.077
        S['socket'] = 0.0085
        S['lip_z'] = 0.0605
        S['lip_w'] = 0.0235
        S['lip_up'] = 0.0045
        S['lip_lo'] = 0.0058
        S['lip_h_up'] = 0.0064
        S['lip_h_lo'] = 0.0085
        S['lip_col_up'] = (0.70, 0.46, 0.48)
        S['lip_col_lo'] = (0.77, 0.52, 0.53)
        S['chin'] = 0.006
        S['lid_h'] = 0.0064
        S['lash_w'] = 0.0019
        S['wing'] = 0.18
        S['nostril'] = (0.0078, 0.0745)
        S['brow'] = dict(x0=0.012, x1=0.055, z0=0.1365, zp=0.1435, z1=0.1370, th0=0.0045, th1=0.0022, lift=0.002)
        S['ear'] = dict(z=0.114, f=-0.004, scale=0.92)
        S['tex_h'] = 0.24
    return S


# ============================================================================ body geometry helpers
def section_xy(S, dims, Zb, phi, off=0.0, drape=False, bump=1.0):
    W, F, B, cf, n = dims
    x, f = sexy2(phi, W + off, F + off, B + off, n, n)
    c = cos(phi)
    for (kind, x0, z0, sx, szu, szd, amp) in S['bumps']:
        dz = Zb - z0
        sz = szu if dz >= 0 else szd * (2.6 if drape else 1.0)
        gz = gauss(dz, sz)
        if gz < 1e-3:
            continue
        xs = (x0, -x0) if x0 > 0 else (0.0,)
        g = min(1.0, sum(gauss(x - xx, sx) for xx in xs)) * gz * amp * bump
        if kind == 'front' and c > 0:
            f += g * c
        elif kind == 'back' and c < 0:
            f += g * c
    return x, f + cf


def torso_xy(S, Z, phi, off=0.0, drape=False, bump=1.0):
    return section_xy(S, S['torso'](Z), Z, phi, off, drape, bump)


def leg_center(S, side, z):
    hx, hz = S['hip']
    kx, kf, kz = S['knee']
    ax, af, az = S['ankle']
    if z >= kz:
        t = clamp((hz - z) / (hz - kz))
        return side * lerp(hx, kx, t), lerp(0.0, kf, t)
    t = clamp((kz - z) / (kz - az))
    return side * lerp(kx, ax, t), lerp(kf, af, t)


def skirt_xy(S, Z, phi, off=0.0, flare=0.0):
    """Cloth hanging from the hips: never narrower than the hips, always enclosing both thighs."""
    Zq = max(Z, S['hip_max_z'])
    W, F, B, cf, n = S['torso'](Zq)
    if Z < S['zb'] + 0.06:
        zl = min(Z, S['legs'].z[-1])
        ro, ri, rf, rb = S['legs'](zl)
        cx, cfl = leg_center(S, 1, Z)
        W = max(W, cx + ro + 0.008)
        F = max(F, cfl + rf + 0.008)
        B = max(B, rb - cfl + 0.008)
    return section_xy(S, (W, F, B, cf, n), Zq, phi, off + flare, drape=True)


def arm_axis(S, side):
    a = radians(S['alpha'])
    sx, sf, sz = S['shoulder']
    Sp = P(side * sx, sf, sz)
    d = Vector((side * sin(a), 0.0, -cos(a)))
    ef = Vector((0.0, -1.0, 0.0))
    es = d.cross(ef)
    return Sp, d, ef, es, es * side   # last = palm/inner direction


def head_surface(S, z, phi, feats=True):
    cf, F, B, W, nf = S['head'](z)
    x, f = sexy2(phi, W, F, B, nf, 2.05)
    c = cos(phi)
    if feats and c > 0:
        f += face_disp(S, x, z) * c ** 0.5
    return P(x, f + cf, S['chin_z'] + z)


def face_disp(S, x, z):
    ax = abs(x)
    ex, ez = S['eye_pos']
    amp, wid = S['nose'](z)
    d = amp * gauss(x, wid)
    d += S['alae'] * gauss(ax - S['alae_x'], 0.0055) * gauss(z - S['alae_z'], 0.0065)
    d -= S['socket'] * gauss(ax - ex, 0.0155) * gauss(z - ez, 0.0105)
    d += 0.0045 * gauss(z - (ez + 0.024), 0.008) * gauss(ax - 0.032, 0.028)
    d += 0.0050 * gauss(ax - 0.050, 0.014) * gauss(z - (ez - 0.020), 0.013)
    lz, lw = S['lip_z'], S['lip_w']
    lipm = smoothstep(lw * 1.05, lw * 0.55, ax)
    d += S['lip_up'] * gauss(z - (lz + 0.0065), 0.0045) * lipm
    d += S['lip_lo'] * gauss(z - (lz - 0.0070), 0.0050) * lipm
    d -= 0.0006 * gauss(z - lz, 0.0020) * smoothstep(lw * 1.05, lw * 0.8, ax)
    d -= 0.0018 * gauss(z - (lz - 0.019), 0.0065) * gauss(x, 0.022)
    d += S['chin'] * gauss(z - 0.022, 0.010) * gauss(x, 0.022)
    return d


def head_pt(S, z, phi, off=0.0, feats=True):
    p = head_surface(S, z, phi, feats)
    if off == 0.0:
        return p
    top = S['head_h']
    e = 1.5e-3
    z0, z1 = max(z - e, 0.0), min(z + e, top - 1e-4)
    if z1 <= z0:
        return p + Vector((0, 0, off))
    a = head_surface(S, z, phi + e, feats) - head_surface(S, z, phi - e, feats)
    b = head_surface(S, z1, phi, feats) - head_surface(S, z0, phi, feats)
    n = a.cross(b)
    if n.length < 1e-12:
        return p + Vector((0, 0, off))
    return p + n.normalized() * off


def head_phi_for_x(S, x, z):
    cf, F, B, W, nf = S['head'](z)
    s = clamp(abs(x) / W, 0, 0.999) ** (nf / 2.0)
    return copysign(asin(s), x)


def head_uv(S, z, phi):
    return (0.5 + 0.48 * sin(wrap_pi(phi) / 2), z / S['tex_h'])


def column_pts(S, phi, z0, z1, nrows, off_fn, K=48):
    """Points along a head column from z0 to z1, evenly spaced by arc length. off_fn(z, phi, s)."""
    zs = [lerp(z0, z1, i / K) for i in range(K + 1)]
    pts = [head_pt(S, z, phi, off_fn(z, phi, i / K)) for i, z in enumerate(zs)]
    cum = [0.0]
    for i in range(K):
        cum.append(cum[-1] + (pts[i + 1] - pts[i]).length)
    L = cum[-1]
    out = []
    for j in range(nrows + 1):
        tgt = L * j / nrows
        i = min(bisect.bisect_right(cum, tgt) - 1, K - 1)
        t = (tgt - cum[i]) / max(cum[i + 1] - cum[i], 1e-9)
        z = lerp(zs[i], zs[i + 1], t)
        s = (z - z0) / max(z1 - z0, 1e-9)
        out.append((head_pt(S, z, phi, off_fn(z, phi, s)), z, s))
    return out


def env_pt(S, Z, phi, off):
    """Outer envelope of torso and hanging skirts for drapes (orna, aanchal, hijab cape)."""
    if Z >= S['hip_max_z']:
        x, f = torso_xy(S, Z, phi, off, drape=True)
    else:
        x, f = skirt_xy(S, Z, phi, off)
    return P(x, f, Z)


def push_out(S, p, margin):
    """Push a cloth point out of the shoulder/upper-arm capsules (rest pose)."""
    for side in (1, -1):
        Sp, d, ef, es, inner = arm_axis(S, side)
        a = Sp - d * 0.03
        b = Sp + d * 0.16
        ab = b - a
        t = clamp((p - a).dot(ab) / ab.length_squared)
        c = a + ab * t
        r = S['arms'](0.0)[1] + margin
        v = p - c
        if v.length < r:
            if v.length < 1e-6:
                v = Vector((side, 0, 0.3))
            p = c + v.normalized() * r
    return p


def push_out_torso(S, p, Z, margin):
    """Push a point radially out of the torso/skirt envelope at its height."""
    ang = atan2(p.x, -p.y)
    best, bphi = 9, 0.0
    for k in range(72):
        phi = 2 * pi * k / 72
        q = env_pt(S, Z, phi, margin)
        a2 = atan2(q.x, -q.y)
        dd = abs(wrap_pi(a2 - ang))
        if dd < best:
            best, bphi = dd, phi
    q = env_pt(S, Z, bphi, margin)
    rq = Vector((q.x, q.y)).length
    rp = Vector((p.x, p.y)).length
    if rp < rq and rp > 1e-6:
        s = rq / rp
        p = Vector((p.x * s, p.y * s, p.z))
    return p


# ============================================================================ skin weights
def w_leg_share(S, z):
    return smoothstep(S['hip'][1] + 0.02, S['zb'] - 0.065, z)


def w_torso(S, p, legs=True):
    x, z = p.x, p.z
    hz, sz, cz, nz, hdz = S['spine_z']
    w = chain(z, [sz, cz, nz, hdz], ['Hips', 'Spine', 'Chest', 'Neck', 'Head'], [0.05, 0.07, 0.03, 0.03])
    sd = 'L' if x >= 0 else 'R'
    shz = S['shoulder'][2]
    sh = 0.55 * smoothstep(0.06, 0.15, abs(x)) * smoothstep(shz - 0.13, shz - 0.02, z) * (1 - smoothstep(shz + 0.03, shz + 0.07, z))
    if sh > 0:
        w = wscale(w, 1 - sh)
        w['Shoulder.' + sd] = w.get('Shoulder.' + sd, 0) + sh
    if legs:
        ls = w_leg_share(S, z)
        if ls > 0:
            sL = smoothstep(-0.03, 0.03, x)
            w = wscale(w, 1 - ls)
            w = wadd(w, {'UpperLeg.L': ls * sL, 'UpperLeg.R': ls * (1 - sL)})
    return w


def w_leg(S, p, side):
    sd = 'L' if side > 0 else 'R'
    z = p.z
    w = chain(-z, [-S['knee'][2], -S['ankle'][2]], ['UpperLeg.' + sd, 'LowerLeg.' + sd, 'Foot.' + sd], [0.035, 0.025])
    ls = w_leg_share(S, z)
    if ls < 1:
        w = wscale(w, ls)
        w['Hips'] = w.get('Hips', 0) + 1 - ls
    return w


def w_arm(S, p, side):
    sd = 'L' if side > 0 else 'R'
    Sp, d, ef, es, inner = arm_axis(S, side)
    t = (p - Sp).dot(d)
    Lu, Lf = S['Lu'], S['Lf']
    return chain(t, [-0.035, Lu, Lu + Lf], ['Shoulder.' + sd, 'UpperArm.' + sd, 'LowerArm.' + sd, 'Hand.' + sd],
                 [0.03, 0.035, 0.022])


def w_skirt(S, p, max_leg=0.95, lower=0.8, back=0.8, split=0.05):
    """Tube-skirt weights: Hips blending into the nearer thigh (front and back alike, so a trailing leg
    carries the back of the skirt with it), a share of the shin towards the hem (more at the back, where
    the heel kicks up), and a narrow left/right blend so the cloth between the legs stretches as a web."""
    z = p.z
    hz = S['hip'][1]
    r = sqrt(p.x * p.x + p.y * p.y) or 1.0
    fr = smoothstep(-0.6, 0.7, -p.y / r)          # 1 in front of the thighs, 0 behind
    top = 0.05 * fr                               # the front starts following the thigh a little above the hip
    if z >= hz + top:
        return w_torso(S, p, legs=False)
    h = clamp((hz - z) / (hz - 0.05))
    hh = (hz + top - z) / (hz - 0.05)
    legw = max_leg * smoothstep(0.0, 0.22 + 0.06 * fr, hh) * lerp(back, 1.0, fr)
    if z >= hz:
        return wadd(wscale(w_torso(S, p, legs=False), 1 - legw), {'UpperLeg.L': legw * smoothstep(-split, split, p.x),
                                                                    'UpperLeg.R': legw * (1 - smoothstep(-split, split, p.x))})
    lo = lower * smoothstep(0.25, 0.80, h) * (1.0 - fr) ** 1.5
    sL = smoothstep(-split, split, p.x)
    w = {'Hips': 1 - legw}
    for sd, s in (('L', sL), ('R', 1 - sL)):
        if s > 0:
            w['UpperLeg.' + sd] = legw * (1 - lo) * s
            w['LowerLeg.' + sd] = legw * lo * s
    return w


def W_HEAD(p):
    return {'Head': 1.0}


# ============================================================================ armature
def build_rig(S):
    ad = bpy.data.armatures.new('Armature')
    rig = bpy.data.objects.new('Armature', ad)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones
    hz, sz, cz, nz, hdz = S['spine_z']

    def bone(name, head, tail, parent=None, connect=False, roll=(0, -1, 0)):
        b = eb.new(name)
        b.head, b.tail = head, tail
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.align_roll(Vector(roll))
        return b

    bone('Hips', P(0, 0, hz), P(0, 0, sz))
    bone('Spine', P(0, 0, sz), P(0, 0, cz), 'Hips', True)
    bone('Chest', P(0, 0, cz), P(0, 0, nz), 'Spine', True)
    bone('Neck', P(0, 0, nz), P(0, 0.008, hdz), 'Chest', True)
    bone('Head', P(0, 0.008, hdz), P(0, 0.008, S['chin_z'] + S['head_h']), 'Neck', True)
    for side, sd in ((1, 'L'), (-1, 'R')):
        Sp, d, ef, es, inner = arm_axis(S, side)
        cx, cf_, cz_ = S['clav']
        E = Sp + d * S['Lu']
        Wr = E + d * S['Lf']
        bone('Shoulder.' + sd, P(side * cx, cf_, cz_), Sp, 'Chest')
        bone('UpperArm.' + sd, Sp, E, 'Shoulder.' + sd, True)
        bone('LowerArm.' + sd, E, Wr, 'UpperArm.' + sd, True)
        bone('Hand.' + sd, Wr, Wr + d * 0.17, 'LowerArm.' + sd, True)
        hx, hzz = S['hip']
        kx, kf, kz = S['knee']
        ax, af, az = S['ankle']
        tx, tf, tz = S['toe']
        bone('UpperLeg.' + sd, P(side * hx, 0, hzz), P(side * kx, kf, kz), 'Hips')
        bone('LowerLeg.' + sd, P(side * kx, kf, kz), P(side * ax, af, az), 'UpperLeg.' + sd, True)
        bone('Foot.' + sd, P(side * ax, af, az), P(side * tx, tf, tz), 'LowerLeg.' + sd, True, roll=(0, 0, 1))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


# ============================================================================ body mesh
WHITE = (0.02, 0.02)


def torso_loop(mb, S, off_fn, wfn, uv=WHITE, ncols=16):
    phis = [2 * pi * k / ncols for k in range(ncols)]
    ring = []
    for phi in phis:
        Z = S['zb'] + S['loop_rise'] * abs(sin(phi))
        x, f = torso_xy(S, Z, phi, off_fn(Z, phi))
        p = P(x, f, Z)
        ring.append(mb.vert(p, wfn(p), uv))
    return ring


def leg_tube(mb, S, side, top_idx, rows, off_fn, wfn, uv=WHITE, zfun=None, mat=0, inner_scale=1.0, wave=None):
    """Leg rings welded to a loop of existing vertices (top_idx, CCW from above)."""
    cx, cf = leg_center(S, side, rows[0])
    psis = []
    for i in top_idx:
        v = mb.v[i]
        psis.append(atan2(v.x - cx, -v.y - cf))
    for k in range(1, len(psis)):
        while psis[k] <= psis[k - 1]:
            psis[k] += 2 * pi
    n = len(psis)
    uni = [psis[0] + 2 * pi * k / n for k in range(n)]
    prev = top_idx
    rings = []
    for r, z in enumerate(rows):
        s = min(1.0, (r + 1) / 3.0)
        ring = []
        for k in range(n):
            psi = lerp(psis[k], uni[k], s)
            zz = zfun(z, psi) if zfun else z
            cx, cf = leg_center(S, side, zz)
            ro, ri, rf, rb = S['legs'](zz)
            sx, cp = sin(psi), cos(psi)
            o = off_fn(zz, psi)
            inner = sx * side < 0
            rx = (ri if inner else ro) + o * (inner_scale if inner else 1.0)
            rfb = (rf if cp > 0 else rb) + o
            if wave:
                dr = wave(zz, psi)
                rx += dr
                rfb += dr
            p = P(cx + sx * rx, cf + cp * rfb, zz)
            ring.append(mb.vert(p, wfn(p), uv))
        mb.bridge(ring, prev, mat)
        prev = ring
        rings.append(ring)
    return rings


def arm_tube(mb, S, side, rows, off_fn, wfn, uv=WHITE, poles=(True, True), nseg=8, mat=0, curl=True):
    Sp, d, ef, es, inner = arm_axis(S, side)
    rings = []
    for t in rows:
        rf, rs = S['arms'](t)
        o = off_fn(t)
        c = Sp + d * t
        if curl and t > 0.6 * (S['Lu'] + S['Lf']) / 0.535 * 1.0 and t > S['Lu'] + S['Lf'] + 0.1:
            c = c + inner * 0.006 * smoothstep(0.1, 0.2, t - S['Lu'] - S['Lf'])
        ring = []
        for k in range(nseg):
            a = 2 * pi * k / nseg
            p = c + ef * cos(a) * (rf + o) + es * sin(a) * (rs + o)
            ring.append(mb.vert(p, wfn(p), uv))
        if rings:
            mb.bridge(rings[-1], ring, mat)
        rings.append(ring)
    if poles[0]:
        t0 = S['arm_poles'][0]
        p = Sp + d * (t0 - off_fn(rows[0]))
        mb.cap_start(rings[0], mb.vert(p, wfn(p), uv), mat)
    if poles[1]:
        t1 = S['arm_poles'][1]
        p = Sp + d * t1 + inner * 0.008
        mb.cap_end(rings[-1], mb.vert(p, wfn(p), uv), mat)
    return rings


def thumb(mb, S, side, wfn, uv=WHITE):
    Sp, d, ef, es, inner = arm_axis(S, side)
    k = (S['Lu'] + S['Lf']) / 0.535
    base = Sp + d * (S['Lu'] + S['Lf'] + 0.045 * k) + ef * 0.024 * k + inner * 0.004
    u = (d * 0.55 + ef * 0.70 + inner * 0.40).normalized()
    e1 = inner - u * inner.dot(u)
    e1.normalize()
    e2 = u.cross(e1)
    rings = []
    for s, r in ((0.0, 0.0115), (0.028, 0.0105), (0.050, 0.0085)):
        c = base + u * s * k
        ring = [mb.vert(c + e1 * cos(a) * r * k + e2 * sin(a) * r * k * 0.85, wfn(c), uv)
                for a in [2 * pi * j / 6 for j in range(6)]]
        if rings:
            mb.bridge(rings[-1], ring)
        rings.append(ring)
    tip = base + u * 0.062 * k
    mb.cap_end(rings[-1], mb.vert(tip, wfn(tip), uv))


def foot_frame(S, side):
    ax, af, az = S['ankle']
    toe_out = radians(7)
    dirv = Vector((side * sin(toe_out), -cos(toe_out), 0.0))   # forward (Blender)
    heel = P(side * ax, af, 0) + dirv * S['heel_f']
    return heel, dirv


def foot_tube(mb, S, side, wfn, off=0.0, uv=WHITE, mat=0, nseg=8):
    heel, u = foot_frame(S, side)
    ef = Vector((0, 0, 1))
    es = u.cross(ef)
    rings = []
    for s in S['foot_rows']:
        w, top, bot = S['foot'](s)
        c = heel + u * s
        ring = []
        for k in range(nseg):
            a = 2 * pi * k / nseg
            ca, sa = cos(a), sin(a)
            if ca < 0:
                ca = -abs(ca) ** 0.55   # flatter sole
            hh = (top - bot) / 2 + off
            zc = (top + bot) / 2
            p = Vector((c.x, c.y, zc)) + ef * ca * hh + es * copysign(abs(sa) ** 0.8, sa) * (w + off)
            ring.append(mb.vert(p, wfn(p), uv))
        if rings:
            mb.bridge(rings[-1], ring, mat)
        rings.append(ring)
    w0, t0, b0 = S['foot'](S['foot_rows'][0])
    hp = heel + Vector((0, 0, (t0 + b0) / 2 - 0.005))
    mb.cap_start(rings[0], mb.vert(hp, wfn(hp), uv), mat)
    w1, t1, b1 = S['foot'](S['foot_rows'][-1])
    tp = heel + u * S['foot_len'] + Vector((0, 0, b1 + 0.008))
    mb.cap_end(rings[-1], mb.vert(tp, wfn(tp), uv), mat)


def w_foot(S, side):
    sd = 'L' if side > 0 else 'R'

    def f(p):
        a = smoothstep(0.075, 0.095, p.z) * smoothstep(0.02, -0.03, -p.y - S['ankle'][1])
        return {'Foot.' + sd: 1 - 0.5 * a, 'LowerLeg.' + sd: 0.5 * a}
    return f


def build_body(S, mats, rig):
    mb = MB()
    wt = lambda p: w_torso(S, p)
    zero = lambda *a: 0.0
    loop = torso_loop(mb, S, zero, wt)
    prev = loop
    for Z in S['torso_rows']:
        ring = []
        for k in range(16):
            phi = 2 * pi * k / 16
            x, f = torso_xy(S, Z, phi)
            p = P(x, f, Z)
            ring.append(mb.vert(p, wt(p)))
        mb.bridge(prev, ring)
        prev = ring
    C = mb.vert(P(0, 0.0, S['zc']), wt(P(0, 0, S['zc'])))
    for side in (1, -1):
        top = loop[0:9] + [C] if side > 0 else loop[8:16] + [loop[0], C]
        rings = leg_tube(mb, S, side, top, S['leg_rows'], zero, lambda p, s=side: w_leg(S, p, s))
        cx, cf = leg_center(S, side, S['leg_cap'])
        pole = P(cx, cf, S['leg_cap'])
        mb.cap_start(rings[-1], mb.vert(pole, w_leg(S, pole, side)))
        arm_tube(mb, S, side, S['arm_rows'], lambda t: 0.0, lambda p, s=side: w_arm(S, p, s))
        thumb(mb, S, side, lambda p, s=side: {'Hand.' + ('L' if s > 0 else 'R'): 1.0})
        foot_tube(mb, S, side, w_foot(S, side))
    S['body_mb'] = mb
    return build_object('Body', mb, [mats['Skin']], rig), mb.tris()


def body_bvh(S, mb):
    from mathutils.bvhtree import BVHTree
    faces = []
    for f in mb.f:
        ok = True
        for i in f:
            w = mb.w[i]
            arm = sum(v for k, v in w.items() if k.startswith(('UpperArm', 'LowerArm', 'Hand')))
            if (arm > 0.5 and mb.v[i].z < S['shoulder'][2] - 0.07) or any(k.startswith('Foot') for k in w):
                ok = False
                break
        if ok:
            faces.append(f)
    return BVHTree.FromPolygons([tuple(v) for v in mb.v], faces)


def shrink(S, p, off, pull=0.0):
    """Keep p at distance off outside the (rest pose) body; pull it onto that shell if within pull."""
    loc, nrm, idx, dist = S['bvh'].find_nearest(p)
    if loc is None:
        return p
    d = p - loc
    sd = d.dot(nrm)
    if sd < off:
        n = d.normalized() if (sd > 1e-4 and d.length > 1e-6) else nrm
        return loc + n * off
    if pull > 0 and dist < off + pull:
        return loc + d.normalized() * off
    return p


# ============================================================================ head
def build_head(S, mats, rig):
    mb = MB()
    rows = []
    for z in S['head_rows']:
        row = [mb.vert(head_pt(S, z, phi), W_HEAD(None), head_uv(S, z, phi)) for phi in HEAD_COLS]
        if rows:
            mb.bridge(rows[-1], row)
        rows.append(row)
    cf0 = S['head'](0.0)[0]
    bot = mb.vert(P(0, cf0 + 0.004, S['chin_z'] + 0.002), W_HEAD(None), (0.5, 0.01))
    mb.cap_start(rows[0], bot)
    top = mb.vert(P(0, -0.013, S['chin_z'] + S['head_h'] + 0.0015), W_HEAD(None), (0.5, S['head_h'] / S['tex_h']))
    mb.cap_end(rows[-1], top)
    # mouth crease: pull the lip-line row slightly inward is handled by face_disp.
    # ---- eyes (half ellipsoids peeking out of the sockets)
    ex, ez = S['eye_pos']
    rx, rf, rz = S['eye_r']
    for side in (1, -1):
        phi = head_phi_for_x(S, side * ex, ez)
        surf = head_surface(S, ez, phi)
        c = Vector((side * ex, surf.y + 0.0058, surf.z))     # centre a little behind the surface
        yaw = radians(9) * side
        fwd = Vector((sin(yaw), -cos(yaw), 0))
        side_v = Vector((cos(yaw), sin(yaw), 0))
        up = Vector((0, 0, 1))
        es = fwd.cross(up)
        rings = []
        for th in (0.0, 0.55, 1.05):
            cc = c + fwd * rf * sin(th)
            ring = []
            for k in range(10):
                a = 2 * pi * k / 10
                p = cc + up * cos(a) * rz * cos(th) + es * sin(a) * rx * cos(th)
                uvp = (0.5 + (p - c).dot(side_v) / 0.034 * (side), 0.5 + (p.z - c.z) / 0.034)
                uvp = (0.5 + (p - c).dot(side_v) / 0.034, 0.5 + (p.z - c.z) / 0.034)
                ring.append(mb.vert(p, W_HEAD(None), uvp))
            if rings:
                mb.bridge(rings[-1], ring, 1)
            rings.append(ring)
        tip = c + fwd * rf
        mb.cap_end(rings[-1], mb.vert(tip, W_HEAD(None), (0.5, 0.5)), 1)
    # ---- brows
    br = S['brow']
    for side in (1, -1):
        bots, mids, tops = [], [], []
        K = 6
        for k in range(K):
            t = k / (K - 1)
            x = side * lerp(br['x0'], br['x1'], t)
            zc = (br['z0'] * (1 - t) ** 2 + 2 * br['zp'] * t * (1 - t) + br['z1'] * t * t) + 0.002 * sin(pi * t)
            th = lerp(br['th0'], br['th1'], t) * (0.55 if k in (0, K - 1) else 1.0)
            phi = head_phi_for_x(S, x, zc)
            lift = br['lift'] * (0.5 if k in (0, K - 1) else 1.0)
            bots.append(mb.vert(head_pt(S, zc - th / 2, phi, 0.0008), W_HEAD(None)))
            mids.append(mb.vert(head_pt(S, zc + th * 0.1, phi, lift), W_HEAD(None)))
            tops.append(mb.vert(head_pt(S, zc + th / 2, phi, 0.0008), W_HEAD(None)))
        for k in range(K - 1):
            q1 = (bots[k], bots[k + 1], mids[k + 1], mids[k])
            q2 = (mids[k], mids[k + 1], tops[k + 1], tops[k])
            if side < 0:
                q1, q2 = q1[::-1], q2[::-1]
            mb.face(q1, 2)
            mb.face(q2, 2)
    # ---- ears
    e = S['ear']
    k = e['scale']
    outline = [(0.000, 0.022), (0.010, 0.031), (0.022, 0.030), (0.030, 0.018), (0.031, 0.002),
               (0.026, -0.014), (0.016, -0.027), (0.006, -0.030), (-0.001, -0.019), (-0.002, 0.006)]
    for side in (1, -1):
        ol = outline[::-1] if side > 0 else outline
        cb = sum(p[0] for p in ol) / len(ol)
        cv = sum(p[1] for p in ol) / len(ol)
        W = S['head'](e['z'])[3]

        def ept(b, v, out, shrink=1.0):
            b = cb + (b - cb) * shrink
            v = cv + (v - cv) * shrink
            x = W - 0.007 + out + 0.006 * clamp(b / 0.031)
            return Vector((side * x, -e['f'] + b * k, S['chin_z'] + e['z'] + v * k))
        A = [mb.vert(ept(b, v, 0.0), W_HEAD(None)) for b, v in ol]
        Bv = [mb.vert(ept(b, v, 0.0085), W_HEAD(None)) for b, v in ol]
        Cv = [mb.vert(ept(b, v, 0.0068, 0.62), W_HEAD(None)) for b, v in ol]
        D = mb.vert(ept(cb, cv, 0.003), W_HEAD(None))
        mb.bridge(A, Bv)
        mb.bridge(Bv, Cv)
        mb.cap_end(Cv, D)
    return build_object('Head', mb, [mats['Skin'], mats['Eye'], mats['Hair']], rig), mb.tris()


# ============================================================================ hair & beard
def hash01(i, seed=0):
    return random.Random(i * 7919 + seed * 104729).random()


def build_hair(S, mats, rig, style):
    """style: 'short' | 'long' (bun) | 'bob'."""
    mb = MB()
    m = S['sex'] == 'm'
    cols = HEAD_COLS
    top = S['head_h']
    zs = S['head_h'] / 0.230   # scale for the woman
    if m:
        hl = Table([(0, 0.188), (22, 0.185), (35, 0.172), (50, 0.166), (60, 0.122), (73, 0.116), (84, 0.148),
                    (92, 0.166), (106, 0.162), (118, 0.100), (135, 0.072), (180, 0.058)])
    else:
        hl = Table([(0, 0.186), (22, 0.181), (40, 0.165), (55, 0.140), (68, 0.128), (80, 0.150), (92, 0.164),
                    (106, 0.158), (118, 0.090), (135, 0.060), (180, 0.048)])
    if style == 'bob':
        hl = Table([(0, 0.188), (20, 0.184), (38, 0.170), (48, 0.140), (56, 0.090), (64, 0.076), (180, 0.064)])
    T = {'short': 0.011, 'long': 0.012, 'bob': 0.016}[style]

    def zlo(phi):
        return hl(abs(degrees_(wrap_pi(phi))))[0] * zs

    def off_fn(z, phi, s):
        k = HEAD_COLS.index(phi) if phi in HEAD_COLS else 0
        noise = (hash01(k, 3) - 0.5) * 0.003
        a = abs(degrees_(wrap_pi(phi)))
        t = T + noise
        if m and style == 'short':
            t += 0.006 * gauss(a, 40) * smoothstep(0.3, 0.8, s)        # a little height at the front top
            if 55 < a < 85:
                t *= 0.45                                               # sideburns
        if style in ('long', 'bob') and not m:
            t -= 0.004 * gauss(a, 5) * smoothstep(0.2, 0.5, s) * (1 - smoothstep(0.85, 1.0, s))  # parting
        return 0.0022 + (t - 0.0022) * smoothstep(0.0, 0.22, s)

    nrows = 7
    rows = [[None] * len(cols) for _ in range(nrows + 1)]
    for k, phi in enumerate(cols):
        pts = column_pts(S, phi, zlo(phi), top - 0.003, nrows, off_fn)
        if style == 'bob':
            # curtain: below the widest point the hair hangs instead of following the skull inward
            hx = lambda p: Vector((p.x, p.y + 0.0))
            rmax, vmax = 0.0, None
            for p, z, s in reversed(pts):
                r = Vector((p.x, p.y)).length
                if r > rmax:
                    rmax, vmax = r, Vector((p.x, p.y))
            a = abs(degrees_(wrap_pi(phi)))
            if a > 52:
                newp = []
                for j, (p, z, s) in enumerate(pts):
                    r = Vector((p.x, p.y)).length
                    if r < rmax and z < 0.16 * zs:
                        kk = 0.75 * smoothstep(0.16 * zs, 0.10 * zs, z)
                        curl = 0.010 * smoothstep(0.3, 0.0, s)
                        h = Vector((p.x, p.y)).normalized() * (lerp(r, rmax, kk) - curl)
                        p = Vector((h.x, h.y, p.z))
                    newp.append((p, z, s))
                pts = newp
        for r, (p, z, s) in enumerate(pts):
            rows[r][k] = mb.vert(p, W_HEAD(None))
    for r in range(nrows):
        mb.bridge(rows[r], rows[r + 1])
    pole = mb.vert(P(0, -0.012, S['chin_z'] + top + T + 0.002), W_HEAD(None))
    mb.cap_end(rows[-1], pole)
    if style == 'long':
        # low bun at the nape
        cf = S['head'](0.07 * zs)[0]
        c = P(0, -0.083 * zs, S['chin_z'] + 0.072 * zs)
        rx, ry, rz = 0.036 * zs, 0.027 * zs, 0.030 * zs
        rings = []
        for th in (-1.1, -0.55, 0.0, 0.55, 1.1):
            ring = []
            for j in range(10):
                a = 2 * pi * j / 10
                p = c + Vector((cos(a) * rx * cos(th), sin(a) * ry * cos(th) + 0.0, rz * sin(th) * 1.0))
                ring.append(mb.vert(p, W_HEAD(None)))
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.cap_start(rings[0], mb.vert(c + Vector((0, 0, -rz)), W_HEAD(None)))
        mb.cap_end(rings[-1], mb.vert(c + Vector((0, 0, rz)), W_HEAD(None)))
        # a twist line around the bun
        tw = []
        for j in range(8):
            a = 2 * pi * j / 8
            tw.append(mb.vert(c + Vector((cos(a) * rx * 1.04, sin(a) * ry * 1.04 + 0.0, 0.004 * sin(2 * a))), W_HEAD(None)))
    name = {'short': 'HairShort', 'long': 'HairLong', 'bob': 'HairShort'}[style]
    return build_object(name, mb, [mats['Hair']], rig, uv=False), mb.tris()


def degrees_(a):
    return a * 180.0 / pi


def build_beard(S, mats, rig):
    mb = MB()
    cols = [c for c in HEAD_COLS if abs(c) <= radians(100)]
    zhi = Table([(0, 0.046), (12, 0.048), (22, 0.054), (33, 0.068), (45, 0.078), (58, 0.085), (73, 0.093), (90, 0.103), (100, 0.112)])
    zlo = Table([(0, 0.014), (30, 0.016), (60, 0.030), (80, 0.050), (100, 0.080)])

    def off_fn(z, phi, s):
        a = abs(degrees_(phi))
        chin = gauss(a, 35) * smoothstep(0.07, 0.02, z)
        t = 0.0022 + 0.0038 * chin
        edge = smoothstep(1.0, 0.65, s) * smoothstep(0.0, 0.25, s)
        return 0.0010 + t * (0.2 + 0.8 * edge)

    nrows = 5
    rows = [[None] * len(cols) for _ in range(nrows + 1)]
    for k, phi in enumerate(cols):
        a = abs(degrees_(phi))
        pts = column_pts(S, phi, zlo(a)[0], zhi(a)[0], nrows, off_fn)
        for r, (p, z, s) in enumerate(pts):
            rows[r][k] = mb.vert(p, W_HEAD(None))
    for r in range(nrows):
        mb.bridge(rows[r], rows[r + 1], 0, closed=False)
    # moustache over the upper lip
    mcols = [radians(a) for a in (-33, -25, -17, -9, 0, 9, 17, 25, 33)]
    lz = S['lip_z']
    mrows = []
    for r, (z, o) in enumerate(((lz + 0.0085, 0.0014), (lz + 0.0125, 0.0050), (lz + 0.0175, 0.0018))):
        row = []
        for phi in mcols:
            a = abs(degrees_(phi))
            droop = 0.007 * smoothstep(12, 33, a)
            row.append(mb.vert(head_pt(S, z - droop, phi, o * (1 - 0.4 * smoothstep(20, 33, a))), W_HEAD(None)))
        mrows.append(row)
    for r in range(2):
        mb.bridge(mrows[r], mrows[r + 1], 0, closed=False)
    return build_object('Beard', mb, [mats['Hair']], rig, uv=False), mb.tris()


# ============================================================================ hats
def head_cap_shell(mb, S, cols, zlo_fn, nrows, off_fn, flat_top=None, mat=0, uvfn=None, fold=0.004):
    top = S['head_h']
    rows = [[None] * len(cols) for _ in range(nrows + 1)]
    fold_row = []
    for k, phi in enumerate(cols):
        z0 = zlo_fn(phi)
        pts = column_pts(S, phi, z0, top - 0.003, nrows, off_fn)
        for r, (p, z, s) in enumerate(pts):
            if flat_top is not None:
                p = Vector((p.x, p.y, min(p.z, S['chin_z'] + flat_top)))
            rows[r][k] = mb.vert(p, W_HEAD(None), uvfn(p) if uvfn else WHITE)
        pf = head_pt(S, z0 + 0.003, phi, fold)
        fold_row.append(mb.vert(pf, W_HEAD(None), uvfn(pf) if uvfn else WHITE))
    mb.bridge(fold_row, rows[0], mat)
    for r in range(nrows):
        mb.bridge(rows[r], rows[r + 1], mat)
    ztop = S['head_h'] + off_fn(top, 0, 1.0) - 0.002
    if flat_top is not None:
        ztop = min(ztop, flat_top)
    pole = mb.vert(P(0, -0.012, S['chin_z'] + ztop), W_HEAD(None), WHITE)
    mb.cap_end(rows[-1], pole, mat)
    return rows


def build_tupi(S, mats, rig):
    mb = MB()
    cols = [2 * pi * k / 20 - pi for k in range(20)]
    zr = lambda phi: 0.182 - 0.026 * (1 - cos(phi)) / 2
    off = lambda z, phi, s: 0.0175 + 0.0015 * smoothstep(0.0, 0.08, s)
    head_cap_shell(mb, S, cols, zr, 5, off, flat_top=S['head_h'] + 0.009)
    return build_object('Tupi', mb, [mats['Hat']], rig), mb.tris()


def build_cap(S, mats, rig):
    mb = MB()
    zs = S['head_h'] / 0.230
    cols = [2 * pi * k / 20 - pi for k in range(20)]
    zr = lambda phi: (0.158 - 0.030 * (1 - cos(phi)) / 2) * zs
    off = lambda z, phi, s: 0.021 + 0.004 * smoothstep(0.2, 0.7, s)
    rows = head_cap_shell(mb, S, cols, zr, 6, off)
    # button
    btn = P(0, -0.012, S['chin_z'] + S['head_h'] + 0.026)
    # visor: from the rim at the front
    vcols = [k for k, phi in enumerate(cols) if abs(wrap_pi(phi)) <= radians(64)]
    vcols.sort(key=lambda k: wrap_pi(cols[k]))
    inner, outer_t, outer_b, inner_b = [], [], [], []
    for k in vcols:
        phi = wrap_pi(cols[k])
        p0 = mb.v[rows[0][k]].copy()
        rad = Vector((p0.x, p0.y + 0.0, 0))
        rad = Vector((p0.x, p0.y + 0.012, 0)).normalized()
        L = (0.072 * zs) * (0.35 + 0.65 * cos(phi * 1.25) ** 0.7)
        droop = 0.016 * (phi / radians(64)) ** 2
        p1 = p0 + rad * L + Vector((0, 0, -0.010 - droop))
        inner.append(rows[0][k])
        outer_t.append(mb.vert(p1, W_HEAD(None)))
        outer_b.append(mb.vert(p1 + Vector((0, 0, -0.005)), W_HEAD(None)))
        inner_b.append(mb.vert(p0 + Vector((0, 0, -0.005)) - rad * 0.004, W_HEAD(None)))
    n = len(vcols)
    for i in range(n - 1):
        mb.face((inner[i], inner[i + 1], outer_t[i + 1], outer_t[i])[::-1])
        mb.face((inner_b[i], inner_b[i + 1], outer_b[i + 1], outer_b[i]))
        mb.face((outer_t[i], outer_t[i + 1], outer_b[i + 1], outer_b[i])[::-1])
    return build_object('Cap', mb, [mats['Hat']], rig), mb.tris()


def build_gamchha(S, mats, rig):
    mb = MB()
    N = 24
    sec = [(cos(2 * pi * j / 6), sin(2 * pi * j / 6)) for j in range(6)]
    rings = []
    for i in range(N):
        phi = 2 * pi * i / N - pi
        zc = 0.172 - 0.026 * (1 - cos(phi)) / 2
        a = degrees_(wrap_pi(phi))
        knot = gauss(wrap_pi(phi - radians(-125)) * 180 / pi, 16)
        hh = 0.021 + 0.012 * knot
        th = 0.0085 + 0.010 * knot
        base = head_pt(S, zc, phi, 0.016)
        nrm = (head_pt(S, zc, phi, 0.026) - base).normalized()
        up = Vector((0, 0, 1))
        up = (up - nrm * up.dot(nrm)).normalized()
        c = base + nrm * (th - 0.003)
        ring = []
        for j, (cy, sy) in enumerate(sec):
            twist = 0.25 * sin(phi * 3)
            p = c + nrm * (cy * th) + up * (sy * hh + twist * 0.004 * cy)
            ring.append(mb.vert(p, W_HEAD(None), ((i / N) * 6.0, j / 6.0 * 0.9 + 0.05)))
        rings.append(ring)
    for i in range(N):
        A, B = rings[i], rings[(i + 1) % N]
        if i == N - 1:   # UV seam: duplicate the first ring with u = 6
            B = [mb.vert(mb.v[v], W_HEAD(None), (6.0, mb.uv[v][1])) for v in rings[0]]
        for j in range(6):
            jn = (j + 1) % 6
            mb.face((A[j], B[j], B[jn], A[jn]))
    # two short tails hanging from the knot
    phi = radians(-125)
    base = head_pt(S, 0.150, phi, 0.030)
    out = (head_pt(S, 0.150, phi, 0.05) - base).normalized()
    for k, (dx, ln) in enumerate(((-0.012, 0.075), (0.014, 0.060))):
        tang = Vector((0, 0, 1)).cross(out).normalized()
        prev = None
        for s in range(4):
            t = s / 3
            c = base + tang * dx + Vector((0, 0, -ln * t)) + out * (0.006 + 0.012 * t)
            w = 0.020 * (1 - 0.3 * t)
            row = [mb.vert(c - tang * w / 2, W_HEAD(None), (0.1 + k * 0.3, t)),
                   mb.vert(c + out * 0.004, W_HEAD(None), (0.25 + k * 0.3, t)),
                   mb.vert(c + tang * w / 2, W_HEAD(None), (0.4 + k * 0.3, t))]
            if prev:
                mb.face((prev[0], row[0], row[1], prev[1]))
                mb.face((prev[1], row[1], row[2], prev[2]))
            prev = row
    return build_object('Gamchha', mb, [mats['Hat']], rig), mb.tris()


def build_hijab(S, mats, rig):
    mb = MB()
    zs = S['head_h'] / 0.230
    N = 20
    chin = S['chin_z']
    opening = Table([(0.000, 0.0), (0.010, 16), (0.030, 36), (0.052, 50), (0.078, 58), (0.106, 62), (0.135, 60),
                     (0.152, 50), (0.163, 28), (0.170, 0.0)])

    def wfn(p):
        z = p.z - chin
        if z > 0.06 * zs:
            return {'Head': 1.0}
        if z > -0.02:
            t = smoothstep(0.06 * zs, -0.02, z)
            return {'Head': 1 - 0.5 * t, 'Neck': 0.5 * t}
        w = w_torso(S, p, legs=False)
        t = smoothstep(-0.02, -0.07, z)
        return wadd(wscale({'Neck': 0.6, 'Head': 0.4}, 1 - t), wscale(w, t))

    def off_head(z, phi):
        a = abs(degrees_(wrap_pi(phi)))
        op = opening(z / zs)[0]
        hug = smoothstep(op, op + 45, a) if op > 0 else 1.0
        back = smoothstep(100, 150, a) * smoothstep(0.12 * zs, 0.06 * zs, z)
        return 0.012 + 0.009 * hug + 0.010 * back

    head_z = [0.224, 0.210, 0.190, 0.170, 0.158, 0.140, 0.118, 0.094, 0.070, 0.047, 0.026, 0.010]
    rows_spec = []
    for z in head_z:
        rows_spec.append(('head', z * zs, radians(opening(z)[0])))
    rows = []

    def make_row(kind, z, op):
        row = []
        for k in range(N + 1):
            if op == 0 and k == N:
                row.append(row[0])
                continue
            phi = op + (2 * pi - 2 * op) * k / N
            phi = wrap_pi(phi)
            if kind == 'head':
                p = head_pt(S, z, phi, off_head(z, phi))
                # drape at the back so the bun fits
                a = abs(degrees_(phi))
                if a > 95 and z < 0.13 * zs:
                    ref = head_pt(S, 0.13 * zs, phi, off_head(0.13 * zs, phi))
                    r0 = Vector((ref.x, ref.y)).length
                    r1 = Vector((p.x, p.y)).length
                    if r1 < r0:
                        h = Vector((p.x, p.y)).normalized() * lerp(r1, r0, smoothstep(95, 140, a))
                        p = Vector((h.x, h.y, p.z))
            else:
                p = z(phi)
            row.append(mb.vert(p, wfn(p)))
        return row

    for kind, z, op in rows_spec:
        rows.append(make_row(kind, z, op))
    # under the chin and around the neck: ellipses
    neck_rows = [(-0.010, 0.088, 0.084, 0.118, 0.010)]
    for (dz, W, F, B, cf) in neck_rows:
        Z = chin + dz
        def fn(phi, W=W, F=F, B=B, cf=cf, Z=Z):
            x, f = sexy2(phi, W * zs, F * zs, B * zs, 2.2, 2.2)
            return shrink(S, P(x, f + cf, Z), 0.022)
        rows.append(make_row('fn', fn, 0.0))
    # cape over shoulders: per-column hem
    shz = S['shoulder'][2]
    hem = Table([(0, shz - 0.17), (45, shz - 0.13), (90, shz - 0.035), (135, shz - 0.11), (180, shz - 0.16)])
    zstart = chin - 0.024
    for r, s in enumerate((0.0, 0.14, 0.32, 0.55, 0.8, 1.0)):
        def fn(phi, s=s):
            a = abs(degrees_(phi))
            Z = lerp(zstart, hem(a)[0], s)
            off = 0.026 + 0.004 * s
            p = env_pt(S, Z, phi, off)
            p = push_out(S, p, off)
            p = shrink(S, p, off, 0.08)
            return p
        rows.append(make_row('fn', fn, 0.0))
    for r in range(len(rows) - 1):
        mb.bridge(rows[r + 1][:N + 1], rows[r][:N + 1], 0, closed=False)
    # crown pole
    tp = mb.vert(P(0, -0.013, chin + S['head_h'] + 0.020), {'Head': 1.0})
    mb.cap_end(rows[0][:N], tp)
    return build_object('Hijab', mb, [mats['Accent']], rig, uv=False), mb.tris()


# ============================================================================ clothing
def grid_rows(mb, zrows, cols, ptfun, wfn, mat=0, closed=True, uv=WHITE):
    """zrows: list of functions/values giving Z per (row, phi); ptfun(Z, phi, r) -> Vector."""
    rows = []
    for r, zr in enumerate(zrows):
        row = []
        for k, phi in enumerate(cols):
            Z = zr(phi) if callable(zr) else zr
            p = ptfun(Z, phi, r)
            row.append(mb.vert(p, wfn(p), uv))
        if rows:
            mb.bridge(rows[-1], row, mat, closed)
        rows.append(row)
    return rows


def build_shirt_m(S, mats, rig):
    mb = MB()
    cols = [2 * pi * k / 16 for k in range(16)]
    offt = Table([(0.775, 0.040), (0.86, 0.034), (0.95, 0.030), (1.05, 0.026), (1.20, 0.018), (1.33, 0.013),
                  (1.40, 0.011), (1.45, 0.009)])
    neck = Table([(0, 1.418), (45, 1.432), (90, 1.452), (135, 1.462), (180, 1.466)])
    nz = lambda phi: neck(abs(degrees_(wrap_pi(phi))))[0]
    Zs = [0.775, 0.81, 0.86, 0.92, 0.99, 1.07, 1.15, 1.23, 1.30, 1.35, 1.39,
          (lambda phi: lerp(1.39, nz(phi), 0.5)), nz]

    def pt(Z, phi, r):
        o = offt(Z)[0]
        if Z < S['hip_max_z']:
            x, f = skirt_xy(S, Z, phi, o)
        else:
            x, f = torso_xy(S, Z, phi, o, drape=True)
        return P(x, f, Z)

    def wfn(p):
        if p.z < S['hip'][1]:
            return w_skirt(S, p, max_leg=0.75, split=0.12)
        return w_torso(S, p, legs=False)
    rows = grid_rows(mb, Zs, cols, pt, wfn)
    # band collar (panjabi style)
    collar = []
    for dz, o in ((0.012, 0.011), (0.030, 0.0115), (0.032, 0.004)):
        row = []
        for phi in cols:
            Z = nz(phi) + dz
            x, f = torso_xy(S, Z, phi, o)
            p = P(x, f, Z)
            row.append(mb.vert(p, w_torso(S, p, legs=False)))
        mb.bridge(rows[-1] if not collar else collar[-1], row)
        collar.append(row)
    for side in (1, -1):
        offs = Table([(-0.012, 0.006), (-0.004, 0.008), (0.012, 0.010), (0.05, 0.013), (0.11, 0.016), (0.165, 0.020)])
        arm_tube(mb, S, side, [-0.012, -0.004, 0.012, 0.05, 0.11, 0.165], lambda t: offs(t)[0],
                 lambda p, s=side: w_arm(S, p, s), poles=(True, False))
    return build_object('Shirt', mb, [mats['Top']], rig, uv=False), mb.tris()


def build_blouse_f(S, mats, rig):
    mb = MB()
    cols = [2 * pi * k / 16 for k in range(16)]
    offt = Table([(0.895, 0.024), (0.93, 0.021), (0.96, 0.014), (1.05, 0.010), (1.12, 0.008), (1.19, 0.007), (1.30, 0.007), (1.35, 0.007)])
    neck = Table([(0, 1.262), (30, 1.284), (60, 1.322), (90, 1.343), (120, 1.335), (150, 1.316), (180, 1.306)])
    zb = 0.895
    fr = [0.0, 0.08, 0.2, 0.33, 0.46, 0.58, 0.69, 0.79, 0.88, 0.95, 1.0]
    zrows = [(lambda phi, s=s: lerp(zb, neck(abs(degrees_(wrap_pi(phi))))[0], s)) for s in fr]

    def pt(Z, phi, r):
        return P(*torso_xy(S, Z, phi, offt(Z)[0], drape=True), Z)
    grid_rows(mb, zrows, cols, pt, lambda p: w_torso(S, p, legs=False))
    for side in (1, -1):
        offs = Table([(-0.011, 0.006), (-0.004, 0.007), (0.011, 0.008), (0.05, 0.010), (0.10, 0.012), (0.13, 0.013)])
        arm_tube(mb, S, side, [-0.011, -0.004, 0.011, 0.05, 0.10, 0.13], lambda t: offs(t)[0],
                 lambda p, s=side: w_arm(S, p, s), poles=(True, False))
    return build_object('Shirt', mb, [mats['Top']], rig, uv=False), mb.tris()


def build_kameez_f(S, mats, rig):
    mb = MB()
    N = 20
    cols = [2 * pi * k / N for k in range(N)]
    offt = Table([(0.83, 0.036), (0.90, 0.032), (0.97, 0.031), (1.05, 0.022), (1.12, 0.014), (1.19, 0.012),
                  (1.30, 0.010), (1.36, 0.009)])
    neck = Table([(0, 1.300), (45, 1.322), (90, 1.352), (135, 1.340), (180, 1.330)])
    zs = 0.83
    fr = [0.0, 0.1, 0.22, 0.34, 0.46, 0.58, 0.69, 0.79, 0.88, 0.95, 1.0]
    zrows = [(lambda phi, s=s: lerp(zs, neck(abs(degrees_(wrap_pi(phi))))[0], s)) for s in fr]

    def pt(Z, phi, r):
        o = offt(Z)[0]
        if Z < S['hip_max_z']:
            return P(*skirt_xy(S, Z, phi, o), Z)
        return P(*torso_xy(S, Z, phi, o, drape=True), Z)
    wsk = lambda p: w_skirt(S, p, lower=0.12, back=0.95)
    wup = lambda p: w_skirt(S, p, lower=0.12) if p.z < S['hip'][1] else w_torso(S, p, legs=False)
    rows = grid_rows(mb, zrows, cols, pt, wup)
    # skirt panels with side slits
    skz = [0.76, 0.66, 0.56, 0.47]
    def ptsk(Z, phi, panel):
        fl = 0.045 * smoothstep(0.83, 0.47, Z) + 0.014 * max(0.0, -cos(phi)) * smoothstep(0.83, 0.65, Z)
        x, f = skirt_xy(S, Z, phi, 0.040, fl)
        f += 0.004 * panel * smoothstep(0.83, 0.80, Z)
        return P(x, f, Z)
    for panel, ks in ((1, list(range(15, 20)) + list(range(0, 6))), (-1, list(range(5, 16)))):
        prev = [rows[0][k] for k in ks]
        for Z in skz:
            row = []
            for k in ks:
                p = ptsk(Z, cols[k], panel)
                row.append(mb.vert(p, wsk(p)))
            mb.bridge(row, prev, 0, closed=False)
            prev = row
    for side in (1, -1):
        trs = [-0.011, -0.004, 0.011, 0.05, 0.12, 0.19, 0.245, 0.285, 0.33]
        offs = Table([(-0.011, 0.009), (-0.004, 0.010), (0.0, 0.011), (0.05, 0.013), (0.12, 0.015), (0.19, 0.016),
                      (0.245, 0.017), (0.285, 0.018), (0.33, 0.021)])
        arm_tube(mb, S, side, trs, lambda t: offs(t)[0], lambda p, s=side: w_arm(S, p, s), poles=(True, False))
    return build_object('Kameez', mb, [mats['Top']], rig, uv=False), mb.tris()


def lower_garment(S, mats, rig, name, waist, torso_off, leg_off, leg_rows, crotch_drop=0.0, inner_scale=1.0,
                  hem_fn=None, wave_t=None, wave_l=None, band=0.004):
    """Pants-like garment: torso rings from the waist down to the hip loop, two welded leg tubes."""
    mb = MB()
    wt = lambda p: w_torso(S, p)
    cols = [2 * pi * k / 16 for k in range(16)]
    loop = torso_loop(mb, S, lambda Z, phi: torso_off(Z, phi), wt)
    Zs = [z for z in S['torso_rows'] if z < waist - 0.02][::-1]
    Zs = sorted(Zs)
    prev = loop
    allz = Zs + [waist, waist + 0.004]
    for i, Z in enumerate(allz):
        ring = []
        for k, phi in enumerate(cols):
            o = torso_off(min(Z, waist), phi)
            if i == len(allz) - 1:
                o = band * 0.5
            elif Z == waist:
                o += band
            if wave_t and Z < waist:
                o += wave_t(Z, phi, k)
            p = P(*torso_xy(S, Z, phi, o), Z)
            ring.append(mb.vert(p, wt(p)))
        mb.bridge(prev, ring)
        prev = ring
    C = mb.vert(P(0, 0.0, S['zc'] - torso_off(S['zc'], 0) - crotch_drop), wt(P(0, 0, S['zc'])))
    for side in (1, -1):
        top = loop[0:9] + [C] if side > 0 else loop[8:16] + [loop[0], C]
        leg_tube(mb, S, side, top, leg_rows, leg_off, lambda p, s=side: w_leg(S, p, s),
                 zfun=hem_fn, inner_scale=inner_scale, wave=wave_l)
    return build_object(name, mb, [mats['Bottom']], rig, uv=False), mb.tris()


def build_pants(S, mats, rig):
    lo = Table([(S['leg_rows'][0], 0.013), (0.57, 0.015), (0.46, 0.019), (0.33, 0.023), (0.17, 0.025), (0.06, 0.026)])
    rows = S['leg_rows'][:-1] + [0.12, 0.062]
    hem = lambda z, psi: (z + 0.014 * cos(psi)) if z < 0.07 else z
    waist = S['hip'][1] + 0.07
    return lower_garment(S, mats, rig, 'Pants', waist, lambda Z, phi: 0.011, lambda z, psi: lo(z)[0], rows,
                         crotch_drop=0.006, hem_fn=hem)


def build_salwar(S, mats, rig):
    lo = Table([(0.70, 0.016), (0.60, 0.022), (0.50, 0.038), (0.42, 0.048), (0.33, 0.046), (0.24, 0.040),
                (0.165, 0.030), (0.12, 0.010), (0.07, 0.010)])
    rows = [0.70, 0.60, 0.52, S['knee'][2], 0.42, 0.36, 0.29, 0.22, 0.165, 0.12, 0.095, 0.072]
    tor = lambda Z, phi: 0.014 + 0.004 * smoothstep(0.86, 0.78, Z)
    wave_t = lambda Z, phi, k: 0.0025 * (1 if k % 2 else -1) * smoothstep(0.91, 0.94, Z)
    wave_l = lambda z, psi: 0.006 * sin(3 * psi + z * 22) * smoothstep(0.10, 0.2, z) * smoothstep(0.60, 0.48, z)
    return lower_garment(S, mats, rig, 'Salwar', 0.95, tor, lambda z, psi: lo(z)[0], rows, crotch_drop=0.045,
                         inner_scale=0.45, wave_t=wave_t, wave_l=wave_l)


def skirt_mesh(mb, S, cols, Zs, offt, fold_fn, wfn, mat=0):
    rows = []
    for Z in Zs:
        row = []
        o = offt(Z)[0]
        for k, phi in enumerate(cols):
            if Z >= S['hip_max_z']:
                x, f = torso_xy(S, Z, phi, o, drape=True)
            else:
                x, f = skirt_xy(S, Z, phi, o)
            d = fold_fn(Z, phi, k)
            r = Vector((x, f)).length
            if r > 1e-6:
                x += x / r * d
                f += f / r * d
            p = P(x, f, Z)
            row.append(mb.vert(p, wfn(p)))
        if rows:
            mb.bridge(row, rows[-1], mat)
        rows.append(row)
    return rows


def build_lungi(S, mats, rig):
    mb = MB()
    cols = [2 * pi * k / 32 for k in range(32)]
    Zs = [1.002, 0.996, 0.978, 0.95, 0.90, 0.86, 0.82, 0.76, 0.69, 0.62, 0.55, 0.47, 0.40, 0.32, 0.25, 0.18, 0.125, 0.075]
    Zs = sorted(Zs, reverse=True)
    offt = Table([(1.002, 0.004), (0.996, 0.011), (0.978, 0.017), (0.95, 0.014), (0.90, 0.019), (0.84, 0.027),
                  (0.76, 0.025), (0.62, 0.032), (0.47, 0.040), (0.32, 0.047), (0.18, 0.052), (0.075, 0.055)])

    def fold(Z, phi, k):
        amp = 0.0075 * smoothstep(0.90, 0.2, Z)
        d = amp * sin(7 * phi + 1.3 + 2.0 * Z)
        d += 0.010 * gauss(wrap_pi(phi - 0.38), 0.09) * smoothstep(0.90, 0.60, Z) * smoothstep(0.0, 0.3, Z)
        d += 0.006 * gauss(wrap_pi(phi), 0.22) * gauss(Z - 0.978, 0.010)   # waist knot
        d += 0.022 * max(0.0, -cos(phi)) ** 0.7 * smoothstep(0.88, 0.55, Z)  # ease behind the legs
        return d
    rows = []
    for Z in Zs:
        row = []
        o = offt(Z)[0]
        for k, phi in enumerate(cols):
            if Z >= S['hip_max_z']:
                x, f = torso_xy(S, Z, phi, o, drape=True)
            else:
                x, f = skirt_xy(S, Z, phi, o)
            d = fold(Z, phi, k)
            r = Vector((x, f)).length
            x += x / r * d
            f += f / r * d
            p = P(x, f, Z)
            row.append(mb.vert(p, w_skirt(S, p)))
        if rows:
            mb.bridge(row, rows[-1])
        rows.append(row)
    return build_object('Lungi', mb, [mats['Bottom']], rig, uv=False), mb.tris()


def ribbon(mb, S, path, sub, offfn, wfn, mat, nacross=5, fold=0.0, pullfn=None):
    """path: list of (Z, phi_deg, width). Builds a draped strip on the outer envelope."""
    pts = catmull(path, sub)
    centers, normals = [], []
    for Z, a, w in pts:
        phi = radians(a)
        o = offfn(Z)
        c = env_pt(S, Z, phi, o)
        e = 1e-3
        n = (env_pt(S, Z, phi + e, o) - env_pt(S, Z, phi - e, o)).cross(env_pt(S, Z + e, phi, o) - env_pt(S, Z - e, phi, o))
        if n.length < 1e-9:
            n = Vector((c.x, c.y, 0))
        n.normalize()
        centers.append(c)
        normals.append(n)
    rows = []
    for i, ((Z, a, w), c, n) in enumerate(zip(pts, centers, normals)):
        T = centers[min(i + 1, len(pts) - 1)] - centers[max(i - 1, 0)]
        T.normalize()
        A = T.cross(n).normalized()
        row = []
        for j in range(nacross):
            s = -1 + 2 * j / (nacross - 1)
            pleat = fold * (1 if j % 2 else -1) * (0.3 + 0.7 * (1 - abs(s)))
            p = c + A * s * w / 2
            if p.z < S['hip'][1]:
                p = push_out_torso(S, p, p.z, offfn(p.z) * 0.9)
                p = shrink(S, p, offfn(p.z))
            else:
                p = shrink(S, p, offfn(p.z), pullfn(p.z) if pullfn else 0.08)
            p = p + n * (0.003 * (1 - s * s) + pleat)
            row.append(mb.vert(p, wfn(p)))
        if rows:
            prev = rows[-1]
            for j in range(nacross - 1):
                mb.face((prev[j], prev[j + 1], row[j + 1], row[j]), mat)
        rows.append(row)
    return rows


def w_drape(S, p):
    if p.z < S['hip'][1]:
        return w_skirt(S, p, max_leg=0.4, lower=0.0)
    return w_torso(S, p, legs=False)


def build_saree(S, mats, rig):
    mb = MB()
    front = [radians(a) for a in range(-39, 40, 6)]       # 14 pleat columns
    back = [radians(a) for a in range(45, 316, 14)]       # 20 columns round the back
    cols = sorted([wrap_pi(c) % (2 * pi) for c in front + back])
    Zs = [0.918, 0.912, 0.88, 0.83, 0.77, 0.70, 0.62, 0.53, 0.44, 0.35, 0.27, 0.20, 0.14, 0.09, 0.022]
    offt = Table([(0.918, 0.004), (0.912, 0.011), (0.88, 0.015), (0.83, 0.020), (0.75, 0.027), (0.62, 0.036),
                  (0.48, 0.047), (0.34, 0.060), (0.20, 0.072), (0.09, 0.080), (0.022, 0.084)])
    pleat_idx = {k for k, c in enumerate(cols) if abs(wrap_pi(c)) < radians(40)}

    def fold(Z, phi, k):
        if k in pleat_idx:
            amp = 0.0018 + 0.010 * smoothstep(0.92, 0.10, Z)
            return amp * (1 if k % 2 else -1) + 0.004 * smoothstep(0.9, 0.3, Z)
        return (0.004 * sin(5 * phi + 0.7) * smoothstep(0.85, 0.3, Z)
                + 0.020 * max(0.0, -cos(phi)) ** 0.7 * smoothstep(0.84, 0.55, Z))
    skirt_mesh(mb, S, cols, Zs, offt, fold, lambda p: w_skirt(S, p), 0)
    # aanchal: right hip -> across the chest -> over the left shoulder -> down the back
    path = [(0.915, -30, 0.09), (0.99, -19, 0.15), (1.07, -7, 0.20), (1.15, 6, 0.23), (1.22, 18, 0.22),
            (1.28, 33, 0.17), (1.325, 56, 0.12), (1.345, 88, 0.10), (1.33, 114, 0.12), (1.28, 136, 0.17),
            (1.19, 150, 0.20), (1.08, 155, 0.22), (0.97, 158, 0.23), (0.87, 160, 0.24)]

    def offa(Z):
        if Z < S['hip'][1]:
            return offt(Z)[0] + 0.014
        return 0.032
    ribbon(mb, S, path, 2, offa, lambda p: w_drape(S, p), 1, nacross=6, fold=0.004)
    return build_object('Saree', mb, [mats['Bottom'], mats['Accent']], rig, uv=False), mb.tris()


def build_orna(S, mats, rig):
    mb = MB()
    half = [(0.96, 160, 0.17), (1.08, 154, 0.17), (1.20, 143, 0.16), (1.29, 124, 0.13), (1.345, 96, 0.10),
            (1.315, 62, 0.12), (1.23, 40, 0.15), (1.12, 20, 0.16)]
    path = half + [(1.075, 0, 0.17)] + [(z, -a, w) for (z, a, w) in reversed(half)]
    ribbon(mb, S, path, 2, lambda Z: 0.032, lambda p: w_drape(S, p), 0, nacross=5, fold=0.0015,
           pullfn=lambda Z: 0.08 * smoothstep(1.21, 1.27, Z))
    return build_object('Orna', mb, [mats['Accent']], rig, uv=False), mb.tris()


def build_sandals(S, mats, rig):
    mb = MB()
    for side in (1, -1):
        sd = 'L' if side > 0 else 'R'
        wf = lambda p, sd=sd: {'Foot.' + sd: 1.0}
        heel, u = foot_frame(S, side)
        es = u.cross(Vector((0, 0, 1)))
        rows = [0.0] + S['foot_rows'] + [S['foot_len'] + 0.004]
        rings = []
        for s in rows:
            w = S['foot'](clamp(s, S['foot_rows'][0], S['foot_rows'][-1]))[0] + 0.007
            if s == rows[0] or s == rows[-1]:
                w *= 0.55
            c = heel + u * (s - 0.006)
            ring = [mb.vert(Vector((c.x, c.y, 0.017)) + es * w, wf(c)),
                    mb.vert(Vector((c.x, c.y, 0.017)) - es * w, wf(c)),
                    mb.vert(Vector((c.x, c.y, 0.0)) - es * w, wf(c)),
                    mb.vert(Vector((c.x, c.y, 0.0)) + es * w, wf(c))]
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.face(rings[0][::-1])
        mb.face(rings[-1])
        # thong straps: post between the toes to both sides of the arch
        post_s = S['foot_rows'][-2] - 0.004
        ws = S['foot'](0.105)
        for sgn in (1, -1):
            prev = None
            for k in range(5):
                t = k / 4
                s = lerp(post_s, 0.105, t)
                wv, top, bot = S['foot'](s)
                lat = lerp(-side * 0.012 * 0, sgn * (wv + 0.002), t) * side
                h = lerp(0.018, 0.0, t)
                c = heel + u * s
                zt = lerp(top * 0.75 + 0.004, 0.02, t * t)
                if 0 < t < 1:
                    zt = lerp(top * 0.75 + 0.004, bot + 0.018, t * t) + 0.004
                p = Vector((c.x, c.y, zt)) - es * lat
                nrm = (Vector((0, 0, 1)) * (1 - t) + (-es * lat).normalized() * t if lat != 0 else Vector((0, 0, 1))).normalized()
                tang = u
                ring = [mb.vert(p + tang * 0.006, wf(p)), mb.vert(p + nrm * 0.004, wf(p)),
                        mb.vert(p - tang * 0.006, wf(p)), mb.vert(p - nrm * 0.0015, wf(p))]
                if prev:
                    mb.bridge(prev, ring)
                prev = ring
    return build_object('Sandals', mb, [mats['Shoe']], rig, uv=False), mb.tris()


# ============================================================================ animation
class Poser:
    def __init__(self, rig, S):
        self.rig, self.S = rig, S
        self.pb = rig.pose.bones
        self.rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
        self.len = {b.name: b.length for b in rig.data.bones}
        for pb in self.pb:
            pb.rotation_mode = 'QUATERNION'
        self.prevq = {}

    def reset(self):
        for pb in self.pb:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)

    def upd(self):
        bpy.context.view_layer.update()

    def rot(self, name, rx=0.0, ry=0.0, rz=0.0, order='XYZ'):
        """Rotation in armature-rest axes (x = character left, y = back, z = up), relative to the parent."""
        R = self.rest[name].to_3x3()
        D = Euler((radians(rx), radians(ry), radians(rz)), order).to_matrix()
        self.pb[name].rotation_quaternion = (R.inverted() @ D @ R).to_quaternion()

    def side(self, base, s, rx=0.0, ry=0.0, rz=0.0, order='XYZ'):
        self.rot(base + ('.L' if s > 0 else '.R'), rx, ry * s, rz * s, order)

    def hips(self, dx=0.0, df=0.0, dz=0.0, rx=0.0, ry=0.0, rz=0.0):
        R = self.rest['Hips'].to_3x3()
        self.pb['Hips'].location = R.inverted() @ Vector((dx, -df, dz))
        self.rot('Hips', rx, ry, rz)

    def orient(self, name, ydir, aux_des, aux_rest):
        self.upd()
        pb = self.pb[name]
        Mr = self.rest[name].to_3x3()
        y0 = Mr.col[1].normalized()
        a0 = (aux_rest - y0 * aux_rest.dot(y0)).normalized()
        y1 = ydir.normalized()
        a1 = (aux_des - y1 * aux_des.dot(y1)).normalized()
        F0 = Matrix((y0, a0, y0.cross(a0))).transposed()
        F1 = Matrix((y1, a1, y1.cross(a1))).transposed()
        R = F1 @ F0.transposed()
        M = (R @ Mr).to_4x4()
        M.translation = pb.head
        pb.matrix = M
        self.upd()

    def ik(self, upper, lower, target, pole, aux_rest):
        self.upd()
        S0 = self.pb[upper].head.copy()
        a, b = self.len[upper], self.len[lower]
        D = target - S0
        d = clamp(D.length, abs(a - b) + 1e-4, a + b - 1e-4)
        dn = D.normalized()
        x = (a * a - b * b + d * d) / (2 * d)
        h = sqrt(max(a * a - x * x, 0.0))
        pv = pole - dn * pole.dot(dn)
        pv.normalize()
        E = S0 + dn * x + pv * h
        T = S0 + dn * d
        self.orient(upper, E - S0, pv, aux_rest)
        self.orient(lower, T - E, pv, aux_rest)

    def leg_ik(self, s, ankle, pole=None, pitch=0.0):
        sd = 'L' if s > 0 else 'R'
        pole = pole or Vector((0.12 * s, -1, 0.0))
        self.ik('UpperLeg.' + sd, 'LowerLeg.' + sd, ankle, pole, Vector((0, -1, 0)))
        y0 = self.rest['Foot.' + sd].col[1].xyz.normalized()
        Rp = Matrix.Rotation(radians(pitch), 3, 'X')
        self.orient('Foot.' + sd, Rp @ y0, Rp @ Vector((0, 0, 1)), Vector((0, 0, 1)))

    def arm_ik(self, s, wrist, pole):
        sd = 'L' if s > 0 else 'R'
        self.ik('UpperArm.' + sd, 'LowerArm.' + sd, wrist, pole, Vector((0, 1, 0)))

    def hand(self, s, fingers, palm):
        """Point the hand (wrist -> fingers) and its palm normal (armature space)."""
        sd = 'L' if s > 0 else 'R'
        Sp, d, ef, es, inner = arm_axis(self.S, s)
        self.orient('Hand.' + sd, fingers, palm, inner)

    def key(self, frame):
        for pb in self.pb:
            q = pb.rotation_quaternion.copy()
            pq = self.prevq.get(pb.name)
            if pq is not None and pq.dot(q) < 0:
                q.negate()
                pb.rotation_quaternion = q
            self.prevq[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=pb.name)
        self.pb['Hips'].keyframe_insert('location', frame=frame, group='Hips')


def rest_ankle(S, s):
    ax, af, az = S['ankle']
    return P(s * ax, af, az)


def stand_arms(Pz, S, lower=9.0, elbow=10.0, swing=(0.0, 0.0)):
    a = S['alpha'] - lower
    for s, sw in ((1, swing[0]), (-1, swing[1])):
        Pz.side('UpperArm', s, rx=sw, ry=a, order='YXZ')
        Pz.side('LowerArm', s, rx=-elbow)
        Pz.side('Hand', s, rx=-4, rz=0)


def gait(S, p, v, T, beta, c_heel, lift, run=False):
    """Ankle (forward, height) and foot pitch for phase p (0 = heel strike), in-place treadmill."""
    heel_rel = (S['heel_f'] + 0.006, -S['ankle'][2] + 0.004)
    ball_rel = (S['foot_len'] * 0.53 + S['heel_f'], -S['ankle'][2] + 0.008)

    def rot(vf, vz, th):
        t = radians(th)
        return vf * cos(t) + vz * sin(t), -vf * sin(t) + vz * cos(t)

    def stance(q):
        hp0 = -10.0 if not run else 0.0
        toe = 38.0 if not run else 30.0
        cg = c_heel - v * T * beta * q
        if q < 0.15:
            th = lerp(hp0, 0.0, smoothstep(0, 0.15, q))
            hf, hz = rot(*heel_rel, th)
            return cg - hf, -hz, th
        if q < 0.55:
            return cg - heel_rel[0], -heel_rel[1], 0.0
        th = toe * smoothstep(0.55, 1.0, q) ** 1.3
        cb = cg + (ball_rel[0] - heel_rel[0])
        bf, bz = rot(*ball_rel, th)
        return cb - bf, -bz, th

    if p < beta:
        return stance(p / beta)
    q = (p - beta) / (1 - beta)
    f0, z0, t0 = stance(1.0)
    f1, z1, t1 = stance(0.0)
    if run:
        keys = [(f0, z0), (f0 + 0.14, z0 + 0.10), (lerp(f0, f1, 0.45), 0.29), (f1 + 0.05, z1 + 0.11), (f1, z1)]
        pts = catmull(keys, 8)
        idx = q * (len(pts) - 1)
        i = min(int(idx), len(pts) - 2)
        t = idx - i
        ff = lerp(pts[i][0], pts[i + 1][0], t)
        zz = lerp(pts[i][1], pts[i + 1][1], t)
        th = lerp(t0, t1, smoothstep(0.0, 1.0, q)) + 18 * sin(pi * q)
        return ff, zz, th
    ff = lerp(f0, f1, smoothstep(0.0, 1.0, q) * 0.85 + 0.15 * q)
    zz = lerp(z0, z1, q) + lift * sin(pi * min(1.0, q * 1.15)) ** 1.2
    th = lerp(t0, 0.0, smoothstep(0.0, 0.45, q)) + lerp(0.0, t1, smoothstep(0.6, 1.0, q))
    return ff, zz, th


def anim_locomotion(Pz, S, run, frame, N):
    p = frame / N
    v, T = (5.0, 0.7) if run else (1.4, 1.0)
    beta = 0.31 if run else 0.58
    c_heel = 0.27 if run else 0.27
    lift = 0.0 if run else 0.075
    w = 2 * pi * p
    hip_drop = 0.05 if run else 0.022
    bob = 0.032 if run else 0.016
    if run:
        hz = -hip_drop - bob * cos(4 * pi * (p - beta / 2))
    else:
        hz = -hip_drop - bob * cos(4 * pi * p)
    lean = 11.0 if run else 2.0
    Pz.reset()
    Pz.hips(dx=(0.0 if run else 0.012) * sin(w), dz=hz, rx=lean * 0.4, rz=-(9 if run else 6) * cos(w),
            ry=(0 if run else 2.0) * sin(w))
    Pz.rot('Spine', rx=lean * 0.4, rz=(5 if run else 3) * cos(w))
    Pz.rot('Chest', rx=lean * 0.25, rz=(7 if run else 4) * cos(w))
    Pz.rot('Neck', rx=-lean * 0.4)
    Pz.rot('Head', rx=-lean * 0.3 + (2 if run else 1) * cos(2 * w), rz=-3 * cos(w))
    if run:
        for s, ph in ((1, 0.0), (-1, pi)):
            sw = 38 * cos(w + ph)
            Pz.side('UpperArm', s, rx=sw - 5, ry=S['alpha'] - 14, order='YXZ')
            Pz.side('LowerArm', s, rx=-(80 + 18 * max(0.0, -cos(w + ph))), rz=-12)
            Pz.side('Hand', s, rx=-10)
    else:
        for s, ph in ((1, 0.0), (-1, pi)):
            sw = 17 * cos(w + ph)
            Pz.side('UpperArm', s, rx=sw, ry=S['alpha'] - 8, order='YXZ')
            Pz.side('LowerArm', s, rx=-(10 + 16 * max(0.0, -cos(w + ph))))
            Pz.side('Hand', s, rx=-6)
    Pz.upd()
    for s, off in ((1, 0.0), (-1, 0.5)):
        ff, zz, th = gait(S, (p + off) % 1.0, v, T, beta, c_heel, lift, run)
        ax = S['ankle'][0] * s
        ank = P(ax, ff, zz + S['ankle'][2] - S['ankle'][2])
        Pz.leg_ik(s, ank, Vector((0.1 * s, -1, 0.15 if run else 0.0)), th)


def anim_idle(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dx=0.014 * sin(w), dz=-0.006 + 0.002 * sin(2 * w), ry=-1.5 * sin(w), rz=1.5 * sin(w))
    Pz.rot('Spine', rx=0.6 * sin(2 * w), ry=1.0 * sin(w))
    Pz.rot('Chest', rx=-1.0 * sin(2 * w + 0.5), ry=0.6 * sin(w))
    Pz.rot('Neck', rx=1.0)
    Pz.rot('Head', rx=-1.5 + 2.0 * sin(w + 1.0), rz=4.0 * sin(w * 1.0 + 0.4), ry=-1.0 * sin(w))
    for s in (1, -1):
        Pz.side('Shoulder', s, ry=-1.2 * sin(2 * w + 0.5))
    stand_arms(Pz, S, lower=8.5, elbow=9 + 2 * sin(w), swing=(1.5 * sin(w), -1.5 * sin(w)))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), Vector((0.15 * s, -1, 0)))


def anim_talk(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dx=0.01 * sin(w), dz=-0.008, rz=3 * sin(w))
    Pz.rot('Spine', rx=1.0 * sin(2 * w))
    Pz.rot('Chest', rx=1.5 * sin(3 * w), rz=-3 * sin(w))
    Pz.rot('Head', rx=-2 + 5 * sin(3 * w) * smoothstep(0.1, 0.3, t), rz=6 * sin(w + 0.7))
    stand_arms(Pz, S, lower=8, elbow=12)
    Pz.upd()
    hz = S['shoulder'][2]
    # right hand gesturing in front of the chest, palm up, beating in small arcs
    g = 0.5 + 0.5 * sin(w * 3)
    wr = P(-0.17 + 0.04 * sin(w * 2), 0.26 + 0.03 * g, hz - 0.30 + 0.05 * g)
    Pz.arm_ik(-1, wr, Vector((-0.6, 0.6, -0.4)))
    Pz.hand(-1, P(0.25 + 0.1 * sin(w * 2), 1.0, 0.1 + 0.2 * g) - P(0, 0, 0), Vector((0.2, 0, 1)))
    # left hand joins in the middle third
    k = smoothstep(0.25, 0.4, t) * (1 - smoothstep(0.65, 0.8, t))
    wl0 = P(0.27, 0.02, hz - 0.52)
    wl1 = P(0.17 + 0.03 * sin(w * 4), 0.24, hz - 0.30 + 0.04 * sin(w * 4 + 1))
    Pz.arm_ik(1, wl0.lerp(wl1, k), Vector((0.7, 0.5, -0.3)))
    if k > 0.01:
        Pz.hand(1, P(-0.2, 1.0, 0.2) - P(0, 0, 0), Vector((-0.4, -0.1, 1)).lerp(Vector((-1, 0, 0)), 1 - k))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), Vector((0.15 * s, -1, 0)))


def anim_swing(Pz, S, frame, N):
    """Cricket-bat slog with the right hand: wind-up over the right shoulder, swing down and across."""
    keys = [0, 2, 4, 7, 10, 13]
    k = frame
    def seg(vals):
        for i in range(len(keys) - 1):
            if keys[i] <= k <= keys[i + 1]:
                t = (k - keys[i]) / (keys[i + 1] - keys[i])
                t = smoothstep(0, 1, t)
                a, b = vals[i], vals[i + 1]
                if isinstance(a, tuple):
                    return tuple(lerp(x, y, t) for x, y in zip(a, b))
                return lerp(a, b, t)
        return vals[-1]
    sh = S['shoulder'][2]
    twist = seg([0, -28, -46, 6, 40, 46])
    lean = seg([0, -3, -5, 10, 12, 8])
    Pz.reset()
    Pz.hips(dx=seg([0, -0.02, -0.03, 0.02, 0.04, 0.04]), dz=seg([-0.01, -0.02, -0.03, -0.05, -0.04, -0.03]),
            rz=twist * 0.35, rx=lean * 0.3)
    Pz.rot('Spine', rz=twist * 0.3, rx=lean * 0.3)
    Pz.rot('Chest', rz=twist * 0.35, rx=lean * 0.4)
    Pz.rot('Head', rz=-twist * 0.55, rx=4)
    stand_arms(Pz, S, lower=8, elbow=15)
    Pz.upd()
    wr = seg([(-0.22, 0.03, sh - 0.55), (-0.40, 0.02, sh - 0.12), (-0.30, -0.20, sh + 0.20), (-0.06, 0.48, sh - 0.40),
              (0.24, 0.36, sh - 0.32), (0.30, 0.08, sh - 0.06)])
    pole = seg([(-0.5, -0.6, -0.4), (-0.6, -0.5, 0.2), (-0.7, -0.2, 0.7), (-0.7, -0.4, -0.6), (-0.1, -0.5, -0.8),
                (0.3, -0.4, -0.8)])
    Pz.arm_ik(-1, P(*wr), P(*pole))
    # free left arm balances: forward-left on the wind-up, tucks in on the follow-through
    wl = seg([(0.22, 0.03, sh - 0.55), (0.24, 0.18, sh - 0.40), (0.24, 0.30, sh - 0.26), (0.30, 0.16, sh - 0.48),
              (0.28, -0.02, sh - 0.52), (0.26, -0.06, sh - 0.52)])
    Pz.arm_ik(1, P(*wl), P(0.6, -0.6, -0.5))
    for s in (1, -1):
        ank = rest_ankle(S, s) + (P(0, 0.06, 0) if s < 0 else P(0, -0.04, 0))
        Pz.leg_ik(s, ank, Vector((0.25 * s, -1, 0)), pitch=0)


def anim_sit(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    hz = S['hip'][1]
    seat = 0.50 if S['sex'] == 'm' else 0.47
    Pz.reset()
    Pz.hips(dz=seat - hz, rx=-5)
    Pz.rot('Spine', rx=-1 + 0.6 * sin(2 * w))
    Pz.rot('Chest', rx=2 - 0.8 * sin(2 * w))
    Pz.rot('Neck', rx=8)
    Pz.rot('Head', rx=2, rz=6 * sin(w))
    Pz.upd()
    sh = Pz.pb['UpperArm.L'].head.z
    turn = 0.03 * sin(w)
    for s in (1, -1):
        r = 0.18 if S['sex'] == 'm' else 0.17
        ang = radians(58) * s + turn * 3          # hands at ten and two on the wheel
        wr = P(sin(ang) * r, 0.34 if S['sex'] == 'm' else 0.31, sh - 0.30 + cos(ang) * r * 0.55)
        Pz.arm_ik(s, wr, Vector((0.6 * s, 0.6, -0.7)))
        Pz.hand(s, P(-0.35 * s, 0.45, 0.8), P(-s, 0.35, 0.0))
    ax = S['ankle'][0]
    for s in (1, -1):
        ank = P(s * (ax + 0.03), 0.44 if S['sex'] == 'm' else 0.41, S['ankle'][2] + 0.01)
        Pz.leg_ik(s, ank, Vector((0.1 * s, -0.3, 1.0)), pitch=-8)


def pedal_rig(S):
    m = S['sex'] == 'm'
    hip = 1.00 if m else 0.935
    crank = (0.15 if m else 0.14, 0.30 if m else 0.28)    # forward, height
    r = 0.17 if m else 0.16
    bar = (0.44 if m else 0.41, 1.12 if m else 1.05, 0.27)  # forward, height, half width
    return hip, crank, r, bar


def anim_pedal(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    hip, crank, r, bar = pedal_rig(S)
    Pz.reset()
    Pz.hips(dz=hip - S['hip'][1], rx=12, rz=3 * sin(w), ry=1.5 * sin(w))
    Pz.rot('Spine', rx=9)
    Pz.rot('Chest', rx=6, rz=-2 * sin(w))
    Pz.rot('Neck', rx=-14)
    Pz.rot('Head', rx=-10)
    Pz.upd()
    for s in (1, -1):
        Pz.arm_ik(s, P(s * bar[2], bar[0], bar[1]), Vector((0.35 * s, 0.5, -0.8)))
        Pz.hand(s, P(0.1 * s, 1.0, -0.15), Vector((0, 0, -1)))
    for s, ph in ((1, 0.0), (-1, pi)):
        a = w + ph
        pf, pz = crank[0] + r * sin(a), crank[1] + r * cos(a)
        pitch = 12 + 14 * sin(a + 0.6)
        ank = P(s * (S['ankle'][0] + 0.03), pf - 0.035, pz + 0.075)
        Pz.leg_ik(s, ank, Vector((0.15 * s, -1, 0.5)), pitch=pitch)


def anim_death(Pz, S, frame, N):
    """Hit recoil, knees buckle (feet planted), sit down hard, roll back and lie still."""
    hz0 = S['spine_z'][0]
    ks = [0, 5, 14, 24, 32, 40]

    def seg(vals, ease=True):
        for i in range(len(ks) - 1):
            if ks[i] <= frame <= ks[i + 1]:
                t = (frame - ks[i]) / (ks[i + 1] - ks[i])
                t = smoothstep(0, 1, t) if ease else t
                a, b = vals[i], vals[i + 1]
                if isinstance(a, tuple):
                    return tuple(lerp(x, y, t) for x, y in zip(a, b))
                return lerp(a, b, t)
        return vals[-1]
    m = S['sex'] == 'm'
    hrx = seg([0, -8, 22, -28, -86, -90])
    hz = seg([0, -0.01, -0.34 if m else -0.31, 0.20 - hz0, 0.115 - hz0, 0.105 - hz0])
    hf = seg([0, -0.03, -0.06, -0.26, -0.42, -0.44])
    Pz.reset()
    Pz.hips(df=hf, dz=hz, rx=hrx, rz=seg([0, 4, 6, 8, 10, 10]))
    Pz.rot('Spine', rx=seg([0, -12, 14, 10, 0, -2]))
    Pz.rot('Chest', rx=seg([0, -10, 10, 8, 0, 0]), rz=seg([0, 0, 3, 5, 4, 4]))
    Pz.rot('Neck', rx=seg([0, -12, 12, 4, -6, -6]))
    Pz.rot('Head', rx=seg([0, -16, 14, 6, -4, -4]), rz=seg([0, 0, 8, 16, 32, 36]))
    a = S['alpha']
    for sd in (1, -1):
        Pz.side('UpperArm', sd, rx=seg([0, 12, -8, 10, -12, -14]), ry=seg([a - 9, a - 45, a - 12, a - 30, a - 62, a - 66]), order='YXZ')
        Pz.side('LowerArm', sd, rx=seg([-10, -25, -15, -20, -18, -15]))
        Pz.side('Hand', sd, rx=seg([0, 10, 15, 10, 5, 5]))
    Pz.upd()
    ax = S['ankle'][0]
    az = S['ankle'][2]
    lie = S['Lu'] * 0 + (S['hip'][1] - az)          # leg length for the lying pose
    for sd in (1, -1):
        bend = 0.0 if sd > 0 else 0.05
        af = seg([0.0, 0.0, 0.03, 0.34, -0.42 + 0.03 + lie * 0.96 - bend, -0.42 + 0.03 + lie * 0.95 - bend])
        ank = P(sd * (ax + seg([0, 0, 0.02, 0.05, 0.07, 0.08])), S['ankle'][1] + af, az)
        pole = Vector((0.2 * sd, -1.0, 0.0)).lerp(Vector((0.15 * sd, -0.2, 1.0)), smoothstep(14, 32, frame))
        Pz.leg_ik(sd, ank, pole, pitch=seg([0, 0, 4, -20, -72, -76]))


CLIPS = [  # name, frames (last frame index), loop, function
    ('Idle', 90, True, anim_idle),
    ('Walk', 30, True, lambda Pz, S, f, N: anim_locomotion(Pz, S, False, f, N)),
    ('Run', 21, True, lambda Pz, S, f, N: anim_locomotion(Pz, S, True, f, N)),
    ('Swing', 13, False, anim_swing),
    ('Talk', 90, True, anim_talk),
    ('Sit', 60, True, anim_sit),
    ('Pedal', 24, True, anim_pedal),
    ('Death', 40, False, anim_death),
]


def set_linear(act):
    try:
        for layer in act.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = 'LINEAR'
    except Exception as e:
        print('set_linear:', e)


def bake_clips(rig, S, clips):
    Pz = Poser(rig, S)
    rig.animation_data_create()
    acts = {}
    for name, N, loop, fn in clips:
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        Pz.prevq = {}
        for f in range(N + 1):
            fn(Pz, S, (f % N) if loop else f, N)
            Pz.upd()
            Pz.key(f)
        set_linear(act)
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, act)
        st.name = name
        tr.mute = True
        rig.animation_data.action = None
        acts[name] = act
    Pz.reset()
    return acts


# ============================================================================ nishi (night spirit)
def build_nishi():
    """Tall, gaunt hooded spirit with a tattered shroud and ember eyes."""
    rng = random.Random(1337)
    H = 2.30
    ad = bpy.data.armatures.new('Armature')
    rig = bpy.data.objects.new('Armature', ad)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones

    def bone(name, h, t, parent=None, connect=False, roll=(0, -1, 0)):
        b = eb.new(name)
        b.head, b.tail = h, t
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.align_roll(Vector(roll))
    bone('Hips', P(0, 0, 1.25), P(0, 0, 1.42))
    bone('Spine', P(0, 0, 1.42), P(0, 0, 1.62), 'Hips', True)
    bone('Chest', P(0, 0, 1.62), P(0, 0, 1.92), 'Spine', True)
    bone('Neck', P(0, 0, 1.92), P(0, 0.03, 2.02), 'Chest', True)
    bone('Head', P(0, 0.03, 2.02), P(0, 0.05, 2.28), 'Neck', True)
    a = radians(22)
    for s, sd in ((1, 'L'), (-1, 'R')):
        Sp = P(s * 0.21, 0.0, 1.86)
        d = Vector((s * sin(a), 0, -cos(a)))
        E = Sp + d * 0.40
        Wr = E + d * 0.38
        bone('Shoulder.' + sd, P(s * 0.04, 0, 1.85), Sp, 'Chest')
        bone('UpperArm.' + sd, Sp, E, 'Shoulder.' + sd, True)
        bone('LowerArm.' + sd, E, Wr, 'UpperArm.' + sd, True)
        bone('Hand.' + sd, Wr, Wr + d * 0.22, 'LowerArm.' + sd, True)
    for nm, ang in (('F', 0), ('B', 180), ('L', 90), ('R', -90)):
        c = P(0.16 * sin(radians(ang)), 0.16 * cos(radians(ang)), 1.25)
        prev = 'Hips'
        zs = [1.25, 0.95, 0.62, 0.30]
        for i in range(3):
            r0, r1 = 0.16 + 0.06 * i, 0.16 + 0.06 * (i + 1)
            h = P(r0 * sin(radians(ang)), r0 * cos(radians(ang)), zs[i])
            t = P(r1 * sin(radians(ang)), r1 * cos(radians(ang)), zs[i + 1])
            name = 'Shroud.%s.%d' % (nm, i + 1)
            bone(name, h, t, prev, i > 0)
            prev = name
    bpy.ops.object.mode_set(mode='OBJECT')
    mats = {'Shroud': make_mat('Shroud', 0x15131c, 0.9, double=True),
            'Skin': make_mat('Skin', 0x4a4650, 0.7),
            'Glow': make_mat('Glow', 0x301005, 0.5, emit=0xff7a1a)}

    def chain_w(p):
        z = p.z
        w = chain(z, [1.42, 1.62, 1.92, 2.02], ['Hips', 'Spine', 'Chest', 'Neck', 'Head'], [0.06, 0.08, 0.04, 0.04])
        if z < 1.3:
            ang = atan2(p.x, -p.y)
            k = smoothstep(1.3, 1.0, z)
            seg = chain(-z, [-0.95, -0.62], ['1', '2', '3'], [0.08, 0.08])
            dirs = {'F': cos(ang), 'B': -cos(ang), 'L': sin(ang), 'R': -sin(ang)}
            sw = {kk: max(0.0, v) ** 1.5 for kk, v in dirs.items()}
            tot = sum(sw.values())
            w = wscale(w, 1 - k)
            for kk, v in sw.items():
                for sn, sv in seg.items():
                    nm = 'Shroud.%s.%s' % (kk, sn)
                    w[nm] = w.get(nm, 0) + k * v / tot * sv
        return w

    # ---- shroud body + hood
    mb = MB()
    N = 22
    cols = [2 * pi * k / N for k in range(N)]
    body = Table([(0.30, 0.42, 0.40, 0.42), (0.6, 0.38, 0.36, 0.40), (1.0, 0.31, 0.26, 0.30), (1.3, 0.24, 0.18, 0.22),
                  (1.55, 0.21, 0.15, 0.18), (1.75, 0.23, 0.15, 0.17), (1.86, 0.24, 0.14, 0.16), (1.94, 0.16, 0.11, 0.13),
                  (2.00, 0.12, 0.11, 0.13)])
    Zs = [0.30, 0.48, 0.70, 0.95, 1.20, 1.42, 1.62, 1.78, 1.88, 1.95]
    rows = []
    # tattered hem: jagged spikes
    hem = []
    for k, phi in enumerate(cols):
        W, F, B = body(0.30)
        x, f = sexy2(phi, W, F, B, 2.0, 2.0)
        zz = 0.12 + 0.10 * rng.random() if k % 2 == 0 else 0.28 + 0.05 * rng.random()
        sc = 1.05 if k % 2 == 0 else 0.98
        p = P(x * sc, f * sc, zz)
        hem.append(mb.vert(p, chain_w(p)))
    rows.append(hem)
    for Z in Zs:
        W, F, B = body(Z)
        row = []
        for k, phi in enumerate(cols):
            x, f = sexy2(phi, W, F, B, 2.0, 2.0)
            fold = 0.015 * sin(6 * phi + Z * 3) * smoothstep(1.5, 0.5, Z)
            x += sin(phi) * fold
            f += cos(phi) * fold
            p = P(x, f, Z)
            row.append(mb.vert(p, chain_w(p)))
        mb.bridge(rows[-1], row)
        rows.append(row)
    # hood: rows around the head with a deep opening at the front
    hood = Table([(2.00, 0.13, 0.12, 0.14), (2.08, 0.15, 0.13, 0.17), (2.18, 0.15, 0.12, 0.17), (2.27, 0.12, 0.08, 0.15),
                  (2.33, 0.07, 0.03, 0.12)])
    open_ = Table([(2.00, 0.0), (2.04, 38), (2.12, 50), (2.22, 44), (2.28, 20), (2.31, 0.0)])
    hood_rows = [2.04, 2.10, 2.17, 2.24, 2.29]
    prev = rows[-1]
    M = N
    prev_open = [prev[k] for k in range(N)] + [prev[0]]
    for Z in hood_rows:
        op = radians(open_(Z)[0])
        W, F, B = hood(Z)
        row = []
        for k in range(M + 1):
            phi = op + (2 * pi - 2 * op) * k / M
            if op == 0 and k == M:
                row.append(row[0])
                continue
            x, f = sexy2(phi, W, F, B, 2.0, 2.0)
            p = P(x, f + 0.03, Z)
            row.append(mb.vert(p, {'Head': 1.0}))
        mb.bridge(prev_open, row, 0, closed=False)
        prev_open = row
    tip = P(0, -0.20, 2.36)
    mb.cap_end(prev_open[:M], mb.vert(tip, {'Head': 1.0}))
    # dark face void inside the hood
    fv = []
    for k in range(8):
        av = 2 * pi * k / 8
        fv.append(mb.vert(P(0.065 * sin(av), 0.07, 2.13 + 0.085 * cos(av)), {'Head': 1.0}))
    mb.cap_end(fv[::-1], mb.vert(P(0, 0.05, 2.13), {'Head': 1.0}))
    # sleeves: wide ragged cones
    for s in (1, -1):
        Sp = P(s * 0.21, 0.0, 1.86)
        d = Vector((s * sin(a), 0, -cos(a)))
        ef = Vector((0, -1, 0))
        es = d.cross(ef)
        sl_rows = [(-0.04, 0.09), (0.05, 0.10), (0.25, 0.11), (0.45, 0.12), (0.62, 0.15), (0.74, 0.18)]
        rings = []
        for i, (t, r) in enumerate(sl_rows):
            ring = []
            for k in range(8):
                ang = 2 * pi * k / 8
                tt = t + (0.05 * rng.random() if i == len(sl_rows) - 1 and k % 2 == 0 else 0.0)
                p = Sp + d * tt + ef * cos(ang) * r + es * sin(ang) * r
                sd = 'L' if s > 0 else 'R'
                w = chain(tt, [0.0, 0.40, 0.78], ['Shoulder.' + sd, 'UpperArm.' + sd, 'LowerArm.' + sd, 'Hand.' + sd], [0.04, 0.05, 0.03])
                ring.append(mb.vert(p, w))
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
    shroud = build_object('Shroud', mb, [mats['Shroud']], rig, uv=False)
    tris = {'Shroud': mb.tris()}
    # ---- bony hands with long claws
    mb = MB()
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        Sp = P(s * 0.21, 0.0, 1.86)
        d = Vector((s * sin(a), 0, -cos(a)))
        ef = Vector((0, -1, 0))
        es = d.cross(ef)
        inner = es * s
        wr = Sp + d * 0.78
        wf = lambda p, sd=sd: {'Hand.' + sd: 1.0}
        # wrist/forearm stub inside sleeve
        rings = []
        for t, rf, rs in ((-0.20, 0.025, 0.02), (0.0, 0.024, 0.016), (0.06, 0.034, 0.014), (0.10, 0.036, 0.012)):
            c = wr + d * t
            ring = [mb.vert(c + ef * cos(2 * pi * k / 6) * rf + es * sin(2 * pi * k / 6) * rs, wf(c)) for k in range(6)]
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.cap_start(rings[0], mb.vert(wr - d * 0.22, wf(wr)))
        mb.cap_end(rings[-1], mb.vert(wr + d * 0.11, wf(wr)))
        for j, fo in enumerate((-0.027, -0.009, 0.009, 0.027, 0.03)):
            thumbf = j == 4
            base = wr + d * (0.09 if not thumbf else 0.03) + ef * fo
            if thumbf:
                base = wr + d * 0.04 + ef * 0.032
            dirv = (d + inner * 0.35 + (ef * 0.5 if thumbf else Vector())).normalized()
            L = 0.15 if not thumbf else 0.09
            prev = None
            for i in range(4):
                t = i / 3
                bend = inner * 0.05 * t * t
                c = base + dirv * L * t + bend
                r = 0.0085 * (1 - 0.6 * t)
                ring = [mb.vert(c + ef * cos(2 * pi * k / 4) * r + es * sin(2 * pi * k / 4) * r, wf(c)) for k in range(4)]
                if prev:
                    mb.bridge(prev, ring)
                prev = ring
            claw = base + dirv * (L + 0.05) + inner * 0.09
            mb.cap_end(prev, mb.vert(claw, wf(claw)))
    hands = build_object('Hands', mb, [mats['Skin']], rig, uv=False)
    tris['Hands'] = mb.tris()
    # ---- ember eyes
    mb = MB()
    for s in (1, -1):
        c = P(s * 0.03, 0.115, 2.145)
        rings = []
        for th in (-1.0, -0.4, 0.3, 0.9):
            ring = []
            for k in range(6):
                ang = 2 * pi * k / 6
                rx, rz = 0.017, 0.0065
                tilt = 0.25 * s
                x = cos(ang) * rx * cos(th)
                z = sin(ang) * rz * cos(th) + x * tilt * s * -1
                ring.append(mb.vert(c + Vector((x, -0.006 * sin(th), z)), {'Head': 1.0}))
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.cap_start(rings[0], mb.vert(c + Vector((0, 0.006, 0)), {'Head': 1.0}))
        mb.cap_end(rings[-1], mb.vert(c + Vector((0, -0.007, 0)), {'Head': 1.0}))
    eyes = build_object('Eyes', mb, [mats['Glow']], rig, uv=False)
    tris['Eyes'] = mb.tris()
    return rig, tris


def nishi_float(Pz, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dz=0.06 * sin(w), rx=3 * sin(w + 0.5), rz=4 * sin(w * 0.5 * 2))
    Pz.rot('Spine', rx=4 + 2 * sin(w + 1))
    Pz.rot('Chest', rx=6 + 2 * sin(w + 1.5))
    Pz.rot('Neck', rx=10)
    Pz.rot('Head', rx=6 + 4 * sin(w + 2), rz=8 * sin(w))
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=-22 + 6 * sin(w + 0.8 * s), ry=-6 + 3 * sin(w), order='YXZ')
        Pz.side('LowerArm', s, rx=-30 + 8 * sin(w + 1.2))
        Pz.side('Hand', s, rx=-15 + 10 * sin(w + 1.8))
    for nm, ph in (('F', 0.0), ('B', pi), ('L', pi / 2), ('R', -pi / 2)):
        for i in range(1, 4):
            amp = 4 + 5 * i
            sgn = {'F': -1, 'B': 1, 'L': 0, 'R': 0}[nm]
            side = {'F': 0, 'B': 0, 'L': -1, 'R': 1}[nm]
            Pz.rot('Shroud.%s.%d' % (nm, i), rx=(6 + amp * sin(w - i * 0.9 + ph)) * (sgn if sgn else 0.5) + 3 * sin(w * 2 - i),
                   ry=side * amp * 0.6 * sin(w - i * 0.9 + ph))


def nishi_attack(Pz, frame, N):
    ks = [0, 8, 14, 20, 30]
    def seg(vals):
        for i in range(len(ks) - 1):
            if ks[i] <= frame <= ks[i + 1]:
                t = smoothstep(0, 1, (frame - ks[i]) / (ks[i + 1] - ks[i]))
                return lerp(vals[i], vals[i + 1], t)
        return vals[-1]
    Pz.reset()
    Pz.hips(df=seg([0, -0.10, 0.45, 0.30, 0]), dz=seg([0, 0.12, -0.05, 0.0, 0]), rx=seg([3, -12, 22, 14, 3]))
    Pz.rot('Spine', rx=seg([4, -10, 18, 10, 4]))
    Pz.rot('Chest', rx=seg([6, -14, 20, 12, 6]))
    Pz.rot('Neck', rx=seg([10, -6, 0, 6, 10]))
    Pz.rot('Head', rx=seg([6, -14, -18, -6, 6]))
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=seg([-25, -150, -40, -10, -25]), ry=seg([8, -30, 20, 30, 8]), order='YXZ')
        Pz.side('LowerArm', s, rx=seg([-30, -40, -5, -20, -30]))
        Pz.side('Hand', s, rx=seg([-15, 35, -30, -20, -15]))
    for nm, sg in (('F', -1), ('B', 1), ('L', 0), ('R', 0)):
        for i in range(1, 4):
            Pz.rot('Shroud.%s.%d' % (nm, i), rx=seg([4, -6, 10, 6, 4]) * (1 if sg >= 0 else -1) * (0.5 + 0.2 * i) * (1 if sg else 0.4))


def bake_nishi(rig):
    Pz = Poser(rig, {'alpha': 22})
    rig.animation_data_create()
    for name, N, loop, fn in (('Float', 60, True, nishi_float), ('Attack', 30, False, nishi_attack)):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        Pz.prevq = {}
        for f in range(N + 1):
            fn(Pz, (f % N) if loop else f, N)
            Pz.upd()
            Pz.key(f)
        set_linear(act)
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act).name = name
        tr.mute = True
        rig.animation_data.action = None
    Pz.reset()


# ============================================================================ scene, export, previews
def clear_scene():
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.actions,
                 bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            coll.remove(item)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.frame_start = 0


def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for o in bpy.context.scene.objects:
        o.select_set(o.type in ('MESH', 'ARMATURE'))
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_image_format='AUTO', export_cameras=False, export_lights=False, export_extras=False,
        export_skins=True, export_influence_nb=4, export_all_influences=False, export_def_bones=False,
        export_leaf_bone=False, export_morph=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
        export_reset_pose_bones=True, export_rest_position_armature=True, export_anim_single_armature=True,
        export_negative_frame='SLIDE')


def build_human(sex):
    clear_scene()
    S = make_spec(sex)
    rig = build_rig(S)
    face = face_texture(S)
    eye = eye_texture()
    chk = check_texture()
    mats = {
        'Skin': make_mat('Skin', 0x8d5a3b, 0.6, tex=face),
        'Hair': make_mat('Hair', 0x161210, 0.55),
        'Eye': make_mat('Eye', 0xffffff, 0.3, tex=eye),
        'Top': make_mat('Top', 0x3b6ea5 if sex == 'm' else 0x8a2f5a, 0.9, double=True),
        'Bottom': make_mat('Bottom', 0x2f5d3a if sex == 'm' else 0x2f4a7a, 0.9, double=True),
        'Accent': make_mat('Accent', 0xb0306a if sex == 'f' else 0xc8a040, 0.85, double=True),
        'Hat': make_mat('Hat', 0xf4f4f0, 0.9, tex=chk, double=True),
        'Shoe': make_mat('Shoe', 0x2a2420, 0.7),
    }
    tris = {}
    def add(res):
        ob, t = res
        tris[ob.name] = t
    add(build_body(S, mats, rig))
    S['bvh'] = body_bvh(S, S['body_mb'])
    add(build_head(S, mats, rig))
    if sex == 'm':
        add(build_hair(S, mats, rig, 'short'))
        add(build_hair(S, mats, rig, 'long'))
        add(build_beard(S, mats, rig))
        add(build_shirt_m(S, mats, rig))
        add(build_lungi(S, mats, rig))
        add(build_pants(S, mats, rig))
        add(build_tupi(S, mats, rig))
        add(build_cap(S, mats, rig))
        add(build_gamchha(S, mats, rig))
    else:
        add(build_hair(S, mats, rig, 'bob'))
        add(build_hair(S, mats, rig, 'long'))
        add(build_blouse_f(S, mats, rig))
        add(build_kameez_f(S, mats, rig))
        add(build_pants(S, mats, rig))
        add(build_salwar(S, mats, rig))
        add(build_saree(S, mats, rig))
        add(build_cap(S, mats, rig))
        add(build_hijab(S, mats, rig))
        add(build_orna(S, mats, rig))
    add(build_sandals(S, mats, rig))
    print('TRIS', S['name'], sum(tris.values()), tris)
    acts = bake_clips(rig, S, CLIPS)
    return S, rig, acts, tris


# ---------------------------------------------------------------------------- previews
def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    try:
        sc.eevee.taa_render_samples = 16
    except Exception:
        pass
    sc.view_settings.view_transform = 'Standard'
    if sc.world is None:
        sc.world = bpy.data.worlds.new('World')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = (0.55, 0.60, 0.68, 1.0)
    bg.inputs[1].default_value = 0.9
    for nm, rot, en in (('Key', (50, 0, -35), 3.2), ('Fill', (60, 0, 140), 1.2)):
        ld = bpy.data.lights.new(nm, 'SUN')
        ld.energy = en
        lo = bpy.data.objects.new(nm, ld)
        lo.rotation_euler = tuple(radians(v) for v in rot)
        sc.collection.objects.link(lo)
    cd = bpy.data.cameras.new('Cam')
    cam = bpy.data.objects.new('Cam', cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cd.type = 'ORTHO'
    sc.render.film_transparent = False
    return cam


def place_cam(cam, view, center, scale):
    cam.data.ortho_scale = scale
    ang = {'front': 0, 'q34': 35, 'side': 90, 'back': 180, 'q34r': -35, 'q34b': 145, 'q34br': -145}[view]
    r = 8.0
    a = radians(ang)
    cam.location = (center[0] + r * sin(a), center[1] - r * cos(a), center[2])
    cam.rotation_euler = (radians(90), 0, a)


def render_view(cam, view, center, scale, path, res=(360, 640)):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    place_cam(cam, view, center, scale)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def compose(paths, out, cols):
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        a = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        imgs.append(a.reshape(h, w, 4))
        bpy.data.images.remove(im)
    h = max(i.shape[0] for i in imgs)
    w = max(i.shape[1] for i in imgs)
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.ones((rows * h, cols * w, 4), dtype=np.float32)
    for k, im in enumerate(imgs):
        r, c = k // cols, k % cols
        y0 = (rows - 1 - r) * h
        sheet[y0:y0 + im.shape[0], c * w:c * w + im.shape[1]] = im
    img = bpy.data.images.new('sheet', cols * w, rows * h, alpha=True)
    img.pixels.foreach_set(sheet.ravel())
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    for p in paths:
        try:
            os.remove(p)
        except OSError:
            pass


def show_only(names):
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            o.hide_render = o.name not in names


def pose_at(rig, act, frame):
    rig.animation_data.action = act
    if act.slots:
        rig.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)


def clear_previews(prefix):
    if os.path.isdir(PREV_DIR):
        for n in os.listdir(PREV_DIR):
            if n.startswith(prefix) and n.endswith('.png'):
                os.remove(os.path.join(PREV_DIR, n))


def previews_human(S, rig, acts):
    os.makedirs(PREV_DIR, exist_ok=True)
    clear_previews(('m_' if S['sex'] == 'm' else 'f_'))
    tmp = os.path.join(PREV_DIR, '_tmp')
    os.makedirs(tmp, exist_ok=True)
    cam = setup_render()
    tag = 'm' if S['sex'] == 'm' else 'f'
    H = S['H']
    full = (0, 0, H / 2 + 0.02)
    if tag == 'm':
        outfits = {
            'default': ['Body', 'Head', 'HairShort', 'Shirt', 'Pants', 'Sandals'],
            'lungi_tupi_beard': ['Body', 'Head', 'HairShort', 'Beard', 'Shirt', 'Lungi', 'Tupi', 'Sandals'],
            'gamchha_lungi': ['Body', 'Head', 'HairShort', 'Lungi', 'Gamchha', 'Sandals', 'Shirt'],
            'cap_pants_longhair': ['Body', 'Head', 'HairLong', 'Shirt', 'Pants', 'Cap', 'Sandals'],
            'bare': ['Body', 'Head', 'HairShort', 'Sandals'],
        }
    else:
        outfits = {
            'default': ['Body', 'Head', 'HairShort', 'Shirt', 'Pants', 'Sandals'],
            'kameez_salwar_orna': ['Body', 'Head', 'HairLong', 'Kameez', 'Salwar', 'Orna', 'Sandals'],
            'saree': ['Body', 'Head', 'HairLong', 'Shirt', 'Saree', 'Sandals'],
            'hijab_kameez': ['Body', 'Head', 'HairLong', 'Kameez', 'Salwar', 'Hijab', 'Sandals'],
            'cap_pants': ['Body', 'Head', 'HairLong', 'Shirt', 'Pants', 'Cap', 'Sandals'],
            'bare': ['Body', 'Head', 'HairLong', 'Sandals'],
        }
    idle = acts['Idle']
    for oname, vis in outfits.items():
        show_only(vis)
        pose_at(rig, idle, 0)
        paths = []
        for v in ('front', 'side', 'q34', 'back'):
            p = os.path.join(tmp, '%s_%s_%s.png' % (tag, oname, v))
            render_view(cam, v, full, H + 0.2, p)
            paths.append(p)
        compose(paths, os.path.join(PREV_DIR, '%s_%s.png' % (tag, oname)), 4)
    # face close-ups
    hc = (0, 0, S['chin_z'] + 0.11)
    for oname, vis in (('face', ['Body', 'Head', 'HairShort', 'Shirt']),
                       (('face_beard', ['Body', 'Head', 'HairShort', 'Shirt', 'Beard']) if tag == 'm' else
                        ('face_long', ['Body', 'Head', 'HairLong', 'Kameez'])),
                       ('face_hats', None)):
        paths = []
        if vis:
            show_only(vis)
            pose_at(rig, idle, 0)
            for v in ('front', 'q34', 'side'):
                p = os.path.join(tmp, '%s_%s_%s.png' % (tag, oname, v))
                render_view(cam, v, hc, 0.42, p, (400, 400))
                paths.append(p)
            compose(paths, os.path.join(PREV_DIR, '%s_%s.png' % (tag, oname)), 3)
        else:
            hats = ['Tupi', 'Cap', 'Gamchha'] if tag == 'm' else ['Hijab', 'Cap', 'Orna']
            for h in hats:
                base = ['Body', 'Head', 'Shirt', 'HairShort' if h != 'Hijab' else 'HairLong'] + [h]
                show_only(base)
                pose_at(rig, idle, 0)
                for v in ('q34', 'q34r'):
                    p = os.path.join(tmp, '%s_%s_%s_%s.png' % (tag, oname, h, v))
                    render_view(cam, v if v != 'q34r' else 'q34r', (0, 0, S['chin_z'] + 0.05), 0.6, p, (400, 400))
                    paths.append(p)
            compose(paths, os.path.join(PREV_DIR, '%s_%s.png' % (tag, oname)), 2)
    # upper body close-ups, bare and dressed
    paths = []
    for vis in (['Body', 'Head', 'HairShort'], ['Body', 'Head', 'HairShort', 'Shirt']):
        show_only(vis)
        pose_at(rig, idle, 0)
        for v in ('front', 'q34', 'side'):
            p = os.path.join(tmp, '%s_torso_%d_%s.png' % (tag, len(paths), v))
            render_view(cam, v, (0, 0, S['shoulder'][2] - 0.1), 0.75, p, (400, 400))
            paths.append(p)
    compose(paths, os.path.join(PREV_DIR, '%s_torso.png' % tag), 3)
    # animation poses
    lowers = ['Lungi'] if tag == 'm' else ['Saree']
    for oname, vis in (('anims', outfits['default']), ('anims_skirt', None)):
        if vis is None:
            vis = (['Body', 'Head', 'HairShort', 'Shirt', 'Lungi', 'Sandals'] if tag == 'm'
                   else ['Body', 'Head', 'HairLong', 'Kameez', 'Salwar', 'Orna', 'Sandals'])
        show_only(vis)
        paths = []
        for clip, fr, view in (('Walk', 0, 'side'), ('Walk', 0, 'q34'), ('Walk', 8, 'side'), ('Run', 4, 'side'),
                               ('Swing', 4, 'q34'), ('Swing', 8, 'q34'), ('Talk', 40, 'q34'), ('Sit', 0, 'side'),
                               ('Pedal', 0, 'side'), ('Pedal', 12, 'q34'), ('Death', 20, 'side'), ('Death', 40, 'q34')):
            pose_at(rig, acts[clip], fr)
            p = os.path.join(tmp, '%s_%s_%s_%d_%s.png' % (tag, oname, clip, fr, view))
            render_view(cam, view, (0, 0, H / 2 + 0.02), H + 0.4, p, (360, 560))
            paths.append(p)
        compose(paths, os.path.join(PREV_DIR, '%s_%s.png' % (tag, oname)), 6)
    # Run from behind (third-person camera), 8 evenly spaced frames, skirt outfit
    vis = (['Body', 'Head', 'HairShort', 'Shirt', 'Lungi', 'Sandals'] if tag == 'm'
           else ['Body', 'Head', 'HairLong', 'Shirt', 'Saree', 'Sandals'])
    show_only(vis)
    for view in ('back', 'q34b'):
        paths = []
        for k in range(8):
            fr = round(k * 21 / 8)
            pose_at(rig, acts['Run'], fr)
            p = os.path.join(tmp, '%s_run_%s_%d.png' % (tag, view, k))
            render_view(cam, view, (0, 0, 0.85), 2.0, p, (260, 400))
            paths.append(p)
        compose(paths, os.path.join(PREV_DIR, '%s_run_%s.png' % (tag, view)), 8)
    # walk contact & pedal sheets (requested)
    for oname, clip, fr in (('walk_contact', 'Walk', 0), ('pedal', 'Pedal', 0)):
        vis = (['Body', 'Head', 'HairShort', 'Beard', 'Shirt', 'Lungi', 'Sandals'] if tag == 'm'
               else ['Body', 'Head', 'HairLong', 'Shirt', 'Saree', 'Sandals'])
        show_only(vis)
        pose_at(rig, acts[clip], fr)
        paths = []
        for v in ('front', 'side', 'q34'):
            p = os.path.join(tmp, '%s_%s_%s.png' % (tag, oname, v))
            render_view(cam, v, full, H + 0.3, p)
            paths.append(p)
        compose(paths, os.path.join(PREV_DIR, '%s_%s.png' % (tag, oname)), 3)
    rig.animation_data.action = None
    try:
        os.rmdir(tmp)
    except OSError:
        pass


def previews_nishi(rig):
    os.makedirs(PREV_DIR, exist_ok=True)
    tmp = os.path.join(PREV_DIR, '_tmp')
    os.makedirs(tmp, exist_ok=True)
    cam = setup_render()
    bpy.context.scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.10, 0.11, 0.16, 1)
    acts = {a.name: a for a in bpy.data.actions}
    paths = []
    for clip, fr, view in (('Float', 0, 'front'), ('Float', 0, 'side'), ('Float', 30, 'q34'),
                           ('Attack', 8, 'q34'), ('Attack', 14, 'side')):
        pose_at(rig, acts[clip], fr)
        p = os.path.join(tmp, 'n_%s_%d_%s.png' % (clip, fr, view))
        render_view(cam, view, (0, 0, 1.35), 3.1, p, (360, 560))
        paths.append(p)
    compose(paths, os.path.join(PREV_DIR, 'nishi.png'), 5)
    rig.animation_data.action = None
    try:
        os.rmdir(tmp)
    except OSError:
        pass


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    report = {}
    for sex in ('m', 'f'):
        if ONLY and sex not in ONLY:
            continue
        S, rig, acts, tris = build_human(sex)
        path = os.path.join(OUT_DIR, S['name'] + '.glb')
        export_glb(path)
        report[S['name']] = tris
        if not NO_PREVIEWS:
            previews_human(S, rig, acts)
    if not ONLY or 'n' in ONLY:
        clear_scene()
        rig, tris = build_nishi()
        bake_nishi(rig)
        export_glb(os.path.join(OUT_DIR, 'nishi.glb'))
        report['nishi'] = tris
        if not NO_PREVIEWS:
            previews_nishi(rig)
    for k, v in report.items():
        print('BUILT', k, sum(v.values()), 'tris', v)
    checker = os.path.join(HERE, 'check_glb.py')
    if os.path.exists(checker):
        files = [os.path.join(OUT_DIR, n + '.glb') for n in ('human_m', 'human_f', 'nishi')]
        sys.argv = [checker] + [f for f in files if os.path.exists(f)]
        runpy.run_path(checker, run_name='__main__')


if __name__ == '__main__':
    main()
