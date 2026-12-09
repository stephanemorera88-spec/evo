"""Procedural node materials for EVO: fractal PBR, orbit-trap colouring and Shader AOV masks."""

import bpy


def _init_node_tree(name):
    """Create a fresh node-based material with Principled BSDF and Material Output."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new('ShaderNodeOutputMaterial')
    out.location = (640, 0)

    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location = (240, 0)
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    return mat, nodes, links, bsdf, out


def _set_input(node, names, value):
    """Set the first matching input socket name (handles Blender 4.x/5.x naming)."""
    if isinstance(names, str):
        names = (names,)
    for name in names:
        sock = node.inputs.get(name)
        if sock is not None:
            sock.default_value = value
            return sock
    return None


def _get_input(node, names):
    """Return the first matching input socket on a shader node."""
    if isinstance(names, str):
        names = (names,)
    for name in names:
        sock = node.inputs.get(name)
        if sock is not None:
            return sock
    return None


def _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0):
    """Emit Shader AOV masks used to pack evo_anatomy.png (G=core, B=crystals)."""
    aov_core = nodes.new('ShaderNodeOutputAOV')
    aov_core.aov_name = 'evo_core'
    aov_core.location = (640, -240)
    aov_core.inputs['Value'].default_value = core_value

    aov_crystal = nodes.new('ShaderNodeOutputAOV')
    aov_crystal.aov_name = 'evo_crystal'
    aov_crystal.location = (640, -380)
    aov_crystal.inputs['Value'].default_value = crystal_value


def _add_micro_bump(nodes, links, bsdf, coord_out, scale=28.0, strength=0.08, detail=6.0):
    """Add fine procedural fractal micro-engraving bump."""
    noise = nodes.new('ShaderNodeTexNoise')
    noise.location = (-320, -260)
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = detail
    noise.inputs['Roughness'].default_value = 0.65
    links.new(coord_out, noise.inputs['Vector'])

    bump = nodes.new('ShaderNodeBump')
    bump.location = (-40, -240)
    bump.inputs['Strength'].default_value = strength
    bump.inputs['Distance'].default_value = 0.009
    links.new(noise.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return bump


def mat_obsidian_glass():
    """Mandelbulb material: dark teal ridges with gold and cyan orbit-trap bands."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_JeweledMandelbulb")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-940, 0)

    attr = nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'fractal_trap'
    attr.location = (-940, 260)

    sep_attr = nodes.new('ShaderNodeSeparateColor')
    sep_attr.location = (-720, 260)
    links.new(attr.outputs['Color'], sep_attr.inputs['Color'])

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-720, 460)
    layer_w.inputs['Blend'].default_value = 0.25

    # Colour by orbit trap: gold in the crevices, teal, then near black on the outer domes.
    base_ramp = nodes.new('ShaderNodeValToRGB')
    base_ramp.location = (-360, 220)
    base_ramp.color_ramp.elements[0].position = 0.14
    base_ramp.color_ramp.elements[0].color = (0.72, 0.42, 0.10, 1.0)    # gold
    el1 = base_ramp.color_ramp.elements.new(0.42)
    el1.color = (0.03, 0.28, 0.44, 1.0)                                 # deep jewel teal-enamel
    el2 = base_ramp.color_ramp.elements.new(0.72)
    el2.color = (0.012, 0.06, 0.14, 1.0)                                # abyssal sapphire
    base_ramp.color_ramp.elements[3].position = 0.94
    base_ramp.color_ramp.elements[3].color = (0.005, 0.010, 0.025, 1.0) # dark mirror obsidian
    links.new(sep_attr.outputs['Red'], base_ramp.inputs['Fac'])
    links.new(base_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    # Metallic is high in the crevices and low on the domes.
    met_ramp = nodes.new('ShaderNodeValToRGB')
    met_ramp.location = (-360, -10)
    met_ramp.color_ramp.elements[0].color = (0.85, 0.85, 0.85, 1.0)
    met_ramp.color_ramp.elements[1].color = (0.28, 0.28, 0.28, 1.0)
    links.new(sep_attr.outputs['Red'], met_ramp.inputs['Fac'])
    links.new(met_ramp.outputs['Color'], bsdf.inputs['Metallic'])

    _set_input(bsdf, 'Roughness', 0.10)
    _set_input(bsdf, 'IOR', 1.54)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.025)
    _set_input(bsdf, ('Specular IOR Level', 'Specular'), 0.85)

    # Cyan and violet emission along the plane-trap grooves and grazing edges.
    comb = nodes.new('ShaderNodeMath')
    comb.operation = 'MAXIMUM'
    comb.location = (-440, 440)
    links.new(sep_attr.outputs['Blue'], comb.inputs[0])
    links.new(layer_w.outputs['Facing'], comb.inputs[1])

    em_ramp = nodes.new('ShaderNodeValToRGB')
    em_ramp.location = (-160, 440)
    em_ramp.color_ramp.elements[0].position = 0.56
    em_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    el_e1 = em_ramp.color_ramp.elements.new(0.80)
    el_e1.color = (0.05, 0.44, 0.68, 1.0)
    em_ramp.color_ramp.elements[2].position = 0.96
    em_ramp.color_ramp.elements[2].color = (0.28, 0.86, 1.0, 1.0)
    links.new(comb.outputs['Value'], em_ramp.inputs['Fac'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_ramp.outputs['Color'], em_col)
    _set_input(bsdf, 'Emission Strength', 0.82)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=24.0, strength=0.09, detail=7.0)
    return mat


