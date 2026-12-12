"""Realistic people for Dhaka Escape from MPFB (MakeHuman for Blender, CC0 assets), on the game's own rig.

The procedural characters (make_characters.py) define the rig (19 bones), all 42 clips and the clothing (lungi, shirt,
pants, kameez, salwar, saree, hats, sandals) the character creator toggles. This script keeps all of that and swaps the
body: an MPFB human (with its eyes, eyebrows, eyelashes and hair from the CC0 MakeHuman system assets) is posed and
stretched onto the game rig's rest pose (each MPFB bone moved onto the matching game joint, fingers curled into a loose
hand), the pose is applied to the meshes, the MPFB skin weights are folded onto the 19 game bones, and every garment is
pushed out wherever the new body would show through it. Clips, garment meshes and material names are unchanged, so
characters.js needs nothing new beyond the textured skin.

Input:  data/mpfb/src/human_{m,f}.glb   the procedural characters (make_characters.py output; copied there the
                                         first time from game/assets/characters/)
Output: game/assets/characters/human_{m,f}.glb

Run (MPFB installed in the project-local Blender profile data/mpfb/blender_res, see tools/blender/README.md):
  set BLENDER_USER_RESOURCES=D:\\gameBuild\\data\\mpfb\\blender_res
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools\\blender\\make_mpfb_characters.py -- [--only m,f] [--preview]
"""
import bpy, os, sys, json, struct, shutil, math
import bmesh
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CHAR = os.path.join(ROOT, 'game', 'assets', 'characters')
SRC = os.path.join(ROOT, 'data', 'mpfb', 'src')
PREV = os.path.join(ROOT, 'docs', 'previews')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = set(ARGS[ARGS.index('--only') + 1].split(',')) if '--only' in ARGS else {'m', 'f'}
PREVIEW = '--preview' in ARGS

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

# ---------------------------------------------------------------- the people
# MakeHuman macros (0..1): age 0.5 = 25 years; race weights blend the three base shapes (a South Asian look sits between
# asian and african with a little caucasian). Body texture: a mid-tone skin; the game tints it to the chosen tone.
PEOPLE = {
    'm': dict(macros=dict(gender=1.0, age=0.52, muscle=0.56, weight=0.47, proportions=0.62, height=0.5, cupsize=0.5, firmness=0.5,
                          race=dict(asian=0.5, african=0.3, caucasian=0.2)),
              skin=['skins/young_asian_male/young_asian_male.mhmat', 'skins/young_african_male/young_african_male.mhmat'],
              hair={'HairShort': 'hair/short02/short02.mhclo'},
              brows='eyebrows/eyebrow001/eyebrow001.mhclo'),
    'f': dict(macros=dict(gender=0.0, age=0.5, muscle=0.5, weight=0.5, proportions=0.62, height=0.5, cupsize=0.55, firmness=0.55,
                          race=dict(asian=0.5, african=0.3, caucasian=0.2)),
              skin=['skins/young_asian_female/young_asian_female.mhmat', 'skins/young_african_female/young_african_female.mhmat'],
              hair={'HairLong': 'hair/long01/long01.mhclo'},
              brows='eyebrows/eyebrow010/eyebrow010.mhclo'),
}
EYES = 'eyes/low-poly/low-poly.mhclo'
LASHES = 'eyelashes/eyelashes01/eyelashes01.mhclo'
BODY_TRIS = 7000          # the body is decimated to about this many triangles

# MPFB game_engine bone -> game bone (weights folded; spine_02 is shared between Spine and Chest)
FOLD = {'Root': 'Hips', 'pelvis': 'Hips', 'spine_01': 'Spine', 'spine_03': 'Chest', 'neck_01': 'Neck', 'head': 'Head'}
for s, S in (('l', 'L'), ('r', 'R')):
    FOLD.update({f'clavicle_{s}': f'Shoulder.{S}', f'upperarm_{s}': f'UpperArm.{S}', f'lowerarm_{s}': f'LowerArm.{S}',
                 f'hand_{s}': f'Hand.{S}', f'thigh_{s}': f'UpperLeg.{S}', f'calf_{s}': f'LowerLeg.{S}',
                 f'foot_{s}': f'Foot.{S}', f'ball_{s}': f'Foot.{S}'})
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for k in (1, 2, 3):
            FOLD[f'{f}_0{k}_{s}'] = f'Hand.{S}'
SPLIT = {'spine_02': (('Spine', 0.5), ('Chest', 0.5))}

# garments and their clearance from the new skin (m)
GARMENTS = {'Shirt': 0.010, 'Kameez': 0.010, 'Pants': 0.009, 'Salwar': 0.009, 'Lungi': 0.012, 'Saree': 0.012,
            'Orna': 0.014, 'Sandals': 0.004, 'Tupi': 0.006, 'Cap': 0.006, 'Gamchha': 0.008, 'Hijab': 0.006, 'Beard': 0.002}


def log(*a):
    print('[mpfb]', *a, flush=True)


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for b in list(coll):
            if b.users == 0:
                coll.remove(b)


def glb_json(path):
    d = open(path, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]
    return json.loads(d[20:20 + n])


def asset(rel):
    """Absolute path of a MakeHuman system asset (MPFB's user data, then its bundled data), or None."""
    for base in (LocationService.get_user_data(), LocationService.get_mpfb_data()):
        p = os.path.join(base, rel)
        if os.path.isfile(p):
            return p
    return None


