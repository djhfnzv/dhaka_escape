"""Nishi variants for the Dhaka game, built from scratch in Blender 5.x (background mode).

Exports game/assets/characters/nishi_{nishi,chaya,petni,daanob}.glb and renders docs/previews/nishi_variants.png.
Reuses the helpers in make_characters.py (mesh builder, materials, poser, export, render). The original
nishi.glb (make_characters.py) stays as it is; nishi_nishi.glb is the same spirit plus a Death clip.

  nishi   hooded shroud, ember eyes                         Float Attack Death
  chaya   shadow: thin, tall, long tatters and arms         Float Attack Death
  petni   pale ragged sari-shroud, long black hair, face    Float Attack Death Wail
  daanob  brute: hulking, hunched, horns, heavy arms        Float Attack (0.8 s wind-up, slam) Death

Every variant has the same 25 bones as nishi.glb (Hips Spine Chest Neck Head, Shoulder/UpperArm/LowerArm/Hand .L/.R,
Shroud.{F,B,L,R}.{1,2,3}) and the materials Shroud, Skin, Glow (+ Hair for petni). Faces glTF +Z, base at y = 0.

Run:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup ^
      --python D:\\gameBuild\\tools\\blender\\make_nishi_variants.py -- [--no-previews] [--only chaya,petni]
Deterministic (fixed seeds only).
"""
import bpy, os, sys, runpy, random
from math import sin, cos, pi, radians, atan2
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
mc = runpy.run_path(os.path.join(HERE, 'make_characters.py'), run_name='make_characters')
MB, build_object, make_mat, Poser = mc['MB'], mc['build_object'], mc['make_mat'], mc['Poser']
chain, smoothstep, lerp, P, Table, sexy2, wscale = mc['chain'], mc['smoothstep'], mc['lerp'], mc['P'], mc['Table'], mc['sexy2'], mc['wscale']
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
NO_PREVIEWS = '--no-previews' in ARGS
ONLY = set(ARGS[ARGS.index('--only') + 1].split(',')) if '--only' in ARGS else None
OUT_DIR, PREV_DIR = mc['OUT_DIR'], mc['PREV_DIR']

ONE = Table([(0.0, 1.0), (3.0, 1.0)])
VARIANTS = {
    'nishi': dict(seed=1337, sz=1.0, wtab=ONE, dtab=ONE, hunch=0.0, drop=0.0, head='hood', hem=(0.12, 0.10, 0.28, 0.05, 1.05),
                  arm=1.0, sleeve=1.0, claw=1.0, finger=1.0, hood_tip=0.20,
                  shroud=0x15131c, skin=0x4a4650, glow=(0x301005, 0xff7a1a)),
    'chaya': dict(seed=4242, sz=1.13, wtab=Table([(0.0, 0.55), (1.2, 0.58), (1.9, 0.66), (2.4, 0.72)]),
                  dtab=Table([(0.0, 0.60), (2.4, 0.75)]), hunch=0.06, drop=0.0, head='hood', hem=(0.02, 0.07, 0.34, 0.10, 1.12),
                  arm=1.28, sleeve=0.7, claw=1.45, finger=0.8, hood_tip=0.34,
                  shroud=0x07070b, skin=0x1b1b24, glow=(0x050a18, 0x8fb8ff)),
    'petni': dict(seed=777, sz=1.04, wtab=Table([(0.0, 1.05), (1.0, 0.92), (2.4, 0.88)]), dtab=Table([(0.0, 1.0), (2.4, 0.9)]),
                  hunch=0.05, drop=0.0, head='hair', hem=(0.04, 0.14, 0.18, 0.12, 1.10),
                  arm=1.08, sleeve=0.85, claw=1.2, finger=0.9, hood_tip=0.0,
                  shroud=0xcfc9bb, skin=0xa7ab9e, glow=(0x10180c, 0xc8ffd8)),
    'daanob': dict(seed=9001, sz=0.95, wtab=Table([(0.0, 1.20), (0.9, 1.30), (1.45, 1.55), (1.85, 1.80), (2.05, 1.30), (2.4, 1.15)]),
                   dtab=Table([(0.0, 1.15), (1.2, 1.25), (1.85, 1.45), (2.4, 1.15)]), hunch=0.34, drop=0.22, head='horns',
                   hem=(0.20, 0.05, 0.27, 0.04, 1.03), arm=1.15, sleeve=1.35, claw=1.35, finger=1.6, hood_tip=0.12,
                   shroud=0x3a1d14, skin=0x5c2c1f, glow=(0x200400, 0xff3a12)),
}