def mat_wing_membrane():
    """Spiral wing material: blue at the root, turquoise, then violet and gold at the curls."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_SpiralFractalWings")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-940, 0)

    sep = nodes.new('ShaderNodeSeparateXYZ')
    sep.location = (-720, 120)
    links.new(coord.outputs['Object'], sep.inputs['Vector'])

    abs_x = nodes.new('ShaderNodeMath')
    abs_x.operation = 'ABSOLUTE'
    abs_x.location = (-540, 120)
    links.new(sep.outputs['X'], abs_x.inputs[0])

    # Colour runs along the spiral span.
    norm_x = nodes.new('ShaderNodeMapRange')
    norm_x.location = (-360, 120)
    norm_x.clamp = True
    norm_x.inputs['From Min'].default_value = 0.55
    norm_x.inputs['From Max'].default_value = 2.15
    norm_x.inputs['To Min'].default_value = 0.0
    norm_x.inputs['To Max'].default_value = 1.0
    links.new(abs_x.outputs['Value'], norm_x.inputs['Value'])

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-540, 340)
    layer_w.inputs['Blend'].default_value = 0.30

    col_ramp = nodes.new('ShaderNodeValToRGB')
    col_ramp.location = (-100, 140)
    col_ramp.color_ramp.elements[0].position = 0.05
    col_ramp.color_ramp.elements[0].color = (0.02, 0.16, 0.42, 1.0)    # deep sapphire root
    el1 = col_ramp.color_ramp.elements.new(0.45)
    el1.color = (0.04, 0.64, 0.86, 1.0)                                # vivid jewel turquoise
    el2 = col_ramp.color_ramp.elements.new(0.78)
    el2.color = (0.48, 0.22, 0.96, 1.0)                                # electric violet curl
    col_ramp.color_ramp.elements[3].position = 0.98
    col_ramp.color_ramp.elements[3].color = (0.92, 0.58, 0.14, 1.0)    # golden spiral tip
    links.new(norm_x.outputs[0], col_ramp.inputs['Fac'])
    links.new(col_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    _set_input(bsdf, 'Roughness', 0.08)
    _set_input(bsdf, 'Metallic', 0.56)
    _set_input(bsdf, 'IOR', 1.54)
    _set_input(bsdf, ('Transmission Weight', 'Transmission'), 0.28)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.02)

    # Emission follows the edge factor and uses the same palette.
    em_mult = nodes.new('ShaderNodeMix')
    em_mult.data_type = 'RGBA'
    em_mult.blend_type = 'MULTIPLY'
    em_mult.location = (60, 360)
    em_mult.inputs['Factor'].default_value = 1.0
    links.new(col_ramp.outputs['Color'], em_mult.inputs['A'])

    rim_val = nodes.new('ShaderNodeValToRGB')
    rim_val.location = (-180, 380)
    rim_val.color_ramp.elements[0].position = 0.20
    rim_val.color_ramp.elements[0].color = (0.30, 0.30, 0.30, 1.0)
    rim_val.color_ramp.elements[1].position = 0.95
    rim_val.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(layer_w.outputs['Facing'], rim_val.inputs['Fac'])
    links.new(rim_val.outputs['Color'], em_mult.inputs['B'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_mult.outputs['Result'], em_col)
    _set_input(bsdf, 'Emission Strength', 1.25)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=32.0, strength=0.07, detail=6.0)
    return mat


def mat_amber_core():
    """Emissive gold and amber heart rosette (evo_core AOV = 1.0)."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_GoldenRosetteCore")
    _attach_anatomy_aovs(nodes, links, core_value=1.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-920, 0)

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-680, 260)
    layer_w.inputs['Blend'].default_value = 0.35

    noise = nodes.new('ShaderNodeTexNoise')
    noise.location = (-680, 40)
    noise.inputs['Scale'].default_value = 12.0
    noise.inputs['Detail'].default_value = 6.0
    links.new(coord.outputs['Object'], noise.inputs['Vector'])

    mix_f = nodes.new('ShaderNodeMath')
    mix_f.operation = 'MULTIPLY_ADD'
    mix_f.location = (-420, 180)
    mix_f.inputs[1].default_value = 0.45
    links.new(noise.outputs['Fac'], mix_f.inputs[0])
    links.new(layer_w.outputs['Facing'], mix_f.inputs[2])

    # Gold, amber, then copper in the shadowed facets.
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.location = (-160, 200)
    ramp.color_ramp.elements[0].position = 0.16
    ramp.color_ramp.elements[0].color = (0.38, 0.08, 0.005, 1.0)
    el_mid = ramp.color_ramp.elements.new(0.55)
    el_mid.color = (0.98, 0.42, 0.03, 1.0)
    ramp.color_ramp.elements[2].position = 0.92
    ramp.color_ramp.elements[2].color = (1.0, 0.78, 0.18, 1.0)
    links.new(mix_f.outputs['Value'], ramp.inputs['Fac'])

    links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(ramp.outputs['Color'], em_col)

    _set_input(bsdf, 'Emission Strength', 1.85)
    _set_input(bsdf, 'Metallic', 0.72)
    _set_input(bsdf, 'Roughness', 0.14)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=28.0, strength=0.10, detail=6.0)
    return mat


