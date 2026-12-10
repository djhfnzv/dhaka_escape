"""Retarget CMU ASF/AMC trials onto the game's 19-bone human rig (runs inside Blender, used by make_characters.py).

Method
- Forward kinematics of the CMU skeleton (cmu.py) gives each segment's world rotation relative to its rest T-pose.
- Each of our bones takes the world rotation of its CMU segment, pre-multiplied by a fixed alignment that turns
  the CMU rest direction into ours (T-pose arms -> our arms-down rest). So every bone points exactly where the
  actor's segment points, with natural twist; bone lengths stay ours.
- Heading: the pelvis facing is levelled to +forward, with any turn over the clip removed linearly.
- Root: the hip-joint midpoint, minus its straight-line travel over the clip (in place), scaled by leg length.
  The small leftover sway is kept, so a planted foot moves back at exactly the clip speed (no sliding in game
  when the root moves at that speed).
- Loops: one gait cycle starting at left heel strike; the last quarter crossfades into the previous cycle so
  the end meets the start exactly.
- Feet: contacts are detected on the CMU foot (low and still). A second pass shifts the whole clip so the planted
  foot sits on the ground, then leg IK pins each planted foot to the floor (height) and to a straight treadmill
  track (no skating), and lifts any foot out of the ground.
"""
import os
from math import atan2, radians, degrees, pi, sin, cos
import numpy as np
from mathutils import Matrix, Vector, Quaternion, Euler

import cmu

FPS60 = {'79', '80', '62', '77', '141', '143'}   # 141/143: the index says 120, but cadence proves 60
MAP = {
    'Hips': 'root', 'Spine': 'lowerback', 'Chest': 'thorax', 'Neck': 'lowerneck', 'Head': 'head',
    'Shoulder.L': 'lclavicle', 'UpperArm.L': 'lhumerus', 'LowerArm.L': 'lradius', 'Hand.L': 'lhand',
    'Shoulder.R': 'rclavicle', 'UpperArm.R': 'rhumerus', 'LowerArm.R': 'rradius', 'Hand.R': 'rhand',
    'UpperLeg.L': 'lfemur', 'LowerLeg.L': 'ltibia', 'Foot.L': 'lfoot',
    'UpperLeg.R': 'rfemur', 'LowerLeg.R': 'rtibia', 'Foot.R': 'rfoot',
}
ORDER = ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Hand.L',
         'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Hand.R', 'UpperLeg.L', 'LowerLeg.L', 'Foot.L',
         'UpperLeg.R', 'LowerLeg.R', 'Foot.R']
PARENT = {'Spine': 'Hips', 'Chest': 'Spine', 'Neck': 'Chest', 'Head': 'Neck',
          'Shoulder.L': 'Chest', 'UpperArm.L': 'Shoulder.L', 'LowerArm.L': 'UpperArm.L', 'Hand.L': 'LowerArm.L',
          'Shoulder.R': 'Chest', 'UpperArm.R': 'Shoulder.R', 'LowerArm.R': 'UpperArm.R', 'Hand.R': 'LowerArm.R',
          'UpperLeg.L': 'Hips', 'LowerLeg.L': 'UpperLeg.L', 'Foot.L': 'LowerLeg.L',
          'UpperLeg.R': 'Hips', 'LowerLeg.R': 'UpperLeg.R', 'Foot.R': 'LowerLeg.R'}