# ============================================================================ geometry
def build_spirit(name, V):
    rng = random.Random(V['seed'])

    def T(p):
        """Variant warp of the straight base figure: width / depth per height, forward hunch, height scale, head drop."""
        z = p.z
        w, d = V['wtab'](z)[0], V['dtab'](z)[0]
        h = V['hunch'] * smoothstep(1.0, 2.35, z) ** 1.6
        zz = z * V['sz'] - V['drop'] * smoothstep(1.5, 2.35, z)
        return Vector((p.x * w, p.y * d - h, zz))

    # arms and hands are not warped: they move with their shoulder (TA), so a wide variant gets broad shoulders,
    # not stretched sleeves
    arm = {}
    for s_, sd_ in ((1, 'L'), (-1, 'R')):
        arm[s_] = (P(s_ * 0.21, 0.0, 1.86), Vector((s_ * sin(radians(22)), 0, -cos(radians(22)))))
    mode = [0]

    def TA(p, s):
        Sp = arm[s][0]
        return T(Sp) + (Vector(p) - Sp)

    class MBX(MB):
        def vert(self, co, w, uv=(0.02, 0.02)):
            return MB.vert(self, TA(co, mode[0]) if mode[0] else T(Vector(co)), w, uv)

    ad = bpy.data.armatures.new('Armature')
    rig = bpy.data.objects.new('Armature', ad)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones

    def bone(nm, h, t, parent=None, connect=False, roll=(0, -1, 0), side=0):
        b = eb.new(nm)
        b.head, b.tail = (TA(h, side), TA(t, side)) if side else (T(h), T(t))
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.align_roll(Vector(roll))
    AL = V['arm']
    bone('Hips', P(0, 0, 1.25), P(0, 0, 1.42))
    bone('Spine', P(0, 0, 1.42), P(0, 0, 1.62), 'Hips', True)
    bone('Chest', P(0, 0, 1.62), P(0, 0, 1.92), 'Spine', True)
    bone('Neck', P(0, 0, 1.92), P(0, 0.03, 2.02), 'Chest', True)
    bone('Head', P(0, 0.03, 2.02), P(0, 0.05, 2.28), 'Neck', True)
    for s, sd in ((1, 'L'), (-1, 'R')):
        Sp, dv = arm[s]
        E = Sp + dv * 0.40 * AL
        Wr = E + dv * 0.38 * AL
        bone('Shoulder.' + sd, P(s * 0.04, 0, 1.85), Sp, 'Chest')
        bone('UpperArm.' + sd, Sp, E, 'Shoulder.' + sd, True, side=s)
        bone('LowerArm.' + sd, E, Wr, 'UpperArm.' + sd, True, side=s)
        bone('Hand.' + sd, Wr, Wr + dv * 0.22 * AL, 'LowerArm.' + sd, True, side=s)
    for nm, ang in (('F', 0), ('B', 180), ('L', 90), ('R', -90)):
        prev = 'Hips'
        zs = [1.25, 0.95, 0.62, 0.30]
        for i in range(3):
            r0, r1 = 0.16 + 0.06 * i, 0.16 + 0.06 * (i + 1)
            h = P(r0 * sin(radians(ang)), r0 * cos(radians(ang)), zs[i])
            t = P(r1 * sin(radians(ang)), r1 * cos(radians(ang)), zs[i + 1])
            bn = 'Shroud.%s.%d' % (nm, i + 1)
            bone(bn, h, t, prev, i > 0)
            prev = bn
    bpy.ops.object.mode_set(mode='OBJECT')
    mats = {'Shroud': make_mat('Shroud', V['shroud'], 0.9, double=True),
            'Skin': make_mat('Skin', V['skin'], 0.7),
            'Glow': make_mat('Glow', V['glow'][0], 0.5, emit=V['glow'][1])}
    if V['head'] == 'hair':
        mats['Hair'] = make_mat('Hair', 0x0c0a0b, 0.55, double=True)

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

    # ---- shroud body (+ hood)
    mb = MBX()
    N = 22
    cols = [2 * pi * k / N for k in range(N)]
    body = Table([(0.30, 0.42, 0.40, 0.42), (0.6, 0.38, 0.36, 0.40), (1.0, 0.31, 0.26, 0.30), (1.3, 0.24, 0.18, 0.22),
                  (1.55, 0.21, 0.15, 0.18), (1.75, 0.23, 0.15, 0.17), (1.86, 0.24, 0.14, 0.16), (1.94, 0.16, 0.11, 0.13),
                  (2.00, 0.12, 0.11, 0.13)])
    Zs = [0.30, 0.48, 0.70, 0.95, 1.20, 1.42, 1.62, 1.78, 1.88, 1.95]
    rows = []
    lo, lo_r, hi, hi_r, spike = V['hem']
    hem = []
    for k, phi in enumerate(cols):
        W, F, B = body(0.30)
        x, f = sexy2(phi, W, F, B, 2.0, 2.0)
        zz = lo + lo_r * rng.random() if k % 2 == 0 else hi + hi_r * rng.random()
        sc = spike if k % 2 == 0 else 0.98
        p = P(x * sc, f * sc, zz)
        hem.append(mb.vert(p, chain_w(p)))
    rows.append(hem)
    for Z in Zs:
        W, F, B = body(Z)
        row = []
        for k, phi in enumerate(cols):
            x, f = sexy2(phi, W, F, B, 2.0, 2.0)
            fold = 0.015 * sin(6 * phi + Z * 3) * smoothstep(1.5, 0.5, Z)
            if V['head'] == 'hair':   # sari: a diagonal pleat across the body
                fold += 0.012 * sin(9 * phi + Z * 7) * smoothstep(0.3, 1.6, Z)
            x += sin(phi) * fold
            f += cos(phi) * fold
            p = P(x, f, Z)
            row.append(mb.vert(p, chain_w(p)))
        mb.bridge(rows[-1], row)
        rows.append(row)
    if V['head'] in ('hood', 'horns'):
        hood = Table([(2.00, 0.13, 0.12, 0.14), (2.08, 0.15, 0.13, 0.17), (2.18, 0.15, 0.12, 0.17), (2.27, 0.12, 0.08, 0.15),
                      (2.33, 0.07, 0.03, 0.12)])
        open_ = Table([(2.00, 0.0), (2.04, 38), (2.12, 50), (2.22, 44), (2.28, 20), (2.31, 0.0)])
        prev_open = [rows[-1][k] for k in range(N)] + [rows[-1][0]]
        M = N
        for Z in [2.04, 2.10, 2.17, 2.24, 2.29]:
            op = radians(open_(Z)[0])
            W, F, B = hood(Z)
            row = []
            for k in range(M + 1):
                phi = op + (2 * pi - 2 * op) * k / M
                if op == 0 and k == M:
                    row.append(row[0])
                    continue
                x, f = sexy2(phi, W, F, B, 2.0, 2.0)
                row.append(mb.vert(P(x, f + 0.03, Z), {'Head': 1.0}))
            mb.bridge(prev_open, row, 0, closed=False)
            prev_open = row
        tip = P(0, -V['hood_tip'], 2.36 + 0.3 * (V['hood_tip'] - 0.2))
        mb.cap_end(prev_open[:M], mb.vert(tip, {'Head': 1.0}))
        fv = []   # dark face void inside the hood
        for k in range(8):
            av = 2 * pi * k / 8
            fv.append(mb.vert(P(0.065 * sin(av), 0.07, 2.13 + 0.085 * cos(av)), {'Head': 1.0}))
        mb.cap_end(fv[::-1], mb.vert(P(0, 0.05, 2.13), {'Head': 1.0}))
    else:  # petni: the sari closes round a thin neck; the head is separate (skin)
        neck = []
        for k, phi in enumerate(cols):
            x, f = sexy2(phi, 0.055, 0.05, 0.05, 2.0, 2.0)
            neck.append(mb.vert(P(x, f, 2.03), {'Neck': 1.0}))
        mb.bridge(rows[-1], neck)
    # sleeves: wide ragged cones
    for s in (1, -1):
        Sp, dv = arm[s]
        ef = Vector((0, -1, 0))
        es = dv.cross(ef)
        sd = 'L' if s > 0 else 'R'
        sl_rows = [(-0.04, 0.09), (0.05, 0.10), (0.25, 0.11), (0.45, 0.12), (0.62, 0.15), (0.74, 0.18)]
        rings = []
        mode[0] = s
        for i, (t, r) in enumerate(sl_rows):
            ring = []
            r *= V['sleeve']
            for k in range(8):
                ang = 2 * pi * k / 8
                tt = (t + (0.05 * rng.random() if i == len(sl_rows) - 1 and k % 2 == 0 else 0.0)) * V['arm']
                p = Sp + dv * tt + ef * cos(ang) * r + es * sin(ang) * r
                w = chain(tt, [0.0, 0.40 * AL, 0.78 * AL], ['Shoulder.' + sd, 'UpperArm.' + sd, 'LowerArm.' + sd, 'Hand.' + sd], [0.04, 0.05, 0.03])
                ring.append(mb.vert(p, w))
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
    mode[0] = 0
    build_object('Shroud', mb, [mats['Shroud']], rig, uv=False)
    tris = {'Shroud': mb.tris()}

    # ---- bony hands with claws (+ petni's head, daanob's horns: same Skin material)
    mb = MBX()
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        Sp, dv = arm[s]
        ef = Vector((0, -1, 0))
        es = dv.cross(ef)
        inner = es * s
        wr = Sp + dv * 0.78 * AL
        wf = lambda p, sd=sd: {'Hand.' + sd: 1.0}
        fk = V['finger']
        mode[0] = s
        rings = []
        for t, rf, rs in ((-0.20, 0.025, 0.02), (0.0, 0.024, 0.016), (0.06, 0.034, 0.014), (0.10, 0.036, 0.012)):
            c = wr + dv * t
            ring = [mb.vert(c + ef * cos(2 * pi * k / 6) * rf * fk + es * sin(2 * pi * k / 6) * rs * fk, wf(c)) for k in range(6)]
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.cap_start(rings[0], mb.vert(wr - dv * 0.22, wf(wr)))
        mb.cap_end(rings[-1], mb.vert(wr + dv * 0.11, wf(wr)))
        for j, fo in enumerate((-0.027, -0.009, 0.009, 0.027, 0.03)):
            thumbf = j == 4
            base = wr + dv * (0.09 if not thumbf else 0.03) + ef * fo * fk
            if thumbf:
                base = wr + dv * 0.04 + ef * 0.032 * fk
            dirv = (dv + inner * 0.35 + (ef * 0.5 if thumbf else Vector())).normalized()
            L = (0.15 if not thumbf else 0.09) * V['claw']
            prev = None
            for i in range(4):
                t = i / 3
                c = base + dirv * L * t + inner * 0.05 * t * t
                r = 0.0085 * (1 - 0.6 * t) * fk
                ring = [mb.vert(c + ef * cos(2 * pi * k / 4) * r + es * sin(2 * pi * k / 4) * r, wf(c)) for k in range(4)]
                if prev:
                    mb.bridge(prev, ring)
                prev = ring
            claw = base + dirv * (L + 0.05 * V['claw']) + inner * 0.09
            mb.cap_end(prev, mb.vert(claw, wf(claw)))
    mode[0] = 0
    if V['head'] == 'hair':   # gaunt pale head: an egg of rings, slightly forward
        hrows = [(2.04, 0.045, 0.05), (2.08, 0.075, 0.085), (2.14, 0.090, 0.098), (2.21, 0.090, 0.096), (2.27, 0.075, 0.080), (2.31, 0.045, 0.050)]
        prev = None
        for z, rx, rf in hrows:
            ring = [mb.vert(P(rx * sin(2 * pi * k / 10), 0.025 + rf * cos(2 * pi * k / 10) * (1.0 if cos(2 * pi * k / 10) > 0 else 0.85), z), {'Head': 1.0}) for k in range(10)]
            if prev:
                mb.bridge(prev, ring)
            else:
                mb.cap_start(ring, mb.vert(P(0, 0.02, 2.02), {'Head': 1.0}))
            prev = ring
        mb.cap_end(prev, mb.vert(P(0, 0.02, 2.335), {'Head': 1.0}))
    if V['head'] == 'horns':  # two hooked horns out of the hood
        for s in (1, -1):
            prev = None
            for i in range(6):
                t = i / 5
                c = P(s * (0.10 + 0.20 * t), 0.02 - 0.08 * t + 0.16 * t * t, 2.22 + 0.22 * t - 0.08 * t * t)
                r = 0.05 * (1 - 0.85 * t)
                ring = [mb.vert(c + Vector((0, cos(2 * pi * k / 6) * r, sin(2 * pi * k / 6) * r)), {'Head': 1.0}) for k in range(6)]
                if prev:
                    mb.bridge(prev, ring)
                prev = ring
            mb.cap_end(prev, mb.vert(P(s * 0.33, 0.13, 2.39), {'Head': 1.0}))
    build_object('Hands', mb, [mats['Skin']], rig, uv=False)
    tris['Hands'] = mb.tris()

    # ---- glowing eyes
    mb = MBX()
    big = 1.5 if V['head'] == 'horns' else 1.15 if V['head'] == 'hair' else 1.0
    ef = 0.115 if V['head'] != 'hair' else 0.118
    for s in (1, -1):
        c = P(s * 0.03 * (1.25 if V['head'] == 'hair' else 1.0), ef, 2.145 + (0.02 if V['head'] == 'hair' else 0.0))
        rings = []
        for th in (-1.0, -0.4, 0.3, 0.9):
            ring = []
            for k in range(6):
                ang = 2 * pi * k / 6
                rx, rz = 0.017 * big, 0.0065 * big
                x = cos(ang) * rx * cos(th)
                z = sin(ang) * rz * cos(th) - x * 0.25
                ring.append(mb.vert(c + Vector((x, -0.006 * sin(th), z)), {'Head': 1.0}))
            if rings:
                mb.bridge(rings[-1], ring)
            rings.append(ring)
        mb.cap_start(rings[0], mb.vert(c + Vector((0, 0.006, 0)), {'Head': 1.0}))
        mb.cap_end(rings[-1], mb.vert(c + Vector((0, -0.007, 0)), {'Head': 1.0}))
    build_object('Eyes', mb, [mats['Glow']], rig, uv=False)
    tris['Eyes'] = mb.tris()

    # ---- petni: long black hair, parted over the face, down to the waist
    if V['head'] == 'hair':
        mb = MBX()
        NS = 14
        for k in range(NS):
            ang = -pi + 2 * pi * (k + 0.5) / NS       # 0 = front
            if abs(ang) < 0.32:
                continue                                # the parting: the face shows
            front = cos(ang) > 0.3
            top = P(0.08 * sin(ang), 0.025 + 0.085 * cos(ang), 2.30)
            L = 0.95 + 0.25 * rng.random() - (0.35 if front else 0.0)
            prev = None
            for i in range(6):
                t = i / 5
                out = 0.10 + 0.07 * t + 0.03 * rng.random() * t
                z = 2.30 - L * t
                c = P(out * sin(ang), 0.025 + out * cos(ang) * (1.15 if front else 1.0), z)
                c = c.lerp(top, 0) if i else top
                wv = chain(z, [1.70, 1.95, 2.10], ['Spine', 'Chest', 'Neck', 'Head'], [0.1, 0.08, 0.05])
                r = 0.03 * (1 - 0.7 * t)
                tang = Vector((cos(ang), sin(ang), 0))    # strand cross-section: flat-ish ribbon (3 verts)
                ring = [mb.vert(c + tang * r * (k2 - 1) + Vector((sin(ang), -cos(ang), 0)) * (0.012 if k2 == 1 else 0), wv) for k2 in range(3)]
                if prev:
                    mb.bridge(prev, ring)
                prev = ring
        build_object('Hair', mb, [mats['Hair']], rig, uv=False)
        tris['Hair'] = mb.tris()
    return rig, tris


