"""Spidops, built from code in Blender (bpy), traced from its official art (front view: standing, the
right arm raised, a web strung between its hands and a foot).

Writes spidops.blend, and with --glb also spidops.glb (glTF, +Y up, facing +Z) with three animations:
Idle, Attack and Faint. The battle scene scales and centres any model itself.

    python3 tools/blender/spidops.py [--glb] [output folder]      (needs the `bpy` module, Blender 4.2+)

Positions are the art's pixel coordinates (P(): 400 px = 1 m), so an orthographic front render lines up
with the art pixel for pixel. The app ships the GLB as public/assets/models3d/regular/918.glb.
"""
import math
import os
import sys

import bpy  # first: it sets up bmesh and mathutils
import bmesh
from mathutils import Euler, Matrix, Vector

ARGS = [a for a in sys.argv[1:] if not a.endswith('.py')]
GLB = '--glb' in ARGS
OUT = os.path.abspath(next((a for a in ARGS if not a.startswith('--')), '.'))
FPS = 24

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


# ---- materials -------------------------------------------------------------------------------

def material(name, hex_colour, roughness=0.55, emission=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    rgb = tuple(int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5))
    lin = tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)
    bsdf.inputs['Base Color'].default_value = (*lin, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*lin, 1)
        bsdf.inputs['Emission Strength'].default_value = emission
    m.diffuse_color = (*lin, 1)
    return m


# Sampled from the art (its lit side; the renderer adds the shading).
GREEN = material('Green', '#6B8738')
GREEN_D = material('GreenDark', '#4C6526')
KHAKI = material('Khaki', '#A88C4E')
KHAKI_D = material('KhakiDark', '#836A3A')
BELLY = material('Belly', '#A89A98', 0.7)
SEAM = material('Seam', '#6E6062', 0.7)
BLACK = material('Black', '#23262B', 0.35)
EYE = material('EyeWhite', '#E8DEDF', 0.4)
SOCKET = material('Socket', '#0A1219', 0.9)  # the eye sockets: dark navy, matte
LINE = material('Line', '#0E0F12', 1.0)  # drawn black lines on the face
WEB = material('Web', '#F4F3F1', 0.45)
INK = material('Ink', '#1C1E1A', 1.0)
INK_WEB = material('InkWeb', '#8E8E8C', 1.0)
WEB_EDGE = material('WebEdge', '#8E8E8C', 1.0)  # the web's drawn edges (opaque, unlike the ink hulls)
for ink in (INK, INK_WEB):
    ink.use_backface_culling = True  # (exported single-sided: only the far side of the hull shows)


# ---- mesh helpers ----------------------------------------------------------------------------

OUTLINE_T = 0.0036  # the black line around every shape, like the art's ink (an inverted hull)


