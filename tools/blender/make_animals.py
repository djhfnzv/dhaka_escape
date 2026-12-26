"""Rigged street animals: cow, goat, cat, dog (four legs, one builder) and the house crow. They face +Z like the game's people and dog.glb.
The body is one smooth volume (rounded cones blended together), meshed, thinned, unwrapped and painted from code; the bones that carry the
cones also give the skin weights. Gaits come from foot paths with two-bone IK, so feet stay planted.
  python3 make_animals.py OUT_DIR BLEND_DIR [name ...]
"""
import sys, os, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates
OUT, BL = sys.argv[1:3]; ONLY = sys.argv[3:]; tau = 2 * math.pi; TMP = tempfile.mkdtemp()
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
rng = np.random.default_rng(7); GRID = rng.random((32, 32, 32)).astype(np.float32)
def noise(P, f, oct=3):
    P = np.asarray(P, np.float32); f = np.broadcast_to(np.asarray(f, np.float32), (3,)); o = np.zeros(len(P), np.float32); a, t = 1, 0
    for i in range(oct): o += a * map_coordinates(GRID, ((P * f * 2 ** i + 7.3 * i) % 32).T, order=1, mode='grid-wrap'); t += a; a *= .5
    return o / t

# ---------------------------------------------------------------- the volume
def cone_sdf(P, a, b, r1, r2, sc=(1, 1, 1)):
    """Rounded cone from a (radius r1) to b (radius r2); sc squashes it about a (x < 1: flatter sideways)."""
    s = np.asarray(sc, np.float32); a = np.asarray(a, np.float32); P = (P - a) / s; b = (np.asarray(b, np.float32) - a) / s; L2 = max(1e-9, float(b @ b)); L = math.sqrt(L2); rr = r1 - r2
    if L < 1e-4 or abs(rr) >= L: return (np.linalg.norm(P, axis=1) - max(r1, r2)) * s.min()
    y = P @ b / L; x = np.sqrt(np.maximum(0, (P * P).sum(1) - y * y)); k = rr / L; h = math.sqrt(1 - k * k);
    t = y - x * k / h                                    # foot of the slant line on the axis
    d = np.where(t <= 0, np.hypot(x, y) - r1, np.where(t >= L, np.hypot(x, y - L) - r2, x * h + y * k - r1)); return d * s.min()
def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def expand(prims):
    out = []
    for p in prims:
        if p['b'].endswith('*'):
            for s, n in ((1, 'L'), (-1, 'R')): q = dict(p); q['b'] = p['b'][:-1] + '.' + n; q['p0'] = (p['p0'][0] * s, *p['p0'][1:]); q['p1'] = (p['p1'][0] * s, *p['p1'][1:]); out.append(q)
        else: out.append(p)
    return out
def pr(b, p0, p1, r0, r1=None, k=.06, sc=(1, 1, 1)): return dict(b=b, p0=p0, p1=p1, r0=r0, r1=r0 if r1 is None else r1, k=k, sc=sc)

def body(name, prims, cell, target, blend, mats=None, matfn=None):
    prims = expand(prims); allp = np.array([p[k] for p in prims for k in ('p0', 'p1')]); rm = max(max(p['r0'], p['r1']) for p in prims) ; lo, hi = allp.min(0) - rm * 1.05, allp.max(0) + rm * 1.05
    ax = [np.arange(a, b, cell, dtype=np.float32) for a, b in zip(lo, hi)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); D = None
    for p in prims: d = cone_sdf(G, p['p0'], p['p1'], p['r0'], p['r1'], p['sc']); D = d if D is None else smin(D, d, p['k'])
    v, f, _, _ = marching_cubes(D.reshape([len(a) for a in ax]), 0); v = v * cell + lo
    me = bpy.data.meshes.new(name); me.from_pydata([B(p) for p in v], [], f[:, ::-1].tolist()); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    # outward?
    bm = bmesh.new(); bm.from_mesh(me); 
    if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    isl = _islands(bm); big = max(isl, key=len); bmesh.ops.delete(bm, geom=[v for s in isl if s is not big for v in s], context='VERTS'); bm.to_mesh(me); bm.free()
    m = ob.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 3; bpy.ops.object.modifier_apply(modifier='s')
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = target / len(me.polygons); m.use_symmetry = True; m.symmetry_axis = 'X'; bpy.ops.object.modifier_apply(modifier='d')
    for p in me.polygons: p.use_smooth = True
    if matfn:
        V_ = [np.array(T(q.co)) for q in me.vertices]; N_ = [np.array(T(q.normal)) for q in me.vertices]; g = [float(x) for x in matfn(np.array(V_), np.array(N_))]; F_, M_, cut = [], [], {}
        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cut: t = min(.92, max(.08, g[a] / (g[a] - g[b]))); cut[k] = len(V_); V_.append(V_[a] + (V_[b] - V_[a]) * t); g.append(0.0)
            return cut[k]
        for p in me.polygons:
            for i in range(1, len(p.vertices) - 1):
                f3 = [p.vertices[0], p.vertices[i], p.vertices[i + 1]]; sg = [g[q] > 0 for q in f3]
                if len(set(sg)) == 1: F_.append(f3); M_.append(int(sg[0])); continue
                o = next(j for j in range(3) if sg.count(sg[j]) == 1); a, b, c = f3[o], f3[(o + 1) % 3], f3[(o + 2) % 3]; ab, ac = mid(a, b), mid(a, c); F_ += [[a, ab, ac], [ab, b, c], [ab, c, ac]]; M_ += [int(sg[o]), int(not sg[o]), int(not sg[o])]
        me = bpy.data.meshes.new(name); me.from_pydata([B(q) for q in V_], [], F_); ob.data = me
        for p, m_ in zip(me.polygons, M_): p.use_smooth = True; p.material_index = m_
    P = np.array([T(q.co) for q in me.vertices], np.float32); bones = sorted({p['b'] for p in prims}); W = np.stack([np.min([cone_sdf(P, p['p0'], p['p1'], p['r0'], p['r1'], p['sc']) for p in prims if p['b'] == b], 0) for b in bones], 1)
    W = W - W.min(1, keepdims=True); W = np.clip(1 - W / blend, 0, 1) ** 2
    nb = [[] for _ in me.vertices]
    for e in me.edges: a, b = e.vertices; nb[a].append(b); nb[b].append(a)
    for _ in range(2): W = np.array([.5 * W[i] + .5 * W[nb[i]].mean(0) if nb[i] else W[i] for i in range(len(W))])
    W /= W.sum(1, keepdims=True); vg = {b: ob.vertex_groups.new(name=b) for b in bones}
    for i, w in enumerate(W):
        ids = np.argsort(-w)[:4]; t = w[ids].sum()
        for j in ids:
            if w[j] / t > .01: vg[bones[j]].add([i], float(w[j] / t), 'REPLACE')
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); ca.data.foreach_set('color', np.ones(len(me.loops) * 4, np.float32)); me.color_attributes.active_color = ca
    for mn in (mats or [name]): me.materials.append(bpy.data.materials.new(mn)); bpy.data.materials[mn].use_nodes = True
    ob['ao'] = True; return ob
def _islands(bm):
    seen, out = set(), []
    for v in bm.verts:
        if v in seen: continue
        st, s = [v], []; seen.add(v)
        while st:
            q = st.pop(); s.append(q)
            for e in q.link_edges:
                o = e.other_vert(q)
                if o not in seen: seen.add(o); st.append(o)
        out.append(s)
    return out
def paint_tex(ob, fn, size=512, mat=None, name='tex'):
    """Unwrap, then colour every texel from its point on the body: fn(P, N) -> rgb (sRGB)."""
    import cv2
    me = ob.data; bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.006); bpy.ops.object.mode_set(mode='OBJECT')
    uv = me.uv_layers.active.data; S = size; PM, NM, M = np.zeros((S, S, 3), np.float32), np.zeros((S, S, 3), np.float32), np.zeros((S, S), bool); me.calc_loop_triangles()
    for t in me.loop_triangles:
        U = np.array([uv[l].uv for l in t.loops]) * S - .5; Q = np.array([T(me.vertices[v].co) for v in t.vertices]); N = np.array([T(me.vertices[v].normal) for v in t.vertices]); a, b = np.maximum(np.floor(U.min(0)).astype(int) - 1, 0), np.minimum(np.ceil(U.max(0)).astype(int) + 2, S)
        X, Y = np.meshgrid(np.arange(a[0], b[0]), np.arange(a[1], b[1])); d = (U[1, 1] - U[2, 1]) * (U[0, 0] - U[2, 0]) + (U[2, 0] - U[1, 0]) * (U[0, 1] - U[2, 1])
        if abs(d) < 1e-9: continue
        l0 = ((U[1, 1] - U[2, 1]) * (X - U[2, 0]) + (U[2, 0] - U[1, 0]) * (Y - U[2, 1])) / d; l1 = ((U[2, 1] - U[0, 1]) * (X - U[2, 0]) + (U[0, 0] - U[2, 0]) * (Y - U[2, 1])) / d; l2 = 1 - l0 - l1; ok = (l0 > -.12) & (l1 > -.12) & (l2 > -.12); L = np.stack([l0, l1, l2], -1)[ok]; y, x = Y[ok], X[ok]; new = ~M[y, x] | (L.min(1) > 0)
        PM[y[new], x[new]] = (L @ Q)[new]; NM[y[new], x[new]] = (L @ N)[new]; M[y[new], x[new]] = True
    C = np.zeros((S, S, 3), np.float32); C[M] = np.clip(fn(PM[M], NM[M]), 0, 1); im = (C * 255).astype(np.uint8)
    have = M.copy()
    for _ in range(10):                                # bleed past the island edges
        n = cv2.blur(im.astype(np.float32) * have[..., None], (3, 3)); w = cv2.blur(have.astype(np.float32), (3, 3)); q = ~have & (w > 0); im[q] = (n[q] / w[q][:, None]); have |= q
    im[~have] = im[have].mean(0); path = f'{TMP}/{name}.png'; cv2.imwrite(path, im[::-1, :, ::-1])
    for mn in ([mat] if mat else [m.name for m in me.materials]): set_texture(mn, path)

