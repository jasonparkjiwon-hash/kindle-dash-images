"""Put an image at current.png, the file the Kindle shows.

Usage: python3 scripts/set_current.py <repo path or https URL>
A repo PNG that is already 1072x1448 grayscale is copied byte for byte, so a
chart picked here keeps updating with the chart workflow. Anything else is
fitted onto a white 1072x1448 page and converted to 16-level grayscale.
"""
import io, shutil, sys, urllib.request
from PIL import Image

W, H = 1072, 1448
src = sys.argv[1].strip()
if src.startswith(("http://", "https://")):
    req = urllib.request.Request(src, headers={"User-Agent": "kindle-dash"})
    img = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read()))
else:
    img = Image.open(src)
    if img.size == (W, H) and img.mode == "L" and src.endswith(".png"):
        shutil.copyfile(src, "current.png")
        print(f"current.png <- {src}")
        sys.exit(0)

img = img.convert("RGBA")
bg = Image.new("RGBA", img.size, "white"); bg.alpha_composite(img)
img = bg.convert("L")
scale = min(W / img.width, H / img.height)
img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
page = Image.new("L", (W, H), 255)
page.paste(img, ((W - img.width) // 2, (H - img.height) // 2))
page = page.point(lambda v: round(v / 17) * 17)
page.save("current.png", optimize=True)
print(f"current.png <- {src} (fitted to {W}x{H})")
