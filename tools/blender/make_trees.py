"""Seven Dhaka trees, grown from code, each in two forms:
  <name>_rig.glb   near version: skeleton (trunk, limbs, one bone per leaf clump or frond), clips WindIdle, WindStorm
  <name>.glb       light static version for the instanced forest (same shape, one draw call per material)
Meshes Bark and Leaves (Flowers, Fruit); textures leaf spray x COLOR_0 (tint and shade), bark x COLOR_0.
  python3 make_trees.py TEX_DIR OUT_DIR BLEND_DIR [name ...]
"""
import sys, os, random, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
TEX, OUT, BL = sys.argv[1:4]; ONLY = sys.argv[4:]
U = Vector((0, 1, 0))

SPEC = {  # height, fork height, trunk radius, crown: centre height, radii (x, y), shape, limbs, clumps, card size, cards per clump
 'tree_rain': dict(H=10, fork=2.6, r=.42, cy=7.7, rx=5.5, ry=2.1, flat=.75, limbs=7, clumps=30, card=2.1, per=17, leaf='leaf_rain', bark='bark_furrowed', bt=(.42, .36, .30), lt=((.86, 1.0, .72), (1.12, 1.16, .88)), spread=1.35, seed=11),
 'tree_banyan': dict(H=11, fork=2.7, r=.70, cy=7.3, rx=5.2, ry=3.4, flat=.45, limbs=7, clumps=30, card=2.0, per=17, leaf='leaf_banyan', bark='bark_smooth', bt=(.55, .50, .43), lt=((.78, .92, .74), (1.15, 1.2, .95)), spread=1.45, seed=23, roots=14, flutes=.22),
 'tree_mango': dict(H=8, fork=1.9, r=.33, cy=5.2, rx=3.6, ry=2.9, flat=.15, limbs=6, clumps=26, card=1.45, per=21, leaf='leaf_mango', bark='bark_furrowed', bt=(.40, .33, .27), lt=((.85, .95, .8), (1.2, 1.25, 1.0)), spread=1.05, seed=31, fruit=16),
 'tree_neem': dict(H=9, fork=2.5, r=.28, cy=6.4, rx=3.7, ry=2.7, flat=.1, limbs=6, clumps=26, card=1.75, per=14, leaf='leaf_neem', bark='bark_furrowed', bt=(.44, .37, .30), lt=((.9, 1.0, .8), (1.2, 1.2, 1.0)), spread=1.1, seed=47),
 'tree_krishnachura': dict(H=8, fork=2.1, r=.30, cy=6.1, rx=4.5, ry=1.7, flat=.8, limbs=6, clumps=26, card=1.85, per=14, leaf='leaf_krishnachura', bark='bark_smooth', bt=(.58, .52, .45), lt=((.95, 1.0, .85), (1.2, 1.2, 1.0)), spread=1.35, seed=53, flowers=.62),
}

def bez(a, b, c, t): return a * (1 - t) ** 2 + b * (2 * t * (1 - t)) + c * t * t

def crown_points(S, rnd):
    """Clump centres: spread over the crown's shell (mostly) by best-candidate sampling; the underside is left open."""
    P = []; n = S['clumps']
    while len(P) < n:
        best = None
        for _ in range(26):
            a = rnd.uniform(0, 2 * math.pi); u = rnd.uniform(-.38, 1); rr = math.sqrt(max(0, 1 - u * u)) ; k = rnd.uniform(.60, .98) if rnd.random() < .82 else rnd.uniform(.2, .55)
            y = u * k; y = y - S['flat'] * .35 * (rr * k) ** 2 if y > 0 else y * (1 - .55 * S['flat'])      # flat crowns: an umbrella, drooping to the rim
            lump = 1 + .10 * math.sin(3 * a + S['seed']) + .07 * math.sin(5 * a + 2 * S['seed'])
            q = Vector((math.cos(a) * rr * k * S['rx'] * lump, S['cy'] + y * S['ry'], math.sin(a) * rr * k * S['rx'] * lump))
            d = min([(Vector((q.x - p.x, (q.y - p.y) * 1.5, q.z - p.z))).length for p in P] or [9])
            if best is None or d > best[0]: best = (d, q)
        P.append(best[1])
    return P