def mat_amethyst_crystal():
    """Amethyst and cyan crystal crown."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_AmethystFractalCrystal")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=1.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-860, 0)

    sep = nodes.new('ShaderNodeSeparateXYZ')
    sep.location = (-640, 160)
    links.new(coord.outputs['Generated'], sep.inputs['Vector'])

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-640, 380)
    layer_w.inputs['Blend'].default_value = 0.26

    grad = nodes.new('ShaderNodeValToRGB')
    grad.location = (-360, 160)
    grad.color_ramp.elements[0].position = 0.05
    grad.color_ramp.elements[0].color = (0.12, 0.015, 0.36, 1.0)
    el_mid = grad.color_ramp.elements.new(0.55)
    el_mid.color = (0.52, 0.10, 0.98, 1.0)
    grad.color_ramp.elements[2].position = 0.94
    grad.color_ramp.elements[2].color = (0.24, 0.80, 1.0, 1.0)
    links.new(sep.outputs['Z'], grad.inputs['Fac'])
    links.new(grad.outputs['Color'], bsdf.inputs['Base Color'])

    _set_input(bsdf, 'Roughness', 0.03)
    _set_input(bsdf, 'Metallic', 0.22)
    _set_input(bsdf, 'IOR', 1.64)
    _set_input(bsdf, ('Transmission Weight', 'Transmission'), 0.86)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.015)

    mult = nodes.new('ShaderNodeMath')
    mult.operation = 'MULTIPLY_ADD'
    mult.location = (-360, 380)
    mult.inputs[1].default_value = 0.55
    links.new(sep.outputs['Z'], mult.inputs[0])
    links.new(layer_w.outputs['Facing'], mult.inputs[2])

    em_ramp = nodes.new('ShaderNodeValToRGB')
    em_ramp.location = (-120, 380)
    em_ramp.color_ramp.elements[0].position = 0.40
    em_ramp.color_ramp.elements[0].color = (0.06, 0.01, 0.22, 1.0)
    el_e = em_ramp.color_ramp.elements.new(0.76)
    el_e.color = (0.56, 0.16, 1.0, 1.0)
    em_ramp.color_ramp.elements[2].position = 0.96
    em_ramp.color_ramp.elements[2].color = (0.40, 0.88, 1.0, 1.0)
    links.new(mult.outputs['Value'], em_ramp.inputs['Fac'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_ramp.outputs['Color'], em_col)
    _set_input(bsdf, 'Emission Strength', 1.15)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=36.0, strength=0.02, detail=4.0)
    return mat


def mat_droplet_glass():
    """Gold and cyan halo ring."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_MandalaFiligree")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-440, 220)
    layer_w.inputs['Blend'].default_value = 0.30

    _set_input(bsdf, 'Base Color', (0.88, 0.58, 0.18, 1.0))
    _set_input(bsdf, 'Metallic', 0.88)
    _set_input(bsdf, 'Roughness', 0.10)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)

    em_ramp = nodes.new('ShaderNodeValToRGB')
    em_ramp.location = (-180, 220)
    em_ramp.color_ramp.elements[0].position = 0.35
    em_ramp.color_ramp.elements[0].color = (0.42, 0.22, 0.04, 1.0)
    em_ramp.color_ramp.elements[1].position = 0.95
    em_ramp.color_ramp.elements[1].color = (0.98, 0.72, 0.24, 1.0)
    links.new(layer_w.outputs['Facing'], em_ramp.inputs['Fac'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_ramp.outputs['Color'], em_col)
    _set_input(bsdf, 'Emission Strength', 0.95)
    return mat


# Mutation materials

def mat_chitin_spikes():
    """Glossy black thorns with crimson edges."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_ChitinSpikes")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-860, 0)

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-640, 320)
    layer_w.inputs['Blend'].default_value = 0.26

    noise = nodes.new('ShaderNodeTexNoise')
    noise.location = (-640, 100)
    noise.inputs['Scale'].default_value = 16.0
    noise.inputs['Detail'].default_value = 6.0
    links.new(coord.outputs['Object'], noise.inputs['Vector'])

    base_ramp = nodes.new('ShaderNodeValToRGB')
    base_ramp.location = (-360, 140)
    base_ramp.color_ramp.elements[0].position = 0.20
    base_ramp.color_ramp.elements[0].color = (0.010, 0.003, 0.006, 1.0)
    base_ramp.color_ramp.elements[1].position = 0.85
    base_ramp.color_ramp.elements[1].color = (0.30, 0.010, 0.038, 1.0)
    links.new(noise.outputs['Fac'], base_ramp.inputs['Fac'])
    links.new(base_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    _set_input(bsdf, 'Metallic', 0.68)
    _set_input(bsdf, 'Roughness', 0.09)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.025)

    em_ramp = nodes.new('ShaderNodeValToRGB')
    em_ramp.location = (-160, 320)
    em_ramp.color_ramp.elements[0].position = 0.42
    em_ramp.color_ramp.elements[0].color = (0.05, 0.002, 0.008, 1.0)
    el_mid = em_ramp.color_ramp.elements.new(0.74)
    el_mid.color = (0.78, 0.015, 0.06, 1.0)
    em_ramp.color_ramp.elements[2].position = 0.96
    em_ramp.color_ramp.elements[2].color = (0.98, 0.08, 0.16, 1.0)
    links.new(layer_w.outputs['Facing'], em_ramp.inputs['Fac'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_ramp.outputs['Color'], em_col)
    _set_input(bsdf, 'Emission Strength', 1.90)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=28.0, strength=0.14, detail=6.0)
    return mat


def mat_magma_veins():
    """Emissive gold and crimson spirals."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_MagmaVeins")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-860, 0)

    voronoi = nodes.new('ShaderNodeTexVoronoi')
    voronoi.location = (-600, 180)
    voronoi.feature = 'DISTANCE_TO_EDGE'
    voronoi.inputs['Scale'].default_value = 16.0
    links.new(coord.outputs['Object'], voronoi.inputs['Vector'])

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-600, -40)
    layer_w.inputs['Blend'].default_value = 0.44

    mix_f = nodes.new('ShaderNodeMath')
    mix_f.operation = 'MULTIPLY_ADD'
    mix_f.location = (-360, 120)
    mix_f.inputs[1].default_value = 0.55
    links.new(voronoi.outputs['Distance'], mix_f.inputs[0])
    links.new(layer_w.outputs['Facing'], mix_f.inputs[2])

    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.location = (-120, 160)
    ramp.color_ramp.elements[0].position = 0.18
    ramp.color_ramp.elements[0].color = (1.0, 0.48, 0.02, 1.0)
    el_mid = ramp.color_ramp.elements.new(0.48)
    el_mid.color = (0.86, 0.10, 0.006, 1.0)
    ramp.color_ramp.elements[2].position = 0.80
    ramp.color_ramp.elements[2].color = (0.08, 0.01, 0.002, 1.0)
    links.new(mix_f.outputs['Value'], ramp.inputs['Fac'])

    links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(ramp.outputs['Color'], em_col)

    _set_input(bsdf, 'Emission Strength', 2.40)
    _set_input(bsdf, 'Roughness', 0.20)
    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=24.0, strength=0.22, detail=6.0)
    return mat


