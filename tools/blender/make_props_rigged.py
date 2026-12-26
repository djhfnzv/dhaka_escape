"""Rigged street props for Dhaka: the things that move. Axes: x along the width, y up, +z towards the street. Base at y = 0.
  python3 make_props_rigged.py OUT_DIR BLEND_DIR [name ...]
"""
import sys, os, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _rigkit import *
OUT, BL = sys.argv[1:3]; ONLY = sys.argv[3:]; tau = 2 * math.pi; TMP = tempfile.mkdtemp(); sn = math.sin
STEEL, DG, BLACK, WHITE, RED, GREEN, YELLOW, RUST, CONC, BAMBOO = (.50, .52, .54), (.22, .23, .24), (.05, .05, .055), (.93, .92, .89), (.76, .09, .10), (.05, .38, .24), (.93, .74, .12), (.42, .22, .12), (.62, .60, .56), (.70, .56, .32)
ease = lambda t: t * t * (3 - 2 * t)
def out(name, parts, bones, clips, ex, ao=(.6, .65), mats={}, tex=()):
    obs = [p.finish() for p in parts if p.f]
    for m, f, a in tex: set_texture(m, f, a)
    bake_ao(obs, ao[0], 24, ao[1]); rig = Rig(bones); rig.bind(obs); clips(rig)
    export(f'{OUT}/{name}_rig.glb', f'{BL}/{name}.blend', {'Prop': dict(pbr=dict(roughnessFactor=.7, metallicFactor=0)), 'Paint': dict(pbr=dict(roughnessFactor=.5, metallicFactor=.1)), 'Cloth': dict(doubleSided=True, pbr=dict(roughnessFactor=.9, metallicFactor=0)), **mats}, {'dhaka_prop': dict(name=name, **ex)})
def chain(names, at):                                 # smooth weights along a chain of bones: at(x, y, z) -> 0..n
    n = len(names)
    def w(x, y, z): k = max(0, min(n - .001, at(x, y, z))); i = int(k); f = k - i; return {names[i]: .5 + f, names[i - 1]: .5 - f} if f < .5 and i > 0 else {names[i]: 1.5 - f, names[i + 1]: f - .5} if f > .5 and i < n - 1 else {names[i]: 1}
    return w

