/**
 * Spectateurs : silhouettes humaines complètes (chaussures, jambes, bassin, buste, bras en deux
 * parties, mains, cou, tête et couvre-chef), quatre attitudes et huit tenues. Ils regardent +z
 * (la route, une fois posés). Deux tenues de commissaire (variantes 8 et 9). Aucun visage détaillé : à la distance d'une spéciale, la silhouette
 * et les couleurs suffisent, et le modèle reste léger.
 */
import * as THREE from 'three';
import { assemble, blob, block, lathe, lerp, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

type RGB = [number, number, number];
interface Outfit {
  jacket: RGB;
  trim: RGB;
  legs: RGB;
  shoes: RGB;
  skin: RGB;
  hat: 'cap' | 'beanie' | 'hood' | 'none';
  hatColor: RGB;
}

const C = (hex: number): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const OUTFITS: Outfit[] = [
  { jacket: C(0x1d2433), trim: C(0x8a1c1c), legs: C(0x2c3f63), shoes: C(0x2a2622), skin: C(0xd9a786), hat: 'cap', hatColor: C(0x9b1d20) },
  { jacket: C(0xb3261e), trim: C(0x1b1b1b), legs: C(0x1d1f24), shoes: C(0x3b2f25), skin: C(0x8d5a3b), hat: 'beanie', hatColor: C(0x1c1c1c) },
  { jacket: C(0x2f4a2c), trim: C(0xc9a43a), legs: C(0x4a4436), shoes: C(0x4a3826), skin: C(0xe8c0a0), hat: 'none', hatColor: C(0x000000) },
  { jacket: C(0xf06414), trim: C(0xd8d8d0), legs: C(0x23262d), shoes: C(0x1e1e1e), skin: C(0xc68e6a), hat: 'cap', hatColor: C(0xf06414) },
  { jacket: C(0x23426e), trim: C(0xe6e6e6), legs: C(0x34507a), shoes: C(0xdcdcdc), skin: C(0x5e3a26), hat: 'hood', hatColor: C(0x23426e) },
  { jacket: C(0x6b6b6b), trim: C(0x2b2b2b), legs: C(0x262b33), shoes: C(0x30261c), skin: C(0xf0c9a8), hat: 'beanie', hatColor: C(0xc0392b) },
  { jacket: C(0xd9b21e), trim: C(0x222222), legs: C(0x2e3b55), shoes: C(0x2b2b2b), skin: C(0xb07a55), hat: 'none', hatColor: C(0x000000) },
  { jacket: C(0x14161a), trim: C(0x3d7bd9), legs: C(0x15171b), shoes: C(0x8a8a8a), skin: C(0xdcae8c), hat: 'cap', hatColor: C(0xf2f2f2) },
  // Commissaires de course : combinaison orange à bandes réfléchissantes, casquette blanche.
  { jacket: C(0xf2600c), trim: C(0xdedfd6), legs: C(0xe0560a), shoes: C(0x1e1e1e), skin: C(0xd2a07e), hat: 'cap', hatColor: C(0xf4f4f4) },
  { jacket: C(0xf2600c), trim: C(0xdedfd6), legs: C(0x23262d), shoes: C(0x2a2622), skin: C(0x9a6644), hat: 'beanie', hatColor: C(0xf2600c) },
];

/** Variantes des commissaires (jamais tirées pour le public). */
export const MARSHALS = [8, 9];

type Pose = 'pockets' | 'wave' | 'photo' | 'crossed';
const POSES: Pose[] = ['pockets', 'wave', 'photo', 'crossed'];

const paint = (g: THREE.BufferGeometry, c: RGB, shadeY = true) => shade(g, (p) => {
  const k = shadeY ? lerp(0.78, 1, Math.min(1, p.y / 1.6)) : 1;
  return [c[0] * k, c[1] * k, c[2] * k];
});

export function person(variant: number, lod: number): THREE.BufferGeometry {
  const o = OUTFITS[variant % OUTFITS.length];
  const pose = POSES[variant % POSES.length];
  const rad = lod === 0 ? 8 : lod === 1 ? 5 : 3;
  const parts: [THREE.BufferGeometry, number][] = [];
  const add = (g: THREE.BufferGeometry, c: RGB) => parts.push([paint(g, c), 0]);
  // Jambes (légèrement écartées), chaussures.
  for (const s of [-1, 1]) {
    const foot = V(s * 0.11, 0.08, 0.0), knee = V(s * 0.1, 0.5, 0.015), hip = V(s * 0.09, 0.92, 0);
    add(tube([foot, knee, hip], [0.06, 0.07, 0.095], rad, 1), o.legs);
    if (lod < 2) add(block(0.1, 0.08, 0.27, s * 0.11, 0, 0.04), o.shoes);
  }
  // Bassin et buste (révolution aplatie d'avant en arrière), col.
  const torso = lathe([[0.001, 0.86], [0.165, 0.88], [0.17, 0.98], [0.18, 1.12], [0.2, 1.3], [0.205, 1.4], [0.17, 1.47], [0.07, 1.5], [0.001, 1.51]], rad + 2);
  torso.scale(1, 1, 0.62);
  add(torso, o.jacket);
  if (lod < 2) add(lathe([[0.075, 1.46], [0.07, 1.52], [0.001, 1.53]], rad).scale(1, 1, 0.9), o.trim);
  add(tube([V(0, 1.47, 0), V(0, 1.58, 0.005)], [0.05, 0.048], Math.max(3, rad - 2), 1), o.skin);
  // Tête, couvre-chef.
  const head = blob(lod === 0 ? 2 : lod === 1 ? 1 : 0, (d) => V(d.x * 0.092, d.y * 0.115, d.z * 0.105)).translate(0, 1.66, 0.01);
  add(head, o.skin);
  if (lod < 2 && o.hat !== 'none') {
    if (o.hat === 'cap') {
      add(blob(1, (d) => V(d.x * 0.1, Math.max(0, d.y) * 0.075, d.z * 0.112)).translate(0, 1.7, 0.005), o.hatColor);
      add(block(0.15, 0.012, 0.1, 0, 1.7, 0.1), o.hatColor);
    } else if (o.hat === 'beanie') add(blob(1, (d) => V(d.x * 0.1, Math.max(-0.1, d.y) * 0.11, d.z * 0.11)).translate(0, 1.69, 0.008), o.hatColor);
    else add(blob(1, (d) => V(d.x * 0.115, Math.max(-0.35, d.y) * 0.13, d.z * 0.125)).translate(0, 1.66, -0.015), o.hatColor);
  }
  // Bras : épaule → coude → main, selon l'attitude.
  const arm = (s: -1 | 1): [THREE.Vector3, THREE.Vector3, THREE.Vector3] => {
    const sh = V(s * 0.215, 1.4, 0);
    switch (pose) {
      case 'pockets':
        return [sh, V(s * 0.25, 1.12, 0.02), V(s * 0.17, 0.92, 0.08)];
      case 'wave':
        return s > 0 ? [sh, V(0.36, 1.62, 0.04), V(0.4, 1.92, 0.08)] : [sh, V(-0.24, 1.12, 0), V(-0.22, 0.86, 0.04)];
      case 'photo':
        return [sh, V(s * 0.2, 1.28, 0.24), V(s * 0.06, 1.55, 0.3)];
      default:
        return [sh, V(s * 0.21, 1.15, 0.13), V(-s * 0.12, 1.24, 0.17)];
    }
  };
  for (const s of [-1, 1] as const) {
    const [a, b, c] = arm(s);
    add(tube([a, b], [0.058, 0.05], Math.max(3, rad - 1), 1), o.jacket);
    add(tube([b, c], [0.05, 0.042], Math.max(3, rad - 1), 1), o.jacket);
    if (lod < 2) add(blob(0, (d) => d.multiplyScalar(0.045)).translate(c.x, c.y, c.z), o.skin);
  }
  if (pose === 'photo' && lod < 2) add(block(0.09, 0.15, 0.012, 0, 1.49, 0.31), C(0x111111));
  if (variant >= 8) {
    // Bandes réfléchissantes autour du buste et des jambes.
    for (const y of [1.1, 1.26]) add(lathe([[0.19, y], [0.2, y + 0.05]], rad + 2).scale(1, 1, 0.64), o.trim);
    if (lod < 2) for (const sx of [-1, 1]) add(tube([V(sx * 0.1, 0.3, 0.012), V(sx * 0.1, 0.36, 0.014)], [0.075, 0.075], rad, 1), o.trim);
    // Le second tient un drapeau jaune au bout du bras levé.
    if (variant === 9) {
      add(tube([V(0.4, 1.86, 0.08), V(0.43, 2.42, 0.08)], [0.012, 0.01], 4, 1), C(0x333333));
      add(block(0.5, 0.34, 0.01, 0.68, 2.24, 0.08), C(0xf4c20d));
    }
  }
  return assemble(parts);
}

export const spectateur: AssetDef = {
  info: {
    id: 'spectateur',
    name: 'Spectateur',
    category: 'rallye',
    folder: 'rallye/spectateur',
    variants: 10,
    variantNames: ['mains dans les poches', 'salue', 'photographie', 'bras croisés', 'capuche', 'bonnet', 'veste jaune', 'casquette blanche', 'commissaire', 'commissaire au drapeau'],
    radius: 0.35,
    height: 1.75,
    scale: [0.92, 1.08],
    align: 'vertical',
    sink: 0.02,
    lods: [30, 90],
    drawDistance: 300,
    thin: 0.5,
    shadows: true,
  },
  // « foule » : le tissu, animé (attente, réaction au passage des voitures ; kit/materials.ts).
  build: (variant, lod) => ({ geometry: person(variant, lod), material: materials('foule') }),
};
