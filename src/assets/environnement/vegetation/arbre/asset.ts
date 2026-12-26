/**
 * Arbre feuillu (chêne, frêne, jeune arbre penché, bouleau, peuplier d'Italie) : tronc évasé au pied, charpentières,
 * branches secondaires, houppier en bouquets de feuilles. Mousse sur le côté nord du tronc.
 *
 * Niveaux de détail : 0 = tronc, branches et ~200 bouquets ; 1 = charpentières et bouquets plus
 * gros ; 2 = trois silhouettes croisées (lointain).
 */
import * as THREE from 'three';
import { assemble, bough, card, cover, lerp, normals, range, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { LEAF, leafUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

interface Shape {
  height: number;
  /** Part de la hauteur sous les premières branches. */
  bole: number;
  spread: number;
  lean: number;
  trunk: number;
  mains: number;
  hue: [number, number, number];
  /** Taille des bouquets de feuilles (1 = chêne) et part de mousse au pied. */
  leaf?: number;
  moss?: number;
}

const SHAPES: Shape[] = [
  { height: 10, bole: 0.3, spread: 1.25, lean: 0.04, trunk: 0.42, mains: 7, hue: [0.78, 0.84, 0.7] },
  { height: 12.5, bole: 0.4, spread: 0.7, lean: 0.03, trunk: 0.34, mains: 8, hue: [0.86, 0.88, 0.74] },
  { height: 7.5, bole: 0.3, spread: 0.95, lean: 0.16, trunk: 0.22, mains: 6, hue: [0.92, 0.9, 0.72] },
  // Bouleau : tronc blanc et fin, houppier léger et clair.
  { height: 13, bole: 0.34, spread: 0.62, lean: 0.07, trunk: 0.19, mains: 9, hue: [1.0, 1.04, 0.66], leaf: 0.72, moss: 0.15 },
  // Peuplier d'Italie : colonne étroite, branches dressées dès le bas du tronc.
  { height: 19, bole: 0.1, spread: 0.24, lean: 0.01, trunk: 0.36, mains: 13, hue: [0.7, 0.8, 0.62], leaf: 0.85 },
];

const MOSS: [number, number, number] = [0.16, 0.21, 0.07];

export function broadleafTree(variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[variant % SHAPES.length];
  const r = rng(1201 + variant * 37);
  const H = S.height;
  const parts: [THREE.BufferGeometry, number][] = [];
  const crown = V(0, H * 0.66, 0);
  const tips: THREE.Vector3[] = [];

  // Tronc : légère courbe, penché, évasé au pied ; il se prolonge en flèche jusqu'au houppier.
  const leanDir = V(Math.cos(variant * 2.1), 0, Math.sin(variant * 2.1));
  const trunkPts: THREE.Vector3[] = [];
  const rings = lod === 0 ? 12 : lod === 1 ? 6 : 3;
  const top = H * 0.78;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const bend = Math.sin(t * 2.6 + variant) * 0.18 * H * 0.05;
    trunkPts.push(V(leanDir.x * (S.lean * t * t * H + bend), t * top, leanDir.z * (S.lean * t * t * H + bend)));
  }
  const trunkR = trunkPts.map((_, i) => {
    const t = i / rings;
    return S.trunk * (lerp(1, 0.3, Math.pow(t, 0.9)) + 0.6 * Math.exp(-t * 14));
  });
  const radial = lod === 0 ? 9 : lod === 1 ? 6 : 4;
  const barkShade = (g: THREE.BufferGeometry) =>
    cover(
      shade(g, (p) => {
        const ao = Math.min(1, 0.62 + p.y * 0.18);
        return [ao, ao, ao];
      }),
      (p, n) => [...MOSS, Math.max(0, -n.z * 0.9 - 0.1) * Math.max(0, 1 - p.y / 3.5) * 1.2 * (S.moss ?? 1)] as [number, number, number, number],
    );
  if (lod < 2) parts.push([barkShade(tube(trunkPts, trunkR, radial, 1.4)), 0]);
  const trunkAt = (t: number) => {
    const f = t * rings, i = Math.min(rings - 1, Math.floor(f)), k = f - i;
    return trunkPts[i].clone().lerp(trunkPts[i + 1], k);
  };

  // Charpentières : réparties en spirale (angle d'or), plus longues en bas du houppier.
  const branches: { pts: THREE.Vector3[]; r0: number; depth: number }[] = [];
  for (let i = 0; i < S.mains; i++) {
    const t = lerp(S.bole / 0.78, 0.92, i / (S.mains - 1)) + (r() - 0.5) * 0.05;
    const a = i * 2.39996 + r() * 0.6;
    const el = Math.min(1.35, lerp(1.0, 0.5, t) * S.spread + 0.15);
    const dir = V(Math.cos(a) * Math.sin(el), Math.cos(el), Math.sin(a) * Math.sin(el));
    const len = H * 0.42 * lerp(1.05, 0.55, t) * (0.85 + r() * 0.3) * (0.6 + 0.4 * S.spread);
    const start = trunkAt(Math.min(0.98, t));
    const pts = bough(r, start, dir, len, lod === 0 ? 7 : 4, 0.35, 0.3);
    branches.push({ pts, r0: S.trunk * lerp(0.6, 0.32, t), depth: 0 });
    // Branches secondaires, vers l'extérieur et le haut.
    const subs = lod === 0 ? 4 : lod === 1 ? 1 : 0;
    for (let k = 0; k < subs; k++) {
      const f = 0.35 + k * 0.22 + r() * 0.1, at = Math.min(pts.length - 2, Math.floor(f * (pts.length - 1)));
      const d = pts[at + 1].clone().sub(pts[at]).normalize();
      const side = V(-d.z, 0, d.x).multiplyScalar(k % 2 ? 1 : -1);
      const dir2 = d.clone().add(side.multiplyScalar(0.9)).add(V(0, 0.35, 0)).normalize();
      branches.push({ pts: bough(r, pts[at], dir2, len * (0.38 + r() * 0.15), 4, 0.4, 0.35), r0: S.trunk * 0.14, depth: 1 });
    }
  }
  for (const b of branches) {
    if (lod < 2 && (lod === 0 || b.depth === 0)) {
      const n = b.pts.length;
      const rr = b.pts.map((_, i) => lerp(b.r0, 0.025, i / (n - 1)));
      parts.push([barkShade(tube(b.pts, rr, lod === 0 ? (b.depth ? 4 : 6) : 4, 1.2)), 0]);
    }
    // Bouquets au bout et sur la moitié extérieure de chaque branche.
    const n = b.pts.length;
    tips.push(b.pts[n - 1]);
    if (lod === 0) tips.push(b.pts[Math.floor(n * 0.6)], b.pts[n - 2], b.pts[n - 1].clone().add(V(0, 0.7, 0)));
    else tips.push(b.pts[Math.floor(n * 0.7)]);
  }
  tips.push(trunkPts[rings].clone().add(V(0, 0.6, 0)));

  if (lod === 2) {
    // Trois silhouettes croisées, à la taille du houppier.
    let w = 0;
    for (const p of tips) w = Math.max(w, Math.hypot(p.x, p.z));
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeRotationY((k * Math.PI) / 3 + 0.3);
      const g = card((w + 1.6) * 2, H + 1, leafUv(LEAF.crownShape), m, true);
      parts.push([tintLeaves(normals(g, (p) => V(p.x, H * 0.08, p.z).normalize().add(V(0, 0.5, 0))), S, 1), 1]);
    }
    return assemble(parts);
  }

  // Feuillage : cartes autour de chaque bouquet, normales tirées du centre du houppier.
  const per = lod === 0 ? 3 : 2, sizeK = (lod === 0 ? 1 : 1.6) * (S.leaf ?? 1);
  const leaves: THREE.BufferGeometry[] = [];
  let rad = 0;
  for (const p of tips) rad = Math.max(rad, p.distanceTo(crown));
  for (const tip of tips)
    for (let i = 0; i < per; i++) {
      const off = V(r() - 0.5, r() - 0.25, r() - 0.5).multiplyScalar(1.1 * sizeK);
      const pos = tip.clone().add(off);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((r() - 0.5) * 1.8, r() * 6.28, (r() - 0.5) * 1.8)).setPosition(pos);
      const s = range(r, 1.25, 1.85) * sizeK;
      const sub: [number, number, number, number] = [0, 0, 1, 0.5];
      leaves.push(card(s, s, leafUv(LEAF.broadleaf, r() < 0.5 ? sub : [0, 0.5, 1, 1]), m));
    }
  for (const g of leaves)
    parts.push([
      tintLeaves(
        normals(g, (p) => p.clone().sub(crown).normalize().add(V(0, 0.4, 0))),
        S,
        // Intérieur du houppier plus sombre (lumière bloquée par les feuilles du dessus et du bord).
        undefined,
        crown,
        rad,
      ),
      1,
    ]);
  return assemble(parts);
}

