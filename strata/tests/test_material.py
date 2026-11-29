import json
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from strata_material import compare_normals, generate

PROJECT = Path(__file__).resolve().parents[1]


def brick_guard(photo, settings):
    """Independent reference for the selected colour and its periodic bevel ring."""
    mask = settings["height"]["masks"][0]
    color = bytes.fromhex(mask["color"][1:])
    rgb = np.asarray(photo.convert("RGB"), dtype=np.float64) - list(color)
    r, g, b = rgb.transpose(2, 0, 1)
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    distance = 0.22 * luma * luma + 0.95 * (r - g) ** 2 + 0.55 * (b - g) ** 2
    t = np.clip((1 - distance / mask["tolerance"] ** 2) / 0.8, 0, 1)
    selected = np.floor(255 * t * t * (3 - 2 * t) + 0.5) >= 32
    protected = selected.copy()
    radius = max(6, 2 * settings["normal"]["bevel"]) * max(photo.size) / 1024
    reach = int(radius)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            if dx * dx + dy * dy <= radius**2:
                protected |= np.roll(selected, (dy, dx), (0, 1))
    return Image.fromarray(protected)


class MaterialTests(unittest.TestCase):
    def test_brick_pits_and_protected_pixels(self):
        with Image.open(PROJECT / "dist/assets/brick.jpg") as photo:
            before = generate(
                photo,
                preset="brick",
                maps=["normal"],
                settings={"normal": {"facePits": 0}},
            )
            after = generate(photo, preset="brick", maps=["normal"])
            guard = brick_guard(photo, after.settings)
        regions = json.loads((PROJECT / "examples/brick-regions.json").read_text())
        result = compare_normals(
            after.maps["normal"],
            PROJECT / "dist/assets/brick-normal-gl.png",
            baseline=before.maps["normal"],
            regions=regions,
            protected=guard,
            angles=24,
        )["regions"]
        self.assertGreater(result["protected"]["pixels"], 700_000)
        for key in ("protected", "joints", "quiet_face"):
            self.assertEqual(result[key]["changed_pixels"], 0, key)
        self.assertLessEqual(result["quiet_face"]["max_hf_increase"], 0.001)
        pits = result["pits_holdout"]
        self.assertLess(
            pits["candidate"]["angle_mean_deg"], pits["baseline"]["angle_mean_deg"] - 1
        )
        self.assertEqual(pits["azimuths_improved"], 24)

    def test_external_layers_and_orientation(self):
        size = (37, 19)
        source = Image.new("RGB", size, (181, 126, 76))
        heights = Image.fromarray(np.tile(np.arange(37, dtype=np.uint8) * 6, (19, 1)))
        mask = Image.new("L", size)
        mask.paste(255, (0, 0, 11, 19))
        inputs = {
            "preset": "surface",
            "mask": mask,
            "overrides": {"height": heights},
            "maps": ["normal", "height", "rough", "smooth"],
        }
        result = generate(source, **inputs)
        other = generate(source, **inputs, settings={"normal": {"dx": True}})
        self.assertEqual(result.size, size)
        self.assertEqual(result.maps["height"].tobytes(), heights.tobytes())
        heights16 = Image.fromarray(np.asarray(heights).astype(np.uint16) * 257)
        q = generate(source, overrides={"height": heights16}, maps=["height"])
        self.assertEqual(q.maps["height"].tobytes(), heights.tobytes())
        np.testing.assert_array_equal(
            np.asarray(result.maps["rough"]), 255 - np.asarray(result.maps["smooth"])
        )
        dx = np.array(other.maps["normal"])
        dx[..., 1] = 255 - dx[..., 1]
        np.testing.assert_array_equal(dx, np.asarray(result.maps["normal"]))
        unmasked = generate(
            source, preset="surface", overrides={"height": heights}, maps=["normal"]
        )
        self.assertNotEqual(
            result.maps["normal"].tobytes(), unmasked.maps["normal"].tobytes()
        )
        with self.assertRaisesRegex(ValueError, "dimensions"):
            generate(source, mask=Image.new("L", (19, 37)))
        with self.assertRaisesRegex(ValueError, "Unknown setting"):
            generate(source, settings={"normal": {"unknown": 2}})


if __name__ == "__main__":
    unittest.main()
