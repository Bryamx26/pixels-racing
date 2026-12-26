/**
 * Buisson (noisetier, aubépine, genêt) : tiges qui partent du pied, feuillage en bouquets sur un
 * volume en dôme, plus clair dessus, sombre dedans.
 */
import * as THREE from 'three';
import { assemble, bough, card, lerp, normals, range, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { LEAF, leafUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

const SHAPES = [
  { w: 1.0, h: 1.15, n: 9, hue: [0.82, 0.88, 0.74] },
  { w: 1.5, h: 0.85, n: 11, hue: [0.9, 0.9, 0.7] },
  { w: 0.8, h: 1.4, n: 7, hue: [0.78, 0.84, 0.76] },
];

export function bush(variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[variant % SHAPES.length];
  const r = rng(1401 + variant * 13);
  const parts: [THREE.BufferGeometry, number][] = [];
  const c = V(0, S.h * 0.55, 0);
  const tips: THREE.Vector3[] = [];
  for (let i = 0; i < S.n; i++) {
    const a = (i / S.n) * 6.283 + r() * 0.5, el = range(r, 0.25, 0.75);
    const dir = V(Math.cos(a) * Math.sin(el), Math.cos(el), Math.sin(a) * Math.sin(el));
    const pts = bough(r, V((r() - 0.5) * 0.15, 0, (r() - 0.5) * 0.15), dir, S.h * range(r, 0.85, 1.15), 4, 0.2, 0.35);
    for (const p of pts) (p.x *= S.w / S.h), (p.z *= S.w / S.h);
    if (lod === 0) parts.push([shade(tube(pts, pts.map((_, k) => lerp(0.022, 0.006, k / 4)), 3, 0.5), () => 0.6), 0]);
    tips.push(...pts.slice(2));
  }
  const count = lod === 0 ? 46 : lod === 1 ? 18 : 6;
  const size = lod === 0 ? 0.75 : lod === 1 ? 1.1 : 1.6;
  for (let i = 0; i < count; i++) {
    const t = tips[Math.floor(r() * tips.length)];
    const p = t.clone().add(V(r() - 0.5, (r() - 0.5) * 0.6, r() - 0.5).multiplyScalar(0.35));
    p.y = Math.max(size * 0.35, p.y);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((r() - 0.5) * 1.8, r() * 6.28, (r() - 0.5) * 1.8)).setPosition(p);
    const s = size * range(r, 0.8, 1.2) * (0.7 + 0.3 * S.w);
    const g = card(s, s, leafUv(LEAF.bush, r() < 0.5 ? [0, 0, 1, 0.5] : [0, 0.5, 1, 1]), m);
    const rad = Math.max(S.w, S.h);
    parts.push([
      shade(normals(g, (q) => q.clone().sub(c).normalize().add(V(0, 0.45, 0))), (q) => {
        const ao = lerp(0.5, 1.1, Math.min(1, q.distanceTo(c) / rad + q.y / (2 * S.h)));
        return [S.hue[0] * ao, S.hue[1] * ao, S.hue[2] * ao];
      }),
      1,
    ]);
  }
  return assemble(parts);
}

export const buisson: AssetDef = {
  info: {
    id: 'buisson',
    name: 'Buisson',
    category: 'vegetation',
    folder: 'vegetation/buisson',
    variants: 3,
    variantNames: ['noisetier', 'aubépine basse', 'genêt'],
    radius: 0.8,
    height: 1.2,
    scale: [0.7, 1.4],
    align: 'lean',
    sink: 0.08,
    lods: [35, 110],
    drawDistance: 420,
    thin: 0.55,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: bush(variant, lod), material: materials('ecorce', 'feuillage') }),
};
