"""Street materials share the engine's POM function and the gallery's imported maps."""

import unreal as ue

ROOT = "/Game/Strata/Alley"
ASSETS = ue.EditorAssetLibrary
MAT = ue.MaterialEditingLibrary
PROP = ue.MaterialProperty
SAMPLE = ue.MaterialSamplerType
TYPES = {
    "BaseColor": SAMPLE.SAMPLERTYPE_COLOR,
    "NormalDX": SAMPLE.SAMPLERTYPE_NORMAL,
    "ORM": SAMPLE.SAMPLERTYPE_MASKS,
    "Height": SAMPLE.SAMPLERTYPE_LINEAR_GRAYSCALE,
}
# Height in UV units, relative to one texture repeat.
SURFACES = {
    "Brick": ("RedBrick", 0.010, (1.10, 0.92, 0.79)),
    "Paving": ("Limestone", 0.016, (1.03, 1.00, 0.91)),
    "Carving": ("Limestone", 0.009, (1.48, 1.31, 1.08)),
    "Ochre": ("Limewash", 0.012, (1.04, 0.88, 0.72)),
    "Verdigris": ("Limewash", 0.011, (0.35, 0.85, 0.94)),
    "Coral": ("Limewash", 0.012, (1.04, 0.55, 0.42)),
    "Iron": ("CastIron", 0.006, (0.80, 0.94, 0.91)),
    "Timber": ("WoodPlanks", 0.014, (0.94, 0.83, 0.70)),
    "Slate": ("Slate", 0.013, (0.49, 0.56, 0.57)),
}


def asset(name, cls, factory):
    path = ROOT + "/Materials/" + name
    if ASSETS.does_asset_exist(path):
        return ASSETS.load_asset(path)
    return ue.AssetToolsHelpers.get_asset_tools().create_asset(
        name, ROOT + "/Materials", cls, factory
    )


def expr(mat, cls, x, y, **props):
    node = MAT.create_material_expression(mat, cls, x, y)
    for prop, value in props.items():
        node.set_editor_property(prop, value)
    return node


def link(a, pin, b, socket):
    if not MAT.connect_material_expressions(a, pin, b, socket):
        raise ValueError(f"Cannot connect {pin} to {socket}")


def output(node, pin, prop):
    if not MAT.connect_material_property(node, pin, prop):
        raise ValueError(f"Cannot connect {pin} to {prop}")


def texture(surface, channel):
    return ue.load_asset(f"/Game/Strata/Textures/{surface}/T_{surface}_{channel}")


def brick_height():
    # Integrate fine grain through normal lighting; trace the mortar and chipped edges
    # against a low-pass version of the same tile to avoid ragged UV jumps on grit.
    path = ROOT + "/Materials/T_RedBrick_HeightPOM"
    if ASSETS.does_asset_exist(path):
        height = ASSETS.load_asset(path)
    else:
        height = ASSETS.duplicate_asset(
            texture("RedBrick", "Height").get_path_name(), path
        )
    height.set_editor_property("lod_bias", 2)
    assert ASSETS.save_loaded_asset(height, False)
    return height


