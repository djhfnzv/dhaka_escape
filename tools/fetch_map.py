"""Download the OpenStreetMap data for the game area (Old Dhaka to Gulshan) from the Overpass API.

Usage: python tools/fetch_map.py
Writes data/raw/tile_<south>.json, four horizontal strips of the area. The public Overpass server
is shared and often busy, so each tile is retried with growing waits. Then run tools/build_map.py.
Map data (c) OpenStreetMap contributors, ODbL.
"""
import os, time, urllib.parse, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "raw")
WEST, EAST = 90.368, 90.428
STRIPS = [(23.700, 23.725), (23.725, 23.750), (23.750, 23.775), (23.775, 23.800)]
URL = "https://overpass-api.de/api/interpreter"

QUERY = """[out:json][timeout:300];
(
  way["building"]({b});
  way["highway"]({b});
  way["natural"="water"]({b});
  relation["natural"="water"]({b});
  way["water"]({b});
  way["waterway"="riverbank"]({b});
  relation["water"]({b});
  way["leisure"~"park|garden|pitch|playground|stadium"]({b});
  way["landuse"~"grass|recreation_ground|cemetery|forest"]({b});
  way["railway"="rail"]({b});
  node["amenity"]({b});
  node["shop"]({b});
  node["place"]({b});
  way["amenity"~"university|school|hospital|place_of_worship|college|fuel"]["name"]({b});
);
out body;
>;
out skel qt;
"""

def fetch(south, north):
    bbox = f"{south},{WEST},{north},{EAST}"
    body = urllib.parse.urlencode({"data": QUERY.format(b=bbox)}).encode()
    req = urllib.request.Request(URL, data=body, headers={"User-Agent": "osm-game-prototype/0.1"})
    with urllib.request.urlopen(req, timeout=400) as r:
        return r.read()

# the metro (MRT Line 6 viaduct and stations) for the whole area in one small query
METRO = """[out:json][timeout:180];
(
  way["railway"~"subway|light_rail|monorail"]({b});
  node["railway"="station"]({b});
  node["public_transport"="station"]({b});
);
out body;
>;
out skel qt;
"""

def main():
    os.makedirs(OUT, exist_ok=True)
    for south, north in STRIPS:
        path = os.path.join(OUT, f"tile_{south:.3f}.json")
        if os.path.exists(path) and os.path.getsize(path) > 100_000:
            print("have", path); continue
        wait = 20
        for attempt in range(6):
            try:
                data = fetch(south, north)
                if len(data) < 10_000:  # the server answered with a "busy" message instead of data
                    raise RuntimeError(data[:120].decode(errors="replace"))
                with open(path, "wb") as f:
                    f.write(data)
                print(f"saved {path} ({len(data) / 1e6:.1f} MB)")
                break
            except Exception as e:
                print(f"strip {south}-{north}: attempt {attempt + 1} failed ({e}); retrying in {wait}s")
                time.sleep(wait); wait *= 2
        else:
            raise SystemExit(f"could not download strip {south}-{north}; try again later")
        time.sleep(5)
    mpath = os.path.join(OUT, "metro.json")
    if not (os.path.exists(mpath) and os.path.getsize(mpath) > 10_000):
        wait = 20
        for attempt in range(6):
            try:
                body = urllib.parse.urlencode({"data": METRO.format(b=f"{STRIPS[0][0]},{WEST},{STRIPS[-1][1]},{EAST}")}).encode()
                req = urllib.request.Request(URL, data=body, headers={"User-Agent": "osm-game-prototype/0.1"})
                data = urllib.request.urlopen(req, timeout=400).read()
                if len(data) < 2000:
                    raise RuntimeError(data[:120].decode(errors="replace"))
                open(mpath, "wb").write(data); print("saved", mpath); break
            except Exception as e:
                print(f"metro: attempt {attempt + 1} failed ({e}); retrying in {wait}s"); time.sleep(wait); wait *= 2
    print("done; now run: python tools/build_map.py game/dhaka.json data/raw/tile_*.json data/raw/metro.json")


if __name__ == "__main__":
    main()
