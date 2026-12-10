"""Stray dog (Dhaka desi / pariah dog) for the game, built from scratch in Blender 5.x (background mode).

Exports game/assets/characters/dog.glb and renders docs/previews/dog_*.png.
Reuses the helpers in make_characters.py (mesh builder, materials, poser, export, render).

Run:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup ^
      --python D:\\gameBuild\\tools\\blender\\make_dogs.py -- [--no-previews]

Conventions: metres, paws on the ground at z = 0, the dog faces Blender -Y (= glTF +Z), its left is +X.
Deterministic (no randomness).
"""
import bpy, os, sys, runpy
from math import sin, cos, pi, radians, copysign, sqrt
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
mc = runpy.run_path(os.path.join(HERE, 'make_characters.py'), run_name='make_characters')
MB, build_object, make_mat, Poser = mc['MB'], mc['build_object'], mc['make_mat'], mc['Poser']
chain, smoothstep, lerp, clamp, P = mc['chain'], mc['smoothstep'], mc['lerp'], mc['clamp'], mc['P']
catmull, wscale, wadd, gauss = mc['catmull'], mc['wscale'], mc['wadd'], mc['gauss']
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
NO_PREVIEWS = '--no-previews' in ARGS
OUT = os.path.join(mc['OUT_DIR'], 'dog.glb')
PREV_DIR = mc['PREV_DIR']

COAT, PATCH, NOSE, EYE = 0, 1, 2, 3
COATS = {'tan': 0xb98447, 'fawn': 0xd3ad78, 'black': 0x1d1b1a, 'brindle': 0x5e432b, 'white': 0xe9e3d6}

# ---------------------------------------------------------------------------- anatomy (x, f = forward, z)
TORSO = [  # f, z, half-width, top, bottom   (rings perpendicular to the spine curve)
    (-0.395, 0.505, 0.030, 0.022, 0.030),
    (-0.370, 0.500, 0.058, 0.044, 0.058),
    (-0.320, 0.492, 0.084, 0.058, 0.080),
    (-0.260, 0.486, 0.090, 0.064, 0.086),
    (-0.190, 0.482, 0.074, 0.064, 0.076),
    (-0.120, 0.482, 0.074, 0.066, 0.084),
    (-0.050, 0.483, 0.082, 0.070, 0.102),
    (0.020, 0.485, 0.090, 0.074, 0.126),
    (0.090, 0.490, 0.092, 0.072, 0.146),
    (0.150, 0.502, 0.090, 0.064, 0.132),
    (0.200, 0.535, 0.074, 0.058, 0.100),
    (0.250, 0.590, 0.064, 0.054, 0.072),
    (0.290, 0.638, 0.057, 0.050, 0.060),
    (0.325, 0.676, 0.050, 0.046, 0.050),
]
HEAD = [  # f, z, half-width, top, bottom   (cranium and muzzle, rings perpendicular to the head axis)
    (0.312, 0.712, 0.030, 0.028, 0.030),
    (0.330, 0.716, 0.052, 0.048, 0.044),
    (0.352, 0.718, 0.062, 0.052, 0.048),
    (0.378, 0.716, 0.064, 0.048, 0.048),
    (0.404, 0.708, 0.054, 0.040, 0.040),
    (0.430, 0.696, 0.040, 0.031, 0.032),
    (0.458, 0.687, 0.033, 0.026, 0.026),
    (0.488, 0.680, 0.028, 0.022, 0.021),
    (0.515, 0.675, 0.024, 0.019, 0.017),
    (0.535, 0.673, 0.018, 0.015, 0.013),
]
NOSE_TIP = (0.550, 0.674)
JAW = [  # lower jaw: f, z, half-width, top, bottom
    (0.385, 0.668, 0.034, 0.010, 0.016),
    (0.420, 0.665, 0.030, 0.010, 0.015),
    (0.460, 0.662, 0.025, 0.009, 0.012),
    (0.500, 0.660, 0.019, 0.008, 0.010),
]
CHIN = (0.525, 0.659)
FRONT_LEG = [  # x, f, z, r_side, r_front      top inside the body -> toes
    (0.034, 0.195, 0.462, 0.030, 0.044),
    (0.056, 0.180, 0.420, 0.040, 0.050),
    (0.068, 0.150, 0.350, 0.040, 0.045),
    (0.068, 0.130, 0.290, 0.030, 0.034),
    (0.067, 0.140, 0.190, 0.021, 0.024),
    (0.066, 0.150, 0.095, 0.017, 0.019),
    (0.066, 0.160, 0.045, 0.018, 0.020),
    (0.066, 0.185, 0.020, 0.022, 0.015),
]
FRONT_TOE = (0.066, 0.222, 0.014)
HIND_LEG = [
    (0.038, -0.260, 0.478, 0.040, 0.060),
    (0.060, -0.270, 0.450, 0.054, 0.070),
    (0.075, -0.225, 0.370, 0.054, 0.064),
    (0.076, -0.180, 0.290, 0.036, 0.042),
    (0.072, -0.235, 0.210, 0.026, 0.030),
    (0.070, -0.290, 0.140, 0.019, 0.024),
    (0.070, -0.280, 0.085, 0.016, 0.018),
    (0.070, -0.270, 0.038, 0.018, 0.020),
    (0.070, -0.245, 0.019, 0.021, 0.015),
]
HIND_TOE = (0.070, -0.208, 0.014)
TAIL = [(-0.372, 0.505, 0.024), (-0.420, 0.532, 0.022), (-0.458, 0.580, 0.019), (-0.478, 0.645, 0.016),
        (-0.462, 0.700, 0.013), (-0.418, 0.734, 0.010), (-0.375, 0.742, 0.007)]
