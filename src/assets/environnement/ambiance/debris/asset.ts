/**
 * Débris au sol : branche morte, litière de feuilles, aiguilles et pommes de pin, éclats de
 * pierre, et tronc couché (le même que l'obstacle « tronc » des spéciales).
 */
import * as THREE from 'three';
import { assemble, blob, bough, card, cover, fbm3, lerp, normals, range, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { LEAF, leafUv } from '../../kit/textures';
import type { AssetDef } from '../../types';
import { rockGeometry } from '../../terrain/rocher/asset';

const MOSS: [number, number, number] = [0.12, 0.16, 0.05];

function deadBranch(lod: number): [THREE.BufferGeometry, number][] {
  const r = rng(2701);
  const parts: [THREE.BufferGeometry, number][] = [];
  const main = bough(r, V(-1.1, 0.06, 0), V(1, 0.02, 0.15), 2.3, lod === 0 ? 8 : 3, 0, 0.2);
  parts.push([shade(tube(main, main.map((_, i) => lerp(0.06, 0.02, i / (main.length - 1))), lod === 0 ? 6 : 4, 0.8), () => 0.7), 0]);
  if (lod < 2)
    for (let k = 0; k < (lod === 0 ? 6 : 2); k++) {
      const at = main[1 + Math.floor(r() * (main.length - 2))];
      const tw = bough(r, at, V(r() - 0.3, range(r, 0.05, 0.4), (r() - 0.5) * 2), range(r, 0.3, 0.7), 3, 0.05, 0.5);
      tw.forEach((p) => (p.y = Math.max(0.02, p.y)));
      parts.push([shade(tube(tw, [0.018, 0.012, 0.007, 0.003], 3, 0.6), () => 0.65), 0]);
    }
  return parts;
}

function litter(cell: readonly [number, number], lod: number, extra: (parts: [THREE.BufferGeometry, number][]) => void): [THREE.BufferGeometry, number][] {
  const r = rng(2801 + cell[0]);
  const parts: [THREE.BufferGeometry, number][] = [];
  const n = lod === 0 ? 5 : lod === 1 ? 3 : 1;
  for (let i = 0; i < n; i++) {
    const s = range(r, 0.9, 1.5) * (lod === 2 ? 1.8 : 1);
    const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationY(r() * 6.28)).setPosition((r() - 0.5) * 1.2, 0.015 + i * 0.004, (r() - 0.5) * 1.2);
    parts.push([shade(normals(card(s, s * 2, leafUv(cell), m), () => V(0, 1, 0)), () => range(r, 0.8, 1.05)), 1]);
  }
  if (lod < 2) extra(parts);
  return parts;
}

function fallenLog(lod: number): [THREE.BufferGeometry, number][] {
  const n = lod === 0 ? 7 : 3;
  const pts = Array.from({ length: n }, (_, i) => V(-3 + (6 * i) / (n - 1), 0, Math.sin(i * 0.9) * 0.08));
  const rad = pts.map((_, i) => lerp(0.42, 0.33, i / (pts.length - 1)));
  const g = tube(pts.map((p, i) => p.clone().setY(rad[i] * 0.9)), rad, lod === 0 ? 12 : lod === 1 ? 7 : 5, 1.2, false);
  const parts: [THREE.BufferGeometry, number][] = [[cover(shade(g, (p) => lerp(0.55, 1, Math.min(1, p.y / 0.7))), (p, n) => [...MOSS, Math.max(0, n.y - 0.3 + fbm3(p.x, p.y, p.z, 2, 5) * 1.2) * 1.4] as [number, number, number, number]), 0]];
  // Bouts sciés : disques clairs.
  if (lod < 2)
    for (const [i, s] of [[0, -1], [pts.length - 1, 1]] as const) {
      const disc = new THREE.CircleGeometry(rad[i] * 0.98, lod === 0 ? 14 : 7).rotateY((s * Math.PI) / 2).translate(pts[i].x, rad[i] * 0.9, pts[i].z);
      parts.push([shade(disc, () => [1.6, 1.3, 0.95]), 0]);
    }
  return parts;
}

export function debrisModel(variant: number, lod: number): THREE.BufferGeometry {
  switch (variant) {
    case 0:
      return assemble(deadBranch(lod));
    case 1:
      return assemble(litter(LEAF.litter, lod, () => undefined));
    case 2:
      return assemble(
        litter(LEAF.needles, lod, (parts) => {
          const r = rng(3001);
          // Pommes de pin.
          for (let i = 0; i < 5; i++) {
            const c = blob(1, (d) => V(d.x * 0.03, d.y * 0.03, d.z * 0.055).multiplyScalar(1 + fbm3(d.x * 5, d.y * 5, d.z * 5, 1, i) * 0.6));
            c.rotateY(r() * 6.28).translate((r() - 0.5) * 1.2, 0.028, (r() - 0.5) * 1.2);
            parts.push([shade(c, () => [0.75, 0.55, 0.38]), 0]);
          }
        }),
      );
    case 3: {
      const r = rng(3101);
      const parts: [THREE.BufferGeometry, number][] = [];
      for (let i = 0; i < (lod === 0 ? 14 : lod === 1 ? 7 : 3); i++) {
        const s = range(r, 0.03, 0.1);
        const g = rockGeometry({ size: [s * 1.3, s * 0.6, s], noise: 0.3, cuts: 5, flat: 0.95, seed: 60 + i }, lod === 0 ? 1 : 0, 0, r);
        g.translate((r() - 0.5) * 1.4, -s * 0.1, (r() - 0.5) * 1.4);
        parts.push([g, 2]);
      }
      return assemble(parts);
    }
    default:
      return assemble(fallenLog(lod));
  }
}

export const debris: AssetDef = {
  info: {
    id: 'debris',
    name: 'Débris',
    category: 'ambiance',
    folder: 'ambiance/debris',
    variants: 5,
    variantNames: ['branche morte', 'litière de feuilles', 'aiguilles et pommes de pin', 'éclats de pierre', 'tronc couché'],
    radius: 0.9,
    height: 0.3,
    scale: [0.8, 1.25],
    align: 'ground',
    sink: 0.02,
    lods: [20, 55],
    drawDistance: 120,
    thin: 0.85,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: debrisModel(variant, lod), material: materials('ecorce', 'feuillage', 'roche') }),
};
