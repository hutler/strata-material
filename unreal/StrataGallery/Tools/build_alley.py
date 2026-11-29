"""Build the Karnaca-inspired level in the open Unreal Editor."""

import importlib
import sys
from pathlib import Path

import unreal as ue

project = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
sys.path.insert(0, str(project / "Tools"))
import alley_geometry
import alley_materials

importlib.reload(alley_geometry)
materials = importlib.reload(alley_materials)
MAP = "/Game/Strata/Maps/KarnacaAlley"
TAG = "StrataKarnaca"
level = ue.get_editor_subsystem(ue.LevelEditorSubsystem)
actors = ue.get_editor_subsystem(ue.EditorActorSubsystem)
editor = ue.get_editor_subsystem(ue.UnrealEditorSubsystem)
assets = ue.EditorAssetLibrary


def street_mesh(name, buffers, material):
    path = materials.ROOT + "/Meshes/SM_" + name
    vertices, normals, uvs, triangles = buffers
    data = ue.GeometryScriptSimpleMeshBuffers()
    data.vertices = [ue.Vector(*v) for v in vertices]
    data.normals = [ue.Vector(*v) for v in normals]
    data.uv0 = [ue.Vector2D(*v) for v in uvs]
    data.triangles = [ue.IntVector(*v) for v in triangles]
    dynamic = ue.DynamicMesh()
    ue.GeometryScript_MeshEdits.append_buffers_to_mesh(dynamic, data)
    if assets.does_asset_exist(path):
        mesh = assets.load_asset(path)
        options = ue.GeometryScriptCopyMeshToAssetOptions()
        options.enable_recompute_tangents = True
        _, outcome = ue.GeometryScript_AssetUtils.copy_mesh_to_static_mesh(
            dynamic, mesh, options, ue.GeometryScriptMeshWriteLOD()
        )
    else:
        options = ue.GeometryScriptCreateNewStaticMeshAssetOptions()
        options.enable_recompute_tangents = True
        options.collision_mode = ue.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE
        mesh, outcome = (
            ue.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh(
                dynamic, path, options
            )
        )
    assert outcome == ue.GeometryScriptOutcomePins.SUCCESS, path
    mesh.set_material(0, material)
    assert assets.save_loaded_asset(mesh, False)
    return mesh