# ---------------------------------------------------------------- posing: turns about the world's axes, bone by bone
class Poser:
    def __init__(self, rig): self.rest = {b.name: b.matrix_local.to_3x3() for b in rig.ob.data.bones}
    def __call__(self, D, loc=None, sc=None):
        """D: {bone: (pitch about x, yaw about y, roll about z)} relative to the parent, in three axes; + pitch = nose down."""
        out = {}
        for b in self.rest:
            rx, ry, rz = D.get(b, (0, 0, 0)); R = Matrix.Rotation(ry, 3, Vector((0, 0, 1))) @ Matrix.Rotation(rx, 3, Vector((1, 0, 0))) @ Matrix.Rotation(rz, 3, Vector((0, -1, 0))); m = self.rest[b]; out[b] = dict(q=(m.inverted() @ R @ m).to_quaternion())
        for b, l in (loc or {}).items(): out[b]['l'] = tuple(self.rest[b].inverted() @ B(l))
        for b, s in (sc or {}).items(): out[b]['s'] = (s, s, s)
        return out
ang = lambda a, b: math.atan2(b[0] - a[0], b[1] - a[1])     # (y, z) points: angle of a->b, measured from +z towards +y ... in the side plane
def dang(a, b): return (a - b + math.pi) % tau - math.pi

class Quad:
    """The four-legged builder. S: joints in (y, z) or (x, y, z), see SPECS."""
    def __init__(self, name, S): self.n, self.S = name, S
    def bones(self):
        S = self.S; b = dict(Root=dict(at=(0, 0, 0), len=.1)); X = (1, 0, 0)
        def add(n, a, t, p): b[n] = dict(at=a, tail=t, parent=p, side=X)
        c = [(0, *q) for q in S['spine']]; add('Hips', c[1], c[0], 'Root'); add('Spine', c[1], c[2], 'Hips'); add('Chest', c[2], c[3], 'Spine'); add('Neck', c[3], c[4], 'Chest'); add('Neck2', c[4], c[5], 'Neck'); h = S['head']; add('Head', (0, *h[0]), (0, *h[1]), 'Neck2'); add('Jaw', (0, *S['jaw'][0]), (0, *S['jaw'][1]), 'Head')
        t = S['tail']; [add(f'Tail{i + 1}', (0, *t[i]), (0, *t[i + 1]), 'Hips' if i == 0 else f'Tail{i}') for i in range(len(t) - 1)]
        for s, n in ((1, 'L'), (-1, 'R')):
            m = lambda q: (q[0] * s, *q[1:]); e = S['ear']; add('Ear.' + n, m(e[0]), m(e[1]), 'Head')
            f = [m(q) for q in S['fore']]; add('Scapula.' + n, (f[0][0], f[0][1] + S['scap'][0], f[0][2] + S['scap'][1]), f[0], 'Chest'); add('UpperArm.' + n, f[0], f[1], 'Scapula.' + n); add('Forearm.' + n, f[1], f[2], 'UpperArm.' + n); add('ForeCannon.' + n, f[2], f[3], 'Forearm.' + n); add('FrontPaw.' + n, f[3], f[4], 'ForeCannon.' + n)
            g = [m(q) for q in S['hind']]; add('Thigh.' + n, g[0], g[1], 'Hips'); add('Shin.' + n, g[1], g[2], 'Thigh.' + n); add('Cannon.' + n, g[2], g[3], 'Shin.' + n); add('HindPaw.' + n, g[3], g[4], 'Cannon.' + n)
        return b
    # ---- one leg: hoof target (y, z), tilt of the cannon -> absolute turns of the four segments
    def leg(self, J, off, foot, can, paw, bend):
        """J: rest joints [(y,z)*5]; off: how the body moved the leg's top joint; foot: target of the fetlock joint; can/paw: extra turn of the last two segments."""
        top = (J[0][0] + off[0], J[0][1] + off[1]); l1, l2, l3 = [math.dist(J[i], J[i + 1]) for i in range(3)]; a3 = math.atan2(J[3][0] - J[2][0], J[3][1] - J[2][1]) + can; k = (foot[0] - l3 * math.sin(a3), foot[1] - l3 * math.cos(a3))
        d = math.dist(top, k); dm = (l1 + l2) * .998
        if d > dm: d = dm
        d = max(d, abs(l1 - l2) * 1.03); a = math.atan2(k[0] - top[0], k[1] - top[1]); c = max(-1, min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))); a1 = a + bend * math.acos(c); e = (top[0] + l1 * math.sin(a1), top[1] + l1 * math.cos(a1)); kk = (top[0] + d * math.sin(a), top[1] + d * math.cos(a)); a2 = math.atan2(kk[0] - e[0], kk[1] - e[1])
        r = [math.atan2(J[i + 1][0] - J[i][0], J[i + 1][1] - J[i][1]) for i in range(3)]; return dang(a1, r[0]), dang(a2, r[1]), can, paw
    def solve(self, base, body, feet):
        """base: {bone: (rx, ry, rz)} for spine, neck, tail...; body: (dy, dz, pitch, roll); feet: {LF: (y, z offsets of the fetlock, cannon, paw)}"""
        S = self.S; dy, dz, pit, rol = body; D = dict(base); hx = D.get('Hips', (0, 0, 0)); D['Hips'] = (pit + hx[0], hx[1], rol + hx[2]); piv = S['spine'][1]; sp = [D.get(b, (0, 0, 0))[0] for b in ('Spine', 'Chest')]
        def moved(p, chain):                          # where the body carries a rest point (side plane)
            q = p
            for bone, c in reversed(chain): a = D.get(bone, (0, 0, 0))[0]; y, z = q[0] - c[0], q[1] - c[1]; q = (c[0] + y * math.cos(a) - z * math.sin(a), c[1] + z * math.cos(a) + y * math.sin(a))
            return (q[0] + dy, q[1] + dz)
        cf = [('Hips', piv), ('Spine', piv), ('Chest', S['spine'][2])]; ch = [('Hips', piv)]
        for key, n, fr in (('LF', 'L', 1), ('RF', 'R', 1), ('LH', 'L', 0), ('RH', 'R', 0)):
            J = [(q[1], q[2]) for q in S['fore' if fr else 'hind']]; m = moved(J[0], cf if fr else ch); ft = feet.get(key, (0, 0, 0, 0)); acc = D['Hips'][0] + (sum(sp) if fr else 0)
            if ft[0] == 'dir': up, lo, c, p = [dang(math.radians(a), math.atan2(J[i + 1][0] - J[i][0], J[i + 1][1] - J[i][1])) for i, a in enumerate(ft[1])]     # segment directions given outright (0 forward, -90 down, 180 back)
            else: fy, fz, can, paw = ft; up, lo, c, p = self.leg(J, (m[0] - J[0][0], m[1] - J[0][1]), (J[3][0] + fy, J[3][1] + fz), can, paw, self.BF if fr else self.BH)
            # a turn by +a about x takes +y towards +z, which lowers the side-plane angle: the signs below
            abs_ = [-up, -lo, -c, -p]; names = ['UpperArm.', 'Forearm.', 'ForeCannon.', 'FrontPaw.'] if fr else ['Thigh.', 'Shin.', 'Cannon.', 'HindPaw.']; prev = acc
            for nm, a in zip(names, abs_): D[nm + n] = (a - prev, 0, (1 if n == 'L' else -1) * self.splay.get(nm, 0) if ft[0] == 'dir' else 0); prev = a
        return self.P(D, {'Hips': (0, dy, dz)})
    splay = {'UpperArm.': .10, 'Thigh.': .30}
    BF, BH = -1, 1                                    # elbows point back, stifles forward
    def gait(self, t, off, duty, stride, lift, h=1.0, swing=.9):
        out = {}
        for k, o in off.items():
            p = (t + o) % 1; fr = k[1] == 'F'
            if p < duty: u = p / duty; z = stride * (.5 - u); y = 0; can = (.18 if fr else .10) * (u - .5) * 2 * -1; paw = 0 if u < .75 else -(u - .75) * 2.4 
            else: u = (p - duty) / (1 - duty); z = stride * (-.5 + (u * u * (3 - 2 * u))); y = lift * math.sin(math.pi * u) ** 1.2; f = math.sin(math.pi * min(1, u * 1.15)) if u < .87 else 0; can = -(1.05 if fr else .55) * swing * f; paw = -.9 * f * swing - .6 * (1 - u) ** 3
            out[k] = (y, z, can, can + paw)
        return out

