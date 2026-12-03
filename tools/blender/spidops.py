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
BELLY = material('Belly', '#CDBDBF', 0.6)
SEAM = material('Seam', '#7E6E74', 0.6)
BLACK = material('Black', '#23262B', 0.35)
EYE = material('EyeWhite', '#ECE6E6', 0.3)
IRIS = material('Iris', '#8C8288', 0.4)
WEB = material('Web', '#F4F3F1', 0.45)
INK = material('Ink', '#1C1E1A', 1.0)
INK_WEB = material('InkWeb', '#8E8E8C', 1.0)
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

    def _merge(self, tmp, slot):
        for f in tmp.faces:
            f.material_index = slot
            f.smooth = True
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def _add(self, build, matrix, mat, outline=OUTLINE_T, shape=None):
        tmp = bmesh.new()
        build(tmp)
        if shape:
            for v in tmp.verts:
                v.co = shape(v.co)
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(-self.origin) @ matrix, verts=tmp.verts)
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
        self._merge(tmp, self._slot(mat))

    def ellipsoid(self, centre, scale, mat, rot=(0, 0, 0), segs=40, outline=OUTLINE_T):
        m = Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
        self._add(lambda b: bmesh.ops.create_uvsphere(b, u_segments=segs, v_segments=segs // 2, radius=1), m, mat, outline)

    def rbox(self, centre, half, mat, rot=(0, 0, 0), p=2.6, ridge=0.0, slant=0.0, segs=48, outline=OUTLINE_T):
        """A rounded box (superellipsoid); `ridge` adds a vertical crease down the front (-Y) face,
        `slant` lowers the top toward the front, like a visor."""
        def shape(v):
            n = (abs(v.x) ** p + abs(v.y) ** p + abs(v.z) ** p) ** (1 / p)
            w = v / n
            if ridge and w.y < 0:
                w.y -= ridge * -w.y * max(0.0, 1 - abs(w.x) * 1.6)
            if slant and w.z > 0:
                w.z *= 1 - slant * max(0.0, 0.25 - w.y) / 1.25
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
        self._add(build, Matrix.Identity(4), mat, outline)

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
body.rbox(P(196, 198, 0.0), (0.118, 0.096, 0.102), GREEN, p=2.25)
body.rbox(P(198, 168, 0.0), (0.108, 0.088, 0.05), GREEN, p=2.25)
body.rbox(P(199, 236, 0.0), (0.084, 0.076, 0.024), GREEN_D, p=3)
# Khaki collar under the head, shoulder balls and hip balls.
body.ellipsoid(P(212, 160, -0.01), (0.055, 0.05, 0.025), KHAKI)
body.ellipsoid(P(150, 180, 0.0), (0.05, 0.05, 0.05), KHAKI)
body.ellipsoid(P(244, 172, 0.0), (0.032, 0.032, 0.032), KHAKI)
body.ellipsoid(P(140, 226, -0.01), (0.034, 0.034, 0.034), KHAKI)
body.ellipsoid(P(236, 214, -0.01), (0.026, 0.026, 0.026), KHAKI)
# The pale belly: grub-like, as wide as the chest's rim at the top and narrowing down, ringed by seams.
BELLY_C, BR = P(172, 264, 0.0), (0.084, 0.072, 0.06)
body.ellipsoid(BELLY_C, BR, BELLY)
body.ellipsoid(P(170, 286, 0.0), (0.062, 0.055, 0.036), BELLY)
body.ellipsoid(P(168, 300, 0.015), (0.03, 0.028, 0.014), BELLY, segs=20)
for c, r, dz in ((BELLY_C, BR, -0.006), (BELLY_C, BR, -0.038), (P(170, 286, 0.0), (0.062, 0.055, 0.036), -0.016)):
    k = math.sqrt(max(0.0, 1 - (dz / r[2]) ** 2)) * 1.006
    ring = [c + Vector((math.cos(t) * r[0] * k, math.sin(t) * r[1] * k, dz)) for t in (2 * math.pi * i / 40 for i in range(41))]
    for p0, p1 in zip(ring, ring[1:]):
        body.tube(p0, p1, 0.0032, 0.0032, SEAM, segs=6, outline=0)
body.build()

# -- head: a rounded helmet, khaki at the back, the green face plate turned to the viewer's right --
NECK = P(208, 160, 0.0)
head_pivot = empty('Head', NECK, body_pivot)
HEAD_C = P(204, 126, 0.0)
head = Part('HeadMesh', head_pivot, NECK)
R = (0.115, 0.105, 0.086)
FACE_YAW = math.radians(32)
SLANT = 0.45  # how far the top of the head drops toward the face


def hp(x, y, z):
    """A point on the head, in its own frame (front -Y), turned like the art."""
    v = Matrix.Rotation(FACE_YAW, 3, 'Z') @ Vector((x, y, z))
    return HEAD_C + v


def hrot(rx=0.0, ry=0.0, rz=0.0):
    return (rx, ry, rz + FACE_YAW)


head.rbox(HEAD_C, R, KHAKI, rot=hrot(), p=2.25, slant=SLANT)
# The green face plate: the front of the helmet, slightly proud of the khaki, with a crease down the middle.
head.rbox(hp(0.012, -0.034, 0.003), (R[0] * 0.93, R[1] * 0.78, R[2] * 1.01), GREEN, rot=hrot(), p=2.6, ridge=0.16, slant=SLANT)
# A small khaki knob at the right temple.
head.ellipsoid(hp(0.105, -0.03, -0.005), (0.014, 0.014, 0.02), KHAKI_D, rot=hrot(), segs=16)
# Two round black bolts on each side, in khaki rims.
for side in (-1, 1):
    for y, z in ((0.012, 0.005), (0.05, -0.02)):
        c = hp(side * 0.109, y, z)
        n = (Matrix.Rotation(FACE_YAW, 3, 'Z') @ Vector((side, 0, 0))).normalized()
        head.tube(c - n * 0.004, c + n * 0.012, 0.024, 0.024, KHAKI_D, segs=20)
        head.tube(c + n * 0.006, c + n * 0.016, 0.019, 0.019, BLACK, segs=20)
# The eyes, as in the art: two black oval sockets set into the face plate; in each, a flat white
# crescent below a straight lid that slopes down toward the middle, with a grey iris at its bottom.
def face_slab(poly, y_front, depth, mat, outline=0.0):
    head.slab([hp(x, y_front, z) for x, z in poly], [hp(x, y_front + depth, z) for x, z in poly], mat, outline)


EYE_Z = -0.023
for side in (-1, 1):
    cx = side * 0.037
    face_slab(ellipse(cx, EYE_Z, 0.036, 0.03), -0.1325, 0.024, BLACK, OUTLINE_T)
    # The heavy lid: a straight line, lower toward the middle, over a thin white crescent that sits
    # low in the socket and tapers to a point at the inner corner (the sleepy, smug look).
    slope = side * 0.16
    lid = (-slope, 1.0, EYE_Z - 0.0035 - slope * cx)  # a*x + b*z <= c  keeps what is below the lid
    eye = ellipse(cx + side * 0.002, EYE_Z - 0.006, 0.03, 0.021)
    face_slab(clip(eye, *lid), -0.134, 0.003, EYE)
    # A dark grey band along the bottom of the white, thicker toward the middle (the pupil).
    band = clip(clip(eye, *lid), slope * 0.5, 1.0, EYE_Z - 0.019 + slope * 0.5 * cx)
    if len(band) > 2:
        face_slab(band, -0.1347, 0.002, IRIS)

# The beard: a flat green bell under the eyes, its outer lobes flaring and curling out, two short
# tentacles in the middle.
half = [(0.0, -0.044), (0.03, -0.046), (0.045, -0.054), (0.055, -0.067), (0.064, -0.084), (0.075, -0.099),
        (0.085, -0.107), (0.081, -0.116), (0.066, -0.114), (0.054, -0.105), (0.044, -0.116), (0.03, -0.114),
        (0.021, -0.107), (0.018, -0.131), (0.008, -0.134), (0.004, -0.11)]
half = [(x * 1.22, z) for x, z in half]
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
def limb(name, parent, pts, depths, khaki_r=0.022, green_r=0.034, green=True):
    """pts: art points from the body out: shoulder, (more khaki joints...), the green segment's start and its tip."""
    ps = [P(x, y, d) for (x, y), d in zip(pts, depths)]
    pivot = empty(name, ps[0], parent)
    part = Part(name + 'Mesh', pivot, ps[0])
    khaki = ps[:-1] if green else ps
    for a, b in zip(khaki, khaki[1:]):
        capsule(part, a, b, khaki_r, KHAKI)
    for j in khaki[1:]:
        part.ellipsoid(j, (khaki_r * 1.35,) * 3, KHAKI_D, segs=16)
    if green:
        a, b = ps[-2], ps[-1]
        capsule(part, a, b, green_r, GREEN, green_r * 0.95)
        bands(part, a, b, green_r, GREEN_D)
    part.build()
    return pivot, ps[-1]


WEB_D = -0.17  # the web is strung in front of the body
arm_l, HAND_L = limb('ArmL', root, ((150, 180), (50, 205), (84, 270)), (0.0, -0.04, WEB_D), khaki_r=0.026, green_r=0.036)
arm_r, HAND_R = limb('ArmR', root, ((244, 172), (346, 158), (408, 78)), (0.0, -0.06, WEB_D), khaki_r=0.026, green_r=0.035)
leg_l1, _ = limb('LegL1', root, ((140, 228), (100, 290), (78, 382)), (-0.01, WEB_D, -0.02))
leg_l2, _ = limb('LegL2', root, ((136, 236), (88, 286), (58, 372)), (0.02, 0.03, 0.05))
leg_c, _ = limb('LegC', root, ((168, 290), (163, 314), (162, 322)), (0.0, -0.1, -0.16), khaki_r=0.042, green=False)
leg_r1, _ = limb('LegR1', root, ((236, 214), (284, 284), (304, 368)), (-0.01, -0.02, -0.03))
leg_r2, FOOT_R = limb('LegR2', root, ((246, 190), (332, 242), (446, 326)), (0.04, -0.02, WEB_D), green_r=0.032)
arms = [arm_l, arm_r]
# The centre leg ends in a broad khaki foot pointing at the viewer.
foot = Part('FootC', leg_c, P(168, 290))
foot.ellipsoid(P(158, 326, -0.17), (0.056, 0.045, 0.026), KHAKI, rot=(0, 0.3, 0))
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
strands = ((A, B), (C, D), (E, F), (E, G), (H, I), (H, J), (A, C))
for p0, p1 in strands:
    web.tube(p0, p1, 0.0068, 0.0068, WEB, segs=8, outline=0.0016)
for k in (A, B, C, D, E, F, G, H, I, J):
    web.ellipsoid(k, (0.011, 0.011, 0.011), WEB, segs=10, outline=0.0016)
# Webbing filling the sharp corners, like the art's.
for corner, p, q in ((E, F, G), (G, E, D), (H, I, J)):
    a, b = corner + (p - corner).normalized() * 0.03, corner + (q - corner).normalized() * 0.03
    web.tube(a, b, 0.006, 0.006, WEB, segs=6, outline=0.0016)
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
