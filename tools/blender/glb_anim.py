"""Shrink the animations of an exported GLB and add clip metadata (numpy only; used by make_characters.py).

- Drops channels that only hold the node's rest value (constant scale, bone translations, still bones). three.js
  then leaves those properties at rest, which is what they held.
- Keyframe reduction on LINEAR channels: a key is removed when linear interpolation (slerp for rotations) between
  its neighbours stays within a tolerance at every dropped frame (rotation in degrees by bone, translation in mm).
- Identical key-time arrays are shared between channels.
- scenes[0].extras.clips = {name: {...}} (three.js: gltf.scene.userData.clips).

  optimize(path, clips_meta, rot_tol=None, pos_tol=0.0005) -> (bytes before, bytes after)
"""
import json, struct
import numpy as np

CT = {5126: ('<f4', 4)}
NC = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


def _read(path):
    d = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<III', d[:12])
    assert magic == 0x46546C67
    off, js, binc = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack('<II', d[off:off + 8])
        chunk = d[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            binc = chunk
        off += 8 + clen
    return js, binc, len(d)


def _write(path, js, binc):
    j = json.dumps(js, separators=(',', ':')).encode('utf-8')
    j += b' ' * ((4 - len(j) % 4) % 4)
    binc += b'\0' * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(j) + 8 + len(binc)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(j), 0x4E4F534A))
        f.write(j)
        f.write(struct.pack('<II', len(binc), 0x004E4942))
        f.write(binc)
    return total


def _acc(js, binc, i):
    a = js['accessors'][i]
    bv = js['bufferViews'][a['bufferView']]
    n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    arr = np.frombuffer(binc, dtype='<f4', count=a['count'] * n, offset=off).reshape(a['count'], n)
    return arr.astype(np.float64)


def _qerr(q0, q1, t, qs):
    """Max angle (deg) between slerp(q0, q1, t_k) and qs[k]."""
    d = float(np.dot(q0, q1))
    if d < 0:
        q1, d = -q1, -d
    d = min(1.0, d)
    th = np.arccos(d)
    if th < 1e-6:
        q = q0[None, :] * (1 - t[:, None]) + q1[None, :] * t[:, None]
    else:
        s = np.sin(th)
        q = (np.sin((1 - t) * th) / s)[:, None] * q0[None, :] + (np.sin(t * th) / s)[:, None] * q1[None, :]
    q /= np.linalg.norm(q, axis=1)[:, None]
    c = np.abs(np.sum(q * qs, axis=1)).clip(0, 1)
    return float(np.degrees(2 * np.arccos(c)).max())


def _reduce(times, vals, is_rot, tol):
    n = len(times)
    if n <= 2:
        return list(range(n))
    keep = [0]
    i = 0
    while i < n - 1:
        best = i + 1
        j = i + 2
        while j < n:
            m = np.arange(i + 1, j)
            t = (times[m] - times[i]) / (times[j] - times[i])
            if is_rot:
                err = _qerr(vals[i], vals[j], t, vals[m])
            else:
                interp = vals[i][None, :] * (1 - t[:, None]) + vals[j][None, :] * t[:, None]
                err = float(np.linalg.norm(interp - vals[m], axis=1).max())
            if err > tol:
                break
            best = j
            j += 1
        keep.append(best)
        i = best
    return keep


DEFAULT_ROT_TOL = {'Hips': 0.12, 'UpperLeg': 0.12, 'LowerLeg': 0.15, 'Foot': 0.2, 'Spine': 0.2, 'Chest': 0.2,
                   'Neck': 0.3, 'Head': 0.3, 'Shoulder': 0.25, 'UpperArm': 0.25, 'LowerArm': 0.3, 'Hand': 0.45}


