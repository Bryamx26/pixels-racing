#!/usr/bin/env python3
"""
Sculpte la carrosserie de la Rafale R5 et écrit src/vehicles/rallyHatch/model.bin.

    pip install numpy scikit-image shapely pymeshlab mapbox_earcut
    python3 tools/rafale/build_model.py [pas en m, 0.004 par défaut]

La forme est relevée sur les cinq vues fournies par le joueur (côté, dessus, face, arrière, trois
quarts). La caisse est un champ de distance : flancs z = W(x, y), dessus y = T(x, z), face avant
x = F(y, z) et arrière x = B(y, z). Vitres, optiques, entrées d'air et passages de roue y sont
découpés selon leur contour dans la vue où il a été relevé, avec leurs parois et leur fond. Une seule moitié (z >= 0) est calculée ; le jeu ajoute l'autre par symétrie.
Repère : mètres, x vers l'avant, y vers le haut, z vers la droite, origine au sol.
"""
import struct
import sys
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import pymeshlab
from shapely.geometry import LineString, Polygon
from skimage.measure import marching_cubes

H = float(sys.argv[1]) if len(sys.argv) > 1 else 0.004
OUT = Path(__file__).resolve().parents[2] / 'src/vehicles/rallyHatch/model.bin'
AXLE_F, AXLE_R, HUB = 1.2045, -1.3505, 0.33
ARCH = 0.362

# --- Petits outils ------------------------------------------------------------------------------


def curve(pts):
    """Courbe lisse (Hermite monotone) par des points (t, valeur)."""
    p = np.array(sorted(pts), float)
    t, v = p[:, 0], p[:, 1]
    d = np.diff(v) / np.diff(t)
    m = np.zeros(len(t))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(t) - 1):
        m[i] = 0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])

    def f(x):
        x = np.clip(np.asarray(x, float), t[0], t[-1])
        i = np.clip(np.searchsorted(t, x, 'right') - 1, 0, len(t) - 2)
        h = t[i + 1] - t[i]
        s = (x - t[i]) / h
        return ((1 + 2 * s) * (1 - s) ** 2 * v[i] + s * (1 - s) ** 2 * h * m[i] + s * s * (3 - 2 * s) * v[i + 1] + s * s * (s - 1) * h * m[i + 1])
    return f


def line(pts):
    p = np.array(sorted(pts), float)
    return lambda x: np.interp(x, p[:, 0], p[:, 1])


def step(a, b, x):
    s = np.clip((np.asarray(x) - a) / (b - a), 0, 1)
    return s * s * (3 - 2 * s)


def smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k * 0.25


def smin(a, b, k):
    return -smax(-a, -b, k)


def rounded(pts, r=0.008):
    """Polygone aux coins arrondis."""
    p = Polygon(pts).buffer(0)
    if r:
        p = p.buffer(-r, 6).buffer(2 * r, 6).buffer(-r, 6)
    return p


def sdf(poly, a, b):
    """Distance signée (négative dedans) des points (a, b) à un polygone."""
    a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
    rings = [np.array(poly.exterior.coords)] + [np.array(i.coords) for i in poly.interiors]
    d2 = np.full(a.shape, 1e9)
    inside = np.zeros(a.shape, bool)
    for q in rings:
        for (x0, y0), (x1, y1) in zip(q[:-1], q[1:]):
            ex, ey = x1 - x0, y1 - y0
            wx, wy = a - x0, b - y0
            s = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-18), 0, 1)
            d2 = np.minimum(d2, (wx - ex * s) ** 2 + (wy - ey * s) ** 2)
            if y0 != y1:
                inside ^= ((y0 > b) != (y1 > b)) & (a < ex * (b - y0) / ey + x0)
    return np.where(inside, -1, 1) * np.sqrt(d2)


# Les vues de face et d'arrière sont en perspective : hauteur lue -> hauteur de la vue de côté.
FY = line([(0, 0), (.1, .1), (.235, .225), (.39, .38), (.5, .485), (.555, .53), (.655, .614), (.735, .687), (.945, .877), (1.3, 1.212), (1.37, 1.285)])
RY = line([(0, 0), (.2, .185), (.3, .3), (.345, .34), (.56, .54), (.585, .56), (.74, .692), (.918, .855), (.975, .9), (1.28, 1.2)])
front = lambda pts: [(z, float(FY(y))) for z, y in pts]
rear = lambda pts: [(z, float(RY(y))) for z, y in pts]

# --- Formes relevées ------------------------------------------------------------------------------
# Profil médian, vue de côté.
TOP = curve([(-2.2, 1.0), (-1.7, 1.16), (-1.5, 1.213), (-1.3, 1.243), (-1.0, 1.268), (-.6, 1.287), (-.3, 1.289), (0, 1.272), (.2, 1.238), (.32, 1.2), (.62, 1.036), (.86, .904), (.93, .874), (1.05, .865), (1.2, .851), (1.4, .826), (1.6, .79), (1.75, .751), (1.88, .705), (1.97, .655), (2.02, .615), (2.2, .4)])
HOOD_DROP = curve([(.8, .02), (1.0, .066), (1.3, .083), (1.5, .09), (1.7, .085), (2.0, .03)])
# Flanc au droit des portes, puis pavillon rentrant.
DOOR = curve([(.0, .80), (.13, .845), (.15, .858), (.2, .862), (.214, .858), (.226, .834), (.234, .828), (.26, .833), (.285, .840), (.30, .8425), (.34, .8445)])
DOOR_UP = curve([(.34, .8445), (.5, .848), (.62, .846), (.76, .838)])
CREASE = lambda x: .7295 - .0352 * x  # ligne d'épaule
CABIN = curve([(-.0, .846), (.045, .832), (.09, .806), (.13, .772), (.15, .757), (.22, .713), (.3, .668), (.4, .609), (.5, .545), (.55, .505), (.7, .35)])
P_BEAM = curve([(0, 2.086), (.3, 2.07), (.47, 2.022), (.56, 1.98), (.67, 1.862), (.77, 1.725), (.83, 1.645), (.88, 1.58), (.915, 1.53), (.935, 1.4), (1.1, .5)])
P_LOW = curve([(0, 2.076), (.3, 2.062), (.47, 2.02), (.56, 1.988), (.67, 1.888), (.77, 1.785), (.845, 1.695), (.89, 1.625), (.918, 1.56), (.935, 1.4), (1.1, .5)])
P_LAMP = curve([(0, 2.038), (.3, 2.022), (.47, 1.975), (.6, 1.868), (.7, 1.738), (.8, 1.6), (.86, 1.572), (.91, 1.54), (.935, 1.42), (1.1, .5)])
R_LAMP = curve([(0, -1.968), (.3, -1.96), (.42, -1.94), (.6, -1.868), (.7, -1.775), (.785, -1.675), (.86, -1.69), (.91, -1.655), (.935, -1.5), (1.1, -.5)])
R_BUMP = curve([(0, -2.036), (.35, -2.028), (.56, -1.992), (.68, -1.912), (.79, -1.825), (.86, -1.76), (.9, -1.715), (.92, -1.65), (.94, -1.5), (1.1, -.5)])
R_LEAN = curve([(.4, 0), (.78, .002), (.82, .015), (.86, .045), (.905, .09), (1.0, .208), (1.1, .332), (1.2, .455), (1.35, .6)])
BROW = line([(0, .372), (.555, .378), (.6, .418), (.8, .44), (.9, .447), (1.2, .447)])  # arête du bouclier avant