# ================================================================ washing on a rooftop line
def laundry():
    p, c = RPart('Prop'), RPart('Cloth', ao=True); L = 4.4; TOP = 2.05; b = dict(Root=dict(at=(0, 0, 0)), Rope=dict(at=(0, TOP, 0), parent='Root')); p.bone = 'Root'
    for s in (-1, 1):
        x = s * L / 2; P = [(x + s * .03 * k, y, .012 * sn(k * 2)) for k, y in enumerate((0, .55, 1.1, 1.65, 2.2))]; p.poly(P, [.034, .031, .029, .027, .024], BAMBOO, 8, cols=[mix(BAMBOO, (.5, .38, .2), .3 * (k % 2)) for k in range(5)])
        for k in range(1, 4): p.disc(P[k], (0, 1, 0), .037, (.55, .42, .22), 8, .014)
        p.box((x - .17, 0, -.17), (x + .17, .16, .17), CONC, bevel=.02); p.tube((x, TOP, 0), (x + s * .62, .05, 0), .004, (.75, .72, .62), 4)
    sag = lambda x: TOP - .13 * (1 - (2 * x / L) ** 2); rw = lambda x, y, z: (lambda k: {'Rope': k, 'Root': 1 - k})(1 - abs(2 * x / L) ** 2.2)
    p.bone = rw; p.poly([(lerp(-L / 2, L / 2, k / 22), sag(lerp(-L / 2, L / 2, k / 22)), 0) for k in range(23)], .0055, (.80, .76, .64), 5)
    chk = lambda a, b_, n, m: (int(a * n) + int(b_ * m)) % 2
    lungi = lambda s, t: mix((.12, .22, .48), (.72, .76, .84), .75 if (int(s * 14) % 7 == 3 or int(t * 14) % 7 == 3) else .22 if chk(s, t, 14, 14) else 0)
    gamcha = lambda s, t: (.96, .84, .30) if (s < .1 or s > .9) and int(s * 20) % 2 else mix(RED, (.96, .90, .84), .8 if int(s * 10) % 5 == 2 or int(t * 12) % 6 == 3 else .0 if chk(s, t, 10, 12) else .16)
    saree = lambda s, t: (.90, .68, .20) if t > .93 or (s > .80 and int(t * 18) % 3 == 1) else (.60, .06, .22) if s > .78 else (.05, .48, .46)
    items = [('Lungi', -1.62, .95, 1.10, lungi, 0), ('Shirt', -.62, .62, .74, lambda s, t: (.92, .93, .95) if int(s * 16) % 4 else (.62, .72, .86), 1), ('Saree', .52, 1.35, 1.22, saree, 0), ('Gamcha', 1.55, .52, .98, gamcha, 0)]
    for n, x0, w, h, col, kind in items:
        B1, B2, B3 = [f'{n}{i}' for i in (1, 2, 3)]; b[B1] = dict(at=(x0, sag(x0), 0), parent='Rope'); b[B2] = dict(at=(x0, sag(x0) - h * .36, 0), parent=B1); b[B3] = dict(at=(x0, sag(x0) - h * .70, 0), parent=B2); y0 = sag(x0)
        c.bone = chain([B1, B2, B3], lambda x, y, z, y0=y0, h=h: (y0 - y) / h * 3); nx, ny = (max(12, int(w * 13)), 12); fold = lambda s, t, n=n: .030 * sn(s * 21 + hsh(len(n)) * 6) * (.35 + .65 * t) + .018 * sn(s * 9 + t * 3)
        if kind == 0: c.surface(lambda s, t, x0=x0, w=w, h=h: (x0 - w / 2 + w * s, sag(x0 - w / 2 + w * s) - h * t - .02 * sn(s * 6) * t, fold(s, t)), nx, ny, col, flip=True)
        else:                                          # a shirt hung by its hem, sleeves down
            c.surface(lambda s, t, x0=x0, w=w, h=h: (x0 - w / 2 * (1 - .04 * t) + w * (1 - .04 * t) * s, sag(x0 - w / 2 + w * s) - h * t, fold(s, t)), nx, ny, col, flip=True)
            for sd in (-1, 1): c.surface(lambda s, t, sd=sd, x0=x0, w=w, h=h, y0=y0: (x0 + sd * (w / 2 * .96 - .02 + .13 * s), y0 - h * .72 - .36 * t + .20 * s * (1 - t) - .06 * s, .025 * sn(s * 5 + t * 2)), 3, 5, col, two=False)
            c.surface(lambda s, t, x0=x0, y0=y0, h=h: (x0 - .10 + .20 * s, y0 - h * 1.0 - .055 * t, .02 + .01 * sn(s * 3)), 4, 1, col)
        p.bone = 'Rope'
        for s in (.08, .5, .92): x = x0 - w / 2 + w * s; y = sag(x); p.box((x - .008, y - .045, -.014), (x + .008, y + .032, .014), (RED, YELLOW, (.1, .4, .75))[int(s * 2.2)])
    names = [i[0] for i in items]
    def wind(k, f3):
        def f(t):
            P = {'Rope': dict(r=(.05 * k * sn(tau * t), 0, 0), l=(0, .012 * k * sn(tau * 2 * t), .02 * k * sn(tau * t)))}
            for i, n in enumerate(names):
                for j in (1, 2, 3): P[f'{n}{j}'] = dict(r=(-k * (.10 * (1.15 if k > 1.5 else .7) + (.10 + .05 * j) * sn(tau * t - i * .9 - j * .8) + .05 * j * sn(tau * f3 * t - i * 2 - j)), .05 * k * sn(tau * 2 * t + i), .025 * k * sn(tau * 2 * t + i + j)))
            return P
        return f
    out('laundry_line', [p, c], b, lambda r: (r.clip('WindIdle', 4, wind(1, 3)), r.clip('WindStorm', 2, wind(2.6, 3), step=1)), dict(size=[L, 2.2, .4], place='rooftops, balconies'), ao=(.35, .4))

