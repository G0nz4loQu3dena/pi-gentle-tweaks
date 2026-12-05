"""Rasterize the Quedena Studio lockup (Figma node 4:9) into half-block pixel grids.

Labels per pixel: 'R' ring, 'S' square, 'a'..'g' = Quedena letters, 'h'..'m' = Studio letters.
Output: TypeScript module with grids at several scales (Figma px per terminal pixel).
"""
import json, sys
from PIL import Image, ImageDraw, ImageFont

SS = 4  # supersampling of the Figma coordinate space
W, H = 952, 200
# Usage: python3 gen.py ../lockup.ts /path/to/Inter[opsz,wght].ttf
FONT = sys.argv[2] if len(sys.argv) > 2 else "Inter.ttf"


def font(weight):
    f = ImageFont.truetype(FONT, 96 * SS)
    f.set_variation_by_axes([32, weight])  # opsz max for display text, weight
    return f


labels = []  # (label char, mask image)


def new_mask():
    return Image.new("L", (W * SS, H * SS), 0)


# Q mark: ring (outer r 83.333, inner r 38.333, center 100,100)
ring = new_mask(); d = ImageDraw.Draw(ring)
c, ro, ri = 100 * SS, 83.3333 * SS, 38.3333 * SS
d.ellipse([c - ro, c - ro, c + ro, c + ro], fill=255)
d.ellipse([c - ri, c - ri, c + ri, c + ri], fill=0)
# square (drawn on top of ring): x,y 130, size 56.667, rx 13.333
sq = new_mask(); d = ImageDraw.Draw(sq)
d.rounded_rectangle([130 * SS, 130 * SS, (130 + 56.6667) * SS, (130 + 56.6667) * SS], radius=13.3333 * SS, fill=255)
# ring pixels under the square belong to the square
ring = Image.composite(Image.new("L", ring.size, 0), ring, sq)
labels += [("R", ring), ("S", sq)]

# Wordmark: starts at x=248 (200 + gap 48), text box top 42 (116 tall centered in 200)
x = 248.0
top = 42.0
for word, weight, tracking, chars in (("Quedena", 700, -3, "abcdefg"), ("Studio", 400, -2, "hijklm")):
    f = font(weight)
    for ch, lab in zip(word, chars):
        m = new_mask(); ImageDraw.Draw(m).text((x * SS, top * SS), ch, font=f, fill=255, anchor="la")
        labels.append((lab, m))
        x += f.getlength(ch) / SS + tracking
    x += 14 + 2  # gap 14 (tracking already subtracted after last letter is not applied by Figma)
print("wordmark end x", x, file=sys.stderr)


QUAD = {  # bits: TL=1 TR=2 BL=4 BR=8
 0:" ",1:"\u2598",2:"\u259d",3:"\u2580",4:"\u2596",5:"\u258c",6:"\u259e",7:"\u259b",
 8:"\u2597",9:"\u259a",10:"\u2590",11:"\u259c",12:"\u2584",13:"\u2599",14:"\u259f",15:"\u2588"}


def grid(C, thr=0.45):
    sw, sh = C / 4, C / 2
    cols = int(round(W / sw)); rows = int(round(H / sh))
    cols += cols % 2; rows += rows % 2
    small = [(lab, m.resize((cols, rows), Image.BOX)) for lab, m in labels]
    sub = [[(".", 0.0)] * cols for _ in range(rows)]
    for y in range(rows):
        for x in range(cols):
            vals = [(m.getpixel((x, y)), lab) for lab, m in small]
            tot = min(255, sum(v for v, _ in vals))
            v, lab = max(vals)
            sub[y][x] = (lab, tot / 255) if tot / 255 >= thr else (".", 0.0)
    chars, fg, bg = [], [], []
    for cy in range(rows // 2):
        cr, fr, br = [], [], []
        for cx in range(cols // 2):
            q = [sub[2*cy][2*cx], sub[2*cy][2*cx+1], sub[2*cy+1][2*cx], sub[2*cy+1][2*cx+1]]
            labs = [l for l, _ in q if l != "."]
            if not labs:
                cr.append(" "); fr.append("."); br.append("."); continue
            counts = {}
            for l in labs: counts[l] = counts.get(l, 0) + 1
            order = sorted(counts, key=lambda l: (-counts[l], l))
            f = order[0]
            b = order[1] if len(order) > 1 and len(labs) == 4 else "."
            bits = sum(1 << i for i, (l, _) in enumerate(q) if l == f or (b == "." and l != "."))
            cr.append(QUAD[bits]); fr.append(f); br.append(b)
        chars.append("".join(cr)); fg.append("".join(fr)); bg.append("".join(br))
    # trim right/top/bottom blanks
    last = max(len(r.rstrip()) for r in chars)
    first = min(len(r) - len(r.lstrip()) for r in chars if r.strip())
    chars = [r[first:last] for r in chars]; fg = [r[first:last] for r in fg]; bg = [r[first:last] for r in bg]
    while chars and not chars[0].strip(): chars, fg, bg = chars[1:], fg[1:], bg[1:]
    while chars and not chars[-1].strip(): chars, fg, bg = chars[:-1], fg[:-1], bg[:-1]
    return {"chars": chars, "fg": fg, "bg": bg}


scales = {name: grid(c) for name, c in (("large", 16), ("medium", 20), ("small", 26))}
for name, g in scales.items():
    print(name, len(g["chars"][0]), "cols x", len(g["chars"]), "rows", file=sys.stderr)
    for r in g["chars"]:
        print(r, file=sys.stderr)

with open(sys.argv[1], "w") as fh:
    fh.write("// Generated from Figma Brand-Identity node 4:9 (01 — Logo Lockup) by gen.py. Do not edit by hand.\n")
    fh.write("export interface LockupGrid { chars: string[]; fg: string[]; bg: string[] }\n")
    fh.write("export const LOCKUP: Record<\"large\" | \"medium\" | \"small\", LockupGrid> = ")
    fh.write(json.dumps(scales, indent=2))
    fh.write(";\n")
