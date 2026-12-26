"""Leaf sprays (alpha) and tiling bark for the Dhaka trees, drawn from code (cairo + numpy). No photos, no third-party art."""
import cairocffi as cairo, numpy as np, math, random, sys
import cv2
OUT = sys.argv[1]
def canvas(w, h):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h); return s, cairo.Context(s)
def leaf(c, x, y, a, L, W, col, rib=None, tip=0.62, bend=0.0):
    """One leaf from its base (x, y) along angle a; widest at `tip` of the way back from the point; bend curves it (sickle)."""
    c.save(); c.translate(x, y); c.rotate(a)
    b = bend * L
    c.move_to(0, 0); c.curve_to(L * (1 - tip) * .7, -W, L * .72, -W * .85 + b, L, b); c.curve_to(L * .72, W * .85 + b, L * (1 - tip) * .7, W, 0, 0)
    g = cairo.LinearGradient(0, -W, 0, W); d = [min(1, k * 1.18) for k in col]; e = [k * .80 for k in col]
    g.add_color_stop_rgb(0, *d); g.add_color_stop_rgb(.48, *col); g.add_color_stop_rgb(.52, *e); g.add_color_stop_rgb(1, *[k * .92 for k in col])
    c.set_source(g); c.fill()
    if rib: c.set_source_rgb(*rib); c.set_line_width(max(.8, W * .10)); c.move_to(0, 0); c.curve_to(L * .4, 0, L * .7, b * .5, L * .96, b); c.stroke()
    c.restore()
def stem(c, pts, w, col):
    c.set_source_rgb(*col); c.set_line_width(w); c.set_line_cap(cairo.LINE_CAP_ROUND); c.move_to(*pts[0])
    for p in pts[1:]: c.line_to(*p)
    c.stroke()
def var(col, k=.16):
    v = 1 + random.uniform(-k, k); h = random.uniform(-.03, .03); return (max(0, min(1, col[0] * v + h)), max(0, min(1, col[1] * v)), max(0, min(1, col[2] * v)))
def save(s, name, bleed=True):
    w, h = s.get_width(), s.get_height(); a = np.ndarray((h, w, 4), np.uint8, bytearray(s.get_data())).astype(np.float32)
    al = a[..., 3:4] / 255; rgb = np.where(al > 0, a[..., :3] / np.maximum(al, 1e-3), 0)
    # colour under the transparent texels: spread outwards, so mip levels do not go dark at the edges
    acc, wt = rgb * al, al.copy(); fill = rgb.copy(); have = al[..., 0] > .05
    for k in (3, 7, 15, 31, 63, 127):
        n = cv2.GaussianBlur(acc, (0, 0), k / 3, borderType=cv2.BORDER_REFLECT); d = cv2.GaussianBlur(wt, (0, 0), k / 3, borderType=cv2.BORDER_REFLECT); m = (~have) & (d > 1e-3)
        fill[m] = (n / np.maximum(d, 1e-6)[..., None])[m]; have |= m
    fill[~have] = (acc.sum((0, 1)) / wt.sum())
    cv2.imwrite(f'{OUT}/{name}.png', np.dstack([np.clip(fill, 0, 255), a[..., 3]]).astype(np.uint8)); print(name, w, h, 'cover', round(float((al > .4).mean()), 2))

S = 512
def spray(name, draw, seed):
    random.seed(seed); s, c = canvas(S, S); draw(c); save(s, name)

def pinnate(c, x, y, a, L, n, ll, lw, col, rib, bend=0, curve=0.0, taper=True, ang=1.05, stemc=(.36, .38, .16)):
    """A feather leaf: leaflets in pairs along a curved stalk."""
    pts = []; px, py, aa = x, y, a
    for i in range(n + 1): pts.append((px, py, aa)); px += math.cos(aa) * L / n; py += math.sin(aa) * L / n; aa += curve / n
    stem(c, [p[:2] for p in pts], max(1.2, lw * .35), stemc)
    for i, (qx, qy, qa) in enumerate(pts[1:]):
        t = (i + 1) / n; k = (math.sin(math.pi * min(1, .18 + t * .72)) if taper else 1)
        for sd in (-1, 1): leaf(c, qx, qy, qa + sd * ang * (1 - .35 * t), ll * k * random.uniform(.88, 1.1), lw * (.7 + .3 * k), var(col), rib, bend=sd * bend)
    leaf(c, *pts[-1][:2], pts[-1][2], ll * .8, lw * .8, var(col), rib)

