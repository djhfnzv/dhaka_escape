def rest_ankle(S, s):
    ax, af, az = S['ankle']
    return P(s * ax, af, az)


def stand_arms(Pz, S, lower=9.0, elbow=10.0, swing=(0.0, 0.0)):
    a = S['alpha'] - lower
    for s, sw in ((1, swing[0]), (-1, swing[1])):
        Pz.side('UpperArm', s, rx=sw, ry=a, order='YXZ')
        Pz.side('LowerArm', s, rx=-elbow)
        Pz.side('Hand', s, rx=-4, rz=0)


def kseg(keys, vals, f, ease=True):
    """Piecewise interpolation of scalars or tuples between key frames (smoothstep eased by default)."""
    if f <= keys[0]:
        return vals[0]
    for i in range(len(keys) - 1):
        if keys[i] <= f <= keys[i + 1]:
            t = (f - keys[i]) / max(keys[i + 1] - keys[i], 1e-9)
            t = smoothstep(0, 1, t) if ease else t
            a, b = vals[i], vals[i + 1]
            if isinstance(a, tuple):
                return tuple(lerp(x, y, t) for x, y in zip(a, b))
            return lerp(a, b, t)
    return vals[-1]


def xf(Pz, bone, p):
    """A rest-pose point carried along by a posed bone (armature space)."""
    Pz.upd()
    pb = Pz.pb[bone]
    return pb.matrix @ Pz.rest[bone].inverted() @ p


def xdir(Pz, bone, d):
    Pz.upd()
    return (Pz.pb[bone].matrix.to_3x3() @ Pz.rest[bone].to_3x3().inverted() @ d).normalized()


def arm_to(Pz, s, wrist, pole, fingers=None, palm=None):
    Pz.arm_ik(s, wrist, pole.normalized())
    if fingers is not None:
        Pz.hand(s, fingers, palm)


def foot_to(Pz, s, ank, pole, fdir=None, fup=None, pitch=0.0):
    """Leg IK; the foot either pitched from rest (pitch, toe down +) or pointed along fdir with its top along fup."""
    if fdir is None:
        Pz.leg_ik(s, ank, pole.normalized(), pitch)
        return
    sd = 'L' if s > 0 else 'R'
    Pz.ik('UpperLeg.' + sd, 'LowerLeg.' + sd, ank, pole.normalized(), Vector((0, -1, 0)))
    Pz.orient('Foot.' + sd, fdir, fup, Vector((0, 0, 1)))


def stand_legs(Pz, S, spread=0.0, fwd=(0.0, 0.0), pitch=(0.0, 0.0), lift=(0.0, 0.0), out=0.15):
    for s, f, pt, lz in ((1, fwd[0], pitch[0], lift[0]), (-1, fwd[1], pitch[1], lift[1])):
        Pz.leg_ik(s, rest_ankle(S, s) + P(s * spread, f, lz), P(out * s, 1, 0).normalized(), pt)


def fem(S, m, f):
    return f if S['sex'] == 'f' else m


# ---------------------------------------------------------------------------- locomotion (hand-keyed)
GAITS = {  # v m/s, T s, beta stance share, swing lift, run flight, lean deg, arm swing deg, bob m, drop m, pelvis yaw
    'Walk': dict(v=1.4, T=1.0, beta=0.60, lift=0.075, run=False, lean=2, arm=17, elbow=10, bob=0.016, drop=0.022, yaw=6),
    'Jog': dict(v=3.0, T=22 / 30, beta=0.40, lift=0.0, run=True, lean=7, arm=28, elbow=70, bob=0.026, drop=0.035, yaw=8),
    'Run': dict(v=5.0, T=0.7, beta=0.31, lift=0.0, run=True, lean=11, arm=38, elbow=80, bob=0.032, drop=0.05, yaw=9),
    'Sprint': dict(v=7.5, T=0.6, beta=0.22, lift=0.0, run=True, lean=16, arm=50, elbow=88, bob=0.034, drop=0.06, yaw=10),
    'WalkBack': dict(v=1.3, T=1.0, beta=0.62, lift=0.06, run=False, lean=4, arm=7, elbow=14, bob=0.014, drop=0.03, yaw=4, back=True),
    'RunBack': dict(v=3.0, T=22 / 30, beta=0.45, lift=0.0, run=True, lean=7, arm=14, elbow=55, bob=0.022, drop=0.05, yaw=5, back=True),
    'Wade': dict(v=1.6, T=1.1, beta=0.62, lift=0.25, run=False, lean=7, arm=0, elbow=30, bob=0.03, drop=0.05, yaw=10, wade=True),
}


def anim_gait(Pz, S, frame, N, name):
    g = GAITS[name]
    f_ = S['sex'] == 'f'
    p = frame / N
    run, back, wade = g['run'], g.get('back'), g.get('wade')
    v, T, beta = g['v'], g['T'], g['beta']
    w = 2 * pi * p
    if run:
        hz = -g['drop'] - g['bob'] * cos(4 * pi * (p - beta / 2))
    else:
        hz = -g['drop'] - g['bob'] * cos(4 * pi * p)
    lean = g['lean']
    yaw = g['yaw'] * (0.85 if f_ else 1.0)
    sway = (0.016 if f_ else 0.011) * (0 if run else 1)
    Pz.reset()
    Pz.hips(dx=sway * sin(w), dz=hz, rx=lean * 0.4, rz=-yaw * cos(w) * (-1 if back else 1),
            ry=(0 if run else (2.8 if f_ else 2.0)) * sin(w))
    Pz.rot('Spine', rx=lean * 0.4, rz=yaw * 0.5 * cos(w) * (-1 if back else 1))
    Pz.rot('Chest', rx=lean * 0.25, rz=yaw * 0.75 * cos(w) * (-1 if back else 1))
    Pz.rot('Neck', rx=-lean * 0.4)
    Pz.rot('Head', rx=-lean * 0.3 + (2 if run else 1) * cos(2 * w), rz=-3 * cos(w))
    arm = g['arm'] * (0.85 if f_ else 1.0)
    if wade:
        for s, ph in ((1, 0.0), (-1, pi)):
            Pz.side('UpperArm', s, rx=-14 + 10 * cos(w + ph), ry=S['alpha'] - 48 - 8 * sin(w + ph), order='YXZ')
            Pz.side('LowerArm', s, rx=-(g['elbow'] + 10 * sin(w + ph)), rz=-10)
            Pz.side('Hand', s, rx=6, rz=10 * s)
    else:
        for s, ph in ((1, 0.0), (-1, pi)):
            sw = arm * cos(w + ph) * (-1 if back else 1)
            if run:
                Pz.side('UpperArm', s, rx=sw - 5, ry=S['alpha'] - (11 if f_ else 14), order='YXZ')
                Pz.side('LowerArm', s, rx=-(g['elbow'] + 18 * max(0.0, -cos(w + ph))), rz=-12)
                Pz.side('Hand', s, rx=-10)
            else:
                Pz.side('UpperArm', s, rx=sw, ry=S['alpha'] - (6 if f_ else 8), order='YXZ')
                Pz.side('LowerArm', s, rx=-(g['elbow'] + 16 * max(0.0, -cos(w + ph))))
                Pz.side('Hand', s, rx=-6)
    Pz.upd()
    ax0 = S['ankle'][0] * (0.86 if f_ else 1.0)
    for s, off in ((1, 0.0), (-1, 0.5)):
        q = (p + off) % 1.0
        if back:
            q = (1.0 - q) % 1.0
        ff, zz, th = gait(S, q, v, T, beta, 0.27 if not back else 0.22, g['lift'], run)
        if wade:
            qq = (q - beta) / (1 - beta) if q >= beta else -1
            if qq >= 0:
                th += 22 * sin(pi * qq)          # toes point down as the foot is pulled out of the water
                ff += 0.05 * sin(pi * qq)
        if back:
            th = -th * 0.6 if th < 0 else th
        ank = P(ax0 * s, ff, zz)
        Pz.leg_ik(s, ank, Vector((0.1 * s, -1, 0.15 if run else (0.35 if wade else 0.0))), th)


def anim_locomotion(Pz, S, run, frame, N):   # kept for compatibility
    anim_gait(Pz, S, frame, N, 'Run' if run else 'Walk')


