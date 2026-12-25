/**
 * Lampadaire : mât conique galvanisé sur platine, crosse courbe, tête plate et diffuseur.
 * Variantes : simple crosse, double crosse.
 */
import * as THREE from 'three';
import { assemble, block, lerp, remapUv, shade, tube, V } from '../../kit/geometry';
import { SIGN, signUv } from '../../kit/textures';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

export function streetLamp(variant: number, lod: number): THREE.BufferGeometry {
  const H = 8;
  const parts: [THREE.BufferGeometry, number][] = [];
  const radial = lod === 0 ? 12 : lod === 1 ? 7 : 4;
  const pole = Array.from({ length: 5 }, (_, i) => V(0, (i / 4) * H, 0));
  parts.push([shade(tube(pole, pole.map((_, i) => lerp(0.09, 0.05, i / 4)), radial, 2), (p) => lerp(0.7, 1, Math.min(1, p.y / 1.5))), 0]);
  if (lod < 2) parts.push([shade(block(0.34, 0.025, 0.34), () => 0.75), 0]);
  const arms = variant === 1 ? [1, -1] : [1];
  for (const s of arms) {
    // Crosse : part du haut du mât, se courbe vers la route (+x).
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 0.5;
      pts.push(V(s * (1 - Math.cos(a)) * 1.5, H - 0.6 + Math.sin(a) * 0.6, 0));
    }
    if (lod < 2) parts.push([tube(pts, pts.map(() => 0.035), lod === 0 ? 8 : 5, 1), 0]);
    const head = block(0.62, 0.12, 0.26, s * 1.75, H - 0.08, 0);
    parts.push([shade(head, () => 0.8), 0]);
    if (lod < 2) {
      const [u0, v0, u1, v1] = signUv(SIGN.lamp);
      const lens = remapUv(block(0.5, 0.02, 0.2, s * 1.75, H - 0.1, 0), (p) => [lerp(u0, u1, (p.x - s * 1.75) / 0.5 + 0.5), lerp(v0, v1, p.z / 0.2 + 0.5)]);
      parts.push([lens, 1]);
    }
  }
  return assemble(parts);
}

export const lampadaire: AssetDef = {
  info: {
    id: 'lampadaire',
    name: 'Lampadaire',
    category: 'infrastructure',
    folder: 'infrastructure/lampadaire',
    variants: 2,
    variantNames: ['simple crosse', 'double crosse'],
    radius: 0.3,
    reach: 2.1,
    height: 8.1,
    scale: [1, 1],
    align: 'vertical',
    sink: 0.05,
    lods: [70, 220],
    drawDistance: 900,
    shadows: true,
    collision: { radius: 0.1, height: 8 },
  },
  build: (variant, lod) => ({ geometry: streetLamp(variant, lod), material: materials('metal', 'signaletique') }),
};
