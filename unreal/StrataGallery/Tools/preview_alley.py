"""Assemble the actual Unreal captures. Run with Python and Pillow after capture_alley.py."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

PROJECT = Path(__file__).resolve().parents[1]
PREVIEWS = PROJECT / "Previews" / "Karnaca"
MOTION = PROJECT / "Saved" / "AlleyMotion"


def label_font(size):
    for font in ("segoeui.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(font, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def pair(images, headings):
    margin, gap, header = 15, 6, 40
    width, height = images[0].size
    page = Image.new(
        "RGB", (2 * width + 2 * margin + gap, height + header + margin), "#202421"
    )
    draw = ImageDraw.Draw(page)
    for i, (im, title) in enumerate(zip(images, headings)):
        x = margin + i * (width + gap)
        draw.text((x, 8), title, font=label_font(18), fill="#f2efdf")
        page.paste(im, (x, header))
    return page


def load_crop(path, box):
    with Image.open(path) as source:
        return source.convert("RGB").crop(box)


def make_previews():
    labels = ["Только нормали", "Нормали + POM"]
    columns = []
    for mode in ("Flat", "POM"):
        # Identical, native-resolution pixel rectangles for each mode.
        wall = load_crop(PREVIEWS / f"Brick_{mode}.png", (603, 279, 1143, 569))
        stone = load_crop(PREVIEWS / f"Paving_{mode}.png", (557, 480, 1097, 770))
        column = Image.new("RGB", (540, 586), "#202421")
        column.paste(wall, (0, 0))
        column.paste(stone, (0, 296))
        columns.append(column)
    pair(columns, labels).save(
        PREVIEWS / "ReliefComparison.jpg", quality=94, subsampling=0
    )
    sequence = []
    for i in range(24):
        crops = [
            load_crop(MOTION / f"{mode}_{i:02}.png", (402, 121, 766, 466))
            for mode in ("Flat", "POM")
        ]
        sequence.append(pair(crops, labels))
    sequence[0].save(
        PREVIEWS / "BrickMotion.webp",
        save_all=True,
        append_images=sequence[1:],
        duration=75,
        loop=0,
        quality=92,
        method=6,
    )


if __name__ == "__main__":
    make_previews()