HOOF, HORN = (.10, .085, .08), (.30, .25, .20)
WALK = dict(LH=0, LF=.75, RH=.5, RF=.25); TROT = dict(LH=0, RF=0, RH=.5, LF=.5); RUN = dict(LH=0, RH=.10, LF=.48, RF=.60)

def build_quad(name, S, prims, details, paint, cell, target, blend, clips, tex=512, mats=None, matfn=None, extra={}):
    Q = Quad(name, S); skin = body(mats[0] if mats and len(mats) == 1 else S.get('mesh', 'Body'), prims, cell, target, blend, mats, matfn); paint_tex(skin, paint, tex, name=name)
    d = RPart('Detail', rough=.35); details(d, S); obs = [skin] + ([d.finish()] if d.f else []); bones = Q.bones(); bake_ao(obs, S['H'] * .45, 24, .6, lo=.45); rig = Rig(bones); rig.bind(obs); Q.P = Poser(rig); speeds = clips(Q, rig) or {}
    if S.get('mesh'): skin.name = S['mesh']
    export(f'{OUT}/{name}.glb', f'{BL}/{name}.blend', {**{m: dict(pbr=dict(roughnessFactor=.88, metallicFactor=0)) for m in (mats or ['Body'])}, 'Detail': dict(pbr=dict(roughnessFactor=.32, metallicFactor=0)), **extra}, {'dhaka_animal': dict(species=name, forward='+z', height=S['H'], speeds=speeds)}, image='JPEG', jpg=90)

def std_prims(S, R, k):
    """Rounded cones along the skeleton; R: radii per part."""
    f, h = S['fore'], S['hind']; out = []
    for J, names, r in ((f, ('UpperArm', 'Forearm', 'ForeCannon', 'FrontPaw'), R['fore']), (h, ('Thigh', 'Shin', 'Cannon', 'HindPaw'), R['hind'])):
        for i in range(4): out.append(pr(names[i] + '*', J[i], J[i + 1], r[i], r[i + 1], k * (1, .7, .5, .45)[i], (.8 if i == 0 else .9 if i == 1 else 1, 1, 1)))
    return out

def loops(Q, rig, A):
    """The clips every quadruped has. A: tuning."""
    S = Q.S; H = S['H']; s = math.sin; sp = {}
    T3 = [b for b in ('Tail1', 'Tail2', 'Tail3', 'Tail4') if b in rig.ob.data.bones]
    def tail(t, a, n=1, up=0): return {b: (up * (1 if i < 2 else .4), a * s(tau * n * t - i * .9) * (1 + .4 * i), 0) for i, b in enumerate(T3)}
    def ears(t, a=.25, nod=0): f = lambda c: a * max(0, 1 - abs(t - c) / .04); return {'Ear.L': (0, 0, -f(.3) - f(.38)), 'Ear.R': (0, 0, f(.62))}
    def idle(t):
        br = s(tau * 2 * t); lk = A.get('look', .25) * (s(tau * t) * .7 + .3 * s(tau * 2 * t)); return Q.solve({**tail(t, A.get('swish', .3), 2, A.get('tailup', 0)), **ears(t), 'Neck': (.02 * br, lk * .4, 0), 'Neck2': (0, lk * .3, 0), 'Head': (.03 * s(tau * t + 1), lk * .5, 0), 'Chest': (.006 * br, 0, 0), 'Jaw': (A.get('chew', 0) * max(0, s(tau * 6 * t)), 0, 0)}, (.004 * H * br, 0, 0, 0), {})
    rig.clip('Idle', 4, idle, step=2)
    def cyc(nm, off, dur, duty, stride, lift, bob, neck, flex=0, tl=0, lean=0, sw=.9, crouch=0):
        sp[nm] = round(stride * H / (duty * round(dur * FPS) / FPS), 2)
        def f(t):
            w = s(tau * 2 * t + .6); fx = flex * s(tau * t + A.get('fxp', 2.4)); return Q.solve({**tail(t, .16, 1, tl), 'Hips': (0, .03 * s(tau * t), 0), 'Spine': (-fx, 0, 0), 'Chest': (-fx * .6, -.02 * s(tau * t), 0), 'Neck': (neck + fx * .8 + (.05 * w if not flex else 0), 0, 0), 'Neck2': (.03 * w, 0, 0), 'Head': (-neck * .5 + fx * .6 - .03 * w, 0, 0), 'Ear.L': (0, 0, .05 * w), 'Ear.R': (0, 0, -.05 * w)}, (H * (bob * (w if not flex else s(tau * t + 1.2)) - crouch), 0, lean + fx * .7, 0 if flex else .02 * s(tau * t)), Q.gait(t, off, duty, stride * H, lift * H, sw))
        rig.clip(nm, dur, f, step=1)
    cyc('Walk', WALK, *A['walk']); 
    if 'trot' in A: cyc('Trot', TROT, *A['trot'])
    cyc('Run', RUN, *A['run'])
    return sp, tail, ears
def lie_clip(Q, rig, A, tail, ears, name='Lie', headdown=0):
    S = Q.S; H = S['H']; F, G = S['fore'], S['hind']; dy = -A['drop'] * H
    def f(t):
        br = math.sin(tau * t); fy, hy = ('dir', S['lieF']), ('dir', S['lieH']); feet = dict(LF=fy, RF=fy, LH=hy, RH=hy); n = headdown; return Q.solve({**tail(t, .05, 1, A.get('lietail', .5)), **ears(t), 'Neck': (n * .5 + .015 * br, .05 * br, 0), 'Neck2': (n * .3, 0, 0), 'Head': (-n * .25, .08 * math.sin(tau * t + 1), 0), 'Chest': (.012 * br, 0, 0), 'Jaw': (A.get('chew', 0) * max(0, math.sin(tau * 6 * t)), 0, 0)}, (dy + .004 * H * br, 0, 0, 0), feet)
    rig.clip(name, 4, f, step=2)

