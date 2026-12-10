"""Validate the streaming world written by tools/build_world.py (format in docs/ENGINE.md) and print its stats.

Usage: python -I tools/check_world.py [WORLD_DIR]     (default game/world)
Exits with status 1 if anything is wrong.
"""
import collections, json, math, os, re, struct, sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
WD = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, "game", "world")
LAT0, LON0 = (23.700 + 23.800) / 2, (90.368 + 90.428) / 2
KX, KZ = math.cos(math.radians(LAT0)) * 111320.0, 110540.0
errors = []
def err(msg):
    if len(errors) < 50:
        print("ERROR", msg)
    errors.append(msg)

# ------------------------------------------------------------------ manifest
man = json.load(open(os.path.join(WD, "manifest.json"), encoding="utf-8"))
for k in ("version", "attribution", "bbox", "half", "tileSize", "tiles", "base", "buildings"):
    if k not in man: err(f"manifest: missing {k}")
if man.get("version") != 2: err(f"manifest: version {man.get('version')} != 2")
if man.get("buildings") != "b/{ix}_{iz}.bin": err(f"manifest: buildings pattern {man.get('buildings')}")
T = man["tileSize"]; TD = T * 10
S, W, N, E = man["bbox"]
HX, HZ = man["half"]
XW, XE, ZN, ZS = (W - LON0) * KX, (E - LON0) * KX, -(N - LAT0) * KZ, -(S - LAT0) * KZ
if abs(HX - round(max(abs(XW), abs(XE)), 1)) > 0.05 or abs(HZ - round(max(abs(ZN), abs(ZS)), 1)) > 0.05:
    err(f"manifest: half {man['half']} is not the max absolute extent of bbox {man['bbox']}")

# ------------------------------------------------------------------ building tiles
seen_tiles, ids = set(), collections.Counter()
nb = nv = mosques = sheds = storeys = 0
kmax = 0; hmin, hmax = 1e9, 0; hist_h = collections.Counter(); max_over = 0.0
sizes = []
for ent in man["tiles"]:
    ix, iz, cnt, size = ent
    if (ix, iz) in seen_tiles: err(f"tile {ix},{iz} listed twice")
    seen_tiles.add((ix, iz))
    p = os.path.join(WD, "b", f"{ix}_{iz}.bin")
    if not os.path.exists(p):
        err(f"tile {ix},{iz}: file missing"); continue
    b = open(p, "rb").read()
    sizes.append(len(b))
    if len(b) != size: err(f"tile {ix},{iz}: {len(b)} bytes, manifest says {size}")
    if b[:4] != b"DKB1": err(f"tile {ix},{iz}: bad magic {b[:4]!r}"); continue
    n, x0, z0 = struct.unpack_from("<Iff", b, 4)
    if n != cnt: err(f"tile {ix},{iz}: count {n}, manifest says {cnt}")
    if n == 0: err(f"tile {ix},{iz}: empty tile listed")
    if x0 != ix * T or z0 != iz * T: err(f"tile {ix},{iz}: origin {x0},{z0}")
    X0, Z0 = ix * TD, iz * TD
    o = 16
    for r in range(n):
        if o + 10 > len(b): err(f"tile {ix},{iz}: truncated at record {r}"); break
        hd, fl, st, sid, k = struct.unpack_from("<HBBIH", b, o); o += 10
        if not 3 <= k <= 4096: err(f"tile {ix},{iz} record {r}: vertex count {k}"); break
        if o + 4 * k > len(b): err(f"tile {ix},{iz}: truncated in record {r}"); break
        v = struct.unpack_from(f"<{2 * k}h", b, o); o += 4 * k
        xs, zs = v[0::2], v[1::2]
        a2 = sum(xs[i] * zs[(i + 1) % k] - xs[(i + 1) % k] * zs[i] for i in range(k))
        if a2 > 0: err(f"tile {ix},{iz} record {r}: counter-clockwise ring (2*area {a2} dm^2)")
        if a2 == 0: err(f"tile {ix},{iz} record {r}: zero-area ring")
        sx, sz = sum(xs), sum(zs)   # centroid in the tile: 0 <= mean < 5000 dm, in exact integers
        if not (0 <= sx < TD * k and 0 <= sz < TD * k): err(f"tile {ix},{iz} record {r}: centroid outside its tile")
        cx, cz = (X0 + sx / k) / 10, (Z0 + sz / k) / 10
        if not (XW - 0.1 <= cx <= XE + 0.1 and ZN - 0.1 <= cz <= ZS + 0.1): err(f"tile {ix},{iz} record {r}: centroid {cx:.1f},{cz:.1f} outside bbox")
        for x in xs: max_over = max(max_over, (X0 + x) / 10 - XE, XW - (X0 + x) / 10)
        for z in zs: max_over = max(max_over, (Z0 + z) / 10 - ZS, ZN - (Z0 + z) / 10)
        if hd == 0: err(f"tile {ix},{iz} record {r}: zero height")
        if fl & ~3: err(f"tile {ix},{iz} record {r}: unknown flags {fl}")
        if st > 60: err(f"tile {ix},{iz} record {r}: storeys {st}")
        nb += 1; nv += k; kmax = max(kmax, k); ids[sid] += 1
        mosques += fl & 1; sheds += (fl >> 1) & 1; storeys += st > 0
        hmin, hmax = min(hmin, hd / 10), max(hmax, hd / 10); hist_h[min(int(hd / 32), 12)] += 1
    if o != len(b): err(f"tile {ix},{iz}: {len(b) - o} trailing bytes")
