"""The game's own compact sedan: an original design (no maker's shape, badge or parts), right-hand drive, outside and inside, rigged.

The body is a smooth volume (side, plan and front outlines blended together). It is meshed once, then cut along drawn lines into doors,
bonnet, boot, glass and lamps; the same skin, pushed inwards, lines the cabin, so every door has thickness and every opening a jamb.
Writes, to the contracts the game already has:
  sedan.glb        Paint, Trim, Glass, Head, Tail + scene extras dhaka_sedan (models.js loadSedanGLB): parked and driven cars
  sedan_cabin.glb  Cabin, Wheel, WheelPad + extras dhaka_cabin (models.js loadCabinGLB)
  sedan_rig.glb    everything in one skinned file: doors, bonnet, boot, steering, wheels, wipers (rigged.js)
Axes: three.js, +x forward, y up, +z the right side (the driver's).
  python3 make_sedan.py OUT_DIR BLEND_DIR
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
from skimage.measure import marching_cubes
OUT, BL = sys.argv[1:3]; tau = 2 * math.pi
WHITE, BLACK, DG, CHROME, STEEL = (.97, .97, .97), (.045, .045, .05), (.16, .165, .17), (.80, .82, .84), (.46, .48, .50)
LAMP, RED, AMBER, GLASS = (.94, .95, .96), (.60, .03, .04), (.95, .48, .07), (.12, .16, .19)
BEIGE, BEIGE2, CHAR, CHAR2, CLOTH, CLOTH2, HEADL, CARPET = (.72, .66, .56), (.62, .565, .475), (.135, .135, .14), (.20, .20, .205), (.66, .61, .53), (.50, .455, .39), (.83, .80, .74), (.20, .185, .17)
WB, TRK, WR, WW = 1.30, .745, .31, .195
# ================================================================ 2D and 3D distance tools
def chaikin(P, n=2):
    P = np.array(P, float)
    for _ in range(n): Q = np.roll(P, -1, 0); P = np.stack([.75 * P + .25 * Q, .25 * P + .75 * Q], 1).reshape(-1, 2)
    return P
def poly_sdf(P, V):                                   # signed distance to a closed polygon, negative inside
    P = np.asarray(P, float); out = np.empty(len(P)); A, B_ = V, np.roll(V, -1, 0); E = B_ - A; L = (E * E).sum(1)
    for i in range(0, len(P), 40000):
        p = P[i:i + 40000, None, :]; w = p - A; t = np.clip((w * E).sum(2) / L, 0, 1); d = w - E * t[..., None]; dd = np.sqrt((d * d).sum(2).min(1))
        c1 = (A[:, 1] <= p[..., 1]) & (B_[:, 1] > p[..., 1]); c2 = (A[:, 1] > p[..., 1]) & (B_[:, 1] <= p[..., 1]); cr = E[:, 0] * w[..., 1] - E[:, 1] * w[..., 0]; wn = (c1 & (cr > 0)).sum(1) - (c2 & (cr < 0)).sum(1); out[i:i + 40000] = np.where(wn != 0, -dd, dd)
    return out
from scipy.ndimage import map_coordinates, spline_filter
class Outline:                                        # an outline's distances kept on a grid and read back smoothly (many times faster)
    def __init__(self, V, h=.008, pad=.5):
        self.lo = V.min(0) - pad; n = np.ceil((V.max(0) + pad - self.lo) / h).astype(int) + 1; self.h, self.n = h, n; X, Y = np.meshgrid(self.lo[0] + np.arange(n[0]) * h, self.lo[1] + np.arange(n[1]) * h, indexing='ij'); self.g = spline_filter(poly_sdf(np.stack([X.ravel(), Y.ravel()], 1), V).reshape(n), 3)
    def __call__(self, P): q = np.clip((np.asarray(P) - self.lo) / self.h, 0, self.n - 1.001); return map_coordinates(self.g, q.T, order=3, prefilter=False, mode='nearest')
smax = lambda a, b, k: np.maximum(a, b) + np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
smin = lambda a, b, k: np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
S01 = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
ip = lambda T, x: np.interp(x, [t[0] for t in T], [t[1] for t in T])
def rbox(P, c, h, r):                                 # rounded box
    q = np.abs(P - np.array(c)) - (np.array(h) - r); return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r
def rot(P, c, az):                                    # turn points about z through c (to tilt a shape)
    q = P - np.array(c); s, k = math.sin(-az), math.cos(-az); return np.stack([q[:, 0] * k - q[:, 1] * s, q[:, 0] * s + q[:, 1] * k, q[:, 2]], 1) + np.array(c)
def grad(f, P, e=.002):
    G = np.stack([f(P + d) - f(P - d) for d in np.eye(3) * e], 1); return G / np.maximum(np.linalg.norm(G, axis=1, keepdims=True), 1e-9)

# ================================================================ the design: outlines
HULL = Outline(chaikin([(2.00, .185), (1.62, .165), (.9, .175), (-.9, .175), (-1.72, .185), (-2.02, .235), (-2.165, .36), (-2.185, .56), (-2.150, .78), (-2.135, .985), (-2.110, 1.075), (-1.90, 1.075), (-1.62, 1.062), (-1.0, 1.005), (0, .975), (.95, .965), (1.12, .972), (1.42, .950), (1.74, .893), (1.98, .806), (2.105, .700), (2.150, .56), (2.155, .38), (2.105, .24)], 2), pad=0.5)
CABV = Outline(chaikin([(1.20, .86), (1.11, .935), (.90, 1.052), (.42, 1.322), (.24, 1.398), (.02, 1.442), (-.36, 1.466), (-.78, 1.452), (-1.02, 1.405), (-1.20, 1.318), (-1.58, 1.118), (-1.76, 1.030), (-1.86, .90), (-1.5, .80), (0, .80), (.9, .80)], 2), pad=1.2)
PLAN = Outline(chaikin([(2.155, 0), (2.150, .30), (2.115, .55), (2.02, .715), (1.84, .805), (1.50, .842), (.8, .848), (0, .850), (-.8, .850), (-1.5, .843), (-1.86, .815), (-2.05, .740), (-2.14, .58), (-2.18, .30), (-2.188, 0), (-2.188, -.3), (-2.05, -.7), (0, -.9), (2.0, -.7), (2.15, -.3)], 2), pad=0.5)
BELT = lambda x: .975 + .024 * (0 - x)
crease = lambda x: .785 - .045 * x
zh = lambda y: ip([(.80, .800), (.95, .770), (1.10, .708), (1.25, .640), (1.38, .578), (1.47, .53)], y)   # half width of the glasshouse at height y
def xcab(P):                                           # plan curve of both screens, folded into x
    z2 = (P[:, 2] / .62) ** 2; x = P[:, 0]; return x + .150 * z2 * S01(.10, .65, x) - .095 * z2 * S01(-.95, -1.35, x)
def cab_sil(P): return CABV(np.stack([xcab(P), P[:, 1]], 1))
def body(P):
    x, y, z = P[:, 0], P[:, 1], np.abs(P[:, 2]); side = HULL(P[:, :2])
    dy = y - crease(x); sh = ip([(.10, .085), (.20, .040), (.32, .012), (.46, .0), (.60, .0), (2, .0)], y) + .22 * .035 * np.logaddexp(0, dy / .035) + .50 * .03 * np.logaddexp(0, (dy - .13) / .03) - .008 * np.exp(-((dy + .055) / .085) ** 2)
    dw = np.minimum(np.hypot(x - WB, y - WR), np.hypot(x + WB, y - WR)); fl = .013 * np.exp(-((dw - .355) / .05) ** 2) * (y > .2)
    pl = PLAN(np.stack([x, z + sh - fl], 1)); k = .05 + .05 * S01(.9, 1.4, x) + .03 * S01(-1.6, -1.9, x); lower = smax(side, pl, k)
    lower += .010 * S01(.52, .56, y) * S01(1.86, 2.02, x) * S01(.70, .60, y); lower -= .014 * S01(.665, .640, y) * S01(-1.88, -2.06, x)                                  # the bumpers stands a little proud of the nose panel
    lower -= .006 * np.exp(-((z - (.36 + .10 * (1.9 - x))) / .035) ** 2) * S01(.93, 1.0, y / np.maximum(.1, ip([(1.0, .965), (1.42, .950), (1.74, .893), (1.98, .806), (2.2, .65)], x))) * (x > 1.05)      # two soft folds in the bonnet
    cab = smax(cab_sil(P), (z - zh(y)) * .93, .075); return smin(lower, cab, .035)

# ================================================================ cutting lines: fields, negative inside
ZP = lambda P: np.stack([np.abs(P[:, 2]), P[:, 1]], 1)
rear_arch = lambda P: np.hypot(P[:, 0] + WB, P[:, 1] - WR); front_arch = lambda P: np.hypot(P[:, 0] - WB, P[:, 1] - WR)
ARCH = .352
sidez = lambda P: .50 - np.abs(P[:, 2])
xf = lambda y: ip([(.2, .865), (.75, .865), (.96, .815), (1.5, .73)], y); XB = -.215; XR = -1.115
frame = lambda P: np.where(P[:, 1] > .955, cab_sil(P) + .040, -.2 - 0 * P[:, 1])
def door(P, a, b): return np.maximum.reduce([.295 - P[:, 1], a - P[:, 0], P[:, 0] - (b if not callable(b) else b(P[:, 1])), frame(P), sidez(P)])
doorF = lambda P: door(P, XB, xf)
doorR = lambda P: smax(door(P, XR, XB), .425 - rear_arch(P), .05)
def pane(P, x0, x1, r=.03): return smax(smax(cab_sil(P) + .078, BELT(P[:, 0]) + .014 - P[:, 1], r), np.maximum(x0 - P[:, 0], P[:, 0] - x1), r)
LAMPH = Outline(chaikin([(.400, .640), (.420, .690), (.60, .748), (.92, .828), (.92, .742), (.76, .655), (.56, .628)], 2), pad=0.6); GRIL = Outline(chaikin([(-.37, .632), (-.375, .700), (.375, .700), (.37, .632)], 1), pad=0.6); INTK = Outline(chaikin([(-.60, .262), (-.50, .455), (.50, .455), (.60, .262)], 1), pad=0.6)
FOGP = Outline(chaikin([(.635, .300), (.625, .445), (.745, .480), (.775, .330)], 2), pad=0.9); TAILP = Outline(chaikin([(.430, .865), (.440, .955), (.92, 1.000), (.92, .735), (.755, .735), (.720, .855)], 2), pad=0.9); RPLT = Outline(chaikin([(-.33, .775), (-.33, .940), (.33, .940), (.33, .775)], 1), pad=0.6)
FIELDS = dict(
    archF=lambda P: np.maximum(front_arch(P) - ARCH, sidez(P)), archR=lambda P: np.maximum(rear_arch(P) - ARCH, sidez(P)), doorF=doorF, doorR=doorR,
    winF=lambda P: np.maximum(pane(P, XB + .045, .80), sidez(P)), winR=lambda P: np.maximum(pane(P, XR + .030, XB - .045), sidez(P)), winQ=lambda P: np.maximum(pane(P, -2, XR - .022), sidez(P)),
    screen=lambda P: smax(smax(np.abs(P[:, 2]) - (zh(P[:, 1]) - .058), 1.000 - P[:, 1], .05), np.maximum(P[:, 1] - 1.378, .12 - P[:, 0]), .05), rear=lambda P: smax(smax(np.abs(P[:, 2]) - (zh(P[:, 1]) - .070), 1.112 - P[:, 1], .05), np.maximum(P[:, 1] - 1.375, P[:, 0] + .95), .05),
    bonnet=lambda P: smax(smax(np.abs(P[:, 2]) - (.735 - .10 * S01(1.0, 2.0, P[:, 0])), P[:, 0] + .34 * P[:, 2] ** 2 - 2.035, .05), np.maximum(1.150 - .17 * (P[:, 2] / .62) ** 2 - P[:, 0], .60 - P[:, 1]), .012),
    cowl=lambda P: np.maximum.reduce([np.abs(P[:, 2]) - .70, 1.02 - .17 * (P[:, 2] / .62) ** 2 - P[:, 0], P[:, 0] - (1.144 - .17 * (P[:, 2] / .62) ** 2), .90 - P[:, 1]]),
    boot=lambda P: smax(np.abs(P[:, 2]) - (.640 - .10 * S01(1.0, .80, P[:, 1])), np.maximum(P[:, 0] + 1.735, .715 - P[:, 1]), .05),
    lamp=lambda P: np.maximum(LAMPH(ZP(P)), 1.71 - P[:, 0]), grille=lambda P: np.maximum(GRIL(ZP(P)), 1.9 - P[:, 0]), intake=lambda P: np.maximum(INTK(ZP(P)), 1.9 - P[:, 0]), fog=lambda P: np.maximum(FOGP(ZP(P)), 1.8 - P[:, 0]),
    tail=lambda P: np.maximum(TAILP(ZP(P)), P[:, 0] + 1.905), plate=lambda P: np.maximum(RPLT(ZP(P)), P[:, 0] + 2.0),
    under=lambda P: P[:, 1] - .212, val=lambda P: np.maximum(P[:, 0] + 1.80, P[:, 1] - .345 - .05 * S01(.55, .35, np.abs(P[:, 2]))), belt=lambda P: np.maximum.reduce([np.abs(P[:, 1] - BELT(P[:, 0]) + .002) - .011, P[:, 0] - .80, XR - .30 - P[:, 0], sidez(P)]))

# ================================================================ mesh handling: verts, normals, faces with labels
def sdf_mesh(f, lo, hi, cell, target, half=False):
    lo, hi = np.array(lo, float), np.array(hi, float); ax = [np.arange(a, b + cell, cell) for a, b in zip(lo, hi)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); D = np.concatenate([f(G[i:i + 200000]) for i in range(0, len(G), 200000)]).reshape([len(a) for a in ax])
    v, F, _, _ = marching_cubes(D, 0); v = v * cell + lo; me = bpy.data.meshes.new('t'); me.from_pydata([B(p) for p in v], [], F.tolist()); ob = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    if half: bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, 1, 0), clear_outer=True, dist=1e-5); bm.to_mesh(me); bm.free()       # keep z >= 0
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, target / max(1, len(me.polygons))); m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d'); me = ob.data; me.calc_loop_triangles()
    P = np.array([T(q.co) for q in me.vertices]); F = np.array([list(t.vertices) for t in me.loop_triangles]); bpy.data.objects.remove(ob)
    if half: P[np.abs(P[:, 2]) < cell * .35, 2] = 0
    return fix(f, P, F)
def project(f, P, keepz=None):
    for _ in range(3): d = f(P); n = grad(f, P); n = n if keepz is None else np.where(keepz[:, None], n * [1, 1, 0], n); P = P - n * np.clip(d, -.02, .02)[:, None]
    return P
def fix(f, P, F):
    P = project(f, P, np.abs(P[:, 2]) < 1e-9); N = grad(f, P); fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); fl = (fn * N[F].mean(1)).sum(1) < 0; F = F.copy(); F[fl] = F[fl][:, ::-1]; return P, N, F
def split(P, N, F, g):
    """Cut the triangles along g = 0."""
    v = g(P); v = np.where(np.abs(v) < 1e-5, 1e-5, v); pos = v > 0; k = pos[F].sum(1); mixed = (k == 1) | (k == 2)
    if not mixed.any(): return P, N, F
    M = F[mixed]; E = np.unique(np.sort(np.concatenate([e[pos[e[:, 0]] != pos[e[:, 1]]] for e in (M[:, [0, 1]], M[:, [1, 2]], M[:, [2, 0]])]), axis=1), axis=0); a, b = E.T; lo, hi = np.zeros(len(E)), np.ones(len(E))
    for _ in range(9): t = (lo + hi) / 2; same = (g(P[a] + (P[b] - P[a]) * t[:, None]) > 0) == pos[a]; lo, hi = np.where(same, t, lo), np.where(same, hi, t)
    t = np.clip((lo + hi) / 2, .03, .97)[:, None]; cut = {(int(x), int(y)): len(P) + i for i, (x, y) in enumerate(E)}; P2, N2 = np.concatenate([P, P[a] + (P[b] - P[a]) * t]), np.concatenate([N, N[a] + (N[b] - N[a]) * t]); out = []; mid = lambda x, y: cut[(x, y) if x < y else (y, x)]
    for f in M:
        f = [int(x) for x in f]; q = [pos[x] for x in f]; o = next(i for i in range(3) if (q[i] if sum(q) == 1 else not q[i])); a, b, c = f[o], f[(o + 1) % 3], f[(o + 2) % 3]; ab, ac = mid(a, b), mid(a, c); out += [[a, ab, ac], [ab, b, c], [ab, c, ac]]
    return P2, N2, np.concatenate([F[~mixed], np.array(out)])
def drop_slivers(P, F): a = np.linalg.norm(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]), axis=1); return F[a > 2e-8]
def emit(part, P, N, F, rgb, bone='Body', flip=False, smooth=True):
    part.bone = bone; c = rgb if callable(rgb) else None
    for f in F:
        q = [Vector(P[i]) for i in f]; n = [Vector(N[i]) for i in f]; col = [c(P[i], N[i]) for i in f] if c else rgb
        if flip: q, n = q[::-1], [-x for x in n[::-1]]; col = col[::-1] if c else col
        part.face(q, col, smooth, None, n)
def border(F):                                        # directed boundary edges of a face set
    E = {}
    for f in F:
        for i in range(3): E[(f[i], f[(i + 1) % 3])] = 1
    return [(a, b) for a, b in E if (b, a) not in E]
def wall(part, E, P, Q, rgb, bone, out=True):         # quads between boundary edges on P and their copies on Q
    part.bone = bone
    for a, b in E:
        if abs(P[a][2]) < 1e-6 and abs(P[b][2]) < 1e-6: continue      # the middle of the car is not an edge
        q = [Vector(P[b]), Vector(P[a]), Vector(Q[a]), Vector(Q[b])]; part.face(q if out else q[::-1], rgb)
def mirror(P, N, F): return P * [1, 1, -1], N * [1, 1, -1], F[:, ::-1]

# ================================================================ body skin -> panels
def skin(target, cell, gaps):
    P, N, F = sdf_mesh(body, (-2.26, .10, -.03), (2.24, 1.55, .95), cell, target, half=True); order = ['under', 'val', 'archF', 'archR', 'doorF', 'doorR', 'winF', 'winR', 'winQ', 'screen', 'rear', 'bonnet', 'cowl', 'boot', 'lamp', 'grille', 'intake', 'fog', 'tail', 'plate', 'belt']
    FL = dict(FIELDS); lines = []
    g = .0032
    for n in order:
        if n in ('doorF', 'doorR', 'bonnet', 'boot') and gaps: P, N, F = split(P, N, F, lambda p, n=n: FL[n](p) + g); P, N, F = split(P, N, F, lambda p, n=n: FL[n](p) - g * .3)
        elif n in ('winF', 'winR', 'winQ', 'screen', 'rear'):
            if gaps or n in ('screen', 'rear'): P, N, F = split(P, N, F, lambda p, n=n: FL[n](p) - (.013 if n[:3] == 'win' else .016))
            P, N, F = split(P, N, F, FL[n])
        elif n == 'belt' and not gaps: continue
        else: P, N, F = split(P, N, F, FL[n])
    F = drop_slivers(P, F); C = P[F].mean(1); on = {n: FL[n](C) for n in FL}; lab = np.full(len(F), 'paint', object); bone = np.full(len(F), 'Body', object); nx = N[F].mean(1); up = nx[:, 1] > .25
    def put(m, l, b=None):
        lab[m] = l
        if b: bone[m] = b
    put((on['under'] < 0) | (on['val'] < 0), 'under'); inF, inR = on['doorF'] < 0, on['doorR'] < 0; put(inF, 'paint', 'DoorF'); put(inR, 'paint', 'DoorR')
    if gaps:
        for n in ('doorF', 'doorR'): put(np.abs(on[n] + g * .35) < g * .68, 'gap', 'Body')
    side = np.abs(nx[:, 2]) > .45
    for n in ('winF', 'winR', 'winQ'): put((on[n] < .013) & side & (gaps | (on[n] < 0)), 'rubber'); put((on[n] < 0) & side, 'glass')
    pil = side & (C[:, 1] > BELT(C[:, 0]) + .012) & (cab_sil(C) < -.062) & (lab == 'paint') & (C[:, 0] < .80); put(pil, 'pillar')                    # black B-pillar and dividers
    if gaps: put((on['belt'] < 0) & side & (lab != 'gap'), 'belt')
    for n in ('screen', 'rear'): put(on[n] < .016, 'frit'); put(on[n] < 0, 'glass')
    put((on['cowl'] < 0) & (lab != 'glass') & (lab != 'frit'), 'cowl'); bo = (on['bonnet'] < 0) & up; put(bo & (lab == 'paint'), 'paint', 'Bonnet'); bt = on['boot'] < 0; put(bt & (lab == 'paint'), 'paint', 'Boot')
    if gaps: put((np.abs(on['bonnet'] + g * .35) < g * .68) & up & (lab == 'paint'), 'gap', 'Body'); put((np.abs(on['boot'] + g * .35) < g * .68) & (lab == 'paint'), 'gap', 'Body')
    for n in ('lamp', 'grille', 'intake', 'fog', 'tail', 'plate'): m = on[n] < 0; keepb = n in ('plate', 'tail') ; lab[m] = n; bone[m & (~bt if keepb else True)] = 'Body'; bone[m & bt & keepb] = 'Boot'
    put((on['archF'] < 0) | (on['archR'] < 0), 'hole'); return P, N, F, lab, bone
SIDES = ((1, 'R'), (-1, 'L'))
bn = lambda b, s: b + s if b.startswith('Door') else b
dirt = lambda p, n: (lambda k: (k * .97,) * 3)(1 - .16 * max(0, (.42 - p[1]) / .22))

def exterior(paint, trim, glass, head, tail, hi):
    P0, N0, F0, lab, bone = skin(3900 if hi else 1000, .020 if hi else .024, hi); info = {}
    if hi: Q0 = P0 - N0 * thick(P0)[:, None]
    for sg, s in SIDES:
        P, N, F = (P0, N0, F0) if sg > 0 else mirror(P0, N0, F0); sel = lambda *l: np.isin(lab, l)
        for b in sorted(set(bone)):
            m = bone == b; B_ = bn(b, s); emit(paint, P, N, F[m & sel('paint')], dirt, B_)
            for l, c in (('under', DG), ('gap', (.012, .012, .012)), ('rubber', BLACK), ('pillar', (.03, .03, .033)), ('belt', (.62, .64, .66)), ('frit', (.02, .02, .022)), ('cowl', (.07, .07, .075))): emit(trim, P, N, F[m & sel(l)], c, B_)
            g = F[m & sel('glass')]
            if len(g): emit(glass, P - N * .005, N, g, GLASS, B_)
            # recesses: grille, intake, fog, plate: a dark pan behind the opening; lamps: a housing under a clear cover
            for l, dp, c in (('grille', .045, (.03, .03, .033)), ('intake', .06, (.025, .025, .028)), ('fog', .035, (.04, .04, .044)), ('plate', .012, None)):
                f = F[m & sel(l)]
                if len(f): D = P - np.array([dp if P[f[0, 0], 0] > 0 else -dp, 0, 0]); emit(paint if c is None else trim, D, N, f, WHITE if c is None else c, B_); wall(paint if c is None else trim, border(f), P, D, WHITE if c is None else (.05, .05, .055), B_, False)
            f = F[m & sel('lamp')]
            if len(f): D = P - N * .012 - np.array([.055, 0, 0]); emit(trim, D, N, f, (.11, .115, .125), B_); wall(trim, border(f), P, D, (.09, .09, .10), B_, False); emit(glass, P - N * .001, N, f, (.80, .84, .88), B_)
            f = F[m & sel('tail')]
            if len(f): emit(tail, P, N, f, lambda p, n: RED if p[1] > .735 else (.52, .03, .035), B_)
            if hi: panels(paint, trim, P, N, F, m, lab, b, B_, Q0 if sg > 0 else Q0 * [1, 1, -1], sg)
    return P0, N0, F0, lab, bone
def thick(P): return np.where(P[:, 0] > 1.05, .016, np.where(P[:, 0] < -1.73, .016, .024 + .050 * S01(.99, .90, P[:, 1])))
def panels(paint, trim, P, N, F, m, lab, b, B_, Q, sg):    # edges and backs of whatever opens
    solid = F[m & ~np.isin(lab, ('glass', 'hole', 'gap'))]; gl = F[lab == 'glass']; ge = {(int(f[i]), int(f[(i + d) % 3])) for f in gl for i in range(3) for d in (1, 2)}
    if b in ('DoorF', 'DoorR'): wall(paint, [e for e in border(solid) if (int(e[0]), int(e[1])) not in ge], P, Q, WHITE, B_, True)
    if b in ('Bonnet', 'Boot'): wall(paint, border(F[m]), P, Q, WHITE, B_, True); emit(trim, Q, N, F[m], (.62, .62, .62), B_, flip=True)

from functools import lru_cache
@lru_cache(None)
def raysurf(z, y, front=True):                        # x of the skin at (y, z), from the front or the back
    lo, hi = (0.9, 2.4) if front else (-2.4, -.9)
    for _ in range(26): mid = (lo + hi) / 2; ins = body(np.array([[mid, y, z]]))[0] < 0; (lo, hi) = ((mid, hi) if ins else (lo, mid)) if front else ((lo, mid) if ins else (mid, hi))
    return (lo + hi) / 2
@lru_cache(None)
def sidesurf(x, y):
    lo, hi = .3, 1.1
    for _ in range(26): mid = (lo + hi) / 2; (lo, hi) = (mid, hi) if body(np.array([[x, y, mid]]))[0] < 0 else (lo, mid)
    return lo
@lru_cache(None)
def topsurf(x, z):
    lo, hi = .5, 1.6
    for _ in range(26): mid = (lo + hi) / 2; (lo, hi) = (mid, hi) if body(np.array([[x, mid, z]]))[0] < 0 else (lo, mid)
    return lo

# ================================================================ outside details
def details(paint, trim, glass, head, tail, hi):
    sg_ = 10 if hi else 6
    trim.bone = paint.bone = head.bone = tail.bone = glass.bone = 'Body'
    # grille: two body-width bars; intake: slats and a mesh; plate holders
    for y, h, c in ((.688, .0075, (.66, .68, .71)), (.666, .0055, (.10, .10, .105)), (.646, .0055, (.10, .10, .105))): Z = [lerp(-.365, .365, k / 12) for k in range(13)]; trim.poly([(raysurf(z, y) - .012, y, z) for z in Z], h, c, 6 if hi else 4)
    for y in ((.300, .332, .364, .396, .428) if hi else (.330, .395)): w = ip([(.262, .57), (.455, .47)], y); Z = [lerp(-w, w, k / 10) for k in range(11)]; trim.poly([(raysurf(z, y) - .030, y, z) for z in Z], .007, (.09, .09, .095), 5 if hi else 3)
    x = raysurf(0, .54) + .004; trim.box((x - .006, .475, -.27), (x + .004, .605, .27), (.05, .05, .055), bevel=.004 if hi else 0); trim.face([(x + .0055, .482, .262), (x + .0055, .482, -.262), (x + .0055, .598, -.262), (x + .0055, .598, .262)], (.93, .93, .91))
    xr = raysurf(0, .860, False) + .010; trim.bone = 'Boot'; trim.face([(xr - .003, .793, -.262), (xr - .003, .793, .262), (xr - .003, .921, .262), (xr - .003, .921, -.262)], (.93, .93, .91)); trim.box((xr - .035, .953, -.20), (xr + .01, .973, .20), (.70, .72, .74), bevel=.006 if hi else 0)
    for s, n in SIDES:
        trim.bone = 'Body'
        # head lamps: a projector, a high beam and a row of running lights; indicator at the corner
        def at(z, y, d=.030): return Vector((raysurf(z, y) - d, y, s * z))
        for z, y, r in ((.565, .688, .036), (.675, .718, .031)):
            c = at(z, y); trim.disc(c + Vector((.002, 0, 0)), (1, 0, 0), r * 1.32, CHROME, 18 if hi else 10, .014, r); head.sphere(c - Vector((.012, 0, 0)), r, LAMP, 14 if hi else 8, 6 if hi else 4, (.75, 1, 1), rot=None)
        for k in range(7): z = .455 + k * .045; c = at(z, ip([(.455, .650), (.60, .648), (.73, .672)], z), .018); head.box(c - Vector((.004, .0045, .017)), c + Vector((.004, .0045, .017)), LAMP) if hi or k % 2 == 0 else None
        c = at(.762, .762, .020); trim.sphere(c - Vector((.02, 0, 0)), .022, AMBER, 10 if hi else 6, 6 if hi else 4, (1.3, .8, 1.1))
        c = at(.692, .385, .012); trim.disc(c, (1, 0, .0), .040, (.30, .31, .32), 16 if hi else 8, .012, .030); head.disc(c, (1, 0, 0), .030, LAMP, 14 if hi else 8, .008)
        # tail lamps: a clear reversing window and an amber indicator let into the red
        for (z, y, w, h), col in (((.60, .895, .070, .013), (.90, .90, .90)), ((.60, .928, .070, .010), AMBER)):
            q = [(z - w, y - h), (z + w, y - h), (z + w, y + h), (z - w, y + h)]; p = [Vector((raysurf(a, b_, False) - .0025, b_, s * a)) for a, b_ in q]; trim.bone = 'Boot' if z + w < .55 else 'Body'; trim.face(p if s > 0 else p[::-1], col)
        trim.bone = 'Body'; c = Vector((raysurf(.60, .425, False) - .002, .425, s * .60)); trim.box(c - Vector((.004, .018, .055)), c + Vector((.012, .018, .055)), (.62, .05, .05), bevel=.003 if hi else 0)
        # wheel-arch liners, mud flaps
        for xc in (WB, -WB):
            trim.surface(lambda a, b_, xc=xc: (xc + (ARCH + .004) * math.cos(lerp(-.30, math.pi + .30, a)), WR + (ARCH + .004) * math.sin(lerp(-.30, math.pi + .30, a)), s * lerp(sidesurf(xc + ARCH * math.cos(lerp(-.30, math.pi + .30, a)) * .98, max(.21, WR + ARCH * math.sin(lerp(-.30, math.pi + .30, a)) + .01)) - .004, .49 if xc > 0 else .585, b_)), 14 if hi else 9, 1, (.03, .03, .032), flip=s < 0, two=hi)
            trim.surface(lambda a, b_, xc=xc: (xc + ARCH * b_ * math.cos(lerp(-.30, math.pi + .30, a)), WR + ARCH * b_ * math.sin(lerp(-.30, math.pi + .30, a)), s * (.495 if xc > 0 else .588)), 14 if hi else 8, 1, (.03, .03, .032), flip=s < 0)
        # door mirrors on the front doors
        db = 'DoorF' + s_(s); paint.bone = trim.bone = db; m = Vector((.735, 1.020, s * (sidesurf(.735, 1.0) + .115))); mt = lambda p: rbox(p, (0, 0, 0), (.052, .060, .098), .045)
        if hi:
            Pm, Nm, Fm = sdf_mesh(lambda p: rbox(p * [1, 1, 1], (0, 0, 0), (.054, .062, .100), .046) + .22 * np.maximum(0, -p[:, 0] + .0) * 0, (-.08, -.09, -.13), (.08, .09, .13), .009, 420); k = Pm[Fm].mean(1)[:, 0] < -.046; emit(paint, Pm + np.array(m), Nm, Fm[~k], WHITE, db); emit(trim, Pm + np.array(m), Nm, Fm[k], (.60, .68, .73), db)
        else: paint.box(m - Vector((.045, .058, .095)), m + Vector((.05, .058, .095)), WHITE, bevel=.03, skip=('nx',)); trim.box(m - Vector((.047, .05, .085)), m - Vector((.040, -.05, -.085)), (.60, .68, .73))
        a = Vector((.755, .985, s * (sidesurf(.755, .985) - .01))); trim.poly([a, a + Vector((0, .008, s * .045)), m + Vector((.0, -.030, -s * .04))], [.024, .017, .020], BLACK, 7 if hi else 4); trim.box(m + Vector((.040, -.018, s * .02)), m + Vector((.056, -.004, s * .092)), AMBER, bevel=.004 if hi else 0)
        # door handles in body colour with a cup behind; rubber sill guard
        for d, xh in (('DoorF', -.105), ('DoorR', -.965)):
            paint.bone = trim.bone = d + s_(s); y = .858; H = [Vector((xh + t, y + .004 * math.sin(math.pi * k / 4), s * (sidesurf(xh + t, y) + (.004 if k in (0, 4) else .026)))) for k, t in enumerate((-.092, -.070, 0, .070, .092))]; paint.poly(H, [.010, .013, .0125, .013, .010], WHITE, 8 if hi else 5); trim.sphere((xh, y, s * (sidesurf(xh, y) - .004)), .030, (.25, .25, .26), 10 if hi else 6, 5 if hi else 4, (1.7, .8, .28))
            if d == 'DoorF' and s > 0 and hi: trim.disc((xh - .115, y, s * (sidesurf(xh - .115, y) + .002)), (0, 0, 1), .009, CHROME, 8, .004)
        for d, x0, x1 in (('DoorF', XB + .012, .84), ('DoorR', -.80, XB - .012)):
            paint.bone = d + s_(s); n = 6; y = .475
            for k in range(n): xa, xb = lerp(x0, x1, k / n), lerp(x0, x1, (k + 1) / n); q = [Vector((xx, yy, s * (sidesurf(xx, yy) + dd))) for xx, yy, dd in ((xa, y - .024, .001), (xb, y - .024, .001), (xb, y - .014, .010), (xa, y - .014, .010))]; q2 = [q[3], q[2]] + [Vector((xx, y + .016, s * (sidesurf(xx, y + .016) + .010))) for xx in (xb, xa)]; q3 = [q2[3], q2[2]] + [Vector((xx, y + .024, s * (sidesurf(xx, y + .024) + .001))) for xx in (xb, xa)]; [paint.face(f if s > 0 else f[::-1], WHITE) for f in (q, q2, q3)]
        trim.bone = 'Body'
        if not hi:                                     # shut lines of the doors, drawn as thin strips on the light car
            def seam(pts):
                for (xa, ya), (xb, yb) in zip(pts, pts[1:]): d = Vector((xb - xa, yb - ya, 0)).normalized() * .0032; q = [Vector((x_ - o * d.y, y_ + o * d.x, s * (sidesurf(x_ - o * d.y, y_ + o * d.x) + .0018))) for x_, y_, o in ((xa, ya, -1), (xb, yb, -1), (xb, yb, 1), (xa, ya, 1))]; n = (q[1] - q[0]).cross(q[2] - q[0]); trim.face(q if n.z * s > 0 else q[::-1], (.015, .015, .015))
            Y = [.30, .47, .62, .74, .82, .90, .985]; seam([(float(xf(y)), y) for y in Y]); seam([(XB, y) for y in Y]); seam([(x_, .30) for x_ in (.865, .5, .1, XB, -.55, -.865)]); seam([(-WB + .425 * math.cos(a), WR + .425 * math.sin(a)) for a in (-.02, .35, .70, 1.0)] + [(XR, .74), (XR, .85), (XR, .985)])
        # roof gutter strips
        X = [lerp(.20, -1.12, k / 10) for k in range(11)]; trim.poly([(xx, topsurf(xx, .515 if xx > -.95 else .50) + .001, s * (.515 if xx > -.95 else .50)) for xx in X], .0055, BLACK, 4, False)
    # wipers
    for n, z0, ln in (('WiperR', .56, .50), ('WiperL', -.04, .46)):
        def sc(z, y):                                  # a point on the windscreen
            lo, hi_ = .1, 1.3
            for _ in range(24): q = (lo + hi_) / 2; (lo, hi_) = (q, hi_) if body(np.array([[q, y, z]]))[0] < 0 else (lo, q)
            return Vector((lo, y, z))
        trim.bone = n if hi else 'Body'; o = sc(z0, .985) + Vector((.012, .006, 0)); K = 5; A = [sc(z0 - ln * k / K, 1.006 + .012 * k) + Vector((.014, .012, 0)) for k in range(K + 1)]; trim.sphere(o, .016, BLACK, 7 if hi else 5, 5 if hi else 3); trim.poly([o, A[1], A[2] + Vector((.010, .012, 0))], [.009, .007, .005], BLACK, 5 if hi else 3); trim.poly(A, .0055, BLACK, 5 if hi else 3)
    trim.bone = 'Body'; y = topsurf(-.98, 0); trim.loft([[Vector((x, yy, z)) for x, yy, z in ((-1.03, y - .004, -.022), (-.86, y + .012, -.010), (-.86, y + .012, .010), (-1.03, y - .004, .022))], [Vector((x, yy, z)) for x, yy, z in ((-1.04, y + .042, -.006), (-.99, y + .040, -.004), (-.99, y + .040, .004), (-1.04, y + .042, .006))]], BLACK, True)
    trim.poly([(-1.70, .20, -.40), (-1.92, .195, -.42), (-2.10, .222, -.42)], [.040, .024, .024], (.50, .51, .53), 10 if hi else 6); trim.disc((-2.101, .222, -.42), (-1, 0, 0), .019, (.02, .02, .02), 10, 0)
    if hi: engine_bay(trim); boot_well(trim)
s_ = lambda s: 'R' if s > 0 else 'L'
WHEELS = [('FR', WB, 1), ('FL', WB, -1), ('RR', -WB, 1), ('RL', -WB, -1)]

def quadn(part, q, col, toward):
    q = [Vector(p) for p in q]; n = (q[1] - q[0]).cross(q[2] - q[0]); part.face(q if n.dot(Vector(toward)) > 0 else q[::-1], col)
def well(part, x0, x1, z, y0, y1a, y1b, col, floorc=None):    # an open box seen from above; its rim height runs from y1a (x0) to y1b (x1)
    quadn(part, [(x0, y0, -z), (x1, y0, -z), (x1, y0, z), (x0, y0, z)], floorc or col, (0, 1, 0)); quadn(part, [(x0, y0, -z), (x0, y1a, -z), (x0, y1a, z), (x0, y0, z)], col, (1, 0, 0)); quadn(part, [(x1, y0, -z), (x1, y1b, -z), (x1, y1b, z), (x1, y0, z)], col, (-1, 0, 0))
    for s in (-1, 1): quadn(part, [(x0, y0, s * z), (x1, y0, s * z), (x1, y1b, s * z), (x0, y1a, s * z)], col, (0, 0, -s))
def engine_bay(p):
    p.bone = 'Body'; C1, C2 = (.075, .075, .08), (.30, .31, .32); well(p, 1.10, 1.985, .62, .40, .92, .735, C1, (.05, .05, .055))
    for s in (-1, 1):                                  # inner wings and strut towers
        p.box((1.12, .672, s * .50), (1.60, .80, s * .635), (.50, .50, .50), bevel=.03); p.disc((1.32, .805, s * .565), (0, 1, 0), .075, C2, 16, .018); p.disc((1.32, .818, s * .565), (0, 1, 0), .022, CHROME, 8, .012)
        [p.disc((1.32 + .055 * math.cos(a), .817, s * .565 + .055 * math.sin(a)), (0, 1, 0), .008, CHROME, 6, .012) for a in (0, 2.1, 4.2)]
    p.box((1.28, .44, -.30), (1.66, .70, .24), (.40, .41, .43), bevel=.03); p.box((1.27, .70, -.29), (1.66, .765, .20), (.10, .10, .11), bevel=.025); [p.box((1.31 + k * .085, .765, -.25), (1.345 + k * .085, .772, .16), (.17, .17, .18), bevel=.003) for k in range(4)]; p.disc((1.60, .775, -.20), (0, 1, 0), .030, (.05, .05, .05), 12, .025); p.disc((1.60, .789, -.20), (0, 1, 0), .012, YEL, 8, .004)
    p.poly([(1.62, .74, .10), (1.66, .78, .14), (1.68, .72, .20)], .007, YEL, 6)                                                                     # dipstick
    p.box((1.70, .50, .28), (1.90, .69, .50), (.09, .09, .10), bevel=.012); p.box((1.70, .69, .28), (1.90, .705, .50), (.20, .20, .21), bevel=.006); [(p.disc((1.74, .715, z), (0, 1, 0), .012, STEEL, 8, .022), p.box((1.725, .712, z - .022), (1.765, .732, z + .022), c, bevel=.005)) for z, c in ((.32, (.65, .06, .06)), (.46, (.10, .10, .10)))]        # battery
    p.box((1.36, .60, .27), (1.62, .755, .47), (.11, .11, .12), bevel=.025); p.poly([(1.62, .68, .37), (1.80, .70, .22), (1.92, .68, .10)], [.038, .035, .04], (.12, .12, .13), 10); p.poly([(1.36, .69, .34), (1.28, .72, .22), (1.27, .72, .08)], .033, (.13, .13, .14), 10)     # air box, ducts
    p.box((1.925, .42, -.42), (1.965, .67, .42), (.14, .14, .15), bevel=.006); [p.disc((1.915, .54, z), (1, 0, 0), .115, (.09, .09, .10), 18, .012, .100) for z in (-.18, .18)]; [p.box((1.908, .54 - .012, z + (-.10 if a else .0)), (1.916, .54 + .012, z + (.0 if a else .10)), (.12, .12, .13)) for z in (-.18, .18) for a in (0, 1)]; p.disc((1.945, .685, -.12), (0, 1, 0), .024, (.12, .12, .13), 12, .026)
    p.poly([(1.92, .63, -.30), (1.78, .69, -.26), (1.66, .66, -.22)], .020, (.06, .06, .065), 8)
    p.box((1.70, .52, -.52), (1.82, .69, -.40), (.80, .82, .80), bevel=.02); p.disc((1.76, .70, -.46), (0, 1, 0), .024, (.12, .25, .62), 12, .028); p.box((1.38, .62, -.46), (1.50, .75, -.36), (.85, .86, .84), bevel=.02); p.disc((1.44, .765, -.41), (0, 1, 0), .024, (.10, .10, .11), 12, .026); p.poly([(1.15, .74, -.34), (1.15, .74, -.18)], .085, (.12, .12, .13), 14)      # washer, coolant, brake servo
YEL = (.92, .76, .10)
def boot_well(p):
    p.bone = 'Body'; well(p, -2.06, -1.55, .55, .50, .74, 1.01, (.17, .165, .16), (.23, .215, .20)); p.box((-2.09, .705, -.52), (-2.05, .74, .52), (.10, .10, .105), bevel=.008)
    p.poly([(-1.80 + .06 * math.cos(a), .512, .05 + .045 * math.sin(a)) for a in [tau * k / 12 for k in range(12)]], .006, (.08, .08, .08), 5, closed=True)
    p.box((-1.95, .50, .30), (-1.72, .66, .49), (.55, .08, .07), bevel=.012); p.poly([(-1.90, .665, .40), (-1.90, .70, .40), (-1.77, .70, .40), (-1.77, .665, .40)], .007, (.1, .1, .1), 6)        # a small tool box

# ================================================================ inside
def cushion(f, lo, hi, cell, target): return sdf_mesh(f, lo, hi, cell, target)
def seat(cab, x, z, w, passenger=False):
    """A front bucket. Cushion top 0.46 at the hip point, back leaning 14 degrees."""
    a = .24; piv = (x - .205, .44, z); hw = w / 2
    def f(P):
        q = P - np.array([x, 0, z]); az = np.abs(q[:, 2]); base = rbox(q, (.045, .385, 0), (.265, .082, hw - .035), .055) - .014 * np.exp(-((az - (hw - .085)) / .05) ** 2) * (q[:, 1] > .40); bol = rbox(np.stack([q[:, 0], q[:, 1], az], 1), (.04, .405, hw - .045), (.245, .085, .050), .045)
        t = rot(P, piv, a) - np.array([x - .205, .44, z]); tz = np.abs(t[:, 2]); W = hw - .03 - .055 * S01(.30, .58, t[:, 1]); back = np.maximum(rbox(np.stack([t[:, 0], t[:, 1], tz / W * (hw - .03)], 1), (-.045, .285, 0), (.062, .315, hw - .03), .055), -9); wing = rbox(np.stack([t[:, 0], t[:, 1], tz], 1), (-.012, .27, hw - .060), (.062, .22, .046), .042); hr = rbox(t, (-.040, .715, 0), (.046, .088, .125), .042)
        return smin(smin(smin(smin(base, bol, .03), back, .05), wing, .03), hr, .012)
    P, N, F = cushion(f, (x - .56, .28, z - hw - .03), (x + .36, 1.27, z + hw + .03), .0145, 1500)
    ins = lambda P: np.maximum(np.abs(P[:, 2] - z) - (hw - .098), np.minimum(.40 - P[:, 1], 1)); P, N, F = split(P, N, F, ins); C = P[F].mean(1); n = N[F].mean(1); t = rot(C, piv, a); fr = (n[:, 1] > .35) & (C[:, 1] < .60) | (n[:, 0] > .35) & (t[:, 1] > .50) & (t[:, 1] < 1.02); i = (ins(C) < 0) & fr
    emit(cab, P, N, F[~i], lambda p, q: CLOTH2 if q[0] < -.4 or p[1] < .36 else BEIGE2, 'Body'); emit(cab, P, N, F[i], lambda p, q: mix(CLOTH, CLOTH2, .22 * (math.sin(p[2] * 230) > .3)), 'Body')
    for s in (-1, 1): cab.tube((x + .20, .30, z + s * (hw - .09)), (x - .26, .30, z + s * (hw - .09)), .012, (.12, .12, .13), 6)                    # runners
    up = rot(np.array([[x - .245, 1.045, z]]), piv, a)[0]; [cab.tube(Vector(up) + Vector((-.010, -.02, s * .045)), Vector(up) + Vector((-.022, .055, s * .045)), .006, CHROME, 6) for s in (-1, 1)]
    out = 1 if z > 0 else -1; cab.poly([(x + .16, .36, z + out * (hw + .004)), (x + .02, .365, z + out * (hw + .012)), (x - .16, .36, z + out * (hw + .004))], [.020, .026, .020], CHAR, 8); cab.box((x - .215, .44, z - out * (hw - .005) - .012), (x - .175, .50, z - out * (hw - .005) + .012), (.55, .05, .05), bevel=.004)        # recliner trim, buckle
def rear_seat(cab):
    x, hw = -1.02, .625; piv = (x - .155, .44, 0); a = .30
    def f(P):
        q = P - np.array([x, 0, 0]); az = np.abs(q[:, 2]); g = .010 * np.exp(-((az - .215) / .012) ** 2); base = rbox(q, (.055, .375, 0), (.265, .088, hw), .055) + g - .012 * np.exp(-((az - .43) / .13) ** 2) * (q[:, 1] > .4) * -1 * -1 + 0
        t = rot(P, piv, a) - np.array(piv); tz = np.abs(t[:, 2]); back = rbox(t, (-.055, .260, 0), (.070, .300, hw - .02), .055) + .010 * np.exp(-((tz - .215) / .012) ** 2); hr = np.minimum(rbox(np.stack([t[:, 0], t[:, 1], tz], 1), (-.050, .600, .42), (.045, .070, .125), .040), rbox(t, (-.050, .585, 0), (.040, .045, .110), .036)); return smin(smin(base, back, .05), hr, .012)
    P, N, F = cushion(f, (x - .56, .26, -hw - .03), (x + .36, 1.20, hw + .03), .017, 2100); ins = lambda P: np.minimum(np.abs(np.abs(P[:, 2]) - .42) - .130, np.abs(P[:, 2]) - .150); P, N, F = split(P, N, F, ins); C = P[F].mean(1); n = N[F].mean(1); t = rot(C, piv, a); fr = (n[:, 1] > .35) & (C[:, 1] < .60) | (n[:, 0] > .35) & (t[:, 1] > .50) & (t[:, 1] < .95); i = (ins(C) < 0) & fr
    emit(cab, P, N, F[~i], BEIGE2, 'Body'); emit(cab, P, N, F[i], lambda p, q: mix(CLOTH, CLOTH2, .22 * (math.sin(p[2] * 230) > .3)), 'Body')
    for z in (-.20, .20, -.24): cab.box((x - .135, .455, z - .012), (x - .10, .49, z + .012), (.55, .05, .05) if z > -.22 else (.1, .1, .1), bevel=.004)
DASHV = Outline(chaikin([(1.02, .930), (.84, .985), (.715, .975), (.672, .945), (.668, .885), (.700, .800), (.735, .690), (.790, .575), (.86, .50), (1.02, .50)], 1), pad=0.4)
def dashboard(cab):
    dz = lambda P: P[:, 2] - .37
    def f(P):
        x, y, z = P.T; bow = .055 * (z / .7) ** 2; d = smax(DASHV(np.stack([x - bow, y], 1)), np.abs(z) - ip([(.5, .735), (.95, .745), (1.1, .70)], y), .03)
        d = smin(d, rbox(P, (.745, .990, .37), (.125, .080, .185), .045), .030); stack = rbox(P, (.735, .715, 0), (.095, .235, .145), .028); d = smin(d, stack, .025)
        d = np.maximum(d, -rbox(P, (.610, .976, .37), (.082, .061, .166), .012)); d = np.maximum(d, -(rbox(P, (.60, .795, 0), (.049, .062, .105), .008)))                  # the dial pit, the screen recess
        for zc, yc, w, xx in ((-.62, .895, .058, .725), (.63, .895, .050, .725), (-.066, .893, .056, .645), (.066, .893, .056, .645)): d = np.maximum(d, -rbox(P, (xx - .035, yc, zc), (.048, .027, w), .012))
        return d
    P, N, F = sdf_mesh(f, (.56, .46, -.80), (1.06, 1.12, .80), .0115, 3300); two = lambda P: P[:, 1] - (.872 - .10 * S01(.10, .19, np.abs(P[:, 2])) * 0); stackz = lambda P: np.maximum(np.maximum(np.abs(P[:, 2]) - .128, P[:, 0] - .70), .495 - P[:, 1]); glb = lambda P: rbox(np.stack([P[:, 1] * 0, P[:, 1], P[:, 2]], 1), (0, .690, -.42), (1, .095, .215), .025); glove = lambda P: np.abs(glb(P)) - .0030; VT = ((-.62, .895, .058), (.63, .895, .050), (-.066, .893, .056), (.066, .893, .056)); vent = lambda P, v, o: np.maximum(np.maximum(np.abs(P[:, 1] - v[1]) - .027, np.abs(P[:, 2] - v[2 - 2]) - v[2]), P[:, 0] - .82) - o; pitf = lambda P: np.maximum(np.maximum(np.abs(P[:, 1] - .976) - .062, np.abs(P[:, 2] - .37) - .167), P[:, 0] - .80)
    for g in (two, stackz, lambda P: glb(P) - .003, lambda P: glb(P) + .003, pitf, *[(lambda P, v=v, o=o: vent(P, v, o)) for v in VT for o in (.006, 0)]): P, N, F = split(P, N, F, g)
    C = P[F].mean(1); n = N[F].mean(1); st = (stackz(C) < 0) & (n[:, 0] < -.3); up = two(C) > 0; gl = (glove(C) < 0) & (n[:, 0] < -.2) & (C[:, 0] < .85); front = C[:, 0] < .80; pit = (pitf(C) < 0) & front; rec = np.zeros(len(F), bool); ring = rec.copy()
    for v in VT: a = vent(C, v, 0) < 0; rec |= a & front; ring |= ~a & (vent(C, v, .006) < 0) & front & (n[:, 0] < 0)
    emit(cab, P, N, F[ring & ~rec & ~pit], (.42, .43, .45))
    emit(cab, P, N, F[(pit | rec)], (.03, .03, .032)); r = ~(pit | rec | ring); emit(cab, P, N, F[r & gl], (.10, .09, .08)); r &= ~gl; emit(cab, P, N, F[r & st], (.085, .085, .09)); r &= ~st; emit(cab, P, N, F[r & up], CHAR); emit(cab, P, N, F[r & ~up], BEIGE)
    cab.bone = 'Body'; wood = (.30, .31, .33)
    for z0, z1 in ((-.565, -.15), (.565, .15)): X = [lerp(z0, z1, k / 8) for k in range(9)]; cab.poly([(.663 + .055 * (z / .7) ** 2 + (.004 if abs(z) > .2 else 0), .868, z) for z in X], .0065, (.66, .67, .69), 6)               # a satin strip across the dash
    # vents: louvres, a thumb wheel, a satin ring
    for zc, yc, w, xx in ((-.62, .895, .058, .745), (.63, .895, .050, .745), (-.066, .893, .056, .652), (.066, .893, .056, .652)):
        for k in (-1, 0, 1): cab.box((xx - .030, yc + k * .014 - .0018, zc - w + .004), (xx - .008, yc + k * .014 + .0018, zc + w - .004), (.12, .12, .125))
        cab.box((xx - .032, yc - .010, zc - .006), (xx - .022, yc + .010, zc + .006), (.55, .56, .58), bevel=.002)
    # screen bezel (the game lights the glass), hazard switch, heater panel with three knobs, small buttons
    cab.box((.647, .736, -.098), (.652, .850, .098), (.02, .02, .022), bevel=.002); cab.face([(.6462, .744, -.088), (.6462, .744, .088), (.6462, .846, .088), (.6462, .846, -.088)][::1], (.05, .10, .16))
    for k in range(5): z = -.080 + k * .04; cab.box((.634, .708, z - .015), (.644, .722, z + .015), (.55, .05, .05) if k == 2 else (.20, .20, .21), bevel=.002)
    for z in (-.078, 0, .078): c = Vector((.640, .655, z)); cab.disc(c, (-1, 0, 0), .031, (.62, .63, .65), 18, .010, .026); cab.disc(c - Vector((.010, 0, 0)), (-1, 0, 0), .026, (.10, .10, .11), 16, .020); cab.box(c + Vector((-.0225, .004, -.0025)), c + Vector((-.0195, .024, .0025)), (.92, .92, .92))
    for k in range(4): z = -.063 + k * .042; cab.box((.634, .600, z - .016), (.645, .614, z + .016), (.20, .20, .21), bevel=.002)
    cab.box((.632, .535, -.085), (.700, .585, .085), (.03, .03, .032), bevel=.006); cab.disc((.640, .515, .0), (-1, 0, 0), .012, CHROME, 10, .008)
    cab.box((.745, .748, -.455), (.752, .762, -.385), (.62, .63, .65), bevel=.003)                                                                            # glovebox latch
    # column shroud, stalks, key, pedals
    hub = Vector((.52, .94, .37)); d = Vector((math.cos(-.4538), math.sin(-.4538), 0)); cab.poly([hub + d * .055, hub + d * .12, hub + d * .24], [.040, .050, .062], CHAR, 12)
    for s, c in ((-1, 0), (1, 0)): cab.poly([hub + d * .075 + Vector((0, .012, s * .04)), hub + d * .070 + Vector((0, .022, s * .11)), hub + d * .066 + Vector((0, .025, s * .155))], [.007, .006, .009], (.09, .09, .095), 7)
    cab.disc(hub + d * .13 + Vector((-.03, -.045, .035)), (-1, .2, .4), .014, CHROME, 10, .012)
    for z, y, w in ((.30, .455, .040), (.455, .43, .026)): cab.box((.800, y - .035, z - w), (.818, y + .035, z + w), (.07, .07, .075), bevel=.006); cab.poly([(.815, y, z), (.90, y + .10, z), (.93, y + .22, z)], .008, (.12, .12, .13), 6)
    cab.box((.79, .325, .53), (.90, .41, .63), (.09, .09, .095), bevel=.012)
def wheel(p, pad):
    """Built about the hub in the game's frame: local x is the steering axis (pointing at the dash)."""
    p.poly([(0, .178 * math.cos(tau * k / 30), .185 * math.sin(tau * k / 30)) for k in range(30)], .0155, (.07, .07, .075), 9, closed=True)
    for a, w in ((math.pi / 2, .026), (-math.pi / 2, .026), (math.pi, .034)): d = Vector((0, math.cos(a), math.sin(a))); t = Vector((0, -d.z, d.y)); p.loft([[d * r + t * w * k * e + Vector((x, 0, 0)) for e, x in ((-1, x0), (1, x0), (1, x0 + .014), (-1, x0 + .014))] for r, k, x0 in ((.045, 1.2, .018), (.11, .85, .010), (.172, .62, -.006))], (.10, .10, .105), True); [p.box(tuple(d * .105 + t * o + Vector((-.004, -.009, -.009))), tuple(d * .105 + t * o + Vector((.012, .009, .009))), (.55, .56, .58), bevel=.003) for o in (-.010, .012)] if abs(a) < 2 else None
    p.sphere((.026, 0, 0), .058, (.08, .08, .085), 14, 7, (.7, 1, 1.12)); pad.loft([[Vector((x, .052 * r * math.cos(a) * (1.05 if math.cos(a) > 0 else 1.15), .066 * r * math.sin(a))) for a in [tau * k / 18 for k in range(18)]] for x, r in ((.018, 1.0), (-.004, 1.0), (-.016, .82), (-.019, .40))], (.12, .12, .125))
