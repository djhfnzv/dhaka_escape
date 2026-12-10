"""Print left/right heel-strike candidates (ankle most forward of the pelvis) and contacts for a trial."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cmu
d, t = sys.argv[1], sys.argv[2]
s = t.split('_')[0]
fps = 60 if s in ('79', '80', '62', '77', '141', '143') else 120
sk = cmu.read_asf(os.path.join(d, s + '.asf'))
fk = cmu.forward(sk, cmu.read_amc(os.path.join(d, t + '.amc')))
P, R = fk['pos'], fk['rot']
pel = 0.5 * (P['lhipjoint'] + P['rhipjoint'])
f = R['root'][:, :, 2]
yaw = np.arctan2(f[:, 0], f[:, 2])
for sd in 'lr':
    rel = P[sd + 'tibia'] - pel
    fo = rel[:, 0] * np.sin(yaw) + rel[:, 2] * np.cos(yaw)
    mx = [i for i in range(1, fk['n'] - 1) if fo[i] >= fo[i - 1] and fo[i] >= fo[i + 1]]
    print(sd, 'max fwd frames', mx, 'n', fk['n'])
