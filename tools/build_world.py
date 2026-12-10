"""Build the streaming world for all of Dhaka (see docs/ENGINE.md) from raw OpenStreetMap Overpass JSON.

Usage: python -I tools/build_world.py [--out DIR] [input.json ...]
        (with no inputs it reads every raw file below; --out is for tests, default game/world)
Reads   data/raw/tile_*.json, data/raw_full/cell_*.json and metro.json from either folder
        (files still being downloaded end in .part and are ignored).
Writes  game/world/manifest.json, game/world/base.json and game/world/b/{ix}_{iz}.bin, atomically:
        everything is written to data/.world_tmp first and then renamed into place.
Re-runnable: run it again whenever more cells have been downloaded.

The map logic (projection, road classes, widths, flags, names with Bangla, deck heights, metro, POIs,
labels, spots, mosques, building heights) is the same as tools/build_map.py, which stays as the builder
for the old single-file map. Differences, all needed for the bigger input:
- Files are parsed one at a time and only what is needed is kept. Each Overpass file is self-contained
  (`>` pulls in every node of every way and member of every relation), so ways are turned into game
  data while their file is loaded.
- Elements are de-duplicated by (type, id); the copy with tags wins, and among tagged copies the one
  from the file with the newest Overpass timestamp. Road nodes keep one coordinate for the whole run, so
  roads from different files still meet at exactly equal vertices.
- Output order is by OSM id (ways, then relations, then nodes, as in build_map.py), so it does not
  depend on which files have been downloaded or in what order.
- Bangla names are resolved after everything is read, so every road name sees every name:bn.
Map data (c) OpenStreetMap contributors, ODbL.
"""
import collections, gc, glob, json, math, os, re, shutil, struct, sys, time, zlib
from array import array

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW, RAW_FULL = os.path.join(ROOT, "data", "raw"), os.path.join(ROOT, "data", "raw_full")
args = sys.argv[1:]
OUT = os.path.join(ROOT, "game", "world")
TMP = os.path.join(ROOT, "data", ".world_tmp")
OLD = os.path.join(ROOT, "data", ".world_old")
if args[:1] == ["--out"]:
    OUT = os.path.abspath(args[1]); TMP, OLD = OUT + ".tmp", OUT + ".old"; args = args[2:]
TILE = 500                      # building tile size in metres
TILE_DM = TILE * 10
ATTRIBUTION = "Map data (c) OpenStreetMap contributors, ODbL"

# Projection: identical to build_map.py (computed the same way, so it matches bit for bit) so saves and spots stay valid.
LAT0, LON0 = (23.700 + 23.800) / 2, (90.368 + 90.428) / 2     # 23.750, 90.398
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0

# Cell grid of tools/fetch_full.py (used to work out the area a split sub-cell belongs to).
G_SOUTH, G_NORTH, G_WEST, G_EAST, G_DLAT, G_DLON = 23.680, 23.890, 90.340, 90.470, 0.015, 0.065
T0 = time.time()

def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)

