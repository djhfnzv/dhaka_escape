"""Rigged vehicles. The game's cng, rickshaw and bus get skeletons, modelled wheels and moving parts; the motorcycle, leguna
(human hauler) and van-gari are new (the sedan has its own script, make_sedan.py). Mesh names follow the vehicle contract (Paint = recoloured per vehicle, Trim, Glass, Head, Tail).
  python3 make_vehicles_rigged.py REPO OUT_DIR BLEND_DIR [name ...]
"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
REPO, OUT, BL = sys.argv[1:4]; ONLY = sys.argv[4:]
VEH = f'{REPO}/game/assets/vehicles/'; tau = 2 * math.pi
WHITE, CHROME, STEEL, DGREY, BLACK, RUBBER = (.97, .97, .96), (.78, .8, .82), (.46, .48, .5), (.2, .21, .22), (.06, .06, .065), (.085, .083, .08)
RED, YELLOW, GREEN, BLUE, ORANGE, PINK, TEAL, NAVY, WOOD, CREAM, GOLD = (.8, .1, .12), (.97, .78, .1), (.07, .5, .22), (.12, .33, .75), (.95, .45, .08), (.92, .33, .58), (.08, .58, .56), (.06, .1, .3), (.50, .34, .19), (.92, .88, .78), (.86, .66, .2)
LAMP, TAILC, GLASS = (.92, .93, .9), (.62, .04, .05), (.13, .18, .22)
lin2s = lambda c: 12.92 * c if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055

# ---------------------------------------------------------------- reading a GLB as loose triangles
def read_glb(path):
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); b = d[28 + n:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; t = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
        arr = np.frombuffer(b, t, a['count'] * c, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, c).astype(np.float64)
        return arr / {5121: 255, 5123: 65535}[a['componentType']] if a.get('normalized') else arr
    out = {}
    for nd in j['nodes']:
        if 'mesh' not in nd: continue
        q = nd.get('rotation', [0, 0, 0, 1]); M = np.array(Quaternion((q[3], q[0], q[1], q[2])).to_matrix()); t = np.array(nd.get('translation', [0, 0, 0])); L = []
        for p in j['meshes'][nd['mesh']]['primitives']:
            A = p['attributes']; P = acc(A['POSITION']) @ M.T + t; N = acc(A['NORMAL']) @ M.T; C = acc(A['COLOR_0'])[:, :3]
            for f in acc(p['indices']).astype(int).reshape(-1, 3): L.append((P[f], N[f], C[f]))
        out[nd['name']] = L
    ex = next((json.loads(v) if isinstance(v, str) else v for k, v in (j['scenes'][0].get('extras') or {}).items() if k.startswith('dhaka')), {})
    return out, ex, {nd['name']: (Vector(nd.get('translation', (0, 0, 0))), Quaternion((lambda r: (r[3], r[0], r[1], r[2]))(nd.get('rotation', [0, 0, 0, 1])))) for nd in j['nodes']}
def add_tris(part, tris, bone, keep=lambda p, n, c: True, tint=None):
    """bone: a name or f(centroid, mean normal) -> name (None drops the face)."""
    for P, N, C in tris:
        m, n = P.mean(0), N.mean(0)
        if not keep(m, n, C.mean(0)): continue
        b = bone(m, n) if callable(bone) else bone
        if b is None: continue
        part.bone = b; part.face([tuple(p) for p in P], [tuple(lin2s(x) * (tint or 1) for x in c) for c in C], True, None, [Vector(x) for x in N])
def clip_tris(tris, axis, val):
    """Cut every triangle along the plane coord[axis] = val."""
    out = []
    for P, N, C in tris:
        s = P[:, axis] - val
        if (s > 1e-6).any() and (s < -1e-6).any():
            for sg in (1, -1):
                poly = []
                for i in range(3):
                    k = (i + 1) % 3; a, b = s[i] * sg, s[k] * sg
                    if a >= -1e-9: poly.append((P[i], N[i], C[i]))
                    if a * b < -1e-14:
                        t = a / (a - b); poly.append(tuple(x[i] + (x[k] - x[i]) * t for x in (P, N, C)))
                for i in range(1, len(poly) - 1): out.append(tuple(np.array([poly[0][w], poly[i][w], poly[i + 1][w]]) for w in range(3)))
        else: out.append((P, N, C))
    return out

# ---------------------------------------------------------------- wheels (axle along z; `out` = +1/-1, the side the rim faces)
def lathe_z(part, c, prof, seg, rgb, out=1, smooth=True):
    """prof: [(radius, z)] from the back of the tyre round to the hub; revolved about z."""
    c = Vector(c); cf = rgb if callable(rgb) else (lambda i: rgb)
    pt = lambda r, z, k: c + Vector((r * math.cos(tau * k / seg), r * math.sin(tau * k / seg), z * out))
    for i in range(len(prof) - 1):
        for k in range(seg):
            q = [pt(*prof[i], k), pt(*prof[i], k + 1), pt(*prof[i + 1], k + 1), pt(*prof[i + 1], k)]
            part.face(q if out < 0 else q[::-1], cf(i), smooth) if prof[i + 1][0] > 1e-6 else part.face((q[:3] if out < 0 else q[:3][::-1]), cf(i), smooth)
def car_wheel(part, c, r, w, out, rim=(.70, .72, .75), style='alloy', seg=22):
    h = w / 2; R = r * (.66 if style != 'bus' else .56)
    lathe_z(part, c, [(R * .9, -h * .9), (r * .93, -h), (r, -h * .72), (r, h * .72), (r * .93, h), (R * 1.02, h * .92)], seg, lambda i: RUBBER if i != 2 else (.07, .07, .07), out)
    c = Vector(c)
    for k in range(seg):                              # tread blocks: darker grooves across the tyre
        a = tau * (k + .5) / seg; u = Vector((math.cos(a), math.sin(a), 0)); t = Vector((-math.sin(a), math.cos(a), 0)) * r * .018; z = Vector((0, 0, h * .7)); o = c + u * (r * 1.002)
        part.face([o - t - z, o + t - z, o + t + z, o - t + z], (.03, .03, .03))
    if style == 'alloy':
        lathe_z(part, c, [(R * 1.02, h * .92), (R * .93, h * .98), (R * .88, h * .3)], seg, rim, out); lathe_z(part, c, [(R * .88, h * .3), (.02, h * .2)], seg, (.10, .10, .11), out)
        for k in range(5):
            for d in (-.16, .16):
                a = tau * k / 5; u = Vector((math.cos(a), math.sin(a), 0)); v = Vector((math.cos(a + d), math.sin(a + d), 0)); t = Vector((-math.sin(a + d), math.cos(a + d), 0)) * R * .065; z = Vector((0, 0, out))
                A, B_ = c + u * R * .12 + z * h * .86, c + v * R * .92 + z * h * .8; q = [A - t, A + t, B_ + t * 1.1, B_ - t * 1.1]
                n = (q[1] - q[0]).cross(q[2] - q[0]); part.face(q if n.z * out > 0 else q[::-1], rim)
                for e in (1, -1):
                    s = [A + t * e, B_ + t * e * 1.1, B_ + t * e * 1.1 - z * h * .35, A + t * e - z * h * .35]; n = (s[1] - s[0]).cross(s[2] - s[0]); part.face(s if n.dot(t * e) > 0 else s[::-1], tuple(x * .7 for x in rim))
        lathe_z(part, c, [(R * .2, h * .6), (R * .2, h * .92), (0, h * .96)], 10, rim, out)
    else:
        lathe_z(part, c, [(R * 1.02, h * .92), (R * .95, h * .95), (R * .86, h * .45), (R * .55, h * .62), (R * .32, h * .62), (R * .3, h * .95), (0, h)], seg, lambda i: rim if i < 4 else (tuple(x * .75 for x in rim) if style != 'bus' else (.35, .1, .08)), out)
        n = 8 if style == 'bus' else 4
        for k in range(n):
            a = tau * (k + .5) / n; u = Vector((math.cos(a), math.sin(a), 0)); part.disc(c + u * R * .70 + Vector((0, 0, out * h * .56)), (0, 0, out), R * .085, (.05, .05, .05), 7)
            part.disc(c + u * R * .43 + Vector((0, 0, out * h * .66)), (0, 0, out), R * .055, CHROME, 6, .02)
    lathe_z(part, c, [(R * .9, h * .85), (R * .85, h * .1), (.03, 0)], 14, (.09, .09, .10), -out)         # the back: brake drum
def torus_z(part, c, R, r, rgb, seg, ts, sq=1.0):
    c = Vector(c)
    pt = lambda a, b: c + Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * sq * math.sin(b)))
    for i in range(seg):
        for j in range(ts):
            a0, a1, b0, b1 = tau * i / seg, tau * (i + 1) / seg, tau * j / ts, tau * (j + 1) / ts
            part.face([pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1)], rgb, True)
def spoke_wheel(part, c, r, w=.045, n=20, deco=None, seg=26, disc=None):
    c = Vector(c); torus_z(part, c, r - w * .5, w * .5, RUBBER, seg, 7); torus_z(part, c, r - w * 1.05, w * .30, CHROME, seg, 5, 1.3)
    part.tube(c - Vector((0, 0, .045)), c + Vector((0, 0, .045)), .026, CHROME, 8)
    for k in range(n):
        a = tau * k / n; s = 1 if k % 2 else -1; b = a + .5 * (1 if k % 4 < 2 else -1); p = c + Vector((math.cos(b) * .024, math.sin(b) * .024, s * .035)); q = c + Vector((math.cos(a) * (r - w * 1.1), math.sin(a) * (r - w * 1.1), 0)); part.tube(p, q, .0028, (.7, .72, .74), 3, False)
    if deco:                                          # plastic tassel rings between the spokes, as on decorated rickshaws
        for k in range(10): a = tau * (k + .5) / 10; part.disc(c + Vector((math.cos(a), math.sin(a), 0)) * r * .55, (0, 0, 1), .022, deco[k % len(deco)], 6, .012)
    if disc: part.disc(c + Vector((0, 0, disc)), (0, 0, 1), r * .42, (.55, .56, .58), 18, .005, r * .2)

# ---------------------------------------------------------------- shared clips
def ease(t): return t * t * (3 - 2 * t)
def spin(turns, t): return dict(r=(0, 0, -tau * turns * t))
def bob(t, a=.006): return dict(l=(0, a * math.sin(tau * 2 * t) + a * .5 * math.sin(tau * 5 * t), 0), r=(.004 * math.sin(tau * 3 * t), 0, .004 * math.sin(tau * 2 * t + 1)))
def base_clips(rig, wheels, steer=(), sw=None, a=.45, ackerman=True, idle=True, extra=None):
    """wheels: {bone: radius}; steer: bones turned about their own y; sw: steering wheel bone."""
    rmax = max(wheels.values()); w = list(wheels.items())
    rig.clip('Drive', 1.0, lambda t: {**{b: spin(round(2 * rmax / r), t) for b, r in w}, 'Body': bob(t), **(extra(t) if extra else {})}, step=1)
    if steer:
        s = lambda t: math.sin(tau * t) * a
        rig.clip('Steer', 3.0, lambda t: {**{b: dict(r=(0, s(t), 0)) for b in steer}, **({sw: dict(r=(0, s(t) * 5, 0))} if sw else {}), 'Body': dict(r=(s(t) * .06, 0, 0), l=(0, 0, 0))}, step=3)
    if idle: rig.clip('EngineIdle', 1.0, lambda t: {'Body': dict(l=(0, .0016 * math.sin(tau * 12 * t), 0), r=(.0022 * math.sin(tau * 8 * t), 0, 0))}, step=1)
def finish(name, parts, bones, clips, ex, ao=(.55, .7), rough={}):
    obs = [p.finish() for p in parts if p.f]; bake_ao(obs, ao[0], 22, ao[1]); rig = Rig(bones); rig.bind(obs); clips(rig)
    mats = dict(Paint=dict(pbr=dict(roughnessFactor=.38, metallicFactor=.1)), Trim=dict(pbr=dict(roughnessFactor=.55, metallicFactor=.05)), Cabin=dict(pbr=dict(roughnessFactor=.9, metallicFactor=0)), Load=dict(pbr=dict(roughnessFactor=.75, metallicFactor=0)),
        Glass=dict(alphaMode='BLEND', doubleSided=True, pbr=dict(baseColorFactor=[1, 1, 1, .45], roughnessFactor=.06, metallicFactor=0)), Head=dict(pbr=dict(roughnessFactor=.12, metallicFactor=0)), Tail=dict(pbr=dict(roughnessFactor=.25, metallicFactor=0)))
    export(f'{OUT}/{name}_rig.glb', f'{BL}/{name}.blend', mats, {'dhaka_rig': ex})
def P5(): return [RPart(n) for n in ('Paint', 'Trim', 'Glass', 'Head', 'Tail')]
def wheel_ex(d, front): return [dict(bone=b, r=round(r, 3), axis='z', front=b in front) for b, r in d.items()]

# ================================================================ CNG
def cng():
    S, ex, _ = read_glb(VEH + 'cng.glb'); paint, trim, glass, head, tail = P5(); r = ex['wheelR']; WP = ex['wheelPos']; fx = 1.13
    junk = lambda m, n, c: not (m[0] > .98 and m[1] < .62 and abs(m[2]) < .24)      # the broken front mudguard and springs of the converted model
    for p, k in ((paint, 'Paint'), (trim, 'Trim'), (glass, 'Glass'), (head, 'Head'), (tail, 'Tail')): add_tris(p, S[k], 'Body', junk)
    # front: raked leg, coil spring, mudguard, wheel; the handlebar in the cab turns with it
    trim.bone = paint.bone = 'Steer'; c = Vector((fx, r, 0)); top = Vector((.86, .78, 0)); ax = (top - Vector((fx - .06, r, 0))).normalized()
    for s in (-1, 1): trim.poly([c + Vector((0, 0, s * .075)), c + Vector((-.10, .13, s * .08)), c + Vector((-.13, .26, s * .05))], .02, DGREY, 7)
    trim.tube(c + Vector((-.13, .26, -.06)), c + Vector((-.13, .26, .06)), .026, DGREY, 8); trim.tube(c + Vector((-.13, .26, 0)), top, .032, DGREY, 9)
    sp = [c + Vector((-.05, .06, .105)) + (Vector((-.11, .27, 0)) * (k / 40)) + Vector((math.cos(k * .95) * .03, 0, math.sin(k * .95) * .03)) for k in range(41)]; trim.poly(sp, .006, (.75, .12, .1), 4)
    def mg(s, t, e=0): a = math.radians(lerp(5, 165, s)); w = lerp(-1, 1, t); R = r + .045 - .035 * abs(w) ** 3 + e; return (fx + R * math.cos(a), r + R * math.sin(a), w * .088)
    paint.surface(mg, 12, 6, WHITE, flip=True); trim.surface(lambda s, t: mg(s, t, -.006), 12, 6, DGREY)
    trim.tube(c - Vector((0, 0, .10)), c + Vector((0, 0, .10)), .013, STEEL, 7)
    hb = Vector((.63, 1.02, 0)); trim.tube(top - ax * .1, hb, .022, DGREY, 8); trim.poly([hb + Vector((-.10, .02, -.30)), hb + Vector((-.02, .03, -.20)), hb + Vector((0, 0, 0)), hb + Vector((-.02, .03, .20)), hb + Vector((-.10, .02, .30))], .014, CHROME, 7)
    for s in (-1, 1): trim.tube(hb + Vector((-.095, .02, s * .285)), hb + Vector((-.17, .012, s * .335)), .02, BLACK, 8); trim.tube(hb + Vector((-.06, .015, s * .25)), hb + Vector((-.05, 0, s * .36)), .006, STEEL, 5)
    trim.box(hb + Vector((-.03, .005, -.07)), hb + Vector((.05, .07, .07)), BLACK, bevel=.012); trim.disc(hb + Vector((-.034, .04, 0)), (-1, .3, 0), .035, (.85, .87, .85), 12)
    trim.bone = 'Body'
    for w0, w1 in ((-.17, .17),): trim.surface(lambda a, b: (fx + .315 * math.cos(math.radians(lerp(112, 176, a))), r + .315 * math.sin(math.radians(lerp(112, 176, a))), lerp(w0, w1, b)), 12, 1, BLACK, two=True)      # wheel well
    for z in (-.17, .17):
        for k in range(12): a, b = [math.radians(lerp(112, 176, v / 12)) for v in (k, k + 1)]; q = [(fx, r + .06, z), (fx + .315 * math.cos(a), r + .315 * math.sin(a), z), (fx + .315 * math.cos(b), r + .315 * math.sin(b), z)]; [trim.face(p, BLACK) for p in (q, q[::-1]) if fx + .315 * math.cos(a) < 1.02]
    # rear axle hubs on swing arms, Dhaka's steel cage doors on both sides
    bones = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .35, 0), parent='Root', len=.5), Steer=dict(at=top - ax * .35, tail=top, parent='Body')); d = ax
    bones['Wheel_F'] = dict(at=c, tail=c + d * .1, parent='Steer'); wh = {'Wheel_F': r}
    trim.bone = 'Wheel_F'; car_wheel(trim, c, r, .095, 1, (.62, .64, .66), 'steel', 18); lathe_z(trim, c, [(r * .6, .043), (r * .5, .02), (.03, .03), (0, .045)], 14, (.55, .57, .6), -1)
    for i, s, sn in ((1, -1, 'L'), (2, 1, 'R')):
        p = Vector(WP[i]); p.z = s * .60; hub, wn = 'Hub_R' + sn, 'Wheel_R' + sn; bones[hub] = dict(at=(p.x + .34, r + .03, p.z * .8), parent='Root', len=.1); bones[wn] = dict(at=p, parent=hub); wh[wn] = r
        trim.bone = hub; trim.poly([(p.x + .34, r + .03, s * .42), (p.x + .1, r, s * .46), (p.x, r, s * .54)], .024, DGREY, 6); trim.bone = wn; car_wheel(trim, p, r, .10, s, (.62, .64, .66), 'steel', 18)
        dn = 'Door' + sn; x0, x1, y0, y1, z = -.40, .02, .47, 1.50, s * .705; bones[dn] = dict(at=(x1, .6, z), parent='Body'); paint.bone = dn
        for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0)), ((x0, .82), (x1, .82))): paint.tube((*a, z), (*b, z), .013, WHITE, 6)
        for k in range(1, 7): x = lerp(x0, x1, k / 7); paint.tube((x, .82, z), (x, y1, z), .0055, WHITE, 4, False)
        for k in range(1, 9): y = lerp(.82, y1, k / 9); paint.tube((x0, y, z), (x1, y, z), .0055, WHITE, 4, False)
        paint.box((x0 + .01, y0, z - .006), (x1 - .01, .82, z + .006), WHITE); trim.bone = dn; trim.box((x0 + .02, .88, z - .02), (x0 + .05, .96, z + .02), STEEL, bevel=.005)
    def clips(rig):
        base_clips(rig, wh, ['Steer'], None, .5); rig.clip('DoorL_Open', .8, lambda t: dict(DoorL=dict(r=(0, -1.75 * ease(t), 0)))); rig.clip('DoorR_Open', .8, lambda t: dict(DoorR=dict(r=(0, 1.75 * ease(t), 0))))
    finish('cng', [paint, trim, glass, head, tail], bones, clips, dict(kind='cng', forward='+x', wheels=wheel_ex(wh, ('Wheel_F',)), steer=dict(bones=['Steer'], axis='y', max=.6), parts=dict(DoorL=dict(axis='y', open=-1.75), DoorR=dict(axis='y', open=1.75)), body='Body', head=ex['head'], tail=ex['tail'], plates=ex['plates'],
        credit='"CNG" by asrafullislamsiam, https://sketchfab.com/3d-models/cng-011baf8efab94b37988e16756951a2b1, CC BY 4.0, modified'), ao=(.35, .5))

# ================================================================ rickshaw (the game's make_rickshaw.py, replayed with a bone per moving part) and van-gari
class BP(RPart):
    """RPart with _meshkit's (non-three) interface: points in Blender axes (+y left, z up)."""
    def __init__(self, name, **k): super().__init__(name, **k); self.xf = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
    def tube(self, p0, p1, r, rgb, seg=7, caps=True): super().tube(p0, p1, r, rgb, max(seg, 4), caps)
    def poly(self, pts, r, rgb, seg=7, caps=True, **k): super().poly(pts, r, rgb, seg, caps, **k)
    def panel(self, o, du, dv, nu, nv, f): o, du, dv = Vector(o), Vector(du), Vector(dv); self.surface(lambda s, t: o + du * s + dv * t, nu, nv, f, smooth=False)
    def cone(self, tip, base, r, rgb, seg=6):
        tip, base = Vector(tip), Vector(base); R = self.ring(base, tip - base, r, seg)
        for k in range(seg): self.face([R[k], R[(k + 1) % seg], tip], rgb, True)
        self.face(R[::-1], rgb)