# ============================================================================ animation
def make_seg(ks):
    def seg(frame, vals):
        for i in range(len(ks) - 1):
            if ks[i] <= frame <= ks[i + 1]:
                t = smoothstep(0, 1, (frame - ks[i]) / (ks[i + 1] - ks[i]))
                return lerp(vals[i], vals[i + 1], t)
        return vals[-1]
    return seg


def anim_float(V, kind):
    # (frames, bob, lean, head tilt, arm hang, shroud amplitude)
    prm = {'nishi': (60, 0.06, 0, 0, 0, 1.0), 'chaya': (40, 0.04, 12, 0, -8, 1.5), 'petni': (90, 0.08, 4, 16, 14, 1.2),
           'daanob': (72, 0.03, 8, 0, 18, 0.6)}[kind]
    N, bob, lean, tilt, hang, sh = prm

    def fn(Pz, frame, n):
        w = 2 * pi * frame / n
        Pz.reset()
        Pz.hips(dz=bob * sin(w), rx=3 * sin(w + 0.5) + lean * 0.4, rz=4 * sin(w))
        Pz.rot('Spine', rx=4 + 2 * sin(w + 1) + lean * 0.3)
        Pz.rot('Chest', rx=6 + 2 * sin(w + 1.5) + lean * 0.3)
        Pz.rot('Neck', rx=10)
        Pz.rot('Head', rx=6 + 4 * sin(w + 2), rz=8 * sin(w) + tilt)
        for s in (1, -1):
            Pz.side('UpperArm', s, rx=-22 + hang + 6 * sin(w + 0.8 * s), ry=-6 + 3 * sin(w), order='YXZ')
            Pz.side('LowerArm', s, rx=-30 + hang * 0.8 + 8 * sin(w + 1.2))
            Pz.side('Hand', s, rx=-15 + 10 * sin(w + 1.8))
        for nm, ph in (('F', 0.0), ('B', pi), ('L', pi / 2), ('R', -pi / 2)):
            for i in range(1, 4):
                amp = (4 + 5 * i) * sh
                sgn = {'F': -1, 'B': 1, 'L': 0, 'R': 0}[nm]
                side = {'F': 0, 'B': 0, 'L': -1, 'R': 1}[nm]
                lag = (12 * i if nm == 'B' else 0) * lean / 12.0   # trailing tatters when gliding forward
                Pz.rot('Shroud.%s.%d' % (nm, i), rx=(6 + amp * sin(w - i * 0.9 + ph)) * (sgn if sgn else 0.5) + 3 * sin(w * 2 - i) + lag,
                       ry=side * amp * 0.6 * sin(w - i * 0.9 + ph))
    return N, True, fn