def peak_mb():
    """Peak resident memory of this process in MB (-1 if unknown)."""
    try:
        import ctypes
        from ctypes import wintypes
        class PMC(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + \
                       [(n, ctypes.c_size_t) for n in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                        "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        k32.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PMC), wintypes.DWORD]
        pmc = PMC(); pmc.cb = ctypes.sizeof(PMC)
        if k32.K32GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb):
            return pmc.PeakWorkingSetSize / 2 ** 20
    except Exception:
        pass
    try:
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    except Exception:
        return -1

# ------------------------------------------------------------------ inputs and their areas
BBOX_RE = re.compile(r"\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)")

def file_area(path):
    """(S, W, N, E) of the area a raw file was queried for, or None for metro.json."""
    name, d = os.path.basename(path), os.path.dirname(path)
    m = re.fullmatch(r"tile_(\d+\.\d+)\.json", name)
    if m:  # tools/fetch_map.py strip; its query is saved next to it as q_<south>.txt
        q = os.path.join(d, f"q_{m.group(1)}.txt")
        if os.path.exists(q):
            mm = BBOX_RE.search(open(q, encoding="utf-8").read())
            if mm:
                return tuple(float(v) for v in mm.groups())
        s = float(m.group(1))
        return (s, 90.368, round(s + 0.025, 4), 90.428)
    m = re.fullmatch(r"cell_(\d+\.(\d+))_(\d+\.\d+)\.json", name)
    if m:  # tools/fetch_full.py cell; sub-cells (4 decimals) of a split cell report their parent's north-east corner
        s, w = float(m.group(1)), float(m.group(3))
        if len(m.group(2)) > 3:
            ps = G_SOUTH + math.floor((s - G_SOUTH) / G_DLAT + 1e-9) * G_DLAT
            pw = G_WEST + math.floor((w - G_WEST) / G_DLON + 1e-9) * G_DLON
        else:
            ps, pw = s, w
        return (s, w, round(min(ps + G_DLAT, G_NORTH), 4), round(min(pw + G_DLON, G_EAST), 4))
    return None

def osm_timestamp(path):
    with open(path, "rb") as f:
        head = f.read(600).decode("utf-8", "replace")
    m = re.search(r'"timestamp_osm_base"\s*:\s*"([^"]+)"', head)
    return m.group(1) if m else ""

if args:
    srcs = [os.path.abspath(p) for p in args]
else:
    srcs = sorted(glob.glob(os.path.join(RAW, "tile_*.json")) + glob.glob(os.path.join(RAW_FULL, "cell_*.json")))
    srcs += [p for p in (os.path.join(RAW_FULL, "metro.json"), os.path.join(RAW, "metro.json")) if os.path.exists(p)]
srcs = [p for p in srcs if not p.endswith(".part")]
if not srcs:
    sys.exit("no input files")
areas = [a for a in map(file_area, srcs) if a]
S, W = min(a[0] for a in areas), min(a[1] for a in areas)
N, E = max(a[2] for a in areas), max(a[3] for a in areas)
# newest data first: the first tagged copy of an element wins
srcs.sort(key=lambda p: (osm_timestamp(p), p), reverse=True)

def proj(lat, lon):
    return (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))

XW, XE = (W - LON0) * KX, (E - LON0) * KX       # bounds of the union of the input areas, in metres
ZN, ZS = -(N - LAT0) * KZ, -(S - LAT0) * KZ
HALF_X, HALF_Z = max(abs(XW), abs(XE)), max(abs(ZN), abs(ZS))

def inside(p, m=0):
    return XW - m <= p[0] <= XE + m and ZN - m <= p[1] <= ZS + m

def flat(pts):
    r = []
    for x, z in pts:
        r += [x, z]
    return r

# ------------------------------------------------------------------ helpers shared with build_map.py
NAME_PAIRS = []   # (order key, en, bn): resolved into BN_NAMES once everything is read
def is_bengali(x):
    return any("ঀ" <= ch <= "৿" for ch in x)
def name_of(t, key=None):
    n = t.get("name:en") or t.get("name") or ""
    bn = t.get("name:bn") or (t.get("name") if is_bengali(t.get("name", "")) else "")
    if n and bn and key is not None:
        NAME_PAIRS.append((key, n, bn))
    return n

def simplify_ring(pts):
    # drop closing dup + consecutive near-duplicates
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) + abs(p[1] - out[-1][1]) > 0.3:
            out.append(p)
    return out

def area(pts):
    a = 0
    for i in range(len(pts)):
        x0, z0 = pts[i]; x1, z1 = pts[(i + 1) % len(pts)]
        a += x0 * z1 - x1 * z0
    return a / 2

