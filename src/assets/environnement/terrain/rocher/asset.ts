/**
 * Rochers : blocs de granit arrondis, dalles anguleuses, rocher dressé, et bloc couvert de neige.
 * Forme : ellipsoïde déformé par un bruit fractal, taillé par des plans de cassure (faces nettes),
 * pied aplati (enterré). Couleur : creux plus sombres, mousse ou neige sur les faces tournées vers
 * le ciel, texture projetée sur les trois axes (aucun étirement).
 */
import * as THREE from 'three';
import { assemble, blob, cover, fbm3, lerp, ridged3, rng, shade, V, type Rnd } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

export interface RockShape {
  size: [number, number, number];
  noise: number;
  cuts: number;
  /** Aplatissement des cassures (0 = arrondi, 1 = faces planes). */
  flat: number;
  seed: number;
}

const SHAPES: RockShape[] = [
  { size: [1.1, 0.8, 0.95], noise: 0.28, cuts: 5, flat: 0.55, seed: 1 },
  { size: [1.3, 0.5, 1.0], noise: 0.18, cuts: 8, flat: 0.85, seed: 2 },
  { size: [0.75, 1.25, 0.7], noise: 0.3, cuts: 7, flat: 0.8, seed: 3 },
  { size: [1.15, 0.75, 1.0], noise: 0.26, cuts: 6, flat: 0.6, seed: 4 },
];

export const MOSS: [number, number, number] = [0.07, 0.1, 0.03];
export const SNOW: [number, number, number] = [0.86, 0.89, 0.94];

/** Géométrie d'un rocher (pied à y = 0). `layer` : 0 rien, 1 mousse, 2 neige. */
export function rockGeometry(shape: RockShape, detail: number, layer: 0 | 1 | 2, r: Rnd = rng(1601 + shape.seed * 53)): THREE.BufferGeometry {
  const [sx, sy, sz] = shape.size;
  const cuts = Array.from({ length: shape.cuts }, () => {
    const n = V(r() - 0.5, (r() - 0.2) * 0.9, r() - 0.5).normalize();
    return { n, o: lerp(0.55, 0.85, r()) };
  });
  const seed = shape.seed * 7;
  const smooth = (d: THREE.Vector3) => V(d.x * sx, d.y * sy, d.z * sz);
  const g = blob(detail, (d) => {
    const k = 1 + shape.noise * fbm3(d.x * 1.4, d.y * 1.4, d.z * 1.4, 4, seed) * 2 + 0.08 * (ridged3(d.x * 3, d.y * 3, d.z * 3, 3, seed + 1) - 0.5);
    const p = V(d.x * k, d.y * k, d.z * k);
    for (const c of cuts) {
      const e = p.dot(c.n) - c.o;
      if (e > 0) p.addScaledVector(c.n, -e * shape.flat);
    }
    // Pied enterré : on écrase tout ce qui est sous −0,25.
    if (p.y < -0.25) p.y = -0.25 + (p.y + 0.25) * 0.15;
    return V(p.x * sx, (p.y + 0.27) * sy, p.z * sz);
  });
  const base = new THREE.Vector3();
  let out = shade(g, (p, n) => {
    // Occlusion : creux (plus près du centre que la forme lisse) et pied.
    const d = base.set(p.x / sx, p.y / sy - 0.27, p.z / sz);
    const lenS = smooth(d.clone().normalize()).length(), len = p.clone().sub(V(0, 0.27 * sy, 0)).length();
    const cav = Math.max(0.45, Math.min(1.08, 0.75 + (len - lenS * 0.9) * 0.8));
    const foot = Math.min(1, 0.55 + p.y / (sy * 0.6));
    const v = cav * foot * (0.92 + 0.16 * fbm3(p.x * 2, p.y * 2, p.z * 2, 2, seed + 3)) * (0.9 + n.y * 0.1);
    return [v, v * 0.98, v * 0.95];
  });
  if (layer)
    out = cover(out, (p, n) => {
      const f = fbm3(p.x * 1.8, p.y * 1.8, p.z * 1.8, 3, seed + 9);
      const a = layer === 2 ? (n.y - 0.35 + f * 0.9) * 3.2 : (n.y - 0.45 + f * 1.1) * 2.2 * Math.min(1, 1.4 - p.y / sy);
      return [...(layer === 2 ? SNOW : MOSS), a] as [number, number, number, number];
    });
  return out;
}

const DETAIL = [9, 4, 1];

export const rocher: AssetDef = {
  info: {
    id: 'rocher',
    name: 'Rocher',
    category: 'terrain',
    folder: 'terrain/rocher',
    variants: 4,
    variantNames: ['bloc de granit moussu', 'dalle anguleuse', 'rocher dressé', 'bloc enneigé'],
    radius: 1.05,
    height: 1.0,
    scale: [0.6, 1.8],
    align: 'ground',
    sink: 0.12,
    lods: [45, 160],
    drawDistance: 900,
    shadows: true,
    collision: { radius: 0.95, height: 1.1 },
  },
  build: (variant, lod) => ({
    geometry: assemble([[rockGeometry(SHAPES[variant % SHAPES.length], DETAIL[lod], variant === 3 ? 2 : variant === 1 ? 0 : 1), 0]]),
    material: materials('roche'),
  }),
};
