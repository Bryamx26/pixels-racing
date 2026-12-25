/**
 * Brouillard : nappes de bouffées translucides tournées vers la caméra (voir le matériau « brume »).
 * Variantes : banc de brume (fond de vallée), nappe basse rampante, volute isolée.
 * La couleur vient de l'éclairage de la scène : au couchant, la brume rosit avec le ciel.
 */
import * as THREE from 'three';
import { assemble, range, rng } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const BANKS = [
  { puffs: 9, length: 26, depth: 10, size: [7, 11], height: [1.5, 4], flat: 0.55 },
  { puffs: 8, length: 34, depth: 8, size: [6, 9], height: [0.4, 1.4], flat: 0.32 },
  { puffs: 3, length: 6, depth: 4, size: [5, 7], height: [1.5, 3], flat: 0.8 },
];

/** Bouffées : sommets au centre, coins dans aCover.xy (m), distance d'apparition dans aCover.z, opacité dans aCover.w. */
export function puffs(list: { x: number; y: number; z: number; w: number; h: number; a: number; uv: [number, number, number, number] }[], color: [number, number, number], fadeFrom = 5): THREE.BufferGeometry {
  const pos: number[] = [], cov: number[] = [], uv: number[] = [], nor: number[] = [], col: number[] = [];
  for (const p of list) {
    const corners: [number, number, number, number][] = [[-1, -1, p.uv[0], p.uv[1]], [1, -1, p.uv[2], p.uv[1]], [-1, 1, p.uv[0], p.uv[3]], [-1, 1, p.uv[0], p.uv[3]], [1, -1, p.uv[2], p.uv[1]], [1, 1, p.uv[2], p.uv[3]]];
    for (const [cx, cy, u, v] of corners) {
      pos.push(p.x, p.y, p.z);
      cov.push((cx * p.w) / 2, (cy * p.h) / 2, fadeFrom, p.a);
      uv.push(u, v);
      nor.push(0, 1, 0);
      col.push(...color);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCover', new THREE.Float32BufferAttribute(cov, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export function fogBank(variant: number, lod: number): THREE.BufferGeometry {
  const B = BANKS[variant % BANKS.length];
  const r = rng(2501 + variant * 7);
  const n = lod === 0 ? B.puffs : Math.max(2, Math.ceil(B.puffs / (lod + 1)));
  const k = lod === 0 ? 1 : 1.25;
  const list = Array.from({ length: n }, (_, i) => {
    const s = range(r, B.size[0], B.size[1]) * k;
    const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * B.length + (r() - 0.5) * 3;
    const flip = r() < 0.5;
    return { x, y: range(r, B.height[0], B.height[1]), z: (r() - 0.5) * B.depth, w: s, h: s * B.flat, a: range(r, 0.35, 0.6), uv: (flip ? [1, 0, 0, 1] : [0, 0, 1, 1]) as [number, number, number, number] };
  });
  const g = puffs(list, [0.92, 0.94, 0.97]);
  // Bornes élargies : les coins sont ajoutés dans le shader.
  const out = assemble([[g, 0]]);
  out.boundingSphere!.radius += B.size[1];
  out.boundingBox!.expandByScalar(B.size[1] / 2);
  return out;
}

export const brouillard: AssetDef = {
  info: {
    id: 'brouillard',
    name: 'Brouillard',
    category: 'ambiance',
    folder: 'ambiance/brouillard',
    variants: 3,
    variantNames: ['banc de brume', 'nappe basse', 'volute'],
    radius: 6,
    height: 5,
    scale: [0.8, 1.4],
    align: 'vertical',
    sink: 0,
    lods: [120, 400],
    drawDistance: 1200,
    shadows: false,
  },
  build: (variant, lod) => ({ geometry: fogBank(variant, lod), material: materials('brume') }),
};
