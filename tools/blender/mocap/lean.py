"""Mean trunk / head pitch (deg, + = forward) in the facing frame over a window: lean.py dir trial t0 t1"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cmu
d, t, t0, t1 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
s = t.split('_')[0]
fps = 60 if s in ('79', '80', '62', '77', '141', '143') else 120
sk = cmu.read_asf(os.path.join(d, s + '.asf'))
fk = cmu.forward(sk, cmu.read_amc(os.path.join(d, t + '.amc')))
P, R = fk['pos'], fk['rot']
a, b = int(t0 * fps), int(t1 * fps)
f = R['root'][a:b, :, 2]
yaw = np.arctan2(f[:, 0], f[:, 2])
fw = np.stack([np.sin(yaw), np.zeros_like(yaw), np.cos(yaw)], 1)
def pitch(p0, p1):
    v = P[p1][a:b] - P[p0][a:b]
    return np.degrees(np.arctan2((v * fw).sum(1), v[:, 1])).mean()
pel = 0.5 * (P['lhipjoint'] + P['rhipjoint'])
P['pel'] = pel
print(t, 'trunk(pelvis->thorax) %.1f  neck(thorax->head) %.1f  pelvis-z-axis pitch %.1f' % (
    pitch('pel', 'thorax'), pitch('thorax', 'head'),
    np.degrees(np.arcsin(-(R['root'][a:b, :, 1] * fw).sum(1))).mean()))
