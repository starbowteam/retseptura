"""Генерируем PNG-иконки для iPhone и PWA из того же дизайна, что и icon.svg."""

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "public"


def make(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    image = Image.new("RGB", (s, s), (247, 231, 208))
    draw = ImageDraw.Draw(image)

    # мягкий тёплый фон с закруглёнными углами
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.245), fill=255)
    background = Image.new("RGB", (s, s), (247, 231, 208))
    bg_draw = ImageDraw.Draw(background)
    for y in range(s):
        t = y / s
        color = (
            int(247 - 16 * t),
            int(231 - 30 * t),
            int(208 - 38 * t),
        )
        bg_draw.line((0, y, s, y), fill=color)
    image.paste(background, (0, 0), mask)

    cx = cy = s // 2
    r = int(s * 0.305)
    # печенье
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(196, 137, 92), outline=(166, 110, 69), width=max(2, s // 90))
    draw.ellipse((cx - r + s // 30, cy - r + s // 30, cx + r - s // 30, cy + r - s // 30), outline=(232, 185, 140), width=max(2, s // 120))
    chips = [(0.38, 0.39, 0.039), (0.58, 0.34, 0.033), (0.65, 0.52, 0.045),
             (0.43, 0.61, 0.034), (0.53, 0.69, 0.040), (0.32, 0.52, 0.028)]
    for x, y, radius in chips:
        px, py, pr = int(s * x), int(s * y), int(s * radius)
        draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=(122, 76, 48))

    return image.resize((size, size), Image.Resampling.LANCZOS)


for dimension, filename in ((180, "icon.png"), (192, "icon-192.png"), (512, "icon-512.png")):
    make(dimension).save(OUT / filename, optimize=True)
    print(filename, dimension)