TAIL_TIP = (-0.350, 0.738)
# joints for the rig (x, f, z)
J = dict(
    hips=(-0.27, 0.482), spine=(-0.12, 0.482), chest=(0.03, 0.486), neck=(0.20, 0.532), head=(0.322, 0.684),
    head_tip=(0.52, 0.676), jaw=(0.385, 0.662), jaw_tip=(0.525, 0.654),
    scap=(0.050, 0.095, 0.530), shoulder=(0.066, 0.180, 0.420), elbow=(0.068, 0.130, 0.290),
    wrist=(0.066, 0.150, 0.095), ftoe=(0.066, 0.222, 0.014),
    hip=(0.072, -0.270, 0.450), stifle=(0.076, -0.180, 0.290), hock=(0.070, -0.290, 0.140),
    hpaw=(0.070, -0.270, 0.038), htoe=(0.070, -0.208, 0.014),
)
TAIL_J = [(-0.380, 0.508), (-0.450, 0.565), (-0.478, 0.645), (-0.450, 0.708), (-0.365, 0.742)]
EAR = dict(base=(0.034, 0.344, 0.752), tip=(0.057, 0.334, 0.848))


# ---------------------------------------------------------------------------- desi build (stockier pariah dog)
# The tables above describe a leggy sighthound-like base; this pass lowers the body by DZ, shortens the legs to
# match, thickens the upper legs, deepens the ribcage, eases the belly tuck, thickens the neck, broadens the skull
# and shortens the muzzle.  Withers end up at about 0.51 m.
DZ = 0.05
MUZ = 0.88                      # muzzle length factor in front of the stop (f = 0.40)


def _leg_z(z):
    return z - DZ * clamp(z / 0.43, 0.0, 1.25)


def _muz(f):
    return f if f <= 0.40 else 0.40 + (f - 0.40) * MUZ


def _torso(row):
    f, z, W, T, B = row
    rib = smoothstep(-0.20, -0.05, f) * (1 - smoothstep(0.17, 0.24, f))
    hip = gauss(f + 0.27, 0.05)
    neck = smoothstep(0.17, 0.22, f)
    W = W * (1 + 0.09 * rib + 0.10 * hip + 0.12 * neck)
    B = B + 0.016 * rib + 0.012 * smoothstep(-0.30, -0.15, f) * (1 - rib) + 0.006 * neck
    T = T * (1 + 0.10 * neck) + 0.004 * rib
    return (f, z - DZ, W, T, B)


TORSO = [_torso(r) for r in TORSO]
HEAD = [(_muz(f), z - DZ, W * (1.10 if f < 0.41 else 1.05), T, B * (1.04 if f > 0.41 else 1.0)) for (f, z, W, T, B) in HEAD]
NOSE_TIP = (_muz(NOSE_TIP[0]), NOSE_TIP[1] - DZ)
JAW = [(_muz(f), z - DZ, W * 1.05, T, B) for (f, z, W, T, B) in JAW]
CHIN = (_muz(CHIN[0]), CHIN[1] - DZ)
TAIL = [(f, z - DZ, r * 1.1) for (f, z, r) in TAIL]
TAIL_TIP = (TAIL_TIP[0], TAIL_TIP[1] - DZ)
TAIL_J = [(f, z - DZ) for (f, z) in TAIL_J]
EAR = {k: (v[0] * 1.08, v[1], v[2] - DZ) for k, v in EAR.items()}


def _leg(rows, k_up, k_lo, paw):
    out = []
    n = len(rows)
    for i, (x, f, z, rs, rf) in enumerate(rows):
        k = lerp(k_up, k_lo, i / (n - 1))
        if i >= n - 2:
            k = paw
        out.append((x * 1.04, f, _leg_z(z), rs * k, rf * k))
    return out


FRONT_LEG = _leg(FRONT_LEG, 1.22, 1.12, 1.22)
HIND_LEG = _leg(HIND_LEG, 1.18, 1.12, 1.22)
FRONT_TOE = (FRONT_TOE[0] * 1.04, FRONT_TOE[1] + 0.008, FRONT_TOE[2])
HIND_TOE = (HIND_TOE[0] * 1.04, HIND_TOE[1] + 0.008, HIND_TOE[2])
for _k in ('hips', 'spine', 'chest', 'neck', 'head', 'head_tip', 'jaw', 'jaw_tip'):
    _f, _z = J[_k]
    J[_k] = (_muz(_f) if _k in ('head_tip', 'jaw_tip') else _f, _z - DZ)