def W(x, y):
    """Demi-largeur de la caisse à la station x et à la hauteur y."""
    c = CREASE(np.clip(x, -1.25, .85))
    above = CABIN(y - c)
    below = np.where(y < .34, DOOR(y), DOOR_UP(np.minimum(y, .76)))
    # Arête d'épaule : la tôle rentre de 6 mm juste dessous.
    fade = step(-1.3, -1.0, x) * (1 - step(.62, .95, x))
    d = np.maximum(c - y, 0)
    below = below - .0065 * fade * step(0, .014, d) * np.exp(-np.maximum(d - .014, 0) / .06)
    w = np.where(y > c, above, below)
    w = w - .012 * np.clip(np.abs(x) - .3, 0, 1.2) * step(.0, .15, y - c)
    # Ailes élargies : flanc droit, puis pan incliné vers l'épaule.
    for ax, side in ((AXLE_F, 1), (AXLE_R, -1)):
        u = (x - ax) * side
        r = np.hypot(x - ax, y - HUB)
        near = step(-.88, -.37, u)
        up = np.clip((y - .69) / .14, 0, 1)
        fl = .914 - .083 * up
        # Lèvre du passage de roue : bande biseautée de 3,5 cm.
        fl = fl - .7 * np.clip(ARCH + .036 - r, 0, .036)
        k = near * (1 - step(.0, .17, y - .70))
        w = np.maximum(w, w + (fl - w) * k)
    # Bas de caisse seulement entre les roues.
    return w


def T(x, z):
    bow = np.interp(x, [-.3, .3, .95, 1.05], [.0, .1, .1, .0])
    xs = x + bow * np.minimum(z / .7, 1.2) ** 2
    t = TOP(xs)
    cab = 1 - step(.80, 1.0, xs)
    crown = .036 * (np.minimum(z, .8) / .5) ** 2.6 * step(.55, .15, xs)
    hood = HOOD_DROP(x) * (np.minimum(z, .95) / .72) ** 2.6
    # Capot : partie centrale légèrement bombée, bordée par une nervure.
    zr = np.interp(x, [.95, 2.0], [.62, .43])
    rib = .013 * (1 - step(zr - .02, zr + .02, z)) * step(1.08, 1.3, x) * (1 - step(1.85, 1.97, x))
    return t - np.where(xs < .55, crown * cab, 0) - hood * (1 - cab) + rib - .004 * (1 - cab)


def F(y, z):
    beam, low, lamp = P_BEAM(z), P_LOW(z), P_LAMP(z)
    up = beam + (lamp - beam) * np.clip((y - .478) / .055, 0, 1)
    b = BROW(z)
    k = np.clip((y - b) / .022, 0, 1)
    f = low + (up - low) * k
    f = f - .9 * np.maximum(y - .625, 0)
    # Lèvre basse.
    return f - .012 * step(.17, .16, y) + .02 * step(.15, .128, y)


def B(y, z):
    lamp, bump = R_LAMP(z), R_BUMP(z)
    lean = R_LEAN(y)
    b = lamp + lean
    b = b + .007 * step(.64, .628, y) * step(.5, .56, y)  # pli du hayon
    k = np.clip((.565 - y) / .032, 0, 1)
    b = b + (bump - b) * k
    # Plis du bouclier : creux entre les deux arêtes, puis bas fuyant.
    b = b + .012 * step(.52, .40, y) * step(.335, .36, y)
    return b + .30 * np.maximum(.335 - y, 0)


# Contours, vue de côté (x, y).
S_WINDOW = [(-1.31, .94), (-1.29, .905), (-1.0, .899), (-.4, .886), (.3, .851), (.75, .823), (.79, .825), (.796, .84), (.70, .905), (.5, 1.03), (.3, 1.13), (.1, 1.195), (-.1, 1.221), (-.4, 1.232), (-.8, 1.226), (-1.1, 1.206), (-1.19, 1.18), (-1.22, 1.14), (-1.3, .97)]
S_GLASS = [
    [(-1.29, .945), (-1.27, .914), (-1.053, .91), (-1.075, 1.188), (-1.165, 1.172), (-1.195, 1.14)],
    [(-1.018, .909), (-.413, .896), (-.458, 1.214), (-.7, 1.215), (-1.04, 1.194)],
    [(-.25, .892), (.545, .848), (.53, 1.002), (.3, 1.114), (.1, 1.178), (-.1, 1.205), (-.342, 1.215)],
    [(.575, .85), (.76, .838), (.565, .967)],
]
# Vue de face (z, y) et d'arrière.
F_WIND = [(-.2, 1.31), (.3, 1.307), (.52, 1.292), (.708, .93), (.708, .8), (-.2, .8)]  # le bas suit l'auvent (ZONE)
R_GLASS = [(-.2, 1.31), (.46, 1.3), (.52, 1.27), (.57, 1.19), (.655, .977), (-.2, .977)]
F_LAMP = front([(.812, .69), (.795, .72), (.74, .735), (.68, .722), (.47, .655), (.428, .567), (.52, .54), (.72, .556), (.79, .572), (.812, .61)])
F_GRILLE = front([(-.2, .654), (.47, .654), (.43, .57), (.41, .554), (-.2, .554)])
F_LOWER = front([(-.2, .39), (.548, .39), (.49, .29), (.462, .243), (.435, .232), (-.2, .232)])
F_SIDE = front([(.572, .377), (.66, .396), (.79, .403), (.822, .385), (.846, .232), (.812, .23), (.808, .258), (.62, .268), (.578, .285), (.6, .32), (.622, .362)])
F_SLOT = front([(-.2, .219), (.45, .217), (.56, .222), (.813, .231), (.846, .234), (.842, .21), (.79, .177), (.45, .168), (-.2, .172)])
R_LAMPS = rear([(.402, .825), (.425, .875), (.45, .888), (.6, .912), (.7, .918), (.728, .9), (.787, .74), (.62, .752), (.43, .808)])
R_PLATE = rear([(-.2, .513), (.315, .513), (.345, .5), (.402, .395), (-.2, .395)])
R_DIFF = [(-.2, .298), (.54, .298), (.575, .287), (.65, .205), (.65, .19), (-.2, .19)]
R_REFL = rear([(.6, .412), (.71, .408), (.735, .395), (.757, .37), (.7, .374), (.62, .398)])
R_VENT = rear([(.665, .316), (.715, .303), (.74, .275), (.765, .2), (.748, .2), (.72, .255)])
T_VENT = [(1.2, .65), (1.575, .568), (1.635, .43), (1.25, .545)]  # (x, z)

# --- Champ de distance ----------------------------------------------------------------------------
x = np.arange(-2.12, 2.14 + H, H)
y = np.arange(.06, 1.34 + H, H)
z = np.arange(-3 * H, .96 + H, H)
X2, Y2 = np.meshgrid(x, y, indexing='ij')


def slope(a, d1, d2):
    g1, g2 = np.gradient(a, d1, d2)
    return np.sqrt(1 + np.minimum(g1 ** 2 + g2 ** 2, 40))