def rick_source(carriage=True):
    src = open(f'{REPO}/tools/blender/make_rickshaw.py', encoding='utf-8').read(); src = src[src.index('R = 0.36'):]; src = src[:src.index("    for P in (paint, trim):\n        P.finish()")]
    rep = [("    bpy.ops.wm.read_factory_settings(use_empty=True)\n    paint, trim = Part('Paint'), Part('Trim')\n", ''),
        ('    fx, fy = WF\n', "    fx, fy = WF; bone('Steer')\n"), ('    # frame: top tube', "    bone('Body')\n    # frame: top tube"), ('    # crank, chainring', "    bone('Crank')\n    # crank, chainring"),
        ("        trim.box(e + Vector((-0.05, sy * 0.01, -0.012))", "        bone('Pedal' + ('L' if sy > 0 else 'R')); trim.box(e + Vector((-0.05, sy * 0.01, -0.012))"), ("        trim.tube(crank + Vector((0, sy * 0.075, 0)), e", "        bone('Crank'); trim.tube(crank + Vector((0, sy * 0.075, 0)), e"),
        ("    spr = Vector((WR[0]", "    bone('Body'); spr = Vector((WR[0]")]
    if carriage: rep += [("    piv = Vector((-1.0, 0, 1.17))\n", "    piv = Vector((-1.0, 0, 1.17)); bone(HOOD)\n"), ("    # back cap: close", "    bone('Body')\n    # back cap: close"), ("    # hoops (ribs)", "    bone(HOOD)\n    # hoops (ribs)")]
    else: src = src[:src.index('    # ------------------------------------------------ carriage frame')]
    for a, b in rep: assert a in src, a; src = src.replace(a, b)
    return src
