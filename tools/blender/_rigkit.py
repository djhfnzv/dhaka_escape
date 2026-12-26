"""_rigkit.py: a small kit for building RIGGED models from code (the skinned big sister of _meshkit.py).

RPart(name)      collects faces in three.js axes (+x forward, y up, +z right), each with a colour and the bone it follows.
                 Set part.bone = 'Name' before drawing (or a function (x, y, z) -> {bone: weight} for soft parts).
Rig(bones)       builds the armature. A bone given only as a point gets rest axes equal to the world's, so in three.js its
                 rest rotation is the identity: wheel.rotation.z spins a wheel, door.rotation.y swings a door.
                 A bone given a tail (or axis) points along it: rotation.y turns about that axis (a raked steering head).
clip(...)        writes an animation from a function of time.
export(...)      vertex AO, skinning, GLB (Y up) and an editable .blend next to it.
"""
import bpy, bmesh, math, json, struct, os
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree

FPS = 24
def B(p): return Vector((p[0], -p[2], p[1]))              # three -> Blender
def T(v): return (v[0], v[2], -v[1])                      # Blender -> three
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.fps = FPS
    return s
def V(*a): return Vector(a[0] if len(a) == 1 else a)
def hsh(*k):
    v = math.sin(sum(x * (12.9898 + 7.233 * i) for i, x in enumerate(k))) * 43758.5453
    return v - math.floor(v)
def lerp(a, b, t): return a + (b - a) * t
def mix(a, b, t): return tuple(lerp(x, y, t) for x, y in zip(a, b))
def basis(n):
    n = Vector(n).normalized(); a = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((1, 0, 0))
    u = n.cross(a).normalized(); return n, u, n.cross(u).normalized()