def gait(S, p, v, T, beta, c_heel, lift, run=False):
    """Ankle (forward, height) and foot pitch for phase p (0 = heel strike), in-place treadmill."""
    heel_rel = (S['heel_f'] + 0.006, -S['ankle'][2] + 0.004)
    ball_rel = (S['foot_len'] * 0.53 + S['heel_f'], -S['ankle'][2] + 0.008)

    def rot(vf, vz, th):
        t = radians(th)
        return vf * cos(t) + vz * sin(t), -vf * sin(t) + vz * cos(t)

    def stance(q):
        hp0 = -10.0 if not run else 0.0
        toe = 38.0 if not run else 30.0
        cg = c_heel - v * T * beta * q
        if q < 0.15:
            th = lerp(hp0, 0.0, smoothstep(0, 0.15, q))
            hf, hz = rot(*heel_rel, th)
            return cg - hf, -hz, th
        if q < 0.55:
            return cg - heel_rel[0], -heel_rel[1], 0.0
        th = toe * smoothstep(0.55, 1.0, q) ** 1.3
        cb = cg + (ball_rel[0] - heel_rel[0])
        bf, bz = rot(*ball_rel, th)
        return cb - bf, -bz, th

    if p < beta:
        return stance(p / beta)
    q = (p - beta) / (1 - beta)
    f0, z0, t0 = stance(1.0)
    f1, z1, t1 = stance(0.0)
    if run:
        keys = [(f0, z0), (f0 + 0.14, z0 + 0.10), (lerp(f0, f1, 0.45), 0.29), (f1 + 0.05, z1 + 0.11), (f1, z1)]
        pts = catmull(keys, 8)
        idx = q * (len(pts) - 1)
        i = min(int(idx), len(pts) - 2)
        t = idx - i
        ff = lerp(pts[i][0], pts[i + 1][0], t)
        zz = lerp(pts[i][1], pts[i + 1][1], t)
        th = lerp(t0, t1, smoothstep(0.0, 1.0, q)) + 18 * sin(pi * q)
        return ff, zz, th
    ff = lerp(f0, f1, smoothstep(0.0, 1.0, q) * 0.85 + 0.15 * q)
    zz = lerp(z0, z1, q) + lift * sin(pi * min(1.0, q * 1.15)) ** 1.2
    th = lerp(t0, 0.0, smoothstep(0.0, 0.45, q)) + lerp(0.0, t1, smoothstep(0.6, 1.0, q))
    return ff, zz, th


# ---------------------------------------------------------------------------- idles
def anim_idle(Pz, S, frame, N):
    """Relaxed stance: one slow breath and one weight shift per 4 s loop, the free knee softening, small head drift."""
    t = frame / N
    w = 2 * pi * t
    sh = sin(w)                               # + = weight on the left leg
    br = sin(w + 0.6)                         # breath
    Pz.reset()
    Pz.hips(dx=0.026 * sh, dz=-0.008 - 0.006 * abs(sh) + 0.002 * br, ry=-2.4 * sh, rz=2.0 * sin(w + 0.4))
    Pz.rot('Spine', rx=0.5 * br, ry=1.6 * sh, rz=-1.0 * sin(w + 0.4))
    Pz.rot('Chest', rx=-1.4 * br, ry=0.8 * sh)
    Pz.rot('Neck', rx=1.0 + 0.6 * br)
    Pz.rot('Head', rx=-1.5 + 1.5 * sin(2 * w + 1.0), rz=5.0 * sin(w * 1.0 + 0.9) + 2 * sin(3 * w), ry=-1.2 * sh)
    for s in (1, -1):
        Pz.side('Shoulder', s, ry=-1.6 * br)
    stand_arms(Pz, S, lower=8.5, elbow=10 + 2 * sin(w), swing=(1.5 * sin(w + 1), -1.5 * sin(w + 1)))
    Pz.upd()
    for s in (1, -1):
        free = max(0.0, -sh * s)              # the unweighted leg softens: heel lifts a touch
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.004 * s, 0.01 * free, 0.006 * free), P(0.15 * s, 1, 0).normalized(), 4 * free)


def anim_tired(Pz, S, frame, N):
    """Out of breath: bent over, hands on the knees, panting (two breaths per loop)."""
    t = frame / N
    w = 2 * pi * t
    br = sin(2 * w)
    Pz.reset()
    Pz.hips(df=-0.07, dz=-0.075 + 0.006 * br, rx=24 + 1.5 * br)
    Pz.rot('Spine', rx=12 + 2 * br)
    Pz.rot('Chest', rx=10 - 3 * br)
    Pz.rot('Neck', rx=-18)
    Pz.rot('Head', rx=-12 + 3 * br, rz=4 * sin(w))
    for s in (1, -1):
        Pz.side('Shoulder', s, ry=-3 * br)
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.025 * s, 0.0, 0.0), P(0.25 * s, 1, 0.1).normalized(), 0.0)
    Pz.upd()
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        knee = Pz.pb['LowerLeg.' + sd].head
        wr = knee + P(s * 0.035, 0.045, 0.065 + 0.004 * br)
        arm_to(Pz, s, wr, P(0.7 * s, -0.6, 0.0), P(-0.25 * s, 0.45, -1.0), P(0.1 * s, 0.25, 1.0))


def anim_lookaround(Pz, S, frame, N):
    """Scan the street: turn left and look, sweep to the right shading the eyes with the right hand, back."""
    ks = [0, 14, 34, 50, 64, 92, 106, 120]
    yaw = kseg(ks, [0, 52, 56, 10, -58, -62, -5, 0], frame)
    tilt = kseg(ks, [0, -3, -6, 0, -5, -8, 0, 0], frame)
    Pz.reset()
    Pz.hips(dx=kseg(ks, [0, 0.012, 0.014, 0, -0.014, -0.016, 0, 0], frame), dz=-0.008, rz=yaw * 0.12)
    Pz.rot('Spine', rz=yaw * 0.13, rx=-1)
    Pz.rot('Chest', rz=yaw * 0.22, rx=-2)
    Pz.rot('Neck', rz=yaw * 0.22, rx=tilt * 0.4)
    Pz.rot('Head', rz=yaw * 0.31, rx=tilt * 0.6 + 2 * sin(frame / N * 6 * pi), ry=-yaw * 0.04)
    stand_arms(Pz, S, lower=8.5, elbow=11)
    Pz.upd()
    shade = smoothstep(52, 64, frame) * (1 - smoothstep(92, 104, frame))
    if shade > 0.01:
        hd = S['chin_z']
        brow = xf(Pz, 'Head', P(-0.03, 0.19, hd + 0.165))
        rest = xf(Pz, 'Chest', P(-0.21, 0.02, S['shoulder'][2] - 0.54))
        wr = rest.lerp(brow, shade)
        fing = xdir(Pz, 'Head', P(0.75, 0.35, 0.05))
        arm_to(Pz, -1, wr, P(-0.8, 0.2, -0.3), fing.lerp(P(0, 0, -1), 1 - shade), P(0, -0.2, -1).lerp(P(1, 0, 0), 1 - shade))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized())


def anim_wipe(Pz, S, frame, N):
    """Heat: wipe the forehead with the back of the right wrist, flick the sweat off, fan the shirt collar."""
    ks = [0, 10, 18, 26, 34, 42, 50, 58, 66, 75]
    Pz.reset()
    Pz.hips(dz=-0.008, dx=kseg(ks, [0, -0.01, -0.012, -0.012, -0.01, -0.006, -0.004, -0.004, 0, 0], frame))
    Pz.rot('Chest', rx=kseg(ks, [0, -2, -3, -3, 0, 1, 1, 1, 0, 0], frame))
    Pz.rot('Neck', rx=kseg(ks, [0, 6, 8, 8, 2, 0, -4, -4, 0, 0], frame))
    Pz.rot('Head', rx=kseg(ks, [0, 6, 9, 9, 0, -2, -6, -6, -2, 0], frame), rz=kseg(ks, [0, -6, -2, 6, 3, 0, 4, -3, 0, 0], frame))
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    hd = S['chin_z']
    rest = xf(Pz, 'Chest', P(-0.21, 0.02, S['shoulder'][2] - 0.54))
    # wipe: wrist from the right temple across to the left one, hand pointing left, palm toward the face
    a = xf(Pz, 'Head', P(-0.07, 0.17, hd + 0.17))
    b = xf(Pz, 'Head', P(0.06, 0.17, hd + 0.17))
    flick = xf(Pz, 'Chest', P(-0.30, 0.20, S['shoulder'][2] - 0.38))
    collar = xf(Pz, 'Chest', P(-0.06, 0.13, S['shoulder'][2] + 0.0))
    if frame <= 10:
        wr = rest.lerp(a, smoothstep(0, 10, frame))
    elif frame <= 26:
        wr = a.lerp(b, smoothstep(12, 26, frame))
    elif frame <= 42:
        wr = b.lerp(flick, smoothstep(26, 36, frame))
    elif frame <= 66:
        wr = flick.lerp(collar, smoothstep(42, 48, frame)) + P(0, 0.025 * sin((frame - 48) * 0.9), 0) * smoothstep(46, 50, frame)
        wr = wr.lerp(rest, smoothstep(58, 66, frame))
    else:
        wr = rest
    fing = P(1.0, 0.1, 0.25)
    palm = P(0.0, -1.0, -0.1)
    k = smoothstep(4, 10, frame) * (1 - smoothstep(30, 38, frame))
    arm_to(Pz, -1, wr, P(-0.8, -0.2, -0.4))
    if k > 0.01:
        Pz.hand(-1, fing.lerp(P(0, 0.2, -1), 1 - k), palm.lerp(P(1, 0, 0), 1 - k))
    elif 34 <= frame <= 42:
        Pz.side('Hand', -1, rx=-30 * sin((frame - 34) * 1.4))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized())


