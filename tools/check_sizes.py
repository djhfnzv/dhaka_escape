"""Check that the repository and the Vercel deployment stay within hosting limits.

Usage: python tools/check_sizes.py
- GitHub: every committed file must be under 100 MB (warns above 50 MB); this script uses 25 MB as the project's own cap.
- Vercel Hobby: source upload up to 100 MB; this project keeps the deployed set (game/ + api/, minus .vercelignore) under 90 MB.
Exits with status 1 if a limit is exceeded, so it can run before every push.
"""
import fnmatch, os, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FILE_CAP, DEPLOY_CAP = 25 * 2**20, 90 * 2**20

def tracked():
    try:
        out = subprocess.run(["git", "-C", ROOT, "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True, check=True).stdout
        return [l for l in out.splitlines() if l.strip()]
    except Exception:
        return []

def vercel_ignored(path, patterns):
    for p in patterns:
        if p.endswith("/") and (path.startswith(p) or ("/" + p) in ("/" + path)):
            return True
        if fnmatch.fnmatch(path, p):
            return True
    return False

files = tracked()
if not files:
    sys.exit("not a git repository yet (run git init) or git not found")
patterns = []
vi = os.path.join(ROOT, ".vercelignore")
if os.path.exists(vi):
    patterns = [l.strip() for l in open(vi, encoding="utf-8") if l.strip() and not l.startswith("#")]

ok, total, deploy, ndeploy, big = True, 0, 0, 0, []
for f in files:
    p = os.path.join(ROOT, f)
    if not os.path.isfile(p):
        continue
    s = os.path.getsize(p); total += s
    if s > FILE_CAP:
        big.append((s, f)); ok = False
    if (f.startswith("game/") or f.startswith("api/") or f in ("vercel.json", "package.json")) and not vercel_ignored(f, patterns):
        deploy += s; ndeploy += 1

mb = lambda b: f"{b / 2**20:.1f} MB"
print(f"repository: {len(files)} files, {mb(total)}")
print(f"deployed to Vercel: {ndeploy} files, {mb(deploy)} (cap {mb(DEPLOY_CAP)})")
largest = sorted(((os.path.getsize(os.path.join(ROOT, f)), f) for f in files if os.path.isfile(os.path.join(ROOT, f))), reverse=True)[:5]
print("largest files:", ", ".join(f"{f} {mb(s)}" for s, f in largest))
if big:
    print("TOO BIG (over 25 MB):", ", ".join(f"{f} {mb(s)}" for s, f in big))
if deploy > DEPLOY_CAP:
    print("DEPLOYMENT TOO BIG"); ok = False
print("OK" if ok else "FAILED")
sys.exit(0 if ok else 1)