class RPart:
    def __init__(self, name, mat=None, uv=False, rough=0.6, metal=0.0, ao=True):
        self.name, self.mat, self.uv, self.rough, self.metal, self.ao = name, mat or name, uv, rough, metal, ao
        self.v, self.vb, self.f, self.fc, self.fs, self.fuv, self.fn = [], [], [], [], [], [], []
        self.bone, self.specs, self.xf = None, [], None
    def _spec(self):
        if self.bone not in self.specs: self.specs.append(self.bone)
        return self.specs.index(self.bone)
    def face(self, pts, rgb, smooth=False, uv=None, nrm=None):
        s, i0 = self._spec(), len(self.v)
        for p in pts:
            p = Vector(p)
            self.v.append(self.xf @ p if self.xf else p); self.vb.append(s)
        self.f.append(tuple(range(i0, i0 + len(pts))))
        self.fc.append([rgb] * len(pts) if not isinstance(rgb[0], (tuple, list)) else list(rgb))
        self.fs.append(smooth); self.fuv.append(uv or [(0, 0)] * len(pts)); self.fn.append(nrm)
    def box(self, lo, hi, rgb, skip=(), bevel=0.0):
        lo, hi = [min(a, b) for a, b in zip(lo, hi)], [max(a, b) for a, b in zip(lo, hi)]
        if bevel: return self._bevbox(lo, hi, rgb, bevel, skip)
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        q = dict(px=[(x1,y0,z1),(x1,y0,z0),(x1,y1,z0),(x1,y1,z1)], nx=[(x0,y0,z0),(x0,y0,z1),(x0,y1,z1),(x0,y1,z0)],
                 py=[(x0,y1,z1),(x1,y1,z1),(x1,y1,z0),(x0,y1,z0)], ny=[(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
                 pz=[(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)], nz=[(x1,y0,z0),(x0,y0,z0),(x0,y1,z0),(x1,y1,z0)])
        for k, f in q.items():
            if k not in skip: self.face(f, rgb)
    def _bevbox(self, lo, hi, rgb, b, skip=()):
        # a box with its 12 edges and 8 corners chamfered
        c = [(a + d) / 2 for a, d in zip(lo, hi)]; h = [(d - a) / 2 for a, d in zip(lo, hi)]; b = min(b, *[x * 0.9 for x in h])
        P = lambda sx, sy, sz, k: tuple(c[i] + s * (h[i] - (0 if i == k else b)) for i, s in enumerate((sx, sy, sz)))
        S = (-1, 1); names = {(0, 1): 'px', (0, -1): 'nx', (1, 1): 'py', (1, -1): 'ny', (2, 1): 'pz', (2, -1): 'nz'}
        def put(pts, sm=True):
            n = (Vector(pts[1]) - Vector(pts[0])).cross(Vector(pts[2]) - Vector(pts[0])); m = sum((Vector(p) for p in pts), Vector()) / len(pts) - Vector(c)
            self.face(pts if n.dot(m) > 0 else pts[::-1], rgb, sm)
        for k in range(3):
            i, j = [a for a in range(3) if a != k]
            for s in S:
                if names[(k, s)] in skip: continue
                q = []
                for a, d in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    g = [0, 0, 0]; g[k] = s; g[i] = a; g[j] = d; q.append(P(*g, k))
                put(q, False)
        for k in range(3):                       # edges parallel to axis k
            i, j = [a for a in range(3) if a != k]
            for a in S:
                for d in S:
                    q = []
                    for e, w in ((-1, i), (1, i), (1, j), (-1, j)):
                        g = [0, 0, 0]; g[k] = e; g[i] = a; g[j] = d; q.append(P(*g, w))
                    put(q)
        for sx in S:
            for sy in S:
                for sz in S: put([P(sx, sy, sz, k) for k in range(3)])
    def ring(self, c, n, r, seg, r2=None, phase=0):
        n, u, v = basis(n); c = Vector(c); r2 = r2 or r
        return [c + u * math.cos(2 * math.pi * k / seg + phase) * r + v * math.sin(2 * math.pi * k / seg + phase) * r2 for k in range(seg)]
    def tube(self, p0, p1, r, rgb, seg=8, caps=True, r1=None):
        self.poly([p0, p1], [r, r if r1 is None else r1], rgb, seg, caps)
    def poly(self, pts, r, rgb, seg=8, caps=True, uvs=None, cols=None, closed=False, hint=None):
        """A bent tube with mitred joints (parallel transport frame). r: a radius or one per point."""
        P = [Vector(p) for p in pts]; n = len(P); R = r if isinstance(r, (list, tuple)) else [r] * n
        tan = [((P[(i + 1) % n] if closed or i < n - 1 else P[i]) - (P[i - 1] if closed or i else P[i])).normalized() for i in range(n)]
        _, u, _ = basis(tan[0]) if hint is None else (0, (Vector(hint) - tan[0] * tan[0].dot(Vector(hint))).normalized(), 0)
        rings = []
        for i in range(n):
            u = (u - tan[i] * u.dot(tan[i])).normalized(); w = tan[i].cross(u)
            rings.append([P[i] + (u * math.cos(2 * math.pi * k / seg) + w * math.sin(2 * math.pi * k / seg)) * R[i] for k in range(seg)])
        lens = [0]
        for a, b in zip(P, P[1:]): lens.append(lens[-1] + (b - a).length)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            for k in range(seg):
                k2 = (k + 1) % seg; q = [rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]]
                uv = None
                if uvs: us, vs = uvs; uv = [(k / seg * us, lens[i] * vs), ((k + 1) / seg * us, lens[i] * vs), ((k + 1) / seg * us, lens[j] * vs), (k / seg * us, lens[j] * vs)]
                c = rgb if cols is None else [cols[i], cols[i], cols[j], cols[j]]
                self.face(q, c, True, uv)
        if caps and not closed:
            self.face(rings[0][::-1], rgb if cols is None else cols[0]); self.face(rings[-1], rgb if cols is None else cols[-1])
        return rings
    def disc(self, c, n, r, rgb, seg=16, thick=0.0, r_in=0.0):
        n = Vector(n).normalized(); c = Vector(c); o = n * thick / 2
        A = self.ring(c, n, r, seg); A2 = [p - c for p in A]
        if r_in: I = self.ring(c, n, r_in, seg)
        def side(off, flip):
            if r_in:
                for k in range(seg):
                    k2 = (k + 1) % seg; q = [A[k] + off, A[k2] + off, I[k2] + off, I[k] + off]; self.face(q[::-1] if flip else q, rgb)
            else: self.face([p + off for p in (A[::-1] if flip else A)], rgb)
        side(o, False); side(-o, True)
        if thick:
            for k in range(seg):
                k2 = (k + 1) % seg; self.face([A[k] - o, A[k2] - o, A[k2] + o, A[k] + o], rgb, True)
                if r_in: self.face([I[k2] - o, I[k] - o, I[k] + o, I[k2] + o], rgb, True)
    def sphere(self, c, r, rgb, seg=10, rings=7, sc=(1, 1, 1), v0=0.0, v1=1.0, rot=None):
        c = Vector(c)
        def p(i, j):
            a, b = math.pi * lerp(v0, v1, i / rings), 2 * math.pi * j / seg
            q = Vector((r * sc[0] * math.sin(a) * math.cos(b), r * sc[1] * math.cos(a), r * sc[2] * math.sin(a) * math.sin(b)))
            return c + (rot @ q if rot else q)
        for i in range(rings):
            for j in range(seg):
                q = [p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j)]
                if v0 == 0 and i == 0: q = q[1:]           # pole
                elif v1 == 1 and i == rings - 1: q = [q[0], q[1], q[3]]
                self.face(q, rgb, True)
    def surface(self, F, nu, nv, colfn, smooth=True, flip=False, two=False, uvfn=None):
        G = [[Vector(F(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        cf = colfn if callable(colfn) else (lambda s, t: colfn)
        for i in range(nu):
            for j in range(nv):
                q = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]]; c = cf((i + .5) / nu, (j + .5) / nv)
                uv = [(a / nu, b / nv) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                if uvfn: uv = [uvfn(*x) for x in uv]
                if not flip or two: self.face(q, c, smooth, uv)
                if flip or two: self.face(q[::-1], c, smooth, uv[::-1])
    def loft(self, sections, rgb, smooth=True, caps=True, closed=True):
        """sections: rings of equal length, (each a list of points); quads between; rgb: colour or f(i, j)."""
        n = len(sections[0]); cf = rgb if callable(rgb) else (lambda i, j: rgb)
        if closed:                                     # facing out whichever way the sections run
            c = sum((Vector(p) for s in sections for p in s), Vector()) / (n * len(sections)); vol = 0
            for A, B_ in zip(sections, sections[1:]):
                for j in range(n): k = (j + 1) % n; a, b, d = Vector(A[j]) - c, Vector(A[k]) - c, Vector(B_[k]) - c; vol += a.dot(b.cross(d))
            if vol < 0: sections = [s[::-1] for s in sections]
        for i in range(len(sections) - 1):
            for j in range(n if closed else n - 1):
                k = (j + 1) % n; self.face([sections[i][j], sections[i][k], sections[i + 1][k], sections[i + 1][j]], cf(i, j), smooth)
        if caps:
            self.face(sections[0][::-1], cf(0, 0)); self.face(sections[-1], cf(len(sections) - 2, 0))
    def tris(self): return sum(len(f) - 2 for f in self.f)

    def finish(self):
        # weld points of the same bone, colour and smoothing stay per face
        key, idx, V2, B2 = {}, [], [], []
        for p, b in zip(self.v, self.vb):
            k = (round(p.x, 5), round(p.y, 5), round(p.z, 5), b)
            if k not in key: key[k] = len(V2); V2.append(p); B2.append(b)
            idx.append(key[k])
        F, keep, seen = [], [], set()
        for n, f in enumerate(self.f):
            q = []
            for i in f:
                if idx[i] not in q: q.append(idx[i])
            if len(q) < 3: continue
            if frozenset(q) in seen:                   # the back of a two-sided face: its own points, or Blender drops it as a duplicate
                for i in f: V2.append(self.v[i]); B2.append(self.vb[i]); idx[i] = len(V2) - 1
                q = [idx[i] for i in f]
            seen.add(frozenset(q)); F.append((q, [idx[i] for i in f])); keep.append(n)
        me = bpy.data.meshes.new(self.name); me.from_pydata([B(p) for p in V2], [], [q for q, _ in F])
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap') if self.uv else None
        nrm = [] if any(x is not None for x in self.fn) else None
        for poly, (q, orig), n in zip(me.polygons, F, keep):
            poly.use_smooth = self.fs[n]
            for li in poly.loop_indices:
                j = orig.index(me.loops[li].vertex_index); c = self.fc[n][j]
                ca.data[li].color_srgb = (*[min(1, max(0, x)) for x in c[:3]], 1.0)
                if uvl: uvl.data[li].uv = self.fuv[n][j]
                if nrm is not None: nrm.append(B(self.fn[n][j] if self.fn[n] is not None else T(poly.normal)))
        me.color_attributes.active_color = ca
        if nrm is not None: me.normals_split_custom_set(nrm)
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.get(self.mat) or bpy.data.materials.new(self.mat); me.materials.append(m)
        m.use_nodes = True; bs = m.node_tree.nodes.get('Principled BSDF')
        if bs: bs.inputs['Roughness'].default_value = self.rough; bs.inputs['Metallic'].default_value = self.metal
        for i, (p, b) in enumerate(zip(V2, B2)):
            s = self.specs[b]; w = s(*p) if callable(s) else {s or 'Root': 1.0}
            w = dict(sorted(w.items(), key=lambda x: -x[1])[:4]); t = sum(w.values()) or 1
            for name, x in w.items():
                if x / t > 0.004: (ob.vertex_groups.get(name) or ob.vertex_groups.new(name=name)).add([i], x / t, 'REPLACE')
        ob['ao'] = self.ao
        return ob


def set_texture(matname, path, alpha=False, slot='Base Color'):
    """Image x vertex colour into the material (the exporter turns it into baseColorTexture + COLOR_0)."""
    m = bpy.data.materials[matname]; nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    im = nt.nodes.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(path); im.image.pack()
    if slot == 'Base Color':
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
        nt.links.new(im.outputs['Color'], mx.inputs[6]); nt.links.new(vc.outputs['Color'], mx.inputs[7]); nt.links.new(mx.outputs[2], bs.inputs['Base Color'])
        if alpha: nt.links.new(im.outputs['Alpha'], bs.inputs['Alpha'])


class Rig:
    """bones: {name: dict(at=(x,y,z), parent=None|name, tail=(x,y,z)|None, len=0.15, side=(..)|None)} in three axes, in order."""
    def __init__(self, bones, name='Rig'):
        self.spec = bones; arm = bpy.data.armatures.new(name); self.ob = bpy.data.objects.new(name, arm)
        bpy.context.scene.collection.objects.link(self.ob); bpy.context.view_layer.objects.active = self.ob; self.ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        for n, b in bones.items():
            e = arm.edit_bones.new(n); h = B(b['at'])
            if b.get('tail') is not None:
                t = B(b['tail']); y = (t - h).normalized(); L = (t - h).length
                side = B(b.get('side') or (0, 0, 1)); z = side - y * side.dot(y)
                if z.length < 1e-3: z = Vector((1, 0, 0)) - y * y.x
                z.normalize()
            else: y, z, L = Vector((0, 0, 1)), Vector((0, -1, 0)), b.get('len', 0.15)
            x = y.cross(z).normalized()
            e.head = h; e.tail = h + y * L
            e.matrix = Matrix((( x.x, y.x, z.x, h.x), (x.y, y.y, z.y, h.y), (x.z, y.z, z.z, h.z), (0, 0, 0, 1))); e.length = L
            if b.get('parent'): e.parent = arm.edit_bones[b['parent']]; e.use_connect = False
        bpy.ops.object.mode_set(mode='OBJECT')
        for p in self.ob.pose.bones: p.rotation_mode = 'QUATERNION'
    def bind(self, obs):
        for o in obs:
            o.parent = self.ob; m = o.modifiers.new('Armature', 'ARMATURE'); m.object = self.ob
    def clip(self, name, dur, fn, step=2):
        """fn(t 0..1) -> {bone: dict(r=(rx,ry,rz) radians in the bone's own axes, q=Quaternion, l=(x,y,z) metres in own axes, s=(..))}"""
        ob = self.ob; ob.animation_data_create(); act = bpy.data.actions.new(name); ob.animation_data.action = act
        n = max(1, round(dur * FPS)); frames = sorted(set(list(range(0, n + 1, step)) + [n])); used, last = {}, {}
        for f in frames:
            pose = fn(f / n)
            for b, d in pose.items():
                pb = ob.pose.bones[b]
                if 'r' in d or 'q' in d:
                    q = d['q'].copy() if 'q' in d else Euler(d['r'], 'YXZ').to_quaternion()
                    if b in last and q.dot(last[b]) < 0: q.negate()
                    last[b] = q; pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
                if 'l' in d: pb.location = d['l']; pb.keyframe_insert('location', frame=f)
                if 's' in d: pb.scale = d['s']; pb.keyframe_insert('scale', frame=f)
        for fc in _fcurves(act):
            for k in fc.keyframe_points: k.interpolation = 'LINEAR'
        slot = ob.animation_data.action_slot
        tr = ob.animation_data.nla_tracks.new(); tr.name = name; st = tr.strips.new(name, 0, act)
        try: st.action_slot = slot
        except Exception: pass
        tr.mute = False; ob.animation_data.action = None
        for pb in ob.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)


def _fcurves(act):
    try: return list(act.fcurves)
    except AttributeError: pass
    return [fc for l in act.layers for s in l.strips for cb in s.channelbags for fc in cb.fcurves]


def bake_ao(obs, dist=0.6, rays=28, strength=0.75, floor=True, lo=0.35):
    """Ambient occlusion into the vertex colours (one value per point and normal)."""
    vs, fs = [], []
    for o in obs:
        if o.get('noblock'): continue
        k = len(vs); vs += [o.matrix_world @ v.co for v in o.data.vertices]; fs += [[k + i for i in p.vertices] for p in o.data.polygons]
    if floor: k = len(vs); vs += [Vector((-99, -99, 0)), Vector((99, -99, 0)), Vector((99, 99, 0)), Vector((-99, 99, 0))]; fs.append([k, k + 1, k + 2, k + 3])
    tree = BVHTree.FromPolygons(vs, fs, all_triangles=False)
    D = []
    for i in range(rays):
        a, b = (i + .5) / rays, i * 2.399963; r = math.sqrt(a); D.append((r * math.cos(b), r * math.sin(b), math.sqrt(1 - a)))
    for o in obs:
        if not o.get('ao', True): continue
        me = o.data; memo = {}; nl = len(me.loops); cn = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', cn); cn = [Vector(q) for q in cn.reshape(-1, 3).tolist()]; ca = me.color_attributes['Col'].data; col = np.empty(nl * 4, np.float32); ca.foreach_get('color', col); col = col.reshape(-1, 4)
        for li, l in enumerate(me.loops):
            n = cn[li]; key = (l.vertex_index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in memo:
                n = n.normalized(); a = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0)); u = n.cross(a).normalized(); w = n.cross(u)
                p = me.vertices[l.vertex_index].co + n * 0.004 * max(1, dist); s = 0
                for x, y, z in D:
                    h = tree.ray_cast(p, u * x + w * y + n * z, dist)
                    if h[0] is not None: s += 1 - (h[3] / dist) ** 0.7
                memo[key] = max(lo, 1 - strength * s / rays)
            col[li, :3] *= memo[key]
        ca.foreach_set('color', col.ravel())


def patch_glb(path, fn):
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); rest = d[20 + n:]
    fn(j); s = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); s += b' ' * (-len(s) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 20 + len(s) + len(rest)) + struct.pack('<I4s', len(s), b'JSON') + s + rest
    open(path, 'wb').write(out)


