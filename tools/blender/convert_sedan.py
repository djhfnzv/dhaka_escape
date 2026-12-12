"""Convert the downloaded compact car (data/asset_downloads/free3d_compact_car, Blender 2.79 .blend) into the game's sedan.

"C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --disable-autoexec <the .blend>
    --python D:\\gameBuild\\tools\\blender\\convert_sedan.py [-- --out D:\\gameBuild\\game\\assets\\vehicles\\sedan.glb]

Writes one GLB with five meshes that models.js turns into the sedan contract (paint / trim / wheel / lights / plates):
  Paint   the body panels (material CARR): white, recoloured per car by the game
  Trim    grilles, handles, mirrors, trim strips: each face coloured from its material (COLOR_0)
  Glass   windows and windscreen; Head / Tail  the head and tail lamp lenses (driven cars light them up)
The model's own wheels (14k triangles each) are dropped; the game draws its wheels at the size and places recorded in
the scene extras: wheelR, wheelW, wheelPos [[x, y, z] x4, front first], head / tail light points, plate points.
Axes in the GLB (three.js): +x forward, y up, z sideways; wheels touch y = 0; the axles are centred on x = 0.
Length scaled to 4.38 m (the old sedan). Modifiers are applied with subdivision off (the cage), mirrors on; then
the two meshes are decimated to about 3,600 triangles in all.
"""
import bpy, bmesh, sys, json, math
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[argv.index('--out') + 1] if '--out' in argv else r'D:\gameBuild\game\assets\vehicles\sedan.glb'
LENGTH = 4.38
PAINT_MATS = {'CARR'}
# which part each material belongs to (three.js axes, front +x; from a --diag run) and colours to use instead of the
# file's placeholder white: Head = headlamp lenses, Tail = tail lamps, Glass = windows and windscreen
PART = {'Material.006': 'Head', 'LN': 'Tail', 'Material.005': 'Glass'}
RECOLOUR = {'Material.008': (0.012, 0.012, 0.013),   # the cowl grille under the windscreen: black plastic
            'Material.006': (0.62, 0.66, 0.69),      # headlamp lenses
            'LN': (0.30, 0.01, 0.015),               # tail lamps
            'Material.005': (0.02, 0.028, 0.035),    # windscreen
            'VD': (0.02, 0.028, 0.035),              # side and rear windows (and dark lamp housings below them)
            'Material.883': (0.35, 0.38, 0.40)}      # mirror glass
DECIMATE = {'Paint': 0.5, 'Trim': 0.4, 'Glass': 0.7, 'Head': 0.6, 'Tail': 0.8}  # about 3,700 triangles in all (8,000 before)

# ---- keep only the visible car meshes
for o in list(bpy.data.objects):
    if o.type != 'MESH' or not o.visible_get() or o.name.startswith('Plane'):
        bpy.data.objects.remove(o, do_unlink=True)
wheels = [o for o in bpy.data.objects if o.name.startswith('roda')]
body = [o for o in bpy.data.objects if o not in wheels]
# wheel centres and size (world space, Blender axes)
wc = []
for w in wheels:
    bb = [w.matrix_world @ Vector(c) for c in w.bound_box]
    mn = Vector([min(v[i] for v in bb) for i in range(3)]); mx = Vector([max(v[i] for v in bb) for i in range(3)])
    wc.append(((mn + mx) / 2, (mx.z - mn.z) / 2, mx.y - mn.y))
for w in wheels: bpy.data.objects.remove(w, do_unlink=True)

# ---- apply modifiers (subdivision off), gather triangles with their material
dg = bpy.context.evaluated_depsgraph_get()
for o in body:
    for m in o.modifiers:
        if m.type == 'SUBSURF': m.levels = 0; m.render_levels = 0
dg.update()
tris = []  # (paint?, colour, [3 world points])
for o in body:
    ev = o.evaluated_get(dg); me = ev.to_mesh()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces[:])
    mats = [s.material for s in o.material_slots]
    for f in bm.faces:
        mat = mats[f.material_index] if f.material_index < len(mats) else None
        name = mat.name if mat else ''
        col = RECOLOUR.get(name) or (tuple(mat.diffuse_color[:3]) if mat else (0.5, 0.5, 0.5))
        tris.append((name in PAINT_MATS, col, name, [o.matrix_world @ v.co for v in f.verts]))
    bm.free(); ev.to_mesh_clear()
print('triangles', len(tris), 'paint', sum(1 for t in tris if t[0]))

# ---- frame: which end is the front? the head lamps (white glass) vs the red tail lamps
def mean_x(pred):
    xs = [sum(p.x for p in t[3]) / 3 for t in tris if pred(t)]
    return sum(xs) / len(xs) if xs else None
tail_x = mean_x(lambda t: t[1][0] > 0.2 and t[1][1] < 0.05 and t[1][2] < 0.05)   # red
xs = [p.x for t in tris for p in t[3]]; x0, x1 = min(xs), max(xs)
front_is_plus = tail_x is None or tail_x < (x0 + x1) / 2
print('x range', round(x0, 2), round(x1, 2), 'tail lamps at', tail_x, '-> front is', '+x' if front_is_plus else '-x')
axle_x = sorted(set(round(c[0].x, 2) for c in wc))
mid_x = (axle_x[0] + axle_x[-1]) / 2
ground = min(c[0].z - c[1] for c in wc)
mid_y = sum(c[0].y for c in wc) / len(wc)
S = LENGTH / (x1 - x0)
fx = 1 if front_is_plus else -1
# Blender (x fwd*, y side, z up) -> three.js (x fwd, y up, z side): x' = fx*(x - mid_x)*S, y' = (z - ground)*S, z' = -fx*(y - mid_y)*S
def T(p): return ((p.x - mid_x) * S * fx, (p.z - ground) * S, -(p.y - mid_y) * S * fx)