def anim_stretch(Pz, S, frame, N):
    """Fallback: both arms overhead, lean back, relax."""
    ks = [0, 15, 30, 45, 60, 75]
    up = kseg(ks, [0, 0.6, 1, 1, 0.4, 0], frame)
    Pz.reset()
    Pz.hips(dz=-0.008 + 0.01 * up)
    Pz.rot('Spine', rx=-6 * up)
    Pz.rot('Chest', rx=-8 * up)
    Pz.rot('Head', rx=-10 * up)
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=lerp(0, -170, up), ry=S['alpha'] - 8 + 4 * up, order='YXZ')
        Pz.side('LowerArm', s, rx=-lerp(10, 25, up))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized(), pitch=8 * up)


# ---------------------------------------------------------------------------- air
def anim_jump_start(Pz, S, frame, N):
    ks = [0, 3, 6, 10]
    Pz.reset()
    Pz.hips(dz=kseg(ks, [-0.12, -0.03, 0.0, -0.06], frame), rx=kseg(ks, [14, 6, -2, 6], frame))
    Pz.rot('Spine', rx=kseg(ks, [8, 2, -2, 2], frame))
    Pz.rot('Head', rx=kseg(ks, [-8, -4, -4, 0], frame))
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=kseg(ks, [35, -40, -75, -35], frame), ry=S['alpha'] - kseg(ks, [8, 15, 25, 45], frame), order='YXZ')
        Pz.side('LowerArm', s, rx=-kseg(ks, [20, 30, 25, 35], frame))
    Pz.upd()
    for s in (1, -1):
        lift = kseg(ks, [0, 0.02, 0.10, 0.20], frame)
        back = kseg(ks, [0, -0.02, -0.06, -0.03 if s > 0 else -0.10], frame)
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.01 * s, back, lift), P(0.12 * s, 1, 0.2).normalized(),
                  kseg(ks, [0, 25, 40, 20], frame))


def anim_fall(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dz=-0.06, rx=4 + 2 * sin(w))
    Pz.rot('Spine', rx=2)
    Pz.rot('Chest', rx=-2, rz=3 * sin(w))
    Pz.rot('Head', rx=6 + 2 * sin(w + 1))
    for s, ph in ((1, 0.0), (-1, 1.7)):
        Pz.side('UpperArm', s, rx=-25 + 10 * sin(w + ph), ry=S['alpha'] - 58 - 8 * sin(w + ph + 0.5), order='YXZ')
        Pz.side('LowerArm', s, rx=-(28 + 10 * sin(w + ph)))
        Pz.side('Hand', s, rx=8)
    Pz.upd()
    for s, ph in ((1, 0.0), (-1, pi)):
        ank = rest_ankle(S, s) + P(0.02 * s, 0.06 * sin(w + ph) + (0.05 if s > 0 else -0.06), 0.14 + 0.05 * cos(w + ph))
        Pz.leg_ik(s, ank, P(0.12 * s, 1, 0.3).normalized(), 18 + 6 * sin(w + ph))


def anim_land(Pz, S, frame, N):
    ks = [0, 3, 7, 14]
    Pz.reset()
    Pz.hips(dz=kseg(ks, [-0.04, -0.16, -0.09, -0.008], frame), df=kseg(ks, [0, -0.03, -0.02, 0], frame),
            rx=kseg(ks, [4, 20, 9, 0], frame))
    Pz.rot('Spine', rx=kseg(ks, [2, 9, 4, 0], frame))
    Pz.rot('Chest', rx=kseg(ks, [0, 4, 2, 0], frame))
    Pz.rot('Neck', rx=kseg(ks, [0, -8, -4, 0], frame))
    Pz.rot('Head', rx=kseg(ks, [4, -6, -2, 0], frame))
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=kseg(ks, [-25, -35, -12, 0], frame), ry=S['alpha'] - kseg(ks, [50, 35, 18, 8.5], frame), order='YXZ')
        Pz.side('LowerArm', s, rx=-kseg(ks, [28, 30, 18, 10], frame))
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.012 * s, 0, 0), P(0.18 * s, 1, 0).normalized())


def anim_land_hard(Pz, S, frame, N):
    """A heavy drop: deep crouch, right hand slaps the ground, a wince, then up again."""
    ks = [0, 4, 10, 20, 28, 36]
    Pz.reset()
    Pz.hips(dz=kseg(ks, [-0.05, -0.36, -0.40, -0.30, -0.11, -0.008], frame), df=kseg(ks, [0, -0.06, -0.09, -0.06, -0.01, 0], frame),
            rx=kseg(ks, [5, 30, 36, 26, 9, 0], frame), rz=kseg(ks, [0, -4, -6, -3, 0, 0], frame))
    Pz.rot('Spine', rx=kseg(ks, [0, 14, 18, 12, 4, 0], frame))
    Pz.rot('Chest', rx=kseg(ks, [0, 10, 14, 8, 2, 0], frame), rz=kseg(ks, [0, -6, -8, -4, 0, 0], frame))
    Pz.rot('Neck', rx=kseg(ks, [0, 10, 6, -6, -4, 0], frame))
    Pz.rot('Head', rx=kseg(ks, [0, 12, 8, -8, -2, 0], frame), rz=kseg(ks, [0, 4, -6, 5, 0, 0], frame))
    stand_arms(Pz, S, lower=8, elbow=12)
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.035 * s, 0.0 if s > 0 else -0.04, 0), P(0.35 * s, 1, 0.0).normalized())
    Pz.upd()
    k = kseg(ks, [0, 1, 1, 0.6, 0, 0], frame)
    rest = xf(Pz, 'Chest', P(-0.21, 0.04, S['shoulder'][2] - 0.52))
    ground = P(-0.20, 0.36, 0.085)
    arm_to(Pz, -1, rest.lerp(ground, k), P(-0.6, -0.8, 0.2))
    if k > 0.3:
        Pz.hand(-1, P(-0.15, 0.85, -0.25), P(0, 0.1, -1).lerp(P(1, 0, 0), 1 - k))
    kl = kseg(ks, [0, 1, 1, 0.5, 0, 0], frame)
    restl = xf(Pz, 'Chest', P(0.21, 0.04, S['shoulder'][2] - 0.52))
    sdL = Pz.pb['LowerLeg.L'].head + P(0.02, 0.06, 0.04)
    arm_to(Pz, 1, restl.lerp(sdL, kl), P(0.7, -0.6, 0.0))


# ---------------------------------------------------------------------------- actions
def anim_pickup(Pz, S, frame, N):
    """Fallback (mocap preferred): squat, right hand to the crate, lift, stand."""
    ks = [0, 10, 18, 26, 36]
    d = kseg(ks, [0, 1, 1, 0.5, 0], frame)
    Pz.reset()
    Pz.hips(dz=-0.38 * d - 0.008, df=-0.10 * d, rx=30 * d)
    Pz.rot('Spine', rx=14 * d)
    Pz.rot('Chest', rx=10 * d)
    Pz.rot('Neck', rx=-10 * d)
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.03 * s, 0.0, 0), P(0.3 * s, 1, 0).normalized())
    Pz.upd()
    rest = xf(Pz, 'Chest', P(-0.21, 0.02, S['shoulder'][2] - 0.54))
    grab = P(-0.10, 0.40, 0.16 + 0.15 * smoothstep(18, 26, frame))
    arm_to(Pz, -1, rest.lerp(grab, kseg(ks, [0, 1, 1, 0.6, 0], frame)), P(-0.6, -0.6, 0.2))


