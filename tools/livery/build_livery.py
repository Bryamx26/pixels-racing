"""
Décoration de la Rafale R5 : construit src/vehicles/rallyHatch/livery.png à partir de la planche
de décoration (vues de côté, de dessus, de face et d'arrière) envoyée par le joueur.

  pip install numpy pillow opencv-python-headless
  python3 tools/livery/build_livery.py planche.jpg

Chaque vue est découpée telle quelle (léger débruitage des artefacts JPEG, pas de réduction de
palette : chaque bande et chaque filet de la planche est gardé). Les marques et logos sont effacés
(le motif voisin est prolongé par inpainting), puis remplacés par des sponsors fictifs de même
taille, couleur et place. Les phares et feux dessinés deviennent noirs (ce sont des pièces 3D) et
les roues dessinées devant la carrosserie laissent place à un passage de roue noir. Les découpes
sont rangées dans une seule texture ; les rectangles et les échelles doivent rester ceux de
atlasPx dans src/vehicles/rallyHatch/body.ts.
"""
import sys
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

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
BG = (40, 57, 67)          # fond de la planche
LAMP = (14, 14, 16)        # emplacement des phares / feux (pièces 3D)
WHITE = (246, 246, 244)
PINK = (238, 40, 128)
OUTLINE = (52, 54, 58)

# Marques, logos et inscriptions à effacer, dans les coordonnées de la planche.
# Mode : 'rect' efface tout le rectangle ; 'light' n'efface que les pixels clairs peu saturés
# (lettres blanches) et leur contour ; 'bg' repeint le fond de la planche.
ERASE = {
    'right': [
        ((262, 944, 302, 984), 'rect'),      # osy graphics
        ((440, 935, 620, 992), 'rect'),      # DRIVER / CO DRIVER (vitre)
        ((396, 993, 474, 1021), 'rect'),     # sparco
        ((664, 1007, 750, 1035), 'rect'),    # Hypertune
        ((243, 1057, 297, 1079), 'rect'),    # GTI
        ((466, 1120, 511, 1166), 'rect'),    # VW
        ((545, 1070, 990, 1195), 'light'),   # CAR & CARS + silhouette
        ((498, 1196, 587, 1224), 'rect'),    # IRP
        ((1145, 1037, 1216, 1066), 'rect'),  # MOTUL
        ((994, 1104, 1026, 1163), 'rect'),   # badge VW motorsport
        ((884, 1226, 957, 1255), 'rect'),    # OZ racing
        ((1075, 818, 1440, 930), 'bg'),      # GTI du fond
    ],
    'top': [
        ((394, 156, 474, 181), 'rect'), ((394, 652, 474, 681), 'rect'),      # sparco
        ((662, 130, 752, 170), 'rect'), ((662, 665, 752, 706), 'rect'),      # Hypertune
        ((258, 187, 302, 218), 'rect'), ((258, 612, 302, 645), 'rect'),      # osy
        ((448, 272, 606, 570), 'mrt'),                                       # MRT macila rally team
        ((1244, 292, 1312, 528), 'light'),                                   # CAR & CARS capot
        ((1398, 390, 1428, 444), 'rect'),                                    # VW
    ],
    'front': [
        ((912, 1457, 1306, 1492), 'rect'),   # bandeau macila rally team
        ((995, 1593, 1224, 1638), 'light'),  # CAR & CARS
        ((1083, 1663, 1138, 1714), 'rect'),  # VW
        ((790, 1390, 845, 1495), 'bg'),      # osy graphics du fond
    ],
    'rear': [
        ((246, 1464, 606, 1499), 'rect'),    # bandeau macila rally team
        ((406, 1590, 454, 1634), 'rect'),    # VW
        ((340, 1694, 512, 1744), 'light'),   # CAR & CARS
        ((690, 1390, 745, 1500), 'bg'),      # osy graphics du fond
    ],
}
# Phares et feux dessinés : repeints en noir (sauf la peinture vive autour).
LAMPS = {
    'right': [(1296, 1074, 1426, 1142), (150, 1000, 262, 1084)],
    'top': [],
    'front': [(842, 1640, 988, 1706), (1232, 1640, 1380, 1706)],
    'rear': [(168, 1572, 268, 1652), (592, 1572, 694, 1652)],
}
# Roues dessinées devant la carrosserie sur la vue de côté : passage de roue noir.
WHEELS = [(337, 1190, 108), (1157, 1190, 108)]