def join_rings(segs):
    """Join open way segments into closed rings (for multipolygon relations)."""
    segs = [s[:] for s in segs if len(s) > 1]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]: cur += s[1:]
                elif s[-1] == cur[-1]: cur += s[::-1][1:]
                elif s[-1] == cur[0]: cur = s[:-1] + cur
                elif s[0] == cur[0]: cur = s[::-1][:-1] + cur
                else: continue
                segs.pop(i); changed = True; break
        if len(cur) >= 4:
            rings.append(cur)
    return rings

ROAD_W = {"motorway": 14, "trunk": 14, "primary": 12, "secondary": 10, "tertiary": 8,
          "motorway_link": 8, "trunk_link": 8, "primary_link": 8, "secondary_link": 7,
          "tertiary_link": 6, "unclassified": 6, "residential": 6, "living_street": 5,
          "service": 4, "pedestrian": 4, "footway": 2.5, "path": 2, "steps": 2.5,
          "construction": 6}
# road class codes used by the game
CLS = {"motorway": 0, "motorway_link": 0, "trunk": 1, "trunk_link": 1, "primary": 2, "primary_link": 2,
       "secondary": 3, "secondary_link": 3, "tertiary": 4, "tertiary_link": 4, "unclassified": 5, "residential": 5,
       "living_street": 5, "service": 6, "pedestrian": 7, "footway": 7, "path": 7, "steps": 7, "construction": 8}
SHED = ("roof", "shed", "hut", "kiosk", "garage")   # one-storey: no shopfront band
FOOD = {"restaurant", "cafe", "fast_food", "food_court", "marketplace"}
FOOD_SHOP = {"convenience", "supermarket", "bakery", "greengrocer", "grocery", "confectionery",
             "general", "kiosk", "butcher", "beverages", "tea", "dairy", "deli", "food", "seafood"}
MED = {"pharmacy", "hospital", "clinic", "doctors", "dentist"}
WATER_A = {"drinking_water", "water_point", "fountain"}
# only these tags are read; the rest are dropped as soon as a file is parsed
KEEP_TAGS = {"building", "building:levels", "amenity", "religion", "highway", "oneway", "lanes", "bridge", "layer",
             "tunnel", "service", "name", "name:en", "name:bn", "railway", "natural", "water", "waterway", "leisure",
             "landuse", "shop", "place", "station"}

def h01(i):
    return (zlib.crc32(str(i).encode()) & 0xffff) / 0xffff

# ------------------------------------------------------------------ accumulated game data (each item carries its OSM id for ordering)
tiles = collections.defaultdict(list)          # (ix, iz) -> [(way id, record bytes)]
roads = []          # (way id, width, pts, cls, flags, lanes, name, layer, node ids, hw, raised, layer>=1)
water, water_rel, green, rail, metro = [], [], [], [], []
pois, metro_st, labels = [], [], []            # labels: (order key, x, z, kind, name)
road_ll = {}        # node id -> (lat, lon) for every road node, first (newest) copy
done_ways, done_rels, done_nodes = set(), set(), set()
cnt = collections.Counter()

