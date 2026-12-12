"""Contact sheet of game characters: each GLB in a few poses (clip, frame), front and side, Workbench render.

  blender -b --factory-startup --python tools/blender/preview_characters.py -- out.png human_m.glb [human_f.glb ...]
Options after the files: --poses Idle:0,Walk:8,Run:5,Swing:10,Sit:20  --outfit lungi|pants|salwar|saree
"""
import bpy, sys, os, math
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = ARGS[0]
FILES = [a for a in ARGS[1:] if a.endswith('.glb')]
POSES = [('Idle', 0), ('Walk', 8), ('Run', 6), ('Swing', 9), ('Sit', 20)]
if '--poses' in ARGS:
    POSES = [(p.split(':')[0], int(p.split(':')[1])) for p in ARGS[ARGS.index('--poses') + 1].split(',')]
OUTFIT = ARGS[ARGS.index('--outfit') + 1] if '--outfit' in ARGS else None
ZOOM = float(ARGS[ARGS.index('--zoom') + 1]) if '--zoom' in ARGS else 2.0   # ortho height (m)
CZ = float(ARGS[ARGS.index('--cz') + 1]) if '--cz' in ARGS else 0.9        # camera centre height
SHOW_M = {'Body', 'Head', 'Head_1', 'HairShort', 'Shirt', 'Lungi', 'Sandals'}
SHOW_F = {'Body', 'Head', 'Head_1', 'HairLong', 'Kameez', 'Salwar', 'Sandals', 'Orna'}
if OUTFIT == 'pants':
    SHOW_M = SHOW_M - {'Lungi'} | {'Pants'}
if OUTFIT == 'saree':
    SHOW_F = SHOW_F - {'Kameez', 'Salwar', 'Orna'} | {'Shirt', 'Saree'}
if OUTFIT == 'bare':
    SHOW_F = SHOW_F - {'Orna'}
if OUTFIT == 'hijab':
    SHOW_F = SHOW_F - {'Orna', 'HairLong'} | {'Hijab'}
if OUTFIT == 'cap':
    SHOW_M = SHOW_M - {'HairShort'} | {'Cap', 'HairShort_Cap'}
if OUTFIT == 'tupi':
    SHOW_M = SHOW_M - {'HairShort'} | {'Tupi', 'HairShort_Tupi'}
if OUTFIT == 'gamchha':
    SHOW_M = SHOW_M - {'HairShort'} | {'Gamchha', 'HairShort_Gamchha'}
if OUTFIT == 'hitched':
    SHOW_M = SHOW_M - {'Lungi'} | {'LungiShort'}
if OUTFIT == 'none':
    SHOW_M = {'Body', 'Head', 'Head_1', 'HairShort'}
    SHOW_F = {'Body', 'Head', 'Head_1', 'HairLong'}

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
# --tint Top=ffffff,Accent=1aa39a : material base colours (as the game recolours them)
TINT = {}
if '--tint' in ARGS:
    for kv in ARGS[ARGS.index('--tint') + 1].split(','):
        k, v = kv.split('=')
        TINT[k] = tuple(int(v[i:i + 2], 16) / 255 for i in (0, 2, 4))


def tint_all():
    for m in bpy.data.materials:
        base = m.name.split('.')[0]
        if base in TINT:
            c = TINT[base]
            m.diffuse_color = (c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2, 1)   # (what Workbench shows)
        if base in TINT and m.use_nodes:
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    c = TINT[base]
                    n.inputs['Base Color'].default_value = (c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2, 1)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'TEXTURE'
sc.display.shading.show_shadows = False
sc.render.resolution_x, sc.render.resolution_y = 300, 520
sc.render.film_transparent = False
sc.world = bpy.data.worlds.new('w') if not sc.world else sc.world
sc.world.color = (0.82, 0.83, 0.85)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = 'ORTHO'
cam.data.ortho_scale = ZOOM

tiles = []
for fi, f in enumerate(FILES):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f)
    objs = [o for o in bpy.data.objects if o not in before]
    rig = next(o for o in objs if o.type == 'ARMATURE')
    tint_all()
    female = 'human_f' in os.path.basename(f)
    show = SHOW_F if female else SHOW_M
    for o in objs:
        if o.type == 'MESH':
            base = o.name.split('.')[0]
            vis = base in show or (o.parent is None and False)
            o.hide_render = not vis
            if o.parent is None and not o.vertex_groups:
                o.hide_render = True
    for pi, (clip, frame) in enumerate(POSES):
        act = bpy.data.actions.get(clip) or next((a for a in bpy.data.actions if a.name.startswith(clip)), None)
        if act is None:
            continue
        rig.animation_data_create()
        rig.animation_data.action = act
        try:
            rig.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        sc.frame_set(frame)
        views = [((0, -6, CZ), (math.radians(90), 0, 0)), ((6, 0, CZ), (math.radians(90), 0, math.radians(90)))]
        if '--back' in ARGS:   # back and three-quarter back instead
            views = [((0, 6, CZ), (math.radians(90), 0, math.radians(180))), ((4.2, 4.2, CZ), (math.radians(90), 0, math.radians(135)))]
        for side, (loc, rot) in enumerate(views):
            cam.location = loc
            cam.rotation_euler = rot
            p = os.path.join(os.path.dirname(OUT), f'_tile_{fi}_{pi}_{side}.png')
            sc.render.filepath = p
            bpy.ops.render.render(write_still=True)
            tiles.append((fi, pi, side, p))
    for o in objs:
        o.hide_render = True

# assemble
import numpy as np
W, H = 300, 520
rows = len(FILES)
cols = len(POSES) * 2
sheet = np.ones((rows * H, cols * W, 4), dtype=np.float32)
for fi, pi, side, p in tiles:
    im = bpy.data.images.load(p)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)[::-1]
    r, c = fi, pi * 2 + side
    sheet[r * H:(r + 1) * H, c * W:(c + 1) * W] = a
    bpy.data.images.remove(im)
    os.remove(p)
img = bpy.data.images.new('sheet', cols * W, rows * H, alpha=True)
img.pixels = sheet[::-1].ravel()
img.filepath_raw = OUT
img.file_format = 'PNG'
img.save()
print('SHEET', OUT)
