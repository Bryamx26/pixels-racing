/**
 * Caisses en bois (matériel d'assistance, de chronométrage) : planches, cadre aux arêtes,
 * écharpes en diagonale sur chaque face. Variantes : caisse seule, deux caisses empilées,
 * caisse longue.
 */
import * as THREE from 'three';
import { assemble, block, fbm3, lerp, rng, shade } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

function crate(w: number, h: number, d: number, lod: number, seed: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const t = 0.07, e = 0.025;
  out.push(block(w - 2 * e, h - 2 * e, d - 2 * e, 0, e, 0, 0.9));
  if (lod === 2) return out;
  // Cadre : douze montants le long des arêtes.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) out.push(block(t, h, t, (sx * (w - t)) / 2, 0, (sz * (d - t)) / 2, 0.9));
  for (const sy of [0, h - t])
    for (const s of [-1, 1]) {
      out.push(block(w, t, t, 0, sy, (s * (d - t)) / 2, 0.9));
      out.push(block(t, t, d, (s * (w - t)) / 2, sy, 0, 0.9));
    }
  if (lod === 0) {
    // Écharpes en diagonale sur les quatre faces verticales.
    const r = rng(seed);
    for (const [fw, axis] of [[w, 'z'], [d, 'x']] as const)
      for (const s of [-1, 1]) {
        const len = Math.hypot(fw - t, h - t), ang = Math.atan2(h - t, fw - t) * (r() < 0.5 ? 1 : -1);
        const g = block(len, t * 0.8, 0.02, 0, -t * 0.4, 0, 0.9);
        g.rotateZ(ang).translate(0, h / 2, 0);
        if (axis === 'z') g.translate(0, 0, (s * (d + 0.01)) / 2);
        else g.rotateY(Math.PI / 2).translate((s * (w + 0.01)) / 2, 0, 0);
        out.push(g);
      }
  }
  return out;
}

export function crates(variant: number, lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const wood = (g: THREE.BufferGeometry, k: number) => shade(g, (p) => {
    const v = k * lerp(0.75, 1, Math.min(1, p.y / 0.3)) * (0.92 + fbm3(p.x * 3, p.y * 3, p.z * 3, 2, variant) * 0.3);
    return [v, v * 0.96, v * 0.9];
  });
  const add = (list: THREE.BufferGeometry[], m: THREE.Matrix4, k: number) => list.forEach((g) => parts.push([wood(g.applyMatrix4(m), k), 0]));
  if (variant === 1) {
    add(crate(1, 0.85, 0.85, lod, 3), new THREE.Matrix4(), 1);
    add(crate(0.8, 0.6, 0.7, lod, 4), new THREE.Matrix4().makeRotationY(0.25).setPosition(0.05, 0.85, -0.02), 0.85);
  } else if (variant === 2) add(crate(1.7, 0.75, 0.8, lod, 5), new THREE.Matrix4(), 0.95);
  else add(crate(1, 0.95, 0.95, lod, 2), new THREE.Matrix4(), 1);
  return assemble(parts);
}

export const caisse: AssetDef = {
  info: {
    id: 'caisse',
    name: 'Caisse',
    category: 'rallye',
    folder: 'rallye/caisse',
    variants: 3,
    variantNames: ['caisse', 'deux caisses empilées', 'caisse longue'],
    radius: 0.65,
    height: 1.0,
    scale: [0.95, 1.05],
    align: 'lean',
    sink: 0.02,
    lods: [30, 100],
    drawDistance: 300,
    shadows: true,
    collision: { radius: 0.6, height: 1.0 },
  },
  build: (variant, lod) => ({ geometry: crates(variant, lod), material: materials('bois') }),
};