def building(wid, t, pts):
    ring = simplify_ring(pts)
    if len(ring) < 3:
        cnt["bld_degenerate"] += 1; return
    cx = sum(p[0] for p in ring) / len(ring); cz = sum(p[1] for p in ring) / len(ring)
    if not inside((cx, cz)):
        cnt["bld_outside"] += 1; return
    a = area(ring)
    if abs(a) < 6:
        cnt["bld_tiny"] += 1; return
    lv = t.get("building:levels", "")
    storeys = 0
    try:
        levels = max(1, min(40, float(lv.split(";")[0])))
        storeys = int(round(levels))
    except ValueError:
        r = h01(wid)
        levels = 2 + int(r * r * 8)  # Dhaka: mostly 2-6 storeys, some taller
    shed = t.get("building") in SHED
    if shed:
        levels = 1; storeys = 1
    if abs(a) > 2500 and "building:levels" not in t:
        levels = max(levels, 4)
    if a > 0:  # make winding consistent (clockwise in x/z screen space)
        ring = ring[::-1]
    h = round(levels * 3.2, 1)
    mosque = t.get("building") == "mosque" or (t.get("amenity") == "place_of_worship" and t.get("religion", "muslim") == "muslim")
    k = len(ring)
    if k > 4096:
        cnt["bld_too_many_vertices"] += 1; return
    X = [round(p[0] * 10) for p in ring]; Z = [round(p[1] * 10) for p in ring]
    # tile of the centroid, in exact integer decimetres (check_world.py repeats this)
    ix, iz = sum(X) // (TILE_DM * k), sum(Z) // (TILE_DM * k)
    x0, z0 = ix * TILE_DM, iz * TILE_DM
    v = array("h")
    for x, z in zip(X, Z):
        dx, dz = x - x0, z - z0
        if not (-32768 <= dx <= 32767 and -32768 <= dz <= 32767):
            cnt["bld_too_big_for_i16"] += 1; return   # a footprint reaching > 3 km past its tile: broken data
        v.append(dx); v.append(dz)
    if sys.byteorder != "little":
        v.byteswap()
    hd = round(h * 10)
    assert 0 < hd <= 0xffff and 3 <= k <= 4096
    rec = struct.pack("<HBBIH", hd, (1 if mosque else 0) | (2 if shed else 0), min(storeys, 255),
                      zlib.crc32(str(wid).encode()), k) + v.tobytes()
    tiles[(ix, iz)].append((wid, rec))
    cnt["buildings"] += 1
    if mosque: cnt["mosques"] += 1
    if shed: cnt["sheds"] += 1
    if storeys: cnt["storeys_known"] += 1

