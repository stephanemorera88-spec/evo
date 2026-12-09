"""Procedural geometry: Mandelbulb, Romanesco-style rosettes, logarithmic spirals and IFS crystal trees."""

import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion


GOLDEN_ANGLE = math.pi * (3.0 - math.sqrt(5.0))


def link_object(obj, collection=None):
    """Link an object to the requested collection (or the active scene collection)."""
    target = collection if collection is not None else bpy.context.scene.collection
    if obj.name not in target.objects:
        target.objects.link(obj)
    return obj


def set_smooth_shading(obj, smooth=True):
    """Apply smooth or flat shading across all mesh polygons."""
    if obj.type != 'MESH':
        return
    obj.data.polygons.foreach_set('use_smooth', [smooth] * len(obj.data.polygons))


def assign_material(obj, material):
    """Assign a single material slot to a mesh or curve object."""
    if material is None:
        return
    if len(obj.data.materials) == 0:
        obj.data.materials.append(material)
    else:
        obj.data.materials[0] = material


def create_mesh_object(name, bm, material=None, collection=None, smooth=True, recalc_normals=True):
    """Convert a bmesh into a linked Blender object and free the bmesh."""
    if recalc_normals and len(bm.faces) > 0:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    link_object(obj, collection)
    assign_material(obj, material)
    set_smooth_shading(obj, smooth)
    return obj


def _mandelbulb_de_and_trap(points, power=8.0, iterations=8, julia_c=None):
    """Vectorized 3D Mandelbulb / Julia distance estimator + orbit trap."""
    z = points.copy()
    c = np.broadcast_to(np.asarray(julia_c, dtype=np.float32), points.shape) if julia_c is not None else points
    n = points.shape[0]
    dr = np.ones(n, dtype=np.float32)
    trap = np.full(n, 4.0, dtype=np.float32)
    plane_trap = np.full(n, 4.0, dtype=np.float32)

    for _ in range(iterations):
        r = np.linalg.norm(z, axis=1)
        active = r < 2.2
        if not np.any(active):
            break

        za = z[active]
        ra = np.maximum(r[active], 1e-6)
        trap[active] = np.minimum(trap[active], ra)
        # The cross-plane orbit trap gives the banding used for the filigree colour.
        p_dist = np.minimum(np.abs(za[:, 0]), np.minimum(np.abs(za[:, 1]), np.abs(za[:, 2])))
        plane_trap[active] = np.minimum(plane_trap[active], p_dist)

        theta = np.arccos(np.clip(za[:, 2] / ra, -1.0, 1.0)) * power
        phi = np.arctan2(za[:, 1], za[:, 0]) * power

        dr[active] = (ra ** (power - 1.0)) * power * dr[active] + 1.0
        zr = ra ** power
        sin_t = np.sin(theta)

        z_new = np.empty_like(za)
        z_new[:, 0] = zr * sin_t * np.cos(phi) + c[active, 0]
        z_new[:, 1] = zr * sin_t * np.sin(phi) + c[active, 1]
        z_new[:, 2] = zr * np.cos(theta) + c[active, 2]
        z[active] = z_new

    r_final = np.maximum(np.linalg.norm(z, axis=1), 1e-6)
    de = 0.5 * np.log(np.maximum(r_final, 1.0 + 1e-6)) * r_final / np.maximum(dr, 1e-6)
    return de, trap, plane_trap