def whorl(c, n, fn, layers=((.0, 1.0), (.5, .8))):
    for off, k in layers:
        for i in range(n): fn(c, 2 * math.pi * (i + off + random.uniform(-.18, .18)) / n, k)

def d_rain(c):          # Albizia saman: sprays of small round leaflets
    col, rib = (.30, .46, .15), None
    def f(c, a, k):
        r0 = 18
        for q in (-.42, 0, .42):
            pinnate(c, 256 + math.cos(a) * r0, 256 + math.sin(a) * r0, a + q, 218 * k * (1 if q == 0 else .86), 9, 34, 10.5, col, rib, curve=q * .5, ang=1.15)
    whorl(c, 7, f)
def d_neem(c):          # Azadirachta indica: long feather leaves of toothed, sickle leaflets
    col = (.27, .47, .14)
    whorl(c, 9, lambda c, a, k: pinnate(c, 256, 256, a, 226 * k, 8, 66, 9.5, col, (.45, .58, .26), bend=.16, curve=random.uniform(-.5, .5), ang=.85), layers=((0, 1), (.5, .78), (.25, .5)))
def d_mango(c):         # Mangifera indica: whorls of long, dark, drooping leaves
    for L, n, col in ((236, 13, (.13, .29, .09)), (198, 12, (.17, .36, .10)), (150, 10, (.22, .42, .12)), (80, 6, (.30, .38, .13))):
        for i in range(n): leaf(c, 256, 256, 2 * math.pi * (i + random.uniform(-.25, .25)) / n, L * random.uniform(.88, 1.03), L * .10, var(col, .12), (.45, .52, .22), bend=random.uniform(-.1, .1))
def d_banyan(c):        # Ficus benghalensis: big oval leathery leaves
    for R, n, L, col in ((132, 12, 116, (.13, .29, .09)), (78, 9, 112, (.17, .36, .10)), (28, 6, 98, (.23, .43, .13))):
        for i in range(n):
            a = 2 * math.pi * (i + random.uniform(-.2, .2)) / n; stem(c, [(256, 256), (256 + math.cos(a) * R, 256 + math.sin(a) * R)], 3, (.30, .34, .15))
            leaf(c, 256 + math.cos(a) * R, 256 + math.sin(a) * R, a + random.uniform(-.35, .35), L, L * .34, var(col, .12), (.52, .60, .27), tip=.66)
def d_krish(c):         # Delonix regia: ferny leaves below, a head of flame-red flowers above
    whorl(c, 8, lambda c, a, k: pinnate(c, 256, 256, a, 240 * k, 15, 30, 6.2, (.32, .52, .16), None, curve=random.uniform(-.3, .3), ang=1.2), layers=((0, 1), (.5, .85), (.25, .6)))
def d_krish_fl(c):
    whorl(c, 6, lambda c, a, k: pinnate(c, 256, 256, a, 236 * k, 14, 27, 6, (.31, .50, .16), None, curve=random.uniform(-.3, .3), ang=1.2), layers=((0, 1),))
    P = [(256 + math.cos(i * 2.4) * 9.8 * i ** .82, 256 + math.sin(i * 2.4) * 9.8 * i ** .82) for i in range(1, 34)][::-1]
    for x, y in P:
        col = random.choice([(.80, .09, .04), (.86, .15, .04), (.72, .05, .04), (.90, .22, .06)]); a0 = random.uniform(0, 6)
        for k in range(5): leaf(c, x, y, a0 + k * 1.2566, 35, 13.5, var(col, .10) if k else (.93, .42, .20), (.62, .08, .04), tip=.42)
        c.set_source_rgb(.98, .82, .35); c.arc(x, y, 3.4, 0, 7); c.fill()

