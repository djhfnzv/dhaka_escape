"""_meshkit.py: a small mesh-building kit for the vehicle scripts (make_rickshaw.py, make_bus.py).

Part(name) collects faces in one bmesh, each face with a colour (sRGB) and a smooth flag; finish() turns it into a mesh
object with a corner colour attribute 'Col' and one plain material (the game reads COLOR_0). Shapes: face, box, tube,
poly (a bent tube), disc, cone, surface (a parametric grid coloured per face), panel (a flat picture).
Part(name, three=True) takes every point in three.js axes (+x forward, y up, z to the right) and stores it in Blender's
(x, -z, y); glTF export with +Y up turns it back.
"""
import bpy, bmesh, math
from mathutils import Vector


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


class Part:
    """One mesh being built: faces carry a palette index (face int layer), smooth flag per face."""
    def __init__(self, name, three=False):
        self.name, self.bm, self.pal, self.three = name, bmesh.new(), [], three
        self.ci = self.bm.faces.layers.int.new('ci')

    def P(self, p):
        return to_blender(p) if self.three else Vector(p)

    def colour(self, faces, rgb, smooth=False):
        if rgb not in self.pal:
            self.pal.append(rgb)
        k = self.pal.index(rgb)
        for f in faces:
            f[self.ci] = k
            f.smooth = smooth

    def face(self, pts, rgb, smooth=False):
        vs = [self.bm.verts.new(self.P(p)) for p in pts]  # every shape ends here: the one place axes are converted
        f = self.bm.faces.new(vs)
        self.colour([f], rgb, smooth)
        return f

    def box(self, lo, hi, rgb, skip=()):
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        P = lambda x, y, z: (x, y, z)
        quads = {
            'px': [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], 'nx': [P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)],
            'py': [P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], 'ny': [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)],
            'pz': [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], 'nz': [P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0)],
        }
        return [self.face(q, rgb) for k, q in quads.items() if k not in skip]

    def tube(self, p0, p1, r, rgb, seg=6, caps=True):
        p0, p1 = Vector(p0), Vector(p1)
        d = (p1 - p0).normalized()
        a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(a).normalized(); v = d.cross(u).normalized()
        ring = lambda c: [c + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        A, B = ring(p0), ring(p1)
        for k in range(seg):
            k2 = (k + 1) % seg
            self.face([A[k], A[k2], B[k2], B[k]], rgb, smooth=True)
        if caps:
            self.face(list(reversed(A)), rgb); self.face(B, rgb)

    def poly(self, pts, r, rgb, seg=6):
        for a, b in zip(pts, pts[1:]):
            self.tube(a, b, r, rgb, seg, caps=False)

    def disc(self, c, axis, r, rgb, seg=16, thick=0.0):
        c, n = Vector(c), Vector(axis).normalized()
        a = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
        u = n.cross(a).normalized(); v = n.cross(u).normalized()
        pts = [c + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        if thick:
            off = n * thick / 2
            self.face([p + off for p in pts], rgb); self.face([p - off for p in reversed(pts)], rgb)
            for k in range(seg):
                k2 = (k + 1) % seg
                self.face([pts[k] - off, pts[k2] - off, pts[k2] + off, pts[k] + off], rgb, smooth=True)
        else:
            self.face(pts, rgb); self.face(list(reversed(pts)), rgb)

    def cone(self, tip, base, r, rgb, seg=6):
        tip, base = Vector(tip), Vector(base)
        d = (tip - base).normalized(); a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(a).normalized(); v = d.cross(u).normalized()
        ring = [base + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)]
        for k in range(seg):
            self.face([ring[k], ring[(k + 1) % seg], tip], rgb, smooth=True)
        self.face(list(reversed(ring)), rgb)

    def surface(self, F, nu, nv, colfn, smooth=True, flip=False):
        """F(s, t) -> (x, y, z) over s, t in [0, 1]; colfn(s, t) -> rgb at the face centre."""
        G = [[Vector(F(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv):
                q = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]]
                if flip:
                    q.reverse()
                self.face(q, colfn((i + 0.5) / nu, (j + 0.5) / nv), smooth)

    def panel(self, origin, du, dv, nu, nv, colfn):
        """A flat picture: origin + s du + t dv, coloured per face by colfn(s, t)."""
        o, du, dv = Vector(origin), Vector(du), Vector(dv)
        self.surface(lambda s, t: o + du * s + dv * t, nu, nv, colfn, smooth=False)

    def finish(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        ci = [p for p in me.attributes['ci'].data]
        ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        for p, c in zip(me.polygons, ci):
            rgb = self.pal[c.value]
            for li in p.loop_indices:
                ca.data[li].color_srgb = (rgb[0], rgb[1], rgb[2], 1.0)
        me.color_attributes.active_color = ca
        me.attributes.remove(me.attributes['ci'])
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.new(self.name + 'Mat'); me.materials.append(m)
        self.bm.free()
        return ob