def anim_hand_to_mouth(Pz, S, frame, N, drink):
    ks = [0, 12, 18, 34, 42, N]
    up = kseg(ks, [0, 1, 1, 1, 0.3, 0], frame)
    tilt = kseg(ks, [0, 0, 1, 1, 0, 0], frame) if drink else 0
    Pz.reset()
    Pz.hips(dz=-0.008)
    Pz.rot('Neck', rx=-8 * tilt)
    Pz.rot('Head', rx=-18 * tilt + (4 * sin(frame * 1.2) * kseg(ks, [0, 0, 1, 1, 0, 0], frame) if not drink else 0))
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    rest = xf(Pz, 'Chest', P(-0.21, 0.02, S['shoulder'][2] - 0.54))
    mouth = xf(Pz, 'Head', P(-0.03, 0.17 if drink else 0.14, S['chin_z'] + (0.02 if drink else 0.05)))
    arm_to(Pz, -1, rest.lerp(mouth, up), P(-0.7, -0.1, -0.7))
    if up > 0.3:
        Pz.hand(-1, xdir(Pz, 'Head', P(0.5, 0.1, 1.0 if drink else 0.5)), P(0.8, -0.5, 0))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized())


def anim_bandage(Pz, S, frame, N):
    """Medkit: hold the left forearm across the body and wrap a bandage round it (three turns), pat it down."""
    ks = [0, 12, 60, 66, 72]
    k = kseg(ks, [0, 1, 1, 1, 0], frame)
    Pz.reset()
    Pz.hips(dz=-0.01)
    Pz.rot('Spine', rx=3 * k)
    Pz.rot('Chest', rx=5 * k, rz=4 * k)
    Pz.rot('Neck', rx=14 * k)
    Pz.rot('Head', rx=12 * k, rz=6 * k)
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    sh = S['shoulder'][2]
    restL = xf(Pz, 'Chest', P(0.21, 0.02, sh - 0.54))
    restR = xf(Pz, 'Chest', P(-0.21, 0.02, sh - 0.54))
    wl = xf(Pz, 'Chest', P(-0.03, 0.30, sh - 0.27))
    arm_to(Pz, 1, restL.lerp(wl, k), P(0.6, -0.1, -0.8), P(-1, 0.1, -0.1).lerp(P(0, 0, -1), 1 - k), P(0, 0, 1).lerp(P(-1, 0, 0), 1 - k))
    Pz.upd()
    # a point on the left forearm, 8 cm behind the wrist; the right hand circles it
    elbow = Pz.pb['LowerArm.L'].head
    wrist = Pz.pb['Hand.L'].head
    ax = (wrist - elbow).normalized()
    c = wrist - ax * 0.08
    u = ax.cross(Vector((0, 0, 1))).normalized()
    v = ax.cross(u).normalized()
    turns = 3.0
    a = 2 * pi * turns * clamp((frame - 14) / 44)
    wrap = smoothstep(10, 16, frame) * (1 - smoothstep(56, 62, frame))
    pat = smoothstep(58, 61, frame) * (1 - smoothstep(64, 68, frame))
    tgt = c + (u * cos(a) + v * sin(a)) * 0.075 * wrap + Vector((0, 0, 0.05 + 0.02 * sin(frame * 1.6))) * pat
    tgt = tgt + P(-0.06, 0.0, 0.0) * (1 - wrap)
    wr = restR.lerp(tgt, k)
    arm_to(Pz, -1, wr, P(-0.8, -0.2, -0.5))
    if k > 0.3:
        Pz.hand(-1, (c - wr).normalized().lerp(ax * -1, 0.3), (c - wr).normalized().cross(ax).normalized())
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized())


def anim_interact(Pz, S, frame, N):
    """Reach forward and press (a button, a door, a switch)."""
    ks = [0, 7, 10, 14, 21]
    r = kseg(ks, [0, 1, 1.06, 1, 0], frame)
    Pz.reset()
    Pz.hips(dz=-0.01, df=0.02 * r, rx=2 * r)
    Pz.rot('Spine', rx=3 * r, rz=-4 * r)
    Pz.rot('Chest', rx=3 * r, rz=-6 * r)
    Pz.rot('Head', rx=6 * r)
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    rest = xf(Pz, 'Chest', P(-0.21, 0.02, S['shoulder'][2] - 0.54))
    press = P(-0.10, 0.50 + 0.03 * (r - 1) * 10, S['shoulder'][2] - 0.08)
    wr = rest.lerp(press, min(r, 1.0)) + P(0, 0.03 * max(0.0, r - 1) * 10, 0)
    arm_to(Pz, -1, wr, P(-0.6, -0.4, -0.7))
    if r > 0.4:
        Pz.hand(-1, P(0.05, 1.0, 0.25), P(0.2, 1.0, -0.3))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0, 0.03 if s > 0 else 0, 0), P(0.15 * s, 1, 0).normalized())


def anim_hitreact(Pz, S, frame, N):
    """Struck from the front: chest and head snap back and twist, arms flinch up, knees give, recover."""
    ks = [0, 2, 5, 9, 15]
    h = kseg(ks, [0, 1, 0.8, 0.3, 0], frame)
    Pz.reset()
    Pz.hips(df=-0.05 * h, dz=-0.04 * h - 0.008, rx=-6 * h, rz=8 * h)
    Pz.rot('Spine', rx=-8 * h, rz=6 * h)
    Pz.rot('Chest', rx=-10 * h, rz=8 * h, ry=4 * h)
    Pz.rot('Neck', rx=-10 * h)
    Pz.rot('Head', rx=-14 * h, rz=-10 * h, ry=6 * h)
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=-40 * h, ry=S['alpha'] - 8.5 - 10 * h, order='YXZ')
        Pz.side('LowerArm', s, rx=-(10 + 80 * h))
        Pz.side('Hand', s, rx=-10 * h)
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.2 * s, 1, 0).normalized())


def anim_dodge(Pz, S, frame, N):
    """Quick step back away from a blow, guard up, then step home."""
    ks = [0, 3, 6, 10, 14, 18]
    d = kseg(ks, [0, 0.8, 1, 0.8, 0.3, 0], frame)
    Pz.reset()
    Pz.hips(df=-0.16 * d, dz=-0.06 * d - 0.008, dx=-0.03 * d, rx=-4 * d, rz=-10 * d)
    Pz.rot('Spine', rx=-6 * d, rz=-6 * d)
    Pz.rot('Chest', rx=-6 * d, rz=-6 * d)
    Pz.rot('Head', rx=6 * d, rz=12 * d)
    for s in (1, -1):
        Pz.side('UpperArm', s, rx=-55 * d, ry=S['alpha'] - 8.5 - 12 * d, order='YXZ')
        Pz.side('LowerArm', s, rx=-(10 + 95 * d))
    Pz.upd()
    # right foot steps back and returns; left foot slides back a little under the hips
    rf = kseg(ks, [0, -0.26, -0.30, -0.30, -0.12, 0], frame)
    rl = kseg(ks, [0, 0.05, 0.02, 0.0, 0.04, 0], frame)
    lf = kseg(ks, [0, 0, -0.06, -0.06, -0.02, 0], frame)
    Pz.leg_ik(1, rest_ankle(S, 1) + P(0, lf, 0), P(0.15, 1, 0).normalized())
    Pz.leg_ik(-1, rest_ankle(S, -1) + P(-0.02, rf, rl), P(-0.15, 1, 0).normalized(), pitch=kseg(ks, [0, 20, 8, 8, 10, 0], frame))


def anim_swing(Pz, S, frame, N):
    """Cricket-bat slog with the right hand: wind-up over the right shoulder, swing down and across."""
    keys = [0, 2, 4, 7, 10, 13]
    k = frame
    def seg(vals):
        return kseg(keys, vals, k)
    sh = S['shoulder'][2]
    twist = seg([0, -28, -46, 6, 40, 46])
    lean = seg([0, -3, -5, 10, 12, 8])
    Pz.reset()
    Pz.hips(dx=seg([0, -0.02, -0.03, 0.02, 0.04, 0.04]), dz=seg([-0.01, -0.02, -0.03, -0.05, -0.04, -0.03]),
            rz=twist * 0.35, rx=lean * 0.3)
    Pz.rot('Spine', rz=twist * 0.3, rx=lean * 0.3)
    Pz.rot('Chest', rz=twist * 0.35, rx=lean * 0.4)
    Pz.rot('Head', rz=-twist * 0.55, rx=4)
    stand_arms(Pz, S, lower=8, elbow=15)
    Pz.upd()
    wr = seg([(-0.22, 0.03, sh - 0.55), (-0.40, 0.02, sh - 0.12), (-0.30, -0.20, sh + 0.20), (-0.06, 0.48, sh - 0.40),
              (0.24, 0.36, sh - 0.32), (0.30, 0.08, sh - 0.06)])
    pole = seg([(-0.5, -0.6, -0.4), (-0.6, -0.5, 0.2), (-0.7, -0.2, 0.7), (-0.7, -0.4, -0.6), (-0.1, -0.5, -0.8),
                (0.3, -0.4, -0.8)])
    Pz.arm_ik(-1, P(*wr), P(*pole))
    wl = seg([(0.22, 0.03, sh - 0.55), (0.24, 0.18, sh - 0.40), (0.24, 0.30, sh - 0.26), (0.30, 0.16, sh - 0.48),
              (0.28, -0.02, sh - 0.52), (0.26, -0.06, sh - 0.52)])
    Pz.arm_ik(1, P(*wl), P(0.6, -0.6, -0.5))
    for s in (1, -1):
        heel = seg([0, 0, 0, 0, 1, 1]) if s < 0 else 0.0     # the back (right) heel turns up on the follow-through
        ank = rest_ankle(S, s) + (P(0, 0.06, 0.03 * heel) if s < 0 else P(0, -0.04, 0))
        Pz.leg_ik(s, ank, Vector((0.25 * s, -1, 0)), pitch=22 * heel)