def sky_material():
    mat = materials.asset("M_CoastalSky", ue.Material, ue.MaterialFactoryNew())
    materials.MAT.delete_all_material_expressions(mat)
    mat.set_editor_property("two_sided", True)
    mat.set_editor_property("shading_model", ue.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("is_sky", True)
    node = materials.expr
    ray = node(mat, ue.MaterialExpressionCameraVectorWS, -780, 120)
    mask = node(mat, ue.MaterialExpressionComponentMask, -620, 130, b=True)
    materials.link(ray, "", mask, "")
    up = node(mat, ue.MaterialExpressionMultiply, -435, 130, const_b=-1.8)
    materials.link(mask, "", up, "A")
    clamp = node(mat, ue.MaterialExpressionSaturate, -265, 130)
    materials.link(up, "", clamp, "")
    mix = node(mat, ue.MaterialExpressionLinearInterpolate, 0, 0)
    for i, (pin, color) in enumerate(
        [
            ("A", (0.90, 1.04, 1.09)),
            ("B", (0.19, 0.48, 0.65)),
        ]
    ):
        c = node(
            mat,
            ue.MaterialExpressionConstant3Vector,
            -260,
            -250 + i * 145,
            constant=ue.LinearColor(*color, 1),
        )
        materials.link(c, "", mix, pin)
    materials.link(clamp, "", mix, "Alpha")
    materials.output(mix, "", materials.PROP.MP_EMISSIVE_COLOR)
    materials.MAT.recompile_material(mat)
    assert assets.save_loaded_asset(mat, False)
    return mat


def run():
    if editor.get_editor_world().get_path_name().split(".")[0] != MAP:
        assert (
            level.load_level(MAP)
            if assets.does_asset_exist(MAP)
            else level.new_level(MAP)
        )
    existing = {
        a.get_actor_label(): a for a in actors.get_all_level_actors() if TAG in a.tags
    }
    used = set()

    def place(cls, label, pos=(0, 0, 0), yaw=0, pitch=0, folder="Architecture"):
        loc = ue.Vector(*pos)
        rot = ue.Rotator(roll=0, pitch=pitch, yaw=yaw)
        a = existing.get(label)
        if a is None:
            a = actors.spawn_actor_from_class(cls, loc, rot)
            a.set_actor_label(label)
            a.set_editor_property("tags", [TAG])
        else:
            a.set_actor_location_and_rotation(loc, rot, False, True)
        a.set_folder_path(folder)
        used.add(label)
        return a

    palette = materials.build_materials()
    resident = set()
    for (building, finish), buffers in alley_geometry.build_street().items():
        mesh = street_mesh(building + "_" + finish, buffers, palette[finish])
        a = place(
            ue.StaticMeshActor,
            building + " " + finish,
            folder="Architecture/" + building,
        )
        a.static_mesh_component.set_static_mesh(mesh)
        a.static_mesh_component.set_material(0, palette[finish])
        if finish in materials.SURFACES:
            source = materials.SURFACES[finish][0]
            if source not in resident:
                # Only six small texture sets; keep the inspection detail available
                # even when the streaming viewpoint is the editor's other camera.
                a.static_mesh_component.set_editor_property("force_mip_streaming", True)
                resident.add(source)
    dome = place(ue.StaticMeshActor, "Coastal sky", (900, 0, 0), folder="Lighting")
    comp = dome.static_mesh_component
    comp.set_static_mesh(ue.load_asset("/Engine/BasicShapes/Sphere"))
    comp.set_material(0, sky_material())
    comp.set_collision_profile_name("NoCollision")
    dome.set_actor_enable_collision(False)
    comp.set_cast_shadow(False)
    dome.set_actor_scale3d(ue.Vector(800, 800, 800))
    light = place(
        ue.DirectionalLight,
        "Late sun along the wall",
        (-700, 200, 950),
        yaw=-17,
        pitch=-35,
        folder="Lighting",
    ).light_component
    light.set_mobility(ue.ComponentMobility.MOVABLE)
    light.set_intensity(6.6)
    light.set_light_color(ue.LinearColor(1, 0.87, 0.73))
    light.set_editor_property("light_source_angle", 1.5)
    sky = place(
        ue.SkyLight, "Sea and sky fill", (850, 0, 640), folder="Lighting"
    ).light_component
    sky.set_mobility(ue.ComponentMobility.MOVABLE)
    sky.set_editor_property("source_type", ue.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
    sky.set_cubemap(ue.load_asset("/Engine/MapTemplates/Sky/DaylightAmbientCubemap"))
    sky.set_intensity(1.9)
    # Nameplate faces the near end of the street.
    sign = place(
        ue.TextRenderActor,
        "Passage nameplate",
        (1348, 0, 476),
        yaw=180,
        folder="Architecture/Loggia",
    ).get_component_by_class(ue.TextRenderComponent)
    sign.set_text("PORTA DEL SALE")
    sign.set_world_size(16)
    sign.set_text_render_color(ue.Color(229, 210, 161, 255))
    sign.set_horizontal_alignment(ue.HorizTextAligment.EHTA_CENTER)
    for label, word, z, size in [
        ("Salt merchant", "SALI", 321, 19),
        ("Salt merchant subtitle", "E SPEZIE", 311, 7.4),
    ]:
        text = place(
            ue.TextRenderActor,
            label,
            (304, 168, z),
            yaw=180,
            folder="Architecture/Chandler",
        ).get_component_by_class(ue.TextRenderComponent)
        text.set_text(word)
        text.set_world_size(size)
        text.set_text_render_color(ue.Color(244, 223, 172, 255))
        text.set_horizontal_alignment(ue.HorizTextAligment.EHTA_CENTER)
    for label, xyz, yaw, pitch, fov in [
        ("Player eye", (-148, -88, 168), 4, 2, 74),
        ("Brick inspection", (-205, -150, 168), -37, -5, 55),
        ("Paving inspection", (106, -56, 168), 22, -38, 62),
    ]:
        cam = place(ue.CameraActor, label, xyz, yaw, pitch, "Cameras")
        cam.camera_component.set_field_of_view(fov)
        cam.camera_component.set_aspect_ratio(16 / 9)
    cam = next(
        a for a in actors.get_all_level_actors() if a.get_actor_label() == "Player eye"
    )
    cam.set_editor_property("auto_activate_for_player", ue.AutoReceiveInput.DISABLED)
    eye = cam.get_actor_location()
    observer = place(
        ue.DefaultPawn,
        "Street observer",
        (eye.x, eye.y, eye.z),
        yaw=4,
        folder="Cameras",
    )
    observer.set_editor_property("auto_possess_player", ue.AutoReceiveInput.PLAYER0)
    body = observer.get_component_by_class(ue.StaticMeshComponent)
    body.set_visibility(False)
    body.set_cast_shadow(False)
    body.set_collision_profile_name("NoCollision")
    movement = observer.get_movement_component()
    movement.set_editor_property("max_speed", 175)
    movement.set_plane_constraint_origin(eye)
    movement.set_plane_constraint_normal(ue.Vector(0, 0, 1))
    movement.set_plane_constraint_enabled(True)
    place(ue.PlayerStart, "Alley entrance", (-148, -88, 168), yaw=4, folder="Cameras")
    for name, a in existing.items():
        if name not in used:
            actors.destroy_actor(a)
    actors.set_selected_level_actors([])
    editor.set_level_viewport_camera_info(
        cam.get_actor_location(), cam.get_actor_rotation()
    )
    level.set_level_viewport_fov(74, level.get_active_viewport_config_key())
    level.editor_set_game_view(True)
    assert level.save_current_level()
    level.editor_invalidate_viewports()


run()
