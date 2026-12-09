"""Builds the EVO creature: Mandelbulb body, rosette heart, spiral wings and crystal crown."""

import math

from lib.geometry import (
    create_fractal_crystal_cluster,
    create_logarithmic_spiral_wings,
    create_mandelbulb_mesh,
    create_romanesco_rosette,
    create_sacred_mandala_ring,
)
from lib.scene_setup import ensure_collection


BASE_COLLECTION_NAME = "BaseEVO"


def _build_jeweled_mandelbulb(material, collection):
    """Build the symmetrical power-8 Mandelbulb body."""
    return create_mandelbulb_mesh(
        "EVO_JeweledMandelbulb",
        location=(0.0, 0.14, 0.02),
        scale=(0.86, 0.64, 0.72),
        rotation_euler=(math.radians(8.0), 0.0, math.radians(22.5)),
        power=8.0,
        subdivisions=6,
        march_steps=44,
        iterations=8,
        carve_portal={
            'center': (0.0, -0.22, 0.02),
            'radius': 0.44,
            'depth': 0.36,
        },
        material=material,
        collection=collection,
    )


def _build_romanesco_heart(core_mat, filigree_mat, collection):
    """Build the emissive heart rosette and its bezel ring."""
    core_pos = (0.0, -0.32, 0.02)

    rosette = create_romanesco_rosette(
        "EVO_RomanescoHeart",
        center=core_pos,
        facing=(0.0, -1.0, 0.0),
        outer_radius=0.33,
        bud_count=34,
        sub_buds=8,
        dome_depth=0.20,
        sides=5,
        material=core_mat,
        collection=collection,
    )

    # Bezel ring around the rosette.
    bezel_inner = create_sacred_mandala_ring(
        "EVO_HeartMandalaInner",
        center=(0.0, -0.34, 0.02),
        radius=0.36,
        petals=12,
        tube_radius=0.013,
        z_squash=1.0,
        wave_amp=0.026,
        wave_freq=6,
        material=filigree_mat,
        collection=collection,
    )
    bezel_outer = create_sacred_mandala_ring(
        "EVO_HeartMandalaOuter",
        center=(0.0, -0.26, 0.02),
        radius=0.50,
        petals=16,
        tube_radius=0.010,
        z_squash=0.96,
        wave_amp=0.036,
        wave_freq=8,
        material=filigree_mat,
        collection=collection,
    )

    return core_pos, [rosette, bezel_inner, bezel_outer]


def _build_logarithmic_spiral_wings(wing_mat, collection):
    """Build the symmetrical logarithmic spiral wings."""
    specs = []
    for side_sign in (-1.0, 1.0):
        # Upper spiral, curling inward.
        specs.append({
            'origin': (side_sign * 0.56, 0.04, 0.16),
            'side_sign': side_sign,
            'initial_angle': 0.42,
            'sweep_turns': 4.6,
            'step_len': 0.155,
            'decay': 0.922,
            'radius': 0.046,
            'steps': 30,
            'sub_depth': 2,
            'florets': True,
        })
        # Middle spiral, wide, curling downward.
        specs.append({
            'origin': (side_sign * 0.62, 0.08, -0.02),
            'side_sign': side_sign,
            'initial_angle': -0.08,
            'sweep_turns': -4.4,
            'step_len': 0.145,
            'decay': 0.920,
            'radius': 0.038,
            'steps': 28,
            'sub_depth': 2,
            'florets': True,
        })
        # Lower spiral, curling under the body.
        specs.append({
            'origin': (side_sign * 0.36, 0.10, -0.44),
            'side_sign': side_sign,
            'initial_angle': -0.78,
            'sweep_turns': 3.6,
            'step_len': 0.095,
            'decay': 0.915,
            'radius': 0.028,
            'steps': 22,
            'sub_depth': 1,
            'florets': True,
        })

    return create_logarithmic_spiral_wings(
        "EVO_LogarithmicSpiralWings",
        spiral_specs=specs,
        material=wing_mat,
        collection=collection,
    )


def _build_sacred_crystal_crown(crystal_mat, collection):
    """Build the symmetrical recursive crystal crown."""
    crown_roots = [
        # Central spire and mirrored crystal clusters
        ((0.00, 0.02, 0.46), (0.00, -0.06, 1.00), 0.78, 0.072, 0.00),
        ((-0.20, 0.04, 0.44), (-0.28, -0.05, 0.96), 0.72, 0.064, 0.45),
        ((0.20, 0.04, 0.44), (0.28, -0.05, 0.96), 0.72, 0.064, -0.45),
        ((-0.40, 0.06, 0.36), (-0.54, -0.02, 0.84), 0.60, 0.054, 0.90),
        ((0.40, 0.06, 0.36), (0.54, -0.02, 0.84), 0.60, 0.054, -0.90),
        ((-0.56, 0.08, 0.26), (-0.74, 0.02, 0.67), 0.46, 0.042, 1.35),
        ((0.56, 0.08, 0.26), (0.74, 0.02, 0.67), 0.46, 0.042, -1.35),
    ]
    return create_fractal_crystal_cluster(
        "EVO_SacredCrystalCrown",
        roots=crown_roots,
        max_depth=2,
        sides=6,
        taper=0.64,
        tip_ratio=0.38,
        length_decay=0.50,
        radius_decay=0.48,
        children_per_node=3,
        spread_rad=0.56,
        bevel_width=0.004,
        material=crystal_mat,
        collection=collection,
    )


def build_base_evo(materials):
    """Build the creature inside the `BaseEVO` collection and return its anchor points."""
    col = ensure_collection(BASE_COLLECTION_NAME)

    _build_jeweled_mandelbulb(materials['obsidian_glass'], col)
    core_pos, _ = _build_romanesco_heart(materials['amber_core'], materials['droplet_glass'], col)
    _build_logarithmic_spiral_wings(materials['wing_membrane'], col)
    _build_sacred_crystal_crown(materials['amethyst_crystal'], col)

    return {
        'collection': col,
        'collection_name': BASE_COLLECTION_NAME,
        'core_pos': core_pos,
    }