# ================================================================ cow: a small brown deshi zebu
def cow():
    S = dict(H=1.2, spine=[(1.03, -.70), (1.00, -.42), (.98, .02), (1.00, .42), (1.10, .66), (1.20, .84)], head=[(1.22, .88), (.95, 1.17)], jaw=[(1.10, .93), (.93, 1.12)], tail=[(1.05, -.70), (.90, -.79), (.66, -.81), (.40, -.79)], ear=[(.095, 1.215, .87), (.27, 1.15, .84)],
        fore=[(.15, .82, .40), (.155, .61, .31), (.145, .37, .345), (.145, .12, .335), (.145, .02, .385)], scap=(.22, -.06), hind=[(.13, .90, -.46), (.165, .64, -.30), (.15, .42, -.57), (.15, .13, -.53), (.15, .02, -.485)], lieF=(-118, -14, 176, 170), lieH=(-32, -163, -6, 4))
    R = dict(fore=(.125, .075, .052, .043, .050), hind=(.19, .115, .060, .044, .050))
    P = [pr('Hips', (0, .86, -.50), (0, .80, -.20), .255, .285, .1, (.84, 1, 1)), pr('Spine', (0, .80, -.20), (0, .775, .10), .285, .30, .1, (.86, 1, 1)), pr('Chest', (0, .775, .10), (0, .82, .40), .30, .255, .1, (.82, 1, 1)), pr('Hips', (0, 1.0, -.55), (0, .98, -.64), .13, .11, .12), pr('Hips', (.13, 1.045, -.44), (-.13, 1.045, -.44), .052, .052, .08),
        pr('Hips', (0, 1.04, -.5), (0, 1.03, -.1), .06, .06, .1), pr('Chest', (0, 1.06, .33), (0, 1.09, .42), .11, .10, .10, (.7, 1, 1.15)), pr('Chest', (0, .72, .44), (0, .66, .30), .15, .13, .12), pr('Neck', (0, .92, .46), (0, 1.05, .68), .19, .135, .12, (.72, 1, 1)), pr('Neck2', (0, 1.05, .68), (0, 1.17, .85), .135, .10, .08, (.8, 1, 1)),
        pr('Neck', (0, .70, .54), (0, .86, .74), .06, .045, .10, (.35, 1, 1)), pr('Neck2', (0, .86, .74), (0, 1.02, .90), .045, .035, .07, (.4, 1, 1)), pr('Head', (0, 1.195, .90), (0, 1.12, 1.00), .098, .088, .05, (.92, 1, 1)), pr('Head', (0, 1.12, 1.00), (0, .985, 1.135), .082, .064, .05), pr('Head', (0, .975, 1.145), (0, .965, 1.155), .070, .068, .03, (1.08, .85, .85)),
        pr('Jaw', (0, 1.06, .96), (0, .935, 1.10), .055, .040, .05), pr('Head', (.05, 1.18, .98), (-.05, 1.18, .98), .045, .045, .03), pr('Ear*', (.09, 1.215, .875), (.20, 1.175, .855), .026, .042, .035, (1, 1, .42)), pr('Ear*', (.20, 1.175, .855), (.275, 1.145, .84), .042, .014, .02, (1, 1, .42)),
        *[pr(f'Tail{i + 1}', (0, *S['tail'][i]), (0, *S['tail'][i + 1]), r0, r1, k) for i, (r0, r1, k) in enumerate(((.045, .026, .06), (.026, .020, .02), (.024, .030, .02)))], *std_prims(S, R, .09), pr('Thigh*', (.10, .88, -.56), (.13, .66, -.44), .15, .11, .10, (.8, 1, 1)), pr('Hips', (0, .60, -.34), (0, .57, -.24), .085, .07, .07)]
    def det(d, S):
        for s, n in ((1, 'L'), (-1, 'R')):
            d.bone = 'Head'; d.sphere((s * .078, 1.150, .990), .0275, (.045, .028, .02), 10, 7); d.sphere((s * .0985, 1.160, 1.003), .006, (.9, .9, .88), 6, 4)
            d.poly([(s * .055, 1.255, .885), (s * .115, 1.30, .885), (s * .155, 1.37, .90), (s * .150, 1.44, .925)], [.027, .023, .016, .004], HORN, 9, cols=[(.42, .36, .28), (.36, .30, .23), (.24, .2, .16), (.12, .1, .09)])
            d.sphere((s * .030, .995, 1.208), .012, (.04, .03, .03), 7, 5, (1, .8, .5))
            for J, b in ((S['fore'], 'FrontPaw.'), (S['hind'], 'HindPaw.')):
                x, y, z = J[4]; d.bone = b + n
                for q in (-1, 1): d.loft([[Vector((s * x + q * .027 + a * w, yy, z + zz)) for a, zz in ((-1, -.045 * k), (1, -.045 * k), (1.05, .015 * k), (.5, .058 * k), (-.5, .058 * k), (-1.05, .015 * k))] for yy, w, k in ((.0, .0245, 1.12), (.03, .0235, 1.02), (.062, .020, .86))], HOOF, False)
        d.bone = 'Tail3'; [d.poly([(math.cos(a) * .018, .46, -.795 + math.sin(a) * .018), (math.cos(a) * .035, .36, -.79 + math.sin(a) * .035), (math.cos(a) * .012, .20, -.785)], [.012, .016, .001], (.07, .05, .04), 4) for a in (0, 1.57, 3.14, 4.71)]
        d.bone = 'Neck'; ring = [(.112 * math.sin(tau * k / 18), 1.02 + .155 * math.cos(tau * k / 18) - .01, .645 - .075 * math.cos(tau * k / 18)) for k in range(18)]; d.poly(ring, .009, (.72, .60, .36), 5, closed=True)       # a jute rope round the neck
    def paint(P, N):
        x, y, z = P.T; n = noise(P, (30, 26, 14)); f = noise(P, (240, 60, 200), 2); base = np.array([.50, .29, .16]); c = base * (1 + .26 * (n - .5) + .20 * (f - .5))[:, None]
        dark = np.maximum.reduce([sm(.10, .0, np.abs(z - .38)) * sm(1.02, 1.14, y), sm(.74, .98, z) * sm(1.2, 1.05, y) * .55, sm(.42, .12, y) * .75, sm(.62, .40, y) * (z < -.72) * 1.0]); c = c * (1 - .62 * dark)[:, None]
        pale = np.maximum(sm(-.15, -.8, N[:, 1]) * sm(.85, .62, y) * (y > .45), sm(.22, .12, y) * sm(.10, .16, y) * .7); c += (np.array([.80, .66, .48]) - c) * (pale * .6)[:, None]
        mz = np.clip(sm(1.125, 1.165, z) * (y < 1.05) * (y > .88), 0, 1); c += (np.array([.72, .60, .50]) - c) * (sm(1.07, 1.13, z) * (y < 1.10) * .75)[:, None]; c += (np.array([.13, .095, .09]) - c) * mz[:, None]
        bony = sm(.03, .0, np.abs(((z + .42) % .085) - .042)) * sm(.32, .18, np.abs(z + .02)) * sm(.70, .78, y) * sm(.98, .88, y); return c * (1 - .10 * bony)[:, None]          # a hint of ribs
    def clips(Q, rig):
        A = dict(walk=(1.25, .66, .42, .075, .010, .10), trot=(.72, .5, .52, .10, .018, .04), run=(.56, .36, .66, .14, .035, .06, .10, .35), swish=.42, chew=.13, look=.30, drop=.395, lietail=-.25); sp, tail, ears = loops(Q, rig, A)
        def graze(t): c = max(0, math.sin(tau * 5 * t)); return Q.solve({**tail(t, .4, 2), **ears(t), 'Chest': (.16, 0, 0), 'Neck': (1.22, .10 * math.sin(tau * t), 0), 'Neck2': (.52, .06 * math.sin(tau * t + .5), 0), 'Head': (-.62 + .05 * math.sin(tau * 5 * t), 0, 0), 'Jaw': (.16 * c, 0, 0)}, (-.03, 0, .08, 0), dict(LF=(0, .10, .10, 0), RF=(0, -.05, -.05, 0)))
        rig.clip('Graze', 4, graze, step=2); lie_clip(Q, rig, A, tail, ears)
        def moo(t): k = math.sin(math.pi * min(1, t * 1.05)) ** .6 if t < .95 else 0; return Q.solve({**tail(t, .2), 'Neck': (.10 * k, 0, 0), 'Neck2': (-.16 * k, 0, 0), 'Head': (-.42 * k, 0, 0), 'Jaw': (.30 * k * (.85 + .15 * math.sin(tau * 9 * t)), 0, 0), 'Chest': (.02 * k, 0, 0)}, (0, 0, 0, 0), {})
        rig.clip('Moo', 1.8, moo, step=1); return sp
    build_quad('cow', S, P, det, paint, .0135, 3600, .085, clips, 512, ['Hide'])

# ================================================================ goat: Black Bengal
def goat():
    S = dict(H=.62, spine=[(.535, -.34), (.525, -.20), (.515, .02), (.525, .20), (.62, .315), (.715, .385)], head=[(.735, .40), (.615, .545)], jaw=[(.675, .43), (.60, .52)], tail=[(.545, -.335), (.585, -.385), (.60, -.43)], ear=[(.045, .735, .395), (.125, .70, .375)],
        fore=[(.066, .42, .185), (.070, .315, .135), (.066, .185, .155), (.066, .065, .150), (.066, .012, .172)], scap=(.10, -.03), hind=[(.062, .46, -.225), (.078, .335, -.135), (.070, .215, -.275), (.070, .07, -.255), (.070, .012, -.232)], lieF=(-118, -14, 176, 170), lieH=(-32, -163, -6, 4))
    R = dict(fore=(.062, .034, .023, .0185, .021), hind=(.090, .052, .026, .019, .021))
    P = [pr('Hips', (0, .445, -.22), (0, .42, -.08), .115, .132, .05, (.80, 1, 1)), pr('Spine', (0, .42, -.08), (0, .41, .06), .132, .136, .05, (.84, 1, 1)), pr('Chest', (0, .41, .06), (0, .43, .19), .136, .112, .05, (.78, 1, 1)), pr('Hips', (0, .505, -.26), (0, .50, -.31), .06, .05, .05), pr('Hips', (0, .535, -.24), (0, .53, .10), .024, .024, .05), pr('Chest', (0, .39, .215), (0, .37, .16), .068, .06, .05),
        pr('Neck', (0, .49, .215), (0, .60, .315), .082, .056, .05, (.74, 1, 1)), pr('Neck2', (0, .60, .315), (0, .705, .385), .056, .046, .035, (.82, 1, 1)), pr('Head', (0, .722, .41), (0, .685, .455), .047, .042, .02, (.92, 1, 1)), pr('Head', (0, .685, .455), (0, .625, .53), .038, .0265, .02), pr('Jaw', (0, .66, .435), (0, .605, .515), .026, .018, .02), pr('Head', (.024, .718, .445), (-.024, .718, .445), .021, .021, .015),
        pr('Ear*', (.042, .735, .397), (.092, .717, .385), .012, .021, .015, (1, 1, .45)), pr('Ear*', (.092, .717, .385), (.132, .694, .372), .021, .008, .01, (1, 1, .45)), pr('Tail1', (0, .545, -.335), (0, .585, -.385), .022, .018, .025), pr('Tail2', (0, .585, -.385), (0, .605, -.43), .018, .010, .01), *std_prims(S, R, .045), pr('Thigh*', (.048, .45, -.27), (.062, .345, -.21), .07, .052, .05, (.8, 1, 1)), pr('Head', (0, .60, .485), (0, .52, .487), .013, .003, .012, (.8, 1, 1))]
    def det(d, S):
        for s, n in ((1, 'L'), (-1, 'R')):
            d.bone = 'Head'; d.sphere((s * .0390, .703, .452), .0130, (.62, .44, .12), 10, 7); d.box((s * .0512 - .0012, .7005, .4460), (s * .0512 + .0012, .7055, .4590), (.02, .02, .02)); d.sphere((s * .0125, .636, .557), .0055, (.02, .02, .02), 6, 4)
            d.poly([(s * .022, .755, .41), (s * .032, .80, .395), (s * .043, .842, .365), (s * .052, .868, .325)], [.0125, .011, .0075, .0015], HORN, 8, cols=[(.30, .26, .22), (.26, .22, .19), (.2, .17, .15), (.12, .1, .09)])
            for J, b in ((S['fore'], 'FrontPaw.'), (S['hind'], 'HindPaw.')):
                x, y, z = J[4]; d.bone = b + n
                for q in (-1, 1): d.loft([[Vector((s * x + q * .0115 + a * w, yy, z + zz)) for a, zz in ((-1, -.018 * k), (1, -.018 * k), (1.05, .008 * k), (.4, .027 * k), (-.4, .027 * k), (-1.05, .008 * k))] for yy, w, k in ((.0, .0105, 1.1), (.014, .010, 1.0), (.028, .0085, .85))], (.16, .14, .12), False)
    def paint(P, N):
        x, y, z = P.T; n = noise(P, (50, 44, 24)); f = noise(P, (420, 110, 340), 2); c = np.array([.115, .098, .09]) * (1 + .5 * (n - .5) + .75 * (f - .5))[:, None]; w = np.maximum(sm(.135, .10, y) * .85, sm(.022, .010, np.abs(x)) * sm(.70, .745, y) * sm(.43, .45, z) * .9); c += (np.array([.78, .74, .68]) * (1 + .2 * (f - .5))[:, None] - c) * w[:, None]; c += (np.array([.20, .13, .12]) - c) * (sm(.535, .55, z) * .8)[:, None]; return c
    def clips(Q, rig):
        A = dict(walk=(.86, .64, .46, .085, .012, .06), trot=(.50, .48, .58, .13, .024, .0), run=(.42, .34, .80, .19, .05, .04, .14, .3), swish=.5, tailup=0, chew=.16, look=.4, drop=.425, lietail=0); sp, tail, ears = loops(Q, rig, A)
        def graze(t): c = max(0, math.sin(tau * 6 * t)); return Q.solve({**tail(t, .5, 4), **ears(t), 'Chest': (.16, 0, 0), 'Neck': (1.05, .12 * math.sin(tau * t), 0), 'Neck2': (.62, 0, 0), 'Head': (-.62 + .05 * math.sin(tau * 6 * t), 0, 0), 'Jaw': (.18 * c, 0, 0)}, (-.012, 0, .06, 0), dict(LF=(0, .055, .1, 0), RF=(0, -.03, -.05, 0)))
        rig.clip('Graze', 4, graze, step=2); lie_clip(Q, rig, A, tail, ears)
        def bleat(t): k = math.sin(math.pi * t) ** .5; return Q.solve({**tail(t, .3, 3), 'Neck': (-.10 * k, 0, 0), 'Head': (-.25 * k, 0, 0), 'Jaw': (.34 * k * (.7 + .3 * math.sin(tau * 11 * t)), 0, 0)}, (0, 0, 0, 0), {})
        rig.clip('Bleat', 1.0, bleat, step=1)
        def butt(t): k = -math.sin(math.pi * min(1, t / .45)) * .55 if t < .45 else math.sin(math.pi * (t - .45) / .55); return Q.solve({'Neck': (.75 * k, 0, 0), 'Neck2': (.3 * k, 0, 0), 'Head': (.18 * k, 0, 0)}, (0, .05 * k, .05 * k, 0), {})
        rig.clip('Butt', .8, butt, step=1); return sp
    build_quad('goat', S, P, det, paint, .0068, 3200, .04, clips, 512, ['Hide'])

