"""Mutation geometry, rendered with the same camera as base_evo so the passes line up."""

import math

from lib.geometry import (
    create_fractal_crystal_cluster,
    create_logarithmic_spiral_wings,
    create_romanesco_rosette,
    create_sacred_mandala_ring,
)
from lib.scene_setup import ensure_collection


MUTATION_COLLECTION_NAME = "MutationLayer"


def build_chitin_spikes(materials, anchors):
    """Add symmetrical three-generation thorns and spiral barbs."""
    col = ensure_collection(MUTATION_COLLECTION_NAME)
    mat = materials['chitin_spikes']

    thorn_roots = []
    # Radial ring of recursive four-sided thorns around the perimeter.
    angles_deg = [18, 42, 66, 114, 138, 162, 198, 224, 250, 290, 316, 342]
    for idx, deg in enumerate(angles_deg):
        rad = math.radians(deg)
        rx = 0.72 * math.cos(rad)
        rz = 0.02 + 0.58 * math.sin(rad)
        dx = math.cos(rad)
        dz = math.sin(rad)
        thorn_roots.append(((rx, 0.02, rz), (dx, -0.08, dz), 0.58, 0.048, idx * 0.55))

    thorns = create_fractal_crystal_cluster(
        "EVO_ChitinFractalThorns",
        roots=thorn_roots,
        max_depth=2,
        sides=4,
        taper=0.34,
        tip_ratio=0.64,
        length_decay=0.52,
        radius_decay=0.48,
        children_per_node=3,
        spread_rad=0.64,
        bevel_width=0.003,
        material=mat,
        collection=col,
    )

    # Spiral horns above both wings.
    spiral_horns = create_logarithmic_spiral_wings(
        "EVO_ChitinSpiralHorns",
        spiral_specs=[
            {
                'origin': (side * 0.58, -0.06, 0.28),
                'side_sign': side,
                'initial_angle': 0.58,
                'sweep_turns': 3.6,
                'step_len': 0.145,
                'decay': 0.915,
                'radius': 0.032,
                'steps': 24,
                'sub_depth': 1,
                'florets': True,
            }
            for side in (-1.0, 1.0)
        ],
        material=mat,
        collection=col,
    )
    return [thorns, spiral_horns]


def build_magma_veins(materials, anchors):
    """Add emissive recursive spirals and rosettes over the body."""
    col = ensure_collection(MUTATION_COLLECTION_NAME)
    mat = materials['magma_veins']
    cx, cy, cz = anchors['core_pos']

    # Spirals radiating symmetrically from the heart.
    lava_specs = []
    for side in (-1.0, 1.0):
        lava_specs.extend([
            {
                'origin': (side * 0.34, -0.34, 0.12),
                'side_sign': side,
                'initial_angle': 0.36,
                'sweep_turns': 4.4,
                'step_len': 0.135,
                'decay': 0.918,
                'radius': 0.022,
                'steps': 26,
                'sub_depth': 2,
                'florets': False,
            },
            {
                'origin': (side * 0.34, -0.34, -0.10),
                'side_sign': side,
                'initial_angle': -0.22,
                'sweep_turns': -4.0,
                'step_len': 0.125,
                'decay': 0.916,
                'radius': 0.020,
                'steps': 24,
                'sub_depth': 2,
                'florets': False,
            },
        ])

    veins = create_logarithmic_spiral_wings(
        "EVO_MagmaSpiralFractals",
        spiral_specs=lava_specs,
        material=mat,
        collection=col,
    )

    # Emissive ring around the core.
    ring = create_sacred_mandala_ring(
        "EVO_MagmaMandalaRing",
        center=(cx, cy - 0.08, cz),
        radius=0.58,
        petals=16,
        tube_radius=0.015,
        z_squash=0.92,
        wave_amp=0.055,
        wave_freq=8,
        material=mat,
        collection=col,
    )
    return [veins, ring]


