"""Spidops, built from code in Blender (bpy), after its in-game look (front view, standing, web in hand).

Writes spidops.blend and spidops.glb (glTF, +Y up, facing +Z) with three animations:
Idle, Attack and Faint. The battle scene scales and centres any model itself.

    python3 tools/blender/spidops.py [output folder]      (needs the `bpy` module, Blender 4.2+)

The app ships the GLB as public/assets/models3d/regular/918.glb (Spidops' file in the model list).
"""
import math
import os
import sys

import bpy  # first: it sets up bmesh and mathutils
import bmesh
from mathutils import Euler, Matrix, Vector

OUT = os.path.abspath(sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else '.')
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


TAN = material('Tan', '#C9AC6C')
GREEN = material('Green', '#6FA832')
BELT = material('Belt', '#5E9229')
WHITE = material('White', '#EDEDEA', 0.6)
BLACK = material('Black', '#141414', 0.3)
EYE = material('EyeWhite', '#F7F7F2', 0.3)
WEB = material('Web', '#F5F5F5', 0.5)
GREY = material('Grey', '#9A9A96', 0.6)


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


# ---- the model (Blender: Z up, front is -Y), after Spidops' in-game look ---------------------

def P(px, py, depth=0.0):
    """A point on the front-view reference (400 px = 1 m, the ground at 445 px), at a depth (+ is back)."""
    return Vector(((px - 200) / 400, depth, (445 - py) / 400))


def capsule(part, a, b, r, mat, r1=None):
    r1 = r if r1 is None else r1
    part.tube(a, b, r, r1, mat)
    part.ellipsoid(a, (r, r, r), mat, segs=20)
    part.ellipsoid(b, (r1, r1, r1), mat, segs=20)


root = empty('Spidops', (0, 0, 0))
WAIST = P(195, 265)
body_pivot = empty('BodyPivot', WAIST, root)

body = Part('Body', body_pivot, WAIST)
# The belly: one round white bulb under the waist, with grey zigzag seams around it.
BELLY_C, BELLY_R = P(188, 306), (0.15, 0.135, 0.078)
body.ellipsoid(BELLY_C, BELLY_R, WHITE)
for zc in (0.022, -0.02):
    pts = []
    for k in range(29):
        t = 2 * math.pi * k / 28
        z = zc + (0.012 if k % 2 else -0.012)
        ring = math.sqrt(max(0.0, 1 - (z / BELLY_R[2]) ** 2)) * 1.01
        pts.append(BELLY_C + Vector((math.cos(t) * BELLY_R[0] * ring, math.sin(t) * BELLY_R[1] * ring, z)))
    for p0, p1 in zip(pts, pts[1:]):
        body.tube(p0, p1, 0.0045, 0.0045, GREY, segs=6)
# The green waist ring, then the round green chest.
body.ellipsoid(P(193, 264), (0.155, 0.142, 0.03), BELT)
body.ellipsoid(P(197, 226), (0.14, 0.125, 0.078), GREEN)
for side in (-1, 1):
    body.ellipsoid(P(198 + side * 50, 210), (0.04, 0.04, 0.04), TAN, segs=20)  # shoulder joints
# A short khaki neck.
capsule(body, P(203, 205), P(210, 182), 0.04, TAN)
# The head: a khaki dome, green over the top and front; the face is the mask and the mandibles below it.
HEAD = P(214, 130)
body.ellipsoid(HEAD, (0.128, 0.118, 0.1), TAN)
body.ellipsoid(HEAD + Vector((0, -0.012, 0.028)), (0.123, 0.118, 0.085), GREEN)
# Two small black eyes on each side of the head, above the mask.
for side in (-1, 1):
    for az, el in ((62, 22), (84, 18)):
        a, e = math.radians(az), math.radians(el)
        d = Vector((side * math.sin(a) * math.cos(e) * 0.128, -math.cos(a) * math.cos(e) * 0.118, math.sin(e) * 0.1))
        body.ellipsoid(HEAD + d * 1.03, (0.022, 0.016, 0.022), BLACK, segs=16)
# The black mask across the face: two slanted lobes joined in the middle.
MASK = HEAD + Vector((0, -0.085, -0.03))
body.ellipsoid(MASK + Vector((0, -0.01, 0.0)), (0.04, 0.04, 0.03), BLACK, segs=20)
for side in (-1, 1):
    lobe = MASK + Vector((side * 0.052, -0.006, 0.002))
    body.ellipsoid(lobe, (0.062, 0.045, 0.042), BLACK, rot=(0, side * -0.22, side * -0.35))
    # A big white eye, half-closed under a heavy lid that slopes down toward the middle (the glare).
    eye = lobe + Vector((side * 0.004, -0.04, -0.006))
    body.ellipsoid(eye, (0.04, 0.014, 0.027), EYE, rot=(0, side * -0.1, side * -0.3), segs=24)
    body.ellipsoid(eye + Vector((side * -0.012, -0.009, -0.008)), (0.013, 0.007, 0.015), BLACK, segs=14)
    body.ellipsoid(eye + Vector((side * 0.0, -0.004, 0.02)), (0.05, 0.02, 0.022), BLACK, rot=(0, side * -0.32, side * -0.3), segs=24)
