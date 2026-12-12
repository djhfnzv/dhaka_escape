"""The sedan's cabin, fitted to the converted body (game/assets/vehicles/sedan.glb, from convert_sedan.py).

"C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --factory-startup --python D:\\gameBuild\\tools\\blender\\make_sedan_cabin.py
    [-- --out D:\\gameBuild\\game\\assets\\vehicles\\sedan_cabin.glb --preview D:\\path\\cabin.png]

A right-hand-drive compact's interior (after a 2000s Toyota): no gaps, because its shell IS the body: the body panels
around the cabin are copied, pushed 2.5 cm inward and turned to face inside, then coloured by zone (light headliner and
pillars, grey door cards, dark lower trim). Inside that: a rounded dashboard reaching the windscreen, instrument hood,
centre stack, three-spoke wheel on the right, pedals, console with gear lever and handbrake, cloth seats with bolsters
and headrests (two in front, a bench for three), door armrests, handles and speakers, visors, mirror, seat belts,
floor and parcel shelf. All shapes are bevelled and smoothed.

GLB: mesh 'Cabin' (COLOR_0 per vertex), mesh 'Wheel' (its node at the hub, spun about its local x by the game) and
'WheelPad' (the horn pad with its symbol, same pivot: the game turns it with the wheel and presses it in);
the game adds the lit dials and screen (models.js).
Axes in the GLB (three.js): +x forward, y up, z sideways, the driver's side at +z. About 20k triangles.
"""
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
arg = lambda k, d: argv[argv.index(k) + 1] if k in argv else d
OUT = arg('--out', r'D:\gameBuild\game\assets\vehicles\sedan_cabin.glb')
BODY = arg('--body', r'D:\gameBuild\game\assets\vehicles\sedan.glb')
PREVIEW = arg('--preview', None)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)

# three.js (x fwd, y up, z side) <-> Blender (x, -z, y)
def B(x, y, z): return Vector((x, -z, y))
def lin(h): c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]; return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

parts = []
def colour(ob, hexc, fn=None):
    """vertex colour for a whole object (fn(three_point) -> hex overrides per vertex)"""
    me = ob.data; ca = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        p = ob.matrix_world @ v.co; h = fn((p.x, p.z, -p.y)) if fn else hexc
        ca.data[v.index].color = (*lin(h), 1.0)
def finish(ob, hexc, bevel=0.0, seg=2, sub=0, fn=None, smooth=True):
    if bevel: m = ob.modifiers.new('bv', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'
    if sub: m = ob.modifiers.new('ss', 'SUBSURF'); m.levels = sub; m.render_levels = sub
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    if smooth:
        for p in ob.data.polygons: p.use_smooth = True
        try: ob.data.set_sharp_from_angle(angle=math.radians(38))
        except Exception: pass
    colour(ob, hexc, fn); parts.append(ob); return ob
def cube(name, size, at, rot=(0, 0, 0)):
    """size and at in three.js metres (x fwd, y up, z side); rot = (about x, about y, about z) in three.js axes, one at a time"""
    bpy.ops.mesh.primitive_cube_add(size=1); ob = bpy.context.object; ob.name = name
    ob.scale = (size[0], size[2], size[1]); bpy.ops.object.transform_apply(scale=True)
    ob.rotation_euler = (rot[0], -rot[2], rot[1])   # three.js x = Blender x, y (up) = Blender z, z = Blender -y
    bpy.ops.object.transform_apply(rotation=True); ob.location = B(*at)
    return ob
def cyl(name, r, depth, at, axis='x', verts=24, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, vertices=verts)
    ob = bpy.context.object; ob.name = name
    if axis == 'x': ob.rotation_euler = (0, math.pi / 2, 0)        # three.js x = Blender x
    elif axis == 'z': ob.rotation_euler = (math.pi / 2, 0, 0)      # three.js z = Blender -y
    bpy.ops.object.transform_apply(rotation=True); ob.location = B(*at); return ob

# ---------------------------------------------------------------- the shell: the body, turned inside out
bpy.ops.import_scene.gltf(filepath=BODY)
shell_src = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.split('.')[0] in ('Paint', 'Trim')]
for o in list(bpy.context.scene.objects):
    if o not in shell_src: bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in shell_src: o.select_set(True)
