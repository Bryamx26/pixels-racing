/**
 * Carrosserie de la Rafale R5, relevée sur la planche de décoration du joueur (vues de côté, de
 * dessus, de face et d'arrière, 321 px par mètre sur le côté).
 *
 * La caisse est un « loft » : une suite de sections en travers, de l'arrière vers l'avant. Chaque
 * section est tirée de quelques lignes relevées sur la planche : ligne haute (hayon, pavillon,
 * pare-brise, capot), ligne basse, ligne de ceinture (bas des vitres), demi-largeur vue de dessus,
 * largeur du pavillon. Les passages de roues sont découpés en remontant la tôle sur leur arc.
 *
 * La décoration est la planche elle-même (livery.png, nettoyée et sans marques) : chaque
 * triangle est plaqué depuis la vue qui le regarde le mieux (côté, dessus, face ou arrière).
 */
import * as THREE from 'three';
import { R_ARCH, R_AXLE_F, R_AXLE_R, R_HALF, RALLY_SPEC } from './spec';

type P2 = [number, number];

const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Interpolation lisse sans dépassement (Hermite monotone). */
function curve(pts: P2[]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    const a = d[i - 1], b = d[i];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let k = 0;
    while (x > p[k + 1][0]) k++;
    const h = p[k + 1][0] - p[k][0];
    const t = (x - p[k][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * h * m[k + 1];
  };
}

const H = R_HALF;

/** Ligne haute dans l'axe : pare-chocs arrière, hayon, pavillon, pare-brise, capot, nez. */
export const topAt = curve([
  [-H, 0.58], [-2.011, 0.66], [-1.965, 0.85], [-1.933, 0.92], [-1.855, 1.047], [-1.684, 1.218], [-1.466, 1.305],
  [-1.154, 1.338], [-0.687, 1.372], [-0.282, 1.378], [0.092, 1.382], [0.248, 1.358], [0.31, 1.333],
  [0.621, 1.121], [0.933, 0.953], [0.995, 0.93], [1.338, 0.895], [1.649, 0.85], [1.898, 0.79], [1.992, 0.73], [H, 0.64],
]);

/** Ligne basse : diffuseur arrière relevé, bas de caisse, lame avant. */
export const bottomAt = curve([[-H, 0.3], [-1.95, 0.25], [-1.7, 0.2], [-1.0, 0.145], [1.0, 0.145], [1.6, 0.12], [1.95, 0.09], [H, 0.12]]);

/** Ceinture : bas des vitres latérales, qui remonte vers le montant arrière. */
const beltCurve = curve([[-H, 0.95], [-1.9, 0.99], [-1.7, 1.03], [-1.45, 1.0], [-0.5, 0.975], [0.6, 0.957], [0.95, 0.945], [1.3, 0.87], [1.65, 0.82], [H, 0.6]]);
export const beltAt = (x: number) => Math.min(beltCurve(x), topAt(x) - 0.035);

/** Demi-largeur du pavillon (haut des vitres). */
const roofCurve = curve([[-H, 0.62], [-1.85, 0.64], [-1.5, 0.68], [-1.0, 0.69], [0.2, 0.69], [0.6, 0.73], [0.95, 0.8], [H, 0.8]]);

const W = RALLY_SPEC.width / 2 - 0.025;
/** Forme vue de dessus : coins avant très arrondis, arrière plus carré. */
function planAt(x: number): number {
  const F0 = 1.53, R0 = -1.73;
  if (x > F0) return Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, (x - F0) / (H - F0)), 2.5)), 1 / 2.5);
  if (x < R0) return Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, (R0 - x) / (R0 + H)), 3)), 1 / 3);
  return 1;
}
/** Demi-largeur de la caisse : ailes élargies au droit des roues (caisse R5). */
export function widthAt(x: number): number {
  let flare = 0;
  for (const ax of [R_AXLE_F, R_AXLE_R]) flare += 0.02 * Math.exp(-(((x - ax) / 0.42) ** 2));
  return (W + flare) * planAt(x);
}

const ARCH_CY = RALLY_SPEC.wheelRadius;
/** Hauteur du bord du passage de roue en x (0 hors des roues). */
export function archAt(x: number): number {
  for (const ax of [R_AXLE_F, R_AXLE_R]) {
    const dx = Math.abs(x - ax);
    if (dx < R_ARCH) return ARCH_CY + Math.sqrt(R_ARCH * R_ARCH - dx * dx);
  }
  return 0;
}