def kmeans(P, k, rnd):
    A = [math.atan2(p.z, p.x) for p in P]; C = [i * 2 * math.pi / k for i in range(k)]
    for _ in range(12):
        G = [[] for _ in range(k)]
        for i, a in enumerate(A): G[min(range(k), key=lambda j: abs((a - C[j] + math.pi) % (2 * math.pi) - math.pi))].append(i)
        for j, g in enumerate(G):
            if g: C[j] = math.atan2(sum(math.sin(A[i]) for i in g), sum(math.cos(A[i]) for i in g))
    return [g for g in G if g]

def card(L, c, n, up, size, tint, shade, crown_c, bend=.12, cell=None):
    """A leaf spray: a quad folded along its middle; shading normals point out of the crown, so the crown reads as one soft mass."""
    n = n.normalized(); u = (up - n * n.dot(up)); u = u.normalized() if u.length > .05 else basis(n)[1]; w = n.cross(u) * -1
    h = size / 2; m = n * (size * bend)
    P = [[c - u * h - w * h - m, c - u * h, c - u * h + w * h - m], [c + u * h - w * h - m, c + u * h, c + u * h + w * h - m]]
    col = lambda p: tuple(t * s for t, s in zip(tint, [shade(p)] * 3))
    N = lambda p: ((p - crown_c).normalized() * 1.0 + n * .45 + U * .25).normalized()
    for a in range(2):
        q = [P[0][a], P[0][a + 1], P[1][a + 1], P[1][a]]; uv = [(a * .5, 0), (a * .5 + .5, 0), (a * .5 + .5, 1), (a * .5, 1)]
        fn = (q[1] - q[0]).cross(q[2] - q[0])
        if fn.dot(n) < 0: q, uv = q[::-1], uv[::-1]
        L.face(q, [col(p) for p in q], True, uv, [N(p) for p in q])