bpy.context.view_layer.objects.active = shell_src[0]; bpy.ops.object.join(); shell = bpy.context.object; shell.name = 'Shell'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bm = bmesh.new(); bm.from_mesh(shell.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
def three(v): return (v.x, v.z, -v.y)
# keep the panels around the cabin: between the dash and the rear shelf, above the sills (not bonnet, boot, wheels)
kill = [f for f in bm.faces if not (lambda c: -1.78 < c[0] < 1.2 and 0.22 < c[1] < 1.5 and abs(c[2]) > 0.25 or (c[1] > 1.25 and -1.78 < c[0] < 0.9))(three(f.calc_center_median()))]
bmesh.ops.delete(bm, geom=kill, context='FACES')
bm.normal_update()
for v in bm.verts: v.co -= v.normal * 0.025   # 2.5 cm inside the outer skin
bmesh.ops.reverse_faces(bm, faces=bm.faces[:])  # now it faces the cabin
bm.to_mesh(shell.data); bm.free()
for m in list(shell.data.color_attributes): shell.data.color_attributes.remove(m)
def zone(p):
    x, y, z = p
    if y > 1.02: return 0xb7b4ac                       # headliner, pillars
    if y > 0.86: return 0x8e9196                       # window sills
    if y > 0.42: return 0x6b6e73                       # door cards
    return 0x3c3e42                                    # lower trim
finish(shell, 0, fn=zone)

# ---------------------------------------------------------------- floor, firewall, footwells, parcel shelf
finish(cube('Floor', (2.9, 0.04, 1.5), (-0.33, 0.29, 0)), 0x2b2d30)
finish(cube('Firewall', (0.06, 0.55, 1.5), (1.12, 0.55, 0), (0, 0, 0.25)), 0x2b2d30)
finish(cube('Tunnel', (1.6, 0.12, 0.34), (0.2, 0.33, 0)), 0x2b2d30, bevel=0.04)
for z in (0.37, -0.37): finish(cube('Mat', (0.6, 0.012, 0.46), (0.46, 0.312, z)), 0x17181a, bevel=0.01)
finish(cube('Shelf', (0.32, 0.03, 1.36), (-1.58, 0.99, 0), (0, 0, 0.15)), 0x2a2b2e, bevel=0.01)
for z in (0.42, -0.42): finish(cyl('RearSpk', 0.06, 0.015, (-1.58, 1.01, z), 'y'), 0x161718)

# ---------------------------------------------------------------- dashboard (after a 2010s Suzuki / Toyota: charcoal, two-tone)
# one lofted body across the car: a rounded top running into the windscreen, a soft face, a lower panel; finely sampled
# so the bevels and smooth shading read as moulded plastic
TOP, FACE, LOW, RING, RECESS = 0x232427, 0x323438, 0x3e4145, 0xa3a8ae, 0x111214
prof = [(1.16, 1.025), (1.06, 1.05), (0.96, 1.056), (0.87, 1.047), (0.8, 1.025), (0.755, 0.992), (0.727, 0.95), (0.71, 0.89),
        (0.703, 0.81), (0.704, 0.73), (0.712, 0.66), (0.735, 0.6), (0.8, 0.566), (1.13, 0.55)]
bm = bmesh.new(); W = 0.735; rows = []
for i in range(9):
    z = -W + 2 * W * i / 8; bulge = 0.014 * (1 - (z / W) ** 2)   # a gentle sweep toward the middle
    rows.append([bm.verts.new(B(x - bulge, y, z)) for x, y in prof])
for ra, rb in zip(rows, rows[1:]):
    for i in range(len(prof) - 1): bm.faces.new((ra[i], ra[i + 1], rb[i + 1], rb[i]))
bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
me = bpy.data.meshes.new('Dash'); bm.normal_update(); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
dash = bpy.data.objects.new('Dash', me); bpy.context.scene.collection.objects.link(dash)
finish(dash, 0, bevel=0.012, seg=2, fn=lambda p: TOP if p[1] > 0.975 else FACE if p[1] > 0.64 else LOW)
# a seam across the passenger side and the glovebox lid with its handle
finish(cube('Seam', (0.006, 0.004, 0.5), (0.703, 0.86, -0.44)), 0x18191b)
finish(cube('Glove', (0.012, 0.15, 0.42), (0.706, 0.7, -0.4)), 0x383a3e, bevel=0.01, seg=2)
finish(cube('GloveH', (0.014, 0.018, 0.11), (0.699, 0.752, -0.4)), RING, bevel=0.005)
def vent(z, w=0.13, h=0.085, y=0.89, x=0.704):  # a silver ring, a dark recess and three slats
    finish(cube('VentRing', (0.018, h, w), (x - 0.006, y, z)), RING, bevel=0.012, seg=3)
    finish(cube('VentIn', (0.02, h - 0.018, w - 0.018), (x - 0.009, y, z)), RECESS, bevel=0.006)
    for k in (-1, 0, 1): finish(cube('Slat', (0.012, 0.005, w - 0.03), (x - 0.02, y + k * 0.019, z)), 0x4a4c50)
for z in (-0.62, 0.62): vent(z)
# centre panel, flush with the face: two vents with the hazard switch between them, the climate strip, then the screen
finish(cube('Centre', (0.022, 0.43, 0.32), (0.703, 0.745, 0)), 0x2a2b2e, bevel=0.016, seg=3)
for z in (-0.085, 0.085): vent(z, w=0.12, h=0.075, y=0.905, x=0.697)
finish(cube('Hazard', (0.014, 0.03, 0.03), (0.69, 0.905, 0)), 0xb3151c, bevel=0.005)
finish(cube('Climate', (0.012, 0.045, 0.24), (0.692, 0.79, 0)), 0x151617, bevel=0.006)
for k in (-1, 0, 1): finish(cyl('Knob', 0.019, 0.016, (0.684, 0.79, k * 0.085), 'x', 18), RING if k == 0 else 0x3a3b3e)
finish(cube('ScreenBezel', (0.012, 0.125, 0.2), (0.688, 0.66, 0)), 0x0f1011, bevel=0.008, seg=2)
finish(cube('Audio', (0.012, 0.03, 0.18), (0.691, 0.575, 0)), 0x151617, bevel=0.005)
# instrument binnacle: a moulded dome over the dials (upper half of a flattened sphere) and the dark recess they sit in
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=32, ring_count=16); dome = bpy.context.object; dome.name = 'Binnacle'
bm = bmesh.new(); bm.from_mesh(dome.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.02], context='VERTS'); bm.to_mesh(dome.data); bm.free()
dome.scale = (0.115, 0.245, 0.075); bpy.ops.object.transform_apply(scale=True)    # Blender x = forward, y = side, z = up
dome.location = B(0.77, 1.062, 0.37)
sol = dome.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.012
finish(dome, TOP)
finish(cube('Recess', (0.045, 0.13, 0.42), (0.708, 0.976, 0.37)), RECESS, bevel=0.015, seg=2)  # a pod in front of the dash face, seen through the wheel