def hoodw(x, y, z):
    s = max(0, min(1, (-.46 - x) / .76)) ** (1 / 1.15); K = [(0, 'Hood1'), (.33, 'Hood2'), (.66, 'Hood3'), (1.0, 'Body')]
    for (a, n), (b, m) in zip(K, K[1:]):
        if s <= b + 1e-6: k = (s - a) / (b - a); return {n: 1 - k, m: k}
    return {'Body': 1}
def pedal_rig(R=.36):
    head_lo, head_hi = Vector((.74, .86, 0)), Vector((.71, 1.06, 0)); ax = (head_hi - head_lo).normalized(); cr = Vector((.2, .38, 0))
    b = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .5, 0), parent='Root', len=.4), Steer=dict(at=head_lo, tail=head_hi, parent='Body')); b['Wheel_F'] = dict(at=(.8, R, 0), tail=Vector((.8, R, 0)) + ax * .1, parent='Steer')
    b['Crank'] = dict(at=cr, parent='Body')
    for n, s, a in (('R', 1, .6), ('L', -1, .6 + math.pi)): b['Pedal' + n] = dict(at=cr + Vector((.16 * math.cos(a), .16 * math.sin(a), s * .13)), parent='Crank')
    for n, z in (('RL', -.6), ('RR', .6)): b['Wheel_' + n] = dict(at=(-.8, R, z), parent='Root')
    return b
def pedal_clip(t, turns=1): return {'Crank': spin(turns, t), 'PedalL': dict(r=(0, 0, tau * turns * t)), 'PedalR': dict(r=(0, 0, tau * turns * t))}
PEDX = dict(crank=dict(bone='Crank', pedals=['PedalL', 'PedalR'], axis='z', ratio=.5))
def rickshaw():
    paint, trim = BP('Paint'), BP('Trim')
    def bone(b): paint.bone = trim.bone = b
    # HOOD is a weight function: it must get three axes, and _spec functions already do (points are stored after xf)
    g = dict(paint=paint, trim=trim, bone=bone, HOOD=hoodw, math=math, Vector=Vector); exec(rick_source(), g); g['main']()
    wp = RPart('Trim'); bones = pedal_rig(); piv = (-1.0, 1.17, 0)
    for n in ('Hood1', 'Hood2', 'Hood3'): bones[n] = dict(at=piv, parent='Body')
    for b, p in (('Wheel_F', (.8, .36, 0)), ('Wheel_RL', (-.8, .36, -.6)), ('Wheel_RR', (-.8, .36, .6))): wp.bone = b; spoke_wheel(wp, p, .36, .046, 22, (PINK, YELLOW, GREEN, BLUE))
    merge(trim, wp); wh = {b: .36 for b in ('Wheel_F', 'Wheel_RL', 'Wheel_RR')}
    F = dict(Hood1=1.62, Hood2=1.18, Hood3=.62)
    def clips(rig):
        rig.clip('Pedal', 1.0, lambda t: {**{b: spin(2, t) for b in wh}, **pedal_clip(t), 'Body': dict(l=(0, .003 * math.sin(tau * 2 * t), 0), r=(.012 * math.sin(tau * t), 0, 0))}, step=1)
        base_clips(rig, wh, ['Steer'], None, .55, idle=False); rig.clip('Hood_Fold', 1.2, lambda t: {n: dict(r=(0, 0, a * ease(t))) for n, a in F.items()}); rig.clip('Hood_Raise', 1.2, lambda t: {n: dict(r=(0, 0, a * ease(1 - t))) for n, a in F.items()})
    finish('rickshaw', [paint, trim], bones, clips, dict(kind='rick', forward='+x', wheels=wheel_ex(wh, ('Wheel_F',)), steer=dict(bones=['Steer'], axis='y', max=.6), parts={n: dict(axis='z', open=a, group='Hood') for n, a in F.items()}, body='Body', seats=[[.15, .03, 0], [-.8, .47, .27], [-.8, .47, -.27]], **PEDX), ao=(.4, .65))
def merge(a, b):
    k = len(a.v); m = {}
    for i, s in enumerate(b.specs):
        if s not in a.specs: a.specs.append(s)
        m[i] = a.specs.index(s)
    a.v += b.v; a.vb += [m[i] for i in b.vb]; a.f += [tuple(x + k for x in f) for f in b.f]; a.fc += b.fc; a.fs += b.fs; a.fuv += b.fuv; a.fn += b.fn