for _k in ('scap', 'shoulder', 'elbow', 'wrist', 'ftoe', 'hip', 'stifle', 'hock', 'hpaw', 'htoe'):
    _x, _f, _z = J[_k]
    J[_k] = (_x * 1.04, _f + (0.008 if _k in ('ftoe', 'htoe') else 0.0), _leg_z(_z))


def V(t):
    return P(*t) if len(t) == 3 else P(0.0, t[0], t[1])


# ---------------------------------------------------------------------------- rig
def build_rig():
    ad = bpy.data.armatures.new('Armature')
    rig = bpy.data.objects.new('Armature', ad)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones

    def bone(name, h, t, parent=None, connect=False, roll=(0, 0, 1)):
        b = eb.new(name)
        b.head, b.tail = h, t
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.align_roll(Vector(roll))
    bone('Hips', V(J['hips']), V(J['spine']))
    bone('Spine', V(J['spine']), V(J['chest']), 'Hips', True)
    bone('Chest', V(J['chest']), V(J['neck']), 'Spine', True)
    bone('Neck', V(J['neck']), V(J['head']), 'Chest', True)
    bone('Head', V(J['head']), V(J['head_tip']), 'Neck', True)
    bone('Jaw', V(J['jaw']), V(J['jaw_tip']), 'Head')
    for i in range(4):
        bone('Tail%d' % (i + 1), V(TAIL_J[i]), V(TAIL_J[i + 1]), 'Hips' if i == 0 else 'Tail%d' % i, i > 0,
             roll=(0, 1, 0))
    for s, sd in ((1, 'L'), (-1, 'R')):
        m = lambda k: (s * J[k][0], J[k][1], J[k][2])
        bone('Ear.' + sd, P(s * EAR['base'][0], EAR['base'][1], EAR['base'][2]),
             P(s * EAR['tip'][0], EAR['tip'][1], EAR['tip'][2]), 'Head', roll=(0, -1, 0))
        bone('Scapula.' + sd, V(m('scap')), V(m('shoulder')), 'Chest', roll=(0, -1, 0))
        bone('UpperArm.' + sd, V(m('shoulder')), V(m('elbow')), 'Scapula.' + sd, True, roll=(0, -1, 0))
        bone('Forearm.' + sd, V(m('elbow')), V(m('wrist')), 'UpperArm.' + sd, True, roll=(0, -1, 0))
        bone('FrontPaw.' + sd, V(m('wrist')), V(m('ftoe')), 'Forearm.' + sd, True, roll=(0, 0, 1))
        bone('Thigh.' + sd, V(m('hip')), V(m('stifle')), 'Hips', roll=(0, -1, 0))
        bone('Shin.' + sd, V(m('stifle')), V(m('hock')), 'Thigh.' + sd, True, roll=(0, -1, 0))
        bone('Hock.' + sd, V(m('hock')), V(m('hpaw')), 'Shin.' + sd, True, roll=(0, -1, 0))
        bone('HindPaw.' + sd, V(m('hpaw')), V(m('htoe')), 'Hock.' + sd, True, roll=(0, 0, 1))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


# ---------------------------------------------------------------------------- weights
def w_body(p):
    x, f, z = p.x, -p.y, p.z
    w = chain(f, [J['spine'][0], J['chest'][0], J['neck'][0] + 0.01, J['head'][0]],
              ['Hips', 'Spine', 'Chest', 'Neck', 'Head'], [0.06, 0.07, 0.04, 0.025])
    sd = 'L' if x >= 0 else 'R'
    side = smoothstep(0.02, 0.07, abs(x))
    hf, hz = J['hip'][1], J['hip'][2]
    d = sqrt((f - hf) ** 2 + (z - hz) ** 2)
    sh = 0.5 * clamp(1 - d / 0.12) * side * smoothstep(0.52, 0.46, z)
    if sh > 0:
        w = wadd(wscale(w, 1 - sh), {'Thigh.' + sd: sh})
    sf, sz = J['shoulder'][1], J['shoulder'][2]
    d = sqrt((f - sf) ** 2 + (z - sz) ** 2)
    fs = 0.45 * clamp(1 - d / 0.13) * side * smoothstep(0.52, 0.46, z)
    if fs > 0:
        w = wadd(wscale(w, 1 - fs), {'Scapula.' + sd: fs * 0.55, 'UpperArm.' + sd: fs * 0.45})
    return w


def path_s(pts):
    s = [0.0]
    for a, b in zip(pts, pts[1:]):
        s.append(s[-1] + (b - a).length)
    return s


def project_s(p, pts, ss):
    best, bs = 9e9, 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        ab = b - a
        t = clamp((p - a).dot(ab) / max(ab.length_squared, 1e-9))
        d = (a + ab * t - p).length
        if d < best:
            best, bs = d, ss[i] + t * ab.length
    return bs


