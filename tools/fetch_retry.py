"""Retry the OpenStreetMap cells that tools/fetch_full.py gave up on (the server kept failing on them).

Usage: python tools/fetch_retry.py cell_23.7662_90.4050 cell_23.8000_90.4213 [...]
Each named cell's bounds are found by replaying fetch_full.py's splitting; the cell is then fetched in four quarters
(each quarter split again if it still fails), written to data/raw_full/cell_<south>_<west>.json with 4 decimals, which
tools/build_world.py reads like the other split cells. Files already present are skipped.
Map data (c) OpenStreetMap contributors, ODbL.
"""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# fetch_full.py runs its download loop on import; take its constants and helpers without running it
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fetch_full.py"), encoding="utf-8").read()
src = src.split("os.makedirs(OUT, exist_ok=True)")[0]
FF = {"__file__": os.path.join(os.path.dirname(os.path.abspath(__file__)), "fetch_full.py"), "__name__": "fetch_full"}
exec(compile(src, "fetch_full.py", "exec"), FF)
post, OUT = FF["post"], FF["OUT"]

def fetch(path, q, min_size, attempts=4):
    """Like fetch_full.fetch, but only real Overpass JSON counts (an error page or a timeout remark is a failure)."""
    if os.path.exists(path) and os.path.getsize(path) > min_size and open(path, "rb").read(1) == b"{":
        print("have", os.path.basename(path), flush=True); return True
    wait = 30
    for attempt in range(attempts):
        try:
            data = post(q, attempt)
            head = data[:4000]
            if not data.lstrip().startswith(b"{") or b'"elements"' not in head or (b'"remark"' in data[-2000:] and b"error" in data[-2000:]):
                raise RuntimeError(head[:100].decode(errors="replace").replace("\n", " "))
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            print(f"saved {os.path.basename(path)} ({len(data) / 1e6:.1f} MB)", flush=True)
            return True
        except Exception as e:
            print(f"{os.path.basename(path)}: attempt {attempt + 1} failed ({e}); waiting {wait}s", flush=True)
            time.sleep(wait); wait = min(wait * 2, 300)
    return False
from fetch_map import QUERY

def name_of(s0, w0, depth):
    return f"cell_{s0:.4f}_{w0:.4f}" if depth else f"cell_{s0:.3f}_{w0:.3f}"

def all_cells():
    """Every cell fetch_full.py can produce down to depth 2: name -> (s, n, w, e, depth)."""
    out = {}
    def rec(s0, n0, w0, e0, depth):
        out[name_of(s0, w0, depth)] = (s0, n0, w0, e0, depth)
        if depth >= 2: return
        ms, mw = round((s0 + n0) / 2, 4), round((w0 + e0) / 2, 4)
        for a, b, c, d in ((s0, ms, w0, mw), (s0, ms, mw, e0), (ms, n0, w0, mw), (ms, n0, mw, e0)):
            rec(a, b, c, d, depth + 1)
    s = FF["SOUTH"]
    while s < FF["NORTH"] - 1e-9:
        w = FF["WEST"]
        while w < FF["EAST"] - 1e-9:
            rec(round(s, 3), round(min(s + FF["DLAT"], FF["NORTH"]), 3), round(w, 3), round(min(w + FF["DLON"], FF["EAST"]), 3), 0)
            w += FF["DLON"]
        s += FF["DLAT"]
    return out

def fetch_split(s0, n0, w0, e0, depth, max_depth):
    path = os.path.join(OUT, name_of(s0, w0, 1) + ".json")
    if fetch(path, QUERY.format(b=f"{s0},{w0},{n0},{e0}"), 500, attempts=4):
        return True
    if depth >= max_depth:
        print("STILL FAILING", os.path.basename(path), flush=True); return False
    ms, mw = round((s0 + n0) / 2, 5), round((w0 + e0) / 2, 5)
    ok = True
    for a, b, c, d in ((s0, ms, w0, mw), (s0, ms, mw, e0), (ms, n0, w0, mw), (ms, n0, mw, e0)):
        ok &= fetch_split(a, b, c, d, depth + 1, max_depth); time.sleep(6)
    return ok

if __name__ == "__main__":
    cells = all_cells(); bad = False
    for nm in sys.argv[1:]:
        nm = nm.replace(".json", "")
        if nm not in cells: print("unknown cell", nm); bad = True; continue
        s0, n0, w0, e0, depth = cells[nm]
        print(f"{nm}: {s0},{w0} .. {n0},{e0}", flush=True)
        ms, mw = round((s0 + n0) / 2, 5), round((w0 + e0) / 2, 5)
        for a, b, c, d in ((s0, ms, w0, mw), (s0, ms, mw, e0), (ms, n0, w0, mw), (ms, n0, mw, e0)):
            bad |= not fetch_split(a, b, c, d, 0, 1); time.sleep(6)
    print("RETRY DONE" + (" (some pieces still missing)" if bad else ""), flush=True)
    sys.exit(1 if bad else 0)
