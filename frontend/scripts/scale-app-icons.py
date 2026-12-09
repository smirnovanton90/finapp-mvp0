"""Scale Finatik app icon content to fill more of the canvas (less padding)."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / "public"
SOURCE = ROOT / "images" / "brand" / "finatik-icon.png"

# Target fill for regular (any) icons — diamonds read smaller than circles/squares,
# so aim high (~90%) to match dock visual weight (Chrome/Spotify).
ANY_FILL = 0.90
# Maskable safe zone is center 80%; keep content just inside that.
MASKABLE_FILL = 0.78


def content_bbox(im: Image.Image, bright_thresh: int = 18, alpha_thresh: int = 10):
    arr = np.array(im.convert("RGBA"))
    alpha = arr[:, :, 3]
    bright = arr[:, :, :3].max(axis=2)
    mask = (alpha > alpha_thresh) & (bright > bright_thresh)
    ys, xs = np.where(mask)
    if len(xs) == 0:
        raise RuntimeError("No visible content found")
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def analyze(path: Path) -> None:
    im = Image.open(path).convert("RGBA")
    x0, y0, x1, y1 = content_bbox(im)
    w, h = im.size
    bw, bh = x1 - x0, y1 - y0
    print(
        f"{path.name:32} {w}x{h} content={bw}x{bh} "
        f"fill={bw / w:.1%}x{bh / h:.1%} pad=({x0},{y0},{w - x1},{h - y1})"
    )


def make_icon(
    source: Image.Image,
    size: int,
    fill: float,
    *,
    background: tuple[int, int, int, int] = (0, 0, 0, 255),
) -> Image.Image:
    x0, y0, x1, y1 = content_bbox(source)
    cropped = source.crop((x0, y0, x1, y1))

    target = int(round(size * fill))
    cw, ch = cropped.size
    scale = target / max(cw, ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (size, size), background)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def main() -> None:
    print("Before:")
    for rel in [
        "images/brand/finatik-icon.png",
        "icons/icon-512.png",
        "icons/icon-192.png",
        "icons/icon-512-maskable.png",
        "apple-touch-icon.png",
    ]:
        analyze(ROOT / rel)

    source = Image.open(SOURCE).convert("RGBA")

    # Master brand asset at 1024 with larger fill
    brand = make_icon(source, 1024, ANY_FILL)
    brand.save(SOURCE, optimize=True)
    print(f"\nWrote {SOURCE}")

    # Regular PWA icons
    icon_512 = make_icon(source, 512, ANY_FILL)
    icon_512.save(ROOT / "icons" / "icon-512.png", optimize=True)

    icon_192 = make_icon(source, 192, ANY_FILL)
    icon_192.save(ROOT / "icons" / "icon-192.png", optimize=True)

    # Maskable: opaque black, content in safe zone
    maskable = make_icon(source, 512, MASKABLE_FILL, background=(0, 0, 0, 255))
    # Ensure fully opaque RGB for Android maskable
    maskable_rgb = Image.new("RGBA", (512, 512), (0, 0, 0, 255))
    maskable_rgb.paste(maskable, (0, 0), maskable)
    maskable_rgb.save(ROOT / "icons" / "icon-512-maskable.png", optimize=True)

    # Apple touch icons (180)
    apple = make_icon(source, 180, ANY_FILL)
    apple.save(ROOT / "apple-touch-icon.png", optimize=True)
    apple.save(ROOT / "apple-touch-icon-precomposed.png", optimize=True)

    print("\nAfter:")
    for rel in [
        "images/brand/finatik-icon.png",
        "icons/icon-512.png",
        "icons/icon-192.png",
        "icons/icon-512-maskable.png",
        "apple-touch-icon.png",
        "apple-touch-icon-precomposed.png",
    ]:
        analyze(ROOT / rel)


if __name__ == "__main__":
    main()