def leg_weights(kind, side):
    sd = 'L' if side > 0 else 'R'
    if kind == 'front':
        keys = ['scap', 'shoulder', 'elbow', 'wrist', 'ftoe']
        bones = ['Scapula', 'UpperArm', 'Forearm', 'FrontPaw']
    else:
        keys = ['hip', 'stifle', 'hock', 'hpaw', 'htoe']
        bones = ['Thigh', 'Shin', 'Hock', 'HindPaw']
    pts = [V((side * J[k][0], J[k][1], J[k][2])) for k in keys]
    ss = path_s(pts)

    def f(p):
        s = project_s(p, pts, ss)
        w = chain(s, ss[1:-1], [b + '.' + sd for b in bones], [0.022, 0.022, 0.016])
        if kind == 'hind':
            k = smoothstep(0.03, -0.04, s) * 0.5 + 0.5 * smoothstep(0.02, -0.06, s)
            if k > 0:
                w = wadd(wscale(w, 1 - k * 0.6), {'Hips': k * 0.6})
        else:
            k = smoothstep(0.03, -0.03, s - ss[1])
            if k > 0:
                w = wadd(wscale(w, 1 - k * 0.3), {'Chest': k * 0.3})
        return w
    return f


def tail_weights():
    pts = [V(t) for t in TAIL_J]
    ss = path_s(pts)

    def f(p):
        s = project_s(p, pts, ss)
        w = chain(s, ss[1:-1], ['Tail1', 'Tail2', 'Tail3', 'Tail4'], [0.03, 0.03, 0.03])
        k = smoothstep(0.02, -0.03, s)
        if k > 0:
            w = wadd(wscale(w, 1 - k), {'Hips': k})
        return w
    return f


# ---------------------------------------------------------------------------- geometry
def loft(mb, centers, dims, nseg, wfn, matfn, cap0=None, cap1=None, up=Vector((0, 0, 1)), ex=2.3):
    """Rings perpendicular to a polyline of centres; matfn(centroid, normal, ring, k) -> material."""
    n = len(centers)
    rings = []
    for i, c in enumerate(centers):
        t = (centers[min(i + 1, n - 1)] - centers[max(i - 1, 0)]).normalized()
        ef = up - t * up.dot(t)
        ef.normalize()
        es = t.cross(ef)
        W, T, B = dims[i]
        ring = []
        for k in range(nseg):
            a = 2 * pi * k / nseg
            ca, sa = cos(a), sin(a)
            vf = (T if ca >= 0 else B) * copysign(abs(ca) ** (2.0 / ex), ca)
            vs = W * copysign(abs(sa) ** (2.0 / ex), sa)
            p = c + ef * vf + es * vs
            ring.append(mb.vert(p, wfn(p)))
        if rings:
            A = rings[-1]
            for k in range(nseg):
                j = (k + 1) % nseg
                q = (A[k], A[j], ring[j], ring[k])
                cen = sum((mb.v[v] for v in q), Vector()) / 4
                nr = (mb.v[A[j]] - mb.v[A[k]]).cross(mb.v[ring[k]] - mb.v[A[k]]).normalized()
                mb.face(q, matfn(cen, nr, i, k))
        rings.append(ring)

    def cap(ring, pole, start, idx):
        pv = mb.vert(pole, wfn(pole))
        m = len(ring)
        for k in range(m):
            j = (k + 1) % m
            tri = (ring[j], ring[k], pv) if start else (ring[k], ring[j], pv)
            cen = (mb.v[tri[0]] + mb.v[tri[1]] + mb.v[tri[2]]) / 3
            nr = (mb.v[tri[1]] - mb.v[tri[0]]).cross(mb.v[tri[2]] - mb.v[tri[0]]).normalized()
            mb.face(tri, matfn(cen, nr, idx, k))
    if cap0 is not None:
        cap(rings[0], cap0, True, 0)
    if cap1 is not None:
        cap(rings[-1], cap1, False, n)
    return rings


