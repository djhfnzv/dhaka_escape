"""Convert "CNG" by asrafullislamsiam (Sketchfab, CC BY 4.0) into the game's CNG auto-rickshaw: game/assets/vehicles/cng.glb.

Source: data/asset_downloads/sketchfab_cng/unzipped/scene.gltf (unzip the Sketchfab glTF download there). It is a
detailed model (271k triangles, 2k PBR textures). This script:
  - drops the decorative leaves, the bolts and the model's own wheels (the game draws and spins its own wheels; their
    centres and size are measured from the model's tyres),
  - scales it to a real CNG (about 1.8 m to the top of the roof) and stands it on the ground, the body centred on x,
  - splits it into the meshes the game's vehicle contract knows: Paint (the green body: faces whose texture is green,
    so every CNG can take its own shade), Trim (everything else), Glass, Head (headlamp), Tail (tail lamps),
  - decimates each part to a budget (about 8k triangles in all) and bakes each texture into vertex colours
    (the game's vehicles are vertex-coloured, one draw call for many parked CNGs),
  - exports with scene extras dhaka_vehicle: wheelR, wheelW, wheelPos (front, rear left, rear right), head/tail lamp
    positions, plate, seats (driver, rear bench), eye (first-person), bounds.
Axes: Blender +x forward, +y the left side, z up -> glTF/three +x forward, y up, z = -Blender y.

  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --python tools\\blender\\convert_cng.py
"""
import bpy, bmesh, os, sys, json, math
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'data', 'asset_downloads', 'sketchfab_cng', 'unzipped', 'scene.gltf')
OUT = os.path.join(ROOT, 'game', 'assets', 'vehicles', 'cng.glb')
HEIGHT = 1.80            # ground to the top of the roof (m)

DROP = ('tree_small', 'Bolt', 'Tire_', 'Rim_', 'rear wheel rubber', 'rear wheel support', 'Key_')
GLASS = ('glass',)
HEAD = ('light_Material.003',)
TAIL = ('back light',)
# triangle budget per part (by object name prefix); the rest get BUDGET_DEFAULT ratio
BUDGET = {'rear mud guard': 5200, 'Front bumper': 1300, 'base cover': 450, 'mud flap': 450, 'hood support': 350, 'hood_': 700,
          'Seat_': 700, 'exaust': 120, 'engine cover support': 120, 'Steering': 300, 'switch': 140, 'dash meter': 120,
          'light_': 160, 'back light': 160, 'extra tire cover': 160, 'battery': 60, 'spring': 80, 'front support': 60,
          'front glass': 120, 'back glass': 60}


def log(*a):
    print('[cng]', *a, flush=True)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def select_only(o):
    for x in list(bpy.context.view_layer.objects):
        if x is not None:
            x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


# ---------------------------------------------------------------- texture colour of every face corner
_img_cache = {}


def image_array(img):
    if img.name not in _img_cache:
        w, h = img.size
        a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, img.channels)
        _img_cache[img.name] = a
    return _img_cache[img.name]


def base_of(mat):
    """(image or None, base colour factor rgba) of a material's Base Color input."""
    if not mat or not mat.use_nodes:
        return None, (0.6, 0.6, 0.6, 1)
    bs = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bs:
        return None, (0.6, 0.6, 0.6, 1)
    inp = bs.inputs['Base Color']
    fac = tuple(inp.default_value)
    img = None
    stack = [l.from_node for l in inp.links]
    while stack:
        n = stack.pop()
        if n.type == 'TEX_IMAGE' and n.image:
            img = n.image; break
        for i in n.inputs:
            stack += [l.from_node for l in i.links]
        if n.type == 'MIX' or n.type == 'MIX_RGB':
            pass
    return img, fac


def corner_colours(o):
    """sRGB colour of every loop (texture sampled at its UV, times the base factor)."""
    me = o.data
    uv = me.uv_layers.active.data if me.uv_layers else None
    out = np.ones((len(me.loops), 3), dtype=np.float32) * 0.6
    for p in me.polygons:
        mat = me.materials[p.material_index] if me.materials else None
        img, fac = base_of(mat)
        arr = image_array(img) if img is not None and img.size[0] > 0 else None
        for li in p.loop_indices:
            if arr is not None and uv is not None:
                u, v = uv[li].uv
                h, w = arr.shape[:2]
                x = int((u % 1.0) * (w - 1)); y = int((v % 1.0) * (h - 1))
                c = arr[y, x, :3]
            else:
                c = np.array([1.0, 1.0, 1.0])
            # factor is linear, texture pixels are sRGB-encoded floats: bring the factor to sRGB
            f = np.array([max(0.0, fac[i]) ** (1 / 2.2) for i in range(3)])
            out[li] = np.clip(c * f, 0, 1)
    return out


