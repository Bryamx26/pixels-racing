"""
Décoration de la Rafale R5 : construit src/vehicles/rallyHatch/livery.png à partir de la planche
de décoration (vues de côté, de dessus, de face et d'arrière) envoyée par le joueur.

  python3 tools/livery/build_livery.py planche.jpg

Chaque vue est découpée, ramenée à la palette de la voiture (vert acide, rose, cyan, noir, blanc,
rouge, gris), les marques et logos sont effacés (la couleur voisine reprend leur place), puis le
lettrage du jeu est ajouté. Les découpes sont rangées dans une seule texture ; les rectangles et
les échelles doivent rester ceux de src/vehicles/rallyHatch/livery.ts.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

PALETTE = np.array([
    (138, 250, 4),    # 0 vert acide
    (242, 53, 133),   # 1 rose
    (24, 236, 232),   # 2 cyan
    (12, 12, 13),     # 3 noir
    (244, 244, 242),  # 4 blanc
    (200, 30, 40),    # 5 rouge
    (150, 156, 160),  # 6 gris (phares, calandre)
    (52, 56, 60),     # 7 anthracite (grilles, ombres)
], dtype=np.int32)
LIME, PINK, CYAN, BLACK, WHITE, RED, GREY, DARK = range(8)

# Découpes dans la planche (x0, y0, x1, y1) et place dans l'atlas (x, y). Échelles relevées sur la
# planche (px par mètre) : côté et dessus 321, face 336 × 309, arrière 340 × 358.
CROPS = {
    'right': ((100, 820, 1440, 1300), (0, 0)),
    'top': ((100, 90, 1440, 740), (0, 960)),
    'front': ((790, 1390, 1440, 1880), (1340, 0)),
    'rear': ((120, 1390, 745, 1880), (1340, 490)),
}
LEFT_AT = (0, 480)
ATLAS = (2048, 2048)

# Marques, logos et inscriptions à effacer, dans les coordonnées de la planche.
ERASE = {
    'right': [
        (265, 945, 300, 985), (440, 935, 620, 990), (398, 995, 472, 1017), (665, 1008, 750, 1032),
        (245, 1055, 295, 1075), (465, 1120, 510, 1165), (545, 1070, 985, 1190), (500, 1198, 585, 1222),
        (1148, 1045, 1215, 1065), (995, 1105, 1022, 1145), (885, 1225, 955, 1250), (1080, 820, 1440, 905),
    ],
    'top': [
        (398, 158, 472, 180), (398, 658, 472, 678), (665, 148, 750, 168), (665, 668, 750, 692),
        (260, 195, 295, 218), (260, 618, 295, 638), (450, 275, 605, 565), (1250, 295, 1310, 530),
        (1400, 395, 1425, 440),
    ],
    'front': [(905, 1460, 1305, 1492), (995, 1595, 1220, 1635), (1085, 1665, 1135, 1710)],
    'rear': [(250, 1460, 605, 1495), (405, 1590, 450, 1635), (345, 1695, 505, 1740)],
}
# Roues dessinées devant la carrosserie sur la vue de côté : on les remplace par la tôle voisine.
WHEELS = [(337, 1190, 112), (1157, 1190, 112)]


def quantize(rgb: np.ndarray) -> np.ndarray:
    px = rgb.reshape(-1, 3).astype(np.int32)
    mx, mn = px.max(1), px.min(1)
    sat = mx - mn
    d = ((px[:, None, :] - PALETTE[None, :, :]) ** 2).sum(-1)
    lab = d.argmin(1)
    # Gris peu saturés : noir, anthracite, gris ou blanc selon la valeur (les reflets dessinés
    # sur le toit et les vitres disparaissent : la lumière du jeu les refait).
    grey = sat < 40
    v = mx
    lab[grey & (v < 95)] = BLACK
    lab[grey & (v >= 95) & (v < 125)] = DARK
    lab[grey & (v >= 125) & (v < 205)] = GREY
    lab[grey & (v >= 205)] = WHITE
    return lab.reshape(rgb.shape[:2])


def fill(lab: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """Remplit les trous en propageant la couleur majoritaire des voisins connus."""
    lab = lab.copy()
    hole = hole.copy()
    while hole.any():
        known = ~hole
        votes = np.zeros(lab.shape + (len(PALETTE),), np.int32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                k = np.roll(np.roll(known, dy, 0), dx, 1)
                l = np.roll(np.roll(lab, dy, 0), dx, 1)
                for c in range(len(PALETTE)):
                    votes[..., c] += k & (l == c)
        has = votes.sum(-1) > 0
        grow = hole & has
        if not grow.any():
            break
        lab[grow] = votes[grow].argmax(-1)
        hole[grow] = False
    return lab


def mode3(lab: np.ndarray) -> np.ndarray:
    """Filtre de majorité 3×3 : retire les pixels isolés laissés par la quantification."""
    votes = np.zeros(lab.shape + (len(PALETTE),), np.int32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            l = np.roll(np.roll(lab, dy, 0), dx, 1)
            for c in range(len(PALETTE)):
                votes[..., c] += l == c
    best = votes.argmax(-1)
    keep = votes.max(-1) < 4
    return np.where(keep, lab, best)


def view(src: Image.Image, name: str) -> np.ndarray:
    (x0, y0, x1, y1), _ = CROPS[name]
    lab = quantize(np.asarray(src.crop((x0, y0, x1, y1)).convert('RGB')))
    hole = np.zeros(lab.shape, bool)
    for (a, b, c, d) in ERASE[name]:
        hole[max(0, b - y0):max(0, d - y0), max(0, a - x0):max(0, c - x0)] = True
    if name == 'right':
        yy, xx = np.mgrid[y0:y1, x0:x1]
        for (cx, cy, r) in WHEELS:
            hole |= (xx - cx) ** 2 + (yy - cy) ** 2 < r * r
    lab = fill(lab, hole)
    return mode3(mode3(lab))


def font(size: int) -> ImageFont.FreeTypeFont:
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def text(img: Image.Image, xy, s, size, fill, stroke=None, anchor='mm', rotate=0):
    f = font(size)
    if rotate:
        w, h = int(size * len(s) * 0.75) + 20, int(size * 1.6)
        layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        ImageDraw.Draw(layer).text((w / 2, h / 2), s, font=f, fill=fill, anchor='mm', stroke_width=size // 10 if stroke else 0, stroke_fill=stroke)
        layer = layer.rotate(rotate, expand=True, resample=Image.BICUBIC)
        img.alpha_composite(layer, (int(xy[0] - layer.width / 2), int(xy[1] - layer.height / 2)))
        return
    ImageDraw.Draw(img).text(xy, s, font=f, fill=fill, anchor=anchor, stroke_width=size // 10 if stroke else 0, stroke_fill=stroke)


def main(path: str, out: str) -> None:
    src = Image.open(path).convert('RGB')
    atlas = Image.new('RGBA', ATLAS, tuple(PALETTE[BLACK]) + (255,))
    pal = [tuple(int(v) for v in c) + (255,) for c in PALETTE]
    def paste(lab: np.ndarray, at):
        rgb = PALETTE[lab].astype(np.uint8)
        atlas.paste(Image.fromarray(rgb, 'RGB').convert('RGBA'), at)
    W, P, K = pal[WHITE], pal[PINK], pal[BLACK]
    side = view(src, 'right')
    paste(side, CROPS['right'][1])
    paste(side[:, ::-1], LEFT_AT)
    # Lettrage des portières, lisible des deux côtés (le côté gauche est la vue miroir).
    sw = side.shape[1]
    for oy in (0, LEFT_AT[1]):
        at = lambda x, y: ((x - 100) if oy == 0 else sw - 1 - (x - 100), oy + y - 820)
        text(atlas, at(765, 1130), 'RAFALE', 80, W, stroke=K)
        text(atlas, at(560, 1210), 'R5', 34, W, stroke=K)
        text(atlas, at(435, 1006), 'PIXELS', 20, W)
    top = view(src, 'top')
    paste(top, CROPS['top'][1])
    tx, ty = CROPS['top'][1]
    text(atlas, (tx + 1280 - 100, ty + 412 - 90), 'RAFALE', 58, W, stroke=K, rotate=90)
    text(atlas, (tx + 505 - 100, ty + 420 - 90), 'PIXELS', 76, W, stroke=K, rotate=90)
    text(atlas, (tx + 575 - 100, ty + 420 - 90), 'rally team', 30, P, rotate=90)
    fx, fy = CROPS['front'][1]
    fr = view(src, 'front')
    paste(fr, (fx, fy))
    F = lambda x, y: (fx + x - 790, fy + y - 1390)
    ImageDraw.Draw(atlas).rectangle(F(905, 1460) + F(1305, 1492), fill=W)
    text(atlas, F(1105, 1476), 'pixels rally team', 26, P)
    text(atlas, F(1108, 1616), 'RAFALE', 32, W, stroke=K)
    rx, ry = CROPS['rear'][1]
    paste(view(src, 'rear'), (rx, ry))
    R = lambda x, y: (rx + x - 120, ry + y - 1390)
    ImageDraw.Draw(atlas).rectangle(R(255, 1462) + R(600, 1494), fill=W)
    text(atlas, R(428, 1478), 'pixels rally team', 26, P)
    text(atlas, R(428, 1718), 'RAFALE', 32, W, stroke=K)
    atlas.convert('RGB').quantize(colors=64, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(out)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'src/vehicles/rallyHatch/livery.png')