def build_dog(mats, rig):
    mb = MB()

    def nf(n):
        return -n.y

    def mat_torso(c, n, i, k):
        f, z = -c.y, c.z
        if n.z < -0.33 and f > -0.30:
            return PATCH                                   # belly and under the chest
        if f > 0.11 and nf(n) > 0.25 and n.z < 0.35 and abs(n.x) < 0.8 and z < 0.64:
            return PATCH                                   # chest and throat
        return COAT
    tor = catmull(TORSO, 2)
    centers = [P(0.0, f, z) for (f, z, W, T, B) in tor]
    dims = [(W, T, B) for (f, z, W, T, B) in tor]
    loft(mb, centers, dims, 16, w_body, mat_torso, cap0=P(0, -0.405, 0.505 - DZ), cap1=P(0, 0.338, 0.688 - DZ), ex=2.1)

    # head: cranium and muzzle
    def w_head(p):
        return {'Head': 1.0}

    def mat_head(c, n, i, k):
        f = -c.y
        if f > 0.527:
            return NOSE
        if n.z < -0.8 and f > 0.41:
            return NOSE                                    # palate, seen when the jaw opens
        if n.z < -0.5 and f > 0.33:
            return PATCH                                   # under the cheeks
        return COAT
    centers = [P(0.0, f, z) for (f, z, W, T, B) in HEAD]
    dims = [(W, T, B) for (f, z, W, T, B) in HEAD]
    loft(mb, centers, dims, 14, w_head, mat_head, cap0=P(0, 0.305, 0.712 - DZ), cap1=P(0, NOSE_TIP[0], NOSE_TIP[1]), ex=2.05)
    # lower jaw
    def mat_jaw(c, n, i, k):
        return NOSE if n.z > 0.8 else PATCH
    centers = [P(0.0, f, z) for (f, z, W, T, B) in JAW]
    dims = [(W, T, B) for (f, z, W, T, B) in JAW]
    loft(mb, centers, dims, 8, lambda p: {'Jaw': 1.0}, mat_jaw, cap0=P(0, 0.375, 0.662 - DZ), cap1=P(0, CHIN[0], CHIN[1]))
    # eyes: dark half-ellipsoids looking forward and a little outward
    for s in (1, -1):
        c = P(s * 0.0535, 0.398, 0.727 - DZ)
        yaw = radians(42) * s
        fwd = Vector((sin(yaw), -cos(yaw), 0.08)).normalized()
        up = Vector((0, 0, 1))
        es = fwd.cross(up).normalized()
        upv = es.cross(fwd)
        rings = []
        for th in (0.0, 0.6, 1.1):
            cc = c + fwd * 0.008 * sin(th)
            rings.append([mb.vert(cc + upv * cos(a) * 0.0100 * cos(th) + es * sin(a) * 0.0135 * cos(th), {'Head': 1.0})
                          for a in [2 * pi * j / 8 for j in range(8)]])
        for r in range(2):
            mb.bridge(rings[r], rings[r + 1], EYE)
        mb.cap_end(rings[-1], mb.vert(c + fwd * 0.008, {'Head': 1.0}), EYE)
    # ears: upright, pointed, lighter inside
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        b = P(s * EAR['base'][0], EAR['base'][1], EAR['base'][2])
        tip = P(s * EAR['tip'][0], EAR['tip'][1], EAR['tip'][2])
        side = Vector((s * 0.85, 0.15 * s * 0, 0.0)).normalized()
        fwd = Vector((s * 0.25, -1.0, 0.1)).normalized()
        wv = lambda p: {'Ear.' + sd: 1.0}
        o = mb.vert(b + side * 0.022 - Vector((0, 0, 0.006)), wv(b))
        i_ = mb.vert(b - side * 0.020, wv(b))
        fr = mb.vert(b + fwd * 0.010, wv(b))
        bk = mb.vert(b - fwd * 0.012, wv(b))
        mid = mb.vert((b + tip) / 2 + fwd * 0.002, wv(b))   # slight cup on the front
        t = mb.vert(tip, wv(tip))
        tris = [((i_, fr, mid), PATCH), ((fr, o, mid), PATCH), ((i_, mid, t), COAT), ((mid, o, t), COAT),
                ((o, bk, t), COAT), ((bk, i_, t), COAT)]
        for tri, m in tris:
            mb.face(tri if s > 0 else tri[::-1], m)
    # legs
    for s in (1, -1):
        for kind, LEG, TOE, sock in (('front', FRONT_LEG, FRONT_TOE, 0.105), ('hind', HIND_LEG, HIND_TOE, 0.085)):
            leg = catmull(LEG[:6], 2)[:-1] + LEG[5:]
            centers = [P(s * x, f, z) for (x, f, z, rs, rf) in leg]
            dims = [(rs, rf, rf) for (x, f, z, rs, rf) in leg]

            def mat_leg(c, n, i, k, sock=sock):
                if c.z < sock:
                    return PATCH                           # white socks
                if c.z < 0.012 + 0.004:
                    return NOSE
                return COAT
            loft(mb, centers, dims, 8, leg_weights(kind, s), mat_leg,
                 cap1=P(s * TOE[0], TOE[1], TOE[2]), up=Vector((0, -1, 0)), ex=2.0)
    # tail: upright sickle curl with a light tip
    centers = [P(0.0, f, z) for (f, z, r) in TAIL]
    dims = [(r, r, r) for (f, z, r) in TAIL]
    loft(mb, centers, dims, 7, tail_weights(), lambda c, n, i, k: PATCH if i >= len(TAIL) - 1 else COAT,
         cap1=P(0.0, TAIL_TIP[0], TAIL_TIP[1]), up=Vector((0, 1, 0)), ex=2.0)
    ob = build_object('Dog', mb, [mats['Coat'], mats['CoatPatch'], mats['Nose'], mats['Eye']], rig, uv=False)
    return ob, mb.tris()


# ---------------------------------------------------------------------------- animation
LX = Vector((1, 0, 0))


def rot2(vf, vz, th):
    t = radians(th)
    return vf * cos(t) - vz * sin(t), vf * sin(t) + vz * cos(t)