def console(cab):
    cab.bone = 'Body'
    f = lambda P: smin(smin(rbox(P, (.44, .395, 0), (.27, .115, .098), .03), rbox(P, (-.05, .37, 0), (.40, .075, .095), .03), .06), rbox(P, (-.40, .455, 0), (.135, .115, .088), .030), .03); P, N, F = sdf_mesh(f, (-.58, .27, -.13), (.75, .62, .13), .013, 900); top = lambda P: .5 - P[:, 1] - .5 * (P[:, 0] < -.25) * 0
    emit(cab, P, N, F, lambda p, n: BEIGE2 if p[0] < -.26 and p[1] > .53 else CHAR2 if n[1] > .5 else CHAR); cab.box((.28, .505, -.060), (.56, .516, .060), (.05, .05, .055), bevel=.005)
    g = Vector((.42, .516, .0)); cab.box((.33, .515, -.020), (.51, .519, .020), (.60, .61, .63), bevel=.002); cab.tube(g, g + Vector((-.012, .090, 0)), .008, CHROME, 8); cab.poly([g + Vector((-.012, .075, 0)), g + Vector((-.014, .105, 0)), g + Vector((-.012, .135, 0)), g + Vector((-.010, .148, 0))], [.016, .024, .023, .010], (.07, .07, .075), 12); cab.poly([g + Vector((0, .0, 0)), g + Vector((-.004, .035, 0))], [.034, .014], (.06, .06, .065), 10)
    for x in (.17, .075): cab.disc((x, .4465, 0), (0, 1, 0), .043, (.55, .56, .58), 18, .006, .037); cab.disc((x, .4455, 0), (0, 1, 0), .037, (.02, .02, .022), 16)
    cab.box((-.24, .44, .030), (-.02, .462, .070), (.07, .07, .075), bevel=.008); cab.poly([(-.21, .455, .05), (-.08, .495, .05), (.02, .52, .05)], [.013, .014, .015], (.09, .09, .095), 9); cab.tube((.02, .52, .05), (.032, .523, .05), .008, CHROME, 8)       # handbrake
