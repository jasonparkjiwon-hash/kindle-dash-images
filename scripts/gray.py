# Converts PNGs to 16-level grayscale (the Kindle's 4-bit panel), in place.
import sys
from PIL import Image
for f in sys.argv[1:]:
    im = Image.open(f).convert("L").point(lambda v: round(v / 17) * 17)
    im.save(f, optimize=True)
    print("grayscale", im.size, f)
