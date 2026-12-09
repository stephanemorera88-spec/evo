"""CLI entrypoint to render EVO's base 3D creature, anatomy map, and Holdout mutations.

Usage:
  blender --background --python blender/render_evo.py -- \\
    --output-dir blender/renders \\
    --preview-dir /path/to/previews \\
    --mutation all \\
    --samples 48
"""

import argparse
import glob
import os
import shutil
import sys

# Ensure blender/ is importable when launched via `blender --python blender/render_evo.py`.
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bpy
import numpy as np

from creature.base_evo import BASE_COLLECTION_NAME, build_base_evo
from creature.mutations import MUTATION_BUILDERS
from lib.materials import create_evo_materials
from lib.scene_setup import (
    set_collection_holdout,
    setup_camera,
    setup_compositing,
    setup_lighting,
    setup_scene,
)


def parse_args():
    """Parse custom arguments passed after `--` to Blender."""
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []

    default_out = os.path.join(SCRIPT_DIR, "renders")
    valid_mutations = ["base", "all"] + list(MUTATION_BUILDERS.keys())

    parser = argparse.ArgumentParser(description="Render EVO 3D creature and mutation passes.")
    parser.add_argument("--output-dir", default=default_out, help="Directory for output PNGs.")
    parser.add_argument("--preview-dir", default=None, help="Optional directory for composited preview PNGs.")
    parser.add_argument("--mutation", default="all", choices=valid_mutations, help="Target pass to render.")
    parser.add_argument("--samples", type=int, default=48, help="Cycles samples per render.")
    parser.add_argument("--width", type=int, default=1600, help="Render width in pixels.")
    parser.add_argument("--height", type=int, default=900, help="Render height in pixels.")
    parser.add_argument("--save-blend", action="store_true", help="Save .blend file for base creature.")
    return parser.parse_args(argv)


def _finalize_anatomy_file(tmp_dir, dst_path):
    """Move Blender's frame-suffixed compositor output PNG to the exact destination path."""
    candidates = sorted(glob.glob(os.path.join(tmp_dir, "*.png")))
    if not candidates:
        raise RuntimeError(f"Compositor did not emit an anatomy PNG in {tmp_dir}")
    shutil.move(candidates[-1], dst_path)
    shutil.rmtree(tmp_dir, ignore_errors=True)


def _composite_preview(base_path, overlay_path, dst_path):
    """Alpha-composite a Holdout mutation PNG over the base albedo PNG using numpy."""
    base_img = bpy.data.images.load(base_path, check_existing=False)
    over_img = bpy.data.images.load(overlay_path, check_existing=False)

    w, h = base_img.size[0], base_img.size[1]
    base_px = np.array(base_img.pixels[:], dtype=np.float32).reshape((h, w, 4))
    over_px = np.array(over_img.pixels[:], dtype=np.float32).reshape((h, w, 4))

    alpha = over_px[:, :, 3:4]
    # Add the emissive bloom over the base, with solid mutation geometry occluding by alpha.
    rgb = np.clip(base_px[:, :, :3] * (1.0 - alpha) + over_px[:, :, :3] * alpha, 0.0, 1.0)
    out_px = np.concatenate([rgb, np.ones((h, w, 1), dtype=np.float32)], axis=2)

    out_img = bpy.data.images.new("EVO_PreviewTmp", width=w, height=h, alpha=False)
    out_img.pixels.foreach_set(out_px.ravel())
    out_img.filepath_raw = dst_path
    out_img.file_format = 'PNG'
    out_img.save()

    bpy.data.images.remove(out_img)
    bpy.data.images.remove(over_img)
    bpy.data.images.remove(base_img)


def render_base(output_dir, preview_dir, width, height, samples, save_blend=False):
    """Render evo_albedo.png and single-pass evo_anatomy.png (R=depth, G=core, B=crystals)."""
    albedo_path = os.path.join(output_dir, "evo_albedo.png")
    anatomy_path = os.path.join(output_dir, "evo_anatomy.png")
    tmp_anat_dir = os.path.join(output_dir, "_anatomy_tmp")
    shutil.rmtree(tmp_anat_dir, ignore_errors=True)
    os.makedirs(tmp_anat_dir, exist_ok=True)

    print("Rendering EVO base creature (albedo + anatomy pass)")
    scene = setup_scene(width=width, height=height, samples=samples, transparent_bg=False)
    materials = create_evo_materials()
    anchors = build_base_evo(materials)

    setup_lighting(core_pos=anchors['core_pos'])
    setup_camera()
    setup_compositing(anatomy_output_dir=tmp_anat_dir, transparent_bg=False)

    if save_blend:
        blend_path = os.path.join(output_dir, "evo_base.blend")
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)
        print(f"Saved blend file: {blend_path}")

    scene.render.filepath = albedo_path
    bpy.ops.render.render(write_still=True)
    _finalize_anatomy_file(tmp_anat_dir, anatomy_path)

    print(f"Done base albedo:  {albedo_path}")
    print(f"Done base anatomy: {anatomy_path}")

    if preview_dir:
        os.makedirs(preview_dir, exist_ok=True)
        shutil.copy2(albedo_path, os.path.join(preview_dir, "evo_albedo.png"))
        shutil.copy2(anatomy_path, os.path.join(preview_dir, "evo_anatomy.png"))

    return albedo_path, anatomy_path


def render_mutation(mutation_name, output_dir, preview_dir, width, height, samples):
    """Render a Holdout-masked 3D mutation RGBA PNG aligned pixel-for-pixel to base_evo."""
    out_path = os.path.join(output_dir, f"mutation_{mutation_name}.png")
    print(f"Rendering EVO Holdout mutation: {mutation_name}")

    scene = setup_scene(width=width, height=height, samples=samples, transparent_bg=True)
    materials = create_evo_materials()
    anchors = build_base_evo(materials)
    MUTATION_BUILDERS[mutation_name](materials, anchors)

    # Mark BaseEVO as Holdout so Cycles computes occlusion and shadowing against the body
    # while the body itself renders as transparent alpha.
    if not set_collection_holdout(BASE_COLLECTION_NAME, holdout=True):
        raise RuntimeError(f"Failed to set Holdout on collection '{BASE_COLLECTION_NAME}'")

    setup_lighting(core_pos=anchors['core_pos'])
    setup_camera()
    setup_compositing(anatomy_output_dir=None, transparent_bg=True)

    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print(f"Done mutation overlay: {out_path}")

    albedo_path = os.path.join(output_dir, "evo_albedo.png")
    if preview_dir and os.path.exists(albedo_path):
        os.makedirs(preview_dir, exist_ok=True)
        preview_path = os.path.join(preview_dir, f"preview_{mutation_name}.png")
        _composite_preview(albedo_path, out_path, preview_path)
        print(f"Done composite preview: {preview_path}")

    return out_path


def main():
    args = parse_args()
    os.makedirs(args.output_dir, exist_ok=True)

    if args.mutation == "all":
        render_base(args.output_dir, args.preview_dir, args.width, args.height, args.samples, save_blend=args.save_blend)
        for name in MUTATION_BUILDERS:
            render_mutation(name, args.output_dir, args.preview_dir, args.width, args.height, args.samples)
    elif args.mutation == "base":
        render_base(args.output_dir, args.preview_dir, args.width, args.height, args.samples, save_blend=args.save_blend)
    else:
        render_mutation(args.mutation, args.output_dir, args.preview_dir, args.width, args.height, args.samples)

    print("EVO Blender render pipeline complete")


if __name__ == "__main__":
    main()