za = np.abs(z)
w2 = W(X2, Y2)
f32 = np.float32
side = ((z[None, None, :] - w2[:, :, None]) / slope(w2, H, H)[:, :, None]).astype(f32)
t2 = T(x[:, None], za[None, :])
top = ((y[None, :, None] - t2[:, None, :]) / slope(t2, H, H)[:, None, :]).astype(f32)
f2 = F(y[:, None], za[None, :])
fr = ((x[:, None, None] - f2[None]) / slope(f2, H, H)[None]).astype(f32)
b2 = B(y[:, None], za[None, :])
bk = ((b2[None] - x[:, None, None]) / slope(b2, H, H)[None]).astype(f32)
base = smax(side, top, .05)
base = smax(base, fr, .016)
base = smax(base, bk, .02).astype(f32)
del side, top, fr, bk
POCKETS = {  # nom : contour, vue, arrondi des coins
    'window': (S_WINDOW, 'side', .012), 'wind': (front(F_WIND), 'front', .012), 'hatch': (rear(R_GLASS), 'rear', .012),
    'lamp': (F_LAMP, 'front', .008), 'grille': (F_GRILLE, 'front', .004), 'lower': (F_LOWER, 'front', .008),
    'intake': (F_SIDE, 'front', .006), 'slot': (F_SLOT, 'front', .004), 'tail': (R_LAMPS, 'rear', .012),
    'plate': (R_PLATE, 'rear', .01), 'diff': (R_DIFF, 'rear', .02), 'refl': (R_REFL, 'rear', .003),
    'rvent': (R_VENT, 'rear', .003), 'vent': (T_VENT, 'top', .012),
}
P = {n: (rounded(c, q), view) for n, (c, view, q) in POCKETS.items()}
bottom = line([(-2.1, .188), (-1.61, .188), (-1.6, .128), (1.5, .128), (1.52, .122), (2.1, .122)])

# --- Maillages ------------------------------------------------------------------------------------


def iso(field, level=0.0, org=(x[0], y[0], z[0]), h=H):
    v, f, _, _ = marching_cubes(field, level, spacing=(h, h, h))
    v = v + np.array(org)
    # Triangles vers l'extérieur.
    a = v[f[:20000]]
    n = np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]).mean(0)
    c = a.mean(1)
    i = np.round((c - np.array(org)) / h).astype(int)
    g = np.stack([field[tuple(np.minimum(i + d, np.array(field.shape) - 1).T)] - field[tuple(i.T)] for d in np.eye(3, dtype=int)], 1)
    if (np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]) * g).sum() < 0:
        f = f[:, ::-1]
    return v, f


def clip(v, f, s, keep=-1):
    """Garde la partie où s * keep >= 0 (coupe nette dans les triangles)."""
    s = s * keep
    inside = s >= 0
    cnt = inside[f].sum(1)
    out = [f[cnt == 3]]
    verts = [v]
    nv = len(v)
    for c in (1, 2):
        t = f[cnt == c]
        if not len(t):
            continue
        m = inside[t]
        k = np.argmax(m if c == 1 else ~m, 1)
        r = np.arange(len(t))
        a, b, d = t[r, k], t[r, (k + 1) % 3], t[r, (k + 2) % 3]
        p = v[a] + (v[b] - v[a]) * (s[a] / (s[a] - s[b]))[:, None]
        q = v[a] + (v[d] - v[a]) * (s[a] / (s[a] - s[d]))[:, None]
        ip = nv + np.arange(len(t))
        iq = ip + len(t)
        verts += [p, q]
        nv += 2 * len(t)
        if c == 1:
            out.append(np.stack([a, ip, iq], 1))
        else:
            out += [np.stack([ip, b, d], 1), np.stack([ip, d, iq], 1)]
    return compact(np.concatenate(verts), np.concatenate(out))


def compact(v, f):
    key = np.round(v / 2e-6).astype(np.int64)
    _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    v, f = v[idx], inv[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    used, inv = np.unique(f, return_inverse=True)
    return v[used], inv.reshape(-1, 3)


def quadric(v, f, target):
    ms = pymeshlab.MeshSet(verbose=False)
    ms.add_mesh(pymeshlab.Mesh(v, f))
    ms.meshing_decimation_quadric_edge_collapse(targetfacenum=int(target), preserveboundary=True, preservenormal=True, optimalplacement=True, planarquadric=True, planarweight=.0008, qualitythr=.25)
    m = ms.current_mesh()
    return m.vertex_matrix(), m.face_matrix()


def thin_border(v, f, tol=.0003, longest=.03):
    """Retire les sommets inutiles des bords (la décimation, elle, n'y touche pas)."""
    faces = [tuple(t) for t in f.tolist()]
    alive = [True] * len(faces)
    around = [set() for _ in v]
    for i, t in enumerate(faces):
        for a in t:
            around[a].add(i)
    e = np.sort(np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2), 1)
    e, c = np.unique(e, axis=0, return_counts=True)
    ring = {}
    for a, b in e[c == 1].tolist():
        ring.setdefault(a, set()).add(b)
        ring.setdefault(b, set()).add(a)
    P3 = v.tolist()

    def normal(t):
        (ax_, ay, az), (bx, by, bz), (cx, cy, cz) = (P3[k] for k in t)
        ux, uy, uz, wx, wy, wz = bx - ax_, by - ay, bz - az, cx - ax_, cy - ay, cz - az
        return uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx

    for b in list(ring):
        if len(ring.get(b, ())) != 2:
            continue
        a, d = ring[b]
        if len(ring[a]) != 2 or a == d or a in ring[d]:
            continue
        pa, pb, pd = v[a], v[b], v[d]
        L = np.linalg.norm(pd - pa)
        if L > longest or L < 1e-9 or np.linalg.norm(np.cross(pb - pa, pd - pa)) / L > tol:
            continue
        na = {k for i in around[a] for k in faces[i]}
        nb = {k for i in around[b] for k in faces[i]}
        if len((na & nb) - {a, b}) != 1:
            continue
        ok = True
        for i in around[b]:
            if a in faces[i]:
                continue
            n0, n1 = normal(faces[i]), normal([a if k == b else k for k in faces[i]])
            l0, l1 = sum(q * q for q in n0) ** .5, sum(q * q for q in n1) ** .5
            if l1 < 1e-12 or sum(p * q for p, q in zip(n0, n1)) < .9 * l0 * l1 and l0 > 1e-10:
                ok = False
                break
        if not ok:
            continue
        for i in list(around[b]):
            if a in faces[i]:
                alive[i] = False
                for k in faces[i]:
                    around[k].discard(i)
            else:
                faces[i] = tuple(a if k == b else k for k in faces[i])
                around[a].add(i)
        around[b].clear()
        del ring[b]
        ring[a].discard(b)
        ring[a].add(d)
        ring[d].discard(b)
        ring[d].add(a)
    return compact(v, np.array([t for t, k in zip(faces, alive) if k], int).reshape(-1, 3))


def reduce(v, f, target):
    if len(f) <= target:
        return v, f
    # D'abord assez de triangles pour garder la forme malgré les bords, très fins ; puis les bords.
    # Sous environ trois triangles par arête de bord, la décimation referme les trous.
    def rim(f):
        e = np.sort(np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2), 1)
        return int((np.unique(e, axis=0, return_counts=True)[1] == 1).sum())

    v, f = quadric(v, f, max(target, 5 * rim(f)))
    for _ in range(4):
        v, f = thin_border(v, f)
    target = max(target, 3 * rim(f))
    return quadric(v, f, target) if len(f) > target else (v, f)


def sample(field, p, org, h):
    q = (p - np.array(org)) / h
    q = np.clip(q, 0, np.array(field.shape) - 1.001)
    i = q.astype(int)
    t = q - i
    r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                k = (t[:, 0] if a else 1 - t[:, 0]) * (t[:, 1] if b else 1 - t[:, 1]) * (t[:, 2] if c else 1 - t[:, 2])
                r = r + k * field[i[:, 0] + a, i[:, 1] + b, i[:, 2] + c]
    return r


