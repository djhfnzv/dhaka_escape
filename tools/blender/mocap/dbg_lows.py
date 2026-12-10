"""Debug: per-frame lowest sole points and contacts of a mocap clip on our rig (run in Blender)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import make_characters as mc
import retarget
clip = sys.argv[sys.argv.index('--') + 1]
mc.clear_scene()
S, rig = mc.build_human_mesh('m')
Pz = mc.Poser(rig, S)
rig.animation_data_create()
rt = retarget.Retarget(Pz, S, mc.MOCAP_DIR)
frames, info = rt.frames(mc.MOCAP[clip])
print('INFO', info, 'ratio', info['ratio'], 'leg ours', rt.leg, 'hip_z', rt.hip_z)
for k, fr in enumerate(frames[::4]):
    rt.apply_fk(fr)
    Pz.upd()
    lo = [rt.lowest(sd)[0] for sd in 'LR']
    print('%3d root %s lows %.3f %.3f contact %s ankL %.3f' % (k * 4, tuple(round(x, 3) for x in fr['root']), lo[0], lo[1], fr['contact'], Pz.pb['Foot.L'].head.z))