def anim_attack(V, kind):
    if kind == 'daanob':   # 0.8 s wind-up (arms overhead), slam at frame 24-27, recover: dodge by stepping out
        ks, N = [0, 22, 27, 34, 45], 45
        hips = dict(df=[0, -0.18, 0.40, 0.30, 0], dz=[0, 0.10, -0.22, -0.15, 0], rx=[3, -18, 38, 30, 3])
        spine, chest, neck, head = [4, -14, 26, 18, 4], [6, -18, 30, 20, 6], [10, -4, 6, 8, 10], [6, -18, -20, -8, 6]
        ua = ([-25, -175, -55, -40, -25], [8, -10, 10, 14, 8])
        la, hand = [-30, -20, -5, -15, -30], [-15, 20, -40, -30, -15]
    elif kind == 'chaya':  # a quick double-handed lunge
        ks, N = [0, 5, 9, 14, 20], 20
        hips = dict(df=[0, -0.08, 0.55, 0.35, 0], dz=[0, 0.08, -0.02, 0.0, 0], rx=[3, -10, 26, 16, 3])
        spine, chest, neck, head = [4, -8, 20, 12, 4], [6, -12, 22, 14, 6], [10, -4, 0, 6, 10], [6, -12, -20, -8, 6]
        ua = ([-25, -140, -30, -15, -25], [8, -35, 25, 30, 8])
        la, hand = [-30, -45, -2, -20, -30], [-15, 40, -30, -20, -15]
    else:                  # nishi (and petni): the original swipe
        ks, N = [0, 8, 14, 20, 30], 30
        hips = dict(df=[0, -0.10, 0.45, 0.30, 0], dz=[0, 0.12, -0.05, 0.0, 0], rx=[3, -12, 22, 14, 3])
        spine, chest, neck, head = [4, -10, 18, 10, 4], [6, -14, 20, 12, 6], [10, -6, 0, 6, 10], [6, -14, -18, -6, 6]
        ua = ([-25, -150, -40, -10, -25], [8, -30, 20, 30, 8])
        la, hand = [-30, -40, -5, -20, -30], [-15, 35, -30, -20, -15]
    seg = make_seg(ks)

    def fn(Pz, frame, n):
        Pz.reset()
        Pz.hips(df=seg(frame, hips['df']), dz=seg(frame, hips['dz']), rx=seg(frame, hips['rx']))
        Pz.rot('Spine', rx=seg(frame, spine))
        Pz.rot('Chest', rx=seg(frame, chest))
        Pz.rot('Neck', rx=seg(frame, neck))
        Pz.rot('Head', rx=seg(frame, head))
        for s in (1, -1):
            Pz.side('UpperArm', s, rx=seg(frame, ua[0]), ry=seg(frame, ua[1]), order='YXZ')
            Pz.side('LowerArm', s, rx=seg(frame, la))
            Pz.side('Hand', s, rx=seg(frame, hand))
        for nm, sg in (('F', -1), ('B', 1), ('L', 0), ('R', 0)):
            for i in range(1, 4):
                Pz.rot('Shroud.%s.%d' % (nm, i), rx=seg(frame, [4, -6, 10, 6, 4]) * (1 if sg >= 0 else -1) * (0.5 + 0.2 * i) * (1 if sg else 0.4))
    return N, False, fn


