/**
 * Neige : congère soufflée (crête en corniche du côté sous le vent), tas laissé par le chasse-neige
 * (blocs, neige salie au pied), banquette basse le long de la route.
 */
import * as THREE from 'three';
import { assemble, blob, fbm3, lerp, range, rng, shade, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const SHAPES = [
  { size: [1.9, 0.95, 1.0], lump: 0.2, cornice: 0.55, chunks: 0, dirty: 0.1 },
  { size: [1.2, 1.0, 1.05], lump: 0.32, cornice: 0, chunks: 10, dirty: 0.45 },
  { size: [2.5, 0.55, 0.7], lump: 0.16, cornice: 0.25, chunks: 4, dirty: 0.3 },
];

export function snowPile(variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[variant % SHAPES.length];
  const r = rng(1901 + variant * 29);
  const [sx, sy, sz] = S.size;
  const seed = 400 + variant;
  const parts: [THREE.BufferGeometry, number][] = [];
  const g = blob([8, 4, 2][lod], (d) => {
    const k = 1 + S.lump * fbm3(d.x * 1.8, d.y * 1.8, d.z * 1.8, 4, seed) * 2;
    const y = Math.max(0, d.y);
    // Corniche : le sommet est repoussé vers +z (sous le vent) et la face +z devient raide.
    const lean = S.cornice * Math.pow(y, 1.5);
    const spread = 1 + (1 - y) * 0.18;
    return V(d.x * k * sx * spread, Math.pow(y, 1.1) * k * sy, (d.z * spread + lean) * k * sz);
  });
  const dirt = (p: THREE.Vector3) => {
    const n = fbm3(p.x * 2, p.y * 2, p.z * 2, 3, seed + 2);
    const low = Math.max(0, 1 - p.y / (sy * 0.35));
    const d = Math.min(1, low * S.dirty * 2 * (0.6 + n));
    // Neige salie au pied : grise et un peu brune ; dessus, blanc légèrement bleuté dans les creux.
    const v = lerp(1, 0.52, d) * (0.94 + n * 0.12);
    return [v * lerp(1, 0.98, d), v * lerp(1, 0.95, d), v * lerp(1.02, 0.9, d)] as [number, number, number];
  };
  parts.push([shade(g, (p) => dirt(p)), 0]);
  const chunks = lod === 2 ? 0 : lod === 1 ? Math.ceil(S.chunks / 2) : S.chunks;
  for (let i = 0; i < chunks; i++) {
    const s = range(r, 0.12, 0.3);
    const c = blob(lod ? 1 : 2, (d) => V(d.x * s * 1.2, d.y * s * 0.8, d.z * s).multiplyScalar(1 + fbm3(d.x * 2, d.y * 2, d.z * 2, 2, seed + i) * 0.7));
    const a = r() * 6.283, rad = range(r, 0.7, 1.25);
    c.translate(Math.cos(a) * sx * rad, s * 0.5, Math.sin(a) * sz * rad);
    parts.push([shade(c, (p) => dirt(p)), 0]);
  }
  return assemble(parts);
}

export const neige: AssetDef = {
  info: {
    id: 'neige',
    name: 'Neige',
    category: 'terrain',
    folder: 'terrain/neige',
    variants: 3,
    variantNames: ['congère', 'tas de chasse-neige', 'banquette'],
    radius: 1.6,
    height: 0.9,
    scale: [0.7, 1.4],
    align: 'ground',
    sink: 0.08,
    lods: [45, 150],
    drawDistance: 600,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: snowPile(variant, lod), material: materials('neige') }),
};