def door_cards(cab, trim):
    for s, n in SIDES:
        for d, x0, x1, xh in (('DoorF', XB, .82, .52), ('DoorR', -.93, XB, -.42)):
            cab.bone = d + n; zi = lambda x, y: s * (sidesurf(x, y) - thick(np.array([[x, y, 0]]))[0] - .002); L = x1 - x0; ax0, ax1 = x0 + .10, x1 - (.18 if d == 'DoorF' else .07); X = [lerp(ax0, ax1, k / 6) for k in range(7)]
            cab.loft([[Vector((x, y, zi(x, .68) - s * w)) for y, w in ((.625, 0), (.655, .055 * k), (.690, .066 * k), (.702, .050 * k), (.700, 0))] for x, k in zip(X, (.45, .85, 1, 1, 1, .9, .5))], lambda i, j: BEIGE2 if j < 2 else CHAR2)                   # armrest
            for q, o in ((0, 0), (1, .042)) if d == 'DoorF' and s > 0 else ((0, 0),): c = Vector((ax1 - .13 - o * 1.4, .704, zi(ax1 - .13, .68) - s * .034)); cab.box(c - Vector((.018, .003, .009)), c + Vector((.018, .006, .009)), (.35, .36, .37), bevel=.002)
            c = Vector((xh, .800, zi(xh, .80) - s * .006)); cab.sphere(c, .040, (.07, .07, .075), 12, 6, (1.35, .75, .30)); cab.poly([c + Vector((.035, .004, -s * .010)), c + Vector((-.01, .002, -s * .020)), c + Vector((-.040, 0, -s * .014))], [.006, .008, .006], CHROME, 7)            # inside handle
            c = Vector((x1 - .22 if d == 'DoorF' else x0 + .36, .435, 0)); c.z = zi(c.x, .435) - s * .006; cab.disc(c, (0, 0, -s), .080, (.10, .10, .105), 20, .012, .066); cab.disc(c, (0, 0, -s), .066, (.055, .055, .06), 18, .008)            # speaker
            P0 = [Vector((x, y, zi(x, .40) - s * w)) for x, y, w in ((x0 + (.10 if d == 'DoorF' else .50), .345, .0),)]; px0, px1 = (x0 + .10, x1 - .36) if d == 'DoorF' else (x0 + .50, x1 - .07)
            cab.loft([[Vector((x, y, zi(x, .42) - s * w)) for y, w in ((.345, 0), (.350, .035), (.440, .050), (.440, .042), (.360, .0))] for x in (px0, (px0 + px1) / 2, px1)], CHAR2)                                      # map pocket
            cab.poly([(x, .905, zi(x, .905) - s * .004) for x in [lerp(x0 + .05, x1 - .10, k / 5) for k in range(6)]], .006, (.66, .67, .69), 5)