K = np.array([[1.0, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])     # CMU (x left, y up, z fwd) -> Blender (x, -fwd, up)
_cache = {}


def ry(a):
    c, s = cos(a), sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def smooth(x, n):
    if n <= 1:
        return x
    k = np.ones(n) / n
    pad = np.concatenate([np.repeat(x[:1], n, 0), x, np.repeat(x[-1:], n, 0)])
    if x.ndim == 1:
        return np.convolve(pad, k, 'same')[n:-n]
    return np.stack([np.convolve(pad[:, i], k, 'same')[n:-n] for i in range(x.shape[1])], 1)


class Trial:
    def __init__(self, datadir, trial):
        s = trial.split('_')[0]
        self.name = trial
        self.fps = 60 if s in FPS60 else 120
        self.sk = cmu.read_asf(os.path.join(datadir, s + '.asf'))
        fk = cmu.forward(self.sk, cmu.read_amc(os.path.join(datadir, trial + '.amc')))
        self.rot, self.pos, self.n = fk['rot'], fk['pos'], fk['n']
        P = self.pos
        self.leg = self.sk.bones['lfemur']['length'] + self.sk.bones['ltibia']['length']
        self.ground = float(np.percentile(np.minimum(P['ltoes'][:, 1], P['rtoes'][:, 1]), 1.0))
        self.pelvis = 0.5 * (P['lhipjoint'] + P['rhipjoint'])
        f = self.rot['root'][:, :, 2]
        self.yaw = np.unwrap(np.arctan2(f[:, 0], f[:, 2]))
        # foot contacts: low and still
        self.contact = {}
        for sd in 'lr':
            ank, ft, toe = P[sd + 'tibia'], P[sd + 'foot'], P[sd + 'toes']
            low = np.minimum(np.minimum(ft[:, 1], toe[:, 1]), ank[:, 1] - 0.06) - self.ground
            v = np.zeros(self.n)
            v[1:] = np.hypot(*(ft[1:, [0, 2]] - ft[:-1, [0, 2]]).T) * self.fps
            v = smooth(v, max(1, self.fps // 30))
            self.contact[sd] = (low < 0.045) & (v < 0.55)

    def at(self, t):
        """Source time (s) -> (i0, i1, w) for interpolation."""
        x = min(max(t * self.fps, 0.0), self.n - 1.0)
        i0 = int(x)
        i1 = min(i0 + 1, self.n - 1)
        return i0, i1, x - i0

    def find_cycle(self, t0, t1, pmin, pmax, anchor='heel'):
        """Gait cycle start (left heel strike, or any frame) at or after t0 and its period, both in seconds."""
        P = self.pos
        a, b = int(t0 * self.fps), int(t1 * self.fps)
        # left (or right) ankle forward of the pelvis in the facing frame -> maximal near heel strike
        rel = P[('r' if anchor == 'right' else 'l') + 'tibia'] - self.pelvis
        fw = np.stack([np.sin(self.yaw), np.cos(self.yaw)], 1)
        fo = rel[:, 0] * fw[:, 0] + rel[:, 2] * fw[:, 1]
        lo, hi = int(pmin * self.fps), int(pmax * self.fps)
        best = None
        for s in range(a, min(b + 1, self.n - lo)):
            # candidate starts: local maxima of the forward offset
            if anchor in ('heel', 'right') and not (0 < s < self.n - 1 and fo[s] >= fo[s - 1] and fo[s] >= fo[s + 1]):
                continue
            if anchor not in ('heel', 'right') and (s - a) % max(1, self.fps // 30):
                continue
            for p in range(lo, hi + 1):
                if s + p >= self.n:
                    break
                d = self.pose_dist(s, s + p)
                if best is None or d < best[0]:
                    best = (d, s, p)
            if best is not None and s > a + (hi if anchor in ('heel', 'right') else self.fps // 2):
                break
        if best is None:
            raise RuntimeError('no cycle in %s %.2f-%.2f' % (self.name, t0, t1))
        return best[1] / self.fps, best[2] / self.fps

    def pose_dist(self, i, j):
        R = self.rot
        d = 0.0
        Ri, Rj = R['root'][i], R['root'][j]
        for b in ('lfemur', 'ltibia', 'rfemur', 'rtibia', 'lhumerus', 'rhumerus', 'lradius', 'rradius', 'lfoot', 'rfoot'):
            A = Ri.T @ R[b][i]
            B = Rj.T @ R[b][j]
            c = (np.trace(A.T @ B) - 1) / 2
            d += np.arccos(np.clip(c, -1, 1))
        dh = (self.pelvis[i, 1] - self.pelvis[j, 1]) * 10
        return d + abs(dh)


class Retarget:
    def __init__(self, Pz, S, datadir):
        self.Pz, self.S, self.datadir = Pz, S, datadir
        self.trials = {}
        self.Ainv = {}
        ul = (Pz.rest['UpperLeg.L'].translation - Pz.rest['LowerLeg.L'].translation).length
        ll = (Pz.rest['LowerLeg.L'].translation - Pz.rest['Foot.L'].translation).length
        self.leg = ul + ll
        self.hip_z = Pz.rest['UpperLeg.L'].translation.z
        # foot sole points relative to the ankle (rest, armature space)
        ax, af, az = S['ankle']
        self.sole = {}
        for s, sd in ((1, 'L'), (-1, 'R')):
            ank = Vector((s * ax, -af, az))
            heel = Vector((s * ax, -(af + S['heel_f'] + 0.01), 0.0))
            ball = Vector((s * (ax + 0.008), -(af + S['foot_len'] * 0.53 + S['heel_f']), 0.004))
            toe = Vector((s * S['toe'][0], -(S['toe'][1] + 0.035), 0.008))
            self.sole[sd] = [p - ank for p in (heel, ball, toe)]

    def trial(self, name):
        key = name
        if key not in _cache:
            _cache[key] = Trial(self.datadir, name)
        return _cache[key]

    def ainv(self, tr, bone):
        k = (tr.name.split('_')[0], bone)
        if k not in self.Ainv:
            if bone == 'Hips':
                self.Ainv[k] = Matrix.Identity(3)
            else:
                seg = tr.sk.bones[MAP[bone]]
                dc = Vector((K @ seg['dir']).tolist()).normalized()
                db = self.Pz.rest[bone].to_3x3().col[1].normalized()
                # world rotation of our bone = (CMU segment delta) @ (our rest dir -> CMU rest dir), so the bone
                # points along the actor's segment: delta @ rot(db->dc) @ db = delta @ dc
                self.Ainv[k] = db.rotation_difference(dc).to_matrix()
        return self.Ainv[k]

    # ------------------------------------------------------------------ build frames
    def frames(self, spec):
        """spec: dict(trial, t0, t1 | loop=(t0, t1, pmin, pmax), tempo=1, mirror=False, yaw=0)
        Returns a list of per-frame dicts {bone: world 3x3 (Blender) }, root offsets, contact weights, info."""
        tr = self.trial(spec['trial'])
        tempo = spec.get('tempo', 1.0)
        ratio = self.leg / tr.leg * spec.get('scale', 1.0)
        if 'loop' in spec or 'cycle' in spec:
            if 'cycle' in spec:
                s, P = spec['cycle']
            else:
                a, b, pmin, pmax = spec['loop']
                s, P = tr.find_cycle(a, b, pmin, pmax, spec.get('anchor', 'heel'))
            N = int(round(P / tempo * 30))
            dur = P
            loop = True
        else:
            s, e = spec['t0'], spec['t1']
            dur = e - s
            N = int(round(dur / tempo * 30))
            P = dur
            loop = False
        info = dict(trial=tr.name, start=s, period=P, N=N, loop=loop, ratio=ratio)
        blend = spec.get('blend', 0.25)

        def window(ws, we):
            """Heading and in-place trend over a source window."""
            def mean_yaw(t, span=0.12):
                i0, i1 = int(max(0, (t - span) * tr.fps)), int(min(tr.n - 1, (t + span) * tr.fps))
                return float(np.mean(tr.yaw[i0:i1 + 1]))
            y0, y1 = mean_yaw(ws), mean_yaw(we)
            if spec.get('keep_turn'):
                y1 = y0
            p0 = self._interp_pos(tr, tr.pelvis, ws)
            p1 = self._interp_pos(tr, tr.pelvis, we)
            return dict(ws=ws, we=we, y0=y0, y1=y1, p0=p0, p1=p1)

        W0 = window(s, s + P)
        # the previous cycle, for the seam crossfade: same trend, one period earlier (works on short trials too)
        Wp = dict(ws=s - P, we=s, y0=2 * W0['y0'] - W0['y1'], y1=W0['y0'], p0=2 * W0['p0'] - W0['p1'], p1=W0['p0'])
        yaw_mean = 0.5 * (W0['y0'] + W0['y1']) + radians(spec.get('yaw', 0.0))
        trav = W0['p1'] - W0['p0']
        tv = ry(-yaw_mean) @ trav                     # CMU frame: x left, z forward
        if 'travel' in spec:                          # turn the clip so it travels exactly this way (deg, 0 = fwd, 90 = left)
            yo = atan2(tv[0], tv[2]) - radians(spec['travel'])
            yo = (yo + pi) % (2 * pi) - pi
            for Wx in (W0, Wp):
                Wx['y0'] += yo
                Wx['y1'] += yo
            yaw_mean += yo
            tv = ry(-yaw_mean) @ trav
            info['travel_fix_deg'] = round(degrees(yo), 1)
        vel = np.array([tv[0], tv[2]]) * ratio / (N / 30.0)  # m/s (left, forward) for our character
        info['vel'] = vel
        warp, lift = None, None
        if loop and 'stance' in spec:
            warp, lift, cfac = self._stance_warp(tr, s, P, spec['stance'], ratio)
            info['vel'] = vel = vel / cfac
            info['stance_scale'] = round(cfac, 3)
        out = []
        for i in range(N + (0 if loop else 1)):
            u = i / N
            us = warp(u) if warp else u
            fr = self._sample(tr, W0, s + us * P, ratio, spec)
            if loop and u > 1 - blend:
                w = (u - (1 - blend)) / blend
                w = w * w * (3 - 2 * w)
                fp = self._sample(tr, Wp, s + us * P - P, ratio, spec)
                fr = self._mix(fr, fp, w)
            if lift:
                x, f, z = fr['root']
                fr['root'] = (x, f, z + lift(u))
            out.append(fr)
        if loop and spec.get('anchor') == 'right':      # started at the right heel strike: rotate to the left one
            h = N // 2
            out = out[h:] + out[:h]
            info['start'] = s + P * h / N
        if loop:
            out.append(out[0])
        return out, info

    @staticmethod
    def _stance_warp(tr, s, P, scale, ratio):
        """Sprint time-warp for one running cycle: each foot's ground contact is played 1/scale times faster and
        the time saved goes to the following flight, which gets a ballistic hip arc. The contact sweep is kept, so
        the planted foot now moves back (and the clip travels) 1/scale times faster at the same cadence.
        Returns (output phase -> source phase, output phase -> extra hip height, stance scale)."""
        n = 240
        us = np.arange(n) / n
        cont = {}
        for sd in 'lr':
            c = np.array([tr.contact[sd][tr.at(s + u * P)[0]] for u in us], dtype=bool)
            cont[sd] = c
        ivs = []
        for sd in 'lr':
            c = cont[sd]
            if not c.any() or c.all():
                return None, None, 1.0
            k0 = int(np.argmax(c & ~np.roll(c, 1)))        # contact start (wrapping)
            L = 0
            while c[(k0 + L) % n] and L < n:
                L += 1
            ivs.append((k0 / n, L / n))
        ivs.sort()
        (a1, l1), (a2, l2) = ivs
        # segments in source phase starting at a1: stance1, flight1, stance2, flight2
        f1 = (a2 - (a1 + l1)) % 1.0
        f2 = (a1 + 1.0 - (a2 + l2)) % 1.0
        src = [l1, f1, l2, f2]
        dst = [l1 * scale, f1 + l1 * (1 - scale), l2 * scale, f2 + l2 * (1 - scale)]
        sb = np.concatenate([[0], np.cumsum(src)])
        db = np.concatenate([[0], np.cumsum(dst)])
        g = 9.81
        T = P     # source seconds per cycle (the output keeps the cadence)

        def seg_map(x, A, B, la, lb):
            """relative phase x in layout A (bounds la) -> layout B"""
            for k in range(4):
                if A[k] <= x <= A[k + 1] + 1e-9:
                    t = (x - A[k]) / max(la[k], 1e-9)
                    return B[k] + t * lb[k], k, t
            return x, 0, 0.0
        y0 = seg_map((-a1) % 1.0, sb, db, src, dst)[0]      # output phase 0 <-> source phase 0 (left heel strike)

        def warp(u):
            y = (u + y0) % 1.0
            x = seg_map(y, db, sb, dst, src)[0]
            return (a1 + x) % 1.0

        def lift(u):
            y = (u + y0) % 1.0
            _, k, t = seg_map(y, db, sb, dst, src)
            if k in (1, 3):
                extra = g * ((dst[k] * T) ** 2 - (src[k] * T) ** 2) / 8.0
                return max(0.0, extra) * 4 * t * (1 - t) * 0.8
            return 0.0
        return warp, lift, scale

    @staticmethod
    def _interp_pos(tr, arr, t):
        i0, i1, w = tr.at(t)
        return arr[i0] * (1 - w) + arr[i1] * w

    def _sample(self, tr, W, t, ratio, spec):
        i0, i1, w = tr.at(t)
        span = max(W['we'] - W['ws'], 1e-6)
        u = (t - W['ws']) / span
        yaw = W['y0'] + (W['y1'] - W['y0']) * u + radians(spec.get('yaw', 0.0))
        Ryw = ry(-yaw)
        rots = {}
        for b in ORDER:
            seg = MAP[b]
            R = tr.rot[seg]
            q0 = Matrix((K @ Ryw @ R[i0] @ K.T).tolist()).to_quaternion()
            q1 = Matrix((K @ Ryw @ R[i1] @ K.T).tolist()).to_quaternion()
            if q0.dot(q1) < 0:
                q1.negate()
            q = q0.slerp(q1, w)
            rots[b] = q.to_matrix() @ self.ainv(tr, b)
        pel = self._interp_pos(tr, tr.pelvis, t)
        lin = W['p0'] + (W['p1'] - W['p0']) * u
        res = Ryw @ (pel - lin)
        h = pel[1] - tr.ground
        # character space: x left, f forward, z up
        root = (res[0] * ratio, res[2] * ratio, h * ratio)
        if spec.get('keep_travel'):
            d = Ryw @ (pel - W['p0'])
            root = (d[0] * ratio, d[2] * ratio, h * ratio)
        c = {}
        for sd, side in (('L', 'l'), ('R', 'r')):
            c[sd] = float(tr.contact[side][i0] if w < 0.5 else tr.contact[side][i1])
        return dict(rots=rots, root=root, contact=c)

    @staticmethod
    def _mix(a, b, w):
        rots = {}
        for k in a['rots']:
            qa, qb = a['rots'][k].to_quaternion(), b['rots'][k].to_quaternion()
            if qa.dot(qb) < 0:
                qb.negate()
            rots[k] = qa.slerp(qb, w).to_matrix()
        root = tuple(x * (1 - w) + y * w for x, y in zip(a['root'], b['root']))
        contact = {k: a['contact'][k] * (1 - w) + b['contact'][k] * w for k in a['contact']}
        return dict(rots=rots, root=root, contact=contact)

    # ------------------------------------------------------------------ apply to the rig
    def apply_fk(self, fr, dz=0.0, wts=None, add=None):
        """wts: {bone: w}; w < 1 keeps only that share of the bone's own (local) rotation. Hands default to 0.5."""
        wts = wts or {}
        Pz = self.Pz
        Pz.reset()
        rots = fr['rots']
        for b in ORDER:
            Rb = Pz.rest[b].to_3x3()
            M = rots[b]
            D = M if b == 'Hips' else rots[PARENT[b]].inverted() @ M
            if add and b in add:                                    # extra local rotation (deg, armature axes)
                ax, ay, az = add[b]
                D = Euler((radians(ax), radians(ay), radians(az)), 'XYZ').to_matrix() @ D
            w = wts.get(b, 0.5 if b.startswith('Hand') else 1.0)   # CMU wrists are noisy: keep half the wrist bend
            if w < 1.0:
                D = Quaternion().slerp(D.to_quaternion(), w).to_matrix()
            Pz.pb[b].rotation_quaternion = (Rb.inverted() @ D @ Rb).to_quaternion()
        x, f, z = fr['root']
        # location only (Poser.hips() would also reset the pelvis rotation set above)
        Pz.pb['Hips'].location = Pz.rest['Hips'].to_3x3().inverted() @ Vector((x, -f, z - self.hip_z + dz))

    def lowest(self, sd):
        """Lowest sole point (z) and the sole points of a posed foot."""
        Pz = self.Pz
        pb = Pz.pb['Foot.' + sd]
        R = pb.matrix.to_3x3() @ Pz.rest['Foot.' + sd].to_3x3().inverted()
        pts = [pb.head + R @ v for v in self.sole[sd]]
        return min(p.z for p in pts), pts


def bake_mocap(Pz, S, rt, spec, key_fn):
    """Two passes: measure the planted feet, then pose with ground offset and foot IK; key every frame."""
    frames, info = rt.frames(spec)
    N = len(frames)
    wts = dict(spec.get('damp', {}))
    if 'hands' in spec:
        wts['Hand.L'] = wts['Hand.R'] = spec['hands']
    # pass 1: ground offset from the planted feet
    lows, cws = [], []
    for fr in frames:
        rt.apply_fk(fr, 0.0, wts, spec.get('add'))
        Pz.upd()
        for sd in 'LR':
            lo, _ = rt.lowest(sd)
            lows.append(lo)
            cws.append(fr['contact'][sd])
    lows, cws = np.array(lows), np.array(cws)
    per = None
    if spec.get('feet_root'):
        per = -smooth(np.minimum(lows[0::2], lows[1::2]), 2)
        dz = 0.0
    elif spec.get('airborne'):
        dz = -float(np.min(lows[cws > 0.5])) if (cws > 0.5).any() else -float(lows.min())
    elif (cws > 0.5).sum() > 3:
        dz = -float(np.median(lows[cws > 0.5]))
    else:
        dz = -float(np.percentile(lows, 2))
    dz += spec.get('dz', 0.0)
    info['dz'] = dz
    dzs = [dz + (per[k] if per is not None else 0.0) for k in range(N)]
    # contact weights per foot, smoothed (ramps of ~3 frames)
    C = {sd: smooth(np.array([fr['contact'][sd] for fr in frames]), 3) for sd in 'LR'}
    if spec.get('no_contacts'):
        C = {sd: np.zeros(N) for sd in 'LR'}
    vel = info['vel']   # (left, forward) m/s
    v3 = Vector((vel[0], -vel[1], 0.0))   # Blender: x left, -y forward
    # pass 2a: FK + offsets; record ankle positions for the contact anchors
    anks = {sd: [] for sd in 'LR'}
    for k, fr in enumerate(frames):
        rt.apply_fk(fr, dzs[k], wts, spec.get('add'))
        Pz.upd()
        for sd in 'LR':
            anks[sd].append(Pz.pb['Foot.' + sd].head.copy())
    # contact intervals -> anchors (treadmill track through the interval's middle)
    targets = {sd: [None] * N for sd in 'LR'}
    for sd in 'LR':
        c = C[sd] > 0.5
        i = 0
        while i < N:
            if not c[i]:
                i += 1
                continue
            j = i
            while j + 1 < N and c[j + 1]:
                j += 1
            m = (i + j) // 2
            for k in range(max(0, i - 3), min(N, j + 4)):
                targets[sd][k] = anks[sd][m] - v3 * ((k - m) / 30.0)
            i = j + 1
    maxfix = spec.get('maxfix', 0.06)
    for k, fr in enumerate(frames):
        rt.apply_fk(fr, dzs[k], wts, spec.get('add'))
        Pz.upd()
        for sd, s in (('L', 1), ('R', -1)):
            pb = Pz.pb['Foot.' + sd]
            Mfoot = pb.matrix.copy()
            ank = pb.head.copy()
            lo, _ = rt.lowest(sd)
            w = float(np.clip(C[sd][k], 0, 1))
            tgt = ank.copy()
            if targets[sd][k] is not None and w > 0:
                hz = targets[sd][k]
                tgt.x += (hz.x - ank.x) * w
                tgt.y += (hz.y - ank.y) * w
            tgt.z += -lo * w + max(0.0, -lo) * (1 - w)
            if spec.get('narrow') and S['sex'] == 'f':
                tgt.x -= s * spec['narrow']
            d = tgt - ank
            if d.length > maxfix:
                d = d.normalized() * maxfix
            if d.length < 1e-4:
                continue
            tgt = ank + d
            hip = Pz.pb['UpperLeg.' + sd].head
            knee = Pz.pb['LowerLeg.' + sd].head
            mid = (hip + ank) * 0.5
            pole = (knee - mid)
            if pole.length < 1e-3:
                pole = Vector((0.1 * s, -1, 0))
            Pz.ik('UpperLeg.' + sd, 'LowerLeg.' + sd, tgt, pole.normalized(), Vector((0, -1, 0)))
            # keep the foot's world orientation
            Pz.upd()
            M = Mfoot.copy()
            M.translation = Pz.pb['Foot.' + sd].head
            Pz.pb['Foot.' + sd].matrix = M
            Pz.upd()
        key_fn(k)
    return info