FONTS = '/usr/share/fonts/opentype/inter/'


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for f in (FONTS + name, '/usr/share/fonts/truetype/freefont/FreeSansBoldOblique.ttf'):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


# ---------- Préparation des vues ----------

def clean(rgb: np.ndarray) -> np.ndarray:
    """Débruitage léger (artefacts JPEG) et petit renforcement des contours."""
    a = cv2.bilateralFilter(rgb, 5, 18, 3)
    blur = cv2.GaussianBlur(a, (0, 0), 1.2).astype(np.float32)
    a = np.clip(a.astype(np.float32) * 1.45 - blur * 0.45, 0, 255)
    return a.astype(np.uint8)


def paint_mask(a: np.ndarray) -> np.ndarray:
    """Peinture vive de la voiture (vert acide, cyan, rose)."""
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    lime = (g > 140) & (g > r + 15) & (g > b + 70)
    cyan = (g > 130) & (b > 130) & (r < 130)
    pink = (r > 160) & (g < 130) & (b > 60)
    return lime | cyan | pink


def directional_fill(a: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """Comble chaque trou en prolongeant les bandes voisines dans leur direction.

    Pour chaque zone, la direction dominante des bandes est estimée sur un anneau autour du trou
    (tenseur de structure) ; chaque pixel du trou prend la couleur du pixel connu le plus proche le
    long de cette direction (bords nets, pas de flou). Les restes sont finis par cv2.inpaint."""
    out = a.copy()
    h, w = hole.shape
    n, lab = cv2.connectedComponents(cv2.dilate(hole.astype(np.uint8), np.ones((9, 9), np.uint8)))
    grey = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(np.float32)
    # contraste sur la teinte aussi : les bandes rose / cyan ont des gris voisins
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV).astype(np.float32)
    feat = [grey, hsv[..., 0] * 1.4, a[..., 0].astype(np.float32), a[..., 2].astype(np.float32)]
    left = hole.copy()
    comps = []
    T = 44
    for k in range(1, n):
        comp = (lab == k) & hole
        ys, xs = np.nonzero(comp)
        if not len(ys):
            continue
        if np.ptp(ys) < 1.5 * T and np.ptp(xs) < 1.5 * T:
            comps.append(comp)
            continue
        # grande zone : direction estimée par tuile
        for ty in range(ys.min(), ys.max() + 1, T):
            for tx in range(xs.min(), xs.max() + 1, T):
                c = np.zeros_like(comp)
                c[ty:ty + T, tx:tx + T] = comp[ty:ty + T, tx:tx + T]
                if c.any():
                    comps.append(c)
    for comp in comps:
        ring = cv2.dilate(comp.astype(np.uint8), np.ones((31, 31), np.uint8)).astype(bool) & ~cv2.dilate(hole.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        jxx = jyy = jxy = 0.0
        for f in feat:
            gx = cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=3)[ring]
            gy = cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=3)[ring]
            jxx += float((gx * gx).sum()); jyy += float((gy * gy).sum()); jxy += float((gx * gy).sum())
        # direction de plus faible variation = le long des bandes
        ang = 0.5 * np.arctan2(2 * jxy, jxx - jyy) + np.pi / 2
        dx, dy = np.cos(ang), np.sin(ang)
        ys, xs = np.nonzero(comp)
        best = np.full(len(ys), 1e9); col = np.zeros((len(ys), 3), np.float32)
        found_a = np.zeros(len(ys), bool); found_b = np.zeros(len(ys), bool)
        ca = np.zeros((len(ys), 3), np.float32); cb = np.zeros((len(ys), 3), np.float32)
        da = np.zeros(len(ys)); db = np.zeros(len(ys))
        for t in range(1, 400):
            for sgn, found, cc, dd in ((1, found_a, ca, da), (-1, found_b, cb, db)):
                px = np.round(xs + sgn * t * dx).astype(int); py = np.round(ys + sgn * t * dy).astype(int)
                inside = (px >= 0) & (px < w) & (py >= 0) & (py < h)
                pxc, pyc = np.clip(px, 0, w - 1), np.clip(py, 0, h - 1)
                ok = inside & ~hole[pyc, pxc] & ~found
                # on saute 2 px de plus pour éviter le liseré d'antialiasing du bord du trou
                qx = np.clip(np.round(xs + sgn * (t + 2) * dx).astype(int), 0, w - 1)
                qy = np.clip(np.round(ys + sgn * (t + 2) * dy).astype(int), 0, h - 1)
                cc[ok] = a[qy[ok], qx[ok]]
                dd[ok] = t
                found |= ok
            if (found_a & found_b).all():
                break
        both = found_a & found_b
        pick_a = found_a & (~found_b | (da <= db))
        col = np.where(pick_a[:, None], ca, cb)
        okk = found_a | found_b
        out[ys[okk], xs[okk]] = col[okk].astype(np.uint8)
        left[ys[okk], xs[okk]] = False
    if left.any():
        out = cv2.inpaint(out, left.astype(np.uint8) * 255, 5, cv2.INPAINT_TELEA)
    # adoucit l'escalier des frontières reconstruites
    sm = cv2.medianBlur(out, 3)
    out[hole] = sm[hole]
    return out