def lining(cab, P0, N0, F0, lab, bone):
    """The skin again, pushed in and facing the cabin: headlining, pillars, door cards, sills. Edges join it to the outside."""
    Q0 = P0 - N0 * thick(P0)[:, None]; C = P0[F0].mean(1); ins = (C[:, 0] < 1.02) & ((C[:, 0] > -1.66) & (C[:, 1] > .24) | (C[:, 1] > .45)) & ~np.isin(lab, ('glass', 'hole', 'under')); gl = (lab == 'glass')
    for sg, s in SIDES:
        P, Q, N, F = (P0, Q0, N0, F0) if sg > 0 else (P0 * [1, 1, -1], Q0 * [1, 1, -1], N0 * [1, 1, -1], F0[:, ::-1])
        def col(p, n):
            y = p[1]
            if y > 1.0: return HEADL if (abs(p[2]) < zh(y) - .02 and y > 1.33) or abs(n[1]) > .7 else (.74, .70, .63)
            return CHAR if y > .915 else BEIGE if y > .60 else BEIGE2 if y > .36 else (.14, .135, .13)
        for b in ('Body', 'DoorF', 'DoorR'):
            m = ins & (bone == b); q = m & (lab == 'gap'); emit(cab, Q, N, F[m & ~q], col, bn(b, s), flip=True); emit(cab, Q, N, F[q], (.10, .10, .105), 'Body', flip=True); E = border(F[m]); g = {(b_, a_) for f in F[gl] for a_, b_ in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0]))} | {(a_, b_) for f in F[gl] for a_, b_ in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0]))}
            wall(cab, [e for e in E if e in g], P - N * .006, Q, (.06, .06, .065), bn(b, s), True)                                                        # window reveals
            if b == 'Body':                            # the jambs round the door openings
                gp = F[np.isin(bone, ('DoorF', 'DoorR'))]; gs = {(a_, b_) for f in gp for i in range(3) for a_, b_ in ((f[i], f[(i + 1) % 3]), (f[(i + 1) % 3], f[i]))}; J = [e for e in E if e in gs and .26 < P0[e[0], 1] < 1.45 and -1.4 < P0[e[0], 0] < 1.0]; wall(cab, J, P, Q, (.80, .80, .80), 'Body', True)
    cab.bone = 'Body'