for n, f, sd in (('leaf_rain', d_rain, 1), ('leaf_neem', d_neem, 2), ('leaf_mango', d_mango, 3), ('leaf_banyan', d_banyan, 4), ('leaf_krishnachura', d_krish, 5), ('flower_krishnachura', d_krish_fl, 6)): spray(n, f, sd)

def frond(name, col, dry, dens, wid, seed, fold):
    random.seed(seed); W, H = 256, 1024; s, c = canvas(W, H)        # base at the bottom (v = 0), tip at the top
    for layer in range(1):
        n = dens
        for i in range(n):
            t = (i + .5) / n; y = H - 14 - t * (H - 60); k = min(1, (t + .05) * 5) * (1 - max(0, t - .55) / .5) ** .75
            for sd in (-1, 1):
                a = -math.pi / 2 + sd * (1.02 - .55 * t) + random.uniform(-.06, .06) * fold
                cc = var(mixc(col, dry, max(0, random.random() - .82) * 3), .15)
                leaf(c, W / 2, y + random.uniform(-3, 3), a, wid * k * random.uniform(.9, 1.06), 6.4 if name == 'frond_coconut' else 5.6, cc, (.55, .62, .3), tip=.75)
    g = cairo.LinearGradient(0, H, 0, 0); g.add_color_stop_rgb(0, .62, .58, .28); g.add_color_stop_rgb(1, .42, .52, .2); c.set_source(g)
    c.move_to(W / 2 - 6, H); c.line_to(W / 2 - 1.2, 40); c.line_to(W / 2 + 1.2, 40); c.line_to(W / 2 + 6, H); c.fill(); save(s, name)
mixc = lambda a, b, t: tuple(x + (y - x) * min(1, t) for x, y in zip(a, b))
frond('frond_coconut', (.31, .46, .14), (.62, .52, .22), 40, 124, 7, 1.0)
frond('frond_royal', (.20, .39, .13), (.45, .45, .18), 50, 122, 8, 2.6)

# ---- bark: tiling, neutral (the tree tints it with its vertex colours)
rng = np.random.default_rng(3)
def noise(h, w, fy, fx, oct=4, p=.5):
    out = np.zeros((h, w), np.float32); amp = 1; tot = 0
    for o in range(oct):
        gy, gx = fy * 2 ** o, fx * 2 ** o; g = rng.random((gy, gx)).astype(np.float32); g = np.pad(g, ((1, 2), (1, 2)), mode='wrap')
        yy, xx = np.meshgrid((np.arange(h) + .5) / h * gy + .5, (np.arange(w) + .5) / w * gx + .5, indexing='ij'); out += amp * cv2.remap(g, xx.astype(np.float32), yy.astype(np.float32), cv2.INTER_CUBIC); tot += amp; amp *= p
    return out / tot
H, W = 512, 256
def put(n, a): a = np.clip(a, 0, 1); cv2.imwrite(f'{OUT}/{n}.jpg', (np.dstack([a * .955, a * .985, a]) * 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 88])
r = np.abs(noise(H, W, 4, 10, 4) * 2 - 1); r = np.clip(r * 3.2, 0, 1); cr = np.clip(np.abs(noise(H, W, 14, 6, 3) * 2 - 1) * 5, 0, 1)      # furrows and cross cracks
put('bark_furrowed', (.40 + .60 * r ** .7) * (.72 + .28 * cr) * (.80 + .4 * (noise(H, W, 40, 40, 2) - .3)))
put('bark_smooth', .74 + .30 * (noise(H, W, 6, 5, 5) - .5) * 1.6 + .10 * (noise(H, W, 60, 8, 2) - .5) - .16 * np.clip(noise(H, W, 10, 12, 3) * 4 - 2.7, 0, 1))
y = np.arange(H)[:, None] / H * 8 + (noise(H, W, 8, 6, 2) - .5) * .25; f = y % 1
put('bark_palm', (.62 + .36 * np.clip(f * 1.4, 0, 1)) * (1 - .5 * np.exp(-(np.minimum(f, 1 - f) / .05) ** 2)) * (.84 + .32 * (noise(H, W, 5, 60, 3))))