def anim_death(V, kind):
    """Dissolve: arms fling up, the body sinks and curls, the shroud spreads flat (the game fades and shrinks it)."""
    ks, N = [0, 6, 14, 24], 24
    seg = make_seg(ks)

    def fn(Pz, frame, n):
        Pz.reset()
        Pz.hips(dz=seg(frame, [0, 0.08, -0.45, -0.95]), rx=seg(frame, [3, -14, 18, 30]))
        Pz.rot('Spine', rx=seg(frame, [4, -12, 20, 32]))
        Pz.rot('Chest', rx=seg(frame, [6, -16, 18, 30]))
        Pz.rot('Neck', rx=seg(frame, [10, -20, 10, 20]))
        Pz.rot('Head', rx=seg(frame, [6, -30, -10, 25]))
        for s in (1, -1):
            Pz.side('UpperArm', s, rx=seg(frame, [-25, -160, -120, -60]), ry=seg(frame, [8, 30, 50, 70]), order='YXZ')
            Pz.side('LowerArm', s, rx=seg(frame, [-30, -10, -40, -70]))
            Pz.side('Hand', s, rx=seg(frame, [-15, 30, -20, -50]))
        for nm in ('F', 'B', 'L', 'R'):
            sg = {'F': -1, 'B': 1}.get(nm, 0)
            sd = {'L': -1, 'R': 1}.get(nm, 0)
            for i in range(1, 4):
                spread = seg(frame, [0, 10, 35, 55]) * (0.6 + 0.2 * i)
                Pz.rot('Shroud.%s.%d' % (nm, i), rx=spread * sg, ry=spread * sd * 0.8)
    return N, False, fn


