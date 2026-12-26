/**
 * Sapin (épicéa) : tronc droit jusqu'à la pointe, verticilles de branches qui retombent,
 * rameaux d'aiguilles le long de chaque branche, chicots secs en bas du tronc.
 * Variante 4 : le même sapin chargé de neige (forêts d'altitude). Variante 5 : pin sylvestre.
 *
 * Niveaux de détail : 0 = branches et rameaux ; 1 = rameaux seuls ; 2 = silhouettes croisées.
 */
import * as THREE from 'three';
import { assemble, bough, card, cover, lerp, normals, range, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { LEAF, leafUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

interface Shape {
  height: number;
  width: number;
  trunk: number;
  /** Hauteur des premières branches vertes. */
  base: number;
}

const SHAPES: Shape[] = [
  { height: 14, width: 3.0, trunk: 0.3, base: 1.6 },
  { height: 18, width: 2.6, trunk: 0.34, base: 3.8 },
  { height: 7.5, width: 2.1, trunk: 0.16, base: 0.5 },
];

const SNOW: [number, number, number] = [0.92, 0.94, 0.98];

/**
 * Pin sylvestre : long fût nu, écorce orangée en haut, houppier en parasol de quelques branches
 * tortueuses terminées par des touffes d'aiguilles.
 */
export function pine(lod: number): THREE.BufferGeometry {
  const r = rng(1777);
  const H = 17, base = H * 0.56;
  const parts: [THREE.BufferGeometry, number][] = [];
  const tint: [number, number, number] = [0.7, 0.8, 0.66];
  if (lod === 2) {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeRotationY((k * Math.PI) / 3 + 0.5);
      const g = card(7.5, H, leafUv(LEAF.crownShape), m, true);
      parts.push([shade(normals(g, (p) => V(p.x, H * 0.1, p.z).normalize().add(V(0, 0.5, 0))), () => tint), 1]);
    }
    return assemble(parts);
  }
  const rings = lod === 0 ? 10 : 5;
  const trunkPts = Array.from({ length: rings + 1 }, (_, i) => {
    const t = i / rings;
    return V(Math.sin(t * 3.1) * 0.25, t * H * 0.94, Math.cos(t * 2.3) * 0.18 - 0.18);
  });
  const trunkR = trunkPts.map((_, i) => 0.3 * (lerp(1, 0.18, i / rings) + 0.4 * Math.exp(-(i / rings) * 16)));
  // Écorce rouge-brun en bas, orangée et lisse en haut (teinte par sommet).
  parts.push([shade(tube(trunkPts, trunkR, lod === 0 ? 8 : 5, 1.2), (p) => {
    const t = Math.min(1, p.y / H), ao = Math.min(1, 0.62 + p.y * 0.1);
    return [ao * lerp(0.95, 1.45, t), ao * lerp(0.9, 0.95, t), ao * lerp(0.9, 0.7, t)];
  }), 0]);
  const branches = lod === 0 ? 9 : 6;
  for (let i = 0; i < branches; i++) {
    const t = i / (branches - 1);
    const y = lerp(base, H * 0.93, t);
    const a = i * 2.39996 + r() * 0.5;
    const dir = V(Math.cos(a), lerp(0.25, 0.7, t), Math.sin(a));
    const len = lerp(3.4, 1.4, t) * (0.85 + r() * 0.3);
    const start = V(Math.sin((y / H) * 3.1) * 0.25, y, Math.cos((y / H) * 2.3) * 0.18 - 0.18);
    const pts = bough(r, start, dir, len, lod === 0 ? 5 : 3, 0.25, 0.4);
    if (lod === 0 || i % 2 === 0) parts.push([shade(tube(pts, pts.map((_, k) => lerp(0.09 * (1 - t * 0.5), 0.02, k / (pts.length - 1))), lod === 0 ? 5 : 3, 1), () => [1.2, 0.85, 0.65]), 0]);
    // Touffes d'aiguilles au bout et sur la seconde moitié : cartes presque à plat (parasol).
    const tufts = lod === 0 ? 4 : 2;
    for (let k = 0; k < tufts; k++) {
      const at = pts[Math.min(pts.length - 1, Math.floor(lerp(0.45, 1, k / Math.max(1, tufts - 1)) * (pts.length - 1)))];
      for (let c = 0; c < (lod === 0 ? 3 : 2); c++) {
        const s = range(r, 1.5, 2.3) * (lod === 0 ? 1 : 1.5);
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 2 + (r() - 0.5) * 0.7, (r() - 0.5) * 0.7, r() * 6.28)).setPosition(at.clone().add(V(r() - 0.5, (r() - 0.3) * 0.5, r() - 0.5).multiplyScalar(0.8)));
        const g = card(s, s * 0.8, leafUv(LEAF.pine, r() < 0.5 ? [0, 0, 1, 0.5] : [0, 0.5, 1, 1]), m);
        const ao = lerp(0.7, 1.05, t) * (0.9 + r() * 0.15);
        parts.push([shade(normals(g, (p) => V(p.x, 1.2, p.z + 0.18).normalize()), () => [tint[0] * ao, tint[1] * ao, tint[2] * ao]), 1]);
      }
    }
  }
  return assemble(parts);
}