# ================================================================ the national flag on a pole (10 : 6, the disc a little towards the hoist)
def flag():
    import cairocffi as cairo
    W, H = 512, 308; s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H); c = cairo.Context(s); c.set_source_rgb(0, .416, .306); c.paint(); c.set_source_rgb(.957, .165, .255); c.arc(W * .45, H * .5, W * .2, 0, 7); c.fill(); f = TMP + '/flag.png'; s.write_to_png(f)
    p, fl = RPart('Prop'), RPart('Cloth', uv=True, ao=False); b = dict(Root=dict(at=(0, 0, 0))); p.bone = 'Root'; p.box((-.32, 0, -.32), (.32, .18, .32), CONC, bevel=.02); p.box((-.2, .18, -.2), (.2, .34, .2), (.72, .70, .66), bevel=.02); p.poly([(0, .3, 0), (0, 3, 0), (0, 6.1, 0)], [.036, .031, .022], (.82, .83, .84), 10); p.sphere((0, 6.14, 0), .055, (.85, .66, .2), 10, 7); p.tube((.03, 1.0, .02), (.028, 5.95, .02), .004, WHITE, 4)
    w, h = 1.65, .99; N = 6; names = [f'Flag{i + 1}' for i in range(N)]
    for i, n in enumerate(names): b[n] = dict(at=(.03 + w * i / N, 5.9 - h / 2, 0), parent=names[i - 1] if i else 'Root')
    fl.bone = chain(names, lambda x, y, z: (x - .03) / w * N); fl.surface(lambda a, t: (.03 + w * a, 5.92 - h * t, 0), 26, 8, WHITE, flip=True, uvfn=lambda a, t: (a, 1 - t))
    def wave(k, droop, n2):
        return lambda t: {n: dict(r=(.03 * k * sn(tau * t - i), k * ((.20 + .05 * i) * sn(tau * n2 * t - i * 1.05) + .07 * sn(tau * (n2 + 1) * t - i * 1.7)), -droop * (1.0 if i == 0 else .55 if i < 3 else .3) + .02 * k * sn(tau * t - i))) for i, n in enumerate(names)}
    out('flag_bd', [p, fl], b, lambda r: (r.clip('Wave', 2, wave(1, .05, 1), step=1), r.clip('Storm', 1.5, wave(1.35, .0, 2), step=1), r.clip('Limp', 4, wave(.35, .42, 1))), dict(size=[1.7, 6.2, .6], place='schools, offices, rooftops'), tex=[('Cloth', f, False)])