def vangari():
    paint, trim = BP('Paint'), BP('Trim')
    def bone(b): paint.bone = trim.bone = b
    g = dict(paint=paint, trim=trim, bone=bone, math=math, Vector=Vector); exec(rick_source(False), g); g['main'](); p, load = RPart('Trim'), RPart('Load', rough=.75); pp = RPart('Paint')
    p.bone = load.bone = pp.bone = 'Body'; R = .36; y = .80
    # frame, axle, plank bed with painted side boards
    p.poly([(-.38, .47, 0), (-.46, .60, 0), (-.52, .74, 0)], .024, NAVY, 7); p.tube((-.8, R, -.62), (-.8, R, .62), .02, STEEL, 7)
    for z in (-.42, .42): p.tube((-.20, .745, z), (-1.62, .745, z), .022, NAVY, 7); p.box((-1.08, .40, z - .03), (-.52, .43, z + .03), STEEL); p.tube((-1.06, .42, z), (-1.10, .74, z), .014, STEEL, 6); p.tube((-.54, .42, z), (-.50, .74, z), .014, STEEL, 6); p.box((-.83, R, z - .03), (-.77, .42, z + .03), STEEL)
    for x in (-.24, -.9, -1.58): p.tube((x, .755, -.42), (x, .755, .42), .02, NAVY, 7)
    for k in range(9):
        z0 = -.62 + k * .1378; c = tuple(v * (.82 + .3 * hsh(k, 2)) for v in WOOD); p.box((-1.66 - .02 * hsh(k), .775, z0 + .004), (-.18 + .015 * hsh(k, 5), y, z0 + .134), c)
    for z in (-.63, .63): pp.box((-1.66, y, z - .012), (-.18, y + .085, z + .012), WHITE); p.box((-1.66, y + .085, z - .016), (-.18, y + .10, z + .016), GOLD)
    for k in range(12):
        for z in (-.643, .643): a = -1.6 + k * .124; p.face([(a, y + .042, z), (a + .045, y + .012, z), (a + .09, y + .042, z), (a + .045, y + .072, z)][::(1 if z > 0 else -1)], (RED, YELLOW, GREEN, BLUE)[k % 4])
    pp.box((-.19, y, -.63), (-.165, y + .085, .63), WHITE)
    # ---- the load: bamboo baskets of vegetables, gourds, a tarp roll
    def basket(cx, cz, r, h):
        F = lambda s, t: (cx + math.cos(tau * s) * r * (.78 + .22 * t), y + h * t, cz + math.sin(tau * s) * r * (.78 + .22 * t)); col = lambda s, t: (.72, .56, .30) if (int(s * 20) + int(t * 5)) % 2 else (.58, .43, .21)
        load.surface(F, 20, 5, col, flip=True); load.surface(lambda s, t: Vector(F(s, t)) * 1 - Vector((math.cos(tau * s), 0, math.sin(tau * s))) * .012, 20, 1, (.45, .33, .17)); torus_y(load, (cx, y + h, cz), r, .016, (.66, .5, .26), 20)
    def torus_y(part, c, R_, r_, rgb, seg): part.poly([Vector(c) + Vector((math.cos(tau * k / seg) * R_, 0, math.sin(tau * k / seg) * R_)) for k in range(seg)], r_, rgb, 5, closed=True)
    def pile(cx, cz, r, h, fn, n):
        for i in range(n): a = i * 2.39996; q = r * .86 * math.sqrt((i + .5) / n); fn(Vector((cx + math.cos(a) * q, y + h + .05 * (1 - (q / r) ** 2) + .015 * hsh(i), cz + math.sin(a) * q)), i)
    basket(-.48, -.30, .25, .20); basket(-.48, .30, .25, .20); basket(-1.05, -.30, .27, .20); basket(-1.02, .32, .24, .20)
    pile(-.48, -.30, .24, .19, lambda p_, i: load.sphere(p_, .042, mix((.80, .10, .06), (.90, .30, .10), hsh(i)), 7, 5, (1, .85, 1)), 26)                                  # tomatoes
    def egg(p_, i): q = Matrix.Rotation(hsh(i, 7) * 6, 3, 'Y') @ Matrix.Rotation(1.35, 3, 'X'); load.sphere(p_, .036, (.24, .07, .28), 7, 6, (1, 2.3, 1), rot=q); load.sphere(p_ + q @ Vector((0, .082, 0)), .02, (.25, .45, .15), 5, 3)
    pile(-.48, .30, .22, .19, egg, 15)                                                                                                                                 # aubergines
    def cauli(p_, i):
        load.sphere(p_ + Vector((0, .03, 0)), .078, (.93, .90, .78), 9, 6, (1, .75, 1))
        for k in range(6): a = tau * k / 6 + i; d = Vector((math.cos(a), 0, math.sin(a))); s = d.cross(Vector((0, 1, 0))); b = p_ + d * .055 - Vector((0, .02, 0)); load.face([b - s * .04, b + d * .05 + Vector((0, .05, 0)) - s * .035, b + d * .055 + Vector((0, .10, 0)), b + d * .05 + Vector((0, .05, 0)) + s * .035, b + s * .04], (.36, .55, .24)); load.face([b + s * .04, b + d * .05 + Vector((0, .05, 0)) + s * .035, b + d * .055 + Vector((0, .10, 0)), b + d * .05 + Vector((0, .05, 0)) - s * .035, b - s * .04], (.42, .6, .28))
    pile(-1.05, -.30, .25, .17, cauli, 7)
    def chili(p_, i): d = Vector((math.cos(i * 2.1), .25 * hsh(i), math.sin(i * 2.1))); load.poly([p_ - d * .05, p_, p_ + d * .05 - Vector((0, .012, 0))], [.010, .009, .002], (.12, .5, .14) if i % 4 else (.75, .1, .08), 5)
    pile(-1.02, .32, .22, .19, chili, 46)
    for i in range(5): z = -.42 + i * .2; load.poly([(-1.58, y + .055, z), (-1.45, y + .06, z + .02), (-1.36, y + .055, z)], [.045, .055, .032], (.55, .72, .38) if i % 2 else (.45, .64, .30), 9)      # bottle gourds
    merge(trim, p); merge(paint, pp); wp = RPart('Trim')
    for b, q in (('Wheel_F', (.8, R, 0)), ('Wheel_RL', (-.8, R, -.6 - .08)), ('Wheel_RR', (-.8, R, .6 + .08))): wp.bone = b; spoke_wheel(wp, q, R, .046, 22)
    merge(trim, wp); bones = pedal_rig(); bones['Wheel_RL']['at'] = (-.8, R, -.68); bones['Wheel_RR']['at'] = (-.8, R, .68); wh = {b: R for b in ('Wheel_F', 'Wheel_RL', 'Wheel_RR')}
    def clips(rig): rig.clip('Pedal', 1.2, lambda t: {**{b: spin(2, t) for b in wh}, **pedal_clip(t), 'Body': dict(l=(0, .003 * math.sin(tau * 2 * t), 0), r=(.010 * math.sin(tau * t), 0, 0))}, step=1); base_clips(rig, wh, ['Steer'], None, .5, idle=False)
    finish('vangari', [paint, trim, load], bones, clips, dict(kind='van', forward='+x', wheels=wheel_ex(wh, ('Wheel_F',)), steer=dict(bones=['Steer'], axis='y', max=.6), body='Body', seats=[[.15, .03, 0]], optional=['Load'], **PEDX), ao=(.4, .65))