def anim_swing2(Pz, S, frame, N):
    """The return stroke: from the follow-through high on the left, a backhand down and across to the right."""
    keys = [0, 3, 6, 9, 13]
    def seg(vals):
        return kseg(keys, vals, frame)
    sh = S['shoulder'][2]
    twist = seg([40, 52, 10, -34, -20])
    lean = seg([6, 2, 10, 12, 4])
    Pz.reset()
    Pz.hips(dx=seg([0.04, 0.05, 0.0, -0.04, -0.02]), dz=seg([-0.03, -0.03, -0.05, -0.05, -0.02]),
            rz=twist * 0.35, rx=lean * 0.3)
    Pz.rot('Spine', rz=twist * 0.3, rx=lean * 0.3)
    Pz.rot('Chest', rz=twist * 0.35, rx=lean * 0.4)
    Pz.rot('Head', rz=-twist * 0.5, rx=4)
    stand_arms(Pz, S, lower=8, elbow=15)
    Pz.upd()
    wr = seg([(0.30, 0.08, sh - 0.06), (0.32, -0.04, sh + 0.12), (0.12, 0.42, sh - 0.30), (-0.30, 0.30, sh - 0.42),
              (-0.24, 0.06, sh - 0.52)])
    pole = seg([(0.3, -0.4, -0.8), (0.4, -0.3, -0.5), (-0.2, -0.6, -0.7), (-0.7, -0.5, -0.4), (-0.6, -0.6, -0.4)])
    Pz.arm_ik(-1, P(*wr), P(*pole))
    wl = seg([(0.26, -0.06, sh - 0.52), (0.28, -0.10, sh - 0.50), (0.26, 0.10, sh - 0.48), (0.24, 0.22, sh - 0.40),
              (0.22, 0.05, sh - 0.54)])
    Pz.arm_ik(1, P(*wl), P(0.6, -0.6, -0.5))
    for s in (1, -1):
        heel = seg([0, 0, 0, 1, 0.3]) if s > 0 else 0.0     # now the left heel turns up
        ank = rest_ankle(S, s) + (P(0, 0.06, 0) if s < 0 else P(0, -0.04, 0.03 * heel))
        Pz.leg_ik(s, ank, Vector((0.25 * s, -1, 0)), pitch=22 * heel)


def anim_death(Pz, S, frame, N):
    """Hit recoil, knees buckle (feet planted), sit down hard, roll back and lie still."""
    hz0 = S['spine_z'][0]
    ks = [0, 5, 14, 24, 32, 40]

    def seg(vals, ease=True):
        return kseg(ks, vals, frame, ease)
    m = S['sex'] == 'm'
    hrx = seg([0, -8, 22, -28, -86, -90])
    hz = seg([0, -0.01, -0.34 if m else -0.31, 0.20 - hz0, 0.115 - hz0, 0.105 - hz0])
    hf = seg([0, -0.03, -0.06, -0.26, -0.42, -0.44])
    Pz.reset()
    Pz.hips(df=hf, dz=hz, rx=hrx, rz=seg([0, 4, 6, 8, 10, 10]))
    Pz.rot('Spine', rx=seg([0, -12, 14, 10, 0, -2]))
    Pz.rot('Chest', rx=seg([0, -10, 10, 8, 0, 0]), rz=seg([0, 0, 3, 5, 4, 4]))
    Pz.rot('Neck', rx=seg([0, -12, 12, 4, -6, -6]))
    Pz.rot('Head', rx=seg([0, -16, 14, 6, -4, -4]), rz=seg([0, 0, 8, 16, 32, 36]))
    a = S['alpha']
    for sd in (1, -1):
        Pz.side('UpperArm', sd, rx=seg([0, 12, -8, 10, -12, -14]), ry=seg([a - 9, a - 45, a - 12, a - 30, a - 62, a - 66]), order='YXZ')
        Pz.side('LowerArm', sd, rx=seg([-10, -25, -15, -20, -18, -15]))
        Pz.side('Hand', sd, rx=seg([0, 10, 15, 10, 5, 5]))
    Pz.upd()
    ax = S['ankle'][0]
    az = S['ankle'][2]
    lie = S['hip'][1] - az
    for sd in (1, -1):
        bend = 0.0 if sd > 0 else 0.05
        af = seg([0.0, 0.0, 0.03, 0.34, -0.42 + 0.03 + lie * 0.96 - bend, -0.42 + 0.03 + lie * 0.95 - bend])
        ank = P(sd * (ax + seg([0, 0, 0.02, 0.05, 0.07, 0.08])), S['ankle'][1] + af, az)
        pole = Vector((0.2 * sd, -1.0, 0.0)).lerp(Vector((0.15 * sd, -0.2, 1.0)), smoothstep(14, 32, frame))
        Pz.leg_ik(sd, ank, pole, pitch=seg([0, 0, 4, -20, -72, -76]))


# ---------------------------------------------------------------------------- talk
def anim_talk(Pz, S, frame, N):
    """Talking: weight on one leg, head nods on the beats, the right hand beats palm-up, the left joins in."""
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    Pz.hips(dx=0.016 * sin(w), dz=-0.009, rz=3 * sin(w), ry=-1.6 * sin(w))
    Pz.rot('Spine', rx=1.0 * sin(2 * w), ry=1.0 * sin(w))
    Pz.rot('Chest', rx=1.5 * sin(3 * w), rz=-3 * sin(w))
    Pz.rot('Head', rx=-2 + 5 * sin(3 * w) * smoothstep(0.1, 0.3, t), rz=6 * sin(w + 0.7), ry=2 * sin(2 * w))
    stand_arms(Pz, S, lower=8, elbow=12)
    Pz.upd()
    hz = S['shoulder'][2]
    g = 0.5 + 0.5 * sin(w * 3)
    wr = P(-0.17 + 0.04 * sin(w * 2), 0.26 + 0.03 * g, hz - 0.30 + 0.05 * g)
    Pz.arm_ik(-1, wr, Vector((-0.6, 0.6, -0.4)))
    Pz.hand(-1, P(0.25 + 0.1 * sin(w * 2), 1.0, 0.1 + 0.2 * g) - P(0, 0, 0), Vector((0.2, 0, 1)))
    k = smoothstep(0.25, 0.4, t) * (1 - smoothstep(0.65, 0.8, t))
    wl0 = P(0.27, 0.02, hz - 0.52)
    wl1 = P(0.17 + 0.03 * sin(w * 4), 0.24, hz - 0.30 + 0.04 * sin(w * 4 + 1))
    Pz.arm_ik(1, wl0.lerp(wl1, k), Vector((0.7, 0.5, -0.3)))
    if k > 0.01:
        Pz.hand(1, P(-0.2, 1.0, 0.2) - P(0, 0, 0), Vector((-0.4, -0.1, 1)).lerp(Vector((-1, 0, 0)), 1 - k))
    for s in (1, -1):
        free = max(0.0, -sin(w) * s)
        Pz.leg_ik(s, rest_ankle(S, s) + P(0, 0.006 * free, 0.004 * free), Vector((0.15 * s, -1, 0)), 3 * free)