def anim_wail(V, kind):
    """Petni's wail: head thrown back, arms spread, the whole figure trembling; 2 s loop."""
    N = 60

    def fn(Pz, frame, n):
        w = 2 * pi * frame / n
        tr = sin(w * 9) * 2.5 + sin(w * 13 + 1) * 1.5     # tremble
        Pz.reset()
        Pz.hips(dz=0.10 + 0.03 * sin(w), rx=-8 + tr * 0.3)
        Pz.rot('Spine', rx=-10 + tr * 0.4)
        Pz.rot('Chest', rx=-14 + tr * 0.5)
        Pz.rot('Neck', rx=-20 + tr)
        Pz.rot('Head', rx=-28 + tr, rz=10 * sin(w))
        for s in (1, -1):
            Pz.side('UpperArm', s, rx=-60 + 8 * sin(w * 2 + s), ry=55 + tr, order='YXZ')
            Pz.side('LowerArm', s, rx=-25 + tr)
            Pz.side('Hand', s, rx=20 + 2 * tr)
        for nm, ph in (('F', 0.0), ('B', pi), ('L', pi / 2), ('R', -pi / 2)):
            for i in range(1, 4):
                sgn = {'F': -1, 'B': 1, 'L': 0, 'R': 0}[nm]
                side = {'F': 0, 'B': 0, 'L': -1, 'R': 1}[nm]
                amp = 8 + 6 * i
                Pz.rot('Shroud.%s.%d' % (nm, i), rx=(10 + amp * sin(w * 3 - i + ph)) * (sgn if sgn else 0.5), ry=side * amp * sin(w * 3 - i + ph))
    return N, True, fn