def refine(v, f, field, level=0.0, org=(x[0], y[0], z[0]), h=H, tol=.09, short=.0115, long=.15):
    """Coupe les arêtes le long desquelles la normale tourne trop, et recale les milieux sur la forme."""
    def normal(p):
        n = np.stack([sample(field, p + o, org, h) - sample(field, p - o, org, h) for o in np.eye(3) * h], 1)
        return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12), np.linalg.norm(n, axis=1) / (2 * h)

    for _ in range(6):
        e = np.sort(np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2), 1)
        ue, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True)
        inv = inv.reshape(-1, 3)
        a, b = v[ue[:, 0]], v[ue[:, 1]]
        L = np.linalg.norm(a - b, axis=1)
        nv = normal(v)[0]
        avg = nv[ue[:, 0]] + nv[ue[:, 1]]
        avg /= np.linalg.norm(avg, axis=1, keepdims=True) + 1e-12
        mid = (a + b) / 2
        nm, gm = normal(mid)
        turn = np.arccos(np.clip((avg * nm).sum(1), -1, 1))
        # Plus l'arête est longue, plus l'écart se voit : la tolérance baisse avec la longueur.
        cut = ((turn > np.clip(tol * .02 / L, tol / 4.5, tol)) & (L > short)) | (L > long)
        if not cut.any():
            break
        for _ in range(2):
            n, g = normal(mid)
            d = (sample(field, mid, org, h) - level) / np.maximum(g, .3)
            mid = np.where((cnt == 2)[:, None] & (np.abs(d) < .01)[:, None], mid - n * d[:, None], mid)
        new = np.full(len(ue), -1)
        new[cut] = len(v) + np.arange(cut.sum())
        v = np.concatenate([v, mid[cut]])
        m = new[inv]  # milieu de chaque côté (0-1, 1-2, 2-0)
        k = (m >= 0).sum(1)
        out = [f[k == 0]]
        t, q = f[k == 3], m[k == 3]
        out += [np.stack([t[:, 0], q[:, 0], q[:, 2]], 1), np.stack([q[:, 0], t[:, 1], q[:, 1]], 1), np.stack([q[:, 2], q[:, 1], t[:, 2]], 1), q]
        for c in (1, 2):
            t, q = f[k == c], m[k == c]
            if not len(t):
                continue
            s = np.argmax(q >= 0, 1) if c == 1 else (np.argmax(q < 0, 1) + 1) % 3
            i = np.arange(len(t))
            t = np.stack([t[i, (s + j) % 3] for j in range(3)], 1)
            q = np.stack([q[i, (s + j) % 3] for j in range(3)], 1)
            if c == 1:
                out += [np.stack([t[:, 0], q[:, 0], t[:, 2]], 1), np.stack([q[:, 0], t[:, 1], t[:, 2]], 1)]
            else:
                out += [np.stack([q[:, 0], t[:, 1], q[:, 1]], 1), np.stack([t[:, 0], q[:, 0], q[:, 1]], 1), np.stack([t[:, 0], q[:, 1], t[:, 2]], 1)]
        f = np.concatenate(out)
    return v, f


def shade(v, f, field=None, org=(x[0], y[0], z[0]), h=H, soft=.012):
    """Normales par coin de triangle : gradient du champ pris un peu à l'intérieur de la face."""
    tri = v[f]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-12
    if field is None:
        n = np.repeat(fn, 3, 0)
    else:
        c = tri.mean(1, keepdims=True)
        d = c - tri
        L = np.linalg.norm(d, axis=2, keepdims=True) + 1e-9
        p = (tri + d / L * np.minimum(L * .6, 1.3 * h)).reshape(-1, 3)
        e = h * 1.0
        n = np.stack([sample(field, p + o, org, h) - sample(field, p - o, org, h) for o in np.eye(3) * e], 1)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        flat = np.repeat(fn, 3, 0)
        # Un grand triangle ne peut pas s'écarter beaucoup de la tôle : au-delà, la normale lue
        # appartient à l'arête voisine, on la ramène vers celle de la face.
        size = np.repeat(np.linalg.norm(tri - np.roll(tri, 1, 1), axis=2).max(1), 3)
        lim = np.cos(np.clip(soft / size, .035, .7))
        c = (n * flat).sum(1)
        bad = c < lim
        side = n - c[:, None] * flat
        side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-12
        n[bad] = (flat * lim[:, None] + side * np.sqrt(1 - lim ** 2)[:, None])[bad]
    # Coins d'un même point presque d'accord : une seule normale, donc un seul sommet.
    _, at = np.unique(np.round(tri.reshape(-1, 3) * 1e4).astype(np.int32), axis=0, return_inverse=True)
    at = at.reshape(-1)
    mean = np.stack([np.bincount(at, n[:, k]) for k in range(3)], 1)
    mean = (mean / (np.linalg.norm(mean, axis=1, keepdims=True) + 1e-12))[at]
    near = (mean * n).sum(1) > .97
    n = np.where(near[:, None], mean, n)
    key = np.concatenate([np.round(tri.reshape(-1, 3) * 1e4), np.round(n * 90)], 1).astype(np.int32)
    _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return tri.reshape(-1, 3)[idx], n[idx], inv.reshape(-1, 3)


parts = {}


def add(mat, v, n, f, full=False):
    if len(f):
        parts.setdefault((mat, full), []).append((v, n, f))


AXES = {'side': (0, 1), 'front': (2, 1), 'rear': (2, 1), 'top': (0, 2)}


def sdf_view(poly, view, v):
    a, b = AXES[view]
    return sdf(poly, v[:, a], v[:, b])


def emit(mat, vf, target):
    v, f = vf
    if len(f):
        v, f = refine(*reduce(v, f, target), base)
        add(mat, *shade(v, f, base))


# --- Pièces plaquées sur la tôle ------------------------------------------------------------------
layers = {}


def layer(depth):
    if depth not in layers:
        v, f = iso(base, -depth)
        layers[depth] = clip(v, f, v[:, 2], 1)
    return layers[depth]


def patch(mat, poly, view, depth, target=60, zone=None, over=.012, panes=()):
    """Plaque suivant la caisse à la profondeur donnée, découpée par un contour (et percée de vitres)."""
    v, f = layer(depth)
    m = {'front': v[:, 0] > 1.3, 'rear': v[:, 0] < -1.35, 'side': v[:, 2] > .3, 'top': v[:, 1] > .5}[view]
    if zone in ('wind', 'hatch'):
        m = ZONE[zone](v) < over + .02
    x0, y0, x1, y1 = poly.bounds
    a, b = AXES[view]
    m &= (v[:, a] > x0 - .02) & (v[:, a] < x1 + .02) & (v[:, b] > y0 - .02) & (v[:, b] < y1 + .02)
    f = f[m[f].all(1)]
    if not len(f):
        return
    v, f = compact(v, f)
    for pane, edge in panes:
        # Bord du jonc 3 mm sous la vitre : on doit voir la route à travers, de l'habitacle.
        hole = sdf_view(pane, view, v) + .003
        v, f = clip(v, f, hole if edge is None else np.maximum(hole, ZONE[zone](v) - edge + .003), 1)
    v, f = clip(v, f, sdf_view(poly, view, v) if zone is None else np.maximum(sdf_view(poly, view, v), ZONE[zone](v) - over), -1)
    if len(f):
        v, f = refine(*reduce(v, f, target), base, -depth)
        add(mat, *shade(v, f, base, soft=.03))


