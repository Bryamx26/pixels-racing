/**
 * Particules d'ambiance : poussière en suspension (pistes sèches), flocons (neige), pollen et
 * spores (sous-bois). Le modèle ci-dessous est un nuage figé qui sert de référence (couleurs,
 * tailles, densité) ; en jeu, les particules vivent dans le système de particules des roues
 * (render/particles.ts), autour de la caméra : voir ambiance/particules/ambient.ts.
 */
import * as THREE from 'three';
import { assemble, range, rng } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';
import { puffs } from '../brouillard/asset';

/** Réglages des trois ambiances, partagés avec l'émetteur du jeu. */
export const MOTES = [
  { name: 'poussière', color: [0.62, 0.5, 0.36] as [number, number, number], size: [0.04, 0.12], alpha: [0.25, 0.5], fall: 0.05, drift: 0.5 },
  { name: 'neige', color: [0.95, 0.97, 1.0] as [number, number, number], size: [0.025, 0.05], alpha: [0.7, 0.95], fall: 0.9, drift: 0.6 },
  { name: 'pollen', color: [0.95, 0.9, 0.6] as [number, number, number], size: [0.015, 0.03], alpha: [0.5, 0.8], fall: 0.02, drift: 0.25 },
];

export function moteCloud(variant: number, lod: number): THREE.BufferGeometry {
  const M = MOTES[variant % MOTES.length];
  const r = rng(2601 + variant);
  const n = [420, 160, 60][lod];
  const list = Array.from({ length: n }, () => {
    const s = range(r, M.size[0], M.size[1]) * 3;
    const a = r() * 6.283, d = Math.sqrt(r()) * 1.2;
    return { x: Math.cos(a) * d, y: range(r, 0.1, 2.2), z: Math.sin(a) * d, w: s, h: s, a: range(r, M.alpha[0], M.alpha[1]), uv: [0, 0, 1, 1] as [number, number, number, number] };
  });
  const g = assemble([[puffs(list, M.color, 0), 0]]);
  g.boundingBox!.expandByScalar(0.2);
  g.boundingSphere!.radius += 0.2;
  return g;
}

export const particules: AssetDef = {
  info: {
    id: 'particules',
    name: 'Particules (ambiance)',
    category: 'ambiance',
    folder: 'ambiance/particules',
    variants: 3,
    variantNames: MOTES.map((m) => m.name),
    radius: 1.2,
    height: 2.3,
    scale: [1, 1],
    align: 'vertical',
    sink: 0,
    lods: [20, 60],
    drawDistance: 80,
    shadows: false,
  },
  build: (variant, lod) => ({ geometry: moteCloud(variant, lod), material: materials('brume') }),
};
