"""Prepare a standalone UE texture set for each surface in the Strata collection."""

import json
from pathlib import Path

from PIL import Image, ImageOps
from strata_material import generate

PROJECT = Path(__file__).resolve().parents[1]
REPO = PROJECT.parents[1]
SOURCE = PROJECT / "SourceArt"
CHANNELS = {
    "base": "BaseColor",
    "normal": "NormalDX",
    "ao": "AO",
    "rough": "Roughness",
    "metal": "Metallic",
    "height": "Height",
}
HARBOR = {"Limewash": "limewash", "CastIron": "iron", "Limestone": "paving"}
COLLECTION = {"RedBrick": "brick", "WoodPlanks": "wood", "Slate": "slate"}


def read_harbor(folder):
    names = {
        "base": "basecolor",
        "normal": "normal_gl",
        "ao": "ao",
        "rough": "roughness",
        "metal": "metallic",
        "height": "height",
    }
    images = {}
    for channel, filename in names.items():
        with Image.open(folder / (filename + ".png")) as src:
            images[channel] = src.copy()
    r, g, b = images["normal"].split()
    images["normal"] = Image.merge("RGB", (r, ImageOps.invert(g), b))
    return images


def prepare():
    entries = {}
    for name, key in {**HARBOR, **COLLECTION}.items():
        if name in HARBOR:
            images = read_harbor(REPO / "materials/karnaca-harbor" / key)
        else:
            source = REPO / "strata/dist/assets" / (key + ".jpg")
            settings = {"normal": {"dx": True}}
            if key != "brick":
                settings["smooth"] = {
                    "level": 0.29 if key == "wood" else 0.24,
                    "variation": 0.18,
                }
            images = generate(
                source,
                preset="brick" if key == "brick" else "generic",
                settings=settings,
                maps=list(CHANNELS),
                max_size=1024,
            ).maps
        if any(im.size != (1024, 1024) for im in images.values()):
            raise ValueError(f"Unexpected dimensions for {name}")
        folder = SOURCE / name
        folder.mkdir(parents=True, exist_ok=True)
        maps = {suffix: images[key] for key, suffix in CHANNELS.items()}
        maps["ORM"] = Image.merge(
            "RGB", (images["ao"], images["rough"], images["metal"])
        )
        entries[name] = {}
        for suffix, img in maps.items():
            file = folder / f"T_{name}_{suffix}.png"
            img.save(file)
            entries[name][suffix] = file.relative_to(SOURCE).as_posix()
    (SOURCE / "manifest.json").write_text(
        json.dumps(entries, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    prepare()
