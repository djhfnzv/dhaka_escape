"""Inspect character GLBs against the asset contract (standalone, no dependencies).

Usage: python tools/blender/check_glb.py game/assets/characters/human_m.glb [...]
Prints node, mesh, material and animation names, bone count, triangles per mesh, influences per vertex,
clip durations and channel counts, and file size.
"""
import json, os, struct, sys

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

BONES = ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Hand.L',
         'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Hand.R', 'UpperLeg.L', 'LowerLeg.L', 'Foot.L',
         'UpperLeg.R', 'LowerLeg.R', 'Foot.R']
MATS = {'Skin', 'Hair', 'Eye', 'Top', 'Bottom', 'Accent', 'Hat', 'Shoe'}
CLIPS = ['Idle', 'Walk', 'Run', 'Swing', 'Talk', 'Sit', 'Pedal', 'Death']
DOG_BONES = ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Jaw', 'Tail1', 'Tail2', 'Tail3', 'Tail4'] + [
    b + s for s in ('.L', '.R') for b in ('Ear', 'Scapula', 'UpperArm', 'Forearm', 'FrontPaw',
                                          'Thigh', 'Shin', 'Hock', 'HindPaw')]
DOG_MATS = {'Coat', 'CoatPatch', 'Nose', 'Eye'}
DOG_CLIPS = ['Idle', 'Walk', 'Trot', 'Run', 'Bark', 'Lie', 'Sniff']


def load(path):
    d = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<III', d[:12])
    assert magic == 0x46546C67, 'not a GLB'
    off = 12
    js, binc = None, b''
    while off < length:
        clen, ctype = struct.unpack('<II', d[off:off + 8])
        chunk = d[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            binc = chunk
        off += 8 + clen
    return js, binc, len(d)


def accessor(js, binc, i):
    a = js['accessors'][i]
    bv = js['bufferViews'][a['bufferView']]
    fmt, size = COMP[a['componentType']]
    n = NCOMP[a['type']]
    stride = bv.get('byteStride', size * n)
    base = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    out = []
    for k in range(a['count']):
        o = base + k * stride
        vals = struct.unpack('<' + fmt * n, binc[o:o + size * n])
        if a.get('normalized'):
            m = {5121: 255.0, 5123: 65535.0, 5120: 127.0, 5122: 32767.0}.get(a['componentType'], 1.0)
            vals = tuple(v / m for v in vals)
        out.append(vals)
    return out


def check(path):
    js, binc, size = load(path)
    nodes = js.get('nodes', [])
    print('=' * 78)
    print(os.path.basename(path), '%.1f KB' % (size / 1024.0))
    skins = js.get('skins', [])
    joints = set()
    for s in skins:
        joints.update(s['joints'])
    bone_names = [nodes[j].get('name') for j in sorted(joints)]
    print('bones (%d):' % len(bone_names), ', '.join(bone_names))
    base = os.path.basename(path)
    dog = 'dog' in base
    want_bones, want_mats, want_clips = (DOG_BONES, DOG_MATS, DOG_CLIPS) if dog else (BONES, MATS, CLIPS)
    missing = [b for b in want_bones if b not in bone_names]
    if 'nishi' not in base:
        print('  contract bones missing:', missing or 'none')
    mesh_nodes = [(n.get('name'), n['mesh'], n.get('skin')) for n in nodes if 'mesh' in n]
    total = 0
    max_inf = 0
    print('mesh nodes:')
    for name, mi, skin in mesh_nodes:
        mesh = js['meshes'][mi]
        tris = 0
        mats = []
        for prim in mesh['primitives']:
            if 'indices' in prim:
                tris += js['accessors'][prim['indices']]['count'] // 3
            else:
                tris += js['accessors'][prim['attributes']['POSITION']]['count'] // 3
            if 'material' in prim:
                mats.append(js['materials'][prim['material']].get('name'))
            attrs = prim['attributes']
            if 'JOINTS_1' in attrs:
                max_inf = max(max_inf, 8)
            if 'WEIGHTS_0' in attrs:
                for w in accessor(js, binc, attrs['WEIGHTS_0']):
                    max_inf = max(max_inf, sum(1 for x in w if x > 1e-6))
        total += tris
        print('  %-10s tris %5d  skin %s  materials %s' % (name, tris, skin, ', '.join(mats)))
    print('total triangles:', total, '| max influences per vertex:', max_inf)
    mnames = [m.get('name') for m in js.get('materials', [])]
    print('materials:', ', '.join(mnames))
    for m in js.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        extra = []
        if 'baseColorTexture' in pbr:
            extra.append('texture')
        if m.get('emissiveFactor'):
            extra.append('emissive %s' % [round(x, 2) for x in m['emissiveFactor']])
        if m.get('doubleSided'):
            extra.append('doubleSided')
        print('  %-7s color %s %s' % (m.get('name'), [round(x, 3) for x in pbr.get('baseColorFactor', [1, 1, 1, 1])][:3],
                                     ' '.join(extra)))
    print('images:', [(i.get('name'), i.get('mimeType')) for i in js.get('images', [])])
    print('animations:')
    for a in js.get('animations', []):
        dur = 0.0
        for s in a['samplers']:
            dur = max(dur, js['accessors'][s['input']]['max'][0])
        paths = {}
        for c in a['channels']:
            paths[c['target']['path']] = paths.get(c['target']['path'], 0) + 1
        print('  %-7s %.3f s  channels %3d %s' % (a.get('name'), dur, len(a['channels']), paths))
    anames = [a.get('name') for a in js.get('animations', [])]
    if 'nishi' not in base:
        print('  contract clips missing:', [c for c in want_clips if c not in anames] or 'none')
        print('  contract materials missing:', sorted(want_mats - set(mnames)) or 'none')
    # bounding box of the bind pose
    lo, hi = [9e9] * 3, [-9e9] * 3
    for name, mi, skin in mesh_nodes:
        for prim in js['meshes'][mi]['primitives']:
            a = js['accessors'][prim['attributes']['POSITION']]
            lo = [min(x, y) for x, y in zip(lo, a['min'])]
            hi = [max(x, y) for x, y in zip(hi, a['max'])]
    print('bind-pose bounds (glTF, +Y up, +Z forward): min %s max %s' % ([round(x, 3) for x in lo], [round(x, 3) for x in hi]))
    return total


if __name__ == '__main__':
    for p in sys.argv[1:]:
        check(p)
