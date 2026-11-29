"""Build the material assets and comparison stage from inside Unreal Editor."""

import json
from pathlib import Path

import unreal as ue

PROJECT = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
ART = PROJECT / "SourceArt"
ROOT = "/Game/Strata"
MAP = ROOT + "/Maps/MaterialGallery"
ASSETS = ue.EditorAssetLibrary
MAT = ue.MaterialEditingLibrary
TOOLS = ue.AssetToolsHelpers.get_asset_tools()
TC = ue.TextureCompressionSettings
ST = ue.MaterialSamplerType
PROPERTIES = ue.MaterialProperty
TEXTURES = {
    "BaseColor": (TC.TC_DEFAULT, ST.SAMPLERTYPE_COLOR),
    "NormalDX": (TC.TC_NORMALMAP, ST.SAMPLERTYPE_NORMAL),
    "ORM": (TC.TC_MASKS, ST.SAMPLERTYPE_MASKS),
    "Height": (TC.TC_GRAYSCALE, ST.SAMPLERTYPE_LINEAR_GRAYSCALE),
}
LABELS = {
    "Limewash": "Limewash",
    "CastIron": "Painted iron",
    "Limestone": "Limestone",
    "RedBrick": "Red brick",
    "WoodPlanks": "Wood planks",
    "Slate": "Slate",
}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)
    return ok


def import_maps(manifest):
    pending = []
    paths = {}
    for name, maps in manifest.items():
        paths[name] = {}
        for channel in TEXTURES:
            file = ART / maps[channel]
            target = f"{ROOT}/Textures/{name}"
            path = target + "/" + file.stem
            paths[name][channel] = path
            task = ue.AssetImportTask()
            task.filename = str(file)
            task.destination_path = target
            task.automated = True
            task.replace_existing = True
            task.save = False
            pending.append(task)
    if pending:
        TOOLS.import_asset_tasks(pending)
    result = {}
    for name, channels in paths.items():
        result[name] = {}
        for channel, path in channels.items():
            tex = require(ASSETS.load_asset(path), path)
            tex.set_editor_property("compression_settings", TEXTURES[channel][0])
            tex.set_editor_property("srgb", channel == "BaseColor")
            tex.set_editor_property("flip_green_channel", False)
            require(ASSETS.save_loaded_asset(tex, False), "Saving " + path)
            result[name][channel] = tex
    return result


def create(name, folder, cls, factory):
    return require(TOOLS.create_asset(name, ROOT + "/" + folder, cls, factory), name)


def expr(material, cls, x, y):
    return require(MAT.create_material_expression(material, cls, x, y), cls.__name__)


def link(a, output, b, socket):
    require(MAT.connect_material_expressions(a, output, b, socket), "Connect " + socket)


def master(textures):
    name = "M_StrataSurface"
    path = ROOT + "/Materials/" + name
    mat = (
        ASSETS.load_asset(path)
        if ASSETS.does_asset_exist(path)
        else create(name, "Materials", ue.Material, ue.MaterialFactoryNew())
    )
    if ASSETS.get_metadata_tag(mat, "StrataGraph") == "surface-v1":
        return mat
    MAT.delete_all_material_expressions(mat)
    samplers = {}
    for index, channel in enumerate(TEXTURES):
        node = expr(
            mat,
            ue.MaterialExpressionTextureSampleParameter2D,
            -940 if channel == "Height" else -340,
            220 * index if channel != "Height" else 10,
        )
        node.set_editor_property("parameter_name", channel)
        node.set_editor_property("texture", textures[channel])
        node.set_editor_property("sampler_type", TEXTURES[channel][1])
        samplers[channel] = node
    amount = expr(mat, ue.MaterialExpressionScalarParameter, -940, 260)
    amount.set_editor_property("parameter_name", "HeightRatio")
    amount.set_editor_property("default_value", 0.0)
    offset = expr(mat, ue.MaterialExpressionBumpOffset, -620, 80)
    link(samplers["Height"], "R", offset, "Height")
    link(amount, "", offset, "HeightRatioInput")
    for channel in ("BaseColor", "NormalDX", "ORM"):
        link(offset, "", samplers[channel], "UVs")
    for channel, pin, prop in [
        ("BaseColor", "RGB", PROPERTIES.MP_BASE_COLOR),
        ("NormalDX", "RGB", PROPERTIES.MP_NORMAL),
        ("ORM", "R", PROPERTIES.MP_AMBIENT_OCCLUSION),
        ("ORM", "G", PROPERTIES.MP_ROUGHNESS),
        ("ORM", "B", PROPERTIES.MP_METALLIC),
    ]:
        require(MAT.connect_material_property(samplers[channel], pin, prop), str(prop))
    MAT.recompile_material(mat)
    ASSETS.set_metadata_tag(mat, "StrataGraph", "surface-v1")
    require(ASSETS.save_loaded_asset(mat, False), path)
    return mat


def instances(texture_sets):
    parent = master(texture_sets["Limewash"])
    result = {}
    for name, textures in texture_sets.items():
        label = "MI_" + name
        path = ROOT + "/Materials/" + label
        instance = (
            ASSETS.load_asset(path)
            if ASSETS.does_asset_exist(path)
            else create(
                label,
                "Materials",
                ue.MaterialInstanceConstant,
                ue.MaterialInstanceConstantFactoryNew(),
            )
        )
        MAT.set_material_instance_parent(instance, parent)
        for channel, tex in textures.items():
            MAT.set_material_instance_texture_parameter_value(instance, channel, tex)
            require(
                MAT.get_material_instance_texture_parameter_value(instance, channel)
                == tex,
                name + " " + channel,
            )
        MAT.update_material_instance(instance)
        require(ASSETS.save_loaded_asset(instance, False), path)
        result[name] = instance
    return result