# ================================================================ dog and cat share the paw build
def paws(d, S, col, w):
    for s, n in ((1, 'L'), (-1, 'R')):
        for J, b in ((S['fore'], 'FrontPaw.'), (S['hind'], 'HindPaw.')):
            x, y, z = J[4]; d.bone = b + n
            for q in (-1.05, -.35, .35, 1.05): d.poly([(s * x + q * w * .62, w * .36, z + w * (1.02 - .22 * abs(q))), (s * x + q * w * .64, w * .12, z + w * (1.42 - .22 * abs(q)))], [w * .11, w * .02], col, 4)
def dog():
    S = dict(H=.54, spine=[(.475, -.255), (.47, -.13), (.455, .04), (.475, .19), (.56, .285), (.635, .335)], head=[(.655, .345), (.60, .515)], jaw=[(.605, .375), (.575, .50)], tail=[(.485, -.255), (.545, -.335), (.635, -.365), (.71, -.325), (.735, -.255)], ear=[(.040, .695, .345), (.062, .765, .335)],
        fore=[(.062, .37, .205), (.066, .285, .125), (.060, .155, .150), (.060, .055, .150), (.060, .018, .182)], scap=(.10, -.045), hind=[(.056, .42, -.175), (.072, .295, -.085), (.064, .165, -.235), (.064, .050, -.215), (.064, .018, -.180)], lieF=(-128, -9, 0, 0), lieH=(-20, -160, -4, 2), mesh='Dog')
    R = dict(fore=(.050, .031, .0215, .018, .0205), hind=(.076, .046, .0225, .0185, .0205))
    P = [pr('Hips', (0, .425, -.17), (0, .405, -.05), .075, .078, .04, (.80, 1, 1)), pr('Spine', (0, .405, -.05), (0, .385, .07), .080, .100, .05, (.80, 1, 1)), pr('Chest', (0, .385, .07), (0, .40, .19), .108, .090, .05, (.76, 1, 1)), pr('Chest', (0, .365, .22), (0, .33, .14), .058, .062, .04), pr('Hips', (0, .47, -.15), (0, .465, .10), .024, .026, .05), pr('Hips', (0, .44, -.215), (0, .445, -.24), .052, .042, .04),
        pr('Neck', (0, .43, .20), (0, .545, .285), .076, .053, .045, (.86, 1, 1)), pr('Neck2', (0, .545, .285), (0, .635, .34), .053, .048, .03), pr('Head', (0, .652, .362), (0, .640, .395), .056, .050, .025, (1.0, .95, 1)), pr('Head', (0, .625, .42), (0, .605, .515), .034, .0235, .022, (.95, 1, 1)), pr('Head', (.024, .655, .402), (-.024, .655, .402), .020, .020, .015), pr('Head', (.034, .63, .375), (-.034, .63, .375), .028, .028, .02), pr('Jaw', (0, .60, .40), (0, .581, .500), .0225, .0135, .015),
        pr('Ear*', (.038, .695, .35), (.049, .728, .343), .021, .018, .018, (1, 1, .42)), pr('Ear*', (.049, .728, .343), (.060, .762, .345), .018, .005, .01, (1, 1, .42)), *[pr(f'Tail{i + 1}', (0, *S['tail'][i]), (0, *S['tail'][i + 1]), a, b, k) for i, (a, b, k) in enumerate(((.023, .020, .03), (.021, .021, .015), (.021, .017, .015), (.017, .006, .012)))], *std_prims(S, R, .035), pr('Thigh*', (.044, .40, -.205), (.056, .30, -.155), .056, .040, .04, (.8, 1, 1))]
    for s in ('FrontPaw*', 'HindPaw*'): J = S['fore' if s[0] == 'F' else 'hind'][4]; P.append(pr(s, (J[0], .019, J[2] - .008), (J[0], .0165, J[2] + .014), .0225, .019, .012, (1.05, .85, 1)))
    def det(d, S):
        d.bone = 'Head'; d.sphere((0, .612, .5345), .0145, (.03, .028, .028), 9, 6, (1.05, .8, .75))
        for s in (1, -1): d.sphere((s * .0330, .6525, .4165), .0125, (.20, .10, .035), 9, 7); d.sphere((s * .0385, .6530, .4240), .0066, (.012, .01, .01), 7, 5); d.sphere((s * .0412, .6568, .4290), .0021, (.95, .95, .95), 5, 4)
        paws(d, S, (.16, .14, .13), .021); d.bone = 'Jaw'; d.poly([(0, .598, .41), (0, .592, .47), (0, .589, .498)], [.010, .010, .006], (.72, .32, .34), 6)
    def paint(P, N): x, y, z = P.T; n = noise(P, (60, 50, 30)); f = noise(P, (480, 130, 380), 2); v = .92 * (1 + .16 * (n - .5) + .26 * (f - .5)); v = v * (1 - .22 * sm(.44, .50, y) * sm(.24, .16, z) * (N[:, 1] > .2)); return np.stack([v, v * .985, v * .965], 1)
    def mat(P, N):                                     # > 0: the white patches (belly, socks, muzzle, bib, tail tip)
        x, y, z = P.T; w = .012 * (noise(P, 40, 2) - .5); m = np.minimum
        belly = m(m(m(.36 + .25 * np.maximum(0, -z) - y, (z + .15) * .5), (y - .285) * .6), np.minimum((-N[:, 1] - .30) * .05, .055 - np.abs(x))); socks = .088 - y; muz = m(z - .452, .628 - y); bib = m(m(z - .195 - .35 * np.maximum(0, y - .40), .52 - y), m(y - .30, .045 - np.abs(x))); tip = m(y - .700, -z - .2); chin = m(m(z - .36, .598 - y), .2); return np.maximum.reduce([belly, socks, muz, bib, tip, chin]) + w
    def clips(Q, rig):
        A = dict(walk=(.50, .60, .78, .10, .010, .10), trot=(.375, .42, .875, .15, .026, .06), run=(.333, .30, 1.11, .20, .055, .22, .24, .5, .02), swish=.45, look=.35, drop=.485, lietail=-1.25, fxp=2.2); sp, tail, ears = loops(Q, rig, A)
        def bark(t): k = max(0, math.sin(tau * t)) ** .7; return Q.solve({**tail(t, .15, 1, -.1), 'Neck': (-.16 + .05 * k, 0, 0), 'Neck2': (-.06 * k, 0, 0), 'Head': (-.18 * k + .1, 0, 0), 'Jaw': (.55 * k, 0, 0), 'Ear.L': (-.2, 0, 0), 'Ear.R': (-.2, 0, 0)}, (-.012 * k, .012 * k, .02 * k, 0), {})
        rig.clip('Bark', .6, bark, step=1); lie_clip(Q, rig, A, tail, ears, headdown=.25)
        def sniff(t): return Q.solve({**tail(t, .4, 2), 'Chest': (.22, 0, 0), 'Neck': (1.05, .16 * math.sin(tau * t), 0), 'Neck2': (.50, .10 * math.sin(tau * t), 0), 'Head': (-.55 + .05 * math.sin(tau * 6 * t), 0, 0)}, (-.02, 0, .08, 0), dict(LF=(0, .05, .1, 0), RF=(0, -.02, -.05, 0)))
        rig.clip('Sniff', 1.6, sniff, step=1)
        def sit(t): b = math.sin(tau * t); return Q.solve({**tail(t, .35, 2, .9), **ears(t), 'Neck': (.42, .15 * b, 0), 'Neck2': (.10, 0, 0), 'Head': (.12 + .02 * b, .15 * b, 0), 'Chest': (.05 + .01 * b, 0, 0)}, (-.235, -.02, -.72, 0), dict(LF=(0, -.03, 0, 0), RF=(0, -.03, 0, 0), LH=(0, .13, 1.25, 0), RH=(0, .13, 1.25, 0)))
        rig.clip('Sit', 3, sit, step=2); return sp
    build_quad('dog', S, P, det, paint, .0060, 3400, .032, clips, 512, ['Coat', 'CoatPatch'], mat)