def way(wid, t, nids, fn):
    ids = [nid for nid in nids if nid in fn]
    if len(ids) < 2:
        return
    hw = t.get("highway")
    if "building" not in t and hw in ROAD_W:
        pts = [proj(*road_ll.setdefault(nid, fn[nid])) for nid in ids]
    else:
        pts = [proj(*fn[nid]) for nid in ids]
    key = (0, wid)
    if "building" in t:
        building(wid, t, pts)
    elif hw in ROAD_W:
        if not any(inside(p, 60) for p in pts):
            return
        oneway = t.get("oneway") in ("yes", "1", "true") or hw == "motorway"
        try:
            lanes = int(str(t.get("lanes", "0")).split(";")[0])
        except ValueError:
            lanes = 0
        wd = ROAD_W[hw]
        if lanes and CLS[hw] <= 5:
            wd = max(3.2, round(lanes * 3.3 + (0 if oneway else 0.8), 1))
        elif oneway and CLS[hw] <= 4:  # one carriageway of a divided road
            wd = round(wd * 0.62, 1)
        bridge = t.get("bridge") not in (None, "no")
        try:
            layer = int(str(t.get("layer", "0")).split(";")[0])
        except ValueError:
            layer = 0
        flags = (1 if oneway else 0) | (2 if bridge and layer >= 0 else 0) | (4 if hw.endswith("_link") else 0) \
            | (8 if layer < 0 or t.get("tunnel") not in (None, "no") else 0) | (16 if hw == "steps" else 0) \
            | (32 if t.get("service") in ("alley", "driveway", "parking_aisle") else 0)
        n = name_of(t, key)
        roads.append((wid, wd, flat(pts), CLS[hw], flags, lanes, n, layer, array("q", ids), hw, bridge and layer >= 0, max(layer, 1)))
        if n and hw in ("trunk", "primary", "secondary") and len(pts) > 3:
            mid = pts[len(pts) // 2]
            if inside(mid):
                labels.append(((0, wid, 0), mid[0], mid[1], "road", n))
    elif t.get("railway") == "rail":
        rail.append((wid, flat(pts)))
    elif t.get("railway") in ("subway", "light_rail", "monorail") and t.get("tunnel") in (None, "no") and any(inside(p, 200) for p in pts):
        try:
            layer = int(str(t.get("layer", "3")).split(";")[0])
        except ValueError:
            layer = 3
        # Dhaka MRT Line 6 runs on a viaduct about 12.5 m up; higher layers climb over flyovers
        metro.append((wid, layer, name_of(t, key), flat(pts)))
    elif t.get("natural") == "water" or "water" in t or t.get("waterway") == "riverbank":
        ring = simplify_ring(pts)
        if len(ring) >= 3 and pts[0] == pts[-1]:
            water.append((wid, flat(ring)))
            n = name_of(t, key)
            if n and abs(area(ring)) > 3000:
                labels.append(((0, wid, 1), round(sum(p[0] for p in ring)/len(ring),1), round(sum(p[1] for p in ring)/len(ring),1), "water", n))
    elif t.get("leisure") in ("park", "garden", "pitch", "playground", "stadium") or \
            t.get("landuse") in ("grass", "recreation_ground", "cemetery", "forest"):
        ring = simplify_ring(pts)
        if len(ring) >= 3 and pts[0] == pts[-1]:
            green.append((wid, flat(ring)))
            n = name_of(t, key)
            if n and abs(area(ring)) > 8000:
                labels.append(((0, wid, 1), round(sum(p[0] for p in ring)/len(ring),1), round(sum(p[1] for p in ring)/len(ring),1), "park", n))
    if t.get("amenity") in ("university", "hospital", "college") and name_of(t, key) and "building" not in t:
        ring = simplify_ring(pts)
        if ring:
            cx = sum(p[0] for p in ring)/len(ring); cz = sum(p[1] for p in ring)/len(ring)
            if inside((cx, cz)):
                labels.append(((0, wid, 2), round(cx,1), round(cz,1), "place", name_of(t)))

def relation(rid, t, members, fw, fn):
    # water multipolygon relations (e.g. lakes split into several ways)
    def way_pts(nids):
        return [proj(*fn[nid]) for nid in nids if nid in fn]
    segs = [way_pts(fw[m["ref"]]) for m in members
            if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in fw]
    for ring in join_rings(segs):
        ring = simplify_ring(ring)
        if len(ring) >= 3:
            water_rel.append((rid, flat(ring)))
    n = name_of(t, (1, rid))
    if n and segs:
        allp = [p for s in segs for p in s]
        if allp:
            labels.append(((1, rid, 0), round(sum(p[0] for p in allp)/len(allp),1), round(sum(p[1] for p in allp)/len(allp),1), "water", n))

def node(nid, t, lat, lon):
    p = proj(lat, lon)
    if not inside(p):
        return
    key = (2, nid)
    if t.get("railway") == "station" and t.get("station") in ("subway", "light_rail", "monorail"):
        metro_st.append((nid, p[0], p[1], name_of(t, key)))
        return
    a, s = t.get("amenity"), t.get("shop")
    if t.get("place") in ("suburb", "neighbourhood", "quarter") and name_of(t, key):
        labels.append(((2, nid, 0), p[0], p[1], "area", name_of(t)))
        return
    kind = None
    if a == "fuel": kind = "p"
    elif a in FOOD or s in FOOD_SHOP: kind = "f"
    elif a in MED or s in ("chemist", "medical_supply"): kind = "m"
    elif a in WATER_A: kind = "w"
    elif s in ("hardware", "doityourself", "electronics", "mobile_phone", "car_parts", "motorcycle", "bicycle", "trade"): kind = "s"
    elif a or s: kind = "g"
    if kind:
        pois.append((nid, p[0], p[1], kind, name_of(t, key)))

def slim(tags):
    return {k: v for k, v in tags.items() if k in KEEP_TAGS}

# ------------------------------------------------------------------ read every file, one at a time
log(f"{len(srcs)} input files; area S {S} W {W} N {N} E {E}; half {HALF_X:.1f} x {HALF_Z:.1f} m")
t_read = time.time()
in_bytes = 0
for fi, src in enumerate(srcs):
    t1 = time.time()
    with open(src, "rb") as f:
        raw = f.read()
    in_bytes += len(raw)
    data = json.loads(raw); del raw
    if data.get("remark"):
        log("  WARNING", os.path.basename(src), "remark:", str(data["remark"])[:200])
    els = data.get("elements", []); del data
    fn, fw, tw, tr, tn = {}, {}, [], [], []
    for e in els:
        ty = e["type"]
        if ty == "node":
            fn[e["id"]] = (e["lat"], e["lon"])
            if "tags" in e:
                tn.append(e)
        elif ty == "way":
            fw[e["id"]] = e.get("nodes", [])
            if e.get("tags"):
                tw.append(e)
        elif ty == "relation":
            tr.append(e)
    nel = len(els); del els
    for e in tw:
        wid = e["id"]
        if wid in done_ways:
            cnt["dup_ways"] += 1; continue
        done_ways.add(wid)
        way(wid, slim(e["tags"]), e.get("nodes", []), fn)
    for e in tr:
        rid, t = e["id"], e.get("tags", {})
        if not (t.get("natural") == "water" or "water" in t):
            continue
        if rid in done_rels:
            cnt["dup_relations"] += 1; continue
        done_rels.add(rid)
        relation(rid, slim(t), e.get("members", []), fw, fn)
    for e in tn:
        nid = e["id"]
        if nid in done_nodes:
            cnt["dup_nodes"] += 1; continue
        done_nodes.add(nid)
        node(nid, slim(e["tags"]), e["lat"], e["lon"])
    del fn, fw, tw, tr, tn
    gc.collect()
    log(f"  {fi + 1:2d}/{len(srcs)} {os.path.relpath(src, ROOT)}: {os.path.getsize(src) / 1e6:6.1f} MB, {nel:8d} elements, "
        f"{time.time() - t1:5.1f}s; buildings so far {cnt['buildings']}, roads {len(roads)}, peak {peak_mb():.0f} MB")
t_read = time.time() - t_read
del done_ways, done_rels, done_nodes, road_ll
gc.collect()

# ------------------------------------------------------------------ assemble base.json
t_asm = time.time()
NAME_PAIRS.sort(key=lambda r: r[0])
BN_NAMES = {}
for _, n, bn in NAME_PAIRS:
    BN_NAMES[n] = bn
del NAME_PAIRS
for lst in (roads, water, water_rel, green, rail, metro, pois, metro_st):
    lst.sort(key=lambda r: r[0])
labels.sort(key=lambda r: r[0])

road_list, road_info, road_names, name_idx, road_meta = [], [], [], {}, []
for wid, wd, fl, cls, flags, lanes, n, layer, ids, hw, br, lay in roads:
    ni = -1
    if n:
        if n not in name_idx:
            name_idx[n] = len(road_names); road_names.append([n, BN_NAMES.get(n, "")])
        ni = name_idx[n]
    road_list.append([wd] + fl)
    road_info.append([cls, flags, lanes, ni, layer])
    road_meta.append((ids, hw, br, lay))
del roads

# ---- deck heights: bridges rise to their layer height, ramping down where they meet ground roads
FOOT = {"pedestrian", "footway", "path", "steps"}
def deck_height(hw, layer):
    if hw in FOOT:
        return 5.5
    return 7.0 if layer <= 1 else 6.5 * layer + 1
def cumlen(pts):
    out = [0.0]
    for i in range(1, len(pts)):
        out.append(out[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    return out
def road_pts(ri):
    r = road_list[ri]
    return [(r[i], r[i + 1]) for i in range(1, len(r), 2)]
node_roads = collections.defaultdict(set)
for ri, (ids, hw, br, lay) in enumerate(road_meta):
    if br:  # only membership of raised decks is ever asked
        for nid in ids:
            node_roads[nid].add(ri)
road_h = [None] * len(road_list)
node_h = {}
for ri, (ids, hw, br, lay) in enumerate(road_meta):
    if not br:
        continue
    pts = road_pts(ri)
    if len(ids) != len(pts):
        continue
    H, grade = deck_height(hw, lay), (0.55 if hw in FOOT else 0.07)
    ends = []
    for nid in (ids[0], ids[-1]):  # an end is elevated if another bridge continues from it
        ends.append(any(o != ri and road_meta[o][2] for o in node_roads[nid]))
    cl = cumlen(pts); L = cl[-1]
    hs = []
    for sdist in cl:
        h = H
        if not ends[0]: h = min(h, sdist * grade)
        if not ends[1]: h = min(h, (L - sdist) * grade)
        hs.append(round(max(0.0, h), 1))
    road_h[ri] = hs
    for nid, h in zip(ids, hs):
        node_h[nid] = max(node_h.get(nid, 0), h)
for ri, (ids, hw, br, lay) in enumerate(road_meta):  # ground ways touching a raised deck become ramps or stairs
    if br:
        continue
    touch = [(k, node_h[nid]) for k, nid in enumerate(ids) if node_h.get(nid, 0) > 0.3]
    if not touch:
        continue
    pts = road_pts(ri)
    if len(ids) != len(pts):
        continue
    grade = 0.6 if hw in FOOT else 0.07
    cl = cumlen(pts)
    hs = [round(max([0.0] + [h - grade * abs(cl[i] - cl[k]) for k, h in touch]), 1) for i in range(len(ids))]
    if max(hs) > 0.3:
        road_h[ri] = hs
del road_meta, node_roads, node_h

seen, lab2 = set(), []   # de-duplicate labels by name
for _, x, z, kind, n in labels:
    k = n.strip().lower()
    if k and k not in seen:
        seen.add(k); lab2.append([x, z, kind, n, BN_NAMES.get(n, "")])

def ll(lat, lon):
    return list(proj(lat, lon))
spots = {
    "rahim": ll(23.7431, 90.3770), "nusrat": ll(23.7385, 90.3955), "babul": ll(23.7512, 90.3932),
    "sumon": ll(23.7605, 90.3992), "imran": ll(23.7944, 90.4142), "ayesha": ll(23.7190, 90.3878),
    "ghat": ll(23.7062, 90.4093),
}
bbox = [round(S, 4), round(W, 4), round(N, 4), round(E, 4)]
half = [round(HALF_X, 1), round(HALF_Z, 1)]
road_h_out = [h if h and max(h) > 0.3 else 0 for h in road_h]
base = {
    "world": True,
    "spots": spots,
    "attribution": ATTRIBUTION,
    "bbox": bbox,
    "half": half,
    "roads": road_list,
    "metro": [{"h": 12.5, "layer": layer, "name": [n, BN_NAMES.get(n, "")], "pts": fl} for _, layer, n, fl in metro],
    "metroStations": [[x, z, n, BN_NAMES.get(n, "")] for _, x, z, n in metro_st],
    "roadInfo": road_info, "roadNames": road_names, "roadH": road_h_out,
    "water": [r[1] for r in water] + [r[1] for r in water_rel], "green": [r[1] for r in green],
    "rail": [r[1] for r in rail],
    "pois": [[x, z, kind, n[:40], BN_NAMES.get(n, "")[:40] if n else ""] for _, x, z, kind, n in pois],
    "labels": lab2,
}
t_asm = time.time() - t_asm

# ------------------------------------------------------------------ write to a temp dir, then swap it in
t_write = time.time()
if os.path.exists(TMP):
    shutil.rmtree(TMP)
os.makedirs(os.path.join(TMP, "b"))
tile_list, total_bytes, largest = [], 0, (0, None, 0)
for (ix, iz) in sorted(tiles, key=lambda k: (k[1], k[0])):
    recs = tiles[(ix, iz)]
    recs.sort(key=lambda r: r[0])
    blob = b"DKB1" + struct.pack("<Iff", len(recs), float(ix * TILE), float(iz * TILE)) + b"".join(r[1] for r in recs)
    with open(os.path.join(TMP, "b", f"{ix}_{iz}.bin"), "wb") as f:
        f.write(blob)
    tile_list.append([ix, iz, len(recs), len(blob)])
    total_bytes += len(blob)
    if len(blob) > largest[0]:
        largest = (len(blob), (ix, iz), len(recs))
with open(os.path.join(TMP, "base.json"), "w", encoding="utf-8") as f:
    json.dump(base, f, ensure_ascii=False, separators=(",", ":"))
base_bytes = os.path.getsize(os.path.join(TMP, "base.json"))
manifest = {"version": 2, "attribution": ATTRIBUTION, "bbox": bbox, "half": half, "tileSize": TILE,
            "tiles": tile_list, "base": "base.json", "buildings": "b/{ix}_{iz}.bin"}
with open(os.path.join(TMP, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, separators=(",", ":"))

def retry(fn, *a):
    for i in range(10):  # Windows refuses to rename a folder while a file in it is open (e.g. being served)
        try:
            return fn(*a)
        except PermissionError:
            if i == 9: raise
            time.sleep(0.5)
if os.path.exists(OLD):
    shutil.rmtree(OLD)
if os.path.exists(OUT):
    retry(os.replace, OUT, OLD)
retry(os.replace, TMP, OUT)
if os.path.exists(OLD):
    shutil.rmtree(OLD, ignore_errors=True)
t_write = time.time() - t_write

# ------------------------------------------------------------------ summary
sizes = sorted(t[3] for t in tile_list)
def pct(p):
    return sizes[min(len(sizes) - 1, int(p * len(sizes)))] if sizes else 0
print()
print(f"inputs      {len(srcs)} files, {in_bytes / 1e6:.0f} MB; duplicates skipped: ways {cnt['dup_ways']}, nodes {cnt['dup_nodes']}, relations {cnt['dup_relations']}")
print(f"area        bbox {bbox}  half {half}")
print(f"buildings   {cnt['buildings']} (mosques {cnt['mosques']}, sheds {cnt['sheds']}, with storeys {cnt['storeys_known']}); "
      f"dropped: outside {cnt['bld_outside']}, tiny {cnt['bld_tiny']}, degenerate {cnt['bld_degenerate']}, "
      f">4096 vertices {cnt['bld_too_many_vertices']}, too big for i16 {cnt['bld_too_big_for_i16']}")
print(f"roads       {len(road_list)} (raised {sum(1 for h in road_h_out if h)}, names {len(road_names)})")
print(f"other       water {len(base['water'])}, green {len(base['green'])}, rail {len(base['rail'])}, metro ways {len(base['metro'])}, "
      f"metro stations {len(base['metroStations'])}, pois {len(base['pois'])}, labels {len(lab2)}")
print(f"tiles       {len(tile_list)} building tiles, {total_bytes / 1e6:.1f} MB total; size min {pct(0) / 1e3:.1f} kB, "
      f"median {pct(0.5) / 1e3:.1f} kB, p90 {pct(0.9) / 1e3:.1f} kB, max {largest[0] / 1e3:.1f} kB (tile {largest[1]}, {largest[2]} buildings)")
print(f"base.json   {base_bytes / 1e6:.1f} MB")
print(f"timings     read+convert {t_read:.0f}s, assemble {t_asm:.1f}s, write {t_write:.1f}s, total {time.time() - T0:.0f}s; peak memory {peak_mb():.0f} MB")
print(f"output      {OUT}")
