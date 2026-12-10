"""Print a coarse timeline of CMU trials to choose clip segments.
python -I tools/blender/mocap/survey.py <data dir> <trial> [<trial> ...] [--step 0.5]
Per step: time, root height, horizontal speed and heading of travel, pelvis facing, foot heights (L/R toe end),
hand heights (L/R) and hand-to-head distance."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cmu

FPS60 = {'79', '80', '62', '77', '141', '143'}   # 141/143: the index says 120, but cadence proves 60


def main():
    args = sys.argv[1:]
    step = 0.5
    if '--step' in args:
        i = args.index('--step')
        step = float(args[i + 1])
        del args[i:i + 2]
    d = args[0]
    for t in args[1:]:
        s = t.split('_')[0]
        fps = 60 if s in FPS60 else 120
        sk = cmu.read_asf(os.path.join(d, s + '.asf'))
        fk = cmu.forward(sk, cmu.read_amc(os.path.join(d, t + '.amc')))
        P, R = fk['pos'], fk['rot']
        F = fk['n']
        root = fk['root']
        ground = min(P['ltoes'][:, 1].min(), P['rtoes'][:, 1].min())
        fwd = R['root'][:, :, 2]   # pelvis +Z
        leg = sk.bones['lfemur']['length'] + sk.bones['ltibia']['length']
        print('== %s  %d frames @%d = %.1f s  leg %.3f m  ground %.3f' % (t, F, fps, F / fps, leg, ground))
        n = max(1, int(step * fps))
        for k in range(0, F - n, n):
            v = (root[k + n] - root[k]) / (n / fps)
            sp = np.hypot(v[0], v[2])
            head = np.degrees(np.arctan2(v[0], v[2]))
            face = np.degrees(np.arctan2(fwd[k, 0], fwd[k, 2]))
            hd = P['head'][k]
            print('%5.2f h%.2f v%.2f trav%5.0f face%5.0f feet %.2f %.2f hands %.2f %.2f hd-hand %.2f %.2f' % (
                k / fps, root[k, 1] - ground, sp, head, face, P['ltoes'][k, 1] - ground, P['rtoes'][k, 1] - ground,
                P['lhand'][k, 1] - ground, P['rhand'][k, 1] - ground,
                np.linalg.norm(P['lhand'][k] - hd), np.linalg.norm(P['rhand'][k] - hd)))


main()