# ---------------------------------------------------------------- steering: column, wheel (rim, hub, three spokes), stalks
WC, TILT = (0.52, 0.94, 0.37), math.radians(26)   # the dials show through the upper opening, between rim and pad   # wheel centre; leaning back toward the driver
# the wheel is its own object (rim, hub, three spokes) so the game can turn it: built round the origin with its axis along
# three.js x, then placed by the object's transform (the game spins it about that local x axis)
bpy.ops.mesh.primitive_torus_add(major_radius=0.185, minor_radius=0.027, major_segments=56, minor_segments=14)
rim = bpy.context.object; rim.rotation_euler = (0, math.pi / 2, 0); bpy.ops.object.transform_apply(rotation=True)
hub = cyl('Hub', 0.06, 0.05, (0.012, 0, 0), 'x', 24); spokes = []
# a modern wheel: side spokes at 3 and 9 o'clock and a wide lower V (about 5 and 7 o'clock), the dials above the pad
for a, L, Wd in ((0, 0.13, 0.05), (math.pi, 0.13, 0.05), (-math.pi / 2 - 0.62, 0.135, 0.07), (-math.pi / 2 + 0.62, 0.135, 0.07)):
    sp = cube('Spoke', (0.024, Wd, L), (0, 0, 0)); sp.location = B(0.008, math.sin(a) * 0.115, math.cos(a) * 0.115)
    sp.rotation_euler = (a, 0, 0); spokes.append(sp)
wparts = []
for ob, hexc, bv in [(rim, 0x1b1c1e, 0), (hub, 0x202123, 0.012)] + [(sp, 0x2c2d30, 0.014) for sp in spokes]:
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True)
    finish(ob, hexc, bevel=bv, seg=3); parts.remove(ob); wparts.append(ob)
