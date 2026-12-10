"""Download OpenStreetMap data for all of Dhaka (both city corporations) in small cells.

Usage: python tools/fetch_full.py
Writes data/raw_full/cell_<south>_<west>.json (about 30 cells) plus data/raw_full/metro.json.
Cells already downloaded are skipped, so the script can be stopped and re-run safely.
The public Overpass server is shared: requests are sequential, with pauses and retries.
Map data (c) OpenStreetMap contributors, ODbL.
"""
import os, sys, time, urllib.parse, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "raw_full")
SOUTH, NORTH, WEST, EAST = 23.680, 23.890, 90.340, 90.470   # Uttara to Old Dhaka, Mirpur to Badda/Jatrabari
DLAT, DLON = 0.015, 0.065                                     # about 1.7 km x 6.6 km per cell
URLS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]  # two public mirrors, alternated on retries
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_map import QUERY, METRO  # same query as the original area, so build_map.py works unchanged

def post(q, attempt=0, timeout=400):
    body = urllib.parse.urlencode({"data": q}).encode()
    req = urllib.request.Request(URLS[attempt % len(URLS)], data=body, headers={"User-Agent": "osm-game-prototype/0.1"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def fetch(path, q, min_size, attempts=8):
    """Download one query to path; returns True on success."""
    if os.path.exists(path) and os.path.getsize(path) > min_size:
        print("have", os.path.basename(path), flush=True); return True
    wait = 30
    for attempt in range(attempts):
        try:
            data = post(q, attempt)
            if len(data) < min_size:
                raise RuntimeError(data[:100].decode(errors="replace").replace("\n", " "))
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            print(f"saved {os.path.basename(path)} ({len(data) / 1e6:.1f} MB)", flush=True)
            return True
        except Exception as e:
            print(f"{os.path.basename(path)}: attempt {attempt + 1} failed ({e}); waiting {wait}s", flush=True)
            time.sleep(wait); wait = min(wait * 2, 300)
    return False

def fetch_cell(s0, n0, w0, e0, depth=0):
    """A cell that keeps failing (too heavy for the server) is split into four smaller cells."""
    path = os.path.join(OUT, f"cell_{s0:.4f}_{w0:.4f}.json" if depth else f"cell_{s0:.3f}_{w0:.3f}.json")
    if fetch(path, QUERY.format(b=f"{s0},{w0},{n0},{e0}"), 20_000 if depth == 0 else 2_000, attempts=3 if depth < 2 else 8):
        return
    if depth >= 2:
        print("GAVE UP", os.path.basename(path), flush=True); return
    ms, mw = round((s0 + n0) / 2, 4), round((w0 + e0) / 2, 4)
    print(f"splitting {os.path.basename(path)} into 4", flush=True)
    for a, b, c, d in ((s0, ms, w0, mw), (s0, ms, mw, e0), (ms, n0, w0, mw), (ms, n0, mw, e0)):
        fetch_cell(a, b, c, d, depth + 1); time.sleep(8)

os.makedirs(OUT, exist_ok=True)
cells = []
s = SOUTH
while s < NORTH - 1e-9:
    w = WEST
    while w < EAST - 1e-9:
        cells.append((round(s, 3), round(min(s + DLAT, NORTH), 3), round(w, 3), round(min(w + DLON, EAST), 3)))
        w += DLON
    s += DLAT
print(len(cells), "cells", flush=True)
for i, (s0, n0, w0, e0) in enumerate(cells):
    fetch_cell(s0, n0, w0, e0)
    time.sleep(8)
fetch(os.path.join(OUT, "metro.json"), METRO.format(b=f"{SOUTH},{WEST},{NORTH},{EAST}"), 2_000)
print("ALL DONE", flush=True)