# Green mandibles under the mask, like a moustache curling down at the ends.
body.ellipsoid(MASK + Vector((0, -0.03, -0.048)), (0.05, 0.03, 0.022), GREEN, segs=24)
for side in (-1, 1):
    a = MASK + Vector((side * 0.035, -0.03, -0.05))
    b = MASK + Vector((side * 0.07, -0.022, -0.068))
    c = MASK + Vector((side * 0.074, -0.03, -0.092))
    capsule(body, a, b, 0.019, GREEN, 0.017)
    capsule(body, b, c, 0.017, GREEN, 0.015)
body.build()


def limb(name, parent, pts, depth, upper_r=0.036, lower_r=0.054):
    """A khaki upper segment and a thick green lower one, each rounded at both ends."""
    a, b, c, d = (P(x, y, depth) for x, y in pts)
    pivot = empty(name, a, parent)
    part = Part(name + 'Mesh', pivot, a)
    capsule(part, a, b, upper_r, TAN)
    capsule(part, c, d, lower_r, GREEN, lower_r * 0.92)
    part.build()
    return pivot


# Two arms (the right one raised) and four legs, as in the picture.
arms = [
    limb('ArmL', body_pivot, ((160, 212), (48, 222), (40, 222), (48, 300)), 0.0),
    limb('ArmR', body_pivot, ((245, 202), (378, 165), (384, 160), (455, 72)), 0.0),
]
legs = [
    limb('LegFarL', root, ((168, 268), (66, 332), (54, 338), (32, 428)), 0.08, lower_r=0.05),
    limb('LegL', root, ((178, 330), (138, 372), (132, 376), (122, 428)), -0.06, lower_r=0.05),
    limb('LegR', root, ((222, 300), (300, 332), (306, 336), (322, 428)), 0.02, lower_r=0.05),
    limb('LegFarR', root, ((248, 240), (374, 300), (382, 304), (482, 370)), 0.1, lower_r=0.05),
]

# The web, strung tight between the left hand, the raised hand and the far right foot, with inner strands
# that meet on the outer ones (each strand ends exactly where another starts).
web = Part('Web', root)
A, B, C = P(46, 302, 0.0), P(457, 66, 0.0), P(486, 372, 0.1)
lerp = lambda p, q, t: p + (q - p) * t
G, H, I = lerp(B, C, 0.55), lerp(A, B, 0.45), lerp(A, C, 0.55)
J = lerp(H, I, 0.5)
for p0, p1 in ((A, B), (A, C), (B, C), (A, G), (H, I), (H, C), (J, G), (I, G)):
    web.tube(p0, p1, 0.0055, 0.0055, WEB, segs=8)
for k in (A, B, C, G, H, I, J):
    web.ellipsoid(k, (0.012, 0.012, 0.012), WEB, segs=10)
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


idle = {body_pivot: [(f, {'location': (0, 0, 0.006 * math.sin(f / 48 * 2 * math.pi))}) for f in (1, 13, 25, 37, 49)]}
clip('Idle', 48, idle)

clip('Attack', 30, {
    root: [(1, {'location': (0, 0, 0)}), (8, {'location': (0, 0.1, 0)}), (14, {'location': (0, -0.4, 0.06)}), (30, {'location': (0, 0, 0)})],
    body_pivot: [(1, {'rotation_euler': (0, 0, 0)}), (8, {'rotation_euler': (-0.15, 0, 0)}), (14, {'rotation_euler': (0.25, 0, 0)}), (30, {'rotation_euler': (0, 0, 0)})],
    arms[1]: [(1, {'rotation_euler': (0, 0, 0)}), (8, {'rotation_euler': (-0.3, 0.3, 0)}), (14, {'rotation_euler': (0.9, -0.2, 0)}), (30, {'rotation_euler': (0, 0, 0)})],
})

clip('Faint', 36, {
    root: [(1, {'location': (0, 0, 0), 'rotation_euler': (0, 0, 0)}), (12, {'location': (0, 0, 0.06), 'rotation_euler': (0.15, 0, 0)}),
           (30, {'location': (0, 0.25, -0.02), 'rotation_euler': (-1.35, 0, 0)}), (36, {'location': (0, 0.27, -0.03), 'rotation_euler': (-1.42, 0, 0)})],
    body_pivot: [(1, {'location': (0, 0, 0)}), (36, {'location': (0, 0, -0.08)})],
})

scene.frame_start, scene.frame_end = 1, 48


# ---- save -------------------------------------------------------------------------------------

os.makedirs(OUT, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'spidops.glb'), export_format='GLB', export_yup=True, export_apply=True,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=True,
)
# In Blender, play Idle; Attack and Faint stay as muted NLA tracks (unmute one to see it).
for ob in scene.objects:
    for track in (ob.animation_data.nla_tracks if ob.animation_data else []):
        track.mute = track.name != 'Idle'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'spidops.blend'))
print('wrote', os.path.join(OUT, 'spidops.glb'), os.path.getsize(os.path.join(OUT, 'spidops.glb')), 'bytes')