bpy.ops.object.select_all(action='DESELECT')
for ob in wparts: ob.select_set(True)
bpy.context.view_layer.objects.active = wparts[0]; bpy.ops.object.join(); wheelObj = bpy.context.object; wheelObj.name = 'Wheel'
wheelObj.location = B(*WC); wheelObj.rotation_euler = (0, TILT, 0)   # Blender Y = three.js -z: the top leans toward the dash
# the horn pad (the airbag cover) with a horn symbol: its own object, on the same pivot, so the game can press it in
pad = cube('Pad', (0.05, 0.125, 0.19), (-0.012, -0.02, 0)); finish(pad, 0x26272a, bevel=0.033, seg=4); parts.remove(pad)
bell = cyl('HornBell', 0.013, 0.03, (-0.04, -0.02, 0.006), 'z', 14, r2=0.004); finish(bell, 0x7d8085); parts.remove(bell)
tube = cube('HornTube', (0.006, 0.007, 0.024), (-0.04, -0.02, -0.02)); finish(tube, 0x7d8085); parts.remove(tube)
bpy.ops.object.select_all(action='DESELECT')
for ob in (pad, bell, tube): ob.select_set(True)
bpy.context.view_layer.objects.active = pad; bpy.ops.object.join(); padObj = bpy.context.object; padObj.name = 'WheelPad'
padObj.location = B(*WC); padObj.rotation_euler = (0, TILT, 0)
col = cyl('Column', 0.04, 0.32, (0, 0, 0), 'x', 16, r2=0.05)
col.data.transform(Matrix.Rotation(TILT, 4, 'Y')); col.data.transform(Matrix.Translation(B(0.67, 0.885, 0.37))); finish(col, 0x26272a)
for k in (-1, 1): finish(cube('Stalk', (0.12, 0.014, 0.014), (0.62, 0.93, 0.37 + k * 0.07), (0, 0, -0.3)), 0x202123)
for i, z in enumerate((0.27, 0.37, 0.47)):   # pedals
    finish(cube('Pedal', (0.02, 0.07 if i else 0.09, 0.06 if i else 0.09), (0.98, 0.42, z), (0, 0, 0.5)), 0x303134, bevel=0.005)

# ---------------------------------------------------------------- console, gear lever with boot, handbrake, cupholders, armrest
finish(cube('Console', (1.15, 0.22, 0.24), (0.1, 0.43, 0)), 0x3a3c40, bevel=0.03, seg=3)
finish(cube('ConsoleTop', (0.42, 0.02, 0.2), (0.38, 0.545, 0)), 0x2a2b2e, bevel=0.008)
finish(cyl('Boot', 0.05, 0.06, (0.4, 0.58, 0), 'y', 16, r2=0.02), 0x1b1c1e)
finish(cyl('Lever', 0.011, 0.14, (0.4, 0.63, 0), 'y', 10), 0x1e1f21)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, segments=16, ring_count=10); k = bpy.context.object; k.location = B(0.4, 0.71, 0); finish(k, 0x2b2b2d)
finish(cube('Handbrake', (0.24, 0.035, 0.04), (0.05, 0.6, 0), (0, 0, 0.25)), 0x1e1f21, bevel=0.012)
for x in (0.2, 0.28): finish(cyl('Cup', 0.035, 0.01, (x, 0.556, 0), 'y', 16), 0x111112)
finish(cube('Armrest', (0.32, 0.08, 0.22), (-0.3, 0.6, 0)), 0x5b5e62, bevel=0.03, seg=3)

# ---------------------------------------------------------------- seats: cushion, bolsters, backrest, headrest on posts, base
FAB, FAB_IN, FAB_D = 0x54575d, 0x6e7278, 0x45484d
def seat(x, z, w, back, lean, heads):
    finish(cube('Cushion', (0.52, 0.13, w), (x, 0.4, z)), 0, bevel=0.045, seg=3, fn=lambda p: FAB_IN if abs(p[2] - z) < w / 2 - 0.09 and p[1] > 0.44 else FAB)
    for s in (-1, 1): finish(cube('Bolster', (0.48, 0.06, 0.07), (x, 0.485, z + s * (w / 2 - 0.04))), FAB_D, bevel=0.025, seg=3)
    bx, by = x - 0.32 - math.sin(lean) * back / 2, 0.45 + math.cos(lean) * back / 2
    finish(cube('Back', (0.12, back, w), (bx, by, z), (0, 0, lean)), 0, bevel=0.045, seg=3, fn=lambda p: FAB_IN if abs(p[2] - z) < w / 2 - 0.09 else FAB)
    for s in (-1, 1): finish(cube('BackBol', (0.13, back * 0.75, 0.07), (bx + 0.03, by - 0.04, z + s * (w / 2 - 0.04)), (0, 0, lean)), FAB_D, bevel=0.03, seg=3)
    for hz in heads:
        hx, hy = x - 0.32 - math.sin(lean) * (back + 0.12), 0.45 + math.cos(lean) * (back + 0.12)
        finish(cube('Head', (0.09, 0.17, 0.26), (hx, hy, hz), (0, 0, lean)), FAB, bevel=0.035, seg=3)
        for s in (-1, 1): finish(cyl('Post', 0.007, 0.1, (hx + 0.01, hy - 0.11, hz + s * 0.07), 'y', 8), 0x9a9da1)