def place_front(Pz, s, toe_f, toe_z, pitch, dx=0.0):
    """Front leg: toe target, paw pitch (deg, + lifts the toes, - curls them back), IK shoulder-elbow-wrist."""
    sd = 'L' if s > 0 else 'R'
    vf, vz = J['ftoe'][1] - J['wrist'][1], J['ftoe'][2] - J['wrist'][2]
    pf, pz = rot2(vf, vz, pitch)
    x = s * (J['ftoe'][0] + dx)
    wrist = P(x, toe_f - pf, toe_z - pz)
    Pz.ik('UpperArm.' + sd, 'Forearm.' + sd, wrist, Vector((0, 1, -0.2)), Vector((0, 1, 0)))
    Pz.orient('FrontPaw.' + sd, P(0, pf, pz) - P(0, 0, 0), LX, LX)


def place_hind(Pz, s, toe_f, toe_z, pitch, hock_tilt, dx=0.0, pole=None):
    sd = 'L' if s > 0 else 'R'
    vf, vz = J['htoe'][1] - J['hpaw'][1], J['htoe'][2] - J['hpaw'][2]
    pf, pz = rot2(vf, vz, pitch)
    hf, hz = J['hpaw'][1] - J['hock'][1], J['hpaw'][2] - J['hock'][2]
    kf, kz = rot2(hf, hz, hock_tilt)
    x = s * (J['htoe'][0] + dx)
    paw = (toe_f - pf, toe_z - pz)
    hock = P(x, paw[0] - kf, paw[1] - kz)
    Pz.ik('Thigh.' + sd, 'Shin.' + sd, hock, pole or Vector((0, -1, 0.1)), Vector((0, -1, 0)))
    Pz.orient('Hock.' + sd, P(0, kf, kz) - P(0, 0, 0), LX, LX)
    Pz.orient('HindPaw.' + sd, P(0, pf, pz) - P(0, 0, 0), LX, LX)


def stand_legs(Pz, crouch=0.0):
    for s in (1, -1):
        place_front(Pz, s, J['ftoe'][1], J['ftoe'][2], 0)
        place_hind(Pz, s, J['htoe'][1], J['htoe'][2], 0, 0)


GAITS = {  # cycle frames, speed m/s, duty factor, swing lift, phase offsets (leg -> phase), stance sweep cap
    'Walk': dict(N=24, v=1.2, duty=0.56, lift=0.05, ph={'HL': 0.0, 'FL': 0.25, 'HR': 0.5, 'FR': 0.75}, cap=0.38),
    'Trot': dict(N=15, v=3.0, duty=0.38, lift=0.07, ph={'FL': 0.0, 'HR': 0.0, 'FR': 0.5, 'HL': 0.5}, cap=0.42),
    'Run': dict(N=12, v=7.0, duty=0.22, lift=0.09, ph={'HL': 0.0, 'HR': 0.10, 'FR': 0.48, 'FL': 0.58}, cap=0.48),
}


def foot_path(p, duty, L, lift, run=False):
    """Toe forward offset, height and paw pitch for phase p (0 = touchdown)."""
    if p < duty:
        q = p / duty
        f = L / 2 - L * q
        pitch = -40 * smoothstep(0.75, 1.0, q)             # heel lifts as the paw rolls off
        return f, 0.0, pitch
    q = (p - duty) / (1 - duty)
    e = smoothstep(0.0, 1.0, q)
    f = lerp(-L / 2, L / 2, e)
    if run:
        f += 0.06 * sin(pi * q)                            # reach
    z = lift * sin(pi * min(1.0, q * 1.1)) ** 0.8
    pitch = lerp(-40, 0, smoothstep(0.0, 0.5, q)) - 30 * sin(pi * q) * (1 if q < 0.6 else 0.4) + 10 * smoothstep(0.7, 1.0, q)
    return f, z, pitch