class Part:
    """Collects shapes (each with one material, and an ink outline) into one mesh object."""

    def __init__(self, name, parent=None, origin=(0, 0, 0)):
        self.name, self.parent, self.origin = name, parent, Vector(origin)
        self.bm = bmesh.new()
        self.mats = []

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _merge(self, tmp, slot, smooth=True):
        for f in tmp.faces:
            f.material_index = slot
            f.smooth = smooth
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def _add(self, build, matrix, mat, outline=OUTLINE_T, shape=None, smooth=True, recalc=True):
        tmp = bmesh.new()
        build(tmp)
        if shape:
            for v in tmp.verts:
                v.co = shape(v.co)
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(-self.origin) @ matrix, verts=tmp.verts)
        if recalc:
            bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if outline:
            # The outline: the same shape pushed out along its normals, turned inside out, seen only
            # from behind (single-sided), so it shows as a line around the silhouette.
            hull = tmp.copy()
            hull.normal_update()
            for v in hull.verts:
                v.co += v.normal * outline
            bmesh.ops.reverse_faces(hull, faces=hull.faces)
            self._merge(hull, self._slot(INK_WEB if mat is WEB else INK))
        self._merge(tmp, self._slot(mat), smooth)

    def ellipsoid(self, centre, scale, mat, rot=(0, 0, 0), segs=40, outline=OUTLINE_T):
        m = Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
        self._add(lambda b: bmesh.ops.create_uvsphere(b, u_segments=segs, v_segments=segs // 2, radius=1), m, mat, outline)

    def rbox(self, centre, half, mat, rot=(0, 0, 0), p=2.6, ridge=0.0, slant=0.0, taper=0.0, cut_x=None, pinch=(), segs=48, outline=OUTLINE_T):
        """A rounded box (superellipsoid); `ridge` adds a vertical crease down the front (-Y) face,
        `slant` lowers the top toward the front, like a visor; `taper` makes it wider at the top than at the
        bottom; `cut_x` slices both sides (+-X) flat; `pinch` [(z, depth)] narrows it at those heights."""
        def shape(v):
            n = (abs(v.x) ** p + abs(v.y) ** p + abs(v.z) ** p) ** (1 / p)
            w = v / n
            if ridge and w.y < 0:
                w.y -= ridge * -w.y * max(0.0, 1 - abs(w.x) * 1.6)
            if slant and w.z > 0:
                w.z *= 1 - slant * max(0.0, 0.25 - w.y) / 1.25
            if taper:
                w.x *= 1 + taper * w.z
                w.y *= 1 + taper * w.z
            if cut_x is not None:
                w.x = max(-cut_x, min(w.x, cut_x))
            if pinch:
                k = 1 - pinch_at(w.z, pinch)
                w.x *= k
                w.y *= k
            return w
        m = Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*half, 1))
        self._add(lambda b: bmesh.ops.create_uvsphere(b, u_segments=segs, v_segments=segs // 2, radius=1), m, mat, outline, shape)

    def tube(self, p0, p1, r0, r1, mat, segs=20, outline=OUTLINE_T):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        m = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        self._add(lambda b: bmesh.ops.create_cone(b, cap_ends=True, segments=segs, radius1=r0, radius2=r1, depth=d.length), m, mat, outline)

    def slab(self, front, back, mat, outline=OUTLINE_T):
        """A flat shape: `front` and `back` are matching outlines (world points)."""
        def build(b):
            f = [b.verts.new(Vector(q)) for q in front]
            k = [b.verts.new(Vector(q)) for q in back]
            b.faces.new(f)
            b.faces.new(list(reversed(k)))
            n = len(f)
            for i in range(n):
                b.faces.new((f[i], k[i], k[(i + 1) % n], f[(i + 1) % n]))
        self._add(build, Matrix.Identity(4), mat, outline, smooth=False)  # flat shapes shade flat

    def face(self, poly, mat):
        """A single flat face (no thickness, seen from both sides), turned toward the viewer (-Y)."""
        def build(b):
            vs = [b.verts.new(Vector(q)) for q in poly]
            f = b.faces.new(vs)
            f.normal_update()
            if f.normal.y > 0:
                f.normal_flip()
        self._add(build, Matrix.Identity(4), mat, 0.0, smooth=False, recalc=False)

    def build(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for mat in self.mats:
            me.materials.append(mat)
        ob = bpy.data.objects.new(self.name, me)
        scene.collection.objects.link(ob)
        ob.location = self.origin
        if self.parent:
            ob.parent = self.parent
            ob.location = self.origin - self.parent.matrix_world.translation
        return ob


def pinch_at(z, pinch):
    """How much a shape is narrowed at height z (-1..1) by pinches [(height, depth)]."""
    return sum(d * math.exp(-((z - h) / 0.09) ** 2) for h, d in pinch)


def clip(poly, a, b, c):
    """The part of a polygon [(x, z)] where a*x + b*z <= c."""
    out = []
    for i, p in enumerate(poly):
        q = poly[(i + 1) % len(poly)]
        dp, dq = a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c
        if dp <= 0:
            out.append(p)
        if (dp < 0) != (dq < 0) and dp != dq:
            t = dp / (dp - dq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def ellipse(cx, cz, ax, az, n=36):
    return [(cx + ax * math.cos(2 * math.pi * i / n), cz + az * math.sin(2 * math.pi * i / n)) for i in range(n)]


def empty(name, location, parent=None):
    ob = bpy.data.objects.new(name, None)
    scene.collection.objects.link(ob)
    ob.empty_display_size = 0.15
    ob.location = location
    if parent:
        ob.parent = parent
        ob.location = Vector(location) - parent.matrix_world.translation
    bpy.context.view_layer.update()
    return ob


# ---- the model (Blender: Z up, front is -Y) --------------------------------------------------

GROUND_PY = 386  # the lowest foot in the art


def P(px, py, depth=0.0):
    """A point of the art (x right, y down, 400 px = 1 m), at a depth (- is toward the viewer)."""
    return Vector(((px - 200) / 400, depth, (GROUND_PY - py) / 400))


def capsule(part, a, b, r, mat, r1=None, segs=20, outline=OUTLINE_T):
    r1 = r if r1 is None else r1
    part.tube(a, b, r, r1, mat, segs=segs, outline=outline)
    part.ellipsoid(a, (r, r, r), mat, segs=segs, outline=outline)
    part.ellipsoid(b, (r1, r1, r1), mat, segs=segs, outline=outline)


def bands(part, a, b, r, mat, at=(0.12, 0.88)):
    """Thin darker rings around a tube (the segment lines on the green limbs)."""
    d = (b - a).normalized()
    for t in at:
        c = a + (b - a) * t
        part.tube(c - d * 0.003, c + d * 0.003, r * 1.03, r * 1.03, mat, outline=0.0015)


root = empty('Spidops', (0, 0, 0))
WAIST = P(195, 240)
body_pivot = empty('BodyPivot', WAIST, root)

# -- body: chest, belly, joints --
body = Part('Body', body_pivot, WAIST)
# Green chest: a rounded box, broad at the shoulders, with a darker rim at the bottom.
body.rbox(P(190, 198, 0.0), (0.108, 0.092, 0.1), GREEN, p=2.4)
body.rbox(P(191, 170, 0.0), (0.112, 0.088, 0.05), GREEN, p=2.4)
body.rbox(P(191, 238, 0.0), (0.095, 0.08, 0.026), GREEN_D, p=3)
# Khaki collar under the head, shoulder balls and hip balls.
body.ellipsoid(P(212, 160, -0.01), (0.055, 0.05, 0.025), KHAKI)
body.ellipsoid(P(150, 180, 0.0), (0.05, 0.05, 0.05), KHAKI)
body.ellipsoid(P(244, 172, 0.0), (0.032, 0.032, 0.032), KHAKI)
body.ellipsoid(P(140, 226, -0.01), (0.034, 0.034, 0.034), KHAKI)
body.ellipsoid(P(236, 214, -0.01), (0.026, 0.026, 0.026), KHAKI)
# The pale belly: grub-like, as wide as the chest's rim at the top and narrowing down, ringed by seams.
# The pale belly: a grub of four segments, wider at the top (tucked under the chest's rim), round at the
# bottom, pinched a little at each seam.
BELLY_C, BH, BP, BT = P(179, 272, 0.0), (0.08, 0.064, 0.075), 2.6, 0.16
SEAMS = (0.53, 0.1, -0.37)
BPINCH = [(z, 0.035) for z in SEAMS]
body.rbox(BELLY_C, BH, BELLY, p=BP, taper=BT, pinch=BPINCH, segs=64)
# The seams, dipping a little at the front (the art looks at it from slightly above).
for zf in SEAMS:
    k = (1 - abs(zf) ** BP) ** (1 / BP) * (1 + BT * zf) * (1 - pinch_at(zf, BPINCH)) * 1.012
    ring = []
    for i in range(49):
        t = 2 * math.pi * i / 48
        c, sn = math.cos(t), math.sin(t)
        e = (abs(c) ** BP + abs(sn) ** BP) ** (-1 / BP)
        x, y = c * e * BH[0] * k, sn * e * BH[1] * k
        ring.append(BELLY_C + Vector((x, y, zf * BH[2] + 0.15 * min(0.0, y))))
    for p0, p1 in zip(ring, ring[1:]):
        body.tube(p0, p1, 0.0034, 0.0034, SEAM, segs=6, outline=0)
body.build()

# -- head: a rounded helmet, khaki at the back, the green face plate turned to the viewer's right --
NECK = P(208, 160, 0.0)
head_pivot = empty('Head', NECK, body_pivot)
HEAD_C = P(199, 126, 0.0)
head = Part('HeadMesh', head_pivot, NECK)
R = (0.11, 0.105, 0.086)
FACE_YAW = math.radians(26)
SLANT = 0.45  # how far the top of the head drops toward the face
MASK_CUT = 0.76  # the mask's half-width, as a share of the helmet's
PLATE_X = 0.0  # how far right the green plate sits


def hp(x, y, z):
    """A point on the head, in its own frame (front -Y), turned like the art."""
    v = Matrix.Rotation(FACE_YAW, 3, 'Z') @ Vector((x, y, z))
    return HEAD_C + v


def hrot(rx=0.0, ry=0.0, rz=0.0):
    return (rx, ry, rz + FACE_YAW)


head.rbox(HEAD_C, R, KHAKI, rot=hrot(), p=2.4, slant=SLANT)
# The green face mask: the front of the helmet, slightly proud of the khaki, cut straight down both
# sides so the khaki shows the same on the left and the right; its forehead slopes down to the face.
head.rbox(hp(PLATE_X, -0.036, 0.003), (R[0] * 0.84, R[1] * 0.78, R[2] * 1.01), GREEN, rot=hrot(), p=3.2, ridge=0.05, slant=SLANT, cut_x=MASK_CUT)
# Two round black bolts in khaki rims on each side: one on the side, one further round toward the face.
for side in (-1, 1):
    for phi, z in ((0.0, 0.003), (31.0, -0.01)):
        f = math.radians(phi)
        d = Vector((side * math.cos(f), -math.sin(f), 0.0))
        k = (abs(d.x / R[0]) ** 2.4 + abs(d.y / R[1]) ** 2.4) ** (-1 / 2.4)  # onto the helmet's surface
        c = hp(d.x * k, d.y * k, z)
        n = (Matrix.Rotation(FACE_YAW, 3, 'Z') @ d).normalized()
        r = 0.022 if phi == 0 else 0.026
        head.tube(c - n * 0.006, c + n * 0.007, r, r, KHAKI_D, segs=20)
        head.tube(c + n * 0.003, c + n * 0.01, r * 0.8, r * 0.8, BLACK, segs=20)
# The eyes, as in the close-up: two big navy oval sockets with thick black rims, nearly touching; in each,
# a white lens pointed at both ends - high at the outer end, low at the inner one, thickest a little
# toward the outer end - under a thick black lid line, with a thin black line along its bottom.
def face_slab(poly, y_front, depth, mat, outline=0.0):
    head.slab([hp(x, y_front, z) for x, z in poly], [hp(x, y_front + depth, z) for x, z in poly], mat, outline)


EYE_Z = -0.0225
for side in (-1, 1):
    cx = side * 0.03
    face_slab(ellipse(cx, EYE_Z, 0.028, 0.037), -0.1325, 0.026, SOCKET, OUTLINE_T)
    ts = [i / 20 for i in range(21)]
    xs = [cx + side * (0.022 - 0.043 * t) for t in ts]  # from the outer point to the inner one
    line = [(1 - t) * (EYE_Z + 0.002) + t * (EYE_Z - 0.0095) for t in ts]
    top = [z - 0.004 * 4 * t * (1 - t) for z, t in zip(line, ts)]  # the lid curves over the eye
    bottom = [z - 0.02 * math.sin(math.pi * t ** 0.8) ** 0.55 for z, t in zip(line, ts)]  # a full crescent
    face_slab(list(zip(xs, top)) + list(zip(reversed(xs), reversed(bottom)))[1:-1], -0.134, 0.003, EYE)
    lid = [z + 0.0036 * math.sin(math.pi * min(1.0, t * 1.1)) ** 0.4 for z, t in zip(top, ts)]  # thick, tapering at the ends
    face_slab(list(zip(xs, lid)) + list(zip(reversed(xs), reversed(top)))[1:-1], -0.1345, 0.002, LINE)
    under = [z - 0.0016 * math.sin(math.pi * t) ** 0.5 for z, t in zip(bottom, ts)]
    face_slab(list(zip(xs, bottom)) + list(zip(reversed(xs), reversed(under)))[1:-1], -0.1345, 0.002, LINE)

# The beard: a flat green bell under the eyes, its outer lobes flaring and curling out, two short
# tentacles in the middle.
half = [(0.0, -0.044), (0.03, -0.046), (0.045, -0.054), (0.055, -0.067), (0.064, -0.084), (0.075, -0.099),
        (0.085, -0.107), (0.081, -0.116), (0.066, -0.114), (0.054, -0.105), (0.044, -0.116), (0.03, -0.114),
        (0.021, -0.107), (0.018, -0.131), (0.008, -0.134), (0.004, -0.11)]
half = [(x * 1.0, z) for x, z in half]
beard = half + [(-x, z) for x, z in reversed(half[1:])]
beard = [q for i, q in enumerate(beard) if i == 0 or q != beard[i - 1]]


def chaikin(poly, rounds=3):
    """Round off a polygon's corners (the art's beard is all soft curves)."""
    for _ in range(rounds):
        out = []
        for i, p in enumerate(poly):
            q = poly[(i + 1) % len(poly)]
            out += [(0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]), (0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1])]
        poly = out
    return poly


beard = chaikin(beard)
face_slab(beard, -0.122, 0.008, GREEN, OUTLINE_T)
for x0, x1 in ((-0.024, -0.036), (0.024, 0.036)):  # the beard's inked folds
    face_slab([(x0 - 0.0012, -0.068), (x0 + 0.0012, -0.068), (x1 + 0.0012, -0.104), (x1 - 0.0012, -0.104)], -0.1226, 0.001, INK)
head.build()


# -- limbs: khaki upper segments with darker joints, green lower segments with rings --
def limb(name, parent, pts, depths, khaki_r=0.022, green_r=0.034, green=True, double=False, point=False):
    """pts: art points from the body out: shoulder, (more khaki joints...), the green segment's start and its tip.
    `double`: the first khaki segment is two bars side by side; `point`: the green segment ends in a point."""
    ps = [P(x, y, d) for (x, y), d in zip(pts, depths)]
    pivot = empty(name, ps[0], parent)
    part = Part(name + 'Mesh', pivot, ps[0])
    khaki = ps[:-1] if green else ps
    for i, (a, b) in enumerate(zip(khaki, khaki[1:])):
        if double and i == 0:
            side = (b - a).cross(Vector((0, 1, 0))).normalized() * khaki_r * 0.75
            for off in (side, -side):
                capsule(part, a + off, b + off, khaki_r * 0.65, KHAKI)
        else:
            capsule(part, a, b, khaki_r, KHAKI)
    for j in khaki[1:]:
        part.ellipsoid(j, (khaki_r * 1.35,) * 3, KHAKI_D, segs=16)
    if green:
        a, b = ps[-2], ps[-1]
        if point:
            tip = a + (b - a) * 0.86
            capsule(part, a, tip, green_r, GREEN, green_r * 0.95)
            part.ellipsoid(a, (green_r,) * 3, GREEN)
            part.tube(tip, b, green_r * 0.95, green_r * 0.12, GREEN, segs=20)
        else:
            capsule(part, a, b, green_r, GREEN, green_r * 0.95)
        bands(part, a, b, green_r, GREEN_D)
    part.build()
    return pivot, ps[-1]


WEB_D = -0.17  # the web is strung in front of the body
arm_l, HAND_L = limb('ArmL', root, ((150, 186), (52, 208), (84, 270)), (0.0, -0.04, WEB_D), khaki_r=0.03, green_r=0.036, double=True)
arm_r, HAND_R = limb('ArmR', root, ((244, 172), (346, 158), (408, 78)), (0.0, -0.06, WEB_D), khaki_r=0.026, green_r=0.035)
leg_l1, _ = limb('LegL1', root, ((140, 228), (100, 290), (78, 382)), (-0.01, WEB_D, -0.02))
leg_l2, _ = limb('LegL2', root, ((136, 236), (88, 286), (58, 372)), (0.02, 0.03, 0.05))
leg_c = empty('LegC', P(172, 300), root)
leg_r1, _ = limb('LegR1', root, ((236, 214), (284, 284), (304, 368)), (-0.01, -0.02, -0.03))
leg_r2, FOOT_R = limb('LegR2', root, ((246, 190), (332, 242), (446, 326)), (0.04, -0.02, WEB_D), green_r=0.032, point=True)
arms = [arm_l, arm_r]
# The centre leg: a short khaki cone under the belly, flaring to a flat foot and leaning left.
foot = Part('FootC', leg_c, P(172, 300))
foot.tube(P(173, 298, 0.0), P(160, 333, -0.01), 0.036, 0.055, KHAKI, segs=28)
foot.ellipsoid(P(160, 333, -0.01), (0.055, 0.055, 0.006), KHAKI_D, segs=28)
foot.build()

# -- the web: flat white strands between the hands and the far right foot --
web = Part('Web', root)
A, B = HAND_L, HAND_R
C, D = P(100, 290, WEB_D), FOOT_R


def on(p, q, px):
    """The point of the strand p-q at the art's x = px."""
    t = ((px - 200) / 400 - p.x) / (q.x - p.x)
    return p + (q - p) * t


E, H = on(A, B, 298), on(A, B, 150)
F, G, I, J = on(C, D, 222), on(C, D, 398), on(C, D, 212), on(C, D, 128)
# Flat ribbons, strung just in front of the hands so they show across the limb tips, as in the art.
LIFT = Vector((0, -0.04, 0))
A, B, C, D, E, F, G, H, I, J = (k + LIFT for k in (A, B, C, D, E, F, G, H, I, J))
# The web is drawn as single faces with no thickness, each strand a hair in front of the one before:
# faces overlapping in one plane where strands meet shadow each other and render black.
BACK = Vector((0, 0.0025, 0))
STEP = Vector((0, -0.0004, 0))


def ribbon(p, q, k, w=0.0062):
    p, q = p + STEP * k, q + STEP * k
    d = q - p
    n = Vector((-d.z, 0, d.x)).normalized() * w
    web.face([p + n, q + n, q - n, p - n], WEB)
    # The grey edge lines just behind, stopping short of the ends so they never pile up where strands meet.
    e = d.normalized() * 0.012
    for side in (1, -1):
        a0, a1 = p + e + n * side + BACK + STEP * k, q - e + n * side + BACK + STEP * k
        web.face([a0 + n * side * 0.2, a1 + n * side * 0.2, a1 - n * side * 0.05, a0 - n * side * 0.05], WEB_EDGE)


def fillet(c, p, q, size, k):
    """Webbing filling the corner at c between the strands toward p and q, with a curved (concave) edge."""
    u, v = (p - c).normalized() * size, (q - c).normalized() * size
    m = (u + v) * 0.18
    curve = [c + u * (1 - t) ** 2 + m * 2 * t * (1 - t) + v * t ** 2 for t in (i / 12 for i in range(13))]  # bows in toward c
    web.face([pt + BACK * 0.4 + STEP * (k * 0.25) for pt in [c + (u + v) * 0.12] + curve], WEB)


for k, (p0, p1) in enumerate(((A, B), (C, D), (E, F), (E, G), (H, I), (H, J), (A, C))):
    ribbon(p0, p1, k)
for k, (c, p, q, size) in enumerate(((E, F, G, 0.06), (E, A, F, 0.03), (E, B, G, 0.03), (G, E, D, 0.06), (F, E, C, 0.035),
                      (H, I, J, 0.045), (H, A, J, 0.03), (I, H, C, 0.03), (J, H, C, 0.03), (A, B, C, 0.045), (C, A, D, 0.045))):
    fillet(c, p, q, size, k)
web.build()


# ---- animations (one NLA track per clip; the glTF export merges tracks by name) --------------

def clip(name, frames, keys):
    """keys: {object: [(frame, {'location': (...), 'rotation_euler': (...)}), ...]}"""
    for ob, poses in keys.items():
        rest = {'location': ob.location.copy(), 'rotation_euler': ob.rotation_euler.copy()}
        ob.animation_data_create()
        action = bpy.data.actions.new(f'{name}_{ob.name}')
        ob.animation_data.action = action
        for frame, pose in poses:
            for prop, value in pose.items():
                base = rest[prop]
                setattr(ob, prop, Vector(base) + Vector(value) if prop == 'location' else Euler(Vector(base[:]) + Vector(value)))
                ob.keyframe_insert(prop, frame=frame)
        for prop, value in rest.items():
            setattr(ob, prop, value)
        track = ob.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, action)
        ob.animation_data.action = None


idle = {body_pivot: [(f, {'location': (0, 0, 0.004 * math.sin(f / 48 * 2 * math.pi))}) for f in (1, 13, 25, 37, 49)],
        head_pivot: [(f, {'rotation_euler': (0, 0, 0.05 * math.sin(f / 48 * 2 * math.pi))}) for f in (1, 13, 25, 37, 49)]}
clip('Idle', 48, idle)

clip('Attack', 30, {
    root: [(1, {'location': (0, 0, 0)}), (8, {'location': (0, 0.1, 0)}), (14, {'location': (0, -0.4, 0.06)}), (30, {'location': (0, 0, 0)})],
    head_pivot: [(1, {'rotation_euler': (0, 0, 0)}), (10, {'rotation_euler': (0.2, 0, -0.5)}), (18, {'rotation_euler': (0, 0, -0.55)}), (30, {'rotation_euler': (0, 0, 0)})],
})

clip('Faint', 36, {
    root: [(1, {'location': (0, 0, 0), 'rotation_euler': (0, 0, 0)}), (12, {'location': (0, 0, 0.06), 'rotation_euler': (0.15, 0, 0)}),
           (30, {'location': (0, 0.25, -0.02), 'rotation_euler': (-1.35, 0, 0)}), (36, {'location': (0, 0.27, -0.03), 'rotation_euler': (-1.42, 0, 0)})],
    head_pivot: [(1, {'rotation_euler': (0, 0, 0)}), (36, {'rotation_euler': (-0.4, 0, 0)})],
})

scene.frame_start, scene.frame_end = 1, 48


# ---- save -------------------------------------------------------------------------------------

os.makedirs(OUT, exist_ok=True)
if GLB:
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, 'spidops.glb'), export_format='GLB', export_yup=True, export_apply=True,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=True,
    )
    print('wrote', os.path.join(OUT, 'spidops.glb'), os.path.getsize(os.path.join(OUT, 'spidops.glb')), 'bytes')
# In Blender, play Idle; Attack and Faint stay as muted NLA tracks (unmute one to see it).
for ob in scene.objects:
    for track in (ob.animation_data.nla_tracks if ob.animation_data else []):
        track.mute = track.name != 'Idle'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'spidops.blend'))
print('wrote', os.path.join(OUT, 'spidops.blend'))