def set_corner_colours(o, cols):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for i, c in enumerate(cols):
        ca.data[i].color_srgb = (float(c[0]), float(c[1]), float(c[2]), 1.0)
    me.color_attributes.active_color = ca


# ---------------------------------------------------------------- build
def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    log('source', len(meshes), 'meshes', sum(tris(o) for o in meshes), 'tris')
    # wheels from the tyres (all three in one mesh): loose parts -> centre and radius
    tyre = next(o for o in meshes if o.name.startswith('Tire_'))
    mw = tyre.matrix_world
    pts = np.array([tuple(mw @ v.co) for v in tyre.data.vertices])
    groups = {'F': pts[pts[:, 0] > 1.0], 'L': pts[(pts[:, 0] < 1.0) & (pts[:, 1] > 0)], 'R': pts[(pts[:, 0] < 1.0) & (pts[:, 1] < 0)]}
    wheels = {}
    for k, g in groups.items():
        c = (g.min(0) + g.max(0)) / 2
        wheels[k] = (c, (g[:, 2].max() - g[:, 2].min()) / 2, g[:, 1].max() - g[:, 1].min())
    log('wheels', {k: (tuple(np.round(v[0], 3)), round(float(v[1]), 3), round(float(v[2]), 3)) for k, v in wheels.items()})
    for o in list(meshes):
        if o.name.startswith(DROP):
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    # unparent with transforms kept, apply
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for o in [x for x in bpy.data.objects if x.type != 'MESH']:
        bpy.data.objects.remove(o, do_unlink=True)
    for o in meshes:
        select_only(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # size and place: roof top at HEIGHT, wheels on the ground, body centred on x
    zmin_tyre = min(w[0][2] - w[1] for w in wheels.values())
    ztop = max(max((o.matrix_world @ Vector(c)).z for c in o.bound_box) for o in meshes)
    s = HEIGHT / (ztop - zmin_tyre)
    xs = [(o.matrix_world @ Vector(c)).x for o in meshes for c in o.bound_box]
    cx = (min(xs) + max(xs)) / 2
    T = lambda p: Vector(((p[0] - cx) * s, p[1] * s, (p[2] - zmin_tyre) * s))
    for o in meshes:
        for v in o.data.vertices:
            v.co = T(v.co)
        o.data.update()
    wheels = {k: (T(c), r * s, w * s) for k, (c, r, w) in wheels.items()}
    log('scale', round(s, 3), 'x centre', round(cx, 3))
    # decimate each part to its budget, then bake its colours
    for o in meshes:
        n = tris(o)
        budget = next((b for k, b in BUDGET.items() if o.name.startswith(k)), max(40, int(n * 0.25)))
        if n > budget:
            select_only(o)
            m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = budget / n; m.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=m.name)
        set_corner_colours(o, corner_colours(o))
    # sort into the contract's meshes
    def kind(o):
        if o.name.startswith(GLASS) or 'glass' in o.name:
            return 'Glass'
        if o.name.startswith(HEAD):
            return 'Head'
        if o.name.startswith(TAIL):
            return 'Tail'
        return 'Body'
    parts = {'Glass': [], 'Head': [], 'Tail': [], 'Body': []}
    for o in meshes:
        parts[kind(o)].append(o)
    lamp_pos = {}
    for k in ('Head', 'Tail'):
        P = [v.co for o in parts[k] for v in o.data.vertices]
        if P:
            if k == 'Tail':   # two lamps, one each side
                lamp_pos[k] = [[sum(p.x for p in Q) / len(Q), sum(p.z for p in Q) / len(Q), -sum(p.y for p in Q) / len(Q)] for Q in ([p for p in P if p.y > 0], [p for p in P if p.y <= 0]) if Q]
            else:
                lamp_pos[k] = [[sum(p.x for p in P) / len(P), sum(p.z for p in P) / len(P), 0.0]]
    # body: join, then split faces by colour: green -> Paint (stored grey-white: the game tints it), the rest Trim
    select_only(parts['Body'][0])
    for o in parts['Body'][1:]:
        o.select_set(True)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    me = body.data
    col = me.color_attributes['Col']
    green = []
    for p in me.polygons:
        c = np.mean([tuple(col.data[li].color_srgb)[:3] for li in p.loop_indices], axis=0)
        green.append(c[1] > c[0] * 1.18 and c[1] > c[2] * 1.12 and c[1] > 0.12)
    gl = [np.mean([tuple(col.data[li].color_srgb)[:3] for li in p.loop_indices], axis=0) for p, g in zip(me.polygons, green) if g]
    lum_avg = float(np.mean([0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] for c in gl])) if gl else 0.4
    for p, g in zip(me.polygons, green):
        if not g:
            continue
        for li in p.loop_indices:
            c = col.data[li].color_srgb
            l = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / lum_avg * 0.78
            col.data[li].color_srgb = (min(1, l), min(1, l), min(1, l), 1)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    paint_faces = [bm.faces[i] for i, g in enumerate(green) if g]
    trim_faces = [bm.faces[i] for i, g in enumerate(green) if not g]
    paint = body.copy(); paint.data = me.copy(); paint.name = paint.data.name = 'Paint'
    bpy.context.scene.collection.objects.link(paint)
    bpy.context.view_layer.update(); paint.select_set(False)   # (a copy comes selected: keep it out of the joins below)
    bmesh.ops.delete(bm, geom=paint_faces, context='FACES'); bm.to_mesh(me); bm.free()
    body.name = me.name = 'Trim'
    bm = bmesh.new(); bm.from_mesh(paint.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i, g in enumerate(green) if not g], context='FACES'); bm.to_mesh(paint.data); bm.free()
    # glass: a dark, slightly blue tint (parked CNGs draw it as it is; a driven one draws it see-through)
    for o in parts['Glass']:
        set_corner_colours(o, np.tile(np.array([0.16, 0.21, 0.25], dtype=np.float32), (len(o.data.loops), 1)))
    for k in ('Glass', 'Head', 'Tail'):
        if parts[k]:
            select_only(parts[k][0])
            for o in parts[k][1:]:
                o.select_set(True)
            bpy.ops.object.join()
            bpy.context.view_layer.objects.active.name = k
    # one plain material each (the game uses the vertex colours)
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        o.data.materials.clear()
        m = bpy.data.materials.new(o.name + 'Mat'); o.data.materials.append(m)
        for uvl in list(o.data.uv_layers):
            o.data.uv_layers.remove(uvl)
    # seats: from the seat cushions (driver in front of x = 0, the rear bench behind), first-person eye over the driver
    wF, wL, wR = wheels['F'], wheels['L'], wheels['R']
    r = float((wF[1] + wL[1] + wR[1]) / 3)
    wheelPos = [[round(wF[0].x, 3), round(r, 3), 0.0], [round(wL[0].x, 3), round(r, 3), round(-wL[0].y, 3)], [round(wR[0].x, 3), round(r, 3), round(-wR[0].y, 3)]]
    allv = [v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
    bounds = [[round(min(p.x for p in allv), 3), round(min(p.z for p in allv), 3), round(min(-p.y for p in allv), 3)],
              [round(max(p.x for p in allv), 3), round(max(p.z for p in allv), 3), round(max(-p.y for p in allv), 3)]]
    ex = dict(wheelR=round(r, 3), wheelW=round(float(wL[2]), 3), wheelPos=wheelPos,
              head=[[round(a, 3) for a in p] for p in lamp_pos.get('Head', [])], tail=[[round(a, 3) for a in p] for p in lamp_pos.get('Tail', [])],
              plates=[[round(bounds[0][0] - 0.01, 3), round(wheelPos[1][1] + 0.45, 3), 0.0, -1]], bounds=bounds)
    bpy.context.scene['dhaka_vehicle'] = json.dumps(ex)
    report = {o.name: tris(o) for o in bpy.data.objects if o.type == 'MESH'}
    log('parts', report, 'total', sum(report.values()))
    log('extras', ex)
    for o in bpy.context.scene.objects:
        o.select_set(o.type == 'MESH')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT', export_extras=True,
                              export_vertex_color='ACTIVE', export_animations=False, export_cameras=False, export_lights=False)
    log('wrote', OUT, os.path.getsize(OUT), 'bytes')


main()