for z in (0.37, -0.37):
    seat(-0.15, z, 0.52, 0.62, 0.2, [z])
    finish(cube('SeatBase', (0.42, 0.1, 0.4), (-0.15, 0.31, z)), 0x1d1e20, bevel=0.01)
seat(-0.98, 0, 1.36, 0.56, 0.26, [0.45, 0, -0.45])

# ---------------------------------------------------------------- doors: armrests, pulls, handles, speakers, switches; belts
for s in (-1, 1):
    zi = s * 0.665
    for x0, L in ((-0.02, 0.6), (-0.95, 0.46)):
        finish(cube('DoorArm', (L, 0.05, 0.09), (x0, 0.72, zi)), 0x55585c, bevel=0.02, seg=2)
        finish(cube('Handle', (0.09, 0.03, 0.02), (x0 + L / 2 - 0.12, 0.82, zi + s * 0.02)), 0xa8abaf, bevel=0.006)
    finish(cyl('Speaker', 0.07, 0.012, (0.32, 0.48, s * 0.672), 'z', 24), 0x18191a)
    finish(cube('Belt', (0.03, 0.62, 0.006), (-0.55, 0.92, s * 0.62), (0, 0, 0.35)), 0x1b1c1e)
for k in range(4): finish(cube('Switch', (0.04, 0.012, 0.025), (0.02 + k * 0.05, 0.75, 0.62)), 0x111112, bevel=0.003)

# ---------------------------------------------------------------- roof: visors, mirror, dome light
for z in (0.33, -0.33): finish(cube('Visor', (0.11, 0.014, 0.3), (0.12, 1.393, z)), 0xa9a69e, bevel=0.006)  # folded flat against the roof
finish(cube('Mirror', (0.03, 0.05, 0.2), (0.4, 1.33, 0)), 0x2a2b2e, bevel=0.012, seg=2)
finish(cyl('MirrorStem', 0.008, 0.07, (0.4, 1.39, 0), 'y', 8), 0x2a2b2e)
finish(cube('Dome', (0.1, 0.012, 0.16), (-0.3, 1.37, 0)), 0xe8e4d8, bevel=0.005)

# ---------------------------------------------------------------- one mesh, export
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); cab = bpy.context.object; cab.name = 'Cabin'
print('cabin triangles', sum(len(p.vertices) - 2 for p in cab.data.polygons))
cab.matrix_world = Matrix.Identity(4)
bpy.ops.object.select_all(action='DESELECT'); cab.select_set(True); wheelObj.select_set(True); padObj.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_materials='NONE',
                          export_vertex_color='ACTIVE', export_normals=True)
print('wrote', OUT)

if PREVIEW:  # a look from the driver's seat and one from the back seat
    m = bpy.data.materials.new('vc'); m.use_nodes = True; nt = m.node_tree; a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color']); nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
    cab.data.materials.append(m)
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = 1200, 640
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.75, 0.8, 0.85)
    sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 3; so = bpy.data.objects.new('s', sun); sc.collection.objects.link(so); so.rotation_euler = (0.6, 0.2, 2.4)
    cam = bpy.data.cameras.new('c'); cam.lens = 18; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    for i, (eye, look) in enumerate(((B(-0.24, 1.15, 0.37), B(1.0, 0.85, 0.2)), (B(-1.05, 1.2, 0.0), B(0.8, 0.8, 0.0)))):
        co.location = eye; d = look - eye; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = PREVIEW.replace('.png', f'_{i}.png'); bpy.ops.render.render(write_still=True)
