#!/usr/bin/env python3
"""Make Sleep-page pictures on a computer (the Kindle can also do this itself; see kdash art).

    pip install pillow
    python sleep-art.py picture1.jpg picture2.png ...      # writes picture1-kindle.png, ...
    python sleep-art.py --black art.jpg                    # pad with black instead of white

Each picture is fitted to the 1236x1648 screen without cropping, centred, turned gray and
dithered to the 16 grays the screen shows. Copy the -kindle.png files to /mnt/us/kindledash/sleep/.
"""
import sys
from pathlib import Path
from PIL import Image

W, H = 1236, 1648


def convert(src: Path, dark: bool) -> Path:
    img = Image.open(src)
    img = img.convert("RGBA")
    s = min(W / img.width, H / img.height)
    size = (max(1, round(img.width * s)), max(1, round(img.height * s)))
    img = img.resize(size, Image.LANCZOS)
    page = Image.new("RGBA", (W, H), (0, 0, 0, 255) if dark else (255, 255, 255, 255))
    page.alpha_composite(img, ((W - size[0]) // 2, (H - size[1]) // 2))
    gray = page.convert("L")
    pal = Image.new("P", (1, 1))
    pal.putpalette([v for i in range(16) for v in (i * 17,) * 3] + [0] * 3 * 240)
    gray = gray.convert("RGB").quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG).convert("L")
    out = src.with_name(src.stem + "-kindle.png")
    gray.save(out, optimize=True)
    return out


if __name__ == "__main__":
    args = sys.argv[1:]
    dark = "--black" in args
    files = [a for a in args if a != "--black"]
    if not files:
        sys.exit(__doc__)
    for f in files:
        print(convert(Path(f), dark))