def seam(pts, view, w=.0045, depth=-.0013, mat='seam', closed=False, smooth=True):
    """Joint de carrosserie : fin ruban sombre posé sur la tôle."""
    p = np.array(pts, float)
    if smooth and len(p) > 2:
        q = np.vstack([p[-1:], p, p[:2]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
        out = []
        for i in range(1, len(q) - 2):
            a, b, c, d = q[i - 1:i + 3]
            for t in np.arange(0, 1, .1):
                out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
        out.append(q[-2])
        p = np.array(out)
    # Rééchantillonnage tous les 1,5 cm.
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    if view == 'top':
        w, depth = w + .0015, depth - .0007
    n = max(2, int(L[-1] / .015) + 1)
    s = np.linspace(0, L[-1], n)
    p = np.stack([np.interp(s, L, p[:, 0]), np.interp(s, L, p[:, 1])], 1)
    d = np.gradient(p, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-12
    nrm = np.stack([-d[:, 1], d[:, 0]], 1) * w / 2
    P2 = np.concatenate([p + nrm, p - nrm])
    v, ok = drop(P2, view, -depth)
    i = np.arange(n - 1)
    f = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + 1 + n, i + n], 1)])
    f = f[ok[f].all(1)]
    e = np.linalg.norm(v[f] - np.roll(v[f], 1, 1), axis=2).max(1)
    f = f[e < .12]
    # Orientation vers l'extérieur.
    fn = np.cross(v[f][:, 1] - v[f][:, 0], v[f][:, 2] - v[f][:, 0])
    g = grad(v[f].mean(1))
    flip = (fn * g).sum(1) < 0
    f[flip] = f[flip][:, ::-1]
    add(mat, v, grad(v), f)


def grad(p):
    """Normale de la caisse aux points p."""
    n = np.stack([sample(base, p + o, (x[0], y[0], z[0]), H) - sample(base, p - o, (x[0], y[0], z[0]), H) for o in np.eye(3) * H], 1)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def drop(p2, view, lift, zone=None):
    """Projette des points 2D sur la tôle, le long de l'axe de la vue."""
    a, b, ax, s0, s1 = {'side': (0, 1, 2, .95, .2), 'front': (2, 1, 0, 2.13, 1.1), 'rear': (2, 1, 0, -2.11, -1.2), 'top': (0, 2, 1, 1.33, .4)}[view]
    if zone == 'wind':
        s0, s1 = 1.3, .1
    p = np.zeros((len(p2), 3))
    p[:, a], p[:, b] = p2[:, 0], p2[:, 1]
    t = np.linspace(s0, s1, 260)
    q = np.repeat(p[:, None], len(t), 1)
    q[:, :, ax] = t
    d = sample(base, q.reshape(-1, 3), (x[0], y[0], z[0]), H).reshape(len(p2), -1) - lift
    hit = d < 0
    ok = hit.any(1)
    k = np.maximum(hit.argmax(1), 1)
    r = np.arange(len(p2))
    d0, d1 = d[r, k - 1], d[r, k]
    p[:, ax] = t[k - 1] + (t[k] - t[k - 1]) * d0 / (d0 - d1 + 1e-12)
    return p, ok


# --- Caisse, découpée selon les contours ---------------------------------------------------------
V, FA = iso(base)
rest = clip(V, FA, V[:, 2], 1)  # moitié droite
ZONE = {  # partie de la caisse que la vue concerne
    'side': lambda v: .3 - v[:, 2], 'front': lambda v: 1.35 - v[:, 0], 'rear': lambda v: v[:, 0] + 1.35,
    'top': lambda v: np.maximum(.6 - v[:, 1], 1.1 - v[:, 0]),
    'wind': lambda v: np.maximum(.15 - v[:, 0], v[:, 0] - .925 + .1 * (v[:, 2] / .7) ** 2), 'hatch': lambda v: v[:, 0] + 1.2,
}


def opening(name, depth, wall, floor=None, target=300, panes=()):
    """Ouvre la caisse selon un contour, avec ses parois et, au besoin, son fond."""
    global rest
    poly, view = P[name]
    v, f = rest
    s = np.maximum(sdf_view(poly, view, v), ZONE.get(name, ZONE[view])(v))
    rest = clip(v, f, s, 1)
    rim = np.array(poly.exterior.segmentize(.012).coords)
    if view != 'side':
        rim[:, 0 if view != 'top' else 1] = np.maximum(rim[:, 0 if view != 'top' else 1], 0)
    a, ok = drop(rim, view, 0, name)
    ok &= ZONE.get(name, ZONE[view])(a) < .015
    b = a.copy()
    ax, sg = {'side': (2, -1), 'front': (0, -1), 'rear': (0, 1), 'top': (1, -1)}[view]
    b[:, ax] += sg * depth
    n = len(a)
    i = np.arange(n - 1)
    fa = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + 1 + n, i + n], 1)])
    w = np.concatenate([a, b])
    good = np.concatenate([ok, ok])[fa].all(1) & (np.linalg.norm(w[fa] - np.roll(w[fa], 1, 1), axis=2).max(1) < depth + .1)
    keep = ~(w[fa][:, :, 2] < 1e-4).all(1) if view in ('front', 'rear') else np.ones(len(fa), bool)
    fa = fa[good & keep]
    # Parois tournées vers l'intérieur du creux.
    fn = np.cross(w[fa][:, 1] - w[fa][:, 0], w[fa][:, 2] - w[fa][:, 0])
    c = np.array(poly.centroid.coords[0])
    ia, ib = AXES[view]
    mid = w[fa].mean(1)
    if poly.exterior.is_ccw:
        t = np.roll(rim, -1, 0) - rim
        out = np.stack([t[:, 1], -t[:, 0]], 1)
    else:
        t = np.roll(rim, -1, 0) - rim
        out = np.stack([-t[:, 1], t[:, 0]], 1)
    o = out[np.concatenate([i, i])[good & keep]]
    flip = fn[:, ia] * o[:, 0] + fn[:, ib] * o[:, 1] > 0
    fa[flip] = fa[flip][:, ::-1]
    add(wall, *shade(w, fa))
    if floor:
        patch(floor, poly.buffer(.003), view, depth * .92, target, name if name in ZONE else None, panes=panes)


SIDE_PANES = [rounded(g, .008) for g in S_GLASS]
WIND_PANE = P['wind'][0].buffer(-.02)
HATCH_PANE = rounded(rear([(-.2, 1.262), (.40, 1.255), (.47, 1.21), (.617, .995), (-.2, .99)]), .02)
opening('window', .012, 'trim', 'trim', 500, [(g, None) for g in SIDE_PANES])
opening('wind', .008, 'trim', 'trim', 300, [(WIND_PANE, -.02)])
opening('hatch', .008, 'trim', 'trim', 300, [(HATCH_PANE, None)])
for g in SIDE_PANES:
    patch('glass', g, 'side', .008, 150)
for g in ([(-1.044, .909), (-1.027, .909), (-1.049, 1.192), (-1.066, 1.189)], [(-.404, .896), (-.338, .894), (-.408, 1.222), (-.449, 1.222)], [(-.322, .894), (-.26, .892), (-.351, 1.218), (-.396, 1.221)]):
    patch('pillar', Polygon(g), 'side', .0065, 40)
patch('glass', WIND_PANE, 'front', .0048, 300, 'wind', -.02)
patch('glass', HATCH_PANE, 'rear', .0048, 250, 'hatch')
opening('lamp', .055, 'trim', 'housing', 300)
for n, d in (('grille', .05), ('lower', .045), ('slot', .05), ('intake', .07)):
    opening(n, d, 'trim', 'cavity', 160)
opening('tail', .012, 'trim')
opening('plate', .02, 'paint', 'paint', 200)
opening('diff', .11, 'trim', 'cavity', 200)
opening('refl', .012, 'trim', 'cavity', 60)
opening('rvent', .02, 'trim', 'cavity', 60)
opening('vent', .014, 'trim', 'mesh', 200)

