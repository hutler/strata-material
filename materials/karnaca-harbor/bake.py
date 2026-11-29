"""Rebuild the three 1K PBR materials from their original ImageGen PNGs."""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from strata_material import generate

ROOT = Path(__file__).resolve().parent
FILES = {
    "base": "basecolor",
    "height": "height",
    "normal": "normal_gl",
    "rough": "roughness",
    "metal": "metallic",
    "ao": "ao",
}


def ramp(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def gray(values):
    return Image.fromarray(np.rint(255 * np.clip(values, 0, 1)).astype("uint8"))


def normal_detail(base, tone, height, strength, gain):
    """Bake the measured fine texture as a separate tangent-space normal pass."""

    # Filter floats with wraparound: byte rounding on dark paint creates false
    # stair steps. Suppress subpixel speckle and remove broader colour variation.
    def smooth(sigma):
        offsets = np.arange(-int(np.ceil(3 * sigma)), int(np.ceil(3 * sigma)) + 1)
        kernel = np.exp(-0.5 * (offsets / sigma) ** 2)
        kernel /= kernel.sum()
        values = tone
        for axis in (1, 0):
            values = sum(
                float(k) * np.roll(values, int(i), axis)
                for i, k in zip(offsets, kernel)
            )
        return values

    coarse = smooth(2.0)
    band = (smooth(0.48) - coarse) / (0.32 + coarse)
    dx = np.roll(height, -1, 1) - np.roll(height, 1, 1)
    dy = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    # Keep plate seams and larger chipped edges at their authored depth.
    headroom = 1 - 0.82 * ramp(np.hypot(dx, dy), 0.06, 0.22)
    micro = 0.095 * np.tanh(band / 0.095) * gain * headroom
    return generate(
        base,
        maps=["normal"],
        overrides={"height": gray(height + micro)},
        settings={"normal": {"strength": strength, "detail": 0}},
    ).maps["normal"]


def join_edges(pixels, period):
    """Choose a low-error cut between overlapping strips of the same scan."""
    overlap = pixels.shape[1] - period
    head, tail = pixels[:, :overlap], pixels[:, period:]
    cost = np.mean(np.abs(head.astype(float) - tail), axis=2)
    cost[:, :5] = cost[:, -5:] = 1e6
    # Constrain both ends to meet at the other, already periodic border.
    anchor = np.argmin(cost[:4].mean(0) + cost[-4:].mean(0))
    score = np.full(overlap, np.inf)
    score[anchor] = 0
    previous = np.zeros(cost.shape, np.int8)
    for y in range(1, len(cost)):
        options = np.stack(
            [np.r_[np.inf, score[:-1]] + 0.3, score, np.r_[score[1:], np.inf] + 0.3]
        )
        previous[y] = options.argmin(0).astype(np.int8) - 1
        score = options.min(0) + cost[y]
    cut = np.empty(len(cost), int)
    cut[-1] = anchor
    for y in range(len(cost) - 1, 0, -1):
        cut[y - 1] = cut[y] + previous[y, cut[y]]
    blend = ramp(np.arange(overlap)[None, :] - cut[:, None], -3, 3)[..., None]
    out = pixels[:, :period].copy()
    out[:, :overlap] = np.rint(head * blend + tail * (1 - blend))
    return out


def blur(values, radius):
    # Tile the padding so a filter centred at a boundary sees the adjacent tile.
    pad = 3 * radius + 2
    padded = np.pad(values, pad, mode="wrap")
    img = gray(padded).filter(ImageFilter.GaussianBlur(radius))
    return np.asarray(img, dtype=np.float32)[pad:-pad, pad:-pad] / 255


def rivet_height(tone, sample):
    # The same casting appears across the plate. Match the rim profile and
    # give each head a convex cap, independent of its painted highlight.
    patch = sample.astype(float) - sample.mean()
    kernel = np.zeros(tone.shape)
    h, w = patch.shape
    kernel[:h, :w] = patch
    kernel = np.roll(kernel, (-(h // 2), -(w // 2)), (0, 1))
    correlation = np.fft.irfft2(
        np.fft.rfft2(tone) * np.fft.rfft2(kernel).conj(), s=tone.shape, axes=(0, 1)
    )

    def box(v):
        p = np.pad(v, ((h // 2, h // 2), (w // 2, w // 2)), mode="wrap")
        s = np.pad(p, ((1, 0), (1, 0))).cumsum(0, dtype=float).cumsum(1)
        return (s[h:, w:] - s[:-h, w:] - s[h:, :-w] + s[:-h, :-w]) / (h * w)

    variance = np.maximum(1e-7, box(tone * tone) - box(tone) ** 2)
    quality = correlation / np.sqrt(h * w * variance * (patch * patch).sum())
    # Keep one centre per head. Paint scratches seldom match the circular rim.
    centers = np.argwhere(quality > 0.70)
    cap = np.zeros(tone.shape, dtype=np.float32)
    iy, ix = np.mgrid[-8:9, -8:9]
    dome = np.sqrt(np.clip(1 - (ix * ix + iy * iy) / 37, 0, 1))
    for k in np.argsort(quality[quality > 0.70])[::-1]:
        y, x = centers[k]
        if cap[y, x] > 0:
            continue
        idx = ((y + iy) % len(cap), (x + ix) % cap.shape[1])
        cap[idx] = np.maximum(cap[idx], dome)
    return cap


def bake(key, period, output, detail_strength):
    folder = ROOT / key
    with Image.open(folder / "source.png") as image:
        raw = np.asarray(image.convert("RGB"))
    tile = join_edges(raw, period)
    tile = join_edges(tile.transpose(1, 0, 2), period).transpose(1, 0, 2)
    # Choose the UV origin inside the material so plate joints and large chipped
    # areas are visible as complete shapes on an individual swatch.
    origins = {"limewash": (249, 156), "iron": (104, 68), "paving": (123, 115)}
    tile = np.roll(tile, origins[key], axis=(0, 1))
    base = Image.fromarray(tile).resize((1024, 1024), Image.Resampling.LANCZOS)
    rgb = np.asarray(base, dtype=np.float32) / 255
    r, g, b = rgb.transpose(2, 0, 1)
    tone = 0.2126 * r + 0.7152 * g + 0.0722 * b
    detail = tone - blur(tone, 4)
    metal = np.zeros(tone.shape, dtype=np.float32)
    if key == "limewash":
        clay = ramp(r - g, 0.12, 0.25) * ramp(tone, 0.74, 0.50)
        worn = np.maximum(clay, 0.75 * ramp(tone, 0.72, 0.49))
        height = 0.69 - 0.34 * blur(worn, 1) + 0.26 * (tone - 0.68) + 0.46 * detail
        rough = 0.87 - 0.10 * clay + 0.07 * (0.72 - tone) - 0.11 * detail
        strength, ao = 3.4, 1.4
        micro_gain = 1.0 + 0.20 * worn
    elif key == "iron":
        neutral = ramp(abs(r - g), 0.047, 0.014) * ramp(abs(g - b), 0.09, 0.035)
        metal = neutral * ramp(tone, 0.193, 0.285)
        rust = ramp(r - g, 0.012, 0.08) * ramp(r - b, 0.054, 0.15)
        joint = ramp(blur(tone, 1), 0.176, 0.103)
        sample = (
            raw[9:26, 15:32].astype(np.float32)
            @ np.array([0.2126, 0.7152, 0.0722])
            / 255
        )
        cap = rivet_height(tone, sample)
        height = (
            0.56
            - 0.26 * joint
            + 0.24 * cap
            - 0.045 * metal
            + 0.038 * rust
            + 0.33 * detail
        )
        rough = 0.58 - 0.24 * metal + 0.30 * rust - 0.14 * detail
        # In a metallic workflow the albedo at bare iron encodes reflectance.
        reflectance = np.array([0.70, 0.69, 0.66]) + 0.32 * detail[..., None]
        mixed = rgb + metal[..., None] * (reflectance - rgb)
        base = Image.fromarray(np.rint(255 * np.clip(mixed, 0, 1)).astype("uint8"))
        strength, ao = 4.2, 1.65
        micro_gain = 0.83 + 0.57 * metal + 0.95 * rust
    else:
        low = blur(tone, 2)
        joint = ramp(low, 0.515, 0.34) * (0.52 + 0.48 * ramp(r - g, -0.006, 0.033))
        height = 0.65 - 0.46 * joint + 0.40 * (low - 0.57) + 0.56 * detail
        rough = 0.74 + 0.16 * joint + 0.13 * (0.57 - low) - 0.12 * detail
        strength, ao = 4.2, 1.6
        micro_gain = 1.20 - 0.55 * joint
    result = generate(
        base,
        settings={
            "normal": {"strength": strength, "detail": 0},
            "ao": {"strength": ao, "radius": 10},
        },
        overrides={
            "height": gray(height),
            "smooth": gray(1 - rough),
            "metal": gray(metal),
        },
        maps=[channel for channel in FILES if channel != "normal"],
    )
    result.maps["normal"] = normal_detail(
        base, tone, height, strength, micro_gain * detail_strength
    )
    destination = output / key
    destination.mkdir(parents=True, exist_ok=True)
    for channel, name in FILES.items():
        result.maps[channel].save(destination / (name + ".png"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--micro-strength",
        type=float,
        default=1.0,
        help="Normal detail multiplier from 0 (original relief) to 2; default 1.",
    )
    parser.add_argument("--out", type=Path, default=ROOT)
    args = parser.parse_args()
    if not 0 <= args.micro_strength <= 2:
        parser.error("--micro-strength must be between 0 and 2.")
    for key, period in [("limewash", 1088), ("iron", 1042), ("paving", 1020)]:
        bake(key, period, args.out, args.micro_strength)