def cat():
    S = dict(H=.27, spine=[(.235, -.165), (.235, -.095), (.232, .01), (.238, .095), (.268, .150), (.292, .180)], head=[(.297, .186), (.285, .262)], jaw=[(.278, .205), (.268, .250)], tail=[(.240, -.168), (.250, -.235), (.285, -.290), (.340, -.310), (.385, -.285)], ear=[(.022, .325, .188), (.034, .362, .184)],
        fore=[(.031, .180, .098), (.033, .138, .062), (.030, .078, .074), (.030, .026, .076), (.030, .010, .092)], scap=(.055, -.02), hind=[(.029, .205, -.120), (.038, .145, -.070), (.034, .082, -.148), (.034, .024, -.128), (.034, .010, -.108)], lieF=(-128, -9, 0, 0), lieH=(-20, -160, -4, 2))
    R = dict(fore=(.026, .017, .0125, .0110, .0125), hind=(.041, .026, .0130, .0112, .0125))
    P = [pr('Hips', (0, .205, -.115), (0, .198, -.045), .044, .048, .02, (.86, 1, 1)), pr('Spine', (0, .198, -.045), (0, .194, .03), .049, .051, .02, (.86, 1, 1)), pr('Chest', (0, .194, .03), (0, .204, .095), .051, .044, .02, (.84, 1, 1)), pr('Chest', (0, .19, .105), (0, .175, .07), .031, .032, .02), pr('Hips', (0, .218, -.14), (0, .222, -.155), .030, .024, .02), pr('Neck', (0, .222, .10), (0, .262, .15), .038, .030, .022, (.92, 1, 1)), pr('Neck2', (0, .262, .15), (0, .288, .178), .030, .029, .015),
        pr('Head', (0, .298, .200), (0, .297, .212), .0395, .037, .012, (1.03, .95, .95)), pr('Head', (.016, .283, .228), (-.016, .283, .228), .0165, .0165, .012, (1, .9, 1)), pr('Head', (0, .288, .232), (0, .284, .246), .015, .010, .010), pr('Jaw', (0, .274, .214), (0, .270, .236), .0135, .0095, .008),
        pr('Ear*', (.021, .325, .194), (.028, .345, .189), .0135, .0105, .010, (1, 1, .42)), pr('Ear*', (.028, .345, .189), (.034, .364, .185), .0105, .002, .006, (1, 1, .42)), *[pr(f'Tail{i + 1}', (0, *S['tail'][i]), (0, *S['tail'][i + 1]), a, b, k) for i, (a, b, k) in enumerate(((.0135, .0115, .015), (.0115, .0110, .008), (.0110, .0105, .008), (.0105, .006, .008)))], *std_prims(S, R, .02), pr('Thigh*', (.024, .195, -.13), (.030, .150, -.105), .031, .023, .02, (.8, 1, 1))]
    for s in ('FrontPaw*', 'HindPaw*'): J = S['fore' if s[0] == 'F' else 'hind'][4]; P.append(pr(s, (J[0], .0115, J[2] - .004), (J[0], .0105, J[2] + .006), .0135, .0125, .007, (1.05, .85, 1)))
    def det(d, S):
        d.bone = 'Head'; d.sphere((0, .2895, .2560), .0040, (.62, .32, .30), 7, 5, (1.25, .8, .7))
        for s in (1, -1):
            d.sphere((s * .0170, .3015, .2345), .0090, (.62, .66, .16), 10, 7); d.sphere((s * .0190, .3018, .2400), .0050, (.01, .01, .01), 7, 6, (.42, 1.15, .8)); d.sphere((s * .0212, .3046, .2438), .0013, (.95, .95, .95), 5, 4)
            for k in range(3): d.poly([(s * .017, .284 - .003 * k, .243), (s * .040, .286 - .006 * k, .246), (s * .062, .281 - .010 * k, .238)], [.0006, .0005, .0002], (.9, .88, .85), 3, False)
    def paint(P, N):
        x, y, z = P.T; n = noise(P, (90, 80, 50)); f = noise(P, (900, 260, 700), 2); w = noise(P, (34, 40, 30), 2); base = np.array([.80, .47, .20]); c = base * (1 + .16 * (n - .5) + .30 * (f - .5))[:, None]
        st = np.sin(z * 165 + 3.2 * (w - .5) * 2 + .8 * np.abs(x) * 60); stripe = sm(.15, .75, st) * sm(.10, .16, y) * (z < .16); ring = sm(.0, .6, np.sin((y - z) * 150)) * (z < -.18); leg = sm(.1, .7, np.sin(y * 260)) * sm(.17, .15, y) * sm(.03, .05, y) * .7; hd = sm(.0, .6, np.sin(np.abs(x) * 420 + 1.4)) * sm(.312, .325, y) * (z > .165) * (z < .235)
        k = np.clip(np.maximum.reduce([stripe, ring, leg, hd]), 0, 1) * .8; c += (np.array([.52, .23, .07]) - c) * k[:, None]
        white = np.maximum.reduce([sm(-.2, -.75, N[:, 1]) * (y < .20) * (y > .12), sm(.026, .018, y), sm(.224, .238, z) * sm(.297, .288, y), sm(.5, .85, N[:, 2]) * (z > .08) * sm(.235, .215, y) * (y > .13)]); c += (np.array([.94, .90, .84]) * (1 + .12 * (f - .5))[:, None] - c) * white[:, None]; inner = (y > .33) * sm(.3, .7, N[:, 2]); c += (np.array([.86, .60, .52]) - c) * (inner * .8)[:, None]; return c
    def clips(Q, rig):
        A = dict(walk=(.78, .62, .66, .10, .008, .10, 0, -.1), trot=(.46, .46, .82, .14, .02, .05), run=(.40, .30, 1.25, .22, .06, .12, .30, .4, .02), swish=.28, look=.5, drop=.50, lietail=-.62, fxp=2.2); sp, tail, ears = loops(Q, rig, A)
        def sit(t): b = math.sin(tau * t); return Q.solve({**tail(t, .30, 1, .75), **ears(t, .4), 'Neck': (.50, .2 * b, 0), 'Neck2': (.12, 0, 0), 'Head': (.10 + .02 * b, .25 * b, 0), 'Chest': (.05 + .01 * b, 0, 0)}, (-.112, -.012, -.70, 0), dict(LF=(0, -.02, 0, 0), RF=(0, -.02, 0, 0), LH=(0, .062, 1.25, 0), RH=(0, .062, 1.25, 0)))
        rig.clip('Sit', 4, sit, step=2); lie_clip(Q, rig, A, tail, ears, headdown=.5)
        def arch(t): k = math.sin(math.pi * t) ** .5; return Q.solve({**tail(t, .1, 3, -.75 * k), 'Spine': (.34 * k, 0, 0), 'Chest': (.26 * k, 0, 0), 'Hips': (0, 0, 0), 'Neck': (.10 * k, 0, 0), 'Head': (-.55 * k, 0, 0), 'Jaw': (.45 * k, 0, 0), 'Ear.L': (-.9 * k, 0, 0), 'Ear.R': (-.9 * k, 0, 0)}, (.020 * k, 0, -.36 * k, 0), {})
        rig.clip('Hiss', 1.4, arch, step=1); return sp
    build_quad('cat', S, P, det, paint, .0033, 3000, .017, clips, 512, ['Coat'])