# ================================================================ bus
def bus():
    S, ex, _ = read_glb(VEH + 'bus.glb'); C, _, cn = read_glb(VEH + 'bus_cabin.glb'); paint, trim, glass, head, tail = P5(); cab = RPart('Cabin', rough=.9, ao=False); r = .5   # (its shading is baked in already: make_bus_cabin.py)
    wip = lambda m, n, c: not (m[0] > 5.215 and 1.47 < m[1] < 2.09 and .33 < abs(m[2]) < .66 and c.mean() < .02 and abs(m[2]) > .1)
    for p, k in ((paint, 'Paint'), (trim, 'Trim'), (glass, 'Glass'), (head, 'Head'), (tail, 'Tail')): add_tris(p, S[k], 'Body', wip if k == 'Trim' else (lambda *a: True))
    add_tris(cab, C['Cabin'], 'Body'); [add_tris(cab, C[k], 'SteeringWheel') for k in ('Wheel', 'WheelPad') if k in C]; hp, hq = cn['Wheel']; ax = hq @ Vector((1, 0, 0)); ax = ax if ax.y > 0 else -ax   # up the column, to the driver
    bones = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .8, 0), parent='Root', len=.8), SteeringWheel=dict(at=hp, tail=hp + ax * .15, parent='Body')); P = {}
    for sgn, n in ((-1, 'L'), (1, 'R')):                # wipers
        z = -.12 if sgn < 0 else .55; q = Vector((5.325, 1.44, z)); bones['Wiper' + n] = dict(at=q, tail=q + Vector((.99, -.095, 0)) * .15, parent='Body', side=(0, 0, 1)); trim.bone = 'Wiper' + n; up = Vector((-.095, .99, 0)); tip = q + up * .62 + Vector((.004, 0, -.02))
        trim.tube(q, tip, .011, BLACK, 5); trim.box(q + up * .30 + Vector((.0, 0, -.05)), q + up * .30 + Vector((.012, 0, .0)), BLACK); trim.tube(q + up * .24 + Vector((.006, 0, -.055)), q + up * .84 + Vector((.006, 0, -.055)), .010, BLACK, 5)
    for d, (x0, x1) in (('F', (4.3, 5.1)), ('R', (-1.6, -.7))):   # two-leaf folding doors in the open doorways
        a, b = x0 + .045, x1 - .045; m = (a + b) / 2; z = -1.225; A, B_ = f'Door{d}_a', f'Door{d}_b'; bones[A] = dict(at=(b, 1.4, z), parent='Body'); bones[B_] = dict(at=(m, 1.4, z), parent=A)
        for n, u0, u1 in ((A, m, b), (B_, a, m)):
            paint.bone = trim.bone = glass.bone = n; g = .008; paint.box((u0 + g, .60, z - .018), (u1 - g, 1.30, z + .018), WHITE)
            for yy in (1.30, 2.34): trim.box((u0 + g, yy, z - .02), (u1 - g, yy + .045, z + .02), DGREY)
            for xx in (u0 + g, u1 - g - .035): trim.box((xx, 1.345, z - .02), (xx + .035, 2.34, z + .02), DGREY)
            q = [(u0 + .04, 1.345, z), (u1 - .04, 1.345, z), (u1 - .04, 2.34, z), (u0 + .04, 2.34, z)]; glass.face(q, GLASS); trim.box((u0 + g, .60, z - .022), (u1 - g, .68, z + .022), DGREY)
            trim.tube((u0 + .08, 1.12, z + .05), (u1 - .08, 1.12, z + .05), .011, CHROME, 6); trim.box((u0 + .06, .80, z - .022), (u1 - .06, 1.08, z - .017), (.86, .86, .84))
        P[A] = dict(axis='y', open=-1.48, group='Door' + d); P[B_] = dict(axis='y', open=2.92, group='Door' + d)
    wh = {}
    for n, (x, y, z) in zip(('FL', 'FR', 'RL', 'RR'), ex['wheelPos']): bones['Hub_' + n] = dict(at=(x, y, z), parent='Root', len=.1); bones['Wheel_' + n] = dict(at=(x, y, z), parent='Hub_' + n); trim.bone = 'Wheel_' + n; wh['Wheel_' + n] = r; s = 1 if z > 0 else -1; car_wheel(trim, (x, y, z - s * .03), r, .27, s, (.72, .73, .72), 'bus', 24)
    wipe = lambda t: dict(r=(0, .95 * (.5 - .5 * math.cos(tau * t)), 0))
    def clips(rig):
        base_clips(rig, wh, ['Hub_FL', 'Hub_FR'], 'SteeringWheel', .45)
        for d in 'FR': rig.clip(f'Door{d}_Open', 1.4, lambda t, d=d: {k: dict(r=(0, v['open'] * ease(t), 0)) for k, v in P.items() if k.startswith('Door' + d)})
        rig.clip('Wipers', 1.2, lambda t: dict(WiperL=wipe(t), WiperR=wipe(t)))
    finish('bus', [paint, trim, glass, head, tail, cab], bones, clips, dict(kind='bus', forward='+x', wheels=wheel_ex(wh, ('Wheel_FL', 'Wheel_FR')), steer=dict(bones=['Hub_FL', 'Hub_FR'], axis='y', max=.5, wheel='SteeringWheel', wheelRatio=6), parts=P, wipers=['WiperL', 'WiperR'], body='Body', head=ex['head'], tail=ex['tail'], plates=ex['plates'], signs=ex['signs']), ao=(.6, .55))

# ================================================================ motorcycle: a generic 125 cc commuter
def ell(c, ry, rz, n=12, p=2.4, tilt=0):               # a superellipse section in the y-z plane at c
    out = []
    for k in range(n):
        a = tau * k / n; ca, sa = math.cos(a), math.sin(a); y = ry * abs(sa) ** (2 / p) * (1 if sa >= 0 else -1); z = rz * abs(ca) ** (2 / p) * (1 if ca >= 0 else -1); out.append(Vector(c) + Vector((-y * math.sin(tilt), y * math.cos(tilt), -z)))
    return out
