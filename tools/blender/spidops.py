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
GREEN = material('Green', '#6A8C36')
GREEN_D = material('GreenDark', '#4C6526')
KHAKI = material('Khaki', '#A88C4E')
KHAKI_D = material('KhakiDark', '#836A3A')
BELLY = material('Belly', '#CDBDBF', 0.6)
SEAM = material('Seam', '#7E6E74', 0.6)
BLACK = material('Black', '#23262B', 0.35)
EYE = material('EyeWhite', '#E9E3E3', 0.3)
WEB = material('Web', '#F4F3F1', 0.45)


# ---- mesh helpers ----------------------------------------------------------------------------

class Part:
    """Collects shapes (each with one material) into one mesh object."""

    def __init__(self, name, parent=None, origin=(0, 0, 0)):
        self.name, self.parent, self.origin = name, parent, Vector(origin)
        self.bm = bmesh.new()
        self.mats = []

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _add(self, build, matrix, mat):
        tmp = bmesh.new()
        build(tmp)
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(-self.origin) @ matrix, verts=tmp.verts)
        slot = self._slot(mat)
        for f in tmp.faces:
            f.material_index = slot
            f.smooth = True
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def ellipsoid(self, centre, scale, mat, rot=(0, 0, 0), segs=40):
        m = Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
        self._add(lambda b: bmesh.ops.create_uvsphere(b, u_segments=segs, v_segments=segs // 2, radius=1), m, mat)

    def tube(self, p0, p1, r0, r1, mat, segs=20):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        m = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        self._add(lambda b: bmesh.ops.create_cone(b, cap_ends=True, segments=segs, radius1=r0, radius2=r1, depth=d.length), m, mat)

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


def capsule(part, a, b, r, mat, r1=None, segs=20):
    r1 = r if r1 is None else r1
    part.tube(a, b, r, r1, mat, segs=segs)
    part.ellipsoid(a, (r, r, r), mat, segs=segs)
    part.ellipsoid(b, (r1, r1, r1), mat, segs=segs)


def bands(part, a, b, r, mat, at=(0.12, 0.88)):
    """Thin darker rings around a tube (the segment lines on the green limbs)."""
    d = (b - a).normalized()
    for t in at:
        c = a + (b - a) * t
        part.tube(c - d * 0.004, c + d * 0.004, r * 1.04, r * 1.04, mat)


root = empty('Spidops', (0, 0, 0))
WAIST = P(195, 240)
body_pivot = empty('BodyPivot', WAIST, root)

# -- body: chest, belly, joints --
body = Part('Body', body_pivot, WAIST)
# Green chest: a rounded box, broad at the shoulders, with a darker rim at the bottom.
body.ellipsoid(P(196, 196, 0.0), (0.12, 0.1, 0.11), GREEN)
body.ellipsoid(P(198, 168, 0.0), (0.112, 0.092, 0.055), GREEN)
body.ellipsoid(P(199, 234, 0.0), (0.084, 0.076, 0.03), GREEN_D)
# Khaki collar under the head, shoulder balls and hip balls.
body.ellipsoid(P(212, 160, -0.01), (0.055, 0.05, 0.025), KHAKI)
body.ellipsoid(P(150, 180, 0.0), (0.05, 0.05, 0.05), KHAKI)
body.ellipsoid(P(244, 172, 0.0), (0.032, 0.032, 0.032), KHAKI)
body.ellipsoid(P(140, 226, -0.01), (0.034, 0.034, 0.034), KHAKI)
body.ellipsoid(P(236, 214, -0.01), (0.026, 0.026, 0.026), KHAKI)
# The pale belly: grub-like, as wide as the chest's rim at the top and narrowing down, ringed by seams.
BELLY_C, BR = P(172, 262, 0.015), (0.078, 0.068, 0.058)
body.ellipsoid(BELLY_C, BR, BELLY)
body.ellipsoid(P(170, 284, 0.015), (0.058, 0.052, 0.036), BELLY)
body.ellipsoid(P(168, 300, 0.015), (0.03, 0.028, 0.014), BELLY, segs=20)
for c, r, dz in ((BELLY_C, BR, -0.006), (BELLY_C, BR, -0.038), (P(170, 284, 0.015), (0.058, 0.052, 0.036), -0.016)):
    k = math.sqrt(max(0.0, 1 - (dz / r[2]) ** 2)) * 1.006
    ring = [c + Vector((math.cos(t) * r[0] * k, math.sin(t) * r[1] * k, dz)) for t in (2 * math.pi * i / 40 for i in range(41))]
    for p0, p1 in zip(ring, ring[1:]):
        body.tube(p0, p1, 0.0032, 0.0032, SEAM, segs=6)
body.build()

# -- head: a rounded helmet, khaki at the back, the green face plate turned to the viewer's right --
NECK = P(208, 160, 0.0)
head_pivot = empty('Head', NECK, body_pivot)
HEAD_C = P(204, 126, 0.0)
head = Part('HeadMesh', head_pivot, NECK)
R = (0.115, 0.105, 0.086)
FACE_YAW = math.radians(32)


def hp(x, y, z):
    """A point on the head, in its own frame (front -Y), turned like the art."""
    v = Matrix.Rotation(FACE_YAW, 3, 'Z') @ Vector((x, y, z))
    return HEAD_C + v


def hrot(rx=0.0, ry=0.0, rz=0.0):
    return (rx, ry, rz + FACE_YAW)


head.ellipsoid(HEAD_C, R, KHAKI)
# The green face plate: the front half of the helmet, slightly proud of the khaki.
head.ellipsoid(hp(0.01, -0.034, 0.003), (R[0] * 0.92, R[1] * 0.76, R[2] * 1.0), GREEN, rot=hrot())
# A small khaki knob at the right temple.
head.ellipsoid(hp(0.105, -0.03, -0.005), (0.014, 0.014, 0.02), KHAKI_D, rot=hrot(), segs=16)
# Two round black bolts on each side, in khaki rims.
for side in (-1, 1):
    for y, z in ((0.012, 0.005), (0.05, -0.02)):
        c = hp(side * 0.109, y, z)
        n = (Matrix.Rotation(FACE_YAW, 3, 'Z') @ Vector((side, 0, 0))).normalized()
        head.tube(c - n * 0.004, c + n * 0.012, 0.024, 0.024, KHAKI_D, segs=20)
        head.tube(c + n * 0.006, c + n * 0.016, 0.019, 0.019, BLACK, segs=20)
# The eyes: two big black sockets side by side. Inside each, the lower half is white (the eye, looking
# down under a heavy straight lid), with the dark iris at its bottom: the sleepy, smug look.
for side in (-1, 1):
    x = side * 0.03
    tilt = side * 0.1
    head.ellipsoid(hp(x, -0.112, -0.022), (0.035, 0.022, 0.031), BLACK, rot=hrot(0, tilt, 0), segs=28)
    head.ellipsoid(hp(x, -0.1325, -0.031), (0.028, 0.006, 0.016), EYE, rot=hrot(0, tilt, 0), segs=24)
    head.ellipsoid(hp(x - side * 0.003, -0.1365, -0.04), (0.012, 0.004, 0.0058), BLACK, rot=hrot(), segs=14)
    head.ellipsoid(hp(x, -0.1355, -0.016), (0.032, 0.006, 0.0125), BLACK, rot=hrot(0, tilt, 0), segs=24)
# The beard: a flat green pad lying on the face under the eyes, the outer lobes flaring out like a bell,
# two short tentacles in the middle.
head.ellipsoid(hp(0, -0.093, -0.07), (0.062, 0.016, 0.032), GREEN, rot=hrot(), segs=28)
for side in (-1, 1):
    head.ellipsoid(hp(side * 0.05, -0.088, -0.094), (0.028, 0.014, 0.03), GREEN, rot=hrot(0, side * -0.55, 0), segs=20)
    capsule(head, hp(side * 0.013, -0.1, -0.09), hp(side * 0.015, -0.096, -0.124), 0.012, GREEN, 0.01, segs=14)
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
foot.ellipsoid(P(160, 324, -0.18), (0.066, 0.05, 0.032), KHAKI, rot=(0, 0.25, 0))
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
    web.tube(p0, p1, 0.0068, 0.0068, WEB, segs=8)
for k in (A, B, C, D, E, F, G, H, I, J):
    web.ellipsoid(k, (0.011, 0.011, 0.011), WEB, segs=10)
# Webbing filling the sharp corners, like the art's.
for corner, p, q in ((E, F, G), (G, E, D), (H, I, J)):
    a, b = corner + (p - corner).normalized() * 0.03, corner + (q - corner).normalized() * 0.03
    web.tube(a, b, 0.006, 0.006, WEB, segs=6)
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
