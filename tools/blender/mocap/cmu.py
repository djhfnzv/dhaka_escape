"""CMU motion-capture (ASF skeleton + AMC frames) reader and forward kinematics. numpy only.

The files are untrusted plain text: this module only parses numbers and names, it never evaluates anything.

Coordinates: CMU world is Y up, the actor's left is +X and the T-pose faces +Z. Lengths are converted to metres
(ASF 'length 0.45' units: metres = value / 0.45 * 0.0254).

  sk = read_asf(path)
  frames = read_amc(path)                    # list of {bone: [dof values]}
  fk = forward(sk, frames)                   # dict: 'rot' {bone: (F,3,3)}, 'pos' {bone: (F,3) end of bone}, 'root' (F,3)

'rot'[b] is the bone's world rotation relative to the skeleton's rest (T-) pose, so a rest direction d maps to
rot @ d. 'pos'[b] is the bone's end point (the start is its parent's end; the root's is 'root').
"""
import re
import numpy as np

def _rx(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])

def _ry(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])

def _rz(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def euler_xyz(rx, ry, rz):
    """ASF/AMC convention: static axes x, then y, then z -> Rz @ Ry @ Rx (degrees in)."""
    return _rz(np.radians(rz)) @ _ry(np.radians(ry)) @ _rx(np.radians(rx))

def euler_xyz_batch(ax, ay, az):
    """(F,) arrays of degrees -> (F,3,3)."""
    ax, ay, az = np.radians(ax), np.radians(ay), np.radians(az)
    cx, sx, cy, sy, cz, sz = np.cos(ax), np.sin(ax), np.cos(ay), np.sin(ay), np.cos(az), np.sin(az)
    F = len(ax)
    R = np.empty((F, 3, 3))
    # Rz @ Ry @ Rx
    R[:, 0, 0] = cz * cy
    R[:, 0, 1] = cz * sy * sx - sz * cx
    R[:, 0, 2] = cz * sy * cx + sz * sx
    R[:, 1, 0] = sz * cy
    R[:, 1, 1] = sz * sy * sx + cz * cx
    R[:, 1, 2] = sz * sy * cx - cz * sx
    R[:, 2, 0] = -sy
    R[:, 2, 1] = cy * sx
    R[:, 2, 2] = cy * cx
    return R


class Skeleton:
    def __init__(self):
        self.scale = 1.0 / 0.45 * 0.0254
        self.bones = {}      # name -> dict(dir, length, C, dof, parent)
        self.order = []      # bones in hierarchy order (parents first)
        self.root_order = ['TX', 'TY', 'TZ', 'RX', 'RY', 'RZ']
        self.root_axis = np.eye(3)


def read_asf(path):
    txt = open(path, encoding='latin-1').read().splitlines()
    sk = Skeleton()
    sec = None
    cur = None
    parents = {}
    for raw in txt:
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith(':'):
            parts = line.split()
            sec = parts[0][1:]
            continue
        parts = line.split()
        if sec == 'units' and parts[0] == 'length':
            sk.scale = 1.0 / float(parts[1]) * 0.0254
        elif sec == 'root':
            if parts[0] == 'order':
                sk.root_order = [p.upper() for p in parts[1:]]
            elif parts[0] == 'orientation':
                sk.root_axis = euler_xyz(*[float(v) for v in parts[1:4]])
        elif sec == 'bonedata':
            if parts[0] == 'begin':
                cur = dict(dir=np.zeros(3), length=0.0, C=np.eye(3), dof=[])
            elif parts[0] == 'end':
                sk.bones[cur['name']] = cur
                cur = None
            elif cur is not None:
                if parts[0] == 'name':
                    cur['name'] = parts[1]
                elif parts[0] == 'direction':
                    cur['dir'] = np.array([float(v) for v in parts[1:4]])
                elif parts[0] == 'length':
                    cur['length'] = float(parts[1]) * sk.scale
                elif parts[0] == 'axis':
                    cur['C'] = euler_xyz(*[float(v) for v in parts[1:4]])
                elif parts[0] == 'dof':
                    cur['dof'] = [p.lower() for p in parts[1:]]
        elif sec == 'hierarchy':
            if parts[0] in ('begin', 'end'):
                continue
            for c in parts[1:]:
                parents[c] = parts[0]
    for n, b in sk.bones.items():
        b['parent'] = parents.get(n, 'root')
    # hierarchy order
    done = {'root'}
    while len(sk.order) < len(sk.bones):
        moved = False
        for n, b in sk.bones.items():
            if n not in done and b['parent'] in done:
                sk.order.append(n)
                done.add(n)
                moved = True
        if not moved:
            break
    return sk


def read_amc(path):
    frames = []
    cur = None
    num = re.compile(r'^\d+$')
    for raw in open(path, encoding='latin-1'):
        line = raw.strip()
        if not line or line.startswith('#') or line.startswith(':'):
            continue
        if num.match(line):
            cur = {}
            frames.append(cur)
            continue
        if cur is None:
            continue
        parts = line.split()
        try:
            cur[parts[0]] = [float(v) for v in parts[1:]]
        except ValueError:
            pass
    return frames


def forward(sk, frames):
    F = len(frames)
    rot, pos = {}, {}
    # root
    rv = np.array([[f.get('root', [0] * 6)[i] if len(f.get('root', [])) > i else 0.0 for i in range(6)] for f in frames])
    ch = {c: rv[:, i] for i, c in enumerate(sk.root_order)}
    root_t = np.stack([ch.get('TX', np.zeros(F)), ch.get('TY', np.zeros(F)), ch.get('TZ', np.zeros(F))], 1) * sk.scale
    Rr = euler_xyz_batch(ch.get('RX', np.zeros(F)), ch.get('RY', np.zeros(F)), ch.get('RZ', np.zeros(F)))
    C = sk.root_axis
    rot['root'] = C @ Rr @ C.T
    pos['root'] = root_t
    for n in sk.order:
        b = sk.bones[n]
        dof = b['dof']
        vals = np.zeros((F, 3))
        for k, f in enumerate(frames):
            v = f.get(n)
            if v:
                for i, d in enumerate(dof):
                    if i < len(v):
                        vals[k, 'xyz'.index(d[1])] = v[i]
        L = euler_xyz_batch(vals[:, 0], vals[:, 1], vals[:, 2])
        C = b['C']
        rot[n] = rot[b['parent']] @ (C @ L @ C.T)
        pos[n] = pos[b['parent']] + b['length'] * (rot[n] @ b['dir'])
    return dict(rot=rot, pos=pos, root=root_t, n=F)


def rest_positions(sk):
    """Joint end positions of the rest pose, root at the origin."""
    pos = {'root': np.zeros(3)}
    for n in sk.order:
        b = sk.bones[n]
        pos[n] = pos[b['parent']] + b['length'] * b['dir']
    return pos