def moto():
    paint, trim, glass, head, tail = P5(); r = .30; F, Rr = Vector((.66, r, 0)), Vector((-.62, r, 0)); hlo, hhi = Vector((.405, .74, 0)), Vector((.345, .92, 0)); ax = (hhi - hlo).normalized()
    bones = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .45, 0), parent='Root', len=.4), Steer=dict(at=hlo, tail=hhi, parent='Body')); bones['Fork'] = dict(at=F + ax * .1, tail=F + ax * .3, parent='Steer'); bones['Wheel_F'] = dict(at=F, tail=F + ax * .1, parent='Fork')
    bones['Swingarm'] = dict(at=(-.17, .36, 0), parent='Body'); bones['Wheel_R'] = dict(at=Rr, parent='Swingarm'); bones['Stand'] = dict(at=(-.06, .24, -.10), parent='Body'); bones['Kick'] = dict(at=(-.14, .34, .13), parent='Body')
    def bone(b):
        for q in (paint, trim, glass, head, tail): q.bone = b
    # ---- wheels: alloy spokes, front disc
    for n, c, w in (('Wheel_F', F, .078), ('Wheel_R', Rr, .092)):
        bone(n); torus_z(trim, c, r - w * .52, w * .52, RUBBER, 28, 9, .95); torus_z(trim, c, r - w * 1.08, .020, (.12, .12, .13), 28, 6, 1.5); trim.tube(c - Vector((0, 0, .05)), c + Vector((0, 0, .05)), .045, (.14, .14, .15), 12)
        for k in range(5):
            for d in (-.13, .13): a = tau * k / 5 + d; b = tau * k / 5 + d * 2.0; trim.poly([c + Vector((math.cos(a) * .04, math.sin(a) * .04, 0)), c + Vector((math.cos(b), math.sin(b), 0)) * (r - w * 1.1)], [.012, .009], (.13, .13, .14), 5, False)
        trim.disc(c + Vector((0, 0, .062 if n == 'Wheel_F' else -.055)), (0, 0, 1), .115 if n == 'Wheel_F' else .085, (.66, .67, .69) if n == 'Wheel_F' else (.32, .3, .27), 20, .005, .05)
    # ---- fork: sliders on Fork (suspension), stanchions, clamps, bars, headlamp cowl on Steer
    bone('Fork')
    for s in (-1, 1): z = s * .082; b = F + Vector((-.012, .02, z)); trim.tube(b - ax * .02, b + ax * .27, .024, (.30, .31, .32), 9); trim.tube(F + Vector((0, 0, s * .05)), F + Vector((0, 0, s * .1)), .013, STEEL, 7)
    trim.box(F + Vector((-.13, .04, .05)), F + Vector((-.06, .12, .078)), (.16, .16, .17), bevel=.012)
    def fm(s, t, e=0): a = math.radians(lerp(28, 172, s)); w = lerp(-1, 1, t); R = r + .042 - .05 * abs(w) ** 2.6 + e; return (F.x + R * math.cos(a), F.y + R * math.sin(a), w * .062)
    paint.surface(fm, 14, 6, WHITE, flip=True); trim.surface(lambda s, t: fm(s, t, -.005), 14, 6, BLACK)
    bone('Steer'); T = hhi + ax * .02
    for s in (-1, 1): b = F + Vector((-.012, .02, s * .082)); trim.tube(b + ax * .22, b + ax * .63, .0165, CHROME, 9)
    for h in (.40, .60): c = F + ax * h + Vector((-.035, .015, 0)); trim.box(c + Vector((-.045, -.016, -.115)), c + Vector((.05, .016, .115)), (.15, .15, .16), bevel=.01)
    bar = [T + Vector(q) for q in ((-.13, .10, -.345), (-.06, .115, -.25), (.0, .075, -.10), (.0, .06, 0), (.0, .075, .10), (-.06, .115, .25), (-.13, .10, .345))]; trim.poly(bar, .011, (.13, .13, .14), 7)
    for s, e, m in ((-1, bar[0], bar[1]), (1, bar[-1], bar[-2])):
        trim.tube(e.lerp(m, .5), e + (e - m).normalized() * .015, .0175, BLACK, 9); trim.poly([e.lerp(m, .85) + Vector((.03, 0, 0)), e.lerp(m, .3) + Vector((.055, -.01, 0)), e + Vector((.045, -.015, 0))], .005, CHROME, 5)
        trim.box(e.lerp(m, .92) - Vector((.022, .02, .022)), e.lerp(m, .92) + Vector((.022, .022, .022)), BLACK, bevel=.006); q = e.lerp(m, .95); trim.poly([q, q + Vector((-.0, .12, s * .06)), q + Vector((-.01, .165, s * .10))], .005, BLACK, 5)
        c = q + Vector((-.015, .19, s * .125)); trim.loft([ell(c + Vector((.02, 0, 0)), .02, .04), ell(c + Vector((.008, 0, 0)), .038, .066), ell(c, .038, .066)], BLACK); trim.face(ell(c - Vector((.001, 0, 0)), .033, .060)[::-1], (.62, .70, .76))
        w = F + ax * .54 + Vector((.06, .01, s * .12)); trim.tube(w - Vector((0, 0, s * .03)), w + Vector((0, 0, s * .04)), .007, BLACK, 5); trim.sphere(w + Vector((0, 0, s * .07)), .026, (.95, .5, .08), 8, 6, (1.3, .8, 1.2))
    H = F + ax * .56 + Vector((.085, -.005, 0)); paint.loft([ell(H + Vector((-.10, .02, 0)), .065, .07, 14), ell(H + Vector((-.04, .012, 0)), .105, .105, 14), ell(H + Vector((.035, 0, 0)), .108, .112, 14), ell(H + Vector((.055, -.004, 0)), .094, .100, 14)], WHITE)
    head.loft([ell(H + Vector((.052, -.004, 0)), .088, .095, 14), ell(H + Vector((.078, -.008, 0)), .066, .074, 14), ell(H + Vector((.086, -.009, 0)), .02, .03, 14)], LAMP)
    I = H + Vector((-.05, .125, 0)); trim.loft([ell(I + Vector((-.045, -.02, 0)), .03, .085, 12, tilt=.5), ell(I + Vector((.02, 0, 0)), .035, .09, 12, tilt=.5), ell(I + Vector((.06, .0, 0)), .012, .05, 12, tilt=.5)], BLACK)
    for z in (-.04, .04): trim.disc(I + Vector((-.052, -.012, z)), (-.86, .5, 0), .029, (.88, .9, .9), 12); trim.tube(I + Vector((-.055, -.012, z)), I + Vector((-.050, .006, z + .012)), .0025, RED, 3)
    # ---- frame, engine, exhaust on Body
    bone('Body'); FR = (.09, .09, .095); trim.tube(hlo - ax * .03, hhi + ax * .01, .032, FR, 10); trim.poly([hhi - ax * .04, (.12, .80, 0), (-.18, .70, 0)], .024, FR, 8); trim.poly([hlo, (.32, .50, 0), (.27, .24, 0), (.18, .175, 0)], .021, FR, 8)
    for s in (-1, 1): trim.poly([(-.18, .70, s * .03), (-.16, .45, s * .075), (-.15, .27, s * .075), (.18, .18, s * .05)], .016, FR, 7); trim.poly([(-.16, .70, s * .05), (-.45, .72, s * .085), (-.70, .80, s * .085)], .015, FR, 7)
    A1, A2 = (.42, .43, .44), (.60, .61, .62)
    trim.loft([ell((.24, .30, 0), .075, .10, 12, 3), ell((.18, .31, 0), .115, .125, 12, 3), ell((-.02, .32, 0), .12, .135, 12, 3), ell((-.12, .33, 0), .095, .12, 12, 3)], A1)
    for s in (-1, 1): trim.disc((.10, .31, s * .135), (0, 0, s), .095, A2, 18, .03); trim.disc((.10, .31, s * .152), (0, 0, s), .055, A1, 14, .012); trim.disc((-.06, .34, s * .13), (0, 0, s), .06, A2, 14, .03)
    E = Vector((.36, .92, 0)).normalized(); E = Vector((.30, .954, 0)); o = Vector((.13, .41, 0)); n = Vector((E.y, -E.x, 0))
    trim.poly([o, o + E * .24], .058, (.20, .20, .21), 10)
    for k in range(8):
        c = o + E * (.025 + k * .024); q = [c + n * a + Vector((0, 0, z)) for a, z in ((-.085, -.085), (.085, -.085), (.085, .085), (-.085, .085))]; h = E * .008
        trim.face([p + h for p in q[::-1]], A1); trim.face([p - h for p in q], A1)
        for i in range(4): trim.face([q[(i + 1) % 4] - h, q[i] - h, q[i] + h, q[(i + 1) % 4] + h], A2)
    c = o + E * .245; trim.loft([[c + E * hh + n * a * k + Vector((0, 0, z * k)) for a, z in ((-.075, -.07), (.075, -.07), (.075, .07), (-.075, .07))] for hh, k in ((-.03, 1), (.035, 1), (.055, .7))], A2, False)
    trim.poly([o + E * .22 + n * .07 + Vector((0, 0, .03)), (.31, .52, .05), (.33, .36, .09), (.24, .21, .12), (0, .185, .135), (-.22, .21, .145)], .019, CHROME, 9); trim.poly([(-.20, .208, .145), (-.27, .222, .15), (-.62, .335, .165), (-.68, .355, .167)], [.024, .042, .046, .034], (.62, .63, .65), 12)
    trim.surface(lambda s, t: Vector((lerp(-.28, -.52, s), lerp(.225, .303, s), lerp(.152, .162, s))) + Vector((0, .046 * math.sin(lerp(-.7, 1.2, t)), .05 * math.cos(lerp(-.7, 1.2, t)))), 4, 5, BLACK, two=True)
    trim.box((-.13, .45, -.055), (-.02, .57, .055), (.13, .13, .14), bevel=.02); trim.poly([o + E * .18 - n * .06, (-.02, .52, 0)], .025, BLACK, 8)
    # tank, side panels, seat, tail
    paint.loft([ell((.335, .82, 0), .05, .06, 14), ell((.29, .835, 0), .095, .115, 14, 2.3), ell((.17, .84, 0), .125, .148, 14, 2.3), ell((.04, .82, 0), .115, .138, 14, 2.3), ell((-.07, .785, 0), .075, .092, 14, 2.3), ell((-.13, .765, 0), .04, .06, 14)], WHITE)
    trim.disc((.17, .968, 0), (0, 1, 0), .038, CHROME, 14, .016)
    for s in (-1, 1):
        paint.loft([[Vector((x, y0, s * z)), Vector((x, y1, s * z)), Vector((x, y1, s * (z - .035))), Vector((x, y0, s * (z - .035)))][::s] for x, y0, y1, z in ((-.08, .56, .70, .105), (-.20, .50, .72, .125), (-.36, .56, .73, .12), (-.44, .64, .735, .105))], WHITE)
        paint.loft([[Vector((x, y0, s * z)), Vector((x, y1, s * (z - .012))), Vector((x, y1, s * (z - .05))), Vector((x, y0, s * (z - .035)))][::s] for x, y0, y1, z in ((-.40, .69, .765, .115), (-.60, .715, .80, .112), (-.78, .775, .845, .088), (-.88, .82, .865, .045))], WHITE)
        trim.poly([(-.42, .80, s * .115), (-.62, .84, s * .135), (-.80, .885, s * .10), (-.83, .89, 0)], .011, (.2, .2, .21), 7, s > 0); w = Vector((-.80, .735, s * .10)); trim.tube(w - Vector((0, 0, s * .05)), w + Vector((0, 0, s * .03)), .007, BLACK, 5); trim.sphere(w + Vector((0, 0, s * .055)), .026, (.95, .5, .08), 8, 6, (1.3, .8, 1.2))
        trim.tube((-.05, .235, s * .13), (-.05, .235, s * .235), .013, BLACK, 7); trim.poly([(-.30, .33, s * .10), (-.33, .33, s * .19)], .012, BLACK, 7)
    trim.loft([ell((-.05, .795, 0), .02, .07, 12, 3), ell((-.12, .80, 0), .035, .10, 12, 3), ell((-.30, .795, 0), .036, .125, 12, 3), ell((-.42, .81, 0), .042, .125, 12, 3), ell((-.52, .835, 0), .045, .12, 12, 3), ell((-.70, .855, 0), .036, .10, 12, 3), ell((-.77, .86, 0), .015, .07, 12, 3)], (.07, .065, .06))
    trim.poly([(-.55, .70, 0), (-.80, .74, 0), (-.95, .60, 0), (-.99, .48, 0)], [.05, .045, .035, .03], BLACK, 6); tail.loft([ell((-.865, .835, 0), .03, .055), ell((-.915, .83, 0), .024, .048), ell((-.925, .83, 0), .01, .03)], TAILC)
    trim.box((-.985, .52, -.085), (-.975, .63, .085), WHITE)
    # ---- swingarm with shocks, chain case, rear mudguard
    bone('Swingarm')
    for s in (-1, 1): trim.poly([(-.17, .36, s * .085), (-.62, .30, s * .085), (-.67, .30, s * .085)], .018, FR, 7); trim.tube((-.62, r, s * .05), (-.62, r, s * .11), .013, STEEL, 7)
    trim.box((-.66, .285, -.125), (-.10, .375, -.098), (.13, .13, .14), bevel=.015)
    for s in (-1, 1):
        a, b = Vector((-.58, .32, s * .118)), Vector((-.47, .70, s * .112)); trim.tube(a, b, .010, CHROME, 7); trim.tube(a, a.lerp(b, .4), .02, DGREY, 8); trim.poly([a.lerp(b, .3 + .6 * k / 44) + Vector((math.cos(k * 1.05) * .026, 0, math.sin(k * 1.05) * .026)) for k in range(45)], .0045, (.75, .1, .1), 4)
    # ---- stand, kick starter
    bone('Stand'); trim.poly([(-.06, .24, -.10), (-.20, .225, -.13), (-.30, .235, -.14)], .010, DGREY, 6); trim.box((-.335, .225, -.155), (-.28, .245, -.115), DGREY)
    bone('Kick'); trim.poly([(-.14, .34, .13), (-.14, .36, .17), (-.24, .52, .175), (-.24, .525, .225)], .009, CHROME, 6)
    wh = {'Wheel_F': r, 'Wheel_R': r}
    def clips(rig):
        base_clips(rig, wh, ['Steer'], None, .5, extra=lambda t: {'Fork': dict(l=(0, .010 * math.sin(tau * 3 * t), 0)), 'Swingarm': dict(r=(0, 0, .02 * math.sin(tau * 3 * t + 1)))})
        rig.clip('Stand_Down', .6, lambda t: dict(Stand=dict(r=(-.42 * ease(t), 1.35 * ease(t), 0)), Body=dict(r=(-.14 * ease(t), 0, 0)))); rig.clip('Kick_Start', .9, lambda t: dict(Kick=dict(r=(0, 0, 1.5 * math.sin(math.pi * t ** .7)))))
        rig.clip('Lean', 3.0, lambda t: dict(Root=dict(r=(.45 * math.sin(tau * t), 0, 0)), Steer=dict(r=(0, .10 * math.sin(tau * t), 0))), step=3)
    finish('motorcycle', [paint, trim, glass, head, tail], bones, clips, dict(kind='moto', forward='+x', wheels=wheel_ex(wh, ('Wheel_F',)), steer=dict(bones=['Steer'], axis='y', max=.55), suspension=dict(front='Fork', rear='Swingarm'), parts=dict(Stand=dict(axis='y', open=1.35)), body='Body', lean='Root', seats=[[-.22, .33, 0], [-.58, .37, 0]], head=[[.80, .80, 0]], tail=[[-.92, .83, 0]], plates=[[-.99, .575, 0, -1]]), ao=(.25, .7))

