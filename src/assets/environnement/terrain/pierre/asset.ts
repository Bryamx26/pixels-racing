/**
 * Pierres : éboulis de cailloux, paire de galets, pierres plates à demi enterrées. Les pierres
 * d'un même tas sont des rochers miniatures, chacun avec sa forme.
 */
import * as THREE from 'three';
import { assemble, lerp, range, rng } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';
import { rockGeometry, type RockShape } from '../rocher/asset';

const PILES = [
  { count: 8, size: [0.08, 0.22], spread: 0.75, flat: 0.45 },
  { count: 3, size: [0.14, 0.26], spread: 0.45, flat: 0.25 },
  { count: 5, size: [0.16, 0.3], spread: 0.8, flat: 0.9 },
];

export function stones(variant: number, lod: number): THREE.BufferGeometry {
  const P = PILES[variant % PILES.length];
  const r = rng(1701 + variant * 17);
  const parts: [THREE.BufferGeometry, number][] = [];
  const n = lod === 2 ? Math.ceil(P.count / 2) : P.count;
  for (let i = 0; i < n; i++) {
    const s = range(r, P.size[0], P.size[1]) * (i === 0 ? 1.25 : 1);
    const shape: RockShape = { size: [s * range(r, 0.9, 1.3), s * lerp(0.75, 0.4, P.flat) * range(r, 0.8, 1.2), s], noise: 0.25, cuts: 6, flat: 0.75, seed: 40 + variant * 10 + i };
    const g = rockGeometry(shape, [3, 1, 0][lod], 0, r);
    const a = r() * 6.283, d = i === 0 ? 0 : Math.sqrt(r()) * P.spread;
    g.rotateY(r() * 6.283);
    g.translate(Math.cos(a) * d, -s * 0.12, Math.sin(a) * d);
    parts.push([g, 0]);
  }
  return assemble(parts);
}

export const pierre: AssetDef = {
  info: {
    id: 'pierre',
    name: 'Pierres',
    category: 'terrain',
    folder: 'terrain/pierre',
    variants: 3,
    variantNames: ['éboulis', 'galets', 'pierres plates'],
    radius: 0.6,
    height: 0.35,
    scale: [0.7, 1.4],
    align: 'ground',
    sink: 0.03,
    lods: [25, 70],
    drawDistance: 160,
    thin: 0.85,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: stones(variant, lod), material: materials('roche') }),
};