def view(src: np.ndarray, name: str) -> np.ndarray:
    (x0, y0, x1, y1), _ = CROPS[name]
    a = clean(np.ascontiguousarray(src[y0:y1, x0:x1]))
    h, w = a.shape[:2]
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    mx, mn = a.max(-1).astype(int), a.min(-1).astype(int)
    hole = np.zeros((h, w), np.uint8)
    def box(rect):
        ax, ay, bx, by = rect
        m = np.zeros((h, w), bool)
        m[max(0, ay - y0):max(0, by - y0), max(0, ax - x0):max(0, bx - x0)] = True
        return m
    for rect, mode in ERASE[name]:
        m = box(rect)
        if mode == 'bg':
            a[m] = BG
            continue
        if mode == 'light':
            # lettres et traits blancs, avec leurs cernes noir et vert
            fg = m & (mx - mn < 70) & (mx > 120)
            m = cv2.dilate(fg.astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool) & m
        elif mode == 'mrt':
            light = m & (mx - mn < 70) & (mx > 130)
            pinkm = m & (r > 110) & (r > g + 50) & (b > 50)
            # le rose du toit hors du monogramme (bandes) reste : seulement la zone centrale
            core = box((470, 272, 606, 568))
            m = light | (pinkm & core)
            m = cv2.dilate(m.astype(np.uint8), np.ones((11, 11), np.uint8)).astype(bool) & box(rect)
        hole |= m.astype(np.uint8)
    if hole.any():
        a = directional_fill(a, hole.astype(bool))
    # Phares / feux : tout ce qui n'est pas peinture vive devient noir.
    for rect in LAMPS[name]:
        m = box(rect) & ~paint_mask(a)
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)).astype(bool) & box(rect)
        soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8)[..., None]
        a = (a * (1 - soft) + np.array(LAMP) * soft).astype(np.uint8)
    if name == 'right':
        yy, xx = np.mgrid[y0:y1, x0:x1]
        for (cx, cy, rad) in WHEELS:
            d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
            t = np.clip(rad + 0.5 - d, 0, 1)[..., None]
            a = (a * (1 - t) + np.array(LAMP) * t).astype(np.uint8)
    return a