def shell_rest(cab):
    # floor and tunnel, front bulkhead, sills, rear shelf, seat-back panel, wheel boxes
    quadn(cab, [(-.72, .285, -.76), (.98, .285, -.76), (.98, .285, .76), (-.72, .285, .76)], CARPET, (0, 1, 0)); quadn(cab, [(-.72, .285, -.76), (-1.32, .33, -.76), (-1.32, .33, .76), (-.72, .285, .76)], CARPET, (0, 1, 0)); quadn(cab, [(.86, .285, -.76), (1.02, .52, -.76), (1.02, .52, .76), (.86, .285, .76)], CARPET, (-1, 1, 0)); quadn(cab, [(1.02, .5, -.78), (1.02, .96, -.72), (1.02, .96, .72), (1.02, .5, .78)], (.10, .10, .105), (-1, 0, 0))
    for z, x in ((.36, .30), (-.36, .30), (.38, -.60), (-.38, -.60)): cab.box((x - (.32 if x > 0 else .13), .285, z - .20), (x + (.32 if x > 0 else .13), .296, z + .20), (.12, .115, .11), bevel=.005)        # mats
    cab.box((-1.74, .985, -.70), (-1.27, 1.000, .70), CHAR2, bevel=.005); [cab.disc((-1.50, 1.001, s * .42), (0, 1, 0), .075, (.07, .07, .075), 18, .010) for s in (-1, 1)]; cab.box((-1.58, 1.0, -.10), (-1.50, 1.03, .10), (.55, .05, .05), bevel=.008); quadn(cab, [(-1.40, .30, -.72), (-1.40, .99, -.72), (-1.40, .99, .72), (-1.40, .30, .72)], CHAR, (1, 0, 0)); quadn(cab, [(-1.41, .30, -.74), (-1.41, .99, -.74), (-1.41, .99, .74), (-1.41, .30, .74)], (.13, .125, .12), (-1, 0, 0))
    for s, n in SIDES:
        cab.bone = 'Body'
        cab.surface(lambda a, b_, s=s: (-WB + .368 * math.cos(math.pi * a), WR + .368 * math.sin(math.pi * a), s * lerp(.572, .775, b_)), 14, 1, BEIGE2, two=True); cab.surface(lambda a, b_, s=s: (-WB + .368 * b_ * math.cos(math.pi * a), WR + .368 * b_ * math.sin(math.pi * a), s * .572), 14, 1, BEIGE2, two=True); cab.box((-.95, .285, s * .70), (.88, .345, s * .775), (.13, .13, .135), bevel=.012)
        # sun visors, grab handles, belts
        c = Vector((.215, 1.352, s * .31)); cab.loft([[c + Vector((dx, dy, s * dz)) for dx, dy, dz in ((.085, -.030 - t, z), (-.075, .022 - t, z), (-.075, .034 - t, z), (.085, -.016 - t, z))] for z, t in ((-.20, 0), (.20, .012))], HEADL, True)
        for x in ((-.05, -.98) if s < 0 else (-.98,)): z = s * (zh(1.375) - .085); cab.poly([(x + .10, 1.385, z), (x + .085, 1.352, z - s * .012), (x - .085, 1.352, z - s * .012), (x - .10, 1.385, z)], .008, (.66, .62, .55), 6)
        zp = s * (sidesurf(XB, 1.20) - .034); cab.poly([(XB - .015, 1.265, zp), (XB - .015, 1.0, s * (sidesurf(XB, 1.0) - .075)), (XB - .015, .42, s * (sidesurf(XB, .5) - .10))], .0, (.1, .1, .1), 3, False) if False else None
        q = [Vector((XB - .02, 1.255, zp)), Vector((XB - .02, .42, s * .725))]; u = Vector((.022, 0, 0)); quadn(cab, [q[0] - u, q[0] + u, q[1] + u, q[1] - u], (.16, .16, .165), (0, 0, -s)); cab.box((XB - .05, 1.24, zp - .010), (XB + .01, 1.29, zp + .010), (.12, .12, .125), bevel=.006)
        quadn(cab, [(-1.30, 1.10, s * .56), (-1.26, 1.10, s * .60), (-1.21, .47, s * .60), (-1.25, .47, s * .56)], (.16, .16, .165), (1, 0, 0))
    m = Vector((.245, 1.318, 0)); cab.tube(m + Vector((.03, .055, 0)), m, .009, (.12, .12, .125), 7); cab.loft([[m + Vector((dx, .030 * math.sin(a), .118 * math.cos(a) * (1 if abs(math.cos(a)) < .9 else .97))) for a in [tau * k / 14 for k in range(14)]] for dx in (.012, -.010)], (.07, .07, .075)); cab.face([tuple(m + Vector((-.0112, .025 * math.sin(a), .110 * math.cos(a)))) for a in [tau * k / 14 for k in range(14)]], (.55, .62, .66)); cab.face([tuple(m + Vector((-.0112, .025 * math.sin(a), .110 * math.cos(a)))) for a in [tau * k / 14 for k in range(14)]][::-1], (.55, .62, .66))
    cab.box((-.34, 1.408, -.065), (-.24, 1.424, .065), (.90, .89, .84), bevel=.006); cab.box((.10, 1.375, -.06), (.17, 1.398, .06), HEADL, bevel=.006)

