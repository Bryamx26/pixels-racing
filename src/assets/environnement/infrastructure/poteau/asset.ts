/**
 * Poteau directionnel en bois : poteau équarri à chapeau pointu, planches en flèche peintes
 * (lieux imaginaires du jeu), dos en bois nu. Variantes : deux flèches, une flèche, vieux
 * poteau penché.
 */
import * as THREE from 'three';
import { assemble, block, lerp, prism, remapUv, shade, splitBy } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv, type SignCell } from '../../kit/textures';
import type { AssetDef } from '../../types';

/** Planche en flèche (pointe vers +x), peinte des deux côtés (lisible de face comme de dos). */
function board(cell: SignCell, len: number, h: number, dir: 1 | -1): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const tip = h * 0.55;
  const shape: [number, number][] = [[0, -h / 2], [len - tip, -h / 2], [len, 0], [len - tip, h / 2], [0, h / 2]];
  const g = prism(shape, 0.035);
  const [face, rest] = splitBy(g, (n) => Math.abs(n.z) > 0.5);
  const [u0, v0, u1, v1] = signUv(cell);
  // Au dos, le texte se lit de l'autre côté : la flèche y pointe vers la gauche.
  const painted = remapUv(face, (p, n) => [n.z > 0 ? lerp(u0, u1, p.x / len) : lerp(u0, u1, 1 - p.x / len + 0.0), lerp(v0, v1, p.y / h + 0.5)]);
  const wood = remapUv(rest, (p) => [p.x + p.y, p.z]);
  if (dir < 0) for (const x of [painted, wood]) x.rotateY(Math.PI);
  return [painted, wood];
}

export function signpost(variant: number, lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const H = 2.3;
  const post = block(0.11, H, 0.11, 0, 0, 0, 0.5);
  parts.push([shade(remapUv(post, (p, n) => (Math.abs(n.y) > 0.5 ? [p.x, p.z] : [p.y * 0.6, p.x + p.z])), (p) => lerp(0.65, 1, Math.min(1, p.y / 0.6))), 1]);
  // Chapeau en pointe.
  const cap = new THREE.ConeGeometry(0.085, 0.12, 4).rotateY(Math.PI / 4).translate(0, H + 0.06, 0);
  parts.push([cap, 1]);
  const boards: [SignCell, number, 1 | -1][] = variant === 1 ? [[SIGN.arrowA, 1.95, 1]] : [[SIGN.arrowA, 1.95, 1], [SIGN.arrowB, 1.62, -1]];
  for (const [cell, y, dir] of boards) {
    const [painted, wood] = board(cell, 1.05, 0.2, dir);
    for (const g of [painted, wood]) g.translate(dir * 0.02, y, dir * 0.075);
    parts.push([painted, 0], [shade(wood, () => 0.9), 1]);
    if (lod === 0) parts.push([shade(block(0.02, 0.02, 0.05, 0, y - 0.005, 0.055), () => 0.4), 1]);
  }
  const geo = assemble(parts);
  // Vieux poteau : penché et un peu tourné.
  if (variant === 2) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.06, 0.25, -0.09)));
  return geo;
}

export const poteau: AssetDef = {
  info: {
    id: 'poteau',
    name: 'Poteau directionnel',
    category: 'infrastructure',
    folder: 'infrastructure/poteau',
    variants: 3,
    variantNames: ['deux flèches', 'une flèche', 'vieux poteau penché'],
    radius: 0.25,
    reach: 1.1,
    height: 2.4,
    scale: [0.95, 1.05],
    align: 'vertical',
    sink: 0.12,
    lods: [35, 120],
    drawDistance: 380,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: signpost(variant, lod), material: materials('signaletique', 'bois') }),
};