# Passages de roue : tour de 25 cm vers l'intérieur et joue du fond.
v, f = rest
for ax in (AXLE_F, AXLE_R):
    s = np.maximum(np.hypot(v[:, 0] - ax, v[:, 1] - HUB) - ARCH, .3 - v[:, 2])
    v, f = clip(v, f, s, 1)
    a = np.linspace(-.7, np.pi + .7, 73)
    rim, ok = drop(np.stack([ax + ARCH * np.cos(a), HUB + ARCH * np.sin(a)], 1), 'side', 0)
    ok &= rim[:, 1] > bottom(rim[:, 0]) - .02
    deep = rim.copy()
    deep[:, 2] = .52
    w = np.concatenate([rim, deep])
    n = len(rim)
    i = np.arange(n - 1)
    fa = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + 1 + n, i + n], 1)])
    fa = fa[np.concatenate([ok, ok])[fa].all(1)]
    fn = np.cross(w[fa][:, 1] - w[fa][:, 0], w[fa][:, 2] - w[fa][:, 0])
    m = w[fa].mean(1)
    flip = fn[:, 0] * (m[:, 0] - ax) + fn[:, 1] * (m[:, 1] - HUB) > 0
    fa[flip] = fa[flip][:, ::-1]
    add('black', *shade(w, fa))
    disc = np.concatenate([[[ax, HUB, .522]], np.stack([ax + ARCH * np.cos(a), HUB + ARCH * np.sin(a), np.full(73, .522)], 1)])
    add('black', *shade(disc, np.stack([np.zeros(72, int), np.arange(1, 73), np.arange(2, 74)], 1)))
# Bas de caisse, filet noir des jupes et dessous.
v, f = clip(v, f, v[:, 1] - bottom(v[:, 0]), 1)
s = np.maximum(v[:, 1] - .142, np.maximum(-1.02 - v[:, 0], v[:, 0] - .87))
emit('trim', clip(v, f, s, -1), 200)
emit('paint', clip(v, f, s, 1), 9000)
g = np.linspace(-2.02, 2.06, 240)
edge = []
for q in g:
    k = np.nonzero(base[int(round((q - x[0]) / H)), int(round((bottom(q) + .004 - y[0]) / H))] < 0)[0]
    edge.append((q, z[k[-1]] if len(k) else 0))
under = Polygon([(g[0], 0)] + edge + [(g[-1], 0)]).buffer(0)
for ax in (AXLE_F, AXLE_R):
    under = under.difference(Polygon([(ax - ARCH, .52), (ax + ARCH, .52), (ax + ARCH, 1), (ax - ARCH, 1)]))
under = max(getattr(under, 'geoms', [under]), key=lambda q: q.area).simplify(.002)
c = np.array(under.exterior.coords)[:-1]
fa = earcut.triangulate_float64(c, np.array([len(c)], np.uint32)).reshape(-1, 3).astype(int)
w = np.stack([c[:, 0], bottom(c[:, 0]) + .002, c[:, 1]], 1)
fn = np.cross(w[fa][:, 1] - w[fa][:, 0], w[fa][:, 2] - w[fa][:, 0])
fa[fn[:, 1] > 0] = fa[fn[:, 1] > 0][:, ::-1]
add('black', *shade(w, fa))

# Découpes des ouvrants (vue de côté).
seam([(.757, .822), (.788, .745), (.803, .66), (.807, .55), (.795, .42), (.77, .29), (.752, .226)], 'side')
seam([(-.88, .164), (-.4, .1665), (.7, .162), (.76, .152)], 'side')
seam([(-.332, .886), (-.302, .77), (-.283, .62), (-.279, .45), (-.284, .29), (-.29, .23)], 'side')
seam([(-1.292, .905), (-1.2, .765), (-1.09, .6), (-1.0, .465), (-.9, .31), (-.862, .262), (-.815, .236), (-.76, .229), (-.5, .2285), (.0, .2285), (.5, .2285), (.84, .2285)], 'side')
seam([(1.455, .588), (1.5, .589), (1.612, .583)], 'side')
seam([(-1.622, .692), (-1.545, .6)], 'side')
seam([(-1.49, .862), (-1.4, .861), (-1.358, .846), (-1.312, .785), (-1.322, .757), (-1.38, .754), (-1.46, .756), (-1.492, .768), (-1.53, .828), (-1.523, .853), (-1.49, .862)], 'side', w=.0035)
# Fente sous la lèvre avant.
seam([(0, .152), (.4, .152), (.47, .143), (.54, .134), (.7, .136), (.885, .141)], 'front', w=.008)
# Hayon.
seam(rear([(0, .513), (.312, .513), (.332, .507), (.35, .485), (.402, .395)]), 'rear', w=.003, smooth=False)
seam(rear([(.66, .978), (.69, .92)]), 'rear')
seam(rear([(.612, .752), (.607, .675), (.59, .625), (.545, .597), (.49, .586), (.3, .584), (0, .584)]), 'rear')
seam([(-1.345, 0), (-1.345, .25), (-1.352, .4), (-1.385, .455), (-1.47, .487)], 'top')
seam([(.24, .505), (.0, .482), (-.4, .47), (-1.0, .468), (-1.36, .455)], 'top', w=.003)
# Capot.
seam([(.905, .69), (.96, .715), (1.05, .728), (1.3, .735), (1.5, .727), (1.66, .706)], 'top')
seam(front([(.435, .46), (.44, .468), (.455, .471), (.48, .469), (.492, .455), (.49, .432), (.475, .422), (.45, .421), (.436, .43), (.435, .46)]), 'front', w=.0025)

# Phares : glace, deux projecteurs, traits de lumière en L.
fp = lambda pts, r=0: rounded(front(pts), r)
patch('lens', P['lamp'][0].buffer(-.001), 'front', .003, 500)
patch('housing', fp([(.80, .60), (.79, .575), (.72, .56), (.52, .545), (.44, .568), (.455, .578), (.6, .588)]), 'front', .02, 120)
for (cz, cy, r) in ((.70, .655, .034), (.567, .62, .029)):
    c = Polygon([(cz + r * np.cos(a), FY(cy) + r * .95 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]])
    patch('chrome', c.difference(c.buffer(-.0045)), 'front', .026, 150)
    patch('headBeam', c.buffer(-.013), 'front', .028, 60)
    patch('chrome', c.buffer(-.0045).difference(c.buffer(-.012)), 'front', .036, 120)
