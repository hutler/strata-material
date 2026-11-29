"""Python interface to the shared Strata pixel engine. No browser or GPU is needed."""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps

MAPS = ("base", "height", "normal", "metal", "smooth", "ao", "edge")
ImageInput = Image.Image | str | Path


@dataclass
class MaterialResult:
    maps: dict[str, Image.Image]
    settings: dict
    normal_y: str
    size: tuple[int, int]


def _engine(request: dict) -> dict:
    node = shutil.which("node")
    if not node:
        raise RuntimeError(
            "Strata requires Node.js 20+ on PATH for its bundled pixel engine."
        )
    package = Path(__file__).resolve().parent
    core = package / "core"
    if not core.is_dir():
        core = package.parent / "dist"  # Source checkout and editable installs.
    result = subprocess.run(
        [node, str(package / "bridge.mjs"), str(core)],
        input=json.dumps(request, allow_nan=False),
        encoding="utf-8",
        capture_output=True,
        check=False,
    )
    if result.returncode:
        raise ValueError(
            result.stderr.strip()
            or f"Pixel engine exited with code {result.returncode}"
        )
    return json.loads(result.stdout)


def describe(preset: str = "generic") -> dict:
    """Return the supported maps, control ranges and resolved preset as JSON-compatible data."""
    return _engine({"action": "describe", "preset": preset})


def _rgba(image: ImageInput) -> Image.Image:
    if not isinstance(image, Image.Image):
        with Image.open(image) as opened:
            return _rgba(opened)
    image = ImageOps.exif_transpose(image)
    if image.mode.startswith("I;16"):
        # Pillow's direct conversion clips scalar values above 255.
        values = np.asarray(image).astype(np.uint32)
        image = Image.fromarray(((values + 128) // 257).astype(np.uint8))
    return image.convert("RGBA")


def _opaque(image: Image.Image) -> Image.Image:
    if image.getextrema()[3][0] == 255:
        return image
    matte = Image.new("RGBA", image.size, (128, 128, 128, 255))
    return Image.alpha_composite(matte, image)


def generate(
    image: ImageInput,
    *,
    preset: str = "generic",
    settings: Mapping[str, Any] | None = None,
    maps: Sequence[str] = MAPS,
    mask: ImageInput | None = None,
    overrides: Mapping[str, ImageInput] | None = None,
    seamless: bool = False,
    max_size: int = 2048,
) -> MaterialResult:
    """Generate PBR maps. White in an external mask selects the protected material.

    Overrides and the optional mask must be registered to the source at its original
    dimensions. All inputs resize together. Normal overrides are tangent-space OpenGL.
    """
    requested = list(maps)
    if (
        not requested
        or len(set(requested)) != len(requested)
        or any(m not in (*MAPS, "rough") for m in requested)
    ):
        raise ValueError("Choose distinct map IDs from " + ", ".join((*MAPS, "rough")))
    overrides = dict(overrides or {})
    if any(m not in MAPS for m in overrides):
        raise ValueError("Unknown override map ID.")
    if (
        isinstance(max_size, bool)
        or not isinstance(max_size, int)
        or not 1 <= max_size <= 2048
    ):
        raise ValueError("max_size must be an integer between 1 and 2048.")
    source = _opaque(_rgba(image))
    original_size = source.size
    scale = min(1.0, max_size / max(original_size))
    size = tuple(max(1, math.floor(v * scale + 0.5)) for v in original_size)

    with tempfile.TemporaryDirectory(prefix="strata-pixels-") as directory:
        temp = Path(directory)

        def store(name: str, pixels: Image.Image) -> None:
            if pixels.size != original_size:
                raise ValueError(
                    f"{name} dimensions {pixels.size} differ from source {original_size}."
                )
            if pixels.size != size:
                pixels = pixels.resize(size, Image.Resampling.LANCZOS)
            (temp / f"{name}.rgba").write_bytes(pixels.tobytes())

        store("source", source)
        for key, img in overrides.items():
            store("input-" + key, _opaque(_rgba(img)))
        if mask is not None:
            store("region", _rgba(mask).convert("L").convert("RGBA"))
        metadata = _engine(
            {
                "action": "generate",
                "directory": directory,
                "width": size[0],
                "height": size[1],
                "maps": requested,
                "preset": preset,
                "settings": {} if settings is None else settings,
                "mask": mask is not None,
                "overrides": list(overrides),
                "seamless": seamless,
            }
        )
        images = {}
        for key in requested:
            img = Image.frombytes(
                "RGBA", size, (temp / f"output-{key}.rgba").read_bytes()
            )
            images[key] = (
                img.convert("RGB") if key in ("base", "normal") else img.getchannel("R")
            )
    return MaterialResult(images, metadata["settings"], metadata["normal_y"], size)