# ================================================================ assembly
def wheel_kit():                                      # car_wheel from the vehicle script, without running it
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'make_vehicles_rigged.py')).read(); a, b = src.index('def lathe_z'), src.index('def torus_z'); g = dict(globals(), RUBBER=(.07, .069, .067)); exec(src[a:b], g); return g['car_wheel'], g['lathe_z']
car_wheel, lathe_z = wheel_kit()
def rim(part, c, out):                                # tyre and drum from the kit; our own ten-spoke cover
    car_wheel(part, c, WR, WW, out, (.70, .72, .75), 'steel', 26); c = Vector(c); h = WW / 2
    lathe_z(part, c, [(.196, h * .98), (.188, h * 1.05), (.176, h * .92)], 26, (.72, .74, .77), out)
    for k in range(10):
        a = tau * k / 10; u = Vector((math.cos(a), math.sin(a), 0)); t = Vector((-u.y, u.x, 0)); z = Vector((0, 0, out)); S = [[u * r + t * w * e + z * (hh + dz) for e, dz in ((-1, -.012), (-.6, 0), (.6, 0), (1, -.012))] for r, w, hh in ((.040, .012, h * 1.05), (.11, .0135, h * 1.02), (.183, .020, h * .98))]
        for i in range(2):
            for j in range(3): q = [c + S[i][j], c + S[i][j + 1], c + S[i + 1][j + 1], c + S[i + 1][j]]; n = (q[1] - q[0]).cross(q[2] - q[0]); part.face(q if n.z * out > 0 else q[::-1], (.72, .74, .77), True)
    lathe_z(part, c, [(.050, h * .8), (.050, h * 1.06), (.036, h * 1.12), (0, h * 1.13)], 16, (.66, .68, .71), out)