def studio_material():
    name = "M_Studio"
    path = ROOT + "/Studio/" + name
    if ASSETS.does_asset_exist(path):
        return ASSETS.load_asset(path)
    mat = create(name, "Studio", ue.Material, ue.MaterialFactoryNew())
    color = expr(mat, ue.MaterialExpressionConstant3Vector, -260, 0)
    color.set_editor_property("constant", ue.LinearColor(0.063, 0.073, 0.079, 1))
    rough = expr(mat, ue.MaterialExpressionConstant, -260, 140)
    rough.set_editor_property("r", 0.8)
    require(
        MAT.connect_material_property(color, "", PROPERTIES.MP_BASE_COLOR),
        "Studio base",
    )
    require(
        MAT.connect_material_property(rough, "", PROPERTIES.MP_ROUGHNESS),
        "Studio roughness",
    )
    MAT.recompile_material(mat)
    require(ASSETS.save_loaded_asset(mat, False), path)
    return mat


def scene(materials):
    level = ue.get_editor_subsystem(ue.LevelEditorSubsystem)
    actors = ue.get_editor_subsystem(ue.EditorActorSubsystem)
    world = ue.get_editor_subsystem(ue.UnrealEditorSubsystem).get_editor_world()
    if world.get_path_name().split(".")[0] != MAP:
        if ASSETS.does_asset_exist(MAP):
            require(level.load_level(MAP), MAP)
        else:
            require(level.new_level(MAP), MAP)
    existing = {
        a.get_actor_label(): a
        for a in actors.get_all_level_actors()
        if "StrataGallery" in [str(t) for t in a.tags]
    }

    def place(cls, label, pos, rotation=(0, 0, 0)):
        loc = ue.Vector(*pos)
        rot = ue.Rotator(roll=rotation[0], pitch=rotation[1], yaw=rotation[2])
        a = existing.get(label)
        if a is None:
            a = require(actors.spawn_actor_from_class(cls, loc, rot), label)
            a.set_actor_label(label)
            a.set_editor_property("tags", ["StrataGallery"])
        else:
            a.set_actor_location_and_rotation(loc, rot, False, True)
        return a

    cube = ue.load_asset("/Engine/BasicShapes/Cube")
    sphere = ue.load_asset("/Engine/BasicShapes/Sphere")

    def mesh(label, shape, material, pos, scale):
        a = place(ue.StaticMeshActor, label, pos)
        c = a.static_mesh_component
        c.set_static_mesh(shape)
        c.set_material(0, material)
        a.set_actor_scale3d(ue.Vector(*scale))

    studio = studio_material()
    mesh("Studio wall", cube, studio, (40, 0, 200), (0.14, 20, 11))
    mesh("Studio floor", cube, studio, (0, 0, -22), (30, 19, 0.12))
    for i, (name, label) in enumerate(LABELS.items()):
        y = (i % 3 - 1) * 209
        z = 295 if i < 3 else 109
        mesh(name + " panel", cube, materials[name], (0, y, z), (0.13, 1.52, 1.52))
        mesh(
            name + " sphere",
            sphere,
            materials[name],
            (-36, y + 64, z - 40),
            (0.63, 0.63, 0.63),
        )
        t = place(ue.TextRenderActor, name + " label", (-9, y, z - 90), (0, 0, 180))
        text = t.get_component_by_class(ue.TextRenderComponent)
        text.set_text(label)
        text.set_world_size(10)
        text.set_horizontal_alignment(ue.HorizTextAligment.EHTA_CENTER)
        text.set_text_render_color(ue.Color(222, 224, 219, 255))
    light = place(ue.DirectionalLight, "Raking key", (-320, -280, 490), (0, -33, 36))
    light.light_component.set_mobility(ue.ComponentMobility.MOVABLE)
    light.light_component.set_intensity(3.4)
    sky = place(ue.SkyLight, "Studio environment", (0, 0, 460)).light_component
    sky.set_mobility(ue.ComponentMobility.MOVABLE)
    sky.set_editor_property("source_type", ue.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
    sky.set_cubemap(
        require(
            ue.load_asset("/Engine/MapTemplates/Sky/DaylightAmbientCubemap"),
            "Studio sky",
        )
    )
    sky.set_intensity(1.05)
    camera = place(ue.CameraActor, "Gallery camera", (-770, 0, 191))
    camera.camera_component.set_field_of_view(50)
    camera.camera_component.set_aspect_ratio(16 / 9)
    camera.set_editor_property("auto_activate_for_player", ue.AutoReceiveInput.PLAYER0)
    actors.set_selected_level_actors([])
    view = ue.get_editor_subsystem(ue.UnrealEditorSubsystem)
    view.set_level_viewport_camera_info(
        camera.get_actor_location(), camera.get_actor_rotation()
    )
    level.editor_set_game_view(True)
    level.set_level_viewport_fov(50, level.get_active_viewport_config_key())
    require(level.save_current_level(), "Saving gallery level")
    level.pilot_level_actor(camera)
    level.editor_invalidate_viewports()
    ue.log("Strata gallery ready: " + MAP)


if __name__ == "__main__":
    data = json.loads((ART / "manifest.json").read_text(encoding="utf-8"))
    scene(instances(import_maps(data)))
