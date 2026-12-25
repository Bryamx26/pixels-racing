/**
 * Clôture en bois (fendu) : deux piquets et des lisses irrégulières, assemblées bout à bout tous
 * les 3 m. Variantes : trois lisses, deux lisses et fil de fer, lisse cassée qui pend.
 */
import * as THREE from 'three';
import { assemble, fbm3, lerp, range, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const L = 3;

/** Élément le long de x, lisses côté +z (la route). */
export function fence(variant: number, lod: number): THREE.BufferGeometry {
  return fenceAlongZ(variant, lod).rotateY(-Math.PI / 2);
}

function fenceAlongZ(variant: number, lod: number): THREE.BufferGeometry {
  const r = rng(2101 + variant * 11);
  const parts: [THREE.BufferGeometry, number][] = [];
  const radial = lod === 0 ? 7 : lod === 1 ? 5 : 4;
  const weather = (g: THREE.BufferGeometry) => shade(g, (p) => {
    const v = lerp(0.62, 1, Math.min(1, p.y / 0.4)) * (0.9 + fbm3(p.x * 4, p.y * 4, p.z * 4, 2, variant) * 0.4);
    return [v, v * 0.97, v * 0.92];
  });
  // Piquet au début de l'élément (le suivant fournit l'autre), un peu de travers.
  const post = (z: number) => {
    const lean = V((r() - 0.5) * 0.05, 1, (r() - 0.5) * 0.05).normalize();
    const pts = [V(0, -0.05, z), V(0, 0, z).addScaledVector(lean, 0.65), V(0, 0, z).addScaledVector(lean, 1.3)];
    parts.push([weather(tube(pts, [0.075, 0.07, 0.065], radial, 0.8, true)), 0]);
  };
  post(-L / 2);
  if (lod === 0) post(L / 2 - 0.01);
  const rails = variant === 1 ? [0.55, 1.05] : [0.38, 0.78, 1.15];
  rails.forEach((y, i) => {
    const broken = variant === 2 && i === 1;
    const n = lod === 0 ? 6 : 2;
    const pts = Array.from({ length: n + 1 }, (_, k) => {
      const t = k / n;
      const sag = broken ? Math.max(0, t - 0.35) * 0.9 : Math.sin(t * Math.PI) * 0.02;
      return V(0.08 + (r() - 0.5) * 0.015, y - sag + (r() - 0.5) * 0.01, -L / 2 + t * (broken ? L * 0.8 : L));
    });
    const rad = range(r, 0.045, 0.06);
    parts.push([weather(tube(pts, pts.map(() => rad * range(r, 0.85, 1.1)), radial - 1, 0.9, false)), 0]);
  });
  if (variant === 1 && lod < 2)
    for (const y of [0.3, 0.8]) parts.push([shade(tube([V(0.07, y, -L / 2), V(0.07, y - 0.03, 0), V(0.07, y, L / 2)], [0.004, 0.004, 0.004], 3, 1), () => 0.6), 1]);
  return assemble(parts);
}

export const cloture: AssetDef = {
  info: {
    id: 'cloture',
    name: 'Clôture bois',
    category: 'infrastructure',
    folder: 'infrastructure/cloture',
    variants: 3,
    variantNames: ['trois lisses', 'deux lisses et fil', 'lisse cassée'],
    radius: 1.5,
    height: 1.3,
    scale: [1, 1],
    align: 'lean',
    sink: 0.04,
    lods: [40, 130],
    drawDistance: 420,
    shadows: true,
    segment: L,
  },
  build: (variant, lod) => ({ geometry: fence(variant, lod), material: materials('bois', 'metal') }),
};
