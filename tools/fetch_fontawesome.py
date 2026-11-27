"""Скачиваем локальную копию Font Awesome Free (чтобы сайт работал без CDN)."""

from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "public" / "vendor" / "fontawesome"
FONTS = ROOT / "public" / "vendor" / "webfonts"
BASE = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2"

VENDOR.mkdir(parents=True, exist_ok=True)
FONTS.mkdir(parents=True, exist_ok=True)
with httpx.Client(timeout=60) as client:
    css = client.get(f"{BASE}/css/all.min.css").text
    (VENDOR / "all.min.css").write_text(css, encoding="utf-8")
    for font in ("fa-solid-900.woff2", "fa-regular-400.woff2", "fa-brands-400.woff2"):
        data = client.get(f"{BASE}/webfonts/{font}").content
        (FONTS / font).write_bytes(data)
        print(font, len(data))

icons = ["carrot", "apple", "banana", "lemon", "egg", "fish", "drumstick-bite", "cheese",
         "bread-slice", "cookie-bite", "ice-cream", "coffee", "pepper-hot", "seedling",
         "candy-cane", "burger", "bacon", "cake-slice", "wine-bottle", "glass-water",
         "mug-hot", "utensils", "fire", "wind", "kitchen-set", "pot", "blender",
         "mortar-pestle", "book-open", "basket-shopping", "comments", "robot", "magnifying-glass",
         "plus", "minus", "check", "arrow-left", "paper-plane", "heart", "clock", "circle-check",
         "trash", "rotate", "star", "spoon", "bowl-food", "carrot", "flask", "jar", "wheat",
         "apple-whole", "cherries", "grapes", "peach", "pear", "plum", "strawberry", "watermelon"]
found = [name for name in icons if f".fa-{name}:" in css]
missing = [name for name in icons if f".fa-{name}:" not in css]
print("FOUND:", ", ".join(found))
print("MISSING:", ", ".join(missing))
