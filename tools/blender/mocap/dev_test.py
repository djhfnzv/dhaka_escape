"""Dev harness: build one human, bake a few clips (mocap specs or hand-keyed), render frame strips.
blender -b --factory-startup --python tools/blender/mocap/dev_test.py -- --sex m --clips Walk,Jog --out docs/previews/_dev
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import bpy
import make_characters as mc

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def opt(k, d=None):
    return args[args.index(k) + 1] if k in args else d
sex = opt('--sex', 'm')
names = opt('--clips', 'Walk').split(',')
out = os.path.join(mc.ROOT, opt('--out', 'docs/previews/_dev'))
views = opt('--views', 'side').split(',')
nfr = int(opt('--n', '8'))
outfit = opt('--outfit', 'default')
os.makedirs(out, exist_ok=True)

mc.clear_scene()
S, rig = mc.build_human_mesh(sex)
clips = [c for c in mc.CLIPS if c[0] in names]
acts, infos = mc.bake_clips(rig, S, clips)
for k, v in infos.items():
    print('INFO', k, v)
cam = mc.setup_render()
vis = mc.OUTFITS[sex][outfit]
mc.show_only(vis)
tmp = os.path.join(out, '_tmp')
os.makedirs(tmp, exist_ok=True)
H = S['H']
for name in names:
    act = acts[name]
    N = int(act.frame_range[1])
    paths = []
    for view in views:
        for k in range(nfr):
            fr = round(k * N / (nfr - (0 if mc.clip_loops(name) else 1)))
            mc.pose_at(rig, act, fr)
            p = os.path.join(tmp, '%s_%s_%d.png' % (name, view, k))
            mc.render_view(cam, view, (0, 0, H / 2 + 0.02), H + 0.45, p, (220, 330))
            paths.append(p)
    mc.compose(paths, os.path.join(out, '%s_%s.png' % (sex, name)), nfr)