patch('headLed', fp([(.775, .698), (.748, .698), (.728, .615), (.752, .609)]), 'front', .012, 60)
patch('headLed', fp([(.75, .616), (.665, .607), (.655, .628), (.65, .628), (.658, .598), (.75, .607)]), 'front', .014, 60)
patch('chrome', fp([(.748, .701), (.68, .697), (.68, .692), (.748, .694)]), 'front', .014, 40)
patch('headLed', fp([(.633, .66), (.615, .662), (.592, .603), (.603, .597)]), 'front', .012, 60)
patch('headLed', fp([(.6, .604), (.53, .592), (.515, .612), (.511, .611), (.527, .584), (.6, .597)]), 'front', .014, 60)
patch('chrome', fp([(.612, .664), (.55, .655), (.55, .65), (.612, .658)]), 'front', .014, 40)
patch('chrome', fp([(.806, .599), (.66, .588), (.452, .572), (.452, .568), (.66, .583), (.806, .594)]), 'front', .012, 120)
patch('turn', fp([(.79, .69), (.782, .69), (.76, .612), (.79, .614)]), 'front', .02, 60)
# Feux : glace fumée, barres lumineuses, coupe du hayon.
rp = lambda pts, r=0: rounded(rear(pts), r)
patch('tailLens', P['tail'][0].buffer(-.0015), 'rear', .002, 420)
patch('tail', rp([(.628, .888), (.715, .888), (.752, .812), (.766, .812), (.77, .793), (.625, .797), (.625, .81), (.735, .81), (.703, .876), (.628, .876)]), 'rear', .0005, 120)
patch('tail', rp([(.432, .872), (.455, .881), (.598, .895), (.598, .883), (.46, .87), (.44, .85), (.43, .85)]), 'rear', .0005, 100)
patch('tail', rp([(.42, .823), (.598, .799), (.598, .812), (.43, .832)]), 'rear', .0005, 80)
patch('brake', rp([(.635, .868), (.7, .868), (.728, .82), (.635, .82)]), 'rear', .0008, 60)
patch('brake', rp([(.45, .862), (.598, .876), (.598, .822), (.45, .84)]), 'rear', .0008, 60)
patch('turn', rp([(.63, .788), (.768, .785), (.775, .762), (.63, .772)]), 'rear', .0008, 60)
patch('reverse', rp([(.46, .818), (.598, .792), (.598, .768), (.46, .802)]), 'rear', .0008, 60)
seam(rear([(.612, .915), (.612, .75)]), 'rear', w=.005, smooth=False)
patch('tail', rp([(.625, .404), (.708, .4), (.735, .385), (.71, .38), (.635, .394)]), 'rear', .008, 40)


def honey(poly, view, depth, cell, stretch=1.6, w=.0045):
    """Nid d'abeille : fils hexagonaux en relief, découpés par le contour."""
    x0, y0, x1, y1 = poly.bounds
    lines = []
    cw, ch = cell * stretch, cell
    for i in range(-1, int((x1 - x0) / (cw * .75)) + 3):
        for j in range(-1, int((y1 - y0) / ch) + 3):
            cx = max(x0, 0) + i * cw * .75
            cy = y0 + (j + (i % 2) * .5) * ch
            pts = [(cx + cw / 2 * a, cy + ch / 2 * b) for a, b in ((-1, 0), (-.5, 1), (.5, 1), (1, 0))]
            lines.append(LineString(pts))
    from shapely.ops import unary_union
    net = unary_union([l.buffer(w / 2, cap_style='square', join_style='mitre') for l in lines]).intersection(poly)
    for g in getattr(net, 'geoms', [net]):
        rings = [np.array(g.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in g.interiors]
        pts = np.concatenate(rings)
        ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
        f = earcut.triangulate_float64(pts, ends).reshape(-1, 3).astype(int)
        v, ok = drop(pts, view, -depth)
        f = f[ok[f].all(1)]
        fn = np.cross(v[f][:, 1] - v[f][:, 0], v[f][:, 2] - v[f][:, 0])
        back = (fn[:, 0] < 0) if view == 'front' else (fn[:, 0] > 0)
        f[back] = f[back][:, ::-1]
        # Tranche des fils vers l'intérieur.
        add('honey', v, grad(v), f)


half = Polygon([(0, 0), (1, 0), (1, 1.4), (0, 1.4)])
honey(P['lower'][0].intersection(half), 'front', .022, .041)
honey(P['grille'][0].intersection(half), 'front', .022, .036)
patch('trim', P['intake'][0].difference(P['intake'][0].buffer(-.011)), 'front', .012, 160)
patch('chrome', fp([(0, .582), (.436, .582), (.432, .574), (0, .574)]), 'front', .008, 100)
patch('trim', fp([(.6, .338), (.83, .345), (.83, .33), (.6, .322)]), 'front', .03, 80)

# --- Pièces sculptées à part ----------------------------------------------------------------------


def blob(fn, lo, hi, h, target, mats, full=False):
    """Petite pièce : champ fn(x, y, z), découpée en matières par des fonctions (nom, test)."""
    h = max(h, H * h / .004)
    ax = [np.arange(a - 2 * h, b + 2 * h, h) for a, b in zip(lo, hi)]
    G = np.meshgrid(*ax, indexing='ij')
    fld = fn(*G).astype(f32)
    org = (ax[0][0], ax[1][0], ax[2][0])
    v, f = iso(fld, 0, org, h)
    for i, (mat, test) in enumerate(mats):
        if test is None:
            part = (v, f)
        else:
            s = test(v)
            part = clip(v, f, s, -1)
            v, f = clip(v, f, s, 1)
        if len(part[1]):
            pv, pf = refine(*reduce(*part, target if test is None else target // 3), fld, 0, org, h, tol=.12, short=.008)
            add(mat, *shade(pv, pf, fld, org, h), full=full)


def slab(poly, a, b, c, c0, c1, k=.004):
    return smax(sdf(poly, a, b), np.maximum(c0 - c, c - c1), k)


def capsule(a, b, r):
    a, b = np.array(a), np.array(b)
    d = b - a

    def f(X, Y, Z):
        t = np.clip(((X - a[0]) * d[0] + (Y - a[1]) * d[1] + (Z - a[2]) * d[2]) / (d @ d), 0, 1)
        return np.sqrt((X - a[0] - d[0] * t) ** 2 + (Y - a[1] - d[1] * t) ** 2 + (Z - a[2] - d[2] * t) ** 2) - r
    return f


# Rétroviseur : coque pincée vers l'extérieur, dos plat, dessous et pied noirs.
def mirror(X, Y, Z):
    u = (Z - .755) / .205
    hy = np.interp(u, [0, .25, .6, .85, 1], [.055, .058, .050, .032, .011])
    cy = np.interp(u, [0, .5, 1], [.908, .905, .897])
    hx = np.interp(u, [0, .3, .7, 1], [.095, .098, .085, .035])
    cx = np.interp(u, [0, 1], [.565, .515])
    e = ((np.abs((X - cx) / hx)) ** 2.3 + (np.abs((Y - cy) / hy)) ** 2.3) ** (1 / 2.3)
    d = (e - 1) * .042
    d = smax(d, np.maximum(.752 - Z, Z - .958), .03)
    d = smax(d, .487 - .12 * (Z - .75) - X, .008)
    # Creux du miroir.
    glass = np.maximum((e - .84) * .04, np.maximum(np.maximum(.765 - Z, Z - .93), X - .497 + .12 * (Z - .75)))
    d = smax(d, -glass, .002)
    arm = smin(capsule((.6, .862, .79), (.668, .84, .70), .0165)(X, Y, Z), capsule((.56, .862, .8), (.668, .84, .70), .0165)(X, Y, Z), .02)
    return smin(d, arm, .006)


blob(mirror, (.44, .81, .68), (.69, .97, .97), .003, 1700, [
    ('trim', lambda v: v[:, 1] - np.interp(v[:, 2], [.75, .96], [.884, .888])),
    ('trim', lambda v: v[:, 2] - .752), ('paint', None)])

# Miroir : plaque plane au fond du creux.
mz = np.linspace(.77, .924, 26)
mx = .4955 - .12 * (mz - .75)
u = (mz - .755) / .205
hx, cx = np.interp(u, [0, .3, .7, 1], [.095, .098, .085, .035]), np.interp(u, [0, 1], [.565, .515])
hy, cy = np.interp(u, [0, .25, .6, .85, 1], [.055, .058, .050, .032, .011]), np.interp(u, [0, .5, 1], [.908, .905, .897])
dy = hy * np.maximum(.82 ** 2.3 - np.abs((mx - cx) / hx) ** 2.3, 0) ** (1 / 2.3)
i = np.arange(len(mz) - 1)
n = len(mz)
w = np.concatenate([np.stack([mx, cy + dy, mz], 1), np.stack([mx, cy - dy, mz], 1)])
fa = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + 1 + n, i + n], 1)])
if np.cross(w[fa[:, 1]] - w[fa[:, 0]], w[fa[:, 2]] - w[fa[:, 0]])[:, 0].sum() > 0:
    fa = fa[:, ::-1]
