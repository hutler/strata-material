"""Capture the saved level through Unreal's lit SceneCapture2D renderer."""

import math
from pathlib import Path

import unreal as ue

project = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
world = ue.get_editor_subsystem(ue.UnrealEditorSubsystem).get_editor_world()
actors = ue.get_editor_subsystem(ue.EditorActorSubsystem)
gallery = {actor.get_actor_label(): actor for actor in actors.get_all_level_actors()}
camera = gallery["Gallery camera"]
key = gallery["Raking key"]
original_rotation = key.get_actor_rotation()
output = project / "Previews"
frames = project / "Saved" / "LightSweep"
output.mkdir(exist_ok=True)
frames.mkdir(parents=True, exist_ok=True)
ue.AutomationLibrary.finish_loading_before_screenshot()
capture = actors.spawn_actor_from_class(
    ue.SceneCapture2D,
    camera.get_actor_location(),
    camera.get_actor_rotation(),
    transient=True,
)
try:
    component = capture.get_component_by_class(ue.SceneCaptureComponent2D)
    component.set_editor_property("capture_every_frame", False)
    component.set_editor_property("capture_on_movement", False)
    component.set_editor_property(
        "capture_source", ue.SceneCaptureSource.SCS_FINAL_COLOR_LDR
    )

    def set_size(width, height):
        target = ue.RenderingLibrary.create_render_target2d(
            world, width, height, ue.TextureRenderTargetFormat.RTF_RGBA8
        )
        target.set_editor_property("target_gamma", 2.2)
        component.set_editor_property("texture_target", target)
        return target

    def render(path):
        component.capture_scene()
        ue.RenderingLibrary.export_render_target(
            world, target, str(path.parent), path.name
        )
        if not path.is_file():
            raise RuntimeError("Missing capture " + str(path))

    target = set_size(1920, 1080)
    component.set_editor_property("fov_angle", camera.camera_component.field_of_view)
    render(output / "Gallery.png")
    for name in (
        "Limewash",
        "CastIron",
        "Limestone",
        "RedBrick",
        "WoodPlanks",
        "Slate",
    ):
        panel = gallery[name + " panel"].get_actor_location()
        capture.set_actor_location(ue.Vector(-240, panel.y, panel.z - 10), False, True)
        component.set_editor_property("fov_angle", 43)
        render(frames.parent / (name + "_detail.png"))
    capture.set_actor_location(camera.get_actor_location(), False, True)
    component.set_editor_property("fov_angle", camera.camera_component.field_of_view)
    target = set_size(1152, 648)
    for frame in range(32):
        theta = 2 * math.pi * frame / 32
        key.set_actor_rotation(
            ue.Rotator(
                roll=0, pitch=-34 - 20 * math.cos(theta), yaw=58 * math.sin(theta)
            ),
            False,
        )
        render(frames / f"{frame:02d}.png")
finally:
    key.set_actor_rotation(original_rotation, False)
    actors.destroy_actor(capture)