def select_only(o):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_modifiers(o, types):
    select_only(o)
    if o.data.shape_keys:   # MPFB's body sliders are shape keys: keep their mix as the mesh
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for m in list(o.modifiers):
        if m.type in types:
            bpy.ops.object.modifier_apply(modifier=m.name)


# ---------------------------------------------------------------- 1. the game character (rig, clips, garments)
def load_game(sex):
    os.makedirs(SRC, exist_ok=True)
    src = os.path.join(SRC, f'human_{sex}.glb')
    if not os.path.exists(src):
        shutil.copy(os.path.join(CHAR, f'human_{sex}.glb'), src)
    clips = glb_json(src)['scenes'][0].get('extras', {}).get('clips', {})
    bpy.ops.import_scene.gltf(filepath=src)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.parent is None and not o.vertex_groups:
            bpy.data.objects.remove(o, do_unlink=True)   # the importer's bone-shape icosphere
    J = {b.name: (rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones}
    return rig, clips, J


# ---------------------------------------------------------------- 2. the MPFB human with its body parts
def make_human(sex):
    P = PEOPLE[sex]
    d = TargetService.get_default_macro_info_dict()
    for k, v in P['macros'].items():
        d[k] = dict(v) if isinstance(v, dict) else v
    h = HumanService.create_human(macro_detail_dict=d)   # (keeps the joint helpers the rig is fitted to)
    h.name = 'MPFB_' + sex
    rig = HumanService.add_builtin_rig(h, 'game_engine')
    parts = {}
    for kind, rel, name in [('Eyes', EYES, 'Eyes'), ('Eyebrows', P['brows'], 'Brows'), ('Eyelashes', LASHES, 'Lashes')] + \
                           [('Hair', rel, name) for name, rel in P['hair'].items()]:
        p = asset(rel)
        if not p:
            log('missing asset', rel)
            continue
        o = HumanService.add_mhclo_asset(p, h, asset_type=kind, subdiv_levels=0, material_type='MAKESKIN')
        o.name = name
        parts[name] = o
    skin = next((asset(r) for r in P['skin'] if asset(r)), None)
    if skin:
        HumanService.set_character_skin(skin, h, skin_type='MAKESKIN')
    else:
        log('missing skin', P['skin'])
    return h, rig, parts


# ---------------------------------------------------------------- 3. pose MPFB onto the game rig's rest pose
def fit_pose(mrig, J):
    """Every MPFB bone is set (armature space, no scale inheritance) so its head sits on the matching game joint and
    it points along the game bone, stretched to the game bone's length; fingers curl into a loose hand."""
    for b in mrig.data.bones:
        b.inherit_scale = 'NONE'
    W = mrig.matrix_world
    Wi = W.inverted()
    rest = {b.name: (b.head_local.copy(), b.tail_local.copy(), b.matrix_local.copy()) for b in mrig.data.bones}

    def mdir(n):
        h, t, _ = rest[n]
        return (W @ t) - (W @ h)

    def put(name, head_w, dir_w=None, length_w=None):
        h, t, ML = rest[name]
        d0 = (t - h)
        L0 = d0.length
        R = ML.to_3x3()
        if dir_w is not None:
            dl = (Wi.to_3x3() @ dir_w).normalized()
            R = d0.normalized().rotation_difference(dl).to_matrix() @ R
        s = (Wi.to_3x3() @ (dir_w.normalized() * length_w)).length / L0 if (dir_w is not None and length_w) else 1.0
        M = Matrix.Translation(Wi @ head_w) @ R.to_4x4() @ Matrix.Diagonal((1.0, s, 1.0, 1.0))
        pb = mrig.pose.bones[name]
        pb.matrix = M
        bpy.context.view_layer.update()

    jh = lambda n: J[n][0]
    jt = lambda n: J[n][1]
    jd = lambda n: J[n][1] - J[n][0]
    # trunk: pelvis at the game hips, the spine chain stretched (directions kept) so MPFB's shoulder joints come to the
    # game's shoulder height (fitting the neck instead hunched the shoulders: the game rig's shoulders sit high); the
    # neck then reaches from where the trunk put it to the game's head joint
    m_pel = W @ rest['pelvis'][0]
    m_sh = (W @ rest['upperarm_l'][0]).z
    s_trunk = (jh('UpperArm.L').z - jh('Hips').z) / (m_sh - m_pel.z)
    for n in ('pelvis', 'spine_01', 'spine_02', 'spine_03'):
        hw = W @ rest[n][0]
        put(n, jh('Hips') + (hw - m_pel) * s_trunk, mdir(n), mdir(n).length * s_trunk)
    nh = jh('Hips') + (W @ rest['neck_01'][0] - m_pel) * s_trunk
    put('neck_01', nh, jh('Head') - nh, (jh('Head') - nh).length)
    put('head', jh('Head'), mdir('head'), mdir('head').length)
    for s, S in (('l', 'L'), ('r', 'R')):
        ch = W @ mrig.pose.bones[f'clavicle_{s}'].head   # where the stretched trunk carried it
        put(f'clavicle_{s}', ch, jh(f'UpperArm.{S}') - ch, (jh(f'UpperArm.{S}') - ch).length)
        put(f'upperarm_{s}', jh(f'UpperArm.{S}'), jd(f'UpperArm.{S}'), jd(f'UpperArm.{S}').length)
        put(f'lowerarm_{s}', jh(f'LowerArm.{S}'), jd(f'LowerArm.{S}'), jd(f'LowerArm.{S}').length)
        put(f'hand_{s}', jh(f'Hand.{S}'), jd(f'Hand.{S}'), mdir(f'hand_{s}').length)
        put(f'thigh_{s}', jh(f'UpperLeg.{S}'), jd(f'UpperLeg.{S}'), jd(f'UpperLeg.{S}').length)
        put(f'calf_{s}', jh(f'LowerLeg.{S}'), jd(f'LowerLeg.{S}'), jd(f'LowerLeg.{S}').length)
        put(f'foot_{s}', jh(f'Foot.{S}'), None)   # MPFB's own flat foot, moved to the game ankle
        bpy.context.view_layer.update()
        # a loose, relaxed hand: each finger joint bends about 35-50 degrees, the thumb a little across
        for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
            for k in (1, 2, 3):
                pb = mrig.pose.bones.get(f'{f}_0{k}_{s}')
                if not pb:
                    continue
                pb.rotation_mode = 'XYZ'
                a = (0.35 if f == 'thumb' else (0.55 if k == 1 else 0.75))
                pb.rotation_euler = (a, 0, 0)
        bpy.context.view_layer.update()


# ---------------------------------------------------------------- 4. weights onto the 19 game bones
def fold_weights(o, game_rig):
    names = {g.index: g.name for g in o.vertex_groups}
    acc = {}
    for v in o.data.vertices:
        w = {}
        for ge in v.groups:
            n = names[ge.group]
            if n in FOLD:
                w[FOLD[n]] = w.get(FOLD[n], 0) + ge.weight
            elif n in SPLIT:
                for t, k in SPLIT[n]:
                    w[t] = w.get(t, 0) + ge.weight * k
        tot = sum(w.values())
        if tot <= 0:
            w, tot = {'Head' if v.co.z > 1.45 else 'Hips': 1.0}, 1.0
        acc[v.index] = {k: x / tot for k, x in w.items()}
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    groups = {b.name: o.vertex_groups.new(name=b.name) for b in game_rig.data.bones}
    for vi, w in acc.items():
        for k, x in w.items():
            if x > 1e-4:
                groups[k].add([vi], x, 'REPLACE')
    for m in list(o.modifiers):
        if m.type == 'ARMATURE':
            o.modifiers.remove(m)
    o.parent = game_rig
    o.matrix_parent_inverse = game_rig.matrix_world.inverted()
    am = o.modifiers.new('Armature', 'ARMATURE')
    am.object = game_rig


# ---------------------------------------------------------------- 5. materials the glTF exporter understands
def first_image(mat):
    if not mat or not mat.use_nodes:
        return None
    best = None
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image:
            nm = (n.image.name + n.label + n.name).lower()
            if any(k in nm for k in ('normal', 'nor', 'bump', 'rough', 'spec', 'sss', 'disp')):
                continue
            if best is None or 'diffuse' in nm or 'color' in nm or 'albedo' in nm:
                best = n.image
    return best


def simple_material(name, image=None, color=(1, 1, 1, 1), alpha=False, rough=0.62, size=1024):
    old = bpy.data.materials.get(name)
    if old and old.get('mpfb'):
        return old   # (made already for another part: brows and lashes share one)
    if old:
        old.name = name + '_old'   # (the procedural body's material of that name: free the name for the game)
    m = bpy.data.materials.new(name)
    m['mpfb'] = 1
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bs.outputs['BSDF'], out.inputs['Surface'])
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Base Color'].default_value = color
    if image is not None:
        if max(image.size) > size:
            image.scale(size, size)
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = image
        nt.links.new(tx.outputs['Color'], bs.inputs['Base Color'])
        if alpha:   # cut out (glTF alphaMode MASK: the exporter reads alpha > 0.5 through a Greater Than node)
            gt = nt.nodes.new('ShaderNodeMath')
            gt.operation = 'GREATER_THAN'
            gt.inputs[1].default_value = 0.5
            nt.links.new(tx.outputs['Alpha'], gt.inputs[0])
            nt.links.new(gt.outputs[0], bs.inputs['Alpha'])
    if alpha:
        try:
            m.blend_method = 'CLIP'
        except Exception:
            pass
        m.use_backface_culling = False
    return m