def broadleaf(name, S, lod):
    rnd = random.Random(S['seed']); P = crown_points(S, rnd); G = kmeans(P, S['limbs'], rnd)
    bark = RPart('Bark', uv=True, rough=.95); leaves = RPart('Leaves', uv=True, rough=.62, ao=False)
    flowers = RPart('Flowers', uv=True, rough=.6, ao=False) if S.get('flowers') else None
    bones = {'Root': dict(at=(0, 0, 0)), 'Trunk': dict(at=(0, .05, 0), tail=(0, S['fork'], 0), parent='Root')}
    lean = Vector((rnd.uniform(-.25, .25), 0, rnd.uniform(-.25, .25))); fork = Vector((lean.x, S['fork'], lean.z)); crown_c = Vector((0, S['cy'] - S['ry'] * .75, 0))
    seg = 6 if lod else 12; bt = S['bt']; bv = .45
    # ---- trunk: flared foot, buttress folds, a slight bend
    def tcol(y): return tuple(k * (.82 + .18 * min(1, y / 1.2)) for k in bt)
    ys = [-.12, .5, S['fork'] * .62, S['fork'] + .1, S['fork'] + .6] if lod else [-.12, .12, .35, .8, S['fork'] * .45, S['fork'] * .75, S['fork'] + .1, S['fork'] + .45, S['fork'] + .8]
    fl = S.get('flutes', .1); nf = 5 if fl < .2 else 7
    def ring(y):
        t = max(0, y) / S['fork']; r = S['r'] * (1 + .85 * math.exp(-max(0, y) / .33) + .18 * max(0, min(1, t) - .7) / .3) * (1 if y < S['fork'] + .11 else .72 if y < S['fork'] + .5 else .12); c = lean * t ** 1.4 + Vector((.05 * math.sin(y * 2.1), y, .05 * math.cos(y * 1.7)))
        k = fl * (.4 + 1.6 * math.exp(-max(0, y) / .6))
        return [c + Vector((math.cos(a), 0, math.sin(a))) * r * (1 + k * math.sin(nf * a + S['seed'] + y * .4)) for a in [2 * math.pi * i / seg for i in range(seg)]]
    R = [ring(y) for y in ys]; ur = max(1, round(2 * math.pi * S['r'] / .8)); bark.bone = lambda x, y, z: {'Trunk': min(1, max(0, y / .8)), 'Root': 1 - min(1, max(0, y / .8))}
    for i in range(len(ys) - 1):
        for j in range(seg):
            k = (j + 1) % seg; q = [R[i][k], R[i][j], R[i + 1][j], R[i + 1][k]]
            uv = [((j + 1) / seg * ur, ys[i] * bv), (j / seg * ur, ys[i] * bv), (j / seg * ur, ys[i + 1] * bv), ((j + 1) / seg * ur, ys[i + 1] * bv)]
            bark.face(q, [tcol(ys[i]), tcol(ys[i]), tcol(ys[i + 1]), tcol(ys[i + 1])], True, uv)
    if not lod:                                       # surface roots
        for i in range(6 if fl < .2 else 9):
            a = i * 2 * math.pi / (6 if fl < .2 else 9) + rnd.uniform(-.25, .25); d = Vector((math.cos(a), 0, math.sin(a))); L = S['r'] * rnd.uniform(2.0, 3.2)
            bark.poly([d * S['r'] * .9 + U * .22, d * L * .55 + U * .07, d * L - U * .06], [S['r'] * .30, S['r'] * .2, .03], tcol(0), 5, False, uvs=(1, bv))
    # ---- limbs
    clump_parent, tipdata = {}, []
    for gi, g in enumerate(G):
        cen = sum((P[i] for i in g), Vector()) / len(g); far = max(((P[i] - fork) for i in g), key=lambda v: math.hypot(v.x, v.z)); end = fork + (cen - fork).lerp(far, .35) * .78
        h = math.hypot(end.x - fork.x, end.z - fork.z); start = fork - U * rnd.uniform(.1, .5) + Vector((end.x, 0, end.z)).normalized() * S['r'] * .35
        ctrl = start + Vector((end.x - start.x, 0, end.z - start.z)) * (.28 if S['flat'] > .5 else .22) + U * (end.y - start.y) * (.72 if S['flat'] < .5 else .80)
        path = lambda t, s=start, c=ctrl, e=end: bez(s, c, e, t)
        a, b = f'Limb{gi + 1}', f'Limb{gi + 1}b'; mid = path(.5)
        bones[a] = dict(at=start, tail=mid, parent='Trunk'); bones[b] = dict(at=mid, tail=end, parent=a)
        r0 = S['r'] * (.50 if len(G) > 6 else .54) * (.8 + .4 * min(1, len(g) / 5)); n = 3 if lod else 7
        def w(x, y, z, a=a, b=b, s=start, m=mid, e=end):
            p = Vector((x, y, z)); d = (e - s); t = max(0, min(1, (p - s).dot(d) / d.dot(d))); k = max(0, min(1, (t - .35) / .3)); j = max(0, min(1, t / .12)); return {b: k, a: (1 - k) * j, 'Trunk': (1 - k) * (1 - j)}
        bark.bone = w; ts = [i / n for i in range(n + 1)]
        wob = [Vector((rnd.uniform(-1, 1), rnd.uniform(-.6, .6), rnd.uniform(-1, 1))) * (.10 if 0 < i < n else 0) for i in range(n + 1)]
        bark.poly([path(t) + wob[i] for i, t in enumerate(ts)], [r0 * (1 - .72 * t) + .012 for t in ts], bt, 4 if lod else 8, False, uvs=(1, bv))
        for i in g:
            c = P[i]; t = max(.3, min(.95, min((k / 20 for k in range(6, 20)), key=lambda k: (path(k) - c).length) - .18)); s0 = path(t); cn = f'Leaf{i + 1:02d}'
            bones[cn] = dict(at=s0.lerp(c, .35), tail=c, parent=b if t > .5 else a); m = s0.lerp(c, .5) + U * (c - s0).length * .16
            if lod and i % 2: pass
            else:
                bark.bone = lambda x, y, z, s0=s0, c=c, p=(b if t > .5 else a), cn=cn: (lambda k: {cn: k, p: 1 - k})(max(0, min(1, ((Vector((x, y, z)) - s0).length / max(.1, (c - s0).length) - .2) / .5)))
                bark.poly([s0, m, c] if lod else [s0, bez(s0, m, c, .35), bez(s0, m, c, .7), c], [r0 * .34, .035, .012] if lod else [r0 * .36, r0 * .22, .035, .012], bt, 3 if lod else 5, False, uvs=(1, bv))
            tipdata.append((i, c, cn))
    # ---- leaves
    lt0, lt1 = S['lt']; ymin, ymax = S['cy'] - S['ry'], S['cy'] + S['ry']
    def shade(p):
        out = math.sqrt((p.x / S['rx']) ** 2 + (p.z / S['rx']) ** 2 + ((p.y - S['cy']) / S['ry']) ** 2); hh = (p.y - ymin) / (ymax - ymin); return .87 * max(.40, min(1.12, .36 + .34 * min(1.1, out) + .42 * max(0, min(1, hh))))
    per = 5 if lod else S['per']; cs = S['card'] * (1.62 if lod else 1); rad = S['card'] * .62
    for i, c, cn in tipdata:
        leaves.bone = cn; fl_here = flowers is not None and (c.y > S['cy'] - .1 * S['ry']) and rnd.random() < S['flowers'] * 1.3
        if fl_here: flowers.bone = cn
        for k in range(per):
            y = 1 - 2 * (k + .5) / per; a = k * 2.39996 + i; rr = math.sqrt(1 - y * y); d = Vector((math.cos(a) * rr, y * (.62 if S['flat'] > .5 else .8), math.sin(a) * rr))
            p = c + d * rad * (rnd.uniform(.55, 1.05) if not lod else .62); n = (d * .7 + (p - crown_c).normalized() * .6 + U * .35 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * .38)
            tint = mix(lt0, lt1, rnd.random()); up = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
            top = fl_here and d.y > -.15 and rnd.random() < .85
            card(flowers if top else leaves, p + (U * .14 if top else Vector()), n + (U * .6 if top else Vector()), up, cs * rnd.uniform(.85, 1.12), (1, 1, 1) if top else tint, (lambda q: min(1.05, shade(q) + .16)) if top else shade, crown_c)
    parts = [bark, leaves] + ([flowers] if flowers else [])
    # ---- extras: aerial roots, fruit
    if S.get('roots'):
        for i in range(S['roots'] if not lod else 6):
            _, c, cn = tipdata[(i * 2) % len(tipdata)]; q = Vector((c.x * rnd.uniform(.35, .62), 0, c.z * rnd.uniform(.35, .62))); top = min(S['cy'] - 1.2, c.y - .3); gnd = i % 3 == 0 or lod; y1 = -.05 if gnd else rnd.uniform(1.6, 3.2)
            bn = f'Root{i + 1:02d}'; li = min(bones, key=lambda b: 1e9 if not b.startswith('Limb') or b.endswith('b') else (Vector(bones[b]['tail']) - Vector((q.x, top, q.z))).length)
            tip = Vector((q.x + rnd.uniform(-.2, .2), y1, q.z + rnd.uniform(-.2, .2)))
            top_p = Vector((q.x, top, q.z)); lim = Vector(bones[li]['tail']); r = .085 if gnd else .032
            if not lod: bones[bn] = dict(at=top_p, tail=tip, parent=li)
            bark.bone = (lambda x, y, z, bn=bn, li=li, tp=top, g=gnd: (lambda k: {bn: k, li: (1 - k) if not g else (1 - k) * min(1, y / tp), 'Root': (1 - k) * max(0, 1 - y / tp) if g else 0})(0 if g else max(0, min(1, (tp - y) / .5)))) if not lod else 'Root'
            bark.poly([lim.lerp(top_p, .1) if gnd else top_p + U * .3, top_p, (top_p + tip) / 2 + Vector((.06, 0, .05)), tip], [r * .8, r, r * .85, r * (1.5 if gnd else .4)], bt, 3 if lod else 5, False, uvs=(1, bv))
    if S.get('fruit') and not lod:
        fr = RPart('Fruit', rough=.45, ao=False); parts.append(fr)
        for i in range(S['fruit']):
            _, c, cn = tipdata[(i * 5) % len(tipdata)]; o = Vector((c.x, 0, c.z)); o = o.normalized() if o.length > .1 else Vector((1, 0, 0)); p = c + o * rnd.uniform(.5, .95) - U * rnd.uniform(.35, .8) + Vector((rnd.uniform(-.3, .3), 0, rnd.uniform(-.3, .3))); fr.bone = cn
            fr.tube(p + U * .06, p + U * .40, .006, (.35, .4, .15), 4, False); fr.sphere(p, .058, mix((.38, .55, .14), (.86, .62, .14), rnd.random()), 7, 5, (1, 1.35, .85))
    return parts, bones, S

