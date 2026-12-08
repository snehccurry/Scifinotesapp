"""Draws assets/icon.ico (and icon.png): a neon notebook in a hexagon. Needs Pillow."""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

S = 1024
CYAN = (63, 240, 255)
out = Path(__file__).resolve().parent.parent / "assets"


def hexagon(cx, cy, r, rot=30):
    return [(cx + r * math.cos(math.radians(a + rot)), cy + r * math.sin(math.radians(a + rot))) for a in range(0, 360, 60)]


img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((24, 24, S - 24, S - 24), radius=210, fill=(7, 12, 18, 255))
# soft inner glow
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
g = ImageDraw.Draw(glow)
g.polygon(hexagon(S / 2, S / 2, 380), outline=CYAN + (255,), width=46)
glow = glow.filter(ImageFilter.GaussianBlur(38))
img.alpha_composite(glow)
d = ImageDraw.Draw(img)
d.polygon(hexagon(S / 2, S / 2, 380), outline=CYAN + (255,), width=26)
# notebook page
x0, y0, x1, y1 = 360, 300, 664, 724
d.rounded_rectangle((x0, y0, x1, y1), radius=28, outline=(191, 248, 255, 255), width=20)
d.rectangle((x0 + 4, y0 + 10, x0 + 50, y1 - 10), fill=CYAN + (255,))  # spine
for i, w in enumerate((170, 140, 165, 110)):
    y = y0 + 95 + i * 78
    d.rounded_rectangle((x0 + 90, y, x0 + 90 + w, y + 22), radius=11, fill=(191, 248, 255, 230 - i * 35))
# scan line
d.rectangle((300, 600, 724, 608), fill=CYAN + (180,))

img.save(out / "icon.png")
img.save(out / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote", out / "icon.ico")