def anim_gait(Pz, name, frame, N):
    g = GAITS[name]
    p = frame / N
    T = N / 30.0
    L = min(g['v'] * T * g['duty'], g['cap'])
    run = name == 'Run'
    w = 2 * pi * p
    Pz.reset()
    if name == 'Walk':
        Pz.hips(dz=-0.008 + 0.006 * cos(4 * w), rz=3 * sin(w), ry=1.5 * sin(w))
        Pz.rot('Spine', rz=-2 * sin(w))
        Pz.rot('Chest', rz=-2 * sin(w))
        Pz.rot('Neck', rx=-4 + 2 * cos(4 * w))
        Pz.rot('Head', rx=3 - 2 * cos(4 * w), rz=2 * sin(w))
        tail = (8, 12)
    elif name == 'Trot':
        Pz.hips(dz=-0.012 + 0.012 * cos(4 * w), ry=1.5 * sin(2 * w))
        Pz.rot('Neck', rx=2 + 2 * cos(4 * w))
        Pz.rot('Head', rx=2 - 3 * cos(4 * w))
        tail = (4, 6)
    else:
        flex = sin(w + 0.4)
        Pz.hips(dz=-0.020 + 0.035 * sin(w - 1.2), rx=-9 * flex)
        Pz.rot('Spine', rx=12 * flex)
        Pz.rot('Chest', rx=8 * flex)
        Pz.rot('Neck', rx=-8 - 6 * flex)
        Pz.rot('Head', rx=6 + 4 * flex)
        tail = (-30, 4)
    for i in range(1, 5):
        Pz.rot('Tail%d' % i, rx=(tail[0] / 4.0), rz=tail[1] * sin(w * (2 if name != 'Run' else 1) - i * 0.7))
    for e in ('L', 'R'):
        Pz.rot('Ear.' + e, rx=-12 if run else (-4 if name == 'Trot' else 0))
    Pz.upd()
    for leg, ph in g['ph'].items():
        s = 1 if leg[1] == 'L' else -1
        df, z, pitch = foot_path((p + 1.0 - ph) % 1.0, g['duty'], L, g['lift'], run)
        if leg[0] == 'F':
            Pz.rot('Scapula.' + leg[1], rx=-28 * df)
            Pz.upd()
            place_front(Pz, s, J['ftoe'][1] + df + (0.03 if run else 0.0), J['ftoe'][2] + z, pitch)
        else:
            tilt = -25 * smoothstep(0.0, 0.25, -df) if z == 0 else -12 * sin(pi * min(1, z / max(g['lift'], 1e-3)))
            place_hind(Pz, s, J['htoe'][1] + df - (0.04 if run else 0.0), J['htoe'][2] + z, pitch, tilt)


def anim_idle(Pz, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dz=0.002 * sin(3 * w))
    Pz.rot('Spine', rx=0.8 * sin(3 * w))
    Pz.rot('Chest', rx=-1.2 * sin(3 * w))
    Pz.rot('Neck', rx=-2 + 2 * sin(w + 0.5))
    Pz.rot('Head', rx=1, rz=10 * sin(w) * smoothstep(0.1, 0.3, t) * (1 - smoothstep(0.7, 0.9, t)))
    for e, t0 in (('L', 0.33), ('R', 0.68)):
        k = gauss(t - t0, 0.02)
        Pz.rot('Ear.' + e, rx=-25 * k, rz=(15 if e == 'L' else -15) * k)
    for i in range(1, 5):
        Pz.rot('Tail%d' % i, rz=9 * sin(2 * w * 2 - i * 0.8), rx=-2)
    Pz.upd()
    stand_legs(Pz)


def anim_bark(Pz, frame, N):
    t = frame / N
    k = gauss(t - 0.22, 0.07)              # the bark
    snap = smoothstep(0.08, 0.18, t) * (1 - smoothstep(0.24, 0.40, t))
    Pz.reset()
    Pz.hips(df=-0.015 - 0.01 * k, dz=-0.012, rx=-4 - 2 * k)
    Pz.rot('Spine', rx=-2)
    Pz.rot('Chest', rx=-3 - 3 * k)
    Pz.rot('Neck', rx=-8 + 8 * k)
    Pz.rot('Head', rx=4 - 8 * k)
    Pz.rot('Jaw', rx=32 * snap)
    for e in ('L', 'R'):
        Pz.rot('Ear.' + e, rx=-8 - 10 * k)
    for i in range(1, 5):
        Pz.rot('Tail%d' % i, rx=6, rz=6 * sin(2 * pi * t * 2 - i * 0.7))
    Pz.upd()
    for s in (1, -1):
        place_front(Pz, s, J['ftoe'][1] + 0.03, J['ftoe'][2], 0, dx=0.015)
        place_hind(Pz, s, J['htoe'][1] - 0.02, J['htoe'][2], 0, -4, dx=0.01)


def anim_lie(Pz, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dz=-0.29, df=-0.02, rx=-2)
    Pz.rot('Spine', rx=1 + 0.8 * sin(2 * w))
    Pz.rot('Chest', rx=-1.5 * sin(2 * w))
    Pz.rot('Neck', rx=-6 + 1.5 * sin(w))
    Pz.rot('Head', rx=12, rz=6 * sin(w))
    for i in range(1, 5):
        Pz.rot('Tail%d' % i, rx=-78 if i == 1 else -6, rz=(-30 if i == 1 else -24) + 2 * sin(w - i))
    for e in ('L', 'R'):
        Pz.rot('Ear.' + e, rx=-15)
    Pz.upd()
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        place_front(Pz, s, 0.46, 0.014, 82, dx=0.0)
        place_hind(Pz, s, -0.06, 0.014, 0, 82, dx=0.055, pole=Vector((0.8 * s, -1, 0.4)))


def anim_sniff(Pz, frame, N):
    t = frame / N
    down = smoothstep(0.0, 0.3, t) * (1 - smoothstep(0.72, 1.0, t))
    jit = sin(2 * pi * t * 9) * smoothstep(0.25, 0.35, t) * (1 - smoothstep(0.6, 0.7, t))
    Pz.reset()
    Pz.hips(df=0.01 * down, dz=-0.05 * down, rx=11 * down)
    Pz.rot('Spine', rx=6 * down)
    Pz.rot('Chest', rx=13 * down)
    Pz.rot('Neck', rx=74 * down)
    Pz.rot('Head', rx=-8 * down + 3 * jit, rz=8 * sin(2 * pi * t * 2) * down)
    for i in range(1, 5):
        Pz.rot('Tail%d' % i, rz=6 * sin(2 * pi * t * 3 - i), rx=-3 * down)
    Pz.upd()
    stand_legs(Pz)


