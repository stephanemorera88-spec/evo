"""Scene, Cycles device, lighting, fixed camera and compositor setup."""

import math
import os
import bpy
from mathutils import Vector


# Locked camera geometry shared by base creature and every Holdout mutation render.
CAMERA_LOCATION = (0.0, -7.2, 0.35)
CAMERA_TARGET = (0.0, 0.0, 0.12)
CAMERA_LENS_MM = 56.0

# Z-depth range around the creature in camera space (camera at y=-7.2, creature in y=[-1.6..+1.6]).
DEPTH_NEAR = 5.3
DEPTH_FAR = 9.0


def clear_scene():
    """Remove all objects, collections and orphan datablocks."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)

    for store in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.lights,
        bpy.data.cameras,
        bpy.data.worlds,
        bpy.data.textures,
        bpy.data.images,
        bpy.data.node_groups,
    ):
        for block in list(store):
            if block.users == 0:
                store.remove(block)


def ensure_collection(name):
    """Get or create a scene-linked collection by name."""
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def set_collection_holdout(collection_name, holdout=True):
    """Toggle Holdout on a collection in the active view layer."""
    root = bpy.context.view_layer.layer_collection
    for child in root.children:
        if child.collection.name == collection_name:
            child.holdout = holdout
            return True
    return False


def _configure_cycles_device(scene):
    """Enable Apple Silicon METAL GPU rendering when available, falling back to CPU."""
    cycles = scene.cycles
    prefs = bpy.context.preferences.addons.get('cycles')
    if prefs is None:
        cycles.device = 'CPU'
        return 'CPU'

    c_prefs = prefs.preferences
    for backend in ('METAL', 'CUDA', 'OPTIX', 'HIP'):
        try:
            c_prefs.compute_device_type = backend
            c_prefs.get_devices()
            gpu_devices = [d for d in c_prefs.devices if d.type == backend]
            if gpu_devices:
                for dev in c_prefs.devices:
                    dev.use = (dev.type == backend)
                cycles.device = 'GPU'
                return backend
        except Exception:
            continue

    cycles.device = 'CPU'
    return 'CPU'


def _ensure_view_layer_aovs(view_layer):
    """Register evo_core and evo_crystal Shader AOVs on the view layer."""
    existing = {aov.name for aov in view_layer.aovs}
    for name in ('evo_core', 'evo_crystal'):
        if name not in existing:
            aov = view_layer.aovs.add()
            aov.name = name
            aov.type = 'VALUE'


def setup_scene(width=1600, height=900, samples=48, transparent_bg=False):
    """Set up a Cycles scene for glass and emission on a dark background."""
    clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    scene.render.engine = 'CYCLES'
    cycles = scene.cycles
    cycles.samples = samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = 0.015
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'

    cycles.max_bounces = 8
    cycles.diffuse_bounces = 3
    cycles.glossy_bounces = 5
    cycles.transmission_bounces = 8
    cycles.transparent_max_bounces = 8
    cycles.volume_bounces = 0
    cycles.sample_clamp_direct = 10.0
    cycles.sample_clamp_indirect = 5.0

    backend = _configure_cycles_device(scene)
    print(f"[EVO Blender] Cycles compute backend: {backend} ({width}x{height} @ {samples} samples)")

    scene.render.film_transparent = transparent_bg
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA' if transparent_bg else 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.image_settings.compression = 15

    # Filmic or AgX keeps the highlights on the emissive core and crystals from clipping.
    for transform in ('AgX', 'Filmic'):
        try:
            scene.view_settings.view_transform = transform
            break
        except Exception:
            continue
    for look in ('AgX - Medium High Contrast', 'Medium High Contrast', 'None'):
        try:
            scene.view_settings.look = look
            break
        except Exception:
            continue
    scene.view_settings.exposure = 0.15

    view_layer = bpy.context.view_layer
    view_layer.use_pass_z = True
    _ensure_view_layer_aovs(view_layer)

    return scene


def setup_camera():
    """Create the fixed perspective camera."""
    scene = bpy.context.scene

    target = bpy.data.objects.new("EVO_CameraTarget", None)
    target.empty_display_type = 'PLAIN_AXES'
    target.location = Vector(CAMERA_TARGET)
    scene.collection.objects.link(target)

    cam_data = bpy.data.cameras.new("EVO_Camera")
    cam_data.type = 'PERSP'
    cam_data.lens = CAMERA_LENS_MM
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 50.0
    cam_data.dof.use_dof = False

    cam = bpy.data.objects.new("EVO_Camera", cam_data)
    cam.location = Vector(CAMERA_LOCATION)
    scene.collection.objects.link(cam)
    scene.camera = cam

    track = cam.constraints.new(type='TRACK_TO')
    track.target = target
    track.track_axis = 'TRACK_NEGATIVE_Z'
    track.up_axis = 'UP_Y'

    return cam


def _add_area_light(name, location, target_pos, energy, color, size_x, size_y, glossy=True):
    """Create an aimed rectangular area light."""
    light_data = bpy.data.lights.new(name=name, type='AREA')
    light_data.energy = energy
    light_data.color = color
    light_data.shape = 'RECTANGLE'
    light_data.size = size_x
    light_data.size_y = size_y

    obj = bpy.data.objects.new(name=name, object_data=light_data)
    obj.location = Vector(location)
    direction = Vector(target_pos) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    obj.visible_glossy = glossy
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _add_point_light(name, location, energy, color, radius=0.18, glossy=True):
    """Create a practical point light (used for EVO's internal amber core bounce)."""
    light_data = bpy.data.lights.new(name=name, type='POINT')
    light_data.energy = energy
    light_data.color = color
    light_data.shadow_soft_size = radius

    obj = bpy.data.objects.new(name=name, object_data=light_data)
    obj.location = Vector(location)
    obj.visible_glossy = glossy
    obj.visible_camera = False
    obj.visible_transmission = False
    bpy.context.scene.collection.objects.link(obj)
    return obj


def setup_lighting(core_pos=(-0.30, -0.18, 0.04)):
    """Set up the rim lights and fill for the glass and crystals."""
    world = bpy.data.worlds.new("EVO_VoidWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    w_nodes = world.node_tree.nodes
    w_links = world.node_tree.links
    w_nodes.clear()

    bg = w_nodes.new('ShaderNodeBackground')
    bg.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1.0)
    bg.inputs['Strength'].default_value = 0.0
    out = w_nodes.new('ShaderNodeOutputWorld')
    w_links.new(bg.outputs['Background'], out.inputs['Surface'])

    focus = CAMERA_TARGET

    # Narrow overhead strip, so the highlights are thin ribbons and not boxes.
    _add_area_light(
        "EVO_KeyBlade",
        location=(-2.2, -1.8, 4.6),
        target_pos=focus,
        energy=360.0,
        color=(0.82, 0.94, 1.0),
        size_x=5.4,
        size_y=0.32,
        glossy=True,
    )

    # Cyan rim from the left and behind.
    _add_area_light(
        "EVO_CyanRim",
        location=(-4.8, 2.6, 2.0),
        target_pos=focus,
        energy=680.0,
        color=(0.24, 0.86, 1.0),
        size_x=0.65,
        size_y=4.4,
        glossy=True,
    )

    # Violet rim from the right and behind, for the crystal refraction.
    _add_area_light(
        "EVO_AmethystRim",
        location=(4.4, 2.4, 3.0),
        target_pos=(0.40, 0.0, 0.80),
        energy=640.0,
        color=(0.74, 0.36, 1.0),
        size_x=0.75,
        size_y=3.6,
        glossy=True,
    )

    # Diffuse-only cool right fill so folded dark glass shows form without rectangular reflections.
    _add_area_light(
        "EVO_RightFill",
        location=(4.2, -3.4, -0.4),
        target_pos=focus,
        energy=130.0,
        color=(0.38, 0.72, 1.0),
        size_x=3.0,
        size_y=2.2,
        glossy=False,
    )

    # Narrow teal rim from below.
    _add_area_light(
        "EVO_UnderRim",
        location=(0.2, 2.2, -3.8),
        target_pos=(0.0, 0.0, -0.35),
        energy=220.0,
        color=(0.14, 0.64, 0.92),
        size_x=4.6,
        size_y=0.35,
        glossy=True,
    )

    # Amber point light inside the core, lighting the glass from within.
    _add_point_light(
        "EVO_HeartLight",
        location=(core_pos[0], core_pos[1] - 0.04, core_pos[2]),
        energy=68.0,
        color=(1.0, 0.42, 0.05),
        radius=0.14,
        glossy=True,
    )


def _create_compositor_tree(scene):
    """Create a compositor node tree compatible with both Blender 4.x and 5.x."""
    if bpy.app.version >= (5, 0, 0):
        scene.use_nodes = True
        tree = bpy.data.node_groups.new("EVO_Compositing", 'CompositorNodeTree')
        scene.compositing_node_group = tree
        out_node = tree.nodes.new('NodeGroupOutput')
        out_node.location = (1100, 0)
        # Ensure the compositor node group exposes an Image output socket.
        if hasattr(tree, 'interface') and len(out_node.inputs) == 0:
            tree.interface.new_socket(
                name='Image',
                in_out='OUTPUT',
                socket_type='NodeSocketColor',
            )
        return tree, out_node, True

    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    out_node = tree.nodes.new('CompositorNodeComposite')
    out_node.location = (1100, 0)
    return tree, out_node, False


def _add_bloom_node(nodes, links, image_socket, threshold=1.15, strength=0.32):
    """Attach a Bloom Glare node that works on Blender 4.x and 5.x."""
    glare = nodes.new('CompositorNodeGlare')
    glare.location = (320, 120)

    if 'Type' in glare.inputs:
        # Blender 5.0 socket-based Glare interface
        glare.inputs['Type'].default_value = 'Bloom'
        if 'Quality' in glare.inputs:
            glare.inputs['Quality'].default_value = 'High'
        if 'Threshold' in glare.inputs:
            glare.inputs['Threshold'].default_value = threshold
        if 'Size' in glare.inputs:
            glare.inputs['Size'].default_value = 0.65
        if 'Strength' in glare.inputs:
            glare.inputs['Strength'].default_value = strength
    else:
        # Blender 4.x property-based Glare interface
        glare.glare_type = 'BLOOM' if 'BLOOM' in glare.bl_rna.properties['glare_type'].enum_items else 'FOG_GLOW'
        glare.quality = 'HIGH'
        glare.threshold = threshold
        glare.mix = -0.65
        glare.size = 7

    links.new(image_socket, glare.inputs['Image'])
    return glare.outputs['Image']


def _configure_file_output(file_out, output_dir, stem):
    """Configure CompositorNodeOutputFile for Blender 4.x or 5.x with raw linear data."""
    if hasattr(file_out.format, 'media_type'):
        file_out.format.media_type = 'IMAGE'
    file_out.format.file_format = 'PNG'
    file_out.format.color_mode = 'RGB'
    file_out.format.color_depth = '8'
    if hasattr(file_out.format, 'color_management'):
        try:
            file_out.format.color_management = 'OVERRIDE'
            file_out.format.view_settings.view_transform = 'Raw'
        except Exception:
            pass

    if hasattr(file_out, 'file_output_items'):
        # Blender 5.x API
        file_out.directory = output_dir
        file_out.file_name = ""
        file_out.file_output_items.clear()
        file_out.file_output_items.new('RGBA', name=stem)
        return file_out.inputs[0]

    # Blender 4.x API
    file_out.base_path = output_dir
    file_out.file_slots[0].path = stem
    return file_out.inputs[0]


def _new_node(nodes, preferred, fallback):
    """Create a compositor node with Blender 5.x preferred type and 4.x fallback."""
    try:
        return nodes.new(preferred)
    except RuntimeError:
        return nodes.new(fallback)


def setup_compositing(anatomy_output_dir=None, transparent_bg=False):
    """Set up emission bloom and, optionally, evo_anatomy.png from the same render pass.

    When `anatomy_output_dir` is set, packs:
      R = inverted normalized Z-depth (1.0 nearest camera, 0.0 farthest / background)
      G = evo_core Shader AOV
      B = evo_crystal Shader AOV
    into a PNG written by the compositor in the same Cycles render pass.
    """
    scene = bpy.context.scene
    tree, out_node, is_v5 = _create_compositor_tree(scene)
    nodes = tree.nodes
    links = tree.links

    rl = nodes.new('CompositorNodeRLayers')
    rl.location = (0, 0)

    bloomed = _add_bloom_node(nodes, links, rl.outputs['Image'])

    if transparent_bg:
        # Keep alpha for the Holdout mutation renders.
        set_alpha = nodes.new('CompositorNodeSetAlpha')
        set_alpha.location = (740, 120)
        links.new(bloomed, set_alpha.inputs['Image'])
        links.new(rl.outputs['Alpha'], set_alpha.inputs['Alpha'])
        final_img = set_alpha.outputs['Image']
    else:
        final_img = bloomed

    target_sock = out_node.inputs[0] if is_v5 else out_node.inputs['Image']
    links.new(final_img, target_sock)

    if anatomy_output_dir is None:
        return None

    os.makedirs(anatomy_output_dir, exist_ok=True)

    # Map camera-space Z depth [DEPTH_NEAR..DEPTH_FAR] -> [1.0..0.0] clamped, masked by Alpha.
    map_range = _new_node(nodes, 'ShaderNodeMapRange', 'CompositorNodeMapRange')
    map_range.location = (320, -240)
    if hasattr(map_range, 'clamp'):
        map_range.clamp = True
    elif hasattr(map_range, 'use_clamp'):
        map_range.use_clamp = True
    map_range.inputs['From Min'].default_value = DEPTH_NEAR
    map_range.inputs['From Max'].default_value = DEPTH_FAR
    map_range.inputs['To Min'].default_value = 1.0
    map_range.inputs['To Max'].default_value = 0.0
    links.new(rl.outputs['Depth'], map_range.inputs['Value'])

    depth_mask = _new_node(nodes, 'ShaderNodeMath', 'CompositorNodeMath')
    depth_mask.operation = 'MULTIPLY'
    depth_mask.location = (540, -240)
    links.new(map_range.outputs[0], depth_mask.inputs[0])
    links.new(rl.outputs['Alpha'], depth_mask.inputs[1])

    combine = nodes.new('CompositorNodeCombineColor')
    combine.location = (780, -320)
    combine.mode = 'RGB'
    links.new(depth_mask.outputs[0], combine.inputs['Red'])

    if 'evo_core' in rl.outputs:
        links.new(rl.outputs['evo_core'], combine.inputs['Green'])
    if 'evo_crystal' in rl.outputs:
        links.new(rl.outputs['evo_crystal'], combine.inputs['Blue'])
    combine.inputs['Alpha'].default_value = 1.0

    file_out = nodes.new('CompositorNodeOutputFile')
    file_out.location = (1040, -320)
    file_out_sock = _configure_file_output(file_out, anatomy_output_dir, "evo_anatomy_")
    links.new(combine.outputs['Image'], file_out_sock)

    return file_out