def build_vocal_ribcage(materials, anchors):
    """Add concentric rings and Fibonacci petals."""
    col = ensure_collection(MUTATION_COLLECTION_NAME)
    mat = materials['vocal_ribcage']
    cx, cy, cz = anchors['core_pos']

    # Nested rings around the heart and chest, with nodes.
    ring1 = create_sacred_mandala_ring(
        "EVO_VocalMandalaInner",
        center=(cx, cy - 0.14, cz),
        radius=0.44,
        petals=12,
        tube_radius=0.015,
        z_squash=0.96,
        wave_amp=0.035,
        wave_freq=6,
        material=mat,
        collection=col,
    )
    ring2 = create_sacred_mandala_ring(
        "EVO_VocalMandalaMid",
        center=(cx, cy - 0.08, cz),
        radius=0.68,
        petals=18,
        tube_radius=0.014,
        z_squash=0.88,
        wave_amp=0.055,
        wave_freq=9,
        material=mat,
        collection=col,
    )
    ring3 = create_sacred_mandala_ring(
        "EVO_VocalMandalaOuter",
        center=(cx, cy - 0.02, cz),
        radius=0.92,
        petals=24,
        tube_radius=0.011,
        z_squash=0.82,
        wave_amp=0.065,
        wave_freq=12,
        material=mat,
        collection=col,
    )

    # A pair of rosette pods on either side.
    pod_l = create_romanesco_rosette(
        "EVO_VocalGillPod_L",
        center=(-0.62, -0.34, 0.02),
        facing=(-0.35, -0.94, 0.0),
        outer_radius=0.22,
        bud_count=21,
        sub_buds=6,
        dome_depth=0.14,
        sides=5,
        material=mat,
        collection=col,
    )
    pod_r = create_romanesco_rosette(
        "EVO_VocalGillPod_R",
        center=(0.62, -0.34, 0.02),
        facing=(0.35, -0.94, 0.0),
        outer_radius=0.22,
        bud_count=21,
        sub_buds=6,
        dome_depth=0.14,
        sides=5,
        material=mat,
        collection=col,
    )
    return [ring1, ring2, ring3, pod_l, pod_r]


def build_prism_wings(materials, anchors):
    """Add three tiers of logarithmic spiral wings."""
    col = ensure_collection(MUTATION_COLLECTION_NAME)
    mat = materials['prism_wings']

    prism_specs = []
    for side in (-1.0, 1.0):
        prism_specs.extend([
            # High arch
            {
                'origin': (side * 0.56, -0.02, 0.28),
                'side_sign': side,
                'initial_angle': 0.62,
                'sweep_turns': 5.2,
                'step_len': 0.180,
                'decay': 0.924,
                'radius': 0.040,
                'steps': 32,
                'sub_depth': 2,
                'florets': True,
            },
            # Wide double curl, horizontal turning upward
            {
                'origin': (side * 0.66, -0.04, 0.04),
                'side_sign': side,
                'initial_angle': 0.14,
                'sweep_turns': -4.8,
                'step_len': 0.175,
                'decay': 0.922,
                'radius': 0.036,
                'steps': 30,
                'sub_depth': 2,
                'florets': True,
            },
            # Lower spiral
            {
                'origin': (side * 0.54, 0.04, -0.24),
                'side_sign': side,
                'initial_angle': -0.46,
                'sweep_turns': 4.4,
                'step_len': 0.145,
                'decay': 0.918,
                'radius': 0.030,
                'steps': 26,
                'sub_depth': 1,
                'florets': True,
            },
        ])

    wings = create_logarithmic_spiral_wings(
        "EVO_PrismSpiralWings",
        spiral_specs=prism_specs,
        material=mat,
        collection=col,
    )

    # Rosettes at each wing focus.
    rosette_l = create_romanesco_rosette(
        "EVO_PrismRosette_L",
        center=(-1.32, -0.06, 0.30),
        facing=(-0.18, -0.98, 0.08),
        outer_radius=0.26,
        bud_count=26,
        sub_buds=6,
        dome_depth=0.14,
        sides=5,
        material=mat,
        collection=col,
    )
    rosette_r = create_romanesco_rosette(
        "EVO_PrismRosette_R",
        center=(1.32, -0.06, 0.30),
        facing=(0.18, -0.98, 0.08),
        outer_radius=0.26,
        bud_count=26,
        sub_buds=6,
        dome_depth=0.14,
        sides=5,
        material=mat,
        collection=col,
    )
    return [wings, rosette_l, rosette_r]


MUTATION_BUILDERS = {
    'chitin_spikes': build_chitin_spikes,
    'magma_veins': build_magma_veins,
    'vocal_ribcage': build_vocal_ribcage,
    'prism_wings': build_prism_wings,
}