CLIPS = [  # name, last frame, looping, function
    ('Idle', 90, True, anim_idle),
    ('Walk', 24, True, lambda Pz, f, N: anim_gait(Pz, 'Walk', f, N)),
    ('Trot', 15, True, lambda Pz, f, N: anim_gait(Pz, 'Trot', f, N)),
    ('Run', 12, True, lambda Pz, f, N: anim_gait(Pz, 'Run', f, N)),
    ('Bark', 18, True, anim_bark),
    ('Lie', 90, True, anim_lie),
    ('Sniff', 48, False, anim_sniff),
]


def bake(rig):
    Pz = Poser(rig, {})
    rig.animation_data_create()
    acts = {}
    for name, N, loop, fn in CLIPS:
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        Pz.prevq = {}
        for f in range(N + 1):
            fn(Pz, (f % N) if loop else f, N)
            Pz.upd()
            Pz.key(f)
        mc['set_linear'](act)
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act).name = name
        tr.mute = True
        rig.animation_data.action = None
        acts[name] = act
    Pz.reset()
    return acts


# ---------------------------------------------------------------------------- previews
def previews(rig, acts, mats):
    os.makedirs(PREV_DIR, exist_ok=True)
    for n in os.listdir(PREV_DIR):
        if n.startswith('dog_') and n.endswith('.png'):
            os.remove(os.path.join(PREV_DIR, n))
    tmp = os.path.join(PREV_DIR, '_tmp')
    os.makedirs(tmp, exist_ok=True)
    cam = mc['setup_render']()
    render, compose, pose_at = mc['render_view'], mc['compose'], mc['pose_at']
    ctr = (0, -0.05, 0.40)
    paths = []
    pose_at(rig, acts['Idle'], 0)
    for v in ('side', 'front', 'q34', 'back', 'q34b'):
        pth = os.path.join(tmp, 'dog_v_%s.png' % v)
        render(cam, v, ctr, 1.25, pth, (420, 420))
        paths.append(pth)
    compose(paths, os.path.join(PREV_DIR, 'dog_views.png'), 5)
    paths = []
    for v, c, sc in (('q34', (0, -0.45, 0.68), 0.32), ('side', (0, -0.42, 0.68), 0.32), ('q34b', (0, 0.0, 0.42), 0.8)):
        pth = os.path.join(tmp, 'dog_cu_%s.png' % v)
        render(cam, v, c, sc, pth, (420, 420))
        paths.append(pth)
    compose(paths, os.path.join(PREV_DIR, 'dog_closeup.png'), 3)
    # coat variants (three-quarter view)
    bsdf = mats['Coat'].node_tree.nodes['Principled BSDF']
    orig = tuple(bsdf.inputs['Base Color'].default_value)
    paths = []
    for name, hx in COATS.items():
        col = mc['hexcol'](hx) + (1.0,)
        bsdf.inputs['Base Color'].default_value = col
        mats['Coat'].diffuse_color = col
        pth = os.path.join(tmp, 'dog_c_%s.png' % name)
        render(cam, 'q34', ctr, 1.25, pth, (360, 360))
        paths.append(pth)
    bsdf.inputs['Base Color'].default_value = orig
    mats['Coat'].diffuse_color = orig
    compose(paths, os.path.join(PREV_DIR, 'dog_coats.png'), 5)
    # clip strips, side view, 6 frames each
    for name, N, loop, fn in CLIPS:
        paths = []
        for k in range(6):
            fr = round(k * N / (6 if loop else 5))
            pose_at(rig, acts[name], fr)
            pth = os.path.join(tmp, 'dog_%s_%d.png' % (name, k))
            render(cam, 'side', ctr, 1.35, pth, (300, 300))
            paths.append(pth)
        compose(paths, os.path.join(PREV_DIR, 'dog_clip_%s.png' % name.lower()), 6)
    rig.animation_data.action = None
    try:
        os.rmdir(tmp)
    except OSError:
        pass


def main():
    mc['clear_scene']()
    rig = build_rig()
    mats = {'Coat': make_mat('Coat', COATS['tan'], 0.85),
            'CoatPatch': make_mat('CoatPatch', 0xeee2c8, 0.85),
            'Nose': make_mat('Nose', 0x141110, 0.45),
            'Eye': make_mat('Eye', 0x2b1a0c, 0.2)}
    ob, tris = build_dog(mats, rig)
    print('TRIS dog', tris)
    acts = bake(rig)
    mc['export_glb'](OUT)
    if not NO_PREVIEWS:
        previews(rig, acts, mats)
    checker = os.path.join(HERE, 'check_glb.py')
    sys.argv = [checker, OUT]
    runpy.run_path(checker, run_name='__main__')


if __name__ == '__main__':
    main()