def build_master():
    mat = asset("M_StrataPOM", ue.Material, ue.MaterialFactoryNew())
    MAT.delete_all_material_expressions(mat)
    pom = expr(mat, ue.MaterialExpressionMaterialFunctionCall, -650, 0)
    function = ue.load_asset(
        "/Engine/Functions/Engine_MaterialFunctions01/Texturing/ParallaxOcclusionMapping"
    )
    assert pom.set_material_function(function)
    uv = expr(mat, ue.MaterialExpressionTextureCoordinate, -1180, 430)
    height = expr(
        mat,
        ue.MaterialExpressionTextureObjectParameter,
        -1180,
        -240,
        parameter_name="Height",
        texture=texture("RedBrick", "Height"),
        sampler_type=TYPES["Height"],
    )
    link(height, "", pom, "Heightmap Texture")
    link(uv, "", pom, "UVs")
    collection = asset(
        "MPC_AlleyRelief",
        ue.MaterialParameterCollection,
        ue.MaterialParameterCollectionFactoryNew(),
    )
    if "POM Strength" not in [str(n) for n in collection.get_scalar_parameter_names()]:
        setting = ue.CollectionScalarParameter()
        setting.set_editor_property("parameter_name", "POM Strength")
        setting.set_editor_property("default_value", 1.0)
        collection.set_editor_property("scalar_parameters", [setting])
        assert ASSETS.save_loaded_asset(collection, False)
    strength = expr(
        mat,
        ue.MaterialExpressionCollectionParameter,
        -1480,
        -260,
        collection=collection,
        parameter_name="POM Strength",
    )
    for i, (name, value) in enumerate(
        [
            ("Height Ratio", 0.02),
            ("Min Steps", 12),
            ("Max Steps", 40),
        ]
    ):
        param = expr(
            mat,
            ue.MaterialExpressionScalarParameter,
            -1180,
            -50 + i * 140,
            parameter_name=name,
            default_value=value,
        )
        if name == "Height Ratio":
            product = expr(mat, ue.MaterialExpressionMultiply, -900, -65)
            link(param, "", product, "A")
            link(strength, "", product, "B")
            link(product, "", pom, name)
        else:
            link(param, "", pom, name)
    channel = expr(
        mat,
        ue.MaterialExpressionConstant4Vector,
        -1180,
        620,
        constant=ue.LinearColor(1, 0, 0, 0),
    )
    link(channel, "", pom, "Heightmap Channel")
    # Derivatives of the original coordinates keep all three maps on consistent mips
    # on either side of an intersection in the height field.
    gradients = []
    for i, cls in enumerate((ue.MaterialExpressionDDX, ue.MaterialExpressionDDY)):
        derivative = expr(mat, cls, -650, 510 + i * 95)
        link(uv, "", derivative, "")
        gradients.append(derivative)
    samples = {}
    for i, name in enumerate(("BaseColor", "NormalDX", "ORM")):
        node = expr(
            mat,
            ue.MaterialExpressionTextureSampleParameter2D,
            -270,
            i * 275,
            parameter_name=name,
            texture=texture("RedBrick", name),
            sampler_type=TYPES[name],
            mip_value_mode=ue.TextureMipValueMode.TMVM_DERIVATIVE,
        )
        link(pom, "Parallax UVs", node, "UVs")
        for grad, socket in zip(gradients, ("DDX(UVs)", "DDY(UVs)")):
            link(grad, "", node, socket)
        samples[name] = node
    tint = expr(
        mat,
        ue.MaterialExpressionVectorParameter,
        -250,
        -220,
        parameter_name="Tint",
        default_value=ue.LinearColor(1, 1, 1, 1),
    )
    color = expr(mat, ue.MaterialExpressionMultiply, 25, -80)
    link(samples["BaseColor"], "RGB", color, "A")
    link(tint, "", color, "B")
    output(color, "", PROP.MP_BASE_COLOR)
    output(samples["NormalDX"], "RGB", PROP.MP_NORMAL)
    for pin, prop in [
        ("R", PROP.MP_AMBIENT_OCCLUSION),
        ("G", PROP.MP_ROUGHNESS),
        ("B", PROP.MP_METALLIC),
    ]:
        output(samples["ORM"], pin, prop)
    MAT.recompile_material(mat)
    assert ASSETS.save_loaded_asset(mat, False)
    return mat


def flat(name, rgb, rough, glow=False):
    mat = asset("M_" + name, ue.Material, ue.MaterialFactoryNew())
    MAT.delete_all_material_expressions(mat)
    color = expr(
        mat,
        ue.MaterialExpressionConstant3Vector,
        -200,
        0,
        constant=ue.LinearColor(*rgb, 1),
    )
    output(color, "", PROP.MP_BASE_COLOR)
    if glow:
        output(color, "", PROP.MP_EMISSIVE_COLOR)
    r = expr(mat, ue.MaterialExpressionConstant, -200, 140, r=rough)
    output(r, "", PROP.MP_ROUGHNESS)
    MAT.recompile_material(mat)
    assert ASSETS.save_loaded_asset(mat, False)
    return mat


def build_materials():
    master = build_master()
    result = {}
    for name, (source, ratio, tint) in SURFACES.items():
        inst = asset(
            "MI_" + name,
            ue.MaterialInstanceConstant,
            ue.MaterialInstanceConstantFactoryNew(),
        )
        MAT.set_material_instance_parent(inst, master)
        for channel in TYPES:
            tex = (
                brick_height()
                if source == "RedBrick" and channel == "Height"
                else texture(source, channel)
            )
            assert tex
            MAT.set_material_instance_texture_parameter_value(inst, channel, tex)
            assert (
                MAT.get_material_instance_texture_parameter_value(inst, channel) == tex
            )
        MAT.set_material_instance_vector_parameter_value(
            inst, "Tint", ue.LinearColor(*tint, 1)
        )
        MAT.set_material_instance_scalar_parameter_value(inst, "Height Ratio", ratio)
        MAT.update_material_instance(inst)
        assert (
            abs(
                MAT.get_material_instance_scalar_parameter_value(inst, "Height Ratio")
                - ratio
            )
            < 1e-6
        )
        assert ASSETS.save_loaded_asset(inst, False)
        result[name] = inst
    for name, rgb, rough, glow in [
        ("Window", (0.019, 0.044, 0.048), 0.25, False),
        ("Brass", (0.32, 0.20, 0.078), 0.44, False),
        ("CanvasRed", (0.36, 0.105, 0.070), 0.90, False),
        ("CanvasLinen", (0.67, 0.52, 0.32), 0.92, False),
        ("Clay", (0.32, 0.14, 0.084), 0.84, False),
        ("Agave", (0.063, 0.165, 0.107), 0.77, False),
        ("LampGlass", (1.45, 0.89, 0.34), 0.37, True),
    ]:
        result[name] = flat(name, rgb, rough, glow)
    return result