# ================================================================ power pole: transformer, coils of spare cable, loops that sway
def pole():
    p = RPart('Prop'); b = dict(Root=dict(at=(0, 0, 0)), Pole=dict(at=(0, .1, 0), parent='Root', len=.5)); p.bone = lambda x, y, z: (lambda k: {'Pole': k, 'Root': 1 - k})(min(1, max(0, y / 2.5))); H = 9.0
    p.loft([[Vector((sx * w, y, sz * w)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for y, w in ((-.1, .17), (3, .148), (6, .125), (H, .10))], lambda i, j: mix(CONC, (.70, .68, .64), hsh(i, j)), False)
    p.bone = 'Pole'
    for k in range(6): p.box((-.05, .9 + k * 1.15, .10 + .0), (.05, .98 + k * 1.15, .155 - .004 * k), (.40, .39, .37))
    for y, w in ((8.4, .95), (7.6, .68)):
        p.box((-w, y - .04, .10), (w, y + .04, .17), STEEL, bevel=.006); [p.tube((sd * w * .62, y, .135), (sd * .06, y - .42, .12), .016, STEEL, 5) for sd in (-1, 1)]
        for x in ((-.85, -.45, .45, .85) if w > .8 else (-.58, .58)):
            for q, r in ((.05, .036), (.085, .052), (.12, .040), (.155, .046)): p.disc((x, y + q, .135), (0, 1, 0), r, (.42, .20, .12), 10, .026)
            p.tube((x, y + .16, .135), (x, y + .20, .135), .018, (.42, .20, .12), 8)
    # transformer drum on its bracket: cooling fins, bushings, rust
    c = Vector((0, 6.15, .46)); p.box((-.42, 5.60, .08), (.42, 5.68, .80), DG); p.poly([c + Vector((0, y, 0)) for y in (-.45, -.42, .38, .44)], [.26, .30, .30, .20], (.38, .42, .42), 18)
    for k in range(18): a = tau * k / 18; d = Vector((math.cos(a), 0, math.sin(a))); t_ = Vector((-d.z, 0, d.x)) * .008; q = [c + d * .29, c + d * .38]; [p.face(f, mix((.36, .40, .40), RUST, .5 * hsh(k)), False) for f in ([q[0] - t_ + Vector((0, -.34, 0)), q[1] - t_ + Vector((0, -.34, 0)), q[1] - t_ + Vector((0, .28, 0)), q[0] - t_ + Vector((0, .28, 0))], [q[0] + t_ + Vector((0, .28, 0)), q[1] + t_ + Vector((0, .28, 0)), q[1] + t_ + Vector((0, -.34, 0)), q[0] + t_ + Vector((0, -.34, 0))])]
    for x in (-.15, 0, .15): [p.disc(c + Vector((x, .47 + .035 * k, 0)), (0, 1, 0), .042 - .012 * (k % 2), (.80, .76, .70), 9, .024) for k in range(5)]; p.poly([c + Vector((x, .64, 0)), c + Vector((x * 2, 1.0, -.15)), (x * 3, 7.60, .14)], .008, BLACK, 5)
    p.box((.16, 2.1, .13), (.52, 2.62, .30), (.52, .54, .52), bevel=.012); p.box((.44, 2.32, .30), (.47, 2.42, .32), BLACK); p.tube((.34, 2.62, .2), (.12, 4.4, .14), .02, DG, 6)
    # street-level mess: coils of internet cable and black loops hanging from the lower arm
    rng = [(.0, 5.05, .24, .30), (-.10, 4.55, .22, .24), (.12, 4.75, .26, .20)]
    for i, (x, y, z, r) in enumerate(rng):
        n = f'Coil{i + 1}'; b[n] = dict(at=(x, y + r, z), parent='Pole'); p.bone = n
        for k in range(5): e = .05 * (hsh(i, k) - .5); p.poly([(x + (r + e) * math.cos(tau * j / 20 + k) + .02 * hsh(k), y + (r * 1.12 + e) * sn(tau * j / 20 + k), z + .015 * k - .03 + .025 * sn(j * .9 + k)) for j in range(20)], .0095, (BLACK, (.07, .07, .08), (.10, .10, .34), BLACK, (.06, .06, .06))[k], 4, closed=True)
        p.bone = 'Pole'; p.box((x - .03, y + r - .02, .10), (x + .03, y + r + .05, z + .05), DG)
    loops_ = []
    for i in range(9):
        x0, x1 = -.62 + 1.24 * hsh(i, 1), -.62 + 1.24 * hsh(i, 2); y0 = 7.5 - .3 * hsh(i, 3); dp = .5 + 1.3 * hsh(i, 4); n = f'Loop{i + 1}'; b[n] = dict(at=((x0 + x1) / 2, y0, .16), parent='Pole'); loops_.append(n); p.bone = lambda x, y, z, n=n, y0=y0: (lambda k: {n: k, 'Pole': 1 - k})(min(1, max(0, (y0 - y) / .18))); cut = i % 3 == 2
        p.poly([(lerp(x0, x1, j / 12), y0 - dp * (4 * (j / 12) * (1 - j / 12) if not cut else (j / 12) ** .8), .15 + .10 * sn(math.pi * j / 12) + .03 * hsh(i)) for j in range(13)], .009, BLACK if i % 4 else (.32, .06, .06), 4)
    p.bone = 'Pole'; [p.face([(-.17, 1.55, .152), (.12, 1.55, .152), (.12, 1.95, .150), (-.17, 1.95, .150)], WHITE), p.face([(-.14, 1.78, .154), (.09, 1.78, .154), (.09, 1.90, .154), (-.14, 1.90, .154)], RED)]
    def sway(k): return lambda t: {'Pole': dict(r=(.0015 * k * sn(tau * t), 0, .002 * k * sn(tau * t + 1))), **{f'Coil{i + 1}': dict(r=(.03 * k * sn(tau * t + i), 0, .05 * k * sn(tau * t + i * 2))) for i in range(3)}, **{n: dict(r=(.09 * k * sn(tau * t - i * .7), .05 * k * sn(tau * 2 * t + i), .05 * k * sn(tau * t + i * 1.3))) for i, n in enumerate(loops_)}}
    def spark(t): j = lambda q: (hsh(int(t * 24), q) - .5) * max(0, 1 - t * 1.05); return {**{n: dict(r=(.25 * j(i), 0, .22 * j(i + 9))) for i, n in enumerate(loops_)}, 'Pole': dict(r=(0, 0, .003 * j(3)))}
    out('utility_pole', [p], b, lambda r: (r.clip('WindIdle', 4, sway(1)), r.clip('WindStorm', 2, sway(3), step=1), r.clip('Spark', 1.0, spark, step=1)), dict(size=[1.9, 9.0, .9], place='lanes; crossarms at y 8.4 and 7.6 match the game wires', wires=[[-.85, 8.6, .135], [-.45, 8.6, .135], [.45, 8.6, .135], [.85, 8.6, .135]]), ao=(.7, .6))

# ================================================================ a span of tangled cable between two poles (12 m; scale x to fit)
def span():
    p = RPart('Prop'); L = 12.0; N = 7; b = dict(Root=dict(at=(0, 0, 0))); sg = lambda x, s: -s * 4 * (x / L) * (1 - x / L); names = [f'Span{i + 1}' for i in range(N)]
    for i, n in enumerate(names): b[n] = dict(at=(L * (i + 1) / (N + 1), 0, 0), parent='Root')
    def w(x, y, z):
        k = x / L * (N + 1); i = int(math.floor(k)); f = k - i; f = f * f * (3 - 2 * f); o = {}
        for j, v in ((i, 1 - f), (i + 1, f)): m = 'Root' if j < 1 or j > N else names[j - 1]; o[m] = o.get(m, 0) + v
        return o
    p.bone = w
    for i in range(13): s = .55 + 1.0 * hsh(i, 1); z0, z1 = (hsh(i, 2) - .5) * 1.5, (hsh(i, 3) - .5) * 1.5; y0 = -.6 * hsh(i, 4); p.poly([(L * k / 24, y0 + sg(L * k / 24, s) + .02 * sn(k * 1.3 + i), lerp(z0, z1, k / 24) + .04 * sn(k * .9 + i * 2)) for k in range(25)], .008 + .009 * (hsh(i, 5) ** 2), (BLACK, (.07, .07, .075), (.05, .05, .06), (.09, .09, .22))[i % 4], 4, False)
    for i in range(6):                                 # spare loops tied up on the way
        x = 1.2 + 9.4 * hsh(i, 7); y = sg(x, 1.0) - .25; r = .16 + .12 * hsh(i, 8)
        for q in range(3): p.poly([(x + r * math.cos(tau * j / 14), y + r * 1.2 * sn(tau * j / 14), .05 * q - .05 + .02 * sn(j)) for j in range(14)], .008, BLACK, 4, closed=True)
    sway = lambda k: (lambda t: {n: dict(l=(0, .03 * k * sn(tau * 2 * t + i * .5) * sn(math.pi * (i + 1) / (N + 1)), .12 * k * sn(tau * t - i * .35) * sn(math.pi * (i + 1) / (N + 1)))) for i, n in enumerate(names)})
    out('cable_span', [p], b, lambda r: (r.clip('WindIdle', 4, sway(1)), r.clip('WindStorm', 2, sway(3.2), step=1)), dict(size=[12, 1.8, 1.5], place='pole to pole: origin at one end, runs along +x'), ao=(.01, 0))

# ================================================================ rolling shop shutter
def shutter():
    p, sh = RPart('Prop'), RPart('Paint'); W, H, N = 2.8, 2.45, 14; b = dict(Root=dict(at=(0, 0, 0))); p.bone = 'Root'; hs = H / N; BX = (H, H + .40)
    for s in (-1, 1): p.box((s * W / 2 - .05, 0, -.05), (s * W / 2 + .05, H, .055), (.36, .38, .40), bevel=.006); p.box((s * (W / 2 + .05), 0, -.30), (s * (W / 2 + .27), H + .40, .03), (.72, .68, .58))
    p.box((-W / 2 - .05, BX[0], -.30), (W / 2 + .05, BX[1], .09), (.44, .47, .50), bevel=.02); p.box((-W / 2 - .3, BX[1], -.30), (W / 2 + .3, BX[1] + .10, .22), (.60, .58, .54)); p.box((-W / 2 - .05, -.02, -.3), (W / 2 + .05, .015, .12), (.55, .54, .51))
    for i in range(N):
        n = f'Slat{i + 1:02d}'; b[n] = dict(at=(0, hs * i, 0), parent='Root'); sh.bone = n
        for k in range(3):                             # corrugation: three ribs to a slat
            y0, y1, ym = hs * (i + k / 3), hs * (i + (k + 1) / 3), hs * (i + (k + .5) / 3); d = 1 - .12 * hsh(i, k)
            for a, zc, zb in ((1, .028, .006), (-1, .012, -.010)):
                q1 = [(-W / 2 + .03, y0, zb), (W / 2 - .03, y0, zb), (W / 2 - .03, ym, zc), (-W / 2 + .03, ym, zc)]; q2 = [(-W / 2 + .03, ym, zc), (W / 2 - .03, ym, zc), (W / 2 - .03, y1, zb), (-W / 2 + .03, y1, zb)]
                for q, m in ((q1, .92), (q2, 1.0)): sh.face(q if a > 0 else q[::-1], (.97 * d * m,) * 3 if a > 0 else (.5 * m,) * 3)
    p.bone = 'Slat01'; p.box((-W / 2 + .03, .0, -.02), (W / 2 - .03, .055, .05), (.30, .31, .33), bevel=.008)
    for x in (-.55, .55): p.poly([(x - .09, .11, .03), (x - .08, .11, .075), (x + .08, .11, .075), (x + .09, .11, .03)], .010, STEEL, 6)
    for x in (-W / 2 + .14, W / 2 - .14): p.box((x - .035, .02, .04), (x + .035, .10, .075), (.70, .56, .18), bevel=.006); p.poly([(x - .02, .10, .058), (x - .02, .135, .058), (x + .02, .135, .058), (x + .02, .10, .058)], .006, STEEL, 5)
    top = H + .06
    def lift(k): return {f'Slat{i + 1:02d}': dict(l=(0, min(k * (H - .10), top - hs * i + .05 * (i % 3)), -.10 * max(0, min(1, (hs * i + k * (H - .10) - H + .12) / .15)))) for i in range(N)}
    def rattle(t): e = (1 - t) ** .6 * (1 if t < .98 else 0); return {f'Slat{i + 1:02d}': dict(l=(0, .003 * e * sn(tau * 11 * t + i), .016 * e * sn(tau * 9 * t + i * 1.4) * sn(math.pi * (i + 1) / (N + 1)))) for i in range(N)}
    out('shop_shutter', [p, sh], b, lambda r: (r.clip('Open', 1.8, lambda t: lift(ease(t))), r.clip('Close', 1.4, lambda t: lift(1 - ease(t))), r.clip('HalfOpen', 1.0, lambda t: lift(.45 * ease(t))), r.clip('Rattle', 1.0, rattle, step=1)), dict(size=[3.3, 2.95, .5], place='shop fronts: opening 2.8 x 2.45 m; Paint is recoloured per shop'))

# ================================================================ iron gate of a building
def gate():
    p, g = RPart('Prop'), RPart('Paint'); W, H = 3.2, 2.15; b = dict(Root=dict(at=(0, 0, 0))); p.bone = 'Root'
    for s in (-1, 1):
        x = s * (W / 2 + .24)
        for k in range(16): p.box((x - .22, k * .15, -.22), (x + .22, k * .15 + .138, .22), mix((.60, .27, .19), (.46, .20, .15), hsh(k, s))); p.box((x - .21, k * .15 + .138, -.21), (x + .21, (k + 1) * .15, .21), (.62, .59, .54))
        p.box((x - .28, 2.40, -.28), (x + .28, 2.50, .28), CONC, bevel=.015); p.box((x - .22, 2.50, -.22), (x + .22, 2.56, .22), CONC); p.sphere((x, 2.68, 0), .13, (.95, .93, .86), 12, 8); p.box((x - s * .23, .9, .16), (x - s * .10, 1.0, .235), BLACK) if s > 0 else p.box((x - .16, 1.35, .22), (x + .16, 1.58, .235), (.90, .88, .80), bevel=.008)
    for s, n in ((-1, 'L'), (1, 'R')):
        e = s * W / 2; B_ = 'Leaf' + n; b[B_] = dict(at=(e, .2, 0), parent='Root'); g.bone = B_; x0, x1 = sorted((e - s * .03, s * .015)); w = x1 - x0
        for y in (.10, .98, 1.72): g.box((x0, y - .022, -.022), (x1, y + .022, .022), WHITE)
        for x in (x0 + .02, x1 - .02): g.box((x - .02, .06, -.022), (x + .02, 1.95, .022), WHITE)
        g.box((x0 + .04, .12, -.006), (x1 - .04, .96, .006), (.92, .92, .92))
        for y in (.32, .54, .76): g.box((x0 + .04, y - .010, -.016), (x1 - .04, y + .010, .016), WHITE)
        for k in range(1, 12):
            x = lerp(x0, x1, k / 12); top = 1.84 + .22 * sn(math.pi * (k / 12 if s < 0 else 1 - k / 12) * .5) ** 2; g.tube((x, 1.0, 0), (x, top, 0), .009, WHITE, 6); q = Vector((x, top, 0)); r = .022; [g.face([q + Vector((math.cos(a) * r, 0, sn(a) * r)), q + Vector((0, .085, 0)), q + Vector((math.cos(a + tau / 4) * r, 0, sn(a + tau / 4) * r))], (.95, .80, .30)) for a in (0, tau / 4, tau / 2, tau * .75)]
        for k in range(3):                             # scrolls between the bars
            cx = lerp(x0, x1, (k + .5) / 3); g.poly([(cx + (.03 + .052 * q / 14) * math.cos(q * .55), 1.36 + (.03 + .052 * q / 14) * 1.5 * sn(q * .55), .012) for q in range(24)], .007, (.95, .80, .30), 5)
        for y in (.3, 1.6): p.bone = 'Root'; p.tube((e, y - .06, 0), (e, y + .06, 0), .028, DG, 8)
    b['Latch'] = dict(at=(-.10, 1.05, .035), parent='LeafL'); p.bone = 'Latch'; p.tube((-.24, 1.05, .035), (.14, 1.05, .035), .012, STEEL, 7); p.tube((-.10, 1.05, .035), (-.10, .97, .06), .009, STEEL, 6)
    op = lambda a, bb: {'LeafL': dict(r=(0, a, 0)), 'LeafR': dict(r=(0, bb, 0))}
    def opn(t): k = ease(max(0, (t - .18) / .82)); return {**op(-1.5 * k, 1.5 * k), 'Latch': dict(l=(-.15 * ease(min(1, t / .16)), 0, 0))}
    def rat(t): e = (1 - t) ** .5; return {**op(.035 * e * sn(tau * 8 * t), .04 * e * sn(tau * 8 * t + 1.2)), 'Latch': dict(l=(.012 * e * sn(tau * 13 * t), 0, 0))}
    out('iron_gate', [p, g], b, lambda r: (r.clip('Open', 1.8, opn), r.clip('Close', 1.6, lambda t: opn(1 - t)), r.clip('OpenOne', 1.2, lambda t: {'LeafR': dict(r=(0, 1.1 * ease(t), 0)), 'Latch': dict(l=(-.15 * ease(min(1, t / .2)), 0, 0))}), r.clip('Rattle', 1.0, rat, step=1), r.clip('Creak', 4, lambda t: op(-.55 - .10 * sn(tau * t), .10 + .06 * sn(tau * t + 1)))), dict(size=[4.2, 2.8, .56], place='building entrances: opening 3.2 m'))

# ================================================================ rail-crossing / checkpoint boom
def boom():
    p = RPart('Prop'); b = dict(Root=dict(at=(0, 0, 0)), Boom=dict(at=(0, 1.02, .16), parent='Root')); p.bone = 'Root'
    p.box((-.32, 0, -.30), (.32, .12, .36), CONC, bevel=.02); p.box((-.17, .12, -.15), (.17, 1.12, .10), (.90, .70, .10), bevel=.03); p.box((-.172, .42, .10), (.172, .60, .106), BLACK); [p.face([(-.17 + k * .085, .42, .108), (-.13 + k * .085, .42, .108), (-.09 + k * .085, .60, .108), (-.13 + k * .085, .60, .108)], (.95, .76, .1)) for k in range(4)]
    p.disc((0, 1.02, .12), (0, 0, 1), .085, DG, 14, .06); p.tube((0, 1.12, -.02), (0, 1.55, -.02), .022, DG, 7); p.sphere((0, 1.60, -.02), .065, (.85, .10, .08), 10, 7)
    p.box((5.05, 0, .06), (5.17, .92, .26), CONC, bevel=.015); [p.box((5.09, .90, z - .015), (5.13, 1.04, z + .015), STEEL) for z in (.09, .23)]
    p.bone = 'Boom'; n = 11
    for k in range(n): a, c = lerp(.10, 5.12, k / n), lerp(.10, 5.12, (k + 1) / n); r0, r1 = lerp(.046, .030, k / n), lerp(.046, .030, (k + 1) / n); p.poly([(a, 1.02, .16), (c, 1.02, .16)], [r0, r1], RED if k % 2 else WHITE, 9, k in (0, n - 1))
    p.box((-.75, .975, .135), (.12, 1.065, .185), DG, bevel=.01); p.box((-.92, .80, .07), (-.58, 1.16, .25), (.30, .31, .32), bevel=.03)
    for k in range(6): x = 1.0 + k * .72; p.tube((x, 1.0, .16), (x, .52, .16), .006, WHITE, 4)
    p.tube((1.0, .52, .16), (4.6, .52, .16), .008, RED, 5); p.disc((2.8, .78, .165), (0, 0, 1), .16, WHITE, 18, .012); p.disc((2.8, .78, .172), (0, 0, 1), .16, RED, 18, .006, .125); p.box((2.69, .755, .172), (2.91, .805, .180), RED)
    A = 1.36
    def up(t): k = ease(min(1, t / .9)); return {'Boom': dict(r=(0, 0, A * k + (.02 * sn((t - .9) * 60) * (1 - t) * 10 if t > .9 else 0)))}
    out('boom_barrier', [p], b, lambda r: (r.clip('Raise', 2.2, up), r.clip('Lower', 2.4, lambda t: {'Boom': dict(r=(0, 0, A * (1 - ease(min(1, t / .88))) + (.025 * abs(sn((t - .88) * 40)) * (1 - t) * 8 if t > .88 else 0)))}, step=1), r.clip('WindIdle', 3, lambda t: {'Boom': dict(r=(0, .006 * sn(tau * t), .004 * sn(tau * 2 * t)))})), dict(size=[6.1, 1.7, .66], place='rail crossings, checkpoints: closes a 5 m road'), ao=(.5, .6))

ALL = dict(laundry_line=laundry, flag_bd=flag, utility_pole=pole, cable_span=span, shop_shutter=shutter, iron_gate=gate, boom_barrier=boom)
for n in (ONLY or ALL): reset(); ALL[n]()