GM = dict(alphaMode='BLEND', doubleSided=True, pbr=dict(baseColorFactor=[1, 1, 1, .42], roughnessFactor=.05, metallicFactor=0))
MATS = dict(Paint=dict(pbr=dict(roughnessFactor=.26, metallicFactor=.12)), Trim=dict(pbr=dict(roughnessFactor=.5, metallicFactor=.05)), Cabin=dict(pbr=dict(roughnessFactor=.88, metallicFactor=0)), Wheel=dict(pbr=dict(roughnessFactor=.7, metallicFactor=0)), WheelPad=dict(pbr=dict(roughnessFactor=.7, metallicFactor=0)), Glass=GM, Head=dict(pbr=dict(roughnessFactor=.1, metallicFactor=0)), Tail=dict(pbr=dict(roughnessFactor=.18, metallicFactor=0)))
def P5(): return [RPart(n) for n in ('Paint', 'Trim', 'Glass', 'Head', 'Tail')]
HUBP = Vector((.52, .94, .37)); HANG = -.4538
def cabin_parts(hiSkin):
    cab = RPart('Cabin', rough=.9); lining(cab, *hiSkin); shell_rest(cab); dashboard(cab); console(cab); seat(cab, -.16, .37, .50); seat(cab, -.16, -.37, .50); rear_seat(cab); door_cards(cab, None); return cab