def palm(name, lod):
    coco = name == 'palm'; rnd = random.Random(5 if coco else 9); H = 8.3 if coco else 9.2; r = .17 if coco else .26; nf = (11 if coco else 9) if lod else (19 if coco else 15); L = 3.3 if coco else 3.0
    bark = RPart('Bark', uv=True, rough=.95); leaves = RPart('Leaves', uv=True, rough=.55, ao=False); parts = [bark, leaves]; bones = {'Root': dict(at=(0, 0, 0))}
    bend = (lambda y: Vector((.95 * (y / H) ** 1.7 - .25 * (y / H), y, .15 * math.sin(y / H * 3)))) if coco else (lambda y: Vector((0, y, 0)))
    NB = 4; prev = 'Root'
    for i in range(NB): bones[f'Trunk{i + 1}'] = dict(at=bend(H * i / NB), tail=bend(H * (i + 1) / NB), parent=prev); prev = f'Trunk{i + 1}'
    def tw(x, y, z):
        t = max(0, min(NB - .001, y / H * NB)); i = int(t); k = max(0, min(1, (t - i - .3) / .4 - .0)); a, b = f'Trunk{i + 1}', f'Trunk{min(NB, i + 2)}'; return {a: 1 - k * .5, b: k * .5} if a != b else {a: 1}
    bark.bone = tw; bt = (.56, .50, .42) if coco else (.74, .72, .67); n = 4 if lod else 10
    rad = (lambda t: r * (1 + 1.0 * math.exp(-t * 16)) * (1 - .35 * t)) if coco else (lambda t: r * (1 + .5 * math.exp(-t * 14) + .28 * math.exp(-((t - .45) / .22) ** 2)) * (1 - .25 * t))
    top = H if coco else H * .86
    ts = [i / n for i in range(n + 1)]; P = [bend(t * top) - (U * .1 if t == 0 else Vector()) for t in ts]
    bark.poly(P, [rad(t) for t in ts], bt, 6 if lod else 10, False, uvs=(1, .55), cols=[tuple(c * (.8 + .2 * min(1, t * 6)) for c in bt) for t in ts])
    ctop = bend(H)
    if not coco:                                       # the smooth green crownshaft
        cs = RPart('Crownshaft', rough=.4); parts.append(cs); cs.bone = f'Trunk{NB}'; g = (.36, .52, .22)
        cs.poly([Vector((0, y, 0)) for y in (top - .03, top + .10, top + .6, H - .1, H + .15)], [r * .82, r * 1.05, r * .92, r * .6, .05], g, 6 if lod else 12, True, cols=[(.45, .42, .25), g, g, (.42, .58, .26), (.5, .62, .3)])
    # ---- fronds: an arching rib with a folded, leafy blade
    for i in range(nf):
        a = i * 2.39996; t = i / (nf - 1); lift = (lerp(1.25, -.5, t ** 1.1) if coco else lerp(1.15, -.25, t)); d = Vector((math.cos(a), 0, math.sin(a))); l = L * rnd.uniform(.88, 1.05) * (.82 if t < .12 else 1)
        ns = 4 if lod else 7; ang = lift; p = ctop - U * (.02 + .16 * t) + d * .06; Q, A = [p], [ang]
        droop = (1.35 if coco else 1.55) * rnd.uniform(.85, 1.1)
        for s in range(ns): p = p + (d * math.cos(ang) + U * math.sin(ang)) * l / ns; ang -= droop / ns * (.5 + 1.1 * s / ns); Q.append(p); A.append(ang)
        f1, f2, f3 = (f'Frond{i + 1:02d}{c}' for c in 'abc'); c1, c2 = Q[round(ns * .33)], Q[round(ns * .66)]
        if not lod: bones[f1] = dict(at=Q[0], tail=c1, parent=f'Trunk{NB}', side=U); bones[f2] = dict(at=c1, tail=c2, parent=f1, side=U); bones[f3] = dict(at=c2, tail=Q[-1], parent=f2, side=U)
        def fw(x, y, z, o=Q[0], f=(f1, f2, f3), l=l, d=d, Q=Q):
            v = Vector((x, y, z)); k = min(range(len(Q)), key=lambda q: (Q[q] - v).length) / (len(Q) - 1) * 3; b0 = min(2, int(k)); fr = k - b0
            if fr < .5 and b0 > 0: return {f[b0]: .5 + fr, f[b0 - 1]: .5 - fr}
            if fr >= .5 and b0 < 2: return {f[b0]: 1.5 - fr, f[b0 + 1]: fr - .5}
            return {f[b0]: 1}
        leaves.bone = fw if not lod else f'Trunk{NB}'; side = d.cross(U); hw = .86 if coco else .74; tint = mix((.86, .95, .8), (1.15, 1.18, .95), rnd.random())
        if coco and t > .88: tint = (1.35, 1.0, .75)        # an old, yellowing frond
        yb = Vector((0, 1, 0))
        for s in range(ns):
            for sd in (-1, 1):
                def pt(k, e):
                    nn = (U * math.cos(A[k]) - d * math.sin(A[k])); return Q[k] + side * sd * hw * e * .88 - nn * hw * e * (.38 if coco else .16 + .3 * (k % 2)) 
                q = [pt(s, 0), pt(s, 1), pt(s + 1, 1), pt(s + 1, 0)]; v0, v1 = 1 - s / ns, 1 - (s + 1) / ns
                uv = [(.5, 1 - v0), (.5 + .5 * sd, 1 - v0), (.5 + .5 * sd, 1 - v1), (.5, 1 - v1)]; N = [(U * .9 + d * .35 + side * sd * .28 + (x - ctop).normalized() * .35).normalized() for x in q]
                sh = [.62 + .42 * min(1, (k + .3) / ns * 1.5) - .16 * t for k in (s, s, s + 1, s + 1)]; col = [tuple(c * h for c in tint) for h in sh]
                if (q[1] - q[0]).cross(q[2] - q[0]).dot(U * math.cos(A[s]) - d * math.sin(A[s])) < 0: q, uv, N, col = q[::-1], uv[::-1], N[::-1], col[::-1]
                leaves.face(q, col, True, uv, N)
        if not lod: bark.bone = fw; bark.poly(Q[:4], [.035, .024, .016, .010], (.62, .62, .34) if coco else (.42, .55, .26), 4, False, uvs=(.2, .1))
    if coco:
        nuts = RPart('Fruit', rough=.5); parts.append(nuts); nuts.bone = f'Trunk{NB}'
        for i in range(5 if lod else 9):
            a = i * 2.4; nuts.sphere(ctop + Vector((math.cos(a) * .24, -.26 - .10 * (i % 3), math.sin(a) * .24)), .115, ((.42, .52, .16), (.55, .50, .18), (.36, .48, .15))[i % 3], 6 if lod else 8, 4 if lod else 6, (1, 1.18, 1))
    return parts, bones, dict(leaf='frond_coconut' if coco else 'frond_royal', bark='bark_palm' if coco else 'bark_smooth', H=H)

