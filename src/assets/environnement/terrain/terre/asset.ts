/**
 * Terre : tas de terre retournée, andain (bourrelet laissé par la niveleuse le long d'une piste),
 * talus effondré avec des mottes. Surface en mottes, cailloux pris dedans, pied plus humide.
 */
import * as THREE from 'three';
import { assemble, blob, fbm3, range, rng, shade, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const SHAPES = [
  { size: [1.3, 0.75, 1.2], lump: 0.3, clods: 9 },
  { size: [2.8, 0.45, 0.8], lump: 0.22, clods: 12 },
  { size: [1.8, 0.6, 1.4], lump: 0.4, clods: 7 },
];

export function soilPile(variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[variant % SHAPES.length];
  const r = rng(1801 + variant * 23);
  const [sx, sy, sz] = S.size;
  const parts: [THREE.BufferGeometry, number][] = [];
  const seed = 300 + variant;
  const g = blob([7, 4, 2][lod], (d) => {
    const k = 1 + S.lump * fbm3(d.x * 2.2, d.y * 2.2, d.z * 2.2, 4, seed) * 2;
    // Dôme : le dessous est ramené au sol, les flancs s'évasent comme un tas qui s'éboule.
    const y = Math.max(0, d.y);
    const spread = 1 + (1 - y) * 0.15;
    return V(d.x * k * sx * spread, Math.pow(y, 1.25) * k * sy, d.z * k * sz * spread);
  });
  parts.push([
    shade(g, (p) => {
      const n = fbm3(p.x * 3, p.y * 3, p.z * 3, 3, seed + 1);
      const v = (0.62 + 0.38 * Math.min(1, p.y / sy + 0.2)) * (0.9 + n * 0.5);
      return [v, v * 0.96, v * 0.92];
    }),
    0,
  ]);
  const clods = lod === 2 ? 0 : lod === 1 ? Math.ceil(S.clods / 2) : S.clods;
  for (let i = 0; i < clods; i++) {
    const s = range(r, 0.07, 0.18);
    const c = blob(lod ? 0 : 1, (d) => d.multiplyScalar(s * (1 + fbm3(d.x * 3, d.y * 3, d.z * 3, 2, seed + i) * 0.8)));
    const a = r() * 6.283, rad = range(r, 0.35, 1.05);
    c.translate(Math.cos(a) * sx * rad, Math.max(s * 0.3, sy * (1 - rad) * 0.95), Math.sin(a) * sz * rad);
    parts.push([shade(c, () => 0.8), 0]);
  }
  return assemble(parts);
}

export const terre: AssetDef = {
  info: {
    id: 'terre',
    name: 'Sol / Terre',
    category: 'terrain',
    folder: 'terrain/terre',
    variants: 3,
    variantNames: ['tas de terre', 'andain de niveleuse', 'talus effondré'],
    radius: 1.4,
    height: 0.7,
    scale: [0.7, 1.3],
    align: 'ground',
    sink: 0.06,
    lods: [40, 130],
    drawDistance: 450,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: soilPile(variant, lod), material: materials('terre') }),
};