# ---------- Sponsors fictifs (sprites RGBA) ----------

def word(s: str, fname: str, size: int, fill, stroke=0, stroke_fill=None, track=0) -> Image.Image:
    f = font(fname, size)
    pad = stroke + 4
    l, t, r_, b_ = f.getbbox(s, stroke_width=stroke)
    wd = r_ - l + track * max(0, len(s) - 1) + 2 * pad
    im = Image.new('RGBA', (wd, b_ - t + 2 * pad), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if track:
        x = pad - l
        for ch in s:
            d.text((x, pad - t), ch, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
            x += f.getlength(ch) + track
    else:
        d.text((pad - l, pad - t), s, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
    return im


def fit(im: Image.Image, w: int, h: int) -> Image.Image:
    k = min(w / im.width, h / im.height)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def stack(*rows, gap=1, align='c') -> Image.Image:
    w = max(r.width for r in rows)
    h = sum(r.height for r in rows) + gap * (len(rows) - 1)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    y = 0
    for r in rows:
        x = (w - r.width) // 2 if align == 'c' else 0
        im.alpha_composite(r, (x, y))
        y += r.height + gap
    return im


LIME_EDGE = (150, 230, 30)


def spline(pts, n=90):
    """Catmull-Rom passant par les points."""
    P = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = [np.array(q, float) for q in P[i - 1:i + 3]]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(np.array(pts[-1], float))
    return out


def stroke(d: ImageDraw.ImageDraw, pts, wmax, color, extra=0.0, peak=0.4):
    """Trait effilé : fin aux deux bouts, épais vers « peak » (fraction de la longueur)."""
    q = spline(pts)
    n = len(q)
    for i in range(n - 1):
        u = i / (n - 1)
        k = (u / peak) if u < peak else (1 - u) / (1 - peak)
        k = max(0.0, k) ** 0.6
        r = wmax * k / 2 + extra
        if r <= 0.3:
            continue
        x, y = q[i]
        d.ellipse((x - r, y - r, x + r, y + r), fill=color)


def main_mark(w: int, h: int) -> Image.Image:
    """« PIXELS & CO » : grand lettrage blanc italique cerné de noir et de vert acide, sous une
    silhouette de voiture en traits effilés (même esprit que le logo de la planche, dessin original)."""
    S = 3
    W_, H_ = w * S, h * S
    im = Image.new('RGBA', (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    P = lambda pts: [(u * W_, v * H_) for u, v in pts]
    strokes = [
        (P([(0.24, 0.30), (0.36, 0.13), (0.55, 0.04), (0.74, 0.09), (0.90, 0.26)]), 0.065 * H_, 0.45),   # pavillon
        (P([(0.01, 0.62), (0.05, 0.42), (0.18, 0.31), (0.42, 0.30), (0.64, 0.35)]), 0.085 * H_, 0.25),   # capot / bas de caisse
        (P([(0.74, 0.32), (0.92, 0.34), (0.985, 0.46), (0.95, 0.66)]), 0.075 * H_, 0.45),                 # hayon
    ]
    for pts, wm, pk in strokes:
        stroke(d, pts, wm, LIME_EDGE, extra=0.022 * H_, peak=pk)
    for pts, wm, pk in strokes:
        stroke(d, pts, wm, (20, 20, 22), extra=0.011 * H_, peak=pk)
    for pts, wm, pk in strokes:
        stroke(d, pts, wm, (238, 238, 236), peak=pk)
    f = font('InterDisplay-BlackItalic.otf', 200)
    t1 = word('PIXELS & CO', 'InterDisplay-BlackItalic.otf', 200, (0, 0, 0, 0), stroke=26, stroke_fill=LIME_EDGE)
    t2 = word('PIXELS & CO', 'InterDisplay-BlackItalic.otf', 200, (0, 0, 0, 0), stroke=14, stroke_fill=(20, 20, 22))
    t3 = word('PIXELS & CO', 'InterDisplay-BlackItalic.otf', 200, (238, 238, 236), stroke=0)
    t = Image.new('RGBA', t1.size, (0, 0, 0, 0))
    t.alpha_composite(t1)
    t.alpha_composite(t2, ((t1.width - t2.width) // 2, (t1.height - t2.height) // 2))
    t.alpha_composite(t3, ((t1.width - t3.width) // 2, (t1.height - t3.height) // 2))
    t = fit(t, int(W_ * 0.86), int(H_ * 0.6))
    im.alpha_composite(t, ((W_ - t.width) // 2 + int(W_ * 0.02), H_ - t.height))
    return im.resize((w, h), Image.LANCZOS)


def volta(w, h):
    """Équivalent sparco : boîte blanche, nom bleu souligné."""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=3, fill=(250, 250, 250), outline=(30, 70, 160), width=1)
    t = fit(word('VOLTA', 'InterDisplay-ExtraBoldItalic.otf', 80, (24, 72, 170)), int(w * 0.82), int(h * 0.62))
    im.alpha_composite(t, ((w - t.width) // 2, int(h * 0.08)))
    d.line((int(w * 0.14), int(h * 0.82), int(w * 0.86), int(h * 0.82)), fill=(24, 72, 170), width=max(1, h // 10))
    return im


def turboline(w, h):
    a = word('TURBOLINE', 'InterDisplay-BlackItalic.otf', 80, WHITE)
    b = word('INJECTION', 'Inter-SemiBold.otf', 40, WHITE, track=6)
    a = fit(a, w, int(h * 0.68)); b = fit(b, int(w * 0.5), int(h * 0.28))
    return stack(a, b)


def apex(w, h, color=(58, 60, 64)):
    return fit(word('APEX OIL', 'InterDisplay-BlackItalic.otf', 80, color), w, h)


def badge_r5(w, h):
    return fit(word('R5', 'InterDisplay-Black.otf', 80, (16, 16, 18), track=10), w, h)


def kinetic(w, h, color=(16, 16, 18)):
    """Équivalent osy graphics : monogramme en hexagone et nom en petit dessous."""
    hh = int(h * 0.68)
    S = 4
    m = Image.new('RGBA', (hh * S, hh * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(m)
    c = hh * S / 2
    hexa = [(c + c * 0.95 * np.cos(np.pi / 3 * i + np.pi / 6), c + c * 0.95 * np.sin(np.pi / 3 * i + np.pi / 6)) for i in range(6)]
    d.polygon(hexa, outline=color, width=int(hh * S * 0.12))
    f = font('InterDisplay-BlackItalic.otf', int(hh * S * 0.62))
    d.text((c, c), 'K', font=f, fill=color, anchor='mm')
    m = m.resize((hh, hh), Image.LANCZOS)
    t = fit(word('KINETIC', 'Inter-Bold.otf', 40, color, track=4), w, h - hh - 1)
    return stack(m, t)


def orbit(w, h, color=(16, 16, 18)):
    a = fit(word('ORBIT', 'InterDisplay-BlackItalic.otf', 80, color), int(w * 0.55), h)
    b = fit(word('RACING', 'Inter-Bold.otf', 40, color, track=3), int(w * 0.42), h // 2 - 1)
    c = fit(word('PARTS', 'Inter-Bold.otf', 40, color, track=3), int(w * 0.42), h // 2 - 1)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    im.alpha_composite(a, (0, (h - a.height) // 2))
    im.alpha_composite(stack(b, c, align='l'), (a.width + 3, (h - b.height - c.height - 1) // 2))
    return im


def zenith(w, h):
    a = word('ZENITH', 'InterDisplay-SemiBoldItalic.otf', 80, (0, 0, 0, 0), stroke=4, stroke_fill=WHITE)
    b = word('WHEELS', 'Inter-SemiBold.otf', 40, WHITE, track=8)
    return stack(fit(a, w, int(h * 0.66)), fit(b, int(w * 0.6), int(h * 0.3)))


def emblem(d_: int, chrome=True) -> Image.Image:
    """Équivalent du rond VW : cercle chromé et monogramme R fictif."""
    S = 4
    D = d_ * S
    im = Image.new('RGBA', (D, D), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse((0, 0, D - 1, D - 1), fill=(32, 34, 38))
    d.ellipse((D * 0.04, D * 0.04, D * 0.96, D * 0.96), fill=(214, 216, 220))
    d.ellipse((D * 0.13, D * 0.13, D * 0.87, D * 0.87), fill=(30, 32, 38))
    f = font('InterDisplay-BlackItalic.otf', int(D * 0.56))
    d.text((D / 2, D * 0.52), 'R', font=f, fill=(222, 224, 228), anchor='mm')
    return im.resize((d_, d_), Image.LANCZOS)


def sport_badge(w, h):
    """Équivalent du badge motorsport : petit écusson blanc liseré."""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=3, outline=WHITE, width=2)
    e = emblem(int(w * 0.62))
    im.alpha_composite(e, ((w - e.width) // 2, int(h * 0.14)))
    t = fit(word('SPORT', 'Inter-Bold.otf', 40, WHITE, track=2), int(w * 0.8), int(h * 0.2))
    im.alpha_composite(t, ((w - t.width) // 2, int(h * 0.68)))
    return im


def prt(w, h):
    """Monogramme de toit (équivalent MRT) : grandes lettres blanches italiques, trait rose."""
    S = 3
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
    t = word('PRT', 'InterDisplay-BlackItalic.otf', 300, WHITE, track=10)
    t = fit(t, int(w * S * 0.98), int(h * S * 0.84))
    im.alpha_composite(t, ((w * S - t.width) // 2, h * S - t.height))
    d = ImageDraw.Draw(im)
    # arc rose qui enjambe le monogramme
    W_, H_ = w * S, h * S
    pts = [(W_ * (0.22 + 0.5 * u), H_ * (0.95 - 0.9 * np.sin(np.pi * u * 0.62) ** 1.2)) for u in np.linspace(0, 1, 60)]
    for i in range(59):
        k = 1 - abs(i / 59 - 0.45)
        d.line([pts[i], pts[i + 1]], fill=PINK, width=int(H_ * 0.075 * k) + 2)
    # petites virgules de vitesse devant (comme sur la planche)
    for j in range(3):
        x = W_ * (0.02 + 0.06 * j); y = H_ * (0.42 + 0.12 * j)
        d.polygon([(x, y), (x + W_ * 0.05, y - H_ * 0.03), (x + W_ * 0.035, y + H_ * 0.06), (x - W_ * 0.01, y + H_ * 0.08)], fill=WHITE)
    return im.resize((w, h), Image.LANCZOS)


def team(w, h, color=PINK):
    return fit(word('pixels rally team', 'InterDisplay-Bold.otf', 120, color), w, h)


def banner(w, h, band=WHITE):
    """Bandeau de pare-brise : bande claire, monogramme et « pixels rally team » en rose."""
    im = Image.new('RGBA', (w, h), band + (255,))
    m = fit(word('PRT', 'InterDisplay-BlackItalic.otf', 80, (16, 16, 18)), int(w * 0.11), int(h * 0.62))
    im.alpha_composite(m, (int(w * 0.025), (h - m.height) // 2))
    d = ImageDraw.Draw(im)
    d.line((int(w * 0.025), int(h * 0.2), int(w * 0.025) + m.width, int(h * 0.12)), fill=PINK, width=max(2, h // 12))
    t = team(int(w * 0.78), int(h * 0.8))
    im.alpha_composite(t, (int(w * 0.17) + (int(w * 0.8) - t.width) // 2, (h - t.height) // 2))
    return im


def put(canvas: Image.Image, spr: Image.Image, center, rotate=0):
    if rotate:
        spr = spr.rotate(rotate, expand=True, resample=Image.BICUBIC)
    canvas.alpha_composite(spr, (int(round(center[0] - spr.width / 2)), int(round(center[1] - spr.height / 2))))


# Sponsors de chaque vue : (sprite, centre dans la planche, rotation).
def sponsors(name: str):
    def c(a, b, cx, cy):
        return ((a + cx) / 2, (b + cy) / 2)
    if name == 'right':
        return [
            (kinetic(36, 34), c(263, 946, 300, 982), 0),
            (volta(74, 24), c(398, 995, 472, 1019), 0),
            (turboline(80, 24), c(666, 1009, 748, 1034), 0),
            (badge_r5(46, 17), c(245, 1059, 295, 1077), 0),
            (emblem(40), c(469, 1123, 508, 1163), 0),
            (main_mark(420, 118), (770, 1131), 0),
            (orbit(84, 22), c(500, 1198, 584, 1221), 0),
            (apex(68, 22), c(1146, 1039, 1214, 1064), 0),
            (sport_badge(26, 50), c(997, 1107, 1023, 1159), 0),
            (zenith(62, 26), c(890, 1229, 954, 1254), 0),
        ]
    if name == 'top':
        return [
            (volta(74, 24), c(397, 157, 471, 180), 0), (volta(74, 24), c(397, 654, 471, 679), 0),
            (turboline(80, 32), c(666, 133, 748, 166), 0), (turboline(80, 32), c(666, 669, 748, 703), 0),
            (kinetic(36, 30), c(260, 189, 300, 216), 180), (kinetic(36, 30), c(260, 614, 300, 643), 0),
            (prt(286, 120), (514, 420), 90),
            (team(255, 30), (588, 432), 90),
            (main_mark(228, 62), (1278, 410), 90),
            (emblem(26), (1412, 417), 0),
        ]
    if name == 'front':
        return [
            (banner(392, 32), c(912, 1459, 1306, 1491), 0),
            (main_mark(226, 44), c(998, 1594, 1222, 1637), 0),
            (emblem(48), c(1086, 1665, 1135, 1712), 0),
        ]
    if name == 'rear':
        return [
            (banner(352, 30, band=(214, 214, 218)), c(250, 1467, 603, 1497), 0),
            (emblem(40), c(410, 1592, 450, 1632), 0),
            (main_mark(168, 46), c(342, 1695, 510, 1742), 0),
        ]
    return []


def main(path: str, out: str) -> None:
    src = np.asarray(Image.open(path).convert('RGB'))
    atlas = Image.new('RGBA', ATLAS, LAMP + (255,))
    for name in ('right', 'top', 'front', 'rear'):
        (x0, y0, x1, y1), at = CROPS[name]
        base = view(src, name)
        spr = sponsors(name)
        def layer(img: np.ndarray, mirror: bool) -> Image.Image:
            im = Image.fromarray(img, 'RGB').convert('RGBA')
            w = im.width
            for s, (cx, cy), rot in spr:
                cx -= x0; cy -= y0
                if mirror:
                    cx = w - 1 - cx
                put(im, s, (cx, cy), rot)
            return im
        atlas.paste(layer(base, False), at)
        if name == 'right':
            # Côté gauche : vue miroir, lettrage redessiné à l'endroit.
            atlas.paste(layer(np.ascontiguousarray(base[:, ::-1]), True), LEFT_AT)
    # Palette adaptative de 256 couleurs, tramée (invisible à l'œil, ≈ 1 Mo au lieu de 2,5 Mo).
    rgb = atlas.convert('RGB')
    pal = rgb.quantize(256, method=Image.Quantize.MEDIANCUT)
    rgb.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG).save(out, compress_level=9)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'src/vehicles/rallyHatch/livery.png')