def optimize(path, clips_meta=None, rot_tol=None, pos_tol=0.0005):
    rot_tol = rot_tol or DEFAULT_ROT_TOL
    js, binc, before = _read(path)
    nodes = js['nodes']
    anim_acc = set()
    for a in js.get('animations', []):
        for sm in a['samplers']:
            anim_acc.add(sm['input'])
            anim_acc.add(sm['output'])
    # keep everything that is not animation data
    old_acc = js['accessors']
    keep_acc = [i for i in range(len(old_acc)) if i not in anim_acc]
    used_bv = set(old_acc[i]['bufferView'] for i in keep_acc if 'bufferView' in old_acc[i])
    for im in js.get('images', []):
        if 'bufferView' in im:
            used_bv.add(im['bufferView'])
    old_bv = js['bufferViews']
    bv_map, new_bv, out = {}, [], bytearray()

    def put(data):
        while len(out) % 4:
            out.append(0)
        o = len(out)
        out.extend(data)
        return o
    for i in sorted(used_bv):
        bv = dict(old_bv[i])
        o0 = bv.get('byteOffset', 0)
        o = put(binc[o0:o0 + bv['byteLength']])
        bv['byteOffset'] = o
        bv['buffer'] = 0
        bv_map[i] = len(new_bv)
        new_bv.append(bv)
    acc_map, new_acc = {}, []
    for i in keep_acc:
        a = dict(old_acc[i])
        if 'bufferView' in a:
            a['bufferView'] = bv_map[a['bufferView']]
        acc_map[i] = len(new_acc)
        new_acc.append(a)

    def add_acc(arr, typ, minmax=False):
        data = np.ascontiguousarray(arr, dtype='<f4').tobytes()
        o = put(data)
        new_bv.append(dict(buffer=0, byteOffset=o, byteLength=len(data)))
        a = dict(bufferView=len(new_bv) - 1, componentType=5126, count=int(arr.shape[0]), type=typ)
        if minmax:
            a['min'] = [float(x) for x in arr.min(axis=0)]
            a['max'] = [float(x) for x in arr.max(axis=0)]
        new_acc.append(a)
        return len(new_acc) - 1
    time_cache = {}
    stats = dict(channels=0, dropped=0, keys_in=0, keys_out=0)
    for an in js.get('animations', []):
        chans, samps = [], []
        for ch in an['channels']:
            sm = an['samplers'][ch['sampler']]
            node = nodes[ch['target']['node']]
            path_ = ch['target']['path']
            t = _acc(js, binc, sm['input'])[:, 0]
            v = _acc(js, binc, sm['output'])
            interp = sm.get('interpolation', 'LINEAR')
            stats['channels'] += 1
            rest = {'translation': node.get('translation', [0, 0, 0]), 'rotation': node.get('rotation', [0, 0, 0, 1]),
                    'scale': node.get('scale', [1, 1, 1])}[path_]
            rest = np.array(rest, dtype=np.float64)
            if path_ == 'rotation':
                dev = float(np.degrees(2 * np.arccos(np.abs(v @ rest).clip(0, 1))).max())
                still = dev < 0.05
            else:
                still = float(np.abs(v - rest[None, :]).max()) < 1e-4
            if still:
                stats['dropped'] += 1
                continue
            stats['keys_in'] += len(t)
            if interp == 'LINEAR' and len(t) > 2:
                bone = node.get('name', '').split('.')[0]
                tol = rot_tol.get(bone, 0.25) if path_ == 'rotation' else pos_tol
                idx = _reduce(t, v, path_ == 'rotation', tol)
                t, v = t[idx], v[idx]
            stats['keys_out'] += len(t)
            key = np.ascontiguousarray(t, dtype='<f4').tobytes()
            if key not in time_cache:
                time_cache[key] = add_acc(t[:, None], 'SCALAR', minmax=True)
            ti = time_cache[key]
            vi = add_acc(v, {3: 'VEC3', 4: 'VEC4'}[v.shape[1]])
            samps.append(dict(input=ti, output=vi, interpolation=interp))
            chans.append(dict(sampler=len(samps) - 1, target=dict(ch['target'])))
        an['channels'], an['samplers'] = chans, samps
    # remap remaining references
    for m in js.get('meshes', []):
        for pr in m['primitives']:
            pr['attributes'] = {k: acc_map[v] for k, v in pr['attributes'].items()}
            if 'indices' in pr:
                pr['indices'] = acc_map[pr['indices']]
            for tg in pr.get('targets', []):
                for k in list(tg):
                    tg[k] = acc_map[tg[k]]
    for sk in js.get('skins', []):
        if 'inverseBindMatrices' in sk:
            sk['inverseBindMatrices'] = acc_map[sk['inverseBindMatrices']]
    for im in js.get('images', []):
        if 'bufferView' in im:
            im['bufferView'] = bv_map[im['bufferView']]
    js['accessors'], js['bufferViews'] = new_acc, new_bv
    js['buffers'] = [dict(byteLength=len(out) + (4 - len(out) % 4) % 4)]
    if clips_meta:
        sc = js['scenes'][js.get('scene', 0)]
        ex = sc.setdefault('extras', {})
        ex['clips'] = clips_meta
    after = _write(path, js, bytes(out))
    return before, after, stats
