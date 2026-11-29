"""Render matching eye-level frames with normal maps retained in both exposures."""

from math import cos, pi
from pathlib import Path

import unreal as ue


def capture_pairs():
    project = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
    out = project / "Previews" / "Karnaca"
    out.mkdir(parents=True, exist_ok=True)
    world = ue.get_editor_subsystem(ue.UnrealEditorSubsystem).get_editor_world()
    assert world.get_path_name().startswith("/Game/Strata/Maps/KarnacaAlley.")
    actors = ue.get_editor_subsystem(ue.EditorActorSubsystem)
    by_label = {a.get_actor_label(): a for a in actors.get_all_level_actors()}
    cameras = [
        ("Street", by_label["Player eye"]),
        ("Brick", by_label["Brick inspection"]),
        ("Paving", by_label["Paving inspection"]),
    ]
    collection = ue.load_asset("/Game/Strata/Alley/Materials/MPC_AlleyRelief")
    strength = ue.MaterialLibrary.get_scalar_parameter_value(
        world, collection, "POM Strength"
    )
    frames = project / "Saved" / "AlleyMotion"
    frames.mkdir(parents=True, exist_ok=True)
    for surface in (
        "RedBrick",
        "Limestone",
        "Limewash",
        "CastIron",
        "WoodPlanks",
        "Slate",
    ):
        for channel in ("BaseColor", "NormalDX", "ORM", "Height"):
            tex = ue.load_asset(
                f"/Game/Strata/Textures/{surface}/T_{surface}_{channel}"
            )
            tex.set_force_mip_levels_to_be_resident(120)
    scene = actors.spawn_actor_from_class(
        ue.SceneCapture2D, ue.Vector(), transient=True
    )
    try:
        capture = scene.get_component_by_class(ue.SceneCaptureComponent2D)
        capture.set_editor_property("capture_every_frame", False)
        capture.set_editor_property("capture_on_movement", False)
        capture.set_editor_property(
            "capture_source", ue.SceneCaptureSource.SCS_FINAL_COLOR_LDR
        )

        def target_for(w, h):
            rt = ue.RenderingLibrary.create_render_target2d(
                world, w, h, ue.TextureRenderTargetFormat.RTF_RGBA8
            )
            rt.set_editor_property("target_gamma", 2.2)
            return rt

        full, motion = target_for(1920, 1080), target_for(1280, 720)

        def render(target, path):
            capture.capture_scene()
            ue.RenderingLibrary.export_render_target(
                world, target, str(path.parent), path.name
            )
            assert path.is_file()

        for mode in ("POM", "Flat"):
            ue.MaterialLibrary.set_scalar_parameter_value(
                world, collection, "POM Strength", 1.0 if mode == "POM" else 0.0
            )
            capture.set_editor_property("texture_target", full)
            ue.AutomationLibrary.finish_loading_before_screenshot()
            for name, cam in cameras:
                scene.set_actor_location_and_rotation(
                    cam.get_actor_location(), cam.get_actor_rotation(), False, True
                )
                capture.set_editor_property(
                    "fov_angle", cam.camera_component.field_of_view
                )
                render(full, out / f"{name}_{mode}.png")
            cam = by_label["Brick inspection"]
            pos, rot = cam.get_actor_location(), cam.get_actor_rotation()
            capture.set_editor_property("texture_target", motion)
            capture.set_editor_property("fov_angle", cam.camera_component.field_of_view)
            for i in range(24):
                # Same 12 cm camera translation in both modes, fixed lens and light.
                at = pos + ue.Vector(6 * cos(2 * pi * i / 24), 0, 0)
                scene.set_actor_location_and_rotation(at, rot, False, True)
                render(motion, frames / f"{mode}_{i:02}.png")
    finally:
        ue.MaterialLibrary.set_scalar_parameter_value(
            world, collection, "POM Strength", strength
        )
        actors.destroy_actor(scene)


capture_pairs()