def wind(rig, bones, storm):
    """Loops: whole numbers of cycles. The gust travels across the crown (+x), limbs lead, leaf clumps flutter."""
    names = [b for b in bones if b != 'Root']; k = 2.6 if storm else 1; tau = 2 * math.pi
    def ph(b): p = Vector(bones[b]['at']); return p.x * .35 + p.z * .22
    rest = {b: rig.ob.data.bones[b].matrix_local.to_3x3() for b in names}
    def f(t):
        P = {}
        for i, b in enumerate(names):
            w, s = ph(b), hsh(i, 3.1)
            if b.startswith('Trunk'): amp, side, bias = (.006, .004, .012) if len(b) == 5 else (.007, .005, .006); v = amp * math.sin(tau * t - w * .3); u = side * math.sin(tau * 2 * t + 1)
            elif b.startswith('Limb'): amp, bias = .016, .012; v = amp * math.sin(tau * t - w) + amp * .5 * math.sin(tau * 2 * t - w * 1.7 + s * 6); u = amp * .7 * math.sin(tau * 2 * t + s * 6)
            elif b.startswith('Root'): amp, bias = .045, .03; v = amp * math.sin(tau * t - w); u = amp * .6 * math.sin(tau * t + s * 6)
            elif b.startswith('Frond'): j = 'abc'.index(b[-1]); amp, bias = (.020, .034, .055)[j], (.02, .02, .03)[j]; v = amp * math.sin(tau * t - w - j * .7) + amp * .45 * math.sin(tau * 3 * t - j + s * 6); u = amp * .7 * math.sin(tau * 2 * t + s * 6 - j * .8)
            else: amp, bias = .045, .02; v = amp * math.sin(tau * t - w - .8) + amp * .55 * math.sin(tau * 3 * t + s * 6); u = amp * .8 * math.sin(tau * 2 * t + s * 9)
            if storm: v += amp * .6 * math.sin(tau * 5 * t + s * 5)
            # turn about world axes: the wind blows along +x, so it tips things about three z (Blender -y), with some sideways sway
            R = Matrix.Rotation((v + bias * (1.6 if storm else .6)) * k, 3, Vector((0, 1, 0))) @ Matrix.Rotation(u * k, 3, Vector((1, 0, 0))); m = rest[b]
            P[b] = dict(q=(m.inverted() @ R @ m).to_quaternion())
        return P
    return f