/** Repère de la vitre : rôle d'un segment de la section. */
const enum Part {
  Body,
  Side,
  Top,
}

interface Ring {
  pts: P2[];
  /** Rôle du segment [i, i+1]. */
  parts: Part[];
}

/** Section en x (moitié droite, du dessous dans l'axe jusqu'au pavillon dans l'axe). */
function ringAt(x: number): Ring {
  const yb = bottomAt(x), yt = topAt(x), ye = beltAt(x), w = widthAt(x);
  const wr0 = roofCurve(x) * planAt(x);
  const gh = smooth((yt - ye - 0.06) / 0.2);
  const yr = yt - (0.03 + 0.045 * gh);
  const wr = Math.min(w - 0.06, (w - 0.05) * (1 - gh) + wr0 * gh);
  const y7 = ye + 0.012, z7 = w - 0.06;
  const y8 = Math.max(yr, y7 + 0.005), z8 = Math.min(wr, z7 - 0.004);
  const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const p7: P2 = [z7, y7], p8: P2 = [z8, y8], p10: P2 = [0, yt];
  const p9: P2 = [z8 * 0.55, yt - 0.008];
  const pts: P2[] = [
    [0, yb],
    [w * 0.7, yb],
    [w * 0.93, yb + 0.035],
    [w - 0.006, yb + 0.12],
    [w, yb + (ye - yb) * 0.5],
    [w - 0.012, ye - 0.06],
    [w - 0.035, ye],
    p7,
    lerp(p7, p8, 0.14),
    lerp(p7, p8, 0.86),
    p8,
    lerp(p8, p9, 0.18),
    p9,
    lerp(p9, p10, 0.5),
    p10,
  ];
  const parts = pts.slice(1).map((_, i) => (i === 8 ? Part.Side : i >= 11 ? Part.Top : Part.Body));
  parts[11] = Part.Top;
  parts[10] = Part.Body;
  // Passages de roues : la tôle sous l'arc remonte sur l'arc (le dessous devient le pare-boue).
  const arch = archAt(x);
  if (arch > 0) for (let i = 0; i <= 5; i++) if (pts[i][1] < arch) pts[i] = [pts[i][0], arch];
  return { pts, parts };
}

/** Rôle réel d'un morceau de section, selon x et la hauteur : vitre ou tôle (montants). */
function isGlass(part: Part, x: number, y: number): boolean {
  if (part === Part.Side) {
    // Montant avant parallèle au pare-brise, montant milieu, montant arrière incliné.
    const a = 0.933 - ((y - 0.953) / (1.333 - 0.953)) * 0.623 - 0.075;
    const c = -1.46 + (y - 1.0) * 0.45;
    if (x > a || x < c) return false;
    return x < -0.42 || x > -0.3;
  }
  if (part === Part.Top) return (x > 0.37 && x < 0.89) || (x > -1.9 && x < -1.5);
  return false;
}

// ---------- Plaquage de la planche ----------

const ATLAS = 2048;
type View = 'right' | 'left' | 'top' | 'front' | 'rear';
/** Pixel de l'atlas (livery.png) d'un point du modèle vu depuis une vue. */
function atlasPx(v: View, x: number, y: number, z: number): P2 {
  switch (v) {
    case 'right':
      return [670.5 + 321 * x, 476 - 321 * y];
    case 'left':
      return [1339 - (670.5 + 321 * x), 480 + 476 - 321 * y];
    case 'top':
      return [670.5 + 321 * x, 960 + 327.5 + 321 * z];
    case 'front':
      return [1340 + 322 - 336 * z, 470 - 309 * y];
    case 'rear':
      return [1340 + 310 + 340 * z, 490 + 529 - 358 * y];
  }
}
const CROP: Record<View, [number, number, number, number]> = {
  right: [0, 0, 1340, 480],
  left: [0, 480, 1340, 960],
  top: [0, 960, 1340, 1610],
  front: [1340, 0, 1990, 490],
  rear: [1340, 490, 1965, 980],
};
function uvOf(v: View, x: number, y: number, z: number, out: number[]): void {
  const [px, py] = atlasPx(v, x, y, z);
  const c = CROP[v];
  const u = Math.max(c[0] + 1, Math.min(c[2] - 1, px)), w = Math.max(c[1] + 1, Math.min(c[3] - 1, py));
  out.push(u / ATLAS, 1 - w / ATLAS);
}
/** UV de la vue de dessus de la planche en (x, z) (pièces posées sur le pavillon). */
export function topUV(x: number, z: number): [number, number] {
  const out: number[] = [];
  uvOf('top', x, 0, z, out);
  return [out[0], out[1]];
}
function viewOf(nx: number, ny: number, z: number, glass = false): View {
  // Pare-brise et lunette : vus de face et de dos sur la planche (bandeaux de l'équipe).
  if (glass && Math.abs(nx) > 0.3) return nx > 0 ? 'front' : 'rear';
  if (ny > 0.62) return 'top';
  if (nx > 0.62) return 'front';
  if (nx < -0.62) return 'rear';
  return z >= 0 ? 'right' : 'left';
}

