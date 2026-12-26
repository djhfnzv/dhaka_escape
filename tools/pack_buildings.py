# Pack the owner's building models (models/dhaka_buildings.zip: 31 GLBs, detailed and far) into two GLBs for the game:
#   game/assets/buildings/buildings.glb      every detailed model, one root node per model (named as the model)
#   game/assets/buildings/buildings_far.glb  every far model, same names
# Each source file carries the same texture set (facade, rail, concrete, plaster, brick, tin); the pack keeps one copy of
# each image, so the files shrink from ~95 MB to a few MB and the game uploads each texture to the GPU once.
#
#   python -I tools/pack_buildings.py models/dhaka_buildings.zip game/assets/buildings
import hashlib, json, struct, sys, zipfile, os

def read_glb(b):
    assert b[:4] == b'glTF'
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return j, b[o + 8:o + 8 + bl]

class Pack:
    def __init__(self):
        self.j = {'asset': {'version': '2.0', 'generator': 'Dhaka Escape tools/pack_buildings.py'}, 'scene': 0, 'scenes': [{'nodes': []}],
                  'nodes': [], 'meshes': [], 'materials': [], 'textures': [], 'images': [], 'samplers': [], 'accessors': [], 'bufferViews': [], 'buffers': []}
        self.bin = bytearray(); self.img = {}; self.smp = {}; self.tex = {}

    def view(self, data, target=None):
        while len(self.bin) % 4: self.bin += b'\0'
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target: v['target'] = target
        self.bin += data; self.j['bufferViews'].append(v); return len(self.j['bufferViews']) - 1

    def add(self, name, src, extras):
        j, b = read_glb(src)
        bv = j.get('bufferViews', [])
        def raw(i): v = bv[i]; o = v.get('byteOffset', 0); return b[o:o + v['byteLength']]
        # images: one copy per distinct file content
        imap = {}
        for i, im in enumerate(j.get('images', [])):
            data = raw(im['bufferView']); h = hashlib.md5(data).hexdigest()
            if h not in self.img:
                self.img[h] = len(self.j['images'])
                self.j['images'].append({'name': im.get('name', ''), 'mimeType': im['mimeType'], 'bufferView': self.view(data)})
            imap[i] = self.img[h]
        smap = {}
        for i, s in enumerate(j.get('samplers', [])):
            k = json.dumps(s, sort_keys=True)
            if k not in self.smp: self.smp[k] = len(self.j['samplers']); self.j['samplers'].append(s)
            smap[i] = self.smp[k]
        tmap = {}
        for i, t in enumerate(j.get('textures', [])):
            nt = {'source': imap[t['source']]}
            if 'sampler' in t: nt['sampler'] = smap[t['sampler']]
            k = json.dumps(nt, sort_keys=True)
            if k not in self.tex: self.tex[k] = len(self.j['textures']); self.j['textures'].append(nt)
            tmap[i] = self.tex[k]
        def retex(o):
            if isinstance(o, dict):
                return {k: (tmap[v] if k == 'index' and isinstance(v, int) else retex(v)) for k, v in o.items()}
            if isinstance(o, list): return [retex(x) for x in o]
            return o
        m0 = len(self.j['materials'])
        for m in j.get('materials', []): self.j['materials'].append(retex(m))
        # geometry: accessors and their views (images were taken above)
        vmap = {}
        a0 = len(self.j['accessors'])
        for a in j.get('accessors', []):
            a = dict(a)
            if 'bufferView' in a:
                if a['bufferView'] not in vmap: vmap[a['bufferView']] = self.view(raw(a['bufferView']), bv[a['bufferView']].get('target'))
                a['bufferView'] = vmap[a['bufferView']]
            self.j['accessors'].append(a)
        me0 = len(self.j['meshes'])
        for me in j['meshes']:
            prims = []
            for p in me['primitives']:
                q = dict(p); q['attributes'] = {k: v + a0 for k, v in p['attributes'].items()}
                if 'indices' in p: q['indices'] = p['indices'] + a0
                if 'material' in p: q['material'] = p['material'] + m0
                prims.append(q)
            self.j['meshes'].append({'name': me.get('name', ''), 'primitives': prims})
        n0 = len(self.j['nodes']); kids = []
        for n in j['nodes']:
            n = dict(n)
            if 'mesh' in n: n['mesh'] += me0
            if 'children' in n: n['children'] = [c + n0 for c in n['children']]
            self.j['nodes'].append(n)
        roots = j['scenes'][j.get('scene', 0)]['nodes']
        self.j['nodes'].append({'name': name, 'children': [r + n0 for r in roots], 'extras': extras})
        self.j['scenes'][0]['nodes'].append(len(self.j['nodes']) - 1)

    def write(self, path):
        for k in ['images', 'samplers', 'textures']:
            if not self.j[k]: del self.j[k]
        while len(self.bin) % 4: self.bin += b'\0'
        self.j['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(self.j, separators=(',', ':')).encode()
        while len(js) % 4: js += b' '
        out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(self.bin))
        out += struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(self.bin)) + b'BIN\0' + bytes(self.bin)
        open(path, 'wb').write(out)
        return len(out)

def main(zpath, outdir):
    z = zipfile.ZipFile(zpath); os.makedirs(outdir, exist_ok=True)
    near, far = Pack(), Pack(); names = []
    for n in sorted(z.namelist()):
        if not n.endswith('.glb'): continue
        b = z.read(n); j, _ = read_glb(b); ex = j['scenes'][0].get('extras', {})
        base = os.path.basename(n)[:-4]
        if '/far/' in n: far.add(base[:-4], b, ex)
        else: near.add(base, b, ex); names.append(base)
    a = near.write(os.path.join(outdir, 'buildings.glb')); f = far.write(os.path.join(outdir, 'buildings_far.glb'))
    print(f'{len(names)} detailed models: {a / 1e6:.1f} MB, {len(near.j["images"])} images; far: {f / 1e6:.1f} MB, {len(far.j.get("images", []))} images')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