def bake(rig, kind, V):
    Pz = Poser(rig, {'alpha': 22})
    rig.animation_data_create()
    clips = [('Float', anim_float), ('Attack', anim_attack), ('Death', anim_death)] + ([('Wail', anim_wail)] if kind == 'petni' else [])
    acts = {}
    for name, maker in clips:
        N, loop, fn = maker(V, kind)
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


# ============================================================================ main
def render_frames(rig, acts, kind, tmp):
    cam = mc['setup_render']()
    bpy.context.scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.10, 0.11, 0.16, 1)
    paths = []
    last = ('Wail', 30, 'q34') if kind == 'petni' else ('Death', 14, 'q34')
    atk = {'daanob': 22, 'chaya': 7, 'nishi': 12, 'petni': 12}[kind]
    for clip, fr, view in (('Float', 0, 'front'), ('Float', 0, 'side'), ('Float', 15, 'q34'), ('Attack', atk, 'q34'), last):
        mc['pose_at'](rig, acts[clip], fr)
        p = os.path.join(tmp, 'nv_%s_%s_%d_%s.png' % (kind, clip, fr, view))
        mc['render_view'](cam, view, (0, 0, 1.4), 3.2, p, (300, 520))
        paths.append(p)
    rig.animation_data.action = None
    return paths


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    tmp = os.path.join(PREV_DIR, '_tmp_nv')
    os.makedirs(tmp, exist_ok=True)
    all_paths, files = [], []
    for kind, V in VARIANTS.items():
        if ONLY and kind not in ONLY:
            continue
        mc['clear_scene']()
        rig, tris = build_spirit(kind, V)
        acts = bake(rig, kind, V)
        out = os.path.join(OUT_DIR, 'nishi_%s.glb' % kind)
        mc['export_glb'](out)
        files.append(out)
        print('BUILT', kind, sum(tris.values()), 'tris', tris)
        if not NO_PREVIEWS:
            all_paths += render_frames(rig, acts, kind, tmp)
    if all_paths:
        mc['compose'](all_paths, os.path.join(PREV_DIR, 'nishi_variants.png'), 5)
    try:
        os.rmdir(tmp)
    except OSError:
        pass
    checker = os.path.join(HERE, 'check_glb.py')
    sys.argv = [checker] + files
    runpy.run_path(checker, run_name='__main__')


if __name__ == '__main__':
    main()