export interface BodyGeometry {
  /** Tôle décorée (avec UV dans la planche). */
  shell: THREE.BufferGeometry;
  /** Vitres. */
  glass: THREE.BufferGeometry;
}

/** Abscisses des sections : serrées aux extrémités (faces avant et arrière) et aux montants. */
function stations(): number[] {
  const xs: number[] = [];
  const n = 240;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Densité plus forte près des bouts : x = H·sin(π(t−½)) répartit comme un cosinus.
    xs.push(H * Math.sin(Math.PI * (t - 0.5)));
  }
  return xs;
}

export function buildBody(): BodyGeometry {
  const xs = stations();
  const rings = xs.map(ringAt);
  const M = rings[0].pts.length;
  // Sommets indexés (pour des normales lisses) : section i, point j, côté s (0 droite, 1 gauche).
  const P: THREE.Vector3[] = [];
  const idx = (i: number, j: number, s: number) => (i * M + j) * 2 + s;
  rings.forEach((r, i) => {
    for (const [z, y] of r.pts) {
      P.push(new THREE.Vector3(xs[i], y, z));
      P.push(new THREE.Vector3(xs[i], y, -z));
    }
  });
  // Triangles (indices), répartis entre tôle et vitres.
  const shellTris: number[] = [], glassTris: number[] = [];
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < M - 1; j++) {
      const part = rings[i].parts[j];
      const xm = (xs[i] + xs[i + 1]) / 2;
      const ym = (rings[i].pts[j][1] + rings[i].pts[j + 1][1]) / 2;
      const dst = isGlass(part, xm, ym) ? glassTris : shellTris;
      for (const s of [0, 1]) {
        const a = idx(i, j, s), b = idx(i + 1, j, s), c = idx(i, j + 1, s), d = idx(i + 1, j + 1, s);
        // Côté droit : normale vers l'extérieur avec (a, c, b) ; côté gauche, ordre inverse.
        if (s === 0) dst.push(a, b, c, c, b, d);
        else dst.push(a, c, b, c, d, b);
      }
    }
  // Normales lisses par sommet indexé.
  const N = P.map(() => new THREE.Vector3());
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (const list of [shellTris, glassTris])
    for (let t = 0; t < list.length; t += 3) {
      const [a, b, c] = [list[t], list[t + 1], list[t + 2]];
      fn.crossVectors(e1.subVectors(P[b], P[a]), e2.subVectors(P[c], P[a]));
      N[a].add(fn);
      N[b].add(fn);
      N[c].add(fn);
    }
  for (const n of N) n.normalize();

  const expand = (list: number[], glass: boolean): THREE.BufferGeometry => {
    const uv = true;
    const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
    for (let t = 0; t < list.length; t += 3) {
      const tri = [list[t], list[t + 1], list[t + 2]];
      fn.crossVectors(e1.subVectors(P[tri[1]], P[tri[0]]), e2.subVectors(P[tri[2]], P[tri[0]]));
      if (fn.lengthSq() < 1e-14) continue;
      fn.normalize();
      const zc = (P[tri[0]].z + P[tri[1]].z + P[tri[2]].z) / 3;
      const v = viewOf(fn.x, fn.y, zc, glass);
      for (const k of tri) {
        pos.push(P[k].x, P[k].y, P[k].z);
        nor.push(N[k].x, N[k].y, N[k].z);
        if (uv) uvOf(v, P[k].x, P[k].y, P[k].z, uvs);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return g;
  };
  return { shell: expand(shellTris, false), glass: expand(glassTris, true) };
}