if '--diag' in argv:  # where each material sits on the car (three.js axes)
    import collections
    by = collections.defaultdict(list)
    for t in tris: by[(t[2], tuple(round(c, 2) for c in t[1]))] += [T(p) for p in t[3]]
    for (nm, col), P in sorted(by.items(), key=lambda kv: -len(kv[1])):
        mn = [round(min(p[i] for p in P), 2) for i in range(3)]; mx = [round(max(p[i] for p in P), 2) for i in range(3)]
        print(f"DIAG {nm:24s} col={col} tris={len(P) // 3:5d} x {mn[0]}..{mx[0]}  y {mn[1]}..{mx[1]}  z {mn[2]}..{mx[2]}")
    raise SystemExit

# ---- build the two output meshes
def part_of(t):
    c = T(sum(t[3], Vector()) / 3)
    if -1.6 < c[0] < 0.95 and 0.25 < c[1] < 1.3 and abs(c[2]) < 0.68 and t[2] not in ('VD', 'Material.005'):
        return None  # the model's own crude interior (seats, wheel): the game draws a full cabin there (models.js sedanCabin)
    if t[0]: return 'Paint'
    if t[2] in PART: return PART[t[2]]
    if t[2] == 'VD':
        if c[1] > 0.85: return 'Glass'                                    # windows
        if c[0] > 1.45 and abs(c[2]) > 0.3 and c[1] > 0.55: return 'Head'  # the dark covers over the headlamps: they light up too
    return 'Trim'
def build(name, sel, with_col):
    me = bpy.data.meshes.new(name); verts, faces, cols = [], [], []
    for t in tris:
        if part_of(t) != sel: continue
        base = len(verts); pts = [T(p) for p in t[3]]
        if fx < 0: pts = pts[::-1]  # the x flip mirrors the winding back
        verts += pts; faces.append((base, base + 1, base + 2)); cols += [t[1]] * 3
    me.from_pydata(verts, [], faces); me.update()
    if with_col:
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for li, l in enumerate(me.loops): ca.data[li].color = (*cols[l.vertex_index], 1.0)
    else:
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for d in ca.data: d.color = (1, 1, 1, 1)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    # merge duplicate corners so smooth shading works across the panels, keep hard edges past 40 degrees
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    try: me.set_sharp_from_angle(angle=math.radians(40))
    except Exception: pass
    # fewer triangles: dozens of parked sedans are drawn at once (collapse keeps the colours)
    dm = ob.modifiers.new('dec', 'DECIMATE'); dm.ratio = DECIMATE[name]
    # the GLB exporter writes Y-up: undo its rotation so our three.js axes come out as written
    ob.matrix_world = Matrix.Rotation(math.radians(90), 4, 'X')
    return ob
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
parts = {n: build(n, n, n != 'Paint') for n in ('Paint', 'Trim', 'Glass', 'Head', 'Tail')}; paint, trim = parts['Paint'], parts['Trim']

# ---- wheels, lamps and plates for the game (three.js axes)
wr = sum(c[1] for c in wc) / len(wc) * S; ww = sum(c[2] for c in wc) / len(wc) * S
wp = sorted([T(c[0]) for c in wc], key=lambda p: -p[0])
lamp = lambda pred: [T(p) for t in tris if pred(t) for p in t[3]]
def two(points):  # left and right lamp centres
    L = [p for p in points if p[2] > 0]; R = [p for p in points if p[2] <= 0]
    c = lambda P: [round(sum(q[i] for q in P) / len(P), 3) for i in range(3)] if P else None
    return [x for x in (c(L), c(R)) if x]
head = two(lamp(lambda t: part_of(t) == 'Head'))
tail = two(lamp(lambda t: part_of(t) == 'Tail'))
allp = [T(p) for t in tris for p in t[3]]
xmax = max(p[0] for p in allp); xmin = min(p[0] for p in allp)
if not head: head = [[round(xmax - 0.05, 3), 0.7, 0.55], [round(xmax - 0.05, 3), 0.7, -0.55]]
if not tail: tail = [[round(xmin + 0.05, 3), 0.85, 0.56], [round(xmin + 0.05, 3), 0.85, -0.56]]
extras = {'wheelR': round(wr, 3), 'wheelW': round(ww, 3), 'wheelPos': [[round(v, 3) for v in p] for p in wp],
          'head': head, 'tail': tail, 'plates': [[round(xmax + 0.01, 3), 0.42, 0, 1], [round(xmin - 0.01, 3), 0.55, 0, -1]],
          'bounds': [[round(min(p[i] for p in allp), 3) for i in range(3)], [round(max(p[i] for p in allp), 3) for i in range(3)]],
          'source': 'Compact Car (Generic) by magildo_bernardes, free3d.com'}
bpy.context.scene['dhaka_sedan'] = json.dumps(extras)
print('extras', json.dumps(extras))
print('tris out', {n: len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().polygons) for n, o in parts.items()})
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_extras=True, export_yup=True, export_apply=True,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='NONE', export_normals=True)
print('wrote', OUT)