def export(path, blend=None, mats=None, extras=None, anim=True, frame_step=1, image='AUTO', sample=True, jpg=88):
    """mats: {material: {glTF overrides}}; extras: scene extras (dict)."""
    for o in bpy.context.scene.objects: o.select_set(True)
    if blend: bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_texcoords=True, export_normals=True,
              export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_skins=True, export_def_bones=False, export_rest_position_armature=True,
              export_extras=False, export_cameras=False, export_lights=False, export_image_format=image, export_jpeg_quality=jpg, export_influence_nb=4)
    if anim: kw.update(export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=sample, export_frame_step=frame_step, export_optimize_animation_size=True, export_nla_strips=True)
    else: kw.update(export_animations=False)
    bpy.ops.export_scene.gltf(**kw)
    def fix(j):
        for m in j.get('materials', []):
            o = (mats or {}).get(m['name'], {})
            for k, v in o.items():
                if k == 'pbr': m.setdefault('pbrMetallicRoughness', {}).update(v)
                else: m[k] = v
            if 'doubleSided' not in o: m['doubleSided'] = False
        if extras: j['scenes'][0]['extras'] = extras
        j['asset']['generator'] = 'Dhaka Escape _rigkit (Blender)'
    patch_glb(path, fix)
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); A = j['accessors']
    tri = sum(A[p['indices']]['count'] // 3 for m in j['meshes'] for p in m['primitives'])
    print(f"[rig] {os.path.basename(path)}: {tri} tris, {len(j['meshes'])} meshes, {len(j['skins'][0]['joints']) if j.get('skins') else 0} bones, clips {[a['name'] for a in j.get('animations', [])]}, {len(d) // 1024} KB", flush=True)