def create_mandelbulb_mesh(
    name,
    location=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
    rotation_euler=(0.0, 0.0, 0.0),
    power=8.0,
    subdivisions=6,
    march_steps=44,
    iterations=8,
    julia_c=None,
    carve_portal=None,
    material=None,
    collection=None,
):
    """Generate a Mandelbulb or Julia mesh with orbit-trap attributes."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    vert_count = len(mesh.vertices)
    dirs = np.empty(vert_count * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', dirs)
    dirs = dirs.reshape((vert_count, 3))
    dirs /= np.maximum(np.linalg.norm(dirs, axis=1, keepdims=True), 1e-6)

    r_curr = np.full(vert_count, 1.46, dtype=np.float32)
    active = np.ones(vert_count, dtype=bool)

    for _ in range(march_steps):
        if not np.any(active):
            break
        pts = dirs[active] * r_curr[active, None]
        de, _, _ = _mandelbulb_de_and_trap(pts, power=power, iterations=iterations, julia_c=julia_c)
        step = np.clip(de * 0.64, 0.0004, 0.12)
        r_next = np.maximum(r_curr[active] - step, 0.44)
        hit = (de < 0.0020) | (r_next <= 0.441)

        r_curr[active] = r_next
        active_idx = np.flatnonzero(active)
        active[active_idx[hit]] = False

    surf_pts = dirs * r_curr[:, None]
    _, trap_r, trap_p = _mandelbulb_de_and_trap(surf_pts, power=power, iterations=iterations, julia_c=julia_c)

    sc = np.asarray(scale, dtype=np.float32)
    coords = surf_pts * sc[None, :]

    if carve_portal is not None:
        px, py, pz = carve_portal['center']
        pr = carve_portal['radius']
        depth = carve_portal['depth']
        dx = (coords[:, 0] - px) / pr
        dz = (coords[:, 2] - pz) / (pr * 0.96)
        front_mask = np.clip((-coords[:, 1] - 0.02) / 0.50, 0.0, 1.0)
        radial = np.clip(1.0 - (dx * dx + dz * dz), 0.0, 1.0)
        coords[:, 1] += depth * (radial ** 1.35) * front_mask

    mesh.vertices.foreach_set('co', coords.ravel())
    mesh.update()

    r_lo, r_hi = float(np.percentile(r_curr, 4)), float(np.percentile(r_curr, 97))
    r_norm = np.clip((r_curr - r_lo) / max(1e-4, r_hi - r_lo), 0.0, 1.0)

    t_lo, t_hi = float(np.percentile(trap_r, 4)), float(np.percentile(trap_r, 96))
    t_norm = np.clip((trap_r - t_lo) / max(1e-4, t_hi - t_lo), 0.0, 1.0)

    # Plane-trap value, used by the material for the gold and cyan bands.
    p_lo, p_hi = float(np.percentile(trap_p, 4)), float(np.percentile(trap_p, 92))
    p_norm = 1.0 - np.clip((trap_p - p_lo) / max(1e-4, p_hi - p_lo), 0.0, 1.0)

    rgba = np.empty((vert_count, 4), dtype=np.float32)
    rgba[:, 0] = t_norm
    rgba[:, 1] = r_norm
    rgba[:, 2] = np.clip(p_norm * 0.72 + (1.0 - r_norm) * 0.28, 0.0, 1.0)
    rgba[:, 3] = 1.0

    attr = mesh.color_attributes.new(name='fractal_trap', type='FLOAT_COLOR', domain='POINT')
    attr.data.foreach_set('color', rgba.ravel())

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    obj.rotation_euler = rotation_euler
    link_object(obj, collection)
    assign_material(obj, material)
    set_smooth_shading(obj, True)
    return obj


def _append_faceted_cone(bm, base_pos, axis, length, radius, sides=6, twist=0.0):
    """Append a sharp faceted pyramid/cone bud into a bmesh (Romanesco / fractal floret)."""
    d = axis.normalized()
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(d)
    rot = quat.to_matrix().to_4x4()

    ring = []
    for i in range(sides):
        ang = (2.0 * math.pi * i) / sides + twist
        p = base_pos + (rot @ Vector((radius * math.cos(ang), radius * math.sin(ang), 0.0)))
        ring.append(bm.verts.new(p))

    apex = bm.verts.new(base_pos + d * length)
    base_c = bm.verts.new(base_pos)

    for i in range(sides):
        nxt = (i + 1) % sides
        bm.faces.new((ring[nxt], ring[i], base_c))
        bm.faces.new((ring[i], ring[nxt], apex))


def create_romanesco_rosette(
    name,
    center=(0.0, 0.0, 0.0),
    facing=(0.0, -1.0, 0.0),
    outer_radius=0.38,
    bud_count=34,
    sub_buds=9,
    dome_depth=0.22,
    sides=5,
    material=None,
    collection=None,
):
    """Build a self-similar Romanesco-style rosette on a Fibonacci spiral.

    Places `bud_count` primary buds in a golden-angle Fibonacci phyllotaxis spiral,
    and recursively populates each primary bud with `sub_buds` micro-spiral cones.
    """
    bm = bmesh.new()
    origin = Vector(center)
    fwd = Vector(facing).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(fwd.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = fwd.cross(ref).normalized()
    v = fwd.cross(u).normalized()

    for i in range(bud_count):
        frac = (i + 0.5) / bud_count
        ang = i * GOLDEN_ANGLE
        r = outer_radius * math.sqrt(frac)
        # A parabolic dome lifts the centre toward the camera.
        z_dome = dome_depth * (1.0 - frac * 0.85)
        radial_dir = u * math.cos(ang) + v * math.sin(ang)
        bud_pos = origin + radial_dir * r + fwd * z_dome

        # Tilt each bud outward as radial distance grows.
        tilt = 0.65 * math.sqrt(frac)
        bud_axis = (fwd * math.cos(tilt) + radial_dir * math.sin(tilt)).normalized()
        bud_scale = outer_radius * (0.28 - 0.14 * frac)
        bud_len = bud_scale * 1.45
        bud_rad = bud_scale * 0.52

        _append_faceted_cone(bm, bud_pos, bud_axis, bud_len, bud_rad, sides=sides, twist=ang)

        # Second level: small cones spiralling up each primary bud.
        if sub_buds > 0:
            bu = bud_axis.cross(ref if abs(bud_axis.dot(ref)) < 0.9 else u).normalized()
            bv = bud_axis.cross(bu).normalized()
            for j in range(sub_buds):
                s_frac = (j + 0.5) / sub_buds
                s_ang = j * GOLDEN_ANGLE + ang
                s_rad_dir = bu * math.cos(s_ang) + bv * math.sin(s_ang)
                s_height = bud_len * (0.14 + 0.68 * s_frac)
                s_offset = bud_rad * (1.0 - 0.78 * s_frac)
                s_pos = bud_pos + bud_axis * s_height + s_rad_dir * s_offset
                s_axis = (bud_axis * 0.65 + s_rad_dir * 0.76).normalized()
                s_size = bud_rad * (0.50 - 0.24 * s_frac)
                _append_faceted_cone(bm, s_pos, s_axis, s_size * 1.35, s_size * 0.46, sides=sides, twist=s_ang)

    return create_mesh_object(name, bm, material=material, collection=collection, smooth=False)


def _append_tapered_segment(bm, p0, p1, r0, r1, sides=6, prev_ring=None):
    """Append a tapered tubular segment into a bmesh."""
    vec = p1 - p0
    length = vec.length
    if length < 1e-5:
        return prev_ring

    tangent = vec / length
    ref = Vector((0.0, 0.0, 1.0)) if abs(tangent.z) < 0.92 else Vector((0.0, 1.0, 0.0))
    u = tangent.cross(ref).normalized()
    v = tangent.cross(u).normalized()

    if prev_ring is None:
        ring0 = [
            bm.verts.new(p0 + (u * math.cos(2.0 * math.pi * i / sides) + v * math.sin(2.0 * math.pi * i / sides)) * r0)
            for i in range(sides)
        ]
    else:
        ring0 = prev_ring

    ring1 = [
        bm.verts.new(p1 + (u * math.cos(2.0 * math.pi * i / sides) + v * math.sin(2.0 * math.pi * i / sides)) * r1)
        for i in range(sides)
    ]

    for i in range(sides):
        nxt = (i + 1) % sides
        bm.faces.new((ring0[i], ring0[nxt], ring1[nxt], ring1[i]))

    return ring1


def _append_cap(bm, ring, tip_pos):
    """Cap the terminal tip of a tapered tubular strand."""
    tip = bm.verts.new(tip_pos)
    n = len(ring)
    for i in range(n):
        nxt = (i + 1) % n
        bm.faces.new((ring[i], ring[nxt], tip))


def create_logarithmic_spiral_wings(
    name,
    spiral_specs,
    material=None,
    collection=None,
):
    """Build recursive logarithmic spiral wings.

    Each item in `spiral_specs` is a dict:
      origin: (x, y, z)
      side_sign: -1.0 or +1.0
      initial_angle: start elevation angle in radians
      sweep_turns: total curl angle in radians (positive curls up/inward, negative curls down/inward)
      step_len: initial arc step length
      decay: per-step length & radius shrink factor (e.g. 0.935 -> tight golden spiral)
      radius: starting tube radius
      steps: number of arc segments along the main spiral
      sub_depth: recursion depth for self-similar curling child spirals (1 or 2)
      florets: whether to line the spiral ridge with faceted Romanesco crystal buds
    """
    bm = bmesh.new()

    def _draw_spiral(origin, side_sign, start_angle, sweep_total, step_len, decay, radius, steps, depth, florets):
        curr = Vector(origin)
        ang = start_angle
        d_ang = sweep_total / max(1, steps)
        seg_l = step_len
        curr_r = radius
        ring = None

        for s in range(steps):
            frac = s / max(1, steps - 1)
            # The sweep lies mostly in the X-Z plane with some Y curvature.
            dx = side_sign * math.cos(ang)
            dz = math.sin(ang)
            dy = 0.16 * math.sin(frac * math.pi * 1.4) * (1.0 - 0.5 * depth)
            direction = Vector((dx, dy, dz)).normalized()

            nxt = curr + direction * seg_l
            nxt_r = curr_r * (0.94 if depth == 0 else 0.91)
            ring = _append_tapered_segment(bm, curr, nxt, curr_r, nxt_r, sides=7 if depth == 0 else 5, prev_ring=ring)

            # Outward normal in the X-Z plane, for placing child spirals and florets.
            out_dir = Vector((-side_sign * math.sin(ang), -0.18, math.cos(ang))).normalized()
            if sweep_total < 0.0:
                out_dir = Vector((side_sign * math.sin(ang), -0.18, -math.cos(ang))).normalized()

            # Child spirals along the main arc.
            if depth > 0 and s >= 2 and s < steps - 4 and s % 3 == 0:
                child_sweep = sweep_total * (0.85 if (s // 3) % 2 == 0 else -0.78)
                child_ang = ang + (0.58 if child_sweep > 0 else -0.58)
                _draw_spiral(
                    nxt,
                    side_sign,
                    child_ang,
                    child_sweep,
                    seg_l * 0.62,
                    decay * 0.985,
                    nxt_r * 0.72,
                    max(10, int(steps * 0.56)),
                    depth - 1,
                    florets and (depth > 1),
                )

            # Faceted florets along the spiral ridge.
            if florets and s % 2 == 0 and s < steps - 2:
                bud_dir = (out_dir * 0.72 + direction * 0.42 + Vector((0.0, -0.22, 0.0))).normalized()
                bud_len = curr_r * 2.9 + seg_l * 0.55
                bud_rad = curr_r * 0.92
                _append_faceted_cone(bm, nxt, bud_dir, bud_len, bud_rad, sides=5, twist=s * GOLDEN_ANGLE)

            curr = nxt
            curr_r = nxt_r
            seg_l *= decay
            # Curvature increases toward the end so the tip coils in.
            ang += d_ang * (0.55 + 1.15 * frac)

        if ring is not None:
            _append_cap(bm, ring, curr + Vector((side_sign * math.cos(ang), 0.0, math.sin(ang))) * (curr_r * 1.4))

    for spec in spiral_specs:
        _draw_spiral(
            origin=spec['origin'],
            side_sign=spec['side_sign'],
            start_angle=spec['initial_angle'],
            sweep_total=spec['sweep_turns'],
            step_len=spec['step_len'],
            decay=spec.get('decay', 0.93),
            radius=spec['radius'],
            steps=spec.get('steps', 28),
            depth=spec.get('sub_depth', 2),
            florets=spec.get('florets', True),
        )

    return create_mesh_object(name, bm, material=material, collection=collection, smooth=True)


def _append_crystal_prism(bm, origin, direction, length, radius, sides=6, taper=0.66, tip_ratio=0.36, twist=0.0):
    """Append a faceted hexagonal (or 4-sided barb) crystal spire into a bmesh."""
    dir_vec = direction.normalized()
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(dir_vec)
    rot_mat = quat.to_matrix().to_4x4()
    shaft_len = length * (1.0 - tip_ratio)

    base_ring = []
    shoulder_ring = []
    for i in range(sides):
        angle = (2.0 * math.pi * i) / sides + twist
        asym = 1.0 + 0.06 * math.sin(angle * 2.0 + length * 3.1)
        bx = radius * asym * math.cos(angle)
        by = radius * asym * math.sin(angle)
        sx = radius * taper * asym * math.cos(angle + 0.03)
        sy = radius * taper * asym * math.sin(angle + 0.03)
        base_ring.append(bm.verts.new(origin + (rot_mat @ Vector((bx, by, 0.0)))))
        shoulder_ring.append(bm.verts.new(origin + (rot_mat @ Vector((sx, sy, shaft_len)))))

    apex = bm.verts.new(origin + (rot_mat @ Vector((radius * 0.05, -radius * 0.04, length))))
    base_c = bm.verts.new(origin)

    for i in range(sides):
        nxt = (i + 1) % sides
        bm.faces.new((base_ring[nxt], base_ring[i], base_c))
        bm.faces.new((base_ring[i], base_ring[nxt], shoulder_ring[nxt], shoulder_ring[i]))
        bm.faces.new((shoulder_ring[i], shoulder_ring[nxt], apex))


def create_fractal_crystal_cluster(
    name,
    roots,
    max_depth=2,
    sides=6,
    taper=0.64,
    tip_ratio=0.38,
    length_decay=0.52,
    radius_decay=0.50,
    children_per_node=3,
    spread_rad=0.58,
    bevel_width=0.004,
    material=None,
    collection=None,
):
    """Build a self-similar recursive fractal crystal cluster in a single merged mesh."""
    bm = bmesh.new()

    def _spawn(origin, direction, length, radius, twist, depth):
        d = direction.normalized()
        _append_crystal_prism(
            bm, origin, d, length, radius, sides=sides, taper=taper, tip_ratio=tip_ratio, twist=twist
        )
        if depth >= max_depth:
            return

        ref = Vector((0.0, 1.0, 0.0)) if abs(d.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        u = d.cross(ref).normalized()
        v = d.cross(u).normalized()

        count = children_per_node if depth == 0 else max(2, children_per_node - 1)
        for k in range(count):
            az = twist + k * GOLDEN_ANGLE * 1.4 + depth * 0.9
            radial = (u * math.cos(az) + v * math.sin(az)).normalized()
            h_frac = 0.22 + 0.44 * ((k + 0.5) / count)
            child_orig = origin + d * (length * h_frac) + radial * (radius * 0.42)
            child_dir = (d * math.cos(spread_rad) + radial * math.sin(spread_rad)).normalized()
            scale_jit = 0.88 + 0.22 * ((k % 2) * 0.6)
            _spawn(
                child_orig,
                child_dir,
                length * length_decay * scale_jit,
                radius * radius_decay * scale_jit,
                az + 0.4,
                depth + 1,
            )

    for orig, direc, length, radius, twist in roots:
        _spawn(Vector(orig), Vector(direc), length, radius, twist, 0)

    obj = create_mesh_object(name, bm, material=material, collection=collection, smooth=False)
    if bevel_width > 0.0:
        bev = obj.modifiers.new(name="Bevel", type='BEVEL')
        bev.width = bevel_width
        bev.segments = 1
        bev.limit_method = 'ANGLE'
        bev.angle_limit = math.radians(24.0)
    return obj


def create_sacred_mandala_ring(
    name,
    center=(0.0, 0.0, 0.0),
    radius=0.55,
    petals=12,
    tube_radius=0.014,
    z_squash=0.92,
    wave_amp=0.06,
    wave_freq=6,
    material=None,
    collection=None,
):
    """Build a sinusoidal ring with faceted nodes."""
    bm = bmesh.new()
    cx, cy, cz = center
    steps = petals * 8
    pts = []

    for i in range(steps):
        ang = (2.0 * math.pi * i) / steps
        r = radius + wave_amp * math.cos(ang * wave_freq)
        y_off = 0.04 * math.sin(ang * wave_freq)
        pts.append(Vector((cx + r * math.cos(ang), cy + y_off, cz + r * z_squash * math.sin(ang))))

    ring = None
    first_ring = None
    for i in range(steps):
        p0 = pts[i]
        p1 = pts[(i + 1) % steps]
        ring = _append_tapered_segment(bm, p0, p1, tube_radius, tube_radius, sides=6, prev_ring=ring)
        if i == 0:
            first_ring = ring

    # Outward-pointing buds at each petal peak.
    for k in range(petals):
        ang = (2.0 * math.pi * k) / petals
        r = radius + wave_amp * math.cos(ang * wave_freq)
        pos = Vector((cx + r * math.cos(ang), cy, cz + r * z_squash * math.sin(ang)))
        rad_dir = Vector((math.cos(ang), -0.18, math.sin(ang))).normalized()
        _append_faceted_cone(bm, pos, rad_dir, tube_radius * 5.2, tube_radius * 1.9, sides=5, twist=ang)

    return create_mesh_object(name, bm, material=material, collection=collection, smooth=True)
