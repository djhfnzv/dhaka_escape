"""Shrink the streamed world (game/world/) to half size on the ground: every x and z is multiplied by SCALE
around the map's origin, heights stay as they are.

Usage: python -I tools/scale_world.py [--dir DIR]   (default game/world; run it once, after tools/build_world.py)

What changes, everything else is copied as is:
- manifest.json: half x SCALE, tileSize x SCALE (tile (ix, iz) keeps its name and its buildings), "scale": SCALE
- base.json: road, metro, rail, water and green points; metro stations, POIs, labels, spots, half. Road widths
  shrink too, but never below MIN_W for traffic roads or MIN_FOOT for footways. Deck heights (roadH) and the
  metro's rail height stay.
- b/{ix}_{iz}.bin: tile origin and building vertices (decimetres, halved). Heights, flags and ids stay.
  Vertices that round onto the one before are dropped; a building left with fewer than 3 is dropped.
The output is written next to DIR first and renamed into place. A manifest that already has "scale" is refused.
"""
import json, os, shutil, struct, sys, time

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
args = sys.argv[1:]
DIR = os.path.join(ROOT, "game", "world")
if args[:1] == ["--dir"]:
    DIR = os.path.abspath(args[1])
SCALE = 0.5
MIN_W, MIN_FOOT = 3.6, 1.5

man = json.load(open(os.path.join(DIR, "manifest.json"), encoding="utf-8"))
if man.get("scale"):
    sys.exit(f"{DIR} is already scaled ({man['scale']})")
TS0 = man["tileSize"]; TS = TS0 * SCALE
TMP = DIR + ".scaling"
shutil.rmtree(TMP, ignore_errors=True)
os.makedirs(os.path.join(TMP, "b"))

s = lambda v: round(v * SCALE, 2)
def pts(a):
    return [s(v) for v in a]

# ---- base.json
base = json.load(open(os.path.join(DIR, man.get("base", "base.json")), encoding="utf-8"))
roads = []
for r, ri in zip(base["roads"], base["roadInfo"]):
    w = r[0]; floor = MIN_FOOT if ri[0] == 7 else MIN_W
    roads.append([round(max(w * SCALE, min(w, floor)), 2)] + pts(r[1:]))
base["roads"] = roads
for k in ("water", "green", "rail"):
    base[k] = [pts(a) for a in base[k]]
for m in base["metro"]:
    m["pts"] = pts(m["pts"])
for k in ("metroStations", "pois", "labels"):
    base[k] = [[s(a[0]), s(a[1])] + list(a[2:]) for a in base[k]]
# footbridges (class 7 with deck heights) keep their height but now have half the run. Over the network of footbridge
# ways (joined where they share a vertex), cap every vertex at the height of the nearest near-ground vertex (under
# 1 m) plus FOOT_GRADE times the walking distance to it, so the stairs stay climbable and joins stay level (a short
# bridge comes out lower).
import heapq
FOOT_GRADE = 0.6
def fix_foot(base):
    ids = [i for i, ri in enumerate(base["roadInfo"]) if ri[0] == 7 and base["roadH"][i]]
    key = lambda x, z: (round(x * 20), round(z * 20))
    adj, best = {}, {}
    for i in ids:
        p, H = base["roads"][i][1:], base["roadH"][i]
        for k in range(len(H)):
            a = key(p[2 * k], p[2 * k + 1])
            if H[k] < 1.0:
                best[a] = min(best.get(a, 1e9), H[k])
            if k:
                b = key(p[2 * k - 2], p[2 * k - 1]); w = FOOT_GRADE * ((p[2 * k] - p[2 * k - 2]) ** 2 + (p[2 * k + 1] - p[2 * k - 1]) ** 2) ** 0.5
                adj.setdefault(a, []).append((b, w)); adj.setdefault(b, []).append((a, w))
    q = [(h, a) for a, h in best.items()]; heapq.heapify(q)
    while q:
        h, a = heapq.heappop(q)
        if h > best.get(a, 1e9):
            continue
        for b, w in adj.get(a, []):
            if h + w < best.get(b, 1e9):
                best[b] = h + w; heapq.heappush(q, (h + w, b))
    for i in ids:
        p, H = base["roads"][i][1:], base["roadH"][i]
        base["roadH"][i] = [round(min(H[k], best.get(key(p[2 * k], p[2 * k + 1]), 1e9)), 2) for k in range(len(H))]
fix_foot(base)
base["spots"] = {k: [s(v[0]), s(v[1])] + list(v[2:]) for k, v in base["spots"].items()}
base["half"] = [s(v) for v in base["half"]]
base["scale"] = SCALE
with open(os.path.join(TMP, man.get("base", "base.json")), "w", encoding="utf-8") as f:
    json.dump(base, f, ensure_ascii=False, separators=(",", ":"))

# ---- building tiles
tiles, nb0, nb1 = [], 0, 0
for ix, iz, n, size in man["tiles"]:
    name = f"{ix}_{iz}.bin"
    data = open(os.path.join(DIR, "b", name), "rb").read()
    assert data[:4] == b"DKB1", name
    cnt = struct.unpack_from("<I", data, 4)[0]
    assert cnt == n, (name, cnt, n)
    o, out, kept = 16, bytearray(), 0
    for _ in range(cnt):
        h, fl, st, bid, k = struct.unpack_from("<HBBIH", data, o); o += 10
        vs = struct.unpack_from(f"<{2 * k}h", data, o); o += 4 * k
        ring = []
        for j in range(k):
            p = (round(vs[2 * j] * SCALE), round(vs[2 * j + 1] * SCALE))
            if not ring or p != ring[-1]:
                ring.append(p)
        while len(ring) > 1 and ring[0] == ring[-1]:
            ring.pop()
        if len(ring) < 3:
            continue
        a2 = sum(ring[j][0] * ring[(j + 1) % len(ring)][1] - ring[(j + 1) % len(ring)][0] * ring[j][1] for j in range(len(ring)))
        if a2 >= 0:  # collapsed to a line (or flipped by rounding): drop it
            continue
        out += struct.pack("<HBBIH", h, fl, st, bid, len(ring))
        out += struct.pack(f"<{2 * len(ring)}h", *[c for p in ring for c in p])
        kept += 1
    assert o == len(data), name
    nb0 += cnt; nb1 += kept
    blob = b"DKB1" + struct.pack("<Iff", kept, ix * TS, iz * TS) + bytes(out)
    with open(os.path.join(TMP, "b", name), "wb") as f:
        f.write(blob)
    tiles.append([ix, iz, kept, len(blob)])

man["half"] = [s(v) for v in man["half"]]
man["tileSize"] = TS
man["scale"] = SCALE
man["tiles"] = tiles
with open(os.path.join(TMP, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(man, f, separators=(",", ":"))

OLD = DIR + ".unscaled"
shutil.rmtree(OLD, ignore_errors=True)
def rename(a, b):  # Windows: a virus scanner or indexer may hold a fresh folder for a moment
    for i in range(20):
        try:
            return os.rename(a, b)
        except PermissionError:
            if i == 19:
                raise
            time.sleep(0.5)
rename(DIR, OLD)
rename(TMP, DIR)
shutil.rmtree(OLD)
print(f"scaled x{SCALE}: {len(tiles)} tiles, buildings {nb0} -> {nb1}, half {man['half']}, tile size {TS}")