add('mirror', *shade(w, fa))

# Poignées : barrette bombée devant une cuvette sombre.
for hx, hy in ((-.163, .776), (-1.063, .797)):
    s0 = float(drop(np.array([[hx, hy]]), 'side', 0)[0][0, 2])
    tilt = -.035

    def handle(X, Y, Z, hx=hx, hy=hy, s0=s0):
        u = (X - hx) / .106
        cy = hy + tilt * (X - hx)
        cz = s0 + .016 - .012 * np.abs(u) ** 2.5
        e = ((np.abs(u)) ** 3 + (np.abs(Y - cy) / .0165) ** 2.4 + (np.abs(Z - cz) / .013) ** 2.4) ** (1 / 2.6)
        return (e - 1) * .013
    blob(handle, (hx - .11, hy - .025, s0 - .02), (hx + .11, hy + .025, s0 + .035), .003, 420, [('paint', None)])
    cup = Polygon([(hx + .046 * np.cos(a), hy - .006 + .031 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]])
    patch('seam', cup, 'side', -.0012, 60)
# Répétiteur sur l'aile.
s0 = float(drop(np.array([[.82, .685], [.865, .685], [.915, .685]]), 'side', 0)[0][:, 2].max())
blob(lambda X, Y, Z: slab(rounded([(.812, .692), (.915, .69), (.922, .684), (.9, .674), (.83, .674)], .003), X, Y, Z, s0 - .02, s0 + .006, .005), (.8, .665, s0 - .02), (.93, .7, s0 + .01), .003, 160, [('paint', None)])

# Aileron : plan entre deux dérives en botte, prolongeant le pavillon.
fin = rounded([(-1.813, 1.265), (-1.765, 1.256), (-1.738, 1.243), (-1.585, 1.232), (-1.553, 1.203), (-1.665, 1.167), (-1.752, 1.163)], .004)
blob(lambda X, Y, Z: slab(fin, X, Y, Z + .5 * (Y - 1.2), .478, .497, .005), (-1.82, 1.15, .43), (-1.54, 1.27, .53), .003, 420, [('paint', None)])
foil = rounded([(-1.80, 1.253), (-1.76, 1.253), (-1.70, 1.236), (-1.49, 1.218), (-1.49, 1.196), (-1.70, 1.212), (-1.775, 1.232)], .003)
blob(lambda X, Y, Z: slab(foil, X, Y - .012 * (1 - (Z / .47) ** 2), Z, -.05, .474, .004), (-1.81, 1.17, -.0), (-1.48, 1.28, .48), .0035, 700, [
    ('paint', lambda v: v[:, 0] + 1.762), ('trim', None)])
stop = rounded([(-1.73, 1.222), (-1.70, 1.226), (-1.70, 1.205), (-1.725, 1.21)], .001)
blob(lambda X, Y, Z: slab(stop, X, Y - .012, Z, -.05, .16, .002), (-1.74, 1.21, 0), (-1.69, 1.245, .17), .003, 60, [('brake', None)])

# Lame avant : plan de la lèvre, coins relevés.
plan = [(float(P_LOW(q)) + .012 - .10 * step(.86, .9, q), q) for q in np.linspace(0, .895, 30)]
lame = Polygon([(1.52, -.05), (float(P_LOW(0)) + .012, -.05)] + plan + [(1.52, .895)]).buffer(0)
blob(lambda X, Y, Z: slab(lame, X, Z, Y, .098, .110, .003), (1.5, .09, -.0), (2.1, .12, .9), .0035, 500, [('trim', None)])
lip = [(float(P_LOW(q)) + .02, q) for q in np.linspace(0, .5, 14)]
nez = Polygon([(1.95, -.05), (float(P_LOW(0)) + .02, -.05)] + lip + [(1.95, .5)]).buffer(0)
blob(lambda X, Y, Z: slab(nez, X, Z, Y, .113, .126, .004), (1.95, .1, 0), (2.11, .135, .52), .0035, 260, [('paint', None)])
# Diffuseur : ailettes et jonc.
for fz, w in ((.24, .006), (.415, .009)):
    dv = rounded([(-1.99, .285), (-1.86, .285), (-1.80, .165), (-1.985, .165), (-2.0, .2)], .004)
    blob(lambda X, Y, Z, fz=fz, w=w: slab(dv, X, Y, Z, fz - w, fz + w, .003), (-2.01, .15, fz - .015), (-1.79, .29, fz + .015), .003, 90, [('trim', None)])
base_d = Polygon([(-1.70, -.05), (-1.975, -.05), (-1.97, .40), (-1.90, .62), (-1.70, .70)])
blob(lambda X, Y, Z: slab(base_d, X, Z, Y, .172, .184, .003), (-1.99, .16, 0), (-1.69, .2, .71), .0035, 160, [('trim', None)])
patch('paint', rounded([(-.2, .312), (.55, .312), (.59, .298), (.683, .205), (.654, .205), (.575, .287), (.54, .299), (-.2, .299)], 0).intersection(half), 'rear', -.006, 300)
# Antenne et essuie-glace arrière (pièce dissymétrique).
ant = rounded([(-1.24, 1.236), (-1.12, 1.252), (-1.135, 1.262), (-1.19, 1.284), (-1.215, 1.286), (-1.232, 1.262)], .003)
blob(lambda X, Y, Z: slab(ant, X, Y, Z, -.05, .013 * np.clip((1.30 - Y) / .045, .2, 1), .008), (-1.25, 1.23, 0), (-1.11, 1.29, .025), .003, 160, [('paint', None)])

# --- Écriture -------------------------------------------------------------------------------------
# Format décrit dans src/vehicles/rallyHatch/model.ts.
out = [struct.pack('<4sI', b'RAF1', len(parts))]
total = 0
for (mat, full), items in parts.items():
    vs, ns, fs, o = [], [], [], 0
    for v, n, f in items:
        vs.append(v)
        ns.append(n)
        fs.append(f + o)
        o += len(v)
    v, n, f = np.concatenate(vs), np.concatenate(ns), np.concatenate(fs)
    # Sommets rangés dans l'ordre d'usage : le fichier se compresse mieux.
    _, first = np.unique(f.reshape(-1), return_index=True)
    order = f.reshape(-1)[np.sort(first)]
    back = np.zeros(len(v), int)
    back[order] = np.arange(len(order))
    v, n, f = v[order], n[order], back[f]
    v[np.abs(v[:, 2]) < 2e-4, 2] = 0
    name = mat.encode().ljust(12, b'\0')
    out.append(struct.pack('<12sIII', name, int(full), len(v), len(f)))
    out.append(np.round(v * 1e4).astype('<i2').tobytes())
    out.append(np.round(n * 127).astype('i1').tobytes())
    blobs = b''.join(out)
    out = [blobs + b'\0' * (-len(blobs) % 4), f.astype('<u4').tobytes()]
    total += len(f)
    print(f'{mat:10s} {len(v):6d} sommets {len(f):6d} triangles')
data = b''.join(out)
OUT.write_bytes(data)
print('demi-voiture :', total, 'triangles,', len(data) // 1024, 'Ko')
