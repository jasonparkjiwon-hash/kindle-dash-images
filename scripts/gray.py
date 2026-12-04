# Converts PNGs to 16-level grayscale (the Kindle's 4-bit panel) at the exact screen size, in place.
# Screen size comes from the SIZE env var or the SIZE file at the repo root (e.g. 1264x1680).
import os, sys
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
W, H = map(int, (os.environ.get("SIZE") or open(os.path.join(root, "SIZE")).read()).strip().split("x"))
for f in sys.argv[1:]:
    im = Image.open(f).convert("L")
    if im.size != (W, H):
        s = min(W / im.width, H / im.height)
        if abs(s - 1) > 0.002:
            im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
        page = Image.new("L", (W, H), 255)
        page.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
        im = page
    im = im.point(lambda v: round(v / 17) * 17)
    im.save(f, optimize=True)
    print("grayscale", im.size, f)