# ================================================================ house crow (Corvus splendens)
def crow():
    X = (1, 0, 0); P = [pr('Body', (0, .128, -.060), (0, .142, .0), .034, .050, .02, (.95, 1, 1)), pr('Body', (0, .142, .0), (0, .160, .045), .050, .042, .02, (.95, 1, 1)), pr('Neck', (0, .165, .050), (0, .205, .074), .036, .028, .02), pr('Head', (0, .212, .080), (0, .213, .092), .0285, .0255, .012, (.92, .97, 1)), pr('Body', (0, .120, -.075), (0, .112, -.110), .028, .014, .02, (1, .7, 1)), pr('Thigh*', (.020, .112, .0), (.024, .075, -.006), .0195, .0095, .012)]
    BK, GL = (.055, .055, .068), (.085, .088, .115)
    bones = dict(Root=dict(at=(0, 0, 0), len=.05), Body=dict(at=(0, .130, -.02), tail=(0, .155, .045), parent='Root', side=X), Neck=dict(at=(0, .165, .05), tail=(0, .205, .074), parent='Body', side=X), Head=dict(at=(0, .208, .076), tail=(0, .211, .11), parent='Neck', side=X), Jaw=dict(at=(0, .203, .100), tail=(0, .196, .150), parent='Head', side=X), Tail=dict(at=(0, .118, -.085), tail=(0, .095, -.21), parent='Body', side=X))
    W1, W2, W3, W4 = (.036, .160, .030), (.150, .168, .042), (.275, .166, .022), (.455, .160, -.045)
    for s, n in ((1, 'L'), (-1, 'R')):
        m = lambda q: (q[0] * s, *q[1:]); bones['Thigh.' + n] = dict(at=m((.020, .110, .0)), tail=m((.024, .062, -.012)), parent='Body', side=X); bones['Shin.' + n] = dict(at=m((.024, .062, -.012)), tail=m((.024, .010, .004)), parent='Thigh.' + n, side=X); bones['Foot.' + n] = dict(at=m((.024, .010, .004)), tail=m((.024, .003, .035)), parent='Shin.' + n, side=X)
        bones['Wing1.' + n] = dict(at=m(W1), tail=m(W2), parent='Body', side=(0, 1, 0)); bones['Wing2.' + n] = dict(at=m(W2), tail=m(W3), parent='Wing1.' + n, side=(0, 1, 0)); bones['Wing3.' + n] = dict(at=m(W3), tail=m(W4), parent='Wing2.' + n, side=(0, 1, 0)); bones['Fold.' + n] = dict(at=m((.034, .165, .035)), parent='Body', len=.05)
    skin = body('Body', P, .0032, 1500, .016, ['Plumage'])
    def paint(P, N):
        x, y, z = P.T; f = noise(P, (700, 500, 260), 2); n = noise(P, (120, 100, 90), 2); c = np.array(BK) * (1 + .9 * (f - .5))[:, None]; grey = sm(.150, .172, y + .35 * (z - .05)) * sm(.236, .214, y + .5 * (z - .085)) * sm(.108, .090, z) * sm(-.035, .0, z); breast = sm(.012, .05, z) * sm(.165, .145, y) * sm(.095, .115, y) * .55
        c += (np.array([.46, .44, .43]) * (1 + .5 * (f - .5) + .2 * (n - .5))[:, None] - c) * np.clip(np.maximum(grey, breast), 0, 1)[:, None]; return c + np.array([.0, .006, .022]) * np.maximum(0, N[:, 1])[:, None]
    paint_tex(skin, paint, 256, name='crow'); d = RPart('Detail', rough=.35); fw = RPart('Feathers', rough=.38)
    # beak, eyes, legs
    d.bone = 'Head'
    def beak(path, r): d.loft([[Vector(c) + Vector((math.cos(a) * w, math.sin(a) * h * (1 if up * math.sin(a) >= 0 else .15), 0)) for a in [tau * k / 8 for k in range(8)]] for c, w, h in path for up in (r,)], (.035, .035, .04))
    beak([((0, .209, .108), .0125, .0125), ((0, .210, .124), .0085, .0105), ((0, .207, .142), .0050, .0075), ((0, .199, .156), .0012, .0018)], 1); d.bone = 'Jaw'; beak([((0, .206, .108), .0110, .0070), ((0, .2055, .124), .0072, .0060), ((0, .203, .140), .0040, .0040), ((0, .1985, .150), .001, .001)], -1); d.bone = 'Head'
    for s, n in ((1, 'L'), (-1, 'R')):
        d.sphere((s * .0225, .2195, .0985), .0048, (.05, .03, .025), 8, 6); d.sphere((s * .0262, .2212, .1008), .0012, (.95, .95, .95), 5, 3)
        d.bone = 'Shin.' + n; d.poly([(s * .024, .070, -.010), (s * .024, .010, .004)], [.0042, .0032], (.06, .06, .065), 6); d.bone = 'Foot.' + n
        for a, L in ((-.42, .034), (0, .038), (.42, .034), (math.pi, .026)): e = Vector((s * .024 + math.sin(a) * L, .003, .004 + math.cos(a) * L)); d.poly([(s * .024, .008, .004), Vector((s * .024, .008, .004)).lerp(e, .6), e], [.0030, .0026, .0008], (.06, .06, .065), 5)
        d.bone = 'Head'
        # ---- the open wing: an arm, then rows of coverts and long flight feathers, skinned along the three wing bones
        def ww(x, y, z, s=s, n=n):
            x = abs(x); a, b = W2[0], W3[0]; f = lambda q, c, r=.03: max(0, min(1, (q - c) / r + .5)); k1, k2 = f(x, a), f(x, b); return {'Wing1.' + n: 1 - k1, 'Wing2.' + n: k1 * (1 - k2), 'Wing3.' + n: k1 * k2}
        arm = lambda u: (Vector(W1).lerp(Vector(W2), u / .27) if u < .27 else Vector(W2).lerp(Vector(W3), (u - .27) / .29) if u < .56 else Vector(W3).lerp(Vector((.40, .163, -.004)), (u - .56) / .44)); mi = lambda p: Vector((p.x * s, p.y, p.z)); fw.bone = ww
        def feather(o, dr, L, w, col, lift=0, two=True):
            dr = Vector(dr).normalized(); sd = dr.cross(Vector((0, 1, 0))).normalized(); prev = None
            for u, k in ((0, .55), (.35, 1), (.75, .95), (.93, .6), (1, .12)):
                c = o + dr * L * u - Vector((0, .012 * L / .15 * u * u, 0)) + Vector((0, lift, 0)); q = (mi(c - sd * w * k), mi(c + Vector((0, .0018, 0))), mi(c + sd * w * k))
                if prev:
                    for j in range(2):
                        f_ = [prev[j], prev[j + 1], q[j + 1], q[j]]; sh = 1.25 if j else .8; fw.face(f_, tuple(v * sh for v in col), True); fw.face(f_[::-1], tuple(v * .8 for v in col), True)
                prev = q
        nF = 19
        for i in range(nF):                            # secondaries near the body, fingered primaries at the tip
            u = .05 + .95 * i / (nF - 1); o = arm(u); t = max(0, (u - .52) / .48); a = lerp(0, 1.32, t ** 1.15); L = lerp(.112, .118, u) if u < .52 else lerp(.122, .178, math.sin(math.pi * (.12 + .62 * t))); w = .0135 if u < .52 else lerp(.0125, .0085, t); feather(o + Vector((0, -.001 * (i % 2), -.004)), (math.sin(a), 0, -math.cos(a)), L, w, mix(BK, GL, hsh(i)))
        for i in range(13): u = .03 + .88 * i / 12; t = max(0, (u - .52) / .48); a = lerp(0, 1.0, t); feather(arm(u) + Vector((0, .0035, .002)), (math.sin(a), 0, -math.cos(a)), .062, .0155, mix(BK, GL, .4 + .6 * hsh(i, 2)))
        for i in range(11): u = .02 + .86 * i / 10; t = max(0, (u - .52) / .48); a = lerp(0, .9, t); feather(arm(u) + Vector((0, .0065, .005)), (math.sin(a), 0, -math.cos(a)), .034, .0150, mix(BK, GL, .7 + .3 * hsh(i, 3)))
        A = [arm(u) for u in (0, .14, .27, .42, .56, .75, .95)]; fw.poly([mi(p) for p in A], [.013, .0125, .0115, .0095, .008, .006, .003], GL, 7)
        # ---- the folded wing: a teardrop shell along the flank with the primaries crossing over the tail
        fw.bone = 'Fold.' + n
        def shell(a, b): z = lerp(.048, -.098, a); h = .036 * math.sin(math.pi * min(1, .16 + .84 * a)) ** .7 * (1 - .55 * a); y = lerp(.160, .126, a) + h * math.cos(math.pi * b); xx = lerp(.034, .020, a ** 1.6) + .019 * math.sin(math.pi * b) * (1 - .6 * a) + .004; return (s * xx, y, z)
        fw.surface(shell, 9, 5, lambda a, b: mix(BK, GL, .5 + .5 * math.sin(a * 26 + b * 5)), flip=s > 0, two=True)
        for i in range(6): o = Vector((.037 - .002 * i, .150 - .0075 * i, -.030 - .006 * i)); feather(o, (-.17 - .01 * i, -.20 - .02 * i, -1), .150 - .010 * i, .0095, mix(BK, GL, hsh(i, 9)))
    # tail fan
    s = 1; mi = lambda p: p; fw.bone = 'Tail'
    def tf(i):
        a = (i - 3.5) / 3.5 * .20; o = Vector((a * .05, .116 - .0006 * abs(i - 3.5), -.080)); dr = Vector((math.sin(a), -.22, -math.cos(a))).normalized(); sd = dr.cross(Vector((0, 1, 0))).normalized(); prev = None; L = .150 - .010 * abs(i - 3.5) / 3.5
        for u, k in ((0, .6), (.4, 1), (.85, 1), (.97, .7), (1, .3)):
            c = o + dr * L * u; q = (c - sd * .0118 * k, c + Vector((0, .0015, 0)), c + sd * .0118 * k)
            if prev:
                for j in range(2): f_ = [prev[j], prev[j + 1], q[j + 1], q[j]]; fw.face(f_, mix(BK, GL, .6 * j + .3 * (i % 2)), True); fw.face(f_[::-1], BK, True)
            prev = q
    for i in range(8): tf(i)
    # flip any feather faces that came out facing down first: both sides are drawn, so nothing to do
    obs = [skin, d.finish(), fw.finish()]; obs[2]['ao'] = False; obs[2]['noblock'] = 1; bake_ao(obs, .09, 20, .5, lo=.5); rig = Rig(bones); rig.bind(obs); PZ = Poser(rig); sn = math.sin
    OPEN, SHUT = {'Fold.L': .001, 'Fold.R': .001, 'Wing1.L': 1, 'Wing1.R': 1}, {'Fold.L': 1, 'Fold.R': 1, 'Wing1.L': .001, 'Wing1.R': .001}
    def gnd(D, loc=(0, 0, 0)): return PZ(D, {'Body': loc}, SHUT)
    def wing(up, bend, hand, sweep=0, tw=0): return {**{f'Wing1.{n}': (tw, -s * sweep, s * up) for s, n in ((1, 'L'), (-1, 'R'))}, **{f'Wing2.{n}': (0, 0, s * bend) for s, n in ((1, 'L'), (-1, 'R'))}, **{f'Wing3.{n}': (tw * .5, 0, s * hand) for s, n in ((1, 'L'), (-1, 'R'))}}
    TUCK = {f'{b}.{n}': v for n in 'LR' for b, v in (('Thigh', (1.0, 0, 0)), ('Shin', (.55, 0, 0)), ('Foot', (1.1, 0, 0)))}
    def stand(D, dy, pitch):                          # legs take up the body's bob and tilt
        k = dy * 9; return {**D, 'Body': (pitch, 0, 0), **{f'Thigh.{n}': (-pitch + k, 0, 0) for n in 'LR'}, **{f'Shin.{n}': (-2 * k, 0, 0) for n in 'LR'}, **{f'Foot.{n}': (k, 0, 0) for n in 'LR'}}
    J = lambda t, c, w=.03: max(0, 1 - abs(t - c) / w)
    look = lambda t: .9 * (sm(.10, .13, t) - sm(.34, .37, t)) - 1.0 * (sm(.55, .58, t) - sm(.83, .86, t))
    rig.clip('Idle', 4, lambda t: gnd(stand({'Head': (.12 * float(look(t + .02)) ** 2, float(look(t)) * .7, .15 * float(look(t))), 'Neck': (.03 * sn(tau * 2 * t), float(look(t)) * .3, 0), 'Tail': (.06 * sn(tau * t) - .25 * J(t, .45), 0, 0)}, .001 * sn(tau * 2 * t), .02 * sn(tau * t)), (0, .001 * sn(tau * 2 * t), 0)), step=1)
    def hop(t): j = sn(math.pi * min(1, max(0, (t - .2) / .55))); c = J(t, .12, .12) + J(t, .84, .12); return gnd({**stand({'Neck': (-.1 * j, 0, 0), 'Tail': (-.2 * j + .1 * c, 0, 0)}, -.006 * c, .16 * c - .10 * j), **({f'Thigh.{n}': (.5 * j, 0, 0) for n in 'LR'} if j > .05 else {})}, (0, .045 * j - .007 * c, 0))
    rig.clip('Hop', .45, hop, step=1)
    def walk(t):
        D = {'Body': (.03, .05 * sn(tau * t), .07 * sn(tau * t)), 'Neck': (.16 * sn(tau * 2 * t), 0, 0), 'Head': (-.16 * sn(tau * 2 * t), 0, 0), 'Tail': (.04 * sn(tau * 2 * t), .06 * sn(tau * t), 0)}
        for n, o in (('L', 0), ('R', .5)): p = (t + o) % 1; a = .48 * math.cos(tau * p); f = max(0, -sn(tau * p)); D['Thigh.' + n] = (-a * .75 - .35 * f, 0, 0); D['Shin.' + n] = (.75 * f, 0, 0); D['Foot.' + n] = (a * .75 - .1 * f, 0, 0)
        return gnd(D, (0, .003 * math.cos(tau * 2 * t), 0))
    rig.clip('Walk', .55, walk, step=1)
    def peck(t): k = float(sm(0, .22, t) - sm(.72, .95, t)); q = sum(J(t, c, .05) for c in (.30, .44, .58)); return gnd({**stand({'Neck': (.62 * k + .16 * q, 0, 0), 'Head': (.50 * k + .22 * q, 0, 0), 'Jaw': (.25 * k * (1 - min(1, q)), 0, 0), 'Tail': (-.25 * k, 0, 0)}, -.004 * k, .80 * k)}, (0, -.008 * k, -.01 * k))
    rig.clip('Peck', 1.6, peck, step=1)
    def caw(t): q = sum(math.sin(math.pi * max(0, min(1, (t - c) / .2))) for c in (.08, .38, .68)); return gnd(stand({'Neck': (.28 * q - .1, 0, 0), 'Head': (-.30 * q, 0, 0), 'Jaw': (.50 * q, 0, 0), 'Tail': (-.35 * q, 0, 0)}, -.002 * q, .14 * q), (0, -.002 * q, 0))
    rig.clip('Caw', 1.5, caw, step=1)
    def fly(t, a=1): u = sn(tau * t); v = sn(tau * t - 1.0); return PZ({**TUCK, **wing(.12 + .72 * u * a, .30 * v * a - .10, .42 * sn(tau * t - 1.6) * a - .08, .05 - .12 * u, -.16 * math.cos(tau * t) * a), 'Body': (.02 + .05 * v, 0, 0), 'Neck': (.52, 0, 0), 'Head': (-.42 - .05 * v, 0, 0), 'Tail': (-.18 + .05 * u, 0, 0)}, {'Body': (0, -.016 * u, 0)}, OPEN)
    rig.clip('Fly', .42, fly, step=1)
    rig.clip('Glide', 3, lambda t: PZ({**TUCK, **wing(.17 + .02 * sn(tau * t), -.05, -.06 + .02 * sn(tau * 2 * t), .02), 'Body': (.0, 0, .10 * sn(tau * t)), 'Neck': (.50, .12 * sn(tau * t), 0), 'Head': (-.42, .1 * sn(tau * t), 0), 'Tail': (-.16, .10 * sn(tau * t), .08 * sn(tau * t))}, {'Body': (0, 0, 0)}, OPEN), step=2)
    def takeoff(t):
        if t < .22: k = float(sm(0, .22, t)); return gnd(stand({'Neck': (-.2 * k, 0, 0)}, -.012 * k, .12 * k), (0, -.012 * k, 0))
        u = (t - .22) / .78; F = fly((u * 2.0 + .25) % 1, 1.15); T_ = float(sm(0, .5, u)); D = {**{k: tuple(x * T_ for x in v) for k, v in TUCK.items()}, **wing(.12 + .85 * sn(tau * (u * 2 + .25)), .32 * sn(tau * (u * 2 + .25) - 1), .45 * sn(tau * (u * 2 + .25) - 1.6)), 'Body': (-.55 * (1 - u), 0, 0), 'Neck': (.3 + .2 * u, 0, 0), 'Head': (-.1 - .3 * u, 0, 0), 'Tail': (.3 * (1 - u) - .18 * u, 0, 0)}; return PZ(D, {'Body': (0, .30 * u ** 1.3, .16 * u * u)}, OPEN)
    rig.clip('TakeOff', .95, takeoff, step=1)
    export(f'{OUT}/crow.glb', f'{BL}/crow.blend', dict(Plumage=dict(pbr=dict(roughnessFactor=.6, metallicFactor=0)), Feathers=dict(pbr=dict(roughnessFactor=.42, metallicFactor=0)), Detail=dict(pbr=dict(roughnessFactor=.3, metallicFactor=0))), {'dhaka_animal': dict(species='crow', forward='+z', height=.24, speeds=dict(Walk=.35, Hop=.9, Fly=9, Glide=8))}, image='JPEG', jpg=90)

ALL = dict(cow=cow, goat=goat, dog=dog, cat=cat, crow=crow)
for n in (ONLY or ALL): reset(); ALL[n]()