def anim_talk_b(Pz, S, frame, N):
    """Fallback second talk: both hands open outward, a shrug, then a point."""
    t = frame / N
    w = 2 * pi * t
    sh = S['shoulder'][2]
    Pz.reset()
    Pz.hips(dz=-0.009, dx=-0.012 * sin(w))
    Pz.rot('Chest', rz=4 * sin(w), rx=1.5 * sin(2 * w))
    Pz.rot('Head', rx=-2 + 4 * sin(2 * w), rz=-5 * sin(w))
    stand_arms(Pz, S, lower=8, elbow=12)
    Pz.upd()
    op = smoothstep(0.05, 0.25, t) * (1 - smoothstep(0.45, 0.6, t))
    for s in (1, -1):
        Pz.side('Shoulder', s, ry=-6 * op * smoothstep(0.2, 0.3, t))
        rest = xf(Pz, 'Chest', P(0.21 * s, 0.02, sh - 0.54))
        open_ = xf(Pz, 'Chest', P(0.30 * s, 0.24, sh - 0.33))
        arm_to(Pz, s, rest.lerp(open_, op), P(0.8 * s, -0.2, -0.5))
        if op > 0.2:
            Pz.hand(s, P(0.4 * s, 1.0, 0.1), P(0.2 * s, 0, 1).lerp(P(-s, 0, 0), 1 - op))
    pt = smoothstep(0.62, 0.72, t) * (1 - smoothstep(0.88, 0.98, t))
    if pt > 0.01:
        rest = xf(Pz, 'Chest', P(-0.21, 0.02, sh - 0.54))
        arm_to(Pz, -1, rest.lerp(P(-0.16, 0.42, sh - 0.12), pt), P(-0.7, -0.3, -0.6), P(0.1, 1, 0.15), P(1, 0, 0))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), Vector((0.15 * s, -1, 0)))


# ---------------------------------------------------------------------------- vehicles
def anim_sit(Pz, S, frame, N):
    """Behind the handlebar: small steering corrections, the body leaning into them, glances to the sides."""
    t = frame / N
    w = 2 * pi * t
    hz = S['hip'][1]
    seat = 0.50 if S['sex'] == 'm' else 0.47
    steer = 7 * sin(w) + 3 * sin(3 * w + 1.0)          # degrees of handlebar turn
    Pz.reset()
    Pz.hips(dz=seat - hz, rx=-5, rz=steer * 0.15)
    Pz.rot('Spine', rx=-1 + 0.6 * sin(2 * w), ry=-steer * 0.12)
    Pz.rot('Chest', rx=2 - 0.8 * sin(2 * w), rz=steer * 0.2)
    Pz.rot('Neck', rx=8)
    Pz.rot('Head', rx=2, rz=12 * sin(w + 0.8) * smoothstep(0.2, 0.4, abs(sin(w + 0.8))))
    Pz.upd()
    sh = Pz.pb['UpperArm.L'].head.z
    m = S['sex'] == 'm'
    r = 0.18 if m else 0.17
    cf = 0.34 if m else 0.31
    for s in (1, -1):
        ang = radians(58) * s + radians(steer) * 1.6
        wr = P(sin(ang) * r, cf - s * 0.02 * sin(radians(steer)), sh - 0.30 + cos(ang) * r * 0.55)
        Pz.arm_ik(s, wr, Vector((0.6 * s, 0.6, -0.7)))
        Pz.hand(s, P(-0.35 * s, 0.45, 0.8), P(-s, 0.35, 0.0))
    ax = S['ankle'][0]
    for s in (1, -1):
        ank = P(s * (ax + 0.03), 0.44 if m else 0.41, S['ankle'][2] + 0.01)
        Pz.leg_ik(s, ank, Vector((0.1 * s, -0.3, 1.0)), pitch=-8)


def pedal_rig(S):
    m = S['sex'] == 'm'
    hip = 1.00 if m else 0.935
    crank = (0.15 if m else 0.14, 0.30 if m else 0.28)    # forward, height
    r = 0.17 if m else 0.16
    bar = (0.44 if m else 0.41, 1.12 if m else 1.05, 0.27)  # forward, height, half width
    return hip, crank, r, bar


def anim_pedal(Pz, S, frame, N):
    t = frame / N
    w = 2 * pi * t
    hip, crank, r, bar = pedal_rig(S)
    Pz.reset()
    Pz.hips(dz=hip - S['hip'][1], rx=12, rz=3 * sin(w), ry=1.5 * sin(w))
    Pz.rot('Spine', rx=9)
    Pz.rot('Chest', rx=6, rz=-2 * sin(w))
    Pz.rot('Neck', rx=-14)
    Pz.rot('Head', rx=-10)
    Pz.upd()
    for s in (1, -1):
        Pz.arm_ik(s, P(s * bar[2], bar[0], bar[1]), Vector((0.35 * s, 0.5, -0.8)))
        Pz.hand(s, P(0.1 * s, 1.0, -0.15), Vector((0, 0, -1)))
    for s, ph in ((1, 0.0), (-1, pi)):
        a = w + ph
        pf, pz = crank[0] + r * sin(a), crank[1] + r * cos(a)
        pitch = 12 + 14 * sin(a + 0.6)
        ank = P(s * (S['ankle'][0] + 0.03), pf - 0.035, pz + 0.075)
        Pz.leg_ik(s, ank, Vector((0.15 * s, -1, 0.5)), pitch=pitch)


def anim_car(Pz, S, frame, N, out):
    """ExitCar: ducked under the door frame, left hand on the roof edge, rise to standing. EnterCar is the reverse."""
    t = frame / N if out else 1 - frame / N
    d = 1 - smoothstep(0.0, 0.85, t)                   # 1 = ducked
    Pz.reset()
    Pz.hips(dz=-0.30 * d - 0.008, df=-0.06 * d, rx=26 * d, rz=-10 * d)
    Pz.rot('Spine', rx=14 * d)
    Pz.rot('Chest', rx=14 * d, rz=-6 * d)
    Pz.rot('Neck', rx=10 * d)
    Pz.rot('Head', rx=-6 * d, rz=-10 * d)
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s) + P(0.02 * s * d, (0.08 if s > 0 else -0.04) * d, 0), P(0.2 * s, 1, 0).normalized())
    Pz.upd()
    sh = S['shoulder'][2]
    hold = 1 - smoothstep(0.55, 0.95, t)
    restL = xf(Pz, 'Chest', P(0.21, 0.02, sh - 0.54))
    roof = P(0.32, 0.10, 1.38 if S['sex'] == 'm' else 1.30)
    arm_to(Pz, 1, restL.lerp(roof, hold), P(0.8, -0.2, -0.4))
    if hold > 0.3:
        Pz.hand(1, P(0.2, 0.3, 1.0), P(0, 0, -1).lerp(P(-1, 0, 0), 1 - hold))
    restR = xf(Pz, 'Chest', P(-0.21, 0.02, sh - 0.54))
    knee = Pz.pb['LowerLeg.R'].head + P(-0.02, 0.06, 0.06)
    arm_to(Pz, -1, restR.lerp(knee, d * 0.8), P(-0.7, -0.6, 0.0))


# ---------------------------------------------------------------------------- survivor work loops
def sit_cross(Pz, S, lean=12.0, hunch=0.0, sway=0.0):
    """Cross-legged on the ground (left shin in front). Returns nothing; poses hips, spine and legs."""
    m = S['sex'] == 'm'
    hipz = 0.135 if m else 0.13
    Pz.hips(dz=hipz - S['hip'][1], df=-0.02, rx=-6 + lean * 0.3, rz=sway)
    Pz.rot('Spine', rx=lean * 0.5 + hunch * 0.5)
    Pz.rot('Chest', rx=lean * 0.4 + hunch * 0.8)
    Pz.upd()
    k = S['H'] / 1.70
    for s in (1, -1):
        front = s > 0
        ank = P(-s * 0.13 * k, (0.27 if front else 0.20) * k, (0.075 if front else 0.07) * k)
        foot_to(Pz, s, ank, P(0.85 * s, 0.25, 0.55), fdir=P(-s * 0.85, 0.45, -0.12).normalized(),
                fup=P(s * 0.55, -0.15, 0.8).normalized())


def kneel(Pz, S, lean=20.0, df=0.0):
    """Right knee on the ground, left foot planted ahead (the mechanic's or nurse's kneel)."""
    k = S['H'] / 1.70
    hz = 0.47 * k
    Pz.hips(dz=hz - S['hip'][1], df=df - 0.02, rx=lean * 0.35, rz=-6)
    Pz.rot('Spine', rx=lean * 0.35)
    Pz.rot('Chest', rx=lean * 0.3)
    Pz.upd()
    # left: shin vertical, foot flat ahead
    foot_to(Pz, 1, P(S['ankle'][0] + 0.02, 0.36 * k, S['ankle'][2]), P(0.2, 1, 0.3), pitch=0)
    # right: knee down beside, shin lying back, toes tucked under
    foot_to(Pz, -1, P(-S['ankle'][0] - 0.01, -0.36 * k, 0.11 * k), P(-0.1, 1, -0.2),
            fdir=P(0, 0.35, -0.94).normalized(), fup=P(0, 0.94, 0.35).normalized())