on_disk = {f for f in os.listdir(os.path.join(WD, "b"))}
extra = on_disk - {f"{ix}_{iz}.bin" for ix, iz in seen_tiles}
if extra: err(f"{len(extra)} tile files not in the manifest, e.g. {sorted(extra)[:3]}")

# ------------------------------------------------------------------ base.json
base_path = os.path.join(WD, man["base"])
base = json.load(open(base_path, encoding="utf-8"))
ref = json.load(open(os.path.join(ROOT, "game", "dhaka.json"), encoding="utf-8"))
need = set(ref) - {"buildings", "mosques"}
missing = sorted(need - set(base)); extra_keys = sorted(set(base) - need - {"world"})
if missing: err(f"base.json: missing fields {missing}")
if base.get("world") is not True: err("base.json: \"world\": true missing")
for k in need & set(base):
    if type(base[k]) is not type(ref[k]): err(f"base.json: {k} is {type(base[k]).__name__}, dhaka.json has {type(ref[k]).__name__}")
if base.get("bbox") != man["bbox"] or base.get("half") != man["half"]: err("base.json: bbox/half differ from the manifest")
if set(base.get("spots", {})) != set(ref["spots"]): err("base.json: spots differ in names from dhaka.json")
for nm, p in base.get("spots", {}).items():   # same projection as the old map
    q = ref["spots"].get(nm)
    if q and (abs(p[0] - q[0]) > 0.05 or abs(p[1] - q[1]) > 0.05): err(f"base.json: spot {nm} moved {q} -> {p}")
R, RI, RH, RN = base["roads"], base["roadInfo"], base["roadH"], base["roadNames"]
if not (len(R) == len(RI) == len(RH)): err(f"base.json: roads {len(R)}, roadInfo {len(RI)}, roadH {len(RH)} differ")
for i, (r, info, h) in enumerate(zip(R, RI, RH)):
    if len(r) < 5 or len(r) % 2 == 0: err(f"road {i}: bad length {len(r)}"); continue
    if len(info) != 5 or not 0 <= info[0] <= 8 or info[1] & ~63 or not -1 <= info[3] < len(RN): err(f"roadInfo {i}: {info}")
    if h != 0 and (not isinstance(h, list) or len(h) != (len(r) - 1) // 2): err(f"roadH {i}: bad")
for i, nmp in enumerate(RN):
    if not (isinstance(nmp, list) and len(nmp) == 2 and nmp[0]): err(f"roadNames {i}: {nmp}")
for k, L in (("pois", 5), ("labels", 5), ("metroStations", 4)):
    for i, e in enumerate(base[k]):
        if not (isinstance(e, list) and len(e) == L and isinstance(e[0], (int, float)) and isinstance(e[1], (int, float))): err(f"{k} {i}: {e}"); break
for k in ("water", "green", "rail"):
    for i, e in enumerate(base[k]):
        if len(e) % 2 or len(e) < 4: err(f"{k} {i}: length {len(e)}"); break
for i, m in enumerate(base["metro"]):
    if set(m) != {"h", "layer", "name", "pts"} or len(m["pts"]) % 2: err(f"metro {i}: keys {sorted(m)}")
kinds = collections.Counter(l[2] for l in base["labels"])
if set(kinds) - {"area", "park", "water", "place", "road"}: err(f"labels: unknown kinds {set(kinds)}")

# ------------------------------------------------------------------ stats
sizes.sort()
def pct(p): return sizes[min(len(sizes) - 1, int(p * len(sizes)))] if sizes else 0
print(f"world      {WD}")
print(f"area       bbox {man['bbox']}  half {man['half']}  tileSize {T}")
print(f"tiles      {len(man['tiles'])}; {sum(sizes) / 1e6:.1f} MB; size min {pct(0) / 1e3:.1f} kB, p10 {pct(0.1) / 1e3:.1f}, "
      f"median {pct(0.5) / 1e3:.1f}, p90 {pct(0.9) / 1e3:.1f}, p99 {pct(0.99) / 1e3:.1f}, max {sizes[-1] / 1e3 if sizes else 0:.1f} kB")
print(f"buildings  {nb} (mosques {mosques}, sheds {sheds}, storeys known {storeys}); vertices {nv} (avg {nv / max(nb, 1):.1f}, max {kmax}); "
      f"height {hmin}-{hmax} m; ids shared by >1 building {sum(c for c in ids.values() if c > 1)} (crc32 collisions)")
print("heights    " + ", ".join(f"{b * 3.2:.0f}-{(b + 1) * 3.2:.0f}m:{hist_h[b]}" if b < 12 else f">=38m:{hist_h[b]}" for b in sorted(hist_h)))
print(f"overhang   footprints reach at most {max(max_over, 0):.1f} m past the bbox")
print(f"base.json  {os.path.getsize(base_path) / 1e6:.2f} MB; fields {len(need & set(base))}/{len(need)} of dhaka.json (minus buildings, mosques)"
      + (f"; extra fields {extra_keys}" if extra_keys else ""))
print(f"           roads {len(R)} (raised {sum(1 for h in RH if h)}, named {sum(1 for i in RI if i[3] >= 0)}), roadNames {len(RN)} "
      f"(with Bangla {sum(1 for n in RN if n[1])}), water {len(base['water'])}, green {len(base['green'])}, rail {len(base['rail'])}, "
      f"metro {len(base['metro'])}, metroStations {len(base['metroStations'])}, pois {len(base['pois'])}, labels {len(base['labels'])} {dict(kinds)}")
print("OK" if not errors else f"FAILED: {len(errors)} problems")
sys.exit(1 if errors else 0)