def mat_vocal_ribcage():
    """Translucent emissive cyan and green ring lattice."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_VocalRibcage")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-860, 0)

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-620, 260)
    layer_w.inputs['Blend'].default_value = 0.30

    _set_input(bsdf, 'Base Color', (0.02, 0.54, 0.56, 1.0))
    _set_input(bsdf, 'Roughness', 0.05)
    _set_input(bsdf, 'Metallic', 0.36)
    _set_input(bsdf, 'IOR', 1.48)
    _set_input(bsdf, ('Transmission Weight', 'Transmission'), 0.62)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.02)

    em_ramp = nodes.new('ShaderNodeValToRGB')
    em_ramp.location = (-260, 260)
    em_ramp.color_ramp.elements[0].position = 0.30
    em_ramp.color_ramp.elements[0].color = (0.01, 0.18, 0.24, 1.0)
    el_mid = em_ramp.color_ramp.elements.new(0.70)
    el_mid.color = (0.04, 0.80, 0.84, 1.0)
    em_ramp.color_ramp.elements[2].position = 0.96
    em_ramp.color_ramp.elements[2].color = (0.24, 1.0, 0.94, 1.0)
    links.new(layer_w.outputs['Facing'], em_ramp.inputs['Fac'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_ramp.outputs['Color'], em_col)
    _set_input(bsdf, 'Emission Strength', 1.60)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=22.0, strength=0.06, detail=4.0)
    return mat


def mat_prism_wings():
    """Iridescent gold, cyan and violet wing crystals."""
    mat, nodes, links, bsdf, _ = _init_node_tree("EVO_PrismWings")
    _attach_anatomy_aovs(nodes, links, core_value=0.0, crystal_value=0.0)

    coord = nodes.new('ShaderNodeTexCoord')
    coord.location = (-920, 0)

    layer_w = nodes.new('ShaderNodeLayerWeight')
    layer_w.location = (-680, 320)
    layer_w.inputs['Blend'].default_value = 0.34

    sep = nodes.new('ShaderNodeSeparateXYZ')
    sep.location = (-700, 100)
    links.new(coord.outputs['Object'], sep.inputs['Vector'])

    math_abs = nodes.new('ShaderNodeMath')
    math_abs.operation = 'ABSOLUTE'
    math_abs.location = (-520, 100)
    links.new(sep.outputs['X'], math_abs.inputs[0])

    norm_x = nodes.new('ShaderNodeMapRange')
    norm_x.location = (-340, 100)
    norm_x.clamp = True
    norm_x.inputs['From Min'].default_value = 0.65
    norm_x.inputs['From Max'].default_value = 2.30
    norm_x.inputs['To Min'].default_value = 0.0
    norm_x.inputs['To Max'].default_value = 0.80
    links.new(math_abs.outputs['Value'], norm_x.inputs['Value'])

    math_mix = nodes.new('ShaderNodeMath')
    math_mix.operation = 'MULTIPLY_ADD'
    math_mix.location = (-160, 220)
    math_mix.inputs[1].default_value = 0.28
    links.new(layer_w.outputs['Facing'], math_mix.inputs[0])
    links.new(norm_x.outputs[0], math_mix.inputs[2])

    spec_ramp = nodes.new('ShaderNodeValToRGB')
    spec_ramp.location = (20, 240)
    spec_ramp.color_ramp.elements[0].position = 0.05
    spec_ramp.color_ramp.elements[0].color = (1.0, 0.54, 0.04, 1.0)
    el1 = spec_ramp.color_ramp.elements.new(0.38)
    el1.color = (0.04, 0.82, 1.0, 1.0)
    el2 = spec_ramp.color_ramp.elements.new(0.70)
    el2.color = (0.64, 0.14, 1.0, 1.0)
    spec_ramp.color_ramp.elements[3].position = 0.98
    spec_ramp.color_ramp.elements[3].color = (0.98, 0.24, 0.62, 1.0)
    links.new(math_mix.outputs['Value'], spec_ramp.inputs['Fac'])

    links.new(spec_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    em_mult = nodes.new('ShaderNodeMix')
    em_mult.data_type = 'RGBA'
    em_mult.blend_type = 'MULTIPLY'
    em_mult.location = (60, 420)
    em_mult.inputs['Factor'].default_value = 1.0
    links.new(spec_ramp.outputs['Color'], em_mult.inputs['A'])

    rim_val = nodes.new('ShaderNodeValToRGB')
    rim_val.location = (-160, 440)
    rim_val.color_ramp.elements[0].position = 0.25
    rim_val.color_ramp.elements[0].color = (0.36, 0.36, 0.36, 1.0)
    rim_val.color_ramp.elements[1].position = 0.95
    rim_val.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(layer_w.outputs['Facing'], rim_val.inputs['Fac'])
    links.new(rim_val.outputs['Color'], em_mult.inputs['B'])

    em_col = _get_input(bsdf, ('Emission Color', 'Emission'))
    if em_col is not None:
        links.new(em_mult.outputs['Result'], em_col)

    _set_input(bsdf, 'Metallic', 0.42)
    _set_input(bsdf, 'Roughness', 0.04)
    _set_input(bsdf, 'IOR', 1.66)
    _set_input(bsdf, ('Transmission Weight', 'Transmission'), 0.68)
    _set_input(bsdf, ('Coat Weight', 'Clearcoat'), 1.0)
    _set_input(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.015)
    _set_input(bsdf, 'Emission Strength', 1.50)

    _add_micro_bump(nodes, links, bsdf, coord.outputs['Object'], scale=28.0, strength=0.05, detail=5.0)
    return mat


def create_evo_materials():
    """Build every EVO material and return them in a dict keyed by name."""
    return {
        'obsidian_glass': mat_obsidian_glass(),
        'wing_membrane': mat_wing_membrane(),
        'amber_core': mat_amber_core(),
        'amethyst_crystal': mat_amethyst_crystal(),
        'droplet_glass': mat_droplet_glass(),
        'chitin_spikes': mat_chitin_spikes(),
        'magma_veins': mat_magma_veins(),
        'vocal_ribcage': mat_vocal_ribcage(),
        'prism_wings': mat_prism_wings(),
    }