head_at = [[2.05, .70, .61], [2.05, .70, -.61]]; tail_at = [[-2.10, .87, .68], [-2.10, .87, -.68]]
def extras(bounds): return dict(wheelR=WR, wheelW=WW, wheelPos=[[x, WR, s * TRK] for _, x, s in WHEELS], head=head_at, tail=tail_at, plates=[[round(raysurf(0, .54) + .012, 3), .54, 0, 1], [round(raysurf(0, .857, False) - .006, 3), .857, 0, -1]], bounds=bounds, source='Original model for this project (tools/blender/make_sedan.py)')
def bnds(obs): v = np.array([T(q.co) for o in obs for q in o.data.vertices]); return [[round(float(x), 3) for x in v.min(0)], [round(float(x), 3) for x in v.max(0)]]

def main():
    # ---- 1. the light body the game parks by the hundred and drives
    reset(); ps = P5(); exterior(*ps, False); details(*ps, False); obs = [p.finish() for p in ps]; [o.vertex_groups.clear() for o in obs]; obs[0]['ao'] = obs[2]['ao'] = obs[3]['ao'] = obs[4]['ao'] = False; bake_ao(obs, .25, 18, .5, lo=.5); print([(p.name, p.tris()) for p in ps], flush=True); export(f'{OUT}/sedan.glb', None, MATS, {'dhaka_sedan': json.dumps(extras(bnds(obs)))}, anim=False)
    # ---- 2. the full car, rigged
    reset(); ps = P5(); sk = exterior(*ps, True); details(*ps, True); cab = cabin_parts(sk); wh, pad = RPart('Cabin', rough=.9), RPart('Cabin', rough=.9); wheel(wh, pad); M = Matrix.Translation(HUBP) @ Matrix.Rotation(HANG, 4, 'Z'); trim = ps[1]
    def join(a, b, bone):
        k = len(a.v); a.bone = bone; s = a._spec(); a.v += [M @ v for v in b.v]; a.vb += [s] * len(b.v); a.f += [tuple(i + k for i in f) for f in b.f]; a.fc += b.fc; a.fs += b.fs; a.fuv += b.fuv; a.fn += b.fn
    cabR = RPart('Cabin', rough=.9); cabR.__dict__.update({k: (list(v) if isinstance(v, list) else v) for k, v in cab.__dict__.items()}); join(cabR, wh, 'SteeringWheel'); join(cabR, pad, 'SteeringWheel')
    bones = dict(Root=dict(at=(0, 0, 0)), Body=dict(at=(0, .35, 0), parent='Root', len=.5)); ax = Vector((math.cos(HANG), math.sin(HANG), 0)); bones['SteeringWheel'] = dict(at=HUBP, tail=HUBP + ax * .1, parent='Body')
    for s, n in SIDES: bones['DoorF' + n] = dict(at=(.845, .6, s * (sidesurf(.845, .7) - .035)), parent='Body'); bones['DoorR' + n] = dict(at=(XB - .025, .6, s * (sidesurf(XB, .7) - .035)), parent='Body')
    bones['Bonnet'] = dict(at=(1.10, .955, 0), parent='Body'); bones['Boot'] = dict(at=(-1.73, 1.062, 0), parent='Body')
    for n, z in (('WiperR', .56), ('WiperL', -.04)): q = Vector((1.115 - .15 * (z / .62) ** 2, .985, z)); bones[n] = dict(at=q, tail=q + Vector((.50, .87, 0)) * .1, parent='Body', side=(0, 0, 1))
    wheels = {}
    for n, x, s in WHEELS: c = (x, WR, s * TRK); bones['Hub_' + n] = dict(at=c, parent='Root', len=.1); bones['Wheel_' + n] = dict(at=c, parent='Hub_' + n); trim.bone = 'Wheel_' + n; rim(trim, c, s); wheels['Wheel_' + n] = WR
    obs = [p.finish() for p in ps] + [cabR.finish()]; [obs[i].__setitem__('ao', False) for i in (0, 2, 3, 4)]; [obs[2].__setitem__('noblock', 1)]; bake_ao(obs, .30, 24, .62, lo=.38)
    rig = Rig(bones); rig.bind(obs); D = dict(DoorFL=-1.12, DoorFR=1.12, DoorRL=-1.05, DoorRR=1.05); ease = lambda t: t * t * (3 - 2 * t); sn = math.sin
    spin = lambda t: {b: dict(r=(0, 0, -tau * 2 * t)) for b in wheels}; body_ = lambda t, a: dict(l=(0, a * sn(tau * 2 * t) + a * .5 * sn(tau * 5 * t), 0), r=(.004 * sn(tau * 3 * t), 0, .004 * sn(tau * 2 * t + 1)))
    rig.clip('Drive', 1.0, lambda t: {**spin(t), 'Body': body_(t, .005)}, step=1); st = lambda t: .5 * sn(tau * t); rig.clip('Steer', 3.0, lambda t: {'Hub_FL': dict(r=(0, st(t), 0)), 'Hub_FR': dict(r=(0, st(t), 0)), 'SteeringWheel': dict(r=(0, st(t) * 5, 0)), 'Body': dict(r=(st(t) * .06, 0, 0))}, step=3)
    rig.clip('EngineIdle', 1.0, lambda t: {'Body': dict(l=(0, .0014 * sn(tau * 12 * t), 0), r=(.0018 * sn(tau * 8 * t), 0, 0))}, step=1)
    for n, a in D.items(): rig.clip(n + '_Open', .8, lambda t, n=n, a=a: {n: dict(r=(0, a * ease(t), 0))})
    rig.clip('Doors_Open', .8, lambda t: {n: dict(r=(0, a * ease(t), 0)) for n, a in D.items()}); rig.clip('Bonnet_Open', 1.0, lambda t: {'Bonnet': dict(r=(0, 0, .95 * ease(t)))}); rig.clip('Boot_Open', .9, lambda t: {'Boot': dict(r=(0, 0, -1.30 * ease(t)))})
    wp = lambda t: 1.55 * (.5 - .5 * math.cos(tau * t)); rig.clip('Wipers', 1.2, lambda t: dict(WiperL=dict(r=(0, wp(t), 0)), WiperR=dict(r=(0, wp(t), 0))), step=1)
    e = extras(bnds(obs)); export(f'{OUT}/sedan_rig.glb', f'{BL}/sedan.blend', MATS, {'dhaka_rig': dict(kind='sedan', forward='+x', wheels=[dict(bone=b, r=WR, axis='z', front=b[6] == 'F') for b in wheels], steer=dict(bones=['Hub_FL', 'Hub_FR'], axis='y', max=.55, wheel='SteeringWheel', wheelRatio=5),
        parts={**{n: dict(axis='y', open=a) for n, a in D.items()}, 'Bonnet': dict(axis='z', open=.95), 'Boot': dict(axis='z', open=-1.30)}, wipers=['WiperL', 'WiperR'], body='Body', head=e['head'], tail=e['tail'], plates=e['plates'], seats=[[-.2, -.04, .37], [-.2, -.04, -.37], [-1.02, -.04, .45], [-1.02, -.04, 0], [-1.02, -.04, -.45]], eye=[-.19, 1.2, .37])})
    # ---- 3. the cabin on its own (for the driven car): wheel and horn pad as separate nodes at the hub
    reset(); o = cab.finish(); o['ao'] = True; w, p2 = wh, pad; w.name, w.mat, p2.name, p2.mat = 'Wheel', 'Wheel', 'WheelPad', 'WheelPad'; w.bone = p2.bone = None; ow, op = w.finish(), p2.finish(); bake_ao([o], .30, 24, .62, lo=.38, floor=False)
    for q in (ow, op): q.location = B(HUBP); q.rotation_mode = 'QUATERNION'; q.rotation_quaternion = Quaternion((0, -1, 0), HANG)
    [q.vertex_groups.clear() for q in (o, ow, op)]; export(f'{OUT}/sedan_cabin.glb', None, MATS, {'dhaka_cabin': json.dumps(dict(gauge=[.31, .104, .688, .976, .37], screen=[.172, .098, .6458, .795, 0]))}, anim=False)
main()
