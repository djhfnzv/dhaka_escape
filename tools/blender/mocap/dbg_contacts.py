"""Debug: contact flags and ground for a trial segment (Blender python -I)."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cmu
d, t, t0, t1 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
s = t.split('_')[0]
fps = 60 if s in ('79', '80', '62', '77', '141', '143') else 120
sk = cmu.read_asf(os.path.join(d, s + '.asf'))
fk = cmu.forward(sk, cmu.read_amc(os.path.join(d, t + '.amc')))
P = fk['pos']
g = float(np.percentile(np.minimum(P['ltoes'][:, 1], P['rtoes'][:, 1]), 1.0))
for k in range(int(t0 * fps), int(t1 * fps), fps // 10):
    print('%.2f' % (k / fps), ' '.join('%s ank %.3f foot %.3f toe %.3f' % (sd, P[sd + 'tibia'][k, 1] - g, P[sd + 'foot'][k, 1] - g, P[sd + 'toes'][k, 1] - g) for sd in 'lr'))