export function fir(variant: number, lod: number): THREE.BufferGeometry {
  if (variant === 4) return pine(lod);
  const snowy = variant === 3;
  const S = SHAPES[variant % 3];
  const r = rng(1301 + (variant % 3) * 41);
  const H = S.height;
  const parts: [THREE.BufferGeometry, number][] = [];
  const cell = snowy ? LEAF.pineSnow : LEAF.pine;
  const greenTint = snowy ? [0.9, 0.92, 0.95] : [0.82, 0.88, 0.8];

  if (lod === 2) {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeRotationY((k * Math.PI) / 3 + 0.2);
      const g = card(S.width * 2.3, H, leafUv(LEAF.firShape), m, true);
      parts.push([shade(normals(g, (p) => V(p.x, H * 0.12, p.z).normalize().add(V(0, 0.55, 0))), () => (snowy ? [1.25, 1.3, 1.38] : [0.9, 0.95, 0.9])), 1]);
    }
    return assemble(parts);
  }

  // Tronc jusqu'à la pointe.
  const rings = lod === 0 ? 10 : 5;
  const trunkPts = Array.from({ length: rings + 1 }, (_, i) => V(Math.sin(i * 0.9 + variant) * 0.03, (i / rings) * H * 0.97, Math.cos(i * 0.7) * 0.03));
  const trunkR = trunkPts.map((_, i) => {
    const t = i / rings;
    return S.trunk * (lerp(1, 0.06, t) + 0.45 * Math.exp(-t * 18));
  });
  parts.push([shade(tube(trunkPts, trunkR, lod === 0 ? 8 : 5, 1.3), (p) => Math.min(1, 0.6 + p.y * 0.12)), 0]);

  // Verticilles : espacés de 40-55 cm, branches plus courtes vers la pointe.
  const whorls: number[] = [];
  for (let y = S.base; y < H - 0.5; y += range(r, 0.42, 0.56)) whorls.push(y);
  let w = 0;
  for (const y of whorls) {
    const t = (y - S.base) / (H - S.base);
    const len = S.width * Math.pow(1 - t, 0.85) * (0.9 + r() * 0.2) + 0.35;
    const n = lod === 0 ? (t < 0.7 ? 6 : 5) : t < 0.7 ? 4 : 3;
    // En bas, sur le niveau 0, quelques chicots secs (sous les premières branches).
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + w * 0.77 + r() * 0.5;
      const droop = lerp(-0.25, 0.15, t) - r() * 0.15;
      const dir = V(Math.cos(a), droop, Math.sin(a));
      const start = V(0, y, 0);
      const pts = bough(r, start, dir, len, 4, -0.35 + t * 0.3, 0.12);
      if (lod === 0) parts.push([shade(tube(pts, pts.map((_, k) => lerp(0.035 + 0.04 * (1 - t), 0.008, k / 4)), 3, 0.8), () => 0.7), 0]);
      // Rameaux : cartes à plat le long de la branche, légèrement tournées autour d'elle.
      const cards = lod === 0 ? 3 : 1;
      for (let k = 0; k < cards; k++) {
        const f0 = cards === 1 ? 0 : k / cards, f1 = cards === 1 ? 1 : (k + 1.4) / cards;
        const i0 = Math.min(3, Math.floor(f0 * 4)), i1 = Math.min(4, Math.ceil(f1 * 4));
        const p0 = pts[i0], p1 = pts[i1];
        const x = p1.clone().sub(p0);
        const L = x.length() * (cards === 1 ? 1.15 : 1.2);
        x.normalize();
        const roll = (r() - 0.5) * 0.7 + (k % 2 ? 0.25 : -0.25);
        let z = V(0, 1, 0).sub(x.clone().multiplyScalar(x.y)).normalize();
        z = z.applyAxisAngle(x, roll);
        const yv = z.clone().cross(x).normalize();
        const m = new THREE.Matrix4().makeBasis(x, yv, z).setPosition(p0.clone().lerp(p1, 0.5));
        const wide = L * lerp(0.95, 0.75, t) * (cards === 1 ? 1.2 : 1);
        const g = card(L, wide, leafUv(cell, r() < 0.5 ? [0, 0, 1, 0.5] : [0, 0.5, 1, 1]), m);
        const ao = lerp(0.6, 1.08, Math.min(1, (y - S.base) / (H * 0.6) + 0.25)) * lerp(0.75, 1.05, (k + 1) / cards);
        parts.push([shade(normals(g, (p) => V(p.x, 0.75, p.z).normalize()), () => [greenTint[0] * ao, greenTint[1] * ao, greenTint[2] * ao]), 1]);
      }
    }
    w++;
  }
  if (lod === 0) {
    for (let y = 0.6; y < S.base; y += 0.5)
      for (let i = 0; i < 3; i++) {
        const a = r() * 6.283;
        const pts = bough(r, V(0, y, 0), V(Math.cos(a), -0.1, Math.sin(a)), range(r, 0.25, 0.7), 2, -0.1, 0.2);
        parts.push([tube(pts, [0.025, 0.015, 0.004], 3, 0.6), 0]);
      }
  }
  // Neige sur le dessus des branches et dans le tronc (variante enneigée).
  if (snowy)
    for (const pr of parts)
      if (pr[1] === 0) pr[0] = cover(pr[0], (_p, n) => [...SNOW, Math.max(0, n.y - 0.2) * 1.4] as [number, number, number, number]);
  return assemble(parts);
}

export const sapin: AssetDef = {
  info: {
    id: 'sapin',
    name: 'Sapin',
    category: 'vegetation',
    folder: 'vegetation/sapin',
    variants: 5,
    variantNames: ['épicéa', 'épicéa élancé', 'jeune sapin', 'sapin enneigé', 'pin sylvestre'],
    radius: 0.5,
    reach: 3,
    height: 14,
    scale: [0.75, 1.2],
    align: 'vertical',
    sink: 0.15,
    lods: [55, 175],
    drawDistance: 1600,
    thin: 0.3,
    shadows: true,
    collision: { radius: 0.35, height: 8 },
  },
  build: (variant, lod) => ({ geometry: fir(variant, lod), material: materials('ecorce_pin', 'feuillage') }),
};