function tintLeaves(g: THREE.BufferGeometry, S: Shape, fixed?: number, crown?: THREE.Vector3, rad = 1): THREE.BufferGeometry {
  return shade(g, (p) => {
    const ao = fixed ?? (crown ? lerp(0.55, 1.08, Math.min(1, p.distanceTo(crown) / rad)) * lerp(0.85, 1.05, Math.min(1, Math.max(0, (p.y - crown.y + rad) / (2 * rad)))) : 1);
    return [S.hue[0] * ao, S.hue[1] * ao, S.hue[2] * ao];
  });
}

export const arbre: AssetDef = {
  info: {
    id: 'arbre',
    name: 'Arbre (feuillu)',
    category: 'vegetation',
    folder: 'vegetation/arbre',
    variants: 5,
    variantNames: ['chêne étalé', 'frêne élancé', 'jeune arbre penché', 'bouleau', "peuplier d'Italie"],
    radius: 0.6,
    reach: 4.5,
    height: 11,
    scale: [0.75, 1.25],
    align: 'vertical',
    sink: 0.15,
    lods: [50, 165],
    drawDistance: 1500,
    thin: 0.3,
    shadows: true,
    collision: { radius: 0.4, height: 6 },
  },
  build: (variant, lod) => ({ geometry: broadleafTree(variant, lod), material: materials(variant === 3 ? 'ecorce_bouleau' : 'ecorce', 'feuillage') }),
};
