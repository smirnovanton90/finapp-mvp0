"""Generate Finatik app icons: transparent any-icons, opaque maskable."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
SOURCE = PUBLIC / "images" / "brand" / "finatik-icon.png"
APP_DIR = ROOT / "app"

# Regular (any) icons — slightly inset so the stack doesn't crowd the tile
# (Windows taskbar / dock). Transparent background — no black square.
ANY_FILL = 0.72
# Maskable safe zone is center 80%; keep content inside that.
MASKABLE_FILL = 0.72

TRANSPARENT = (0, 0, 0, 0)
OPAQUE_BLACK = (0, 0, 0, 255)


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
    corner = im.getpixel((0, 0))
    print(
        f"{path.name:32} {w}x{h} content={bw}x{bh} "
        f"fill={bw / w:.1%}x{bh / h:.1%} pad=({x0},{y0},{w - x1},{h - y1}) "
        f"corner={corner}"
    )


def make_icon(
    source: Image.Image,
    size: int,
    fill: float,
    *,
    background: tuple[int, int, int, int] = TRANSPARENT,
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
        PUBLIC / "images" / "brand" / "finatik-icon.png",
        PUBLIC / "icons" / "icon-512.png",
        PUBLIC / "icons" / "icon-192.png",
        PUBLIC / "icons" / "icon-512-maskable.png",
        PUBLIC / "apple-touch-icon.png",
        APP_DIR / "icon.png",
        APP_DIR / "apple-icon.png",
    ]:
        if rel.exists():
            analyze(rel)

    source = Image.open(SOURCE).convert("RGBA")

    # Master brand asset — transparent, moderated fill
    brand = make_icon(source, 1024, ANY_FILL, background=TRANSPARENT)
    brand.save(SOURCE, optimize=True)
    print(f"\nWrote {SOURCE}")

    # Regular PWA icons (purpose: any) — transparent for Windows/macOS/iOS
    icon_512 = make_icon(source, 512, ANY_FILL, background=TRANSPARENT)
    icon_512.save(PUBLIC / "icons" / "icon-512.png", optimize=True)

    icon_192 = make_icon(source, 192, ANY_FILL, background=TRANSPARENT)
    icon_192.save(PUBLIC / "icons" / "icon-192.png", optimize=True)

    # Next.js app icons
    icon_512.save(APP_DIR / "icon.png", optimize=True)
    apple = make_icon(source, 180, ANY_FILL, background=TRANSPARENT)
    apple.save(APP_DIR / "apple-icon.png", optimize=True)

    # Maskable: opaque black, content in safe zone (Android adaptive)
    maskable = make_icon(source, 512, MASKABLE_FILL, background=OPAQUE_BLACK)
    maskable_rgb = Image.new("RGBA", (512, 512), OPAQUE_BLACK)
    maskable_rgb.paste(maskable, (0, 0), maskable)
    maskable_rgb.save(PUBLIC / "icons" / "icon-512-maskable.png", optimize=True)

    # Apple touch icons — transparent (no filled square)
    apple.save(PUBLIC / "apple-touch-icon.png", optimize=True)
    apple.save(PUBLIC / "apple-touch-icon-precomposed.png", optimize=True)

    print("\nAfter:")
    for rel in [
        PUBLIC / "images" / "brand" / "finatik-icon.png",
        PUBLIC / "icons" / "icon-512.png",
        PUBLIC / "icons" / "icon-192.png",
        PUBLIC / "icons" / "icon-512-maskable.png",
        PUBLIC / "apple-touch-icon.png",
        PUBLIC / "apple-touch-icon-precomposed.png",
        APP_DIR / "icon.png",
        APP_DIR / "apple-icon.png",
    ]:
        analyze(rel)


if __name__ == "__main__":
    main()