def anim_sitfire(Pz, S, frame, N):
    """Cross-legged by the fire: hands held out to the warmth, now and then rubbed together, small rocking."""
    t = frame / N
    w = 2 * pi * t
    Pz.reset()
    sit_cross(Pz, S, lean=14 + 2 * sin(w), sway=2 * sin(w + 0.5))
    Pz.rot('Neck', rx=-10)
    Pz.rot('Head', rx=-6 + 3 * sin(2 * w), rz=8 * sin(w + 1.2))
    Pz.upd()
    rub = smoothstep(0.42, 0.50, t) * (1 - smoothstep(0.70, 0.78, t))
    for s in (1, -1):
        Ssh = Pz.pb['UpperArm.' + ('L' if s > 0 else 'R')].head
        out = P(0.13 * s, 0.42, Ssh.z - 0.20 + 0.02 * sin(w * 2 + s))
        mid = xf(Pz, 'Chest', P(0.03 * s, 0.30, S['shoulder'][2] - 0.32)) + Vector((0, 0, 0.025 * s * sin(w * 12)))
        wr = out.lerp(mid, rub)
        arm_to(Pz, s, wr, P(0.7 * s, -0.4, -0.6))
        Pz.hand(s, P(0.1 * s, 0.9, 0.4).lerp(P(-0.4 * s, 0.6, 0.6), rub), P(0, 1, -0.2).lerp(P(-s, 0, 0), rub))


def anim_squat(Pz, S, frame, N):
    """Resting on the heels (flat-footed squat), forearms on the knees, hands loose; looks about, scratches his neck."""
    t = frame / N
    w = 2 * pi * t
    k = S['H'] / 1.70
    Pz.reset()
    Pz.hips(dz=0.30 * k - S['hip'][1], df=-0.10 * k, rx=24 + 1.5 * sin(2 * w))
    Pz.rot('Spine', rx=16)
    Pz.rot('Chest', rx=8 + 1.2 * sin(2 * w))
    Pz.rot('Neck', rx=-22)
    Pz.rot('Head', rx=-6 + 2 * sin(2 * w), rz=kseg([0, 20, 40, 70, 90, 120], [0, 25, 25, -20, -20, 0], frame))
    Pz.upd()
    for s in (1, -1):
        ank = P(s * 0.15 * k, 0.03 * k, S['ankle'][2])
        foot_to(Pz, s, ank, P(0.55 * s, 1, 0.1), fdir=P(0.30 * s, 0.95, -0.25).normalized(), fup=P(0, 0.25, 1).normalized())
    Pz.upd()
    scratch = smoothstep(0.75, 0.80, t) * (1 - smoothstep(0.92, 0.97, t))
    for s in (1, -1):
        sd = 'L' if s > 0 else 'R'
        knee = Pz.pb['LowerLeg.' + sd].head
        wr = knee + P(-s * 0.06, 0.16, -0.10 + 0.01 * sin(w * 2 + s))
        if s < 0 and scratch > 0:
            neck = xf(Pz, 'Neck', P(-0.04, -0.02, S['spine_z'][3] + 0.03)) + Vector((0, 0, 0.015 * sin(frame * 1.5)))
            wr = wr.lerp(neck, scratch)
        arm_to(Pz, s, wr, P(0.6 * s, -0.8, 0.2))
        if not (s < 0 and scratch > 0.3):
            Pz.hand(s, P(0.05 * s, 0.4, -1.0), P(-s, 0.2, 0))


def anim_stir(Pz, S, frame, N):
    """Fallback tea stall: stirring a pot at the stove with the right hand, the left steadying its handle."""
    t = frame / N
    w = 2 * pi * t * 2
    Pz.reset()
    Pz.hips(dz=-0.02, rx=6)
    Pz.rot('Spine', rx=6)
    Pz.rot('Chest', rx=4, rz=2 * sin(w))
    Pz.rot('Neck', rx=10)
    Pz.rot('Head', rx=10)
    stand_arms(Pz, S, lower=8.5, elbow=10)
    Pz.upd()
    z = 0.92 * S['H'] / 1.70
    c = P(-0.02, 0.42, z)
    arm_to(Pz, -1, c + P(0.06 * cos(w), 0.05 * sin(w), 0.04), P(-0.7, -0.3, -0.6), P(0.1, 0.4, -1), P(1, 0, 0))
    arm_to(Pz, 1, P(0.20, 0.40, z - 0.02), P(0.7, -0.3, -0.6), P(-0.3, 1, -0.2), P(-1, 0, -0.3))
    for s in (1, -1):
        Pz.leg_ik(s, rest_ankle(S, s), P(0.15 * s, 1, 0).normalized())


def anim_hammer(Pz, S, frame, N):
    """Sumon kneels at a part on the ground: left hand holds it, right hand hammers (two blows per loop)."""
    Pz.reset()
    kneel(Pz, S, lean=34)
    Pz.rot('Neck', rx=10)
    Pz.rot('Head', rx=14)
    Pz.upd()
    k = S['H'] / 1.70
    part = P(0.0, 0.52 * k, 0.10)
    arm_to(Pz, 1, part + P(0.09, -0.02, 0.02), P(0.8, -0.2, -0.4), P(-0.6, 0.6, -0.4), P(-0.2, 0, -1))
    ph = (frame % (N / 2)) / (N / 2)
    # wind up slowly (0 -> 0.7), strike fast (0.7 -> 0.82), rebound
    up = smoothstep(0.0, 0.7, ph) if ph < 0.7 else 1 - smoothstep(0.7, 0.82, ph)
    hi = part + P(-0.12, -0.10, 0.38)
    lo = part + P(-0.05, -0.01, 0.09)
    wr = lo.lerp(hi, up)
    arm_to(Pz, -1, wr, P(-0.8, -0.5, -0.2))
    Pz.hand(-1, P(0.1, 0.5 + 0.4 * up, -0.8 + 1.1 * up).normalized(), P(1, 0, 0))


def anim_radio(Pz, S, frame, N):
    """Imran hunched over the radio in his lap, tuning the dial; midway he lifts it to his ear to listen."""
    t = frame / N
    w = 2 * pi * t
    ear = smoothstep(0.40, 0.50, t) * (1 - smoothstep(0.72, 0.82, t))
    Pz.reset()
    sit_cross(Pz, S, lean=20, hunch=8 * (1 - ear))
    Pz.rot('Neck', rx=14 * (1 - ear) - 4 * ear, rz=6 * ear)
    Pz.rot('Head', rx=12 * (1 - ear), rz=-14 * ear + 3 * sin(w * 3) * (1 - ear), ry=10 * ear)
    Pz.upd()
    sh = S['shoulder'][2]
    radio = xf(Pz, 'Chest', P(0.04, 0.27, sh - 0.40))
    at_ear = xf(Pz, 'Head', P(0.10, 0.03, S['chin_z'] + 0.08))
    rl = radio.lerp(at_ear, ear)
    arm_to(Pz, 1, rl, P(0.8, -0.2, -0.6), P(-0.6, 0.6, 0.2), P(-0.3, 0, 1).lerp(P(-1, 0, 0), ear))
    knob = radio + P(-0.07, 0.03, 0.05)
    rest = xf(Pz, 'Chest', P(-0.16, 0.24, sh - 0.50))
    wr = knob.lerp(rest, ear)
    arm_to(Pz, -1, wr, P(-0.8, -0.3, -0.4))
    twist = 25 * sin(w * 4) * (1 - ear)
    Pz.hand(-1, P(0.3, 0.9, -0.2), Vector((cos(radians(twist)), 0.0, sin(radians(twist)))))


def anim_knead(Pz, S, frame, N):
    """Ayesha on her knees at the dough board: push the dough away with the heels of both hands, fold it back."""
    t = frame / N
    w = 2 * pi * t * 2                        # two strokes per loop
    push = 0.5 - 0.5 * cos(w)
    k = S['H'] / 1.70
    Pz.reset()
    hz = 0.27 * k
    Pz.hips(dz=hz - S['hip'][1], df=-0.06 * k + 0.03 * push, rx=10 + 8 * push)
    Pz.rot('Spine', rx=12 + 6 * push)
    Pz.rot('Chest', rx=12 + 5 * push)
    Pz.rot('Neck', rx=6)
    Pz.rot('Head', rx=10 - 4 * push)
    Pz.upd()
    for s in (1, -1):
        ank = P(s * 0.085 * k, -0.17 * k, 0.065 * k)
        foot_to(Pz, s, ank, P(0.12 * s, 1, -0.2), fdir=P(0.0, -0.98, -0.15).normalized(), fup=P(0, -0.15, -0.98).normalized())
    Pz.upd()
    for s in (1, -1):
        board = P(0.09 * s, (0.40 + 0.12 * push) * k, 0.20 * k + 0.02 * (1 - push))
        arm_to(Pz, s, board, P(0.7 * s, -0.5, -0.2), P(0.1 * s, 0.9, -0.4), P(0, 0.3, -1))


