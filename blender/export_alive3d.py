"""Builds and exports creatures/alive-3d/organism.glb for the live 3D continuum EVO creature.

Run headless from the repository root:
  /opt/homebrew/bin/blender -b --python blender/export_alive3d.py
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector
from mathutils.noise import noise


OUT_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "creatures", "alive-3d", "organism.glb")
)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, metallic=0.0, roughness=0.05):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def sample_catmull(arr, t):
    n = len(arr) - 1
    ft = max(0.0, min(1.0, t)) * n
    idx = min(n - 1, int(ft))
    f = ft - idx
    p0 = arr[max(0, idx - 1)]
    p1 = arr[idx]
    p2 = arr[min(n, idx + 1)]
    p3 = arr[min(n, idx + 2)]
    f2 = f * f
    f3 = f2 * f
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * f
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f3
    )


def build_sweeping_ribbon(name, ctrl_pts, radii, flatten_y, mat, u_seg=34, v_seg=14):
    """Smooth folded S-curve liquid-chrome ribbon whose tapered ends tuck seamlessly into Body_Shell."""
    bm = bmesh.new()
    pts_v = [Vector(p) for p in ctrl_pts]
    rings = []

    for iu in range(u_seg + 1):
        u = iu / u_seg
        center = sample_catmull(pts_v, u)
        eps = 1.0 / (u_seg * 2.0)
        c_prev = sample_catmull(pts_v, max(0.0, u - eps))
        c_next = sample_catmull(pts_v, min(1.0, u + eps))
        diff = c_next - c_prev
        tangent = diff.normalized() if diff.length > 1e-6 else Vector((1.0, 0.0, 0.0))

        # Interpolate radius along control points with smooth dome ends
        r_idx = u * (len(radii) - 1)
        i0 = min(len(radii) - 2, int(r_idx))
        rf = r_idx - i0
        rf = rf * rf * (3.0 - 2.0 * rf)
        base_r = radii[i0] * (1.0 - rf) + radii[i0 + 1] * rf
        end_cap = math.sin(math.pi * min(0.995, max(0.005, u))) ** 0.42
        r = base_r * end_cap

        ref_fwd = Vector((0.0, -1.0, 0.0))
        if abs(tangent.dot(ref_fwd)) > 0.92:
            ref_fwd = Vector((0.0, 0.0, 1.0))
        side = tangent.cross(ref_fwd).normalized()
        fwd = side.cross(tangent).normalized()

        ring = []
        for iv in range(v_seg):
            ang = (iv / v_seg) * 2.0 * math.pi
            offset = side * (math.cos(ang) * r * 1.25) + fwd * (math.sin(ang) * r * flatten_y)
            ring.append(bm.verts.new(center + offset))
        rings.append(ring)

    for iu in range(u_seg):
        r0, r1 = rings[iu], rings[iu + 1]
        for iv in range(v_seg):
            iv_n = (iv + 1) % v_seg
            bm.faces.new((r0[iv], r1[iv], r1[iv_n], r0[iv_n])).smooth = True

    bm.faces.new(list(reversed(rings[0]))).smooth = True
    bm.faces.new(rings[-1]).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_metaball_ribbon(mball, ctrl_pts, radii, samples=11, neg=False):
    pts_v = [Vector(p) for p in ctrl_pts]
    for i in range(samples):
        u = i / (samples - 1)
        c = sample_catmull(pts_v, u)
        r_idx = u * (len(radii) - 1)
        i0 = min(len(radii) - 2, int(r_idx))
        rf = r_idx - i0
        r = radii[i0] * (1.0 - rf) + radii[i0 + 1] * rf
        el = mball.elements.new(type="ELLIPSOID")
        el.co = (c.x, c.y, c.z)
        el.radius = r
        el.size_x = 1.22
        el.size_y = 0.78
        el.size_z = 0.88
        el.stiffness = 2.2
        el.use_negative = neg


def build_seamless_folded_body(mat_shell):
    """One 100% seamless, multi-ribbon folded liquid-mercury/glass body: every S-curve ribbon crest
    and negative subsurface vein bay is fused directly inside BodyMeta so there are zero stuck-on
    sausage ends and zero separate lid tubes."""
    mball = bpy.data.metaballs.new("BodyMeta")
    mball.resolution = 0.042
    mball.threshold = 0.60
    obj_mb = bpy.data.objects.new("BodyMetaObj", mball)
    bpy.context.collection.objects.link(obj_mb)

    lobes = [
        # Left shoulder & billowing liquid folds
        (-0.92, -0.08, 0.16, 0.42, 1.16, 0.86, 0.92, False),
        (-1.22, -0.10, 0.04, 0.34, 1.18, 0.84, 0.82, False),
        (-1.44, -0.08, -0.02, 0.22, 1.20, 0.78, 0.72, False),
        (-1.26, -0.14, 0.28, 0.23, 1.08, 0.80, 0.82, False),
        (-1.14, -0.14, -0.24, 0.26, 1.12, 0.82, 0.84, False),

        # Upper brow & rolled upper crown lip
        (-0.56, -0.16, 0.48, 0.34, 1.16, 0.86, 0.86, False),
        (-0.26, -0.20, 0.55, 0.30, 1.14, 0.86, 0.86, False),
        (0.04, -0.22, 0.51, 0.31, 1.26, 0.86, 0.78, False),
        (0.36, -0.16, 0.45, 0.33, 1.18, 0.86, 0.84, False),

        # Upper-right crystal bed & rounded right cheek folds
        (0.68, -0.06, 0.26, 0.39, 1.12, 0.88, 0.88, False),
        (0.98, -0.12, -0.04, 0.37, 1.16, 0.86, 0.86, False),
        (1.24, -0.12, -0.10, 0.28, 1.18, 0.82, 0.80, False),
        (1.40, -0.10, -0.06, 0.19, 1.16, 0.76, 0.72, False),
        (1.06, -0.18, 0.14, 0.23, 1.08, 0.80, 0.78, False),

        # Scalloped lower-belly liquid drips & lobes
        (-0.84, -0.14, -0.40, 0.29, 1.08, 0.84, 0.88, False),
        (-0.44, -0.16, -0.55, 0.30, 1.10, 0.86, 0.90, False),
        (-0.02, -0.18, -0.61, 0.30, 1.06, 0.86, 0.94, False),
        (0.40, -0.16, -0.53, 0.30, 1.10, 0.86, 0.90, False),
        (0.80, -0.14, -0.36, 0.27, 1.10, 0.82, 0.84, False),

        # Rear support
        (-0.02, 0.28, -0.02, 0.64, 1.48, 0.56, 0.94, False),

        # Recessed negative front portals: center eye socket + left/right subsurface vein bays
        (0.00, -0.44, 0.04, 0.48, 1.30, 0.98, 0.84, True),
        (-0.56, -0.46, -0.20, 0.28, 1.14, 0.94, 0.78, True),
        (0.52, -0.46, -0.20, 0.28, 1.14, 0.94, 0.78, True),
        (-0.58, -0.44, 0.18, 0.24, 1.12, 0.92, 0.74, True),
    ]

    for x, y, z, r, sx, sy, sz, neg in lobes:
        el = mball.elements.new(type="ELLIPSOID")
        el.co = (x, y, z)
        el.radius = r
        el.size_x = sx
        el.size_y = sy
        el.size_z = sz
        el.stiffness = 2.2
        el.use_negative = neg

    # Fused S-curve liquid-chrome ribbon folds (blend into BodyMeta with liquid meniscuses and zero seams)
    add_metaball_ribbon(
        mball,
        [(-1.34, -0.14, 0.04), (-1.00, -0.24, 0.22), (-0.64, -0.26, 0.04), (-0.48, -0.22, -0.32), (-0.66, -0.16, -0.48)],
        [0.14, 0.17, 0.15, 0.15, 0.14],
        samples=10,
    )
    add_metaball_ribbon(
        mball,
        [(-0.84, -0.16, 0.36), (-0.42, -0.24, 0.48), (0.02, -0.25, 0.47), (0.44, -0.22, 0.36), (0.76, -0.14, 0.18)],
        [0.14, 0.16, 0.16, 0.15, 0.14],
        samples=10,
    )
    add_metaball_ribbon(
        mball,
        [(1.26, -0.14, -0.06), (0.94, -0.24, 0.08), (0.62, -0.25, -0.06), (0.46, -0.22, -0.34), (0.20, -0.18, -0.54)],
        [0.14, 0.17, 0.15, 0.15, 0.14],
        samples=10,
    )
    # Carve sleek negative creases alongside the S-ribbons so folds cast deep high-contrast chrome valleys
    add_metaball_ribbon(
        mball,
        [(-1.12, -0.36, -0.06), (-0.82, -0.38, 0.10), (-0.54, -0.40, -0.14)],
        [0.12, 0.14, 0.13],
        samples=6,
        neg=True,
    )
    add_metaball_ribbon(
        mball,
        [(1.06, -0.36, -0.16), (0.78, -0.38, -0.04), (0.52, -0.40, -0.22)],
        [0.12, 0.14, 0.13],
        samples=6,
        neg=True,
    )

    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj_mb.evaluated_get(dg))
    mesh.name = "Body_Shell_Mesh"
    bpy.data.objects.remove(obj_mb, do_unlink=True)
    bpy.data.metaballs.remove(mball)

    obj = bpy.data.objects.new("Body_Shell", mesh)
    bpy.context.collection.objects.link(obj)

    dec = obj.modifiers.new("Dec", "DECIMATE")
    dec.ratio = 0.36
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=dec.name)

    for v in obj.data.vertices:
        p = v.co
        fold = math.sin(p.x * 3.2 - p.z * 2.6 + math.sin(p.z * 2.4) * 1.1) * 0.026
        n_disp = (noise(p * 1.5) - 0.5) * 0.032
        v.co = p + v.normal * (fold + n_disp)
    obj.data.update()

    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.65
    sm.iterations = 6
    bpy.ops.object.modifier_apply(modifier=sm.name)

    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.materials.append(mat_shell)
    return obj


def build_curved_liquid_arc(name, pivot_bl, ctrl_pts, tip_drop_r, mat, u_seg=34, v_seg=14):
    """Thin pinched neck leaving the body -> thickening sweeping liquid ribbon along the outer arc ->
    curling tip necking into a plump rounded drop + detached satellite drop (zero cone/trumpet roots!)."""
    bm = bmesh.new()
    piv = Vector(pivot_bl)
    pts_v = [Vector(p) - piv for p in ctrl_pts]
    rings = []

    for iu in range(u_seg + 1):
        u = iu / u_seg
        center = sample_catmull(pts_v, u)
        eps = 1.0 / (u_seg * 2.0)
        c_prev = sample_catmull(pts_v, max(0.0, u - eps))
        c_next = sample_catmull(pts_v, min(1.0, u + eps))
        diff = c_next - c_prev
        tangent = diff.normalized() if diff.length > 1e-6 else Vector((1.0, 0.0, 0.0))

        # Thin where it leaves the body (0.20x), thickening gracefully along the curling arc (0.76x),
        # pinching slightly before swelling into a round terminal drop
        neck_pinch = 1.0 - 0.34 * math.exp(-(((u - 0.81) / 0.065) ** 2))
        arc_body = tip_drop_r * (0.18 + 0.62 * (math.sin(math.pi * min(0.95, u ** 0.76)) ** 1.10)) * neck_pinch
        if u > 0.78:
            du = (u - 0.90) / 0.10
            bulb = tip_drop_r * 0.74 * math.sqrt(max(0.0, 1.0 - min(1.0, du * du)))
        else:
            bulb = 0.0
        r = max(tip_drop_r * 0.14, arc_body + bulb)

        # Slightly ribbon-flattened along the middle sweep, circular at the terminal drop
        ribbon_flat = 1.0 + 0.34 * math.sin(math.pi * min(1.0, u / 0.82)) * (1.0 - smoothstep_py(0.75, 0.90, u))

        ref_up = Vector((0.0, 0.0, 1.0))
        if abs(tangent.dot(ref_up)) > 0.94:
            ref_up = Vector((0.0, 1.0, 0.0))
        side = tangent.cross(ref_up).normalized()
        up = side.cross(tangent).normalized()

        ring = []
        for iv in range(v_seg):
            ang = (iv / v_seg) * 2.0 * math.pi
            offset = side * (math.cos(ang) * r * ribbon_flat) + up * (math.sin(ang) * r / math.sqrt(ribbon_flat))
            ring.append(bm.verts.new(center + offset))
        rings.append(ring)

    for iu in range(u_seg):
        r0, r1 = rings[iu], rings[iu + 1]
        for iv in range(v_seg):
            iv_n = (iv + 1) % v_seg
            bm.faces.new((r0[iv], r1[iv], r1[iv_n], r0[iv_n])).smooth = True

    bm.faces.new(list(reversed(rings[0]))).smooth = True
    bm.faces.new(rings[-1]).smooth = True

    tip_end = pts_v[-1]
    tip_dir = (pts_v[-1] - pts_v[-2]).normalized()
    sat_center = tip_end + tip_dir * (tip_drop_r * 2.10)
    res = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=10, radius=tip_drop_r * 0.56)
    for v in res["verts"]:
        v.co += sat_center

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = piv
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def smoothstep_py(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def build_inner_cavern(mat_cavern):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        p = v.co
        co = Vector((p.x * 1.18, p.y * 0.22 + 0.08, p.z * 0.66 - 0.04))
        if co.y < 0.08:
            dish = max(0.0, 1.0 - (co.x / 1.08) ** 2 - (co.z / 0.60) ** 2)
            co.y += 0.15 * dish
        v.co = co
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Inner_Cavern_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new("Inner_Cavern", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_cavern)
    return obj


def make_iris_bezel_mesh(name, major_r, tube_r, mat, u_seg=44, v_seg=14):
    """Sleek sculpted liquid-chrome iris collar ring framing the eye/flower (merges to 1 ring at rest,
    splits into twin figure-8 chrome eye sockets under stereo spread!)."""
    bm = bmesh.new()
    rings = []
    for iu in range(u_seg):
        u = (iu / u_seg) * 2.0 * math.pi
        cu, su = math.cos(u), math.sin(u)
        # Subtle organic fluid thickness wave so it reads as living liquid metal, not a CAD washer
        wave = 1.0 + 0.14 * math.sin(u * 3.0 + 0.7) + 0.08 * math.cos(u * 2.0 - 0.4)
        tr = tube_r * wave
        mr = major_r * (1.0 + 0.035 * math.cos(u * 2.0))
        ring = []
        for iv in range(v_seg):
            v = (iv / v_seg) * 2.0 * math.pi
            cv, sv = math.cos(v), math.sin(v)
            rr = mr + cv * tr * 1.08
            # Lies in Blender XZ plane facing -Y (-> glTF XY plane facing +Z)
            yy = -sv * tr * 0.92
            ring.append(bm.verts.new((cu * rr, yy, su * rr)))
        rings.append(ring)

    for iu in range(u_seg):
        r0 = rings[iu]
        r1 = rings[(iu + 1) % u_seg]
        for iv in range(v_seg):
            iv_n = (iv + 1) % v_seg
            bm.faces.new((r0[iv], r1[iv], r1[iv_n], r0[iv_n])).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    return mesh


def make_cabochon_dome_mesh(name, radius, dome_depth, mat, rings_n=16, segs_n=40):
    """Smooth 3D convex crystal iris cabochon dome sitting inside the chrome iris bezel."""
    bm = bmesh.new()
    center_v = bm.verts.new((0.0, -dome_depth, 0.0))
    rings = []
    for ir in range(1, rings_n + 1):
        f = ir / rings_n
        rr = radius * math.sin(f * math.pi * 0.5)
        yy = -dome_depth * math.cos(f * math.pi * 0.5)
        ring = []
        for iseg in range(segs_n):
            ang = (iseg / segs_n) * 2.0 * math.pi
            ring.append(bm.verts.new((math.cos(ang) * rr, yy, math.sin(ang) * rr)))
        rings.append(ring)

    first_ring = rings[0]
    for iseg in range(segs_n):
        inext = (iseg + 1) % segs_n
        bm.faces.new((center_v, first_ring[inext], first_ring[iseg])).smooth = True

    for ir in range(len(rings) - 1):
        r0, r1 = rings[ir], rings[ir + 1]
        for iseg in range(segs_n):
            inext = (iseg + 1) % segs_n
            bm.faces.new((r0[iseg], r0[inext], r1[inext], r1[iseg])).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    return mesh


def make_lotus_petal_ring_mesh(name, petal_count, inner_r, outer_r, width_ang, arch_depth, ridge_h, mat):
    """3D rounded sacred-geometry jewel lotus petals (full arched lotus silhouette with central crystal ridge,
    never thin flat cartoon triangle spikes!)."""
    bm = bmesh.new()
    span = outer_r - inner_r
    for p in range(petal_count):
        a0 = (p / petal_count) * 2.0 * math.pi
        ca, sa = math.cos(a0), math.sin(a0)

        r1 = inner_r + span * 0.30
        r2 = inner_r + span * 0.64
        r3 = inner_r + span * 0.87

        w1 = width_ang * 0.72
        w2 = width_ang * 1.00
        w3 = width_ang * 0.58

        v_base = bm.verts.new((ca * inner_r, -arch_depth * 0.15, sa * inner_r))
        v_l1 = bm.verts.new((math.cos(a0 - w1) * r1, -arch_depth * 0.38, math.sin(a0 - w1) * r1))
        v_r1 = bm.verts.new((math.cos(a0 + w1) * r1, -arch_depth * 0.38, math.sin(a0 + w1) * r1))
        v_l2 = bm.verts.new((math.cos(a0 - w2) * r2, -arch_depth * 0.65, math.sin(a0 - w2) * r2))
        v_r2 = bm.verts.new((math.cos(a0 + w2) * r2, -arch_depth * 0.65, math.sin(a0 + w2) * r2))
        v_l3 = bm.verts.new((math.cos(a0 - w3) * r3, -arch_depth * 0.84, math.sin(a0 - w3) * r3))
        v_r3 = bm.verts.new((math.cos(a0 + w3) * r3, -arch_depth * 0.84, math.sin(a0 + w3) * r3))
        v_tip = bm.verts.new((ca * outer_r, -arch_depth * 0.92, sa * outer_r))

        v_c1 = bm.verts.new((ca * (inner_r + span * 0.36), -arch_depth * 0.48 - ridge_h, sa * (inner_r + span * 0.36)))
        v_c2 = bm.verts.new((ca * (inner_r + span * 0.72), -arch_depth * 0.78 - ridge_h * 0.85, sa * (inner_r + span * 0.72)))

        for tri in (
            (v_base, v_r1, v_c1),
            (v_r1, v_r2, v_c1),
            (v_r2, v_c2, v_c1),
            (v_r2, v_r3, v_c2),
            (v_r3, v_tip, v_c2),
            (v_tip, v_l3, v_c2),
            (v_l3, v_l2, v_c2),
            (v_l2, v_c1, v_c2),
            (v_l2, v_l1, v_c1),
            (v_l1, v_base, v_c1),
        ):
            bm.faces.new(tri).smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    return mesh


def make_pupil_gem_mesh(name, radius, mat):
    bm = bmesh.new()
    res = bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=radius)
    for v in res["verts"]:
        v.co.y *= 0.48
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    return mesh


def build_starburst_mesh(name, mat):
    bm = bmesh.new()
    rays = 16
    for i in range(rays):
        ang = (i / rays) * 2.0 * math.pi
        long_ray = (i % 2 == 0)
        length = 0.72 if long_ray else 0.44
        w = 0.015 if long_ray else 0.009
        ca, sa = math.cos(ang), math.sin(ang)
        px, pz = -sa * w, ca * w
        v0 = bm.verts.new((px, 0.0, pz))
        v1 = bm.verts.new((-px, 0.0, -pz))
        v_mid = bm.verts.new((ca * length * 0.35, -0.018, sa * length * 0.35))
        v_tip = bm.verts.new((ca * length, 0.0, sa * length))
        for tri in ((v0, v1, v_mid), (v1, v_tip, v_mid), (v_tip, v0, v_mid)):
            bm.faces.new(tri).smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector((0.0, -0.18, 0.04))
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_beveled_quartz_prism(name, root_bl, direction_bl, length, radius, roll_rad, mat_crystal):
    bm = bmesh.new()
    sides = 6
    shaft_len = length * 0.64
    ring_specs = [
        (0.0, radius * 0.86),
        (shaft_len, radius * 0.96),
        (length * 0.88, radius * 0.34),
    ]
    facet_jitter = [1.0, 0.91, 1.07, 0.94, 1.05, 0.92]
    rings = []
    for z_val, r_val in ring_specs:
        ring = []
        for s in range(sides):
            ang = (s / sides) * 2.0 * math.pi + roll_rad
            rr = r_val * facet_jitter[s]
            ring.append(bm.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, z_val)))
        rings.append(ring)
    apex = bm.verts.new((0.0, 0.0, length))

    bm.faces.new(list(reversed(rings[0])))
    for r_idx in range(len(rings) - 1):
        r0, r1 = rings[r_idx], rings[r_idx + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    top_ring = rings[-1]
    for s in range(sides):
        sn = (s + 1) % sides
        bm.faces.new((top_ring[s], top_ring[sn], apex))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=radius * 0.135, segments=2, profile=0.55, affect="EDGES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(root_bl)
    dir_v = Vector(direction_bl).normalized()
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(dir_v)
    bpy.context.collection.objects.link(obj)

    # Weighted smooth normals so beveled crystal edges have glossy wet-glass roll-off while facets stay optical
    wn = obj.modifiers.new("WN", "WEIGHTED_NORMAL")
    wn.weight = 65
    wn.keep_sharp = False
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=wn.name)

    obj.data.materials.append(mat_crystal)
    return obj


def build_beads(mat_bead):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    shared_mesh = bpy.data.meshes.new("Glass_BeadShared_Mesh")
    bm.to_mesh(shared_mesh)
    bm.free()
    for poly in shared_mesh.polygons:
        poly.use_smooth = True
    shared_mesh.materials.append(mat_bead)

    rng = random.Random(108)
    anchors = [
        (-1.46, -0.18, -0.02, 0.050), (-1.32, -0.26, 0.28, 0.038), (-1.16, -0.32, 0.46, 0.032),
        (-1.34, 0.14, -0.28, 0.030), (-1.02, -0.36, -0.48, 0.034), (-0.86, -0.24, 0.60, 0.028),
        (-0.22, -0.14, 0.80, 0.040), (0.04, -0.22, 0.72, 0.028), (0.30, 0.16, 0.88, 0.034),
        (0.66, -0.18, 0.80, 0.032), (0.92, 0.08, 0.66, 0.026), (1.14, -0.14, 0.46, 0.030),
        (1.40, -0.16, -0.08, 0.042), (1.30, 0.18, -0.34, 0.034), (1.18, -0.34, -0.48, 0.030),
        (0.96, -0.38, -0.60, 0.028), (0.36, -0.28, -0.78, 0.032), (-0.14, 0.24, -0.76, 0.030),
        (-0.60, -0.22, -0.66, 0.028), (-0.72, -0.62, 0.08, 0.024), (0.18, -0.66, -0.14, 0.025),
        (0.68, -0.58, 0.16, 0.024),
    ]
    while len(anchors) < 36:
        ang = rng.uniform(0.0, 2.0 * math.pi)
        elev = rng.uniform(-0.65, 0.70)
        anchors.append((
            math.cos(ang) * rng.uniform(1.10, 1.62),
            math.sin(ang) * rng.uniform(0.42, 0.84),
            elev * rng.uniform(0.66, 0.98),
            rng.uniform(0.018, 0.036),
        ))

    for idx, (x, y, z, rad) in enumerate(anchors):
        o = bpy.data.objects.new(f"Glass_Bead_{idx:02d}", shared_mesh)
        o.location = (x, y, z)
        o.scale = (rad, rad, rad)
        bpy.context.collection.objects.link(o)


def main():
    reset_scene()

    mat_shell = make_material("EVO_ContinuumShell", (0.88, 0.95, 1.0), metallic=0.2, roughness=0.05)
    mat_cavern = make_material("EVO_VeinCavern", (0.03, 0.025, 0.05), metallic=0.2, roughness=0.36)
    mat_flower = make_material("EVO_CrystalFlower", (0.76, 0.52, 1.0), metallic=0.1, roughness=0.04)
    mat_pupil = make_material("EVO_FlowerPupil", (1.0, 0.92, 0.76), metallic=0.05, roughness=0.03)
    mat_quartz = make_material("EVO_VioletCrystalBank", (0.58, 0.22, 0.98), metallic=0.1, roughness=0.03)
    mat_bead = make_material("EVO_BeadContinuum", (0.92, 0.97, 1.0), metallic=0.1, roughness=0.02)

    build_inner_cavern(mat_cavern)
    build_seamless_folded_body(mat_shell)

    bezel_mesh = make_iris_bezel_mesh("FlowerBezelShared_Mesh", 0.395, 0.052, mat_shell)
    dome_mesh = make_cabochon_dome_mesh("FlowerDomeShared_Mesh", 0.365, 0.095, mat_flower)
    outer_ring_mesh = make_lotus_petal_ring_mesh("FlowerOuterShared_Mesh", 12, 0.12, 0.355, 0.255, 0.072, 0.026, mat_flower)
    inner_ring_mesh = make_lotus_petal_ring_mesh("FlowerInnerShared_Mesh", 12, 0.065, 0.245, 0.240, 0.088, 0.022, mat_flower)
    pupil_mesh = make_pupil_gem_mesh("FlowerPupilShared_Mesh", 0.088, mat_pupil)

    flower_origin = Vector((0.0, -0.20, 0.04))
    for side in ("Left", "Right"):
        o_bez = bpy.data.objects.new(f"Flower_{side}_Bezel", bezel_mesh)
        o_bez.location = flower_origin
        bpy.context.collection.objects.link(o_bez)

        o_dom = bpy.data.objects.new(f"Flower_{side}_Dome", dome_mesh)
        o_dom.location = flower_origin
        bpy.context.collection.objects.link(o_dom)

        o_out = bpy.data.objects.new(f"Flower_{side}_Outer", outer_ring_mesh)
        o_out.location = flower_origin + Vector((0.0, -0.02, 0.0))
        bpy.context.collection.objects.link(o_out)

        o_in = bpy.data.objects.new(f"Flower_{side}_Inner", inner_ring_mesh)
        o_in.location = flower_origin + Vector((0.0, -0.04, 0.0))
        bpy.context.collection.objects.link(o_in)

        o_pup = bpy.data.objects.new(f"Flower_{side}_Pupil", pupil_mesh)
        o_pup.location = flower_origin + Vector((0.0, -0.07, 0.0))
        bpy.context.collection.objects.link(o_pup)

    build_starburst_mesh("Flower_Starburst", mat_pupil)

    quartz_specs = [
        ((0.34, -0.02, 0.28), (0.12, -0.08, 0.99), 0.72, 0.100, 0.20),
        ((0.54, -0.06, 0.20), (0.72, -0.14, 0.67), 0.70, 0.096, 0.55),
        ((0.20, -0.04, 0.30), (-0.06, -0.10, 0.99), 0.56, 0.078, 0.90),
        ((0.44, 0.06, 0.26), (0.36, 0.10, 0.92), 0.60, 0.082, 1.35),
        ((0.48, -0.10, 0.24), (0.48, -0.26, 0.84), 0.52, 0.072, 0.40),
        ((0.68, 0.04, 0.14), (0.85, 0.08, 0.52), 0.56, 0.074, 1.10),
        ((0.08, -0.02, 0.32), (-0.20, -0.10, 0.97), 0.46, 0.064, 0.75),
        ((0.28, 0.10, 0.28), (0.10, 0.24, 0.96), 0.50, 0.068, 1.80),
        ((0.64, -0.12, 0.12), (0.74, -0.30, 0.60), 0.46, 0.062, 2.10),
        ((0.38, -0.12, 0.26), (0.22, -0.32, 0.92), 0.46, 0.062, 0.15),
        ((0.76, -0.04, 0.08), (0.91, -0.08, 0.40), 0.46, 0.058, 1.55),
        ((-0.02, 0.04, 0.33), (-0.30, 0.06, 0.95), 0.38, 0.054, 2.40),
        ((0.16, -0.12, 0.28), (-0.04, -0.32, 0.94), 0.40, 0.054, 0.60),
        ((0.52, 0.12, 0.20), (0.52, 0.32, 0.79), 0.46, 0.058, 1.05),
        ((0.84, -0.06, 0.02), (0.94, -0.12, 0.30), 0.40, 0.050, 0.80),
        ((0.26, -0.08, 0.32), (0.04, -0.18, 0.98), 0.62, 0.076, 1.50),
        ((0.42, -0.02, 0.26), (0.54, -0.06, 0.84), 0.64, 0.080, 2.05),
        ((0.60, -0.02, 0.16), (0.80, -0.04, 0.60), 0.58, 0.070, 0.30),
        ((0.14, 0.06, 0.30), (-0.10, 0.18, 0.98), 0.48, 0.062, 1.15),
        ((0.34, 0.12, 0.24), (0.28, 0.28, 0.92), 0.52, 0.064, 0.70),
        ((0.72, 0.06, 0.08), (0.88, 0.16, 0.44), 0.44, 0.054, 1.95),
        ((0.54, -0.14, 0.16), (0.62, -0.34, 0.70), 0.42, 0.052, 2.60),
        ((0.02, -0.06, 0.32), (-0.24, -0.16, 0.96), 0.40, 0.052, 0.45),
        ((0.88, -0.08, -0.04), (0.96, -0.14, 0.22), 0.34, 0.046, 1.25),
    ]
    for idx, (root, direction, length, rad, roll) in enumerate(quartz_specs):
        build_beveled_quartz_prism(f"Crystal_Bank_{idx:02d}", root, direction, length, rad, roll, mat_quartz)

    # 12 thin-neck-to-thick-curl liquid splash ribbons that arch out and curl back into drops (zero cones)
    splash_specs = [
        ((-1.24, -0.14, 0.12), [(-1.24, -0.14, 0.12), (-1.56, -0.22, 0.42), (-1.84, -0.20, 0.24), (-1.82, -0.16, -0.12), (-1.62, -0.14, -0.28)], 0.078),
        ((-1.10, -0.14, -0.18), [(-1.10, -0.14, -0.18), (-1.48, -0.24, -0.26), (-1.72, -0.22, -0.52), (-1.56, -0.18, -0.78), (-1.30, -0.16, -0.74)], 0.074),
        ((-0.86, -0.16, 0.34), [(-0.86, -0.16, 0.34), (-1.14, -0.24, 0.68), (-1.48, -0.22, 0.72), (-1.68, -0.18, 0.48), (-1.58, -0.16, 0.26)], 0.068),
        ((1.06, -0.14, 0.08), [(1.06, -0.14, 0.08), (1.42, -0.22, 0.38), (1.72, -0.20, 0.18), (1.70, -0.16, -0.16), (1.50, -0.14, -0.32)], 0.076),
        ((0.98, -0.14, -0.22), [(0.98, -0.14, -0.22), (1.36, -0.24, -0.34), (1.58, -0.22, -0.62), (1.42, -0.18, -0.84), (1.16, -0.16, -0.78)], 0.072),
        ((-0.48, -0.18, -0.50), [(-0.48, -0.18, -0.50), (-0.72, -0.26, -0.78), (-0.68, -0.24, -1.02), (-0.44, -0.20, -1.06)], 0.068),
        ((0.16, -0.18, -0.52), [(0.16, -0.18, -0.52), (0.38, -0.26, -0.80), (0.36, -0.24, -1.04), (0.14, -0.20, -1.06)], 0.068),
        ((0.64, -0.16, -0.40), [(0.64, -0.16, -0.40), (0.96, -0.24, -0.62), (1.02, -0.22, -0.88), (0.82, -0.18, -0.96)], 0.066),
        ((-0.36, -0.16, 0.48), [(-0.36, -0.16, 0.48), (-0.56, -0.24, 0.80), (-0.86, -0.22, 0.88), (-1.04, -0.18, 0.72)], 0.064),
        ((-0.78, -0.16, -0.38), [(-0.78, -0.16, -0.38), (-1.10, -0.24, -0.58), (-1.16, -0.22, -0.86), (-0.94, -0.18, -0.94)], 0.066),
        ((-1.32, -0.10, -0.02), [(-1.32, -0.10, -0.02), (-1.70, -0.18, 0.06), (-1.96, -0.16, -0.14), (-1.84, -0.14, -0.38)], 0.070),
        ((1.18, -0.10, -0.06), [(1.18, -0.10, -0.06), (1.58, -0.18, 0.02), (1.84, -0.16, -0.18), (1.72, -0.14, -0.42)], 0.070),
    ]
    for idx, (piv, pts, tip_r) in enumerate(splash_specs):
        build_curved_liquid_arc(f"Liquid_Arc_{idx:02d}", piv, pts, tip_r, mat_bead)

    build_beads(mat_bead)

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_attributes=False,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )

    total_tris = sum(len(m.polygons) for m in bpy.data.meshes)
    total_verts = sum(len(m.vertices) for m in bpy.data.meshes)
    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"EXPORTED {OUT_PATH}: {size_kb:.1f} KB | unique mesh verts={total_verts} polys={total_tris} | objects={len(bpy.data.objects)}")


if __name__ == "__main__":
    main()