def image_average(img):
    px = list(img.pixels[:])
    n = len(px) // 4
    if n == 0:
        return (0.6, 0.45, 0.35)
    step = max(1, n // 20000)
    r = g = b = c = 0.0
    for i in range(0, n, step):
        a = px[4 * i + 3]
        if a < 0.5:
            continue
        r += px[4 * i]; g += px[4 * i + 1]; b += px[4 * i + 2]; c += 1
    return (r / c, g / c, b / c) if c else (0.6, 0.45, 0.35)


# ---------------------------------------------------------------- 6. garments out of the new skin
def copy_weights(src, dst, below=None, above=None):
    """dst takes src's bone weights (nearest face, interpolated): a layer lying on another moves with it. below: only
    dst's vertices under that height (world z) take them; the rest keep their own."""
    sel = None
    if below is None and above is None:
        for g in list(dst.vertex_groups):
            dst.vertex_groups.remove(g)
    else:
        lo, hi = (above if above is not None else -1e9), (below if below is not None else 1e9)
        sel = [v.index for v in dst.data.vertices if lo < (dst.matrix_world @ v.co).z < hi]
        if not sel:
            return
    for g in src.vertex_groups:
        if g.name not in dst.vertex_groups:
            dst.vertex_groups.new(name=g.name)
    if sel is not None:
        for g in dst.vertex_groups:
            g.remove(sel)
        dst.vertex_groups.new(name='_xfer').add(sel, 1.0, 'REPLACE')
    select_only(dst)
    m = dst.modifiers.new('wt', 'DATA_TRANSFER')
    m.object = src
    m.use_vert_data = True
    m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'
    m.layers_vgroup_select_src = 'ALL'
    m.layers_vgroup_select_dst = 'NAME'
    if sel is not None:
        m.vertex_group = '_xfer'
    while dst.modifiers[0] != m:
        bpy.ops.object.modifier_move_up(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)
    if sel is not None:
        dst.vertex_groups.remove(dst.vertex_groups['_xfer'])


def fit_hat(hat, hair, body, centre, brow, margin=0.009, most=1.3):
    """Fit a hat (made for the old, smaller head) over the MPFB hair and scalp: it slides up or down (dz) and scales
    about the head's centre (k) so that, along the ray from the centre through each hair or scalp vertex it covers, it
    reaches past the vertex by `margin` (97th percentile). Of the slides that keep its lowest point above `brow`, the
    one needing the least scaling wins (the snuggest fit)."""
    bm = bmesh.new(); bm.from_mesh(hat.data); bm.transform(hat.matrix_world)
    tree = BVHTree.FromBMesh(bm); bm.free()
    pts = [body.matrix_world @ v.co for v in body.data.vertices if (body.matrix_world @ v.co).z > centre.z - 0.02]   # the scalp (hair under it is cut away)
    zmin = min((hat.matrix_world @ v.co).z for v in hat.data.vertices)
    best = None
    for i in range(-8, 5):
        dz = i * 0.005
        off = Vector((0, 0, dz))
        ratios = []
        for p in pts:
            d = p - off - centre
            L = d.length
            if L < 1e-4:
                continue
            hit = tree.ray_cast(centre, d / L, 0.4)
            if hit[0] is not None:
                ratios.append((L + margin) / hit[3])
        if not ratios:
            continue
        ratios.sort()
        k = max(1.025, ratios[int(len(ratios) * 0.999)])   # (at least 2.5 %: a hat's big faces sag between corners)
        if k > most or centre.z + (zmin - centre.z) * k + dz < min(brow, zmin - 0.002):   # (never lower than the brow, or than it started)
            continue
        score = k + 4 * abs(dz)   # (1 cm of slide weighs like 4 % of scale: no floating hats)
        if best is None or score < best[2] - 1e-4:
            best = (k, dz, score)
    if best is None:
        return 1.0, 0.0
    k, dz, _ = best
    mw, mwi = hat.matrix_world, hat.matrix_world.inverted()
    for v in hat.data.vertices:
        p = mw @ v.co
        v.co = mwi @ (centre + (p - centre) * k + Vector((0, 0, dz)))
    hat.data.update()
    return k, dz


def hair_for_hat(hair, hat, centre, margin=0.004):
    """A copy of `hair` (named Hair..._Hat) without the faces under `hat` (all corners inside it) or poking out through
    it (any corner beyond it): along the ray from the head's centre, inside = the hat is met beyond the vertex."""
    bm = bmesh.new(); bm.from_mesh(hat.data); bm.transform(hat.matrix_world)
    tree = BVHTree.FromBMesh(bm); bm.free()
    o = hair.copy(); o.data = hair.data.copy()
    o.name = o.data.name = hair.name + '_' + hat.name
    bpy.context.scene.collection.objects.link(o)
    mw = o.matrix_world
    out = []
    for v in o.data.vertices:
        p = mw @ v.co
        d = p - centre
        L = d.length
        hit = tree.ray_cast(centre, d.normalized(), 0.5)
        out.append(None if hit[0] is None else ('out' if hit[3] < L - margin else 'in'))
    bm = bmesh.new(); bm.from_mesh(o.data)
    dead = [f for f in bm.faces if any(out[v.index] == 'out' for v in f.verts) or all(out[v.index] == 'in' for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(o.data); bm.free()
    o.data.update()
    return o


def draw_under(inner, outer, margin, reach=0.035, centre=None):
    """Vertices of `inner` near `outer` (a low-poly layer over it) move in, away from the body's vertical axis, to sit
    `margin` under it; the move fades over the neighbouring vertices (so no crease shows when `outer` is not worn)."""
    bm = bmesh.new(); bm.from_mesh(outer.data); bm.transform(outer.matrix_world); bm.normal_update()
    tree = BVHTree.FromBMesh(bm); bm.free()
    mw, mwi = inner.matrix_world, inner.matrix_world.inverted()
    nv = len(inner.data.vertices)
    disp = [None] * nv
    for v in inner.data.vertices:
        p = mw @ v.co
        loc, nrm, _, dist = tree.find_nearest(p, reach)
        if loc is None:
            continue
        radial = (p - centre) if centre is not None else Vector((p.x, p.y + 0.02, 0.0))
        if nrm.dot(radial) < 0:
            nrm = -nrm
        s = (p - loc).dot(nrm)
        if s > -margin:
            disp[v.index] = -nrm * (s + margin)
    nb = [[] for _ in range(nv)]
    for e in inner.data.edges:
        a, b = e.vertices
        nb[a].append(b); nb[b].append(a)
    zero = Vector((0, 0, 0))
    D = [x if x is not None else zero for x in disp]
    for _ in range(4):
        D = [disp[i] if disp[i] is not None else (sum((D[j] for j in nb[i]), Vector()) * (0.7 / len(nb[i])) if nb[i] else zero) for i in range(nv)]
    n = 0
    for v in inner.data.vertices:
        if D[v.index].length > 1e-5:
            v.co = mwi @ (mw @ v.co + D[v.index]); n += 1
    inner.data.update()
    return n


def closed_skirt(o, J, max_leg=0.98, blend=0.09, shin=0.8):
    """Weights for a tube skirt (the lungi) that stays closed while walking: below the hips each vertex follows the
    hips and the two thighs, the thighs' share growing towards the hem (up to `max_leg`) and shared between left and
    right over a wide blend (+-`blend` m across the middle: the cloth between the legs follows both, half each, instead
    of splitting into a front and a back panel); towards the hem the back follows the shins a little (heels kick up)."""
    sm = lambda a, b, x: 0.0 if x <= a else 1.0 if x >= b else (lambda t: t * t * (3 - 2 * t))((x - a) / (b - a))
    hz = J['UpperLeg.L'][0].z
    mw = o.matrix_world
    zs = [(mw @ v.co).z for v in o.data.vertices]
    hem = min(zs)
    names = [b for b in ('Hips', 'Spine', 'UpperLeg.L', 'UpperLeg.R', 'LowerLeg.L', 'LowerLeg.R')]
    for n in names:
        if n not in o.vertex_groups:
            o.vertex_groups.new(name=n)
    G = {g.name: g for g in o.vertex_groups}
    for v in o.data.vertices:
        p = mw @ v.co
        r = (p.x * p.x + p.y * p.y) ** 0.5 or 1.0
        back = sm(-0.6, 0.7, p.y / r)            # 1 behind the legs (+y is the back), 0 in front
        fr = 1.0 - back
        if p.z >= hz + 0.02 + 0.05 * fr:
            continue   # (the waistband keeps its own weights; in front the thighs take over a little above the hip)
        h = (hz - p.z) / (hz - hem)
        legw = max_leg * sm(-0.1 * fr, 0.4 - 0.2 * fr, h)
        # towards the hem the back hangs from the shins (heels kick up behind) and the front, below the knee, too
        # (it drapes over a raised or bent knee instead of sticking out along the thigh)
        lo = shin * back * sm(0.4, 0.85, h) + 0.45 * fr * sm(0.5, 0.85, h)
        sL = sm(-blend, blend, p.x)
        w = {'Hips': 1 - legw}
        for sd, share in (('L', sL), ('R', 1 - sL)):
            w['UpperLeg.' + sd] = legw * (1 - lo) * share
            w['LowerLeg.' + sd] = legw * lo * share
        for g in o.vertex_groups:
            g.remove([v.index])
        for n, x in w.items():
            if x > 1e-4:
                G[n].add([v.index], x, 'REPLACE')
    o.data.update()


def push_out(garment, body, margin, below=None, only=None, centre=None):
    dg = bpy.context.evaluated_depsgraph_get()
    be = body.evaluated_get(dg)
    bm = bmesh.new()
    bm.from_mesh(be.to_mesh())
    bm.transform(body.matrix_world)
    bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    be.to_mesh_clear()
    mw, mwi = garment.matrix_world, garment.matrix_world.inverted()
    moved = 0
    for v in garment.data.vertices:
        p = mw @ v.co
        if (below is not None and p.z > below) or (only is not None and v.index not in only):
            continue
        loc, nrm, _, dist = tree.find_nearest(p, 0.08)
        if loc is None:
            continue
        if centre is not None and nrm.dot(p - centre) < 0:
            nrm = -nrm   # (outward = away from `centre`: the garment's own normals are not reliable)
        s = (p - loc).dot(nrm)
        if s < margin:
            v.co = mwi @ (loc + nrm * margin)
            moved += 1
    garment.data.update()
    return moved


FITTED = ('Shirt', 'Kameez', 'Pants', 'Salwar')


UPPER = {'Chest', 'Neck', 'Shoulder.L', 'Shoulder.R', 'UpperArm.L', 'UpperArm.R', 'LowerArm.L', 'LowerArm.R'}


def upper_weights_from(body, top):
    """Around the shoulders, chest and sleeves a top takes the body's own weights (nearest face, interpolated), so cloth
    and skin bend together when the arms rise (with its own, skin showed in the armholes). The hem keeps its weights:
    there the nearest skin can be a hand."""
    tn = {g.index: g.name for g in top.vertex_groups}
    sel = [v.index for v in top.data.vertices if v.groups and tn[max(v.groups, key=lambda e: e.weight).group] in UPPER]
    if not sel:
        return 0
    mask = top.vertex_groups.new(name='_xfer')
    mask.add(sel, 1.0, 'REPLACE')
    select_only(top)
    m = top.modifiers.new('wt', 'DATA_TRANSFER')
    m.object = body
    m.use_vert_data = True
    m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'
    m.layers_vgroup_select_src = 'ALL'
    m.layers_vgroup_select_dst = 'NAME'
    m.vertex_group = '_xfer'
    while top.modifiers[0] != m:
        bpy.ops.object.modifier_move_up(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)
    top.vertex_groups.remove(top.vertex_groups['_xfer'])
    push_out(top, body, 0.014, only=set(sel))   # a little more room over the skin where it now bends with it
    for vi in sel:   # normalise
        v = top.data.vertices[vi]
        t = sum(e.weight for e in v.groups)
        if t > 0:
            for e in v.groups:
                e.weight /= t
    return len(sel)


def cut_under(body, tops):
    """Delete the skin every top covers (the trunk always wears one of them): where the cloth and skin bend apart
    when the arms rise, there is then no skin left to poke through. A face goes when it and its neighbours' corners all
    lie under each top (a ray out along the skin's normal meets it within 10 cm), so the cut stays clear of the
    collar, the hem and the sleeve ends."""
    trees = []
    for g in tops:
        bm = bmesh.new(); bm.from_mesh(g.data); bm.transform(g.matrix_world); bm.normal_update()
        trees.append(BVHTree.FromBMesh(bm)); bm.free()
    mw = body.matrix_world
    nmat = mw.to_3x3().inverted().transposed()
    bn = {x.index: x.name for x in body.vertex_groups}
    cov = []
    for v in body.data.vertices:
        ok = True
        if v.groups and bn[max(v.groups, key=lambda e: e.weight).group] in NEVER_COVERED:
            ok = False
        if ok:
            p = mw @ v.co
            n = (nmat @ v.normal).normalized()
            for t in trees:
                if t.ray_cast(p - n * 0.065, n, 0.165)[0] is None:
                    ok = False
                    break
        cov.append(ok)
    bm = bmesh.new(); bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    inner = [cov[v.index] and all(cov[e.other_vert(v).index] for e in v.link_edges) for v in bm.verts]   # one ring in from the edge
    dead = [f for f in bm.faces if all(inner[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(body.data); bm.free()
    body.data.update()
    return len(dead)


NEVER_COVERED = {'Hand.L', 'Hand.R', 'LowerArm.L', 'LowerArm.R', 'Head', 'Foot.L', 'Foot.R'}
# only the trunk takes a garment's weights: a sleeve or trouser leg runs close beside the ribs or the other leg, so its
# nearest garment vertices can belong to the wrong part (upper-arm skin pinned to the chest tore when the arms rose)
TRUNK = {'Hips', 'Spine', 'Chest', 'Neck'}
LIMB = {'Shoulder.L', 'Shoulder.R', 'UpperArm.L', 'UpperArm.R', 'UpperLeg.L', 'UpperLeg.R'}  # (any of these: keep own weights)


def fit_body_under(body, garments, margin=0.016, most=0.065):
    """The skin a fitted garment covers (a ray out along the skin's normal meets the garment within 10 cm, starting
    3 cm inside, so skin poking through counts) is drawn in to sit `margin` inside the garment, and takes the garment's
    bone weights (its three nearest vertices), so the two move together. Hands, forearms, the head and feet are left out."""
    from mathutils.kdtree import KDTree
    G = []
    for g in garments:
        bm = bmesh.new(); bm.from_mesh(g.data); bm.transform(g.matrix_world); bm.normal_update()
        tree = BVHTree.FromBMesh(bm); bm.free()
        kd = KDTree(len(g.data.vertices))
        for v in g.data.vertices:
            kd.insert(g.matrix_world @ v.co, v.index)
        kd.balance()
        gn = {x.index: x.name for x in g.vertex_groups}
        W = [{gn[e.group]: e.weight for e in v.groups if e.weight > 1e-4} for v in g.data.vertices]
        G.append((tree, kd, W))
    bn = {x.index: x.name for x in body.vertex_groups}
    mw, mwi = body.matrix_world, body.matrix_world.inverted()
    nmat = mw.to_3x3().inverted().transposed()
    groups = {x.name: x for x in body.vertex_groups}
    moved = 0
    nv = len(body.data.vertices)
    disp = [None] * nv   # how far each covered vertex moves (world vector)
    for v in body.data.vertices:
        dom_name = None
        if v.groups:
            dom = max(v.groups, key=lambda e: e.weight)
            dom_name = bn[dom.group]
            if dom_name in NEVER_COVERED:
                continue
        p = mw @ v.co
        n = (nmat @ v.normal).normalized()
        best = None
        for gi, (tree, kd, W) in enumerate(G):
            hit = tree.ray_cast(p - n * 0.065, n, 0.17)
            if hit[0] is None:
                continue
            loc, nrm = hit[0], hit[1]
            if nrm.dot(n) < 0:
                nrm = -nrm
            d = (hit[0] - p).dot(n)   # how far out the garment is (negative: the skin pokes through)
            if best is None or d < best[0]:
                best = (d, gi, loc, nrm)
        if best is None:
            continue
        d, gi, loc, nrm = best
        if d < margin:
            disp[v.index] = -n * min(margin - d, most)
        if dom_name not in TRUNK or sum(e.weight for e in v.groups if bn[e.group] in LIMB) > 0.04:
            continue   # (limbs, and the skin where they join the trunk, keep MPFB's own weights)
        tree, kd, W = G[gi]
        acc, tot = {}, 0.0
        for co, idx, dist in kd.find_n(loc, 3):
            k = 1.0 / max(dist, 1e-4)
            for name, w in W[idx].items():
                acc[name] = acc.get(name, 0.0) + w * k
            tot += k
        if not acc:
            continue
        for g in body.vertex_groups:
            g.remove([v.index])
        s = sum(acc.values())
        for name, w in acc.items():
            if name in groups and w / s > 1e-3:
                groups[name].add([v.index], w / s, 'REPLACE')
        moved += 1
    # the inward moves fade out over the neighbouring skin (a dilated, smoothed falloff), so no step or crumple is left
    # where the garment's edge stops it
    nb = [[] for _ in range(nv)]
    for e in body.data.edges:
        a, b = e.vertices
        nb[a].append(b); nb[b].append(a)
    zero = Vector((0, 0, 0))
    D = [x if x is not None else zero for x in disp]
    for _ in range(8):   # covered vertices keep their move; the others take a fading share of their neighbours'
        D = [disp[i] if disp[i] is not None else (sum((D[j] for j in nb[i]), Vector()) * (0.8 / len(nb[i])) if nb[i] else zero) for i in range(nv)]
    for v in body.data.vertices:
        if D[v.index].length > 1e-5:
            v.co = mwi @ (mw @ v.co + D[v.index])
    body.data.update()
    return moved


# ---------------------------------------------------------------- 7. one character
def build(sex):
    clear()
    rig, clips, J = load_game(sex)
    old_body = [o for o in bpy.data.objects if o.type == 'MESH' and o.name in ('Body', 'Head')]
    hair_avg = [None]
    h, mrig, parts = make_human(sex)
    # size: MPFB stands with its hip joints where the game's are (so the clips' foot contacts stay right)
    hip_m = (mrig.matrix_world @ mrig.data.bones['thigh_l'].head_local).z
    k = J['UpperLeg.L'][0].z / hip_m
    mrig.scale = (k, k, k)
    bpy.context.view_layer.update()
    fit_pose(mrig, J)
    meshes = [h] + list(parts.values())
    for o in meshes:
        apply_modifiers(o, {'ARMATURE', 'MASK'})
        select_only(o)
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw   # (keep where the rig put it: its scale and place)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # skin and body-part materials -> plain textured materials (Skin, Eye, Hair)
    skin_img = first_image(h.active_material)
    avg = image_average(skin_img) if skin_img else (0.55, 0.38, 0.27)
    m_skin = simple_material('Skin', skin_img, rough=0.6)
    h.data.materials.clear(); h.data.materials.append(m_skin)
    if 'Eyes' in parts:
        img = first_image(parts['Eyes'].active_material)
        mat = simple_material('Eye', img, rough=0.2)
        parts['Eyes'].data.materials.clear(); parts['Eyes'].data.materials.append(mat)
    hair_mat = None
    for n in ('Brows', 'Lashes') + tuple(PEOPLE[sex]['hair']):
        if n in parts:
            img = first_image(parts[n].active_material)
            mat = simple_material('HairTex' if n in PEOPLE[sex]['hair'] else 'HairFine', img, alpha=True, rough=0.7)
            if n in PEOPLE[sex]['hair'] and img:
                hair_avg[0] = image_average(img)
            parts[n].data.materials.clear(); parts[n].data.materials.append(mat)
    # decimate the body
    select_only(h)
    tris = sum(len(p.vertices) - 2 for p in h.data.polygons)
    if tris > BODY_TRIS:
        dm = h.modifiers.new('Decimate', 'DECIMATE')
        dm.ratio = BODY_TRIS / tris
        dm.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dm.name)
    # weights, parent to the game rig
    for o in meshes:
        fold_weights(o, rig)
    bpy.data.objects.remove(mrig, do_unlink=True)
    for o in old_body:
        bpy.data.objects.remove(o, do_unlink=True)
    # names the game knows: Body (skin), Head (eyes; always shown), Head_1 (brows and lashes; always shown), hair as is
    h.name = h.data.name = 'Body'
    if 'Eyes' in parts:
        parts['Eyes'].name = 'Head'
    fine = [parts[n] for n in ('Brows', 'Lashes') if n in parts]
    if fine:
        select_only(fine[0])
        for o in fine[1:]:
            o.select_set(True)
        bpy.ops.object.join()
        fine[0].name = 'Head_1'
    for n in PEOPLE[sex]['hair']:
        if n in parts:
            old = bpy.data.objects.get(n)
            if old and old is not parts[n]:
                bpy.data.objects.remove(old, do_unlink=True)   # the procedural hair it replaces
            parts[n].name = parts[n].data.name = n
    # the skin under the fitted garments (every outfit has one on the torso and one on the legs) is drawn in under
    # them and moves with them; the rest of the garments are pushed out of the skin
    body = bpy.data.objects['Body']
    fitted = [o for o in bpy.data.objects if o.type == 'MESH' and o.name in FITTED]
    for top in ('Shirt', 'Kameez'):
        o = bpy.data.objects.get(top)
        if o:
            log(sex, top, 'takes the body\'s weights at', upper_weights_from(body, o), 'vertices')
    L = bpy.data.objects.get('Lungi')
    if L:
        closed_skirt(L, J)   # (it used to split into a front and a back panel between the striding legs)
    # the orna and hijab lie over the kameez: they move with it (its weights) and stay just outside it
    K = bpy.data.objects.get('Kameez')
    for over in ('Orna', 'Hijab'):
        O = bpy.data.objects.get(over)
        if K and O:
            copy_weights(K, O, below=J['Neck'][0].z - 0.02)   # (the head part keeps following the head)
            if over == 'Hijab':   # its head part sits over the hair it covers: room over the scalp
                above = {v.index for v in O.data.vertices if (O.matrix_world @ v.co).z > J['Neck'][0].z}
                push_out(O, body, 0.022, only=above)
            cc = J['Chest'][0].copy()   # (outward from the middle of the chest: on top of the shoulders too)
            log(sex, over, 'over Kameez: orna out', push_out(O, K, 0.012, centre=cc), 'kameez in', draw_under(K, O, 0.016, centre=cc))
            top = {v.index for v in O.data.vertices if (O.matrix_world @ v.co).z > J['UpperArm.L'][0].z - 0.05}
            push_out(O, K, 0.024, only=top, centre=cc)   # (more over the shoulders, where the kameez now bends with the arm)
    n = fit_body_under(body, fitted)
    tops = [bpy.data.objects[t] for t in ('Shirt', 'Kameez') if t in bpy.data.objects]
    if tops:
        log(sex, 'skin hidden under every top removed:', cut_under(body, tops), 'faces')
    log(sex, 'body drawn in under garments at', n, 'vertices')
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name in GARMENTS and o.name not in FITTED:
            mv = push_out(o, body, GARMENTS[o.name])
            log(sex, 'garment', o.name, 'moved', mv, 'of', len(o.data.vertices))
    # hats over the (fuller) MPFB hair: each is scaled to sit over the hair and scalp, and gets a copy of the hair
    # without the odd strand that still pokes out (the game shows that copy while the hat is on)
    for hat in ('Tupi', 'Cap', 'Gamchha'):
        Hh = bpy.data.objects.get(hat)
        for hair in PEOPLE[sex]['hair']:
            Hr = bpy.data.objects.get(hair)
            if Hh and Hr:
                hc = (J['Head'][0] + J['Head'][1]) * 0.5
                eyes = bpy.data.objects.get('Head')
                brow = (max((eyes.matrix_world @ v.co).z for v in eyes.data.vertices) if eyes else J['Head'][0].z + 0.05) + (0.012 if hat == 'Gamchha' else 0.022)
                k, dz = fit_hat(Hh, Hr, body, hc, brow)
                cut = hair_for_hat(Hr, Hh, hc)
                log(sex, hat, 'over', hair, 'scaled', round(k, 3), 'moved', round(dz, 3), 'hair copy', cut.name, len(cut.data.polygons), 'of', len(Hr.data.polygons), 'faces')
    # a shirt is worn over the lungi: its lower part stays outside the (now wider) waistband (not over a saree: the
    # saree's pallu drapes over the blouse)
    for top in ('Shirt',):
        for skirt in ('Lungi',):
            T, K = bpy.data.objects.get(top), bpy.data.objects.get(skirt)
            if T and K:
                zt = max((K.matrix_world @ v.co).z for v in K.data.vertices)
                mv = push_out(T, K, 0.007, below=zt + 0.03)
                dn = draw_under(K, T, 0.018, centre=J['Hips'][0].copy())   # and the waistband tucked in under the shirt
                hem = min((T.matrix_world @ v.co).z for v in T.data.vertices)
                copy_weights(T, K, above=hem + 0.03)   # (the part under the shirt moves with it: no poking through when running)
                log(sex, top, 'over', skirt, 'moved', mv, 'waistband in', dn)
    # the lungi hitched up to the knee, as people do to run (a closed ankle-length tube cannot hold a sprinting stride):
    # the game shows LungiShort during the running clips
    L = bpy.data.objects.get('Lungi')
    if L:
        o = L.copy(); o.data = L.data.copy(); o.name = o.data.name = 'LungiShort'
        bpy.context.scene.collection.objects.link(o)
        cut = J['LowerLeg.L'][0].z - 0.03
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if any((o.matrix_world @ v.co).z < cut for v in f.verts)], context='FACES')
        bm.to_mesh(o.data); bm.free(); o.data.update()
        log(sex, 'LungiShort', len(o.data.polygons), 'faces, hem at', round(cut, 3))
    report = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}
    log(sex, 'tris', sum(report.values()), report)
    return rig, clips, (avg, hair_avg[0])


def export(sex, clips, avgs):
    avg, hair = avgs
    path = os.path.join(CHAR, f'human_{sex}.glb')
    for o in bpy.context.scene.objects:
        o.select_set(o.type in ('MESH', 'ARMATURE'))
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_image_format='JPEG', export_jpeg_quality=82, export_cameras=False, export_lights=False, export_extras=False,
        export_skins=True, export_influence_nb=4, export_all_influences=False, export_def_bones=False,
        export_leaf_bone=False, export_morph=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
        export_reset_pose_bones=True, export_rest_position_armature=True, export_anim_single_armature=True,
        export_negative_frame='SLIDE')
    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    import glb_anim
    glb_anim.optimize(path, clips)
    # the skin texture's average colour: the game divides the chosen skin tone by it, so the tint lands on that tone
    js, binc, _ = glb_anim._read(path)
    js['scenes'][0].setdefault('extras', {})['skinAvg'] = [round(c, 4) for c in avg]
    if hair:
        js['scenes'][0]['extras']['hairAvg'] = [round(c, 4) for c in hair]
    glb_anim._write(path, js, binc)
    log(sex, 'wrote', path, os.path.getsize(path), 'bytes')


def main():
    for sex in ('m', 'f'):
        if sex not in ONLY:
            continue
        rig, clips, avg = build(sex)
        export(sex, clips, avg)


main()
