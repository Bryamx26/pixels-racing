import * as THREE from 'three';
import { ARCH_R, AXLE_F, AXLE_R, BODY, HALF, SPEC } from './spec';

/**
 * Surface de la carrosserie : fonctions de forme (profil, largeur, sections) et outil de
 * « loft » qui tend une surface lisse à travers des sections transversales successives.
 */

export const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Interpolation 1D lisse (Catmull-Rom) à travers des points (x croissants). */
export function curve1d(pts: [number, number][]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
    let k = 0;
    while (x > p[k + 1][0]) k++;
    const p0 = p[Math.max(0, k - 1)], p1 = p[k], p2 = p[k + 1], p3 = p[Math.min(p.length - 1, k + 2)];
    const t = (x - p1[0]) / (p2[0] - p1[0]);
    // Tangentes de Catmull-Rom ramenées à l'abscisse (courbe sans dépassement brutal).
    const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0] || 1)) * (p2[0] - p1[0]);
    const m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0] || 1)) * (p2[0] - p1[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}

/** Haut de la caisse : nez, capot, ceinture, coffre (vu de profil). */
export const topAt = curve1d([
  [HALF, 0.69],
  [HALF - 0.06, 0.745],
  [HALF - 0.22, 0.79],
  [HALF - 0.6, 0.835],
  [1.3, 0.87],
  [BODY.wsBase, BODY.cowl],
  [0.2, 0.955],
  [-0.6, 0.975],
  [BODY.rearGlassBase, 1.01],
  [-2.05, 1.035],
  [-2.33, 1.045],
  [-HALF + 0.07, 1.0],
  [-HALF, 0.93],
]);

/** Bas de caisse (sans les passages de roues) : lèvre avant basse, bas de caisse, jupe arrière. */
export const bottomAt = curve1d([
  [HALF, 0.2],
  [HALF - 0.15, 0.15],
  [1.2, 0.17],
  [0, BODY.sill],
  [-1.9, 0.2],
  [-HALF + 0.1, 0.24],
  [-HALF, 0.3],
]);

/** Hauteur du bord du passage de roue en x (0 hors des roues). */
export function archAt(x: number): number {
  for (const ax of [AXLE_F, AXLE_R]) {
    const dx = x - ax;
    if (Math.abs(dx) < ARCH_R) return SPEC.wheelRadius + Math.sqrt(ARCH_R * ARCH_R - dx * dx) * 0.97;
  }
  return 0;
}

/** Demi-largeur vue de dessus : coins avant et arrière arrondis, ailes élargies au droit des roues. */
export function planWidth(x: number): number {
  const W = BODY.halfWidth - 0.015;
  let w = W;
  const rcF = 0.36, rcR = 0.3;
  if (x > HALF - rcF) {
    const d = x - (HALF - rcF);
    w = W - rcF + Math.sqrt(Math.max(0, rcF * rcF - d * d));
  } else if (x < -HALF + rcR) {
    const d = -HALF + rcR - x;
    w = W - rcR + Math.sqrt(Math.max(0, rcR * rcR - d * d));
  }
  return w;
}

/** Ailes élargies : renflement au droit des roues. */
export function flareAt(x: number): number {
  let f = 0;
  for (const ax of [AXLE_F, AXLE_R]) f = Math.max(f, smooth(1 - Math.abs(x - ax) / (ARCH_R + 0.38)));
  return f * 0.018;
}

/**
 * Section transversale de la caisse en x : points (z, y) du côté droit, du bas (axe) vers le
 * haut (axe), puis le dessus. Le côté gauche est le miroir.
 */
export function bodySectionRight(x: number, nSide: number, nTop: number): [number, number][] {
  const w = planWidth(x), T = topAt(x), B = bottomAt(x);
  const fl = flareAt(x);
  const h = T - B;
  // Profil latéral : bas de caisse rentré, bas de porte, nervure, épaule, retombée vers le dessus.
  const ctrl: [number, number][] = [
    [Math.max(0, w - 0.14), B],
    [w - 0.045, B + 0.02],
    [w - 0.012, B + Math.min(0.12, h * 0.2)],
    [w + fl * 0.6, B + h * 0.42],
    [w + fl, B + h * 0.7],
    [w - 0.006 + fl * 0.5, T - 0.085],
    [w - 0.055, T - 0.012],
  ];
  const side = sampleCatmull(ctrl, nSide);
  // Dessus : bombé, avec deux nervures longitudinales sur le capot.
  const hood = x > BODY.wsBase - 0.05 ? smooth((x - BODY.wsBase + 0.05) / 0.25) * smooth((HALF - 0.12 - x) / 0.25) : 0;
  const crown = 0.022 + hood * 0.012;
  const top: [number, number][] = [];
  const z0 = w - 0.055;
  for (let k = 1; k <= nTop; k++) {
    const z = z0 * (1 - k / nTop);
    const u = z / Math.max(0.01, z0);
    let y = T - 0.012 + crown * (1 - u * u);
    // Nervures du capot (deux arêtes douces de part et d'autre du bossage central).
    y += hood * (0.011 * Math.exp(-(((z - 0.36) / 0.035) ** 2)) - 0.006 * Math.exp(-(((z - 0.3) / 0.05) ** 2)) + 0.008 * Math.exp(-((z / 0.18) ** 2)));
    top.push([z, y]);
  }
  return [[0, B], ...side, ...top];
}

/** Échantillonne une spline de Catmull-Rom 2D (ouverte) à n points, extrémités comprises. */
export function sampleCatmull(pts: [number, number][], n: number): [number, number][] {
  const c = new THREE.CatmullRomCurve3(pts.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'centripetal');
  return c.getSpacedPoints(n - 1).map((v) => [v.x, v.y]);
}

/** Recul du nez et de la poupe selon la hauteur (face avant inclinée, bouclier sculpté). */
export function endLean(x: number, y: number): number {
  const f = smooth((x - (HALF - 0.45)) / 0.45);
  const r = smooth((-HALF + 0.4 - x) / 0.4);
  // Avant : le haut du nez recule (capot plongeant), le bas rentre sous la lèvre.
  const front = f * (0.13 * smooth((y - 0.5) / 0.25) + 0.05 * smooth((0.26 - y) / 0.1) - 0.02 * smooth(1 - Math.abs(y - 0.34) / 0.08));
  // Arrière : bord du coffre en surplomb, bas du bouclier rentré.
  const rear = r * (0.06 * smooth((y - 0.95) / 0.08) + 0.08 * smooth((0.45 - y) / 0.2));
  return front - rear;
}

/** Point de la caisse (côté droit) à l'abscisse x et à la hauteur y : z de la surface latérale. */
export function sideZ(x: number, y: number): number {
  const s = bodySectionRight(x, 20, 4);
  let best = s[1][0];
  for (let k = 1; k < s.length; k++) {
    const [z0, y0] = s[k - 1], [z1, y1] = s[k];
    if ((y0 - y) * (y1 - y) <= 0 && y1 !== y0) {
      const u = (y - y0) / (y1 - y0);
      best = z0 + (z1 - z0) * u;
      if (z1 > 0.3) return best;
    }
  }
  return best;
}

/** Hauteur du dessus de la caisse en (x, z). */
export function topY(x: number, z: number): number {
  const s = bodySectionRight(x, 12, 14);
  const az = Math.abs(z);
  let y = s[s.length - 1][1];
  for (let k = s.length - 1; k > 0; k--) {
    const [z0, y0] = s[k], [z1, y1] = s[k - 1];
    if (az >= z0 && az <= z1) {
      y = y0 + ((y1 - y0) * (az - z0)) / (z1 - z0 || 1);
      break;
    }
  }
  return y;
}

/** Bombé des faces avant et arrière (m), au centre. */
export const END_BULGE = 0.018;

/** Abscisse de la face avant (sign = 1) ou arrière (−1) en (z, y), recul de la face compris. */
export function endX(z: number, y: number, sign: 1 | -1): number {
  for (let x = HALF; x > 0; x -= 0.003) {
    const xx = sign * x;
    if (planWidth(xx) >= Math.abs(z) && y <= topAt(xx) + 0.01 && y >= Math.max(bottomAt(xx), archAt(xx)) - 0.005) {
      // Sur la face d'extrémité, ajoute le bombé (nul sur les côtés).
      const wEnd = planWidth(sign * HALF);
      const u = Math.min(1, Math.abs(z) / wEnd);
      const bulge = x > HALF - 0.01 ? END_BULGE * (1 - u * u) * smooth((y - 0.16) / 0.12) : 0;
      return xx - endLean(xx, y) + sign * bulge;
    }
  }
  return 0;
}

export interface LoftOptions {
  /** Index du matériau de la face entre les sections i, i+1 et les points j, j+1. */
  mat?: (i: number, j: number) => number;
  /** Bouchons aux deux extrémités. */
  caps?: boolean;
  /** Anneaux ouverts : pas de face entre le dernier et le premier point. */
  open?: boolean;
}

/**
 * Surface lisse à travers des anneaux de points (de même taille). Les faces sont rangées par
 * matériau (groupes) ; les normales sont lissées.
 */
export function loft(rings: THREE.Vector3[][], opt: LoftOptions = {}): THREE.BufferGeometry {
  const ni = rings.length, nj = rings[0].length;
  const pos: number[] = [];
  for (const r of rings) for (const v of r) pos.push(v.x, v.y, v.z);
  const groups = new Map<number, number[]>();
  const tri = (m: number, a: number, b: number, c: number) => {
    let g = groups.get(m);
    if (!g) groups.set(m, (g = []));
    g.push(a, b, c);
  };
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < (opt.open ? nj - 1 : nj); j++) {
      const j1 = (j + 1) % nj;
      const a = i * nj + j, b = i * nj + j1, c = (i + 1) * nj + j, d = (i + 1) * nj + j1;
      const m = opt.mat ? opt.mat(i, j) : 0;
      tri(m, a, c, b);
      tri(m, b, c, d);
    }
  }
  if (opt.caps) {
    for (const i of [0, ni - 1]) {
      const ctr = new THREE.Vector3();
      for (const v of rings[i]) ctr.add(v);
      ctr.divideScalar(nj);
      const k = pos.length / 3;
      pos.push(ctr.x, ctr.y, ctr.z);
      for (let j = 0; j < nj; j++) {
        const a = i * nj + j, b = i * nj + ((j + 1) % nj);
        const m = opt.mat ? opt.mat(i === 0 ? 0 : ni - 2, j) : 0;
        if (i === 0) tri(m, k, a, b);
        else tri(m, k, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const idx: number[] = [];
  for (const m of [...groups.keys()].sort((a, b) => a - b)) {
    const list = groups.get(m)!;
    g.addGroup(idx.length, list.length, m);
    idx.push(...list);
  }
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
