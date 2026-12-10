"""Debug: compare CMU segment directions (mapped) with our posed bones for one clip frame (run in Blender)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import numpy as np
import make_characters as mc
import retarget
from mathutils import Vector
clip = sys.argv[sys.argv.index('--') + 1]
mc.clear_scene()
S, rig = mc.build_human_mesh('m')
Pz = mc.Poser(rig, S)
rt = retarget.Retarget(Pz, S, mc.MOCAP_DIR)
frames, info = rt.frames(mc.MOCAP[clip])
tr = rt.trial(mc.MOCAP[clip]['trial'])
fr = frames[0]
rt.apply_fk(fr)
Pz.upd()
for b in ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'UpperLeg.L', 'LowerLeg.L']:
    ours = Pz.pb[b].matrix.to_3x3().col[1].normalized()
    want = (fr['rots'][b] @ Pz.rest[b].to_3x3().col[1]).normalized()
    print('%-10s ours %s  want %s' % (b, tuple(round(x, 2) for x in ours), tuple(round(x, 2) for x in want)))
print('start', info['start'])