def anim_tend(Pz, S, frame, N):
    """Nusrat kneels by a patient on the ground and works on a dressing (hands circling), looking up now and then."""
    t = frame / N
    w = 2 * pi * t
    look = smoothstep(0.62, 0.70, t) * (1 - smoothstep(0.84, 0.92, t))
    Pz.reset()
    kneel(Pz, S, lean=40 * (1 - 0.3 * look))
    Pz.rot('Neck', rx=10 * (1 - look) - 14 * look)
    Pz.rot('Head', rx=14 * (1 - look) - 10 * look, rz=12 * look)
    Pz.upd()
    k = S['H'] / 1.70
    c = P(-0.02, 0.50 * k, 0.20)
    a = w * 3
    for s in (1, -1):
        r = 0.06 * (1 - 0.6 * look)
        off = P(0.05 * s + r * cos(a + (0 if s > 0 else pi)), 0.0, r * sin(a + (0 if s > 0 else pi)))
        arm_to(Pz, s, c + off, P(0.8 * s, -0.4, -0.3), P(-0.4 * s, 0.7, -0.5), P(-s, 0, -0.3))


def anim_eat(Pz, S, f, N):
    anim_hand_to_mouth(Pz, S, f, N, False)


def anim_drink(Pz, S, f, N):
    anim_hand_to_mouth(Pz, S, f, N, True)


# ---------------------------------------------------------------------------- clip table
MOCAP_DIR = os.path.join(ROOT, 'data', 'mocap_cmu')
# CMU trials (mocap.cs.cmu.edu), retargeted by tools/blender/mocap/retarget.py. Times are seconds into the trial.
# loop=(search from, to, shortest period, longest period); cycle=(start, period) to give the loop by hand.
MOCAP = {
    'Walk': dict(trial='35_01', loop=(0.35, 2.4, 0.95, 1.25), narrow=0.012),
    'Jog': dict(trial='35_17', loop=(0.22, 1.30, 0.62, 0.85), narrow=0.010),
    'Run': dict(trial='102_05', loop=(0.17, 0.90, 0.55, 0.78), narrow=0.008),
    'Sprint': dict(trial='143_01', loop=(0.14, 0.80, 0.50, 0.68), narrow=0.008),
    'WalkBack': dict(trial='143_39', loop=(2.2, 4.2, 0.8, 1.4), narrow=0.010),
    'StrafeL': dict(trial='143_40', loop=(1.5, 3.6, 0.7, 1.4)),
    'StrafeR': dict(trial='143_40', loop=(4.6, 7.0, 0.7, 1.4)),
    'JumpStart': dict(trial='16_01', t0=0.92, t1=1.25, feet_root=True, no_contacts=True),
    'Land': dict(trial='16_01', t0=1.42, t1=1.95, feet_root=True),
    'PickUp': dict(trial='26_09', t0=0.95, t1=3.75, tempo=1.45),
    'Drink': dict(trial='79_38', t0=1.5, t1=8.3, tempo=2.2),
    'Eat': dict(trial='79_15', t0=1.05, t1=4.75, tempo=1.25),
    'Stretch': dict(trial='143_30', t0=0.2, t1=3.05),
    'Talk2': dict(trial='18_08', cycle=(9.7, 3.9), blend=0.3),
    'Talk3': dict(trial='18_08', cycle=(12.0, 2.4), blend=0.35),
    'StirTea': dict(trial='79_13', loop=(2.2, 9.4, 1.6, 3.2), anchor='any'),
}

# name, frames (last frame index), loop, hand-keyed function (also the fallback when a mocap trial is missing)
CLIPS = [
    ('Idle', 120, True, anim_idle),
    ('Walk', 30, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Walk')),
    ('Jog', 22, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Jog')),
    ('Run', 21, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Run')),
    ('Sprint', 18, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Sprint')),
    ('WalkBack', 30, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'WalkBack')),
    ('RunBack', 22, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'RunBack')),
    ('StrafeL', 30, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Walk')),
    ('StrafeR', 30, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Walk')),
    ('Wade', 33, True, lambda Pz, S, f, N: anim_gait(Pz, S, f, N, 'Wade')),
    ('JumpStart', 10, False, anim_jump_start),
    ('Fall', 24, True, anim_fall),
    ('Land', 14, False, anim_land),
    ('LandHard', 36, False, anim_land_hard),
    ('Tired', 60, True, anim_tired),
    ('LookAround', 120, False, anim_lookaround),
    ('WipeSweat', 75, False, anim_wipe),
    ('Stretch', 75, False, anim_stretch),
    ('PickUp', 36, False, anim_pickup),
    ('Eat', 54, False, anim_eat),
    ('Drink', 54, False, anim_drink),
    ('Bandage', 72, False, anim_bandage),
    ('Interact', 21, False, anim_interact),
    ('HitReact', 15, False, anim_hitreact),
    ('Dodge', 18, False, anim_dodge),
    ('Swing', 13, False, anim_swing),
    ('Swing2', 13, False, anim_swing2),
    ('Death', 40, False, anim_death),
    ('Talk', 90, True, anim_talk),
    ('Talk2', 90, True, anim_talk_b),
    ('Talk3', 90, True, anim_talk_b),
    ('Sit', 60, True, anim_sit),
    ('Pedal', 24, True, anim_pedal),
    ('EnterCar', 24, False, lambda Pz, S, f, N: anim_car(Pz, S, f, N, False)),
    ('ExitCar', 24, False, lambda Pz, S, f, N: anim_car(Pz, S, f, N, True)),
    ('SitFire', 120, True, anim_sitfire),
    ('StirTea', 60, True, anim_stir),
    ('Hammer', 40, True, anim_hammer),
    ('Radio', 120, True, anim_radio),
    ('Knead', 60, True, anim_knead),
    ('Squat', 120, True, anim_squat),
    ('Tend', 90, True, anim_tend),
]
CLIP_LOOP = {c[0]: c[2] for c in CLIPS}
# reference speed (m/s, forward / left) of the hand-keyed locomotion; mocap clips report their own
HAND_SPEED = {'Walk': (1.4, 0), 'Jog': (3.0, 0), 'Run': (5.0, 0), 'Sprint': (7.5, 0), 'WalkBack': (-1.3, 0),
              'RunBack': (-3.0, 0), 'StrafeL': (1.4, 0), 'StrafeR': (1.4, 0), 'Wade': (1.6, 0)}


def clip_loops(name):
    return CLIP_LOOP.get(name, False)


def set_linear(act):
    try:
        for layer in act.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = 'LINEAR'
    except Exception as e:
        print('set_linear:', e)


def _mocap_ok(spec):
    s = spec['trial'].split('_')[0]
    return (os.path.exists(os.path.join(MOCAP_DIR, s + '.asf')) and
            os.path.exists(os.path.join(MOCAP_DIR, spec['trial'] + '.amc')))


def bake_clips(rig, S, clips, use_mocap=True):
    """Key every clip into its own action (NLA track, muted). Returns (actions, info per clip)."""
    Pz = Poser(rig, S)
    rig.animation_data_create()
    acts, infos = {}, {}
    rt = None
    for name, N, loop, fn in clips:
        spec = MOCAP.get(name) if use_mocap else None
        if spec is not None and not _mocap_ok(spec):
            print('mocap missing for', name, '- hand-keyed')
            spec = None
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        Pz.prevq = {}
        if spec is not None:
            if rt is None:
                mdir = os.path.join(HERE, 'mocap')
                if mdir not in sys.path:
                    sys.path.insert(0, mdir)
                import retarget
                rt = retarget.Retarget(Pz, S, MOCAP_DIR)
            import retarget
            def key(k):
                Pz.upd()
                Pz.key(k)
            info = retarget.bake_mocap(Pz, S, rt, spec, key)
            vel = info['vel']
            infos[name] = dict(source='mocap', trial=info['trial'], frames=info['N'], loop=loop,
                               start=round(info['start'], 3), period=round(info['period'], 3),
                               speed=(round(float(vel[1]), 3), round(float(vel[0]), 3)), dz=round(info['dz'], 3))
        else:
            for f in range(N + 1):
                fn(Pz, S, (f % N) if loop else f, N)
                Pz.upd()
                Pz.key(f)
            sp = HAND_SPEED.get(name)
            infos[name] = dict(source='hand', frames=N, loop=loop, speed=sp)
        set_linear(act)
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, act)
        st.name = name
        tr.mute = True
        rig.animation_data.action = None
        acts[name] = act
    Pz.reset()
    return acts, infos
