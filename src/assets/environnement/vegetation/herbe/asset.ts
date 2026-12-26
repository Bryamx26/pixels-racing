/**
 * Herbes hautes : touffe de brins courbés (verts, secs ou mêlés), quelques tiges à épillets.
 * La couleur est portée par les sommets : pied sombre, pointe éclairée et plus sèche.
 */
import * as THREE from 'three';
import { assemble, lerp, range, rng } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const PALETTES: [number, number, number][][] = [
  // [pied, pointe] en linéaire
  [[0.025, 0.045, 0.012], [0.16, 0.22, 0.06]],
  [[0.09, 0.075, 0.035], [0.42, 0.34, 0.16]],
  [[0.04, 0.05, 0.016], [0.3, 0.27, 0.1]],
];

/** Un brin : ruban effilé, courbé dans la direction `a`. */
function blade(r: () => number, x: number, z: number, h: number, w: number, a: number, bend: number, foot: number[], tip: number[], segs: number) {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
  const ring = (t: number) => {
    const y = h * t, off = bend * t * t * h;
    const half = w * (1 - t * 0.92) * 0.5;
    return [x + dx * off + sx * half, y, z + dz * off + sz * half, x + dx * off - sx * half, y, z + dz * off - sz * half];
  };
  const dry = r() < 0.25 ? 1.35 : 1;
  for (let s = 0; s < segs; s++) {
    const t0 = s / segs, t1 = (s + 1) / segs;
    const A = ring(t0), B = ring(t1);
    const q = [A.slice(0, 3), A.slice(3), B.slice(0, 3), B.slice(3)];
    for (const k of [0, 2, 1, 1, 2, 3]) {
      pos.push(...q[k]);
      const t = k < 2 ? t0 : t1;
      col.push(lerp(foot[0], tip[0] * dry, t), lerp(foot[1], tip[1] * (dry > 1 ? 1.15 : 1), t), lerp(foot[2], tip[2], t));
      nor.push(dx * 0.3, 0.95, dz * 0.3);
    }
  }
  return { pos, col, nor };
}

export function grass(variant: number, lod: number): THREE.BufferGeometry {
  const r = rng(1501 + variant * 19);
  const [foot, tip] = PALETTES[variant % PALETTES.length];
  const n = lod === 0 ? 70 : lod === 1 ? 30 : 12;
  const segs = lod === 0 ? 3 : lod === 1 ? 2 : 1;
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.28;
    const h = range(r, 0.35, 0.85) * (1 - d * 0.8);
    const b = blade(r, Math.cos(a) * d, Math.sin(a) * d, h, range(r, 0.012, 0.024) * (lod ? 1.6 : 1), a + (r() - 0.5) * 0.8, range(r, 0.15, 0.55), foot, tip, segs);
    pos.push(...b.pos);
    col.push(...b.col);
    nor.push(...b.nor);
  }
  // Tiges à épillets : brin fin et tête plus large.
  const stalks = lod === 0 ? 9 : lod === 1 ? 4 : 0;
  for (let i = 0; i < stalks; i++) {
    const a = r() * 6.283, d = r() * 0.15, h = range(r, 0.8, 1.15);
    const stem = blade(r, Math.cos(a) * d, Math.sin(a) * d, h, 0.008, a, 0.12, foot, tip, segs);
    const head = blade(r, Math.cos(a) * d + Math.cos(a) * 0.1 * h, Math.sin(a) * d + Math.sin(a) * 0.1 * h, 0.16, 0.035, a, 0.3, [tip[0] * 1.2, tip[1], tip[2] * 0.8], [tip[0] * 1.5, tip[1] * 1.3, tip[2]], 2);
    for (let k = 0; k < head.pos.length; k += 3) head.pos[k + 1] += h * 0.86;
    for (const b of [stem, head]) {
      pos.push(...b.pos);
      col.push(...b.col);
      nor.push(...b.nor);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return assemble([[g, 0]]);
}

export const herbe: AssetDef = {
  info: {
    id: 'herbe',
    name: 'Herbes hautes',
    category: 'vegetation',
    folder: 'vegetation/herbe',
    variants: 3,
    variantNames: ['herbe verte', 'herbe sèche', 'herbe mêlée'],
    radius: 0.3,
    height: 0.9,
    scale: [0.7, 1.3],
    align: 'lean',
    sink: 0.02,
    lods: [18, 45],
    drawDistance: 110,
    thin: 0.85,
    shadows: false,
  },
  build: (variant, lod) => ({ geometry: grass(variant, lod), material: materials('herbe') }),
};
