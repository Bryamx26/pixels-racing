/**
 * Barrière de sécurité : séparateur en béton (profil « New Jersey »), peint de chevrons rouges et
 * blancs ou brut, et barrière plastique lestée. Éléments de 2 m posés bout à bout.
 */
import * as THREE from 'three';
import { assemble, lerp, prism, remapUv, shade, splitBy } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

const L = 2;
/** Profil en travers (x, y), de la base au sommet. */
const JERSEY: [number, number][] = [[-0.3, 0], [0.3, 0], [0.3, 0.075], [0.19, 0.33], [0.11, 0.8], [-0.11, 0.8], [-0.19, 0.33], [-0.3, 0.075]];
const SIMPLE: [number, number][] = [[-0.3, 0], [0.3, 0], [0.2, 0.33], [0.11, 0.8], [-0.11, 0.8], [-0.2, 0.33]];

/** Élément couché le long de x (longueur), face +z tournée vers la route. */
export function barrier(variant: number, lod: number): THREE.BufferGeometry {
  return barrierAlongZ(variant, lod).rotateY(Math.PI / 2);
}

function barrierAlongZ(variant: number, lod: number): THREE.BufferGeometry {
  const prof = lod === 2 ? SIMPLE : JERSEY;
  if (variant === 2) {
    // Plastique : plus haute, alvéoles du dessus, rouge.
    const p = prism(prof.map(([x, y]) => [x * 0.9, y * 1.25] as [number, number]), L - 0.04, lod === 0 ? 0.03 : 0);
    return assemble([[shade(p, (q) => [0.62 * lerp(0.8, 1, q.y), 0.05, 0.04]), 0]]);
  }
  const g = prism(prof, L - 0.02, lod === 0 ? 0.015 : 0);
  // Faces de côté (normale horizontale vers ±x) : peinture ; le reste : béton nu.
  const [sides, rest] = splitBy(g, (n) => Math.abs(n.x) > 0.5 && Math.abs(n.z) < 0.5);
  const [u0, v0, u1, v1] = signUv(SIGN.stripes);
  const painted = remapUv(sides, (p) => [lerp(u0, u1, (p.z + L / 2) / L), lerp(v0, v1, p.y / 0.8)]);
  const raw = remapUv(rest, (p, n) => (Math.abs(n.y) > 0.5 ? [p.x, p.z] : [p.x + p.z, p.y]));
  const grime = (q: THREE.Vector3) => lerp(0.72, 1, Math.min(1, q.y / 0.5));
  if (variant === 1) {
    const all = remapUv(g, (p, n) => (Math.abs(n.y) > 0.5 ? [p.x, p.z] : Math.abs(n.x) > 0.5 ? [p.z, p.y] : [p.x, p.y]));
    return assemble([[shade(all, grime), 1]]);
  }
  return assemble([
    [shade(painted, grime), 0],
    [shade(raw, grime), 1],
  ]);
}

export const barriere: AssetDef = {
  info: {
    id: 'barriere',
    name: 'Barrière de sécurité',
    category: 'infrastructure',
    folder: 'infrastructure/barriere',
    variants: 3,
    variantNames: ['béton peint', 'béton brut', 'plastique lestée'],
    radius: 1.0,
    height: 0.8,
    scale: [1, 1],
    align: 'lean',
    sink: 0.03,
    lods: [50, 160],
    drawDistance: 600,
    shadows: true,
    collision: { radius: 0.3, height: 0.8 },
    segment: L,
  },
  build: (variant, lod) => ({ geometry: barrier(variant, lod), material: variant === 2 ? materials('plastique') : materials('signaletique', 'beton') }),
};