# ================================================================ leguna: the little human hauler
def leguna():
    paint, trim, glass, head, tail = P5(); r = .27; AX = (1.22, -1.05); TW = .62
    bones = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .45, 0), parent='Root', len=.5)); wh = {}
    def bone(b):
        for q in (paint, trim, glass, head, tail): q.bone = b
    bone('Body'); YB, HW = .33, .72
    # ---- cab: side outline with a sloping screen; sections across are rounded at the roof edges
    side = [(1.86, .33), (1.93, .46), (1.92, .74), (1.84, .92), (1.72, .985), (1.42, 1.60), (1.33, 1.685), (1.18, 1.72), (.62, 1.72)]     # from the bumper up over the screen to the roof
    wd = lambda y: HW if y < .95 else HW - .085 * ((y - .95) / .77) ** 1.3
    NZ = 10
    def across(i, t):                                 # a point on the front/roof skin: profile point i, t in -1..1 across
        x, y = side[i]; w = wd(y); k = abs(t); bow = .10 * k ** 3 if i < 6 else 0; drop = .05 * max(0, (k - .7) / .3) ** 2 if i >= 6 else 0; return Vector((x - bow, y - drop, t * w))
    for i in range(len(side) - 1):
        for j in range(NZ):
            t0, t1 = -1 + 2 * j / NZ, -1 + 2 * (j + 1) / NZ; q = [across(i, t0), across(i, t1), across(i + 1, t1), across(i + 1, t0)]; scr = i == 4 and 0 < j < NZ - 1
            (glass if scr else trim if (i == 4 or i == 0) else paint).face(q[::-1], GLASS if scr else BLACK if i == 4 else DGREY if i == 0 else WHITE, i > 4 or i in (1, 2, 3))
    rear_x = .62
    def _sx(y):                                       # the front edge of the side wall at height y (after the bow of the front skin)
        for (x0, y0), (x1, y1) in zip(side, side[1:]):
            if y0 <= y <= y1: return x0 + (x1 - x0) * (y - y0) / (y1 - y0 + 1e-9) - .10
        return 1.23
    arch = lambda x: r + math.sqrt(max(0, .345 ** 2 - (x - AX[0]) ** 2)) if abs(x - AX[0]) < .345 else YB
    dx0, dx1 = .70, .86                               # door: from the B pillar to just behind the wheel arch below, to the A pillar above
    for s, sn in ((-1, 'L'), (1, 'R')):
        dn = 'Door' + sn; bones[dn] = dict(at=(1.44, .9, s * HW), parent='Body')
        def wall(part, pts, col, inn=0, rev=False):
            q = [Vector((x, y, s * (wd(y) - inn))) for x, y in pts]; n = (q[1] - q[0]).cross(q[2] - q[0]); f = (n.z * s > 0) != rev; part.face(q if f else q[::-1], col)
        # body side around the door: front wing with arch, rear strip, roof rail
        bone('Body'); xs = [_sx(.5)] + [AX[0] + .345 * math.cos(math.pi * k / 10) for k in range(11)] + [rear_x]
        for a, b in zip(xs, xs[1:]):
            if a <= b: continue
            top = .74; wall(paint, [(a, arch(a - 1e-4)), (a, top), (b, top), (b, arch(b + 1e-4))], WHITE)
        for (ya, yb) in ((.74, .92), (.92, .985)): wall(paint, [(_sx(ya), ya), (_sx(yb), yb), (1.47, yb), (1.47, ya)], WHITE)
        wall(paint, [(rear_x, .74), (rear_x, 1.60), (dx0, 1.60), (dx0, .74)], WHITE); wall(paint, [(rear_x, 1.56), (rear_x, 1.665), (_sx(1.665), 1.665), (_sx(1.56), 1.56)], WHITE)
        wall(paint, [(1.47, .985), (_sx(.985), .985), (_sx(1.56), 1.56), (_sx(1.56) - .05, 1.56)], WHITE)
        for k in range(10):                            # arch liner
            a, b = [math.pi * v / 10 for v in (k, k + 1)]; q = [Vector((AX[0] + .345 * math.cos(v), r + .345 * math.sin(v), s * z)) for v, z in ((a, HW), (b, HW), (b, .40), (a, .40))]; trim.face(q if s < 0 else q[::-1], BLACK, True)
        # door: lower panel, window frame, glass, handle, mirror
        bone(dn); g = .006; D = [(1.47 - g, .74 + g), (1.47 - g, .985), (dx0 + g, .985), (dx0 + g, .74 + g)]; wall(paint, D, WHITE, -.004); wall(trim, D, (.45, .43, .4), .05, True)
        for q, n in ((((D[0]), (D[1])), 1), ((D[2], D[3]), -1)):
            v = [Vector((q[0][0], q[0][1], s * HW)), Vector((q[1][0], q[1][1], s * HW)), Vector((q[1][0], q[1][1], s * (HW - .05))), Vector((q[0][0], q[0][1], s * (HW - .05)))]; m = (v[1] - v[0]).cross(v[2] - v[0]); paint.face(v if m.x * n > 0 else v[::-1], WHITE)
        f1, f0 = 1.455, _sx(1.555) - .055; fr = [(f1, .985), (f0, 1.555), (dx0 + g, 1.555), (dx0 + g, .985)]
        for a, b in zip(fr, fr[1:]): trim.tube((a[0], a[1], s * (wd(a[1]) - .012)), (b[0], b[1], s * (wd(b[1]) - .012)), .017, BLACK, 5)
        wall(glass, fr, GLASS, .012); trim.box((dx0 + .06, .90, s * HW), (dx0 + .18, .93, s * (HW + .022)), CHROME, bevel=.006)
        m = Vector((1.44, 1.05, s * (HW + .0))); trim.poly([m, m + Vector((.04, .06, s * .12))], .01, BLACK, 5); c = m + Vector((.03, .12, s * .17)); trim.box(c - Vector((.02, .085, .055)), c + Vector((.02, .085, .055)), BLACK, bevel=.012); trim.box(c - Vector((.0225, .07, .045)), c - Vector((.0205, -.07, -.045)), (.6, .68, .74))
        bone('Body')
        # lamps, indicators
        L = Vector((1.885, .64, s * .48)); trim.box(L - Vector((.05, .095, .13)), L + Vector((.028, .095, .13)), BLACK, bevel=.02); head.loft([ell(L + Vector((.02, 0, 0)), .075, .075, 14, 2), ell(L + Vector((.05, 0, 0)), .055, .055, 14, 2), ell(L + Vector((.058, 0, 0)), .015, .015, 14, 2)], LAMP)
        trim.box((1.80, .60, s * .64), (1.875, .68, s * .70), (.95, .5, .08), bevel=.012)
    trim.box((1.86, .55, -.32), (1.925, .74, .32), BLACK, bevel=.01)
    for k in range(5): trim.box((1.91, .575 + k * .034, -.30), (1.935, .588 + k * .034, .30), CHROME)
    trim.box((1.84, .34, -.74), (2.0, .47, .74), (.32, .33, .34), bevel=.03); trim.box((1.995, .37, -.2), (2.003, .45, .2), WHITE)
    # cab floor, bulkhead, seat, dash, steering wheel
    trim.box((.62, .42, -.66), (1.80, .46, .66), DGREY); trim.box((.60, .42, -.68), (.64, 1.0, .68), (.5, .5, .48)); trim.box((.60, 1.45, -.66), (.64, 1.70, .66), (.5, .5, .48)); glass.box((.615, 1.0, -.6), (.62, 1.45, .6), GLASS, skip=('py', 'ny', 'pz', 'nz'))
    trim.box((.72, .46, -.62), (1.12, .70, .62), (.12, .12, .13), bevel=.02); trim.box((.70, .70, -.62), (1.14, .79, .62), (.42, .12, .10), bevel=.03); trim.box((.66, .78, -.60), (.75, 1.20, .60), (.42, .12, .10), bevel=.03); trim.box((1.42, .74, -.62), (1.62, .95, .62), (.15, .15, .16), bevel=.03)
    hub = Vector((1.34, 1.02, .34)); sa = Vector((-.62, .78, 0)).normalized(); bones['SteeringWheel'] = dict(at=hub, tail=hub + sa * .1, parent='Body'); trim.tube((1.50, .82, .34), hub, .02, BLACK, 7); bone('SteeringWheel'); u, v = basis(sa)[1:]
    trim.poly([hub + (u * math.cos(tau * k / 20) + v * math.sin(tau * k / 20)) * .175 for k in range(20)], .012, BLACK, 6, closed=True); trim.disc(hub, sa, .045, BLACK, 10, .03)
    for a in (0, 2.1, 4.2): trim.tube(hub, hub + (u * math.cos(a) + v * math.sin(a)) * .17, .009, DGREY, 5, False)
    # ---- chassis and the passenger box
    bone('Body')
    for z in (-.30, .30): trim.box((-1.98, .36, z - .035), (1.7, .46, z + .035), (.13, .13, .14))
    x0, x1, yb, yt, bz = -1.95, .54, .54, 1.86, .74
    trim.box((x0, .47, -bz), (x1, yb, bz), (.25, .26, .27))
    for k in range(13): trim.box((x0 + .02 + k * .19, yb, -.70), (x0 + .16 + k * .19, yb + .006, .70), (.42, .43, .44))
    for s in (-1, 1):                                  # ribbed, painted side panels up to the bench line, open bays above with rails
        z = s * bz; n = 20
        for k in range(n):
            a, b = lerp(x0, x1, k / n), lerp(x0, x1, (k + 1) / n); d = .012 * s if k % 2 else 0; arc = lambda x: .34 if abs(x - AX[1]) < .33 else 0
            lo = lambda x: max(yb - .07, r + math.sqrt(max(0, .34 ** 2 - (x - AX[1]) ** 2))) if abs(x - AX[1]) < .34 else yb - .07
            q = [Vector((a, lo(a), z + d)), Vector((b, lo(b), z + d)), Vector((b, 1.06, z + d)), Vector((a, 1.06, z + d))]; paint.face(q if s > 0 else q[::-1], WHITE); q2 = [p - Vector((0, 0, s * .03)) for p in q]; trim.face(q2[::-1] if s > 0 else q2, (.55, .56, .55))
        def art(a, b): return (RED, YELLOW, GREEN, WHITE, BLUE)[int(b * 2.999) if .12 < a % .25 < .2 else 3 if (int(a * 26) + int(b * 3)) % 2 else 1]
        trim.surface(lambda a, b: (lerp(x0 + .03, x1 - .03, a), lerp(.92, 1.02, b), z + s * .016), 26, 3, lambda a, b: [RED, YELLOW, TEAL, PINK, WHITE][(int(a * 26) + 2 * int(b * 3)) % 5], False, flip=s < 0)
        trim.box((x0, 1.06, z - .025), (x1, 1.10, z + .025), CHROME); paint.box((x0, yt - .14, z - .02), (x1, yt, z + .02), WHITE)
        for x in (x0 + .02, -1.33, -.71, -.09, x1 - .02): paint.box((x - .022, 1.08, z - .02), (x + .022, yt, z + .02), WHITE)
        for y in (1.25, 1.42): trim.tube((x0, y, z), (x1, y, z), .010, CHROME, 6)
        trim.box((x0 + .05, .86, s * .38), (x1 - .02, .93, s * .71), (.45, .10, .10), bevel=.025); trim.box((x0 + .05, 1.0, s * .655), (x1 - .02, 1.22, s * .70), (.45, .10, .10), bevel=.02)        # bench and back pad
        for x in (x0 + .12, -.7, x1 - .1): trim.tube((x, yb, s * .42), (x, .87, s * .42), .013, STEEL, 6)
        trim.tube((x0 + .05, 1.74, s * .30), (x1 - .05, 1.74, s * .30), .012, CHROME, 6)
        for x in (-1.6, -.9, -.2): trim.tube((x, 1.74, s * .30), (x, yt, s * .30), .007, CHROME, 5)
        tail.box((x0 - .035, .60, s * .55), (x0 - .005, .74, s * .68), TAILC, bevel=.008); trim.tube((x0 - .02, .75, s * .42), (x0 - .02, 1.75, s * .42), .015, CHROME, 7)
        trim.surface(lambda a, b, s=s: (AX[1] + .34 * math.cos(math.pi * a), r + .34 * math.sin(math.pi * a), s * lerp(bz + .008, .42, b)), 12, 1, BLACK, flip=s < 0, two=True)
    trim.box((x1 - .03, yb, -bz), (x1, 1.06, bz), (.5, .51, .5)); paint.box((x1 - .02, 1.06, -bz), (x1 + .0, yt, bz), WHITE)
    paint.surface(lambda a, b: (lerp(x0 - .10, x1 + .05, a), yt + .055 * math.sin(math.pi * b), lerp(-bz - .03, bz + .03, b)), 2, 10, WHITE, flip=True); trim.surface(lambda a, b: (lerp(x0 - .10, x1 + .05, a), yt - .01 + .05 * math.sin(math.pi * b), lerp(-bz - .02, bz + .02, b)), 2, 10, CREAM)
    for x in (x0 - .10, x1 + .05): trim.poly([(x, yt + .055 * math.sin(math.pi * k / 10) - .005, lerp(-bz - .03, bz + .03, k / 10)) for k in range(11)], .014, DGREY, 5)
    for z in (-.5, .5): trim.tube((x0 + .1, yt + .13, z), (x1 - .1, yt + .13, z), .012, DGREY, 6)
    for x in (x0 + .1, -1.1, -.4, x1 - .1): trim.tube((x, yt + .13, -.5), (x, yt + .13, .5), .012, DGREY, 6); [trim.tube((x, yt, z), (x, yt + .13, z), .010, DGREY, 5) for z in (-.5, .5)]
    for k in range(17): z = lerp(-.66, .66, k / 16); c = Vector((x0 - .095, yt - .02 + .05 * math.sin(math.pi * (k + 1) / 18), z)); trim.tube(c, c - Vector((0, .055, 0)), .004, GOLD, 4, False); trim.tube(c - Vector((0, .05, 0)), c - Vector((0, .12, 0)), .004, (RED, YELLOW, PINK, GREEN)[k % 4], 5, True, .018)      # tassels
    bones['Step'] = dict(at=(x0, .40, 0), parent='Body'); bone('Step'); trim.box((x0 - .30, .355, -.50), (x0 - .02, .385, .50), (.3, .31, .32), bevel=.008)                                          # folding rear step
    for z in (-.42, .42): trim.tube((x0 + .02, .42, z), (x0 - .27, .37, z), .014, STEEL, 6)
    for k in range(6): trim.box((x0 - .28 + k * .043, .385, -.46), (x0 - .262 + k * .043, .391, .46), (.5, .51, .52))
    for i, x in enumerate(AX):
        for s, sn in ((-1, 'L'), (1, 'R')): n = 'FR'[i] + sn; z = s * TW; bones['Hub_' + n] = dict(at=(x, r, z), parent='Root', len=.1); bones['Wheel_' + n] = dict(at=(x, r, z), parent='Hub_' + n); trim.bone = 'Wheel_' + n; car_wheel(trim, (x, r, z), r, .155, s, (.75, .76, .76), 'steel', 20); wh['Wheel_' + n] = r
    trim.bone = 'Root'; trim.tube((AX[1], r, -.55), (AX[1], r, .55), .04, DGREY, 8); trim.sphere((AX[1], r, 0), .11, DGREY, 10, 7)
    def clips(rig):
        base_clips(rig, wh, ['Hub_FL', 'Hub_FR'], 'SteeringWheel', .5); rig.clip('DoorL_Open', .8, lambda t: dict(DoorL=dict(r=(0, -1.15 * ease(t), 0)))); rig.clip('DoorR_Open', .8, lambda t: dict(DoorR=dict(r=(0, 1.15 * ease(t), 0)))); rig.clip('Step_Fold', .8, lambda t: dict(Step=dict(r=(0, 0, -1.45 * ease(t)))))
    finish('leguna', [paint, trim, glass, head, tail], bones, clips, dict(kind='leguna', forward='+x', wheels=wheel_ex(wh, ('Wheel_FL', 'Wheel_FR')), steer=dict(bones=['Hub_FL', 'Hub_FR'], axis='y', max=.55, wheel='SteeringWheel', wheelRatio=5), parts=dict(DoorL=dict(axis='y', open=-1.15), DoorR=dict(axis='y', open=1.15), Step=dict(axis='z', open=-1.45)), body='Body', head=[[1.94, .64, .48], [1.94, .64, -.48]], tail=[[-1.98, .67, .61], [-1.98, .67, -.61]], plates=[[2.005, .41, 0, 1], [-1.96, .50, 0, -1]],
        seats=[[.95, .30, .34], [.95, .30, -.3], *[[x, .44, z] for x in (.25, -.25, -.75, -1.25, -1.65) for z in (-.53, .53)]]), ao=(.45, .65))

ALL = dict(rickshaw=rickshaw, cng=cng, bus=bus, motorcycle=moto, leguna=leguna, vangari=vangari)
for n in (ONLY or ALL): reset(); ALL[n]()
