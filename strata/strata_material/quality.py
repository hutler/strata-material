"""Angular agreement and matched rotating-light tests on registered normal maps."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

import numpy as np
from PIL import Image, ImageDraw

from .api import ImageInput, _rgba


def _vectors(image: ImageInput, orientation: str) -> np.ndarray:
    if orientation not in ("gl", "dx"):
        raise ValueError("Normal orientation must be gl or dx.")
    n = np.asarray(_rgba(image).convert("RGB"), dtype=np.float32) - 127.5
    if orientation == "dx":
        n[..., 1] *= -1
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def _regions(shape, rectangles):
    regions = {"all": np.ones(shape, dtype=bool)}
    if rectangles is not None and not isinstance(rectangles, Mapping):
        raise ValueError("Regions must be a JSON object mapping names to rectangles.")
    for name, boxes in (rectangles or {}).items():
        if (
            name == "all"
            or not isinstance(name, str)
            or not isinstance(boxes, (list, tuple))
            or not boxes
        ):
            raise ValueError(
                "Each ROI group needs a distinct name and one or more rectangles."
            )
        region = np.zeros(shape, dtype=bool)
        for box in boxes:
            if (
                not isinstance(box, (list, tuple))
                or len(box) != 4
                or any(type(v) is not int for v in box)
            ):
                raise ValueError(
                    "Each ROI rectangle is [x, y, width, height] in pixels."
                )
            x, y, w, h = box
            if min(x, y) < 0 or min(w, h) < 1 or x + w > shape[1] or y + h > shape[0]:
                raise ValueError(f"ROI {name!r} extends outside the image.")
            region[y : y + h, x : x + w] = True
        regions[name] = region
    return regions


def _relight(normals, azimuth):
    z = 0.37
    xy = np.sqrt(1 - z * z)
    dot = (
        normals[..., 0] * (xy * np.cos(azimuth))
        + normals[..., 1] * (xy * np.sin(azimuth))
        + normals[..., 2] * z
    )
    linear = 0.075 + 0.76 * np.clip(dot, 0, 1)
    return 255 * (1.055 * linear ** (1 / 2.4) - 0.055)


def _highpass(shade):
    low = (np.roll(shade, 1, 1) + 2 * shade + np.roll(shade, -1, 1)) * 0.25
    return shade - (np.roll(low, 1, 0) + 2 * low + np.roll(low, -1, 0)) * 0.25


def compare_normals(
    candidate: ImageInput,
    reference: ImageInput,
    *,
    baseline: ImageInput | None = None,
    regions: Mapping[str, Sequence[Sequence[int]]] | None = None,
    angles: int = 16,
    normal_y: str = "gl",
    reference_y: str = "gl",
    baseline_y: str | None = None,
    protected: ImageInput | None = None,
) -> dict:
    """Compare at identical UVs. ROI rectangles are unioned. A nonzero protection
    mask adds a protected ROI. HF RMS is a grain proxy, in display-code levels.
    """
    if not isinstance(angles, int) or not 4 <= angles <= 360:
        raise ValueError("angles must be an integer between 4 and 360.")
    ref = _vectors(reference, reference_y)
    layers = {"candidate": _vectors(candidate, normal_y)}
    if baseline is not None:
        layers["baseline"] = _vectors(baseline, baseline_y or normal_y)
    if any(layer.shape != ref.shape for layer in layers.values()):
        raise ValueError(
            "Comparison requires registered images of identical dimensions."
        )
    areas = _regions(ref.shape[:2], regions)
    if protected is not None:
        mask = np.asarray(_rgba(protected).convert("L")) > 0
        if "protected" in areas or mask.shape != ref.shape[:2] or not mask.any():
            raise ValueError(
                "A protection mask must match the maps and select at least one pixel; reserve ROI name protected."
            )
        areas["protected"] = mask
    report = {name: {"pixels": int(area.sum())} for name, area in areas.items()}
    for key, layer in layers.items():
        error = np.degrees(
            np.arctan2(
                np.linalg.norm(np.cross(ref, layer), axis=2), (ref * layer).sum(axis=2)
            )
        )
        for name, area in areas.items():
            report[name][key] = {
                "angle_mean_deg": float(error[area].mean()),
                "relight_rmse": 0.0,
                "hf_rms": 0.0,
                "max_hf_rms": 0.0,
            }
    if baseline is not None:
        # Compare the actual stored codes after orientation conversion, including
        # differences in encoded length which normalized-vector comparisons hide.
        current = np.asarray(_rgba(candidate).convert("RGB"))
        old = np.array(_rgba(baseline).convert("RGB"))
        if (baseline_y or normal_y) != normal_y:
            old[..., 1] = 255 - old[..., 1]
        changed = np.any(current != old, axis=2)
        for name, area in areas.items():
            report[name]["changed_pixels"] = int(changed[area].sum())
            report[name]["max_hf_increase"] = -float("inf")
            report[name]["azimuths_improved"] = 0
    for i in range(angles):
        azimuth = 2 * np.pi * i / angles
        target = _relight(ref, azimuth)
        current_hf = {}
        current_error = {}
        for key, layer in layers.items():
            shade = _relight(layer, azimuth)
            diff2 = (shade - target) ** 2
            hf2 = _highpass(shade) ** 2
            for name, area in areas.items():
                stats = report[name][key]
                rms = float(np.sqrt(hf2[area].mean()))
                current_error[key, name] = float(diff2[area].mean())
                stats["relight_rmse"] += current_error[key, name] / angles
                stats["hf_rms"] += rms * rms / angles
                stats["max_hf_rms"] = max(stats["max_hf_rms"], rms)
                current_hf[key, name] = rms
        if baseline is not None:
            for name, stats in report.items():
                stats["max_hf_increase"] = max(
                    stats["max_hf_increase"],
                    current_hf["candidate", name] - current_hf["baseline", name],
                )
                stats["azimuths_improved"] += int(
                    current_error["candidate", name] < current_error["baseline", name]
                )
    for group in report.values():
        for key in layers:
            for metric in ("relight_rmse", "hf_rms"):
                group[key][metric] = float(np.sqrt(group[key][metric]))
    return {
        "version": 1,
        "size": [ref.shape[1], ref.shape[0]],
        "azimuth_count": angles,
        "regions": report,
    }


def light_preview(
    candidate,
    reference,
    output,
    *,
    baseline=None,
    crop=None,
    normal_y="gl",
    reference_y="gl",
    baseline_y=None,
):
    """Write a synchronized, looping 24-frame WebP contact sheet."""
    items = []
    if baseline is not None:
        items.append(("Baseline", baseline, baseline_y or normal_y))
    items.extend(
        [("Strata", candidate, normal_y), ("Reference", reference, reference_y)]
    )
    normals = []
    original_size = None
    for title, image, orientation in items:
        pixels = _rgba(image)
        if original_size is not None and original_size != pixels.size:
            raise ValueError("Preview inputs must have identical dimensions.")
        original_size = pixels.size
        if crop is not None:
            x, y, w, h = crop
            if (
                min(x, y) < 0
                or min(w, h) < 1
                or x + w > pixels.width
                or y + h > pixels.height
            ):
                raise ValueError("Preview crop must lie within the maps.")
            pixels = pixels.crop((x, y, x + w, y + h))
        factor = 320 / max(pixels.size)
        pane_size = tuple(max(1, round(s * factor)) for s in pixels.size)
        pixels = pixels.resize(pane_size, Image.Resampling.BILINEAR)
        normals.append((title, _vectors(pixels, orientation)))
    w, h = pane_size
    tile_width = max(80, w)
    frames = []
    for i in range(24):
        sheet = Image.new("RGB", (tile_width * len(normals), h + 24), (31, 34, 36))
        draw = ImageDraw.Draw(sheet)
        for j, (title, vectors) in enumerate(normals):
            shade = Image.fromarray(
                np.rint(_relight(vectors, 2 * np.pi * i / 24)).astype("uint8")
            )
            sheet.paste(shade, (j * tile_width + (tile_width - w) // 2, 24))
            draw.text((j * tile_width + 7, 5), title, fill="white")
        frames.append(sheet)
    frames[0].save(
        output,
        format="WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=110,
        loop=0,
        lossless=True,
    )
