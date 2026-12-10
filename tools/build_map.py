"""Convert raw OpenStreetMap Overpass JSON for central Dhaka into a compact game map.

Usage: python -I tools/build_map.py game/dhaka.json data/raw/tile_*.json
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json, math, sys, zlib

dst, srcs = sys.argv[1], sys.argv[2:]
S, W, N, E = 23.700, 90.368, 23.800, 90.428
LAT0, LON0 = (S + N) / 2, (W + E) / 2
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0

def proj(lat, lon):
    return (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))

HALF_X = (E - W) / 2 * KX
HALF_Z = (N - S) / 2 * KZ

els, _seen = [], set()
for src in srcs:
    for e in json.load(open(src, encoding="utf-8"))["elements"]:
        k = (e["type"], e["id"])
        if k in _seen:
            # keep the copy that carries tags/geometry
            continue
        _seen.add(k); els.append(e)
nodes = {e["id"]: (e["lat"], e["lon"]) for e in els if e["type"] == "node"}
ways = {e["id"]: e for e in els if e["type"] == "way"}

def way_pts(w):
    out = []
    for nid in w.get("nodes", []):
        if nid in nodes:
            out.append(proj(*nodes[nid]))
    return out

def inside(p, m=0):
    return abs(p[0]) <= HALF_X + m and abs(p[1]) <= HALF_Z + m

def flat(pts):
    r = []
    for x, z in pts:
        r += [x, z]
    return r

BN_NAMES = {}
def is_bengali(x):
    return any("ঀ" <= ch <= "৿" for ch in x)
def name_of(t):
    n = t.get("name:en") or t.get("name") or ""
    bn = t.get("name:bn") or (t.get("name") if is_bengali(t.get("name", "")) else "")
    if n and bn:
        BN_NAMES[n] = bn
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

buildings, roads, water, green, rail, pois, labels, mosques, metro, metro_st = [], [], [], [], [], [], [], [], [], []
# road class codes used by the game
CLS = {"motorway": 0, "motorway_link": 0, "trunk": 1, "trunk_link": 1, "primary": 2, "primary_link": 2,
       "secondary": 3, "secondary_link": 3, "tertiary": 4, "tertiary_link": 4, "unclassified": 5, "residential": 5,
       "living_street": 5, "service": 6, "pedestrian": 7, "footway": 7, "path": 7, "steps": 7, "construction": 8}
road_info, road_names, name_idx, road_meta = [], [], {}, []

def h01(i):
    return (zlib.crc32(str(i).encode()) & 0xffff) / 0xffff

for w in ways.values():
    t = w.get("tags")
    if not t:
        continue
    pts = way_pts(w)
    if len(pts) < 2:
        continue
    if "building" in t:
        ring = simplify_ring(pts)
        if len(ring) < 3:
            continue
        cx = sum(p[0] for p in ring) / len(ring); cz = sum(p[1] for p in ring) / len(ring)
        if not inside((cx, cz)):
            continue
        if abs(area(ring)) < 6:
            continue
        lv = t.get("building:levels", "")
        try:
            levels = max(1, min(40, float(lv.split(";")[0])))
        except ValueError:
            r = h01(w["id"])
            levels = 2 + int(r * r * 8)  # Dhaka: mostly 2-6 storeys, some taller
        if t.get("building") in ("roof", "shed", "hut", "kiosk", "garage"):
            levels = 1
        if abs(area(ring)) > 2500 and "building:levels" not in t:
            levels = max(levels, 4)
        if area(ring) > 0:  # make winding consistent (clockwise in x/z screen space)
            ring = ring[::-1]
        buildings.append([round(levels * 3.2, 1)] + flat(ring))
        if t.get("building") == "mosque" or (t.get("amenity") == "place_of_worship" and t.get("religion", "muslim") == "muslim"):
            mosques.append(len(buildings) - 1)
    elif "highway" in t and t["highway"] in ROAD_W:
        if not any(inside(p, 60) for p in pts):
            continue
        hw = t["highway"]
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
        flags = (1 if oneway else 0) | (2 if bridge and layer >= 0 else 0) | (4 if hw.endswith("_link") else 0)             | (8 if layer < 0 or t.get("tunnel") not in (None, "no") else 0) | (16 if hw == "steps" else 0)             | (32 if t.get("service") in ("alley", "driveway", "parking_aisle") else 0)
        n = name_of(t)
        ni = -1
        if n:
            if n not in name_idx:
                name_idx[n] = len(road_names); road_names.append([n, BN_NAMES.get(n, "")])
            ni = name_idx[n]
        roads.append([wd] + flat(pts))
        road_info.append([CLS[hw], flags, lanes, ni, layer])
        road_meta.append(([nid for nid in w.get("nodes", []) if nid in nodes], hw, bridge and layer >= 0, max(layer, 1)))
        if n and t["highway"] in ("trunk", "primary", "secondary") and len(pts) > 3:
            mid = pts[len(pts) // 2]
            if inside(mid):
                labels.append([mid[0], mid[1], "road", n])
    elif t.get("railway") == "rail":
        rail.append(flat(pts))
    elif t.get("railway") in ("subway", "light_rail", "monorail") and t.get("tunnel") in (None, "no") and any(inside(p, 200) for p in pts):
        try:
            layer = int(str(t.get("layer", "3")).split(";")[0])
        except ValueError:
            layer = 3
        # Dhaka MRT Line 6 runs on a viaduct about 12.5 m up; higher layers climb over flyovers
        metro.append({"h": 12.5, "layer": layer,
                      "name": [name_of(t), BN_NAMES.get(name_of(t), "")], "pts": flat(pts)})
    elif t.get("natural") == "water" or "water" in t or t.get("waterway") == "riverbank":
        ring = simplify_ring(pts)
        if len(ring) >= 3 and pts[0] == pts[-1]:
            water.append(flat(ring))
            n = name_of(t)
            if n and abs(area(ring)) > 3000:
                c = ring[len(ring) // 2]
                labels.append([round(sum(p[0] for p in ring)/len(ring),1), round(sum(p[1] for p in ring)/len(ring),1), "water", n])
    elif t.get("leisure") in ("park", "garden", "pitch", "playground", "stadium") or \
            t.get("landuse") in ("grass", "recreation_ground", "cemetery", "forest"):
        ring = simplify_ring(pts)
        if len(ring) >= 3 and pts[0] == pts[-1]:
            green.append(flat(ring))
            n = name_of(t)
            if n and abs(area(ring)) > 8000:
                labels.append([round(sum(p[0] for p in ring)/len(ring),1), round(sum(p[1] for p in ring)/len(ring),1), "park", n])
    if t.get("amenity") in ("university", "hospital", "college") and name_of(t) and "building" not in t:
        ring = simplify_ring(pts)
        if ring:
            cx = sum(p[0] for p in ring)/len(ring); cz = sum(p[1] for p in ring)/len(ring)
            if inside((cx, cz)):
                labels.append([round(cx,1), round(cz,1), "place", name_of(t)])

# water multipolygon relations (e.g. lakes split into several ways)
for e in els:
    if e["type"] == "relation" and (e.get("tags", {}).get("natural") == "water" or "water" in e.get("tags", {})):
        segs = [way_pts(ways[m["ref"]]) for m in e.get("members", [])
                if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in ways]
        for ring in join_rings(segs):
            ring = simplify_ring(ring)
            if len(ring) >= 3:
                water.append(flat(ring))
        n = name_of(e["tags"])
        if n and segs:
            allp = [p for s in segs for p in s]
            labels.append([round(sum(p[0] for p in allp)/len(allp),1), round(sum(p[1] for p in allp)/len(allp),1), "water", n])

# ---- deck heights: bridges rise to their layer height, ramping down where they meet ground roads
import collections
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
road_pts = [[(r[i], r[i + 1]) for i in range(1, len(r), 2)] for r in roads]
node_roads = collections.defaultdict(set)
for ri, (ids, hw, br, lay) in enumerate(road_meta):
    for nid in ids:
        node_roads[nid].add(ri)
road_h = [None] * len(roads)
node_h = {}
for ri, (ids, hw, br, lay) in enumerate(road_meta):
    if not br or len(ids) != len(road_pts[ri]):
        continue
    H, grade = deck_height(hw, lay), (0.55 if hw in FOOT else 0.07)
    ends = []
    for nid in (ids[0], ids[-1]):  # an end is elevated if another bridge continues from it
        ends.append(any(o != ri and road_meta[o][2] for o in node_roads[nid]))
    cl = cumlen(road_pts[ri]); L = cl[-1]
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
    if br or len(ids) != len(road_pts[ri]):
        continue
    touch = [(k, node_h[nid]) for k, nid in enumerate(ids) if node_h.get(nid, 0) > 0.3]
    if not touch:
        continue
    grade = 0.6 if hw in FOOT else 0.07
    cl = cumlen(road_pts[ri])
    hs = [round(max([0.0] + [h - grade * abs(cl[i] - cl[k]) for k, h in touch]), 1) for i in range(len(ids))]
    if max(hs) > 0.3:
        road_h[ri] = hs
FOOD = {"restaurant", "cafe", "fast_food", "food_court", "marketplace"}
FOOD_SHOP = {"convenience", "supermarket", "bakery", "greengrocer", "grocery", "confectionery",
             "general", "kiosk", "butcher", "beverages", "tea", "dairy", "deli", "food", "seafood"}
MED = {"pharmacy", "hospital", "clinic", "doctors", "dentist"}
WATER_A = {"drinking_water", "water_point", "fountain"}
for e in els:
    if e["type"] != "node" or "tags" not in e:
        continue
    t = e["tags"]
    p = proj(e["lat"], e["lon"])
    if not inside(p):
        continue
    if t.get("railway") == "station" and t.get("station") in ("subway", "light_rail", "monorail"):
        nm = name_of(t)
        metro_st.append([p[0], p[1], nm, BN_NAMES.get(nm, "")])
        continue
    a, s = t.get("amenity"), t.get("shop")
    if t.get("place") in ("suburb", "neighbourhood", "quarter") and name_of(t):
        labels.append([p[0], p[1], "area", name_of(t)])
        continue
    kind = None
    if a == "fuel": kind = "p"
    elif a in FOOD or s in FOOD_SHOP: kind = "f"
    elif a in MED or s in ("chemist", "medical_supply"): kind = "m"
    elif a in WATER_A: kind = "w"
    elif s in ("hardware", "doityourself", "electronics", "mobile_phone", "car_parts", "motorcycle", "bicycle", "trade"): kind = "s"
    elif a or s: kind = "g"
    if kind:
        n = name_of(t)
        pois.append([p[0], p[1], kind, n[:40], BN_NAMES.get(n, "")[:40] if n else ""])

# de-duplicate labels by name
seen, lab2 = set(), []
for l in labels:
    k = l[3].strip().lower()
    if k and k not in seen:
        seen.add(k); lab2.append(l + [BN_NAMES.get(l[3], "")])

def ll(lat, lon):
    return list(proj(lat, lon))
spots = {
    "rahim": ll(23.7431, 90.3770), "nusrat": ll(23.7385, 90.3955), "babul": ll(23.7512, 90.3932),
    "sumon": ll(23.7605, 90.3992), "imran": ll(23.7944, 90.4142), "ayesha": ll(23.7190, 90.3878),
    "ghat": ll(23.7062, 90.4093),
}
out = {
    "spots": spots,
    "attribution": "Map data (c) OpenStreetMap contributors, ODbL",
    "bbox": [S, W, N, E],
    "half": [round(HALF_X, 1), round(HALF_Z, 1)],
    "buildings": buildings, "mosques": mosques, "roads": roads,
    "metro": metro, "metroStations": metro_st,
    "roadInfo": road_info, "roadNames": road_names, "roadH": [h if h and max(h) > 0.3 else 0 for h in road_h], "water": water, "green": green,
    "rail": rail, "pois": pois, "labels": lab2,
}
with open(dst, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print("metro ways", len(metro), "metro stations", len(metro_st), "raised roads", sum(1 for h in road_h if h and max(h) > 0.3), "road names", len(road_names), "mosques", len(mosques), "buildings", len(buildings), "roads", len(roads), "water", len(water), "green", len(green),
      "rail", len(rail), "pois", len(pois), "labels", len(lab2), "half", out["half"])
