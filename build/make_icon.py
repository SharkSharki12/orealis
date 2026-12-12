from PIL import Image, ImageDraw, ImageFilter
import math

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
c = S / 2

# Fond : disque bleu nuit en dégradé radial
bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
px = bg.load()
R = 480
for y in range(S):
    for x in range(S):
        d = math.hypot(x - c + 90, y - c + 110) / (R * 1.6)
        d = min(1, d)
        r = int(28 * (1 - d) + 6 * d)
        g = int(52 * (1 - d) + 12 * d)
        b = int(110 * (1 - d) + 32 * d)
        px[x, y] = (r, g, b, 255)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).ellipse((c - R, c - R, c + R, c + R), fill=255)
img.paste(bg, (0, 0), mask)

d = ImageDraw.Draw(img)
GOLD = (232, 190, 98, 255)
GOLD_D = (176, 132, 52, 255)

# Anneaux dorés
d.ellipse((c - R, c - R, c + R, c + R), outline=GOLD, width=34)
d.ellipse((c - R + 52, c - R + 52, c + R - 52, c + R - 52), outline=GOLD_D, width=8)

# Globe
g = 270
cy = c + 20
# lueur
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse((c - g - 30, cy - g - 30, c + g + 30, cy + g + 30), fill=(120, 170, 255, 90))
glow = glow.filter(ImageFilter.GaussianBlur(40))
img.alpha_composite(glow)
d = ImageDraw.Draw(img)
d.ellipse((c - g, cy - g, c + g, cy + g), fill=(18, 40, 92, 255), outline=GOLD, width=22)
# méridiens
for k in (0.35, 0.7):
    w = g * k
    d.ellipse((c - w, cy - g, c + w, cy + g), outline=GOLD, width=12)
d.line((c, cy - g, c, cy + g), fill=GOLD, width=12)
# parallèles
for t in (-0.5, 0, 0.5):
    yy = cy + g * t
    half = math.sqrt(max(0, g * g - (g * t) ** 2))
    d.line((c - half + 14, yy, c + half - 14, yy), fill=GOLD, width=12)

# Étoile au sommet
def star(cx, cy, ro, ri, n=5, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        r = ro if i % 2 == 0 else ri
        a = rot + i * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

d.polygon(star(c, cy - g - 78, 86, 36), fill=GOLD, outline=(255, 236, 180, 255))

big = img
big.save("/home/claude/orealis/build/icon.png")
sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
big.resize((256, 256), Image.LANCZOS).save("/home/claude/orealis/build/icon.ico", sizes=sizes)
print("ok")