def build(name):
    for lod in (False, True):
        reset(); parts, bones, S = palm(name, lod) if name.startswith('palm') else broadleaf(name, SPEC[name], lod)
        obs = [p.finish() for p in parts]; set_texture('Bark', f'{TEX}/{S["bark"]}.jpg'); set_texture('Leaves', f'{TEX}/{S["leaf"]}.png', True)
        if S.get('flowers'): set_texture('Flowers', f'{TEX}/flower_krishnachura.png', True)
        for o in obs:
            if o.name in ('Leaves', 'Flowers'): o['noblock'] = 1
        bake_ao(obs, 1.2, 20, .7)
        leafm = dict(alphaMode='MASK', alphaCutoff=.4, doubleSided=True, pbr=dict(roughnessFactor=.62, metallicFactor=0))
        mats = dict(Leaves=leafm, Flowers=leafm, Bark=dict(pbr=dict(roughnessFactor=.95, metallicFactor=0)))
        info = dict(dhaka_tree=dict(species=name, height=S['H'], windAxis='+x'))
        if lod:
            for o in obs: o.vertex_groups.clear()
            export(f'{OUT}/{name}.glb', None, mats, info, anim=False)
        else:
            rig = Rig(bones); rig.bind(obs); rig.clip('WindIdle', 6, wind(rig, bones, False), step=4); rig.clip('WindStorm', 4, wind(rig, bones, True), step=2)
            export(f'{OUT}/{name}_rig.glb', f'{BL}/{name}.blend', mats, info, frame_step=2 )
for n in (ONLY or [*SPEC, 'palm', 'palm_royal']): build(n)
