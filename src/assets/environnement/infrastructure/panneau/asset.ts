/**
 * Panneau routier de danger (triangle à bord rouge) sur poteau galvanisé, avec ses colliers.
 * Variantes : chaussée glissante, virage, descente dangereuse. Dos en tôle grise.
 */
import * as THREE from 'three';
import { assemble, block, lerp, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv, type SignCell } from '../../kit/textures';
import type { AssetDef } from '../../types';

const FACES: SignCell[] = [SIGN.slippery, SIGN.bend, SIGN.descent];

/** Point (fx depuis la gauche, fy depuis le haut, 0..1) d'une case de signalétique → uv. */
function at(cell: SignCell, fx: number, fy: number): [number, number] {
  const [u0, v0, u1, v1] = signUv(cell);
  return [lerp(u0, u1, fx), lerp(v1, v0, fy)];
}

/** Plaque triangulaire : face avant (pictogramme), dos, tranche. */
export function plate(cell: SignCell, side: number, thick: number): THREE.BufferGeometry[] {
  const h = side * 0.866;
  const A = V(0, h, 0), B = V(side / 2, 0, 0), C = V(-side / 2, 0, 0);
  // Le triangle dessiné dans la case (voir signAtlas) : sommet à 10/256 du haut, base à 22/256 du bas.
  const ua = at(cell, 0.5, 10 / 256), ub = at(cell, 1 - 8 / 256, 1 - 22 / 256), uc = at(cell, 8 / 256, 1 - 22 / 256);
  const tri = (p: THREE.Vector3[], uv: [number, number][], z: number, flip: boolean) => {
    const g = new THREE.BufferGeometry();
    const order = flip ? [0, 2, 1] : [0, 1, 2];
    g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((i) => [p[i].x, p[i].y, z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(order.flatMap((i) => uv[i]), 2));
    g.computeVertexNormals();
    return g;
  };
  const back = signUv(SIGN.signBack);
  const front = tri([A, C, B], [ua, uc, ub], thick / 2, false);
  const rear = tri([A, C, B], [[(back[0] + back[2]) / 2, back[3]], [back[0], back[1]], [back[2], back[1]]], -thick / 2, true);
  const rims: THREE.BufferGeometry[] = [];
  for (const [p, q] of [[A, B], [B, C], [C, A]]) {
    const g = new THREE.BufferGeometry();
    const pos = [p.x, p.y, thick / 2, q.x, q.y, thick / 2, p.x, p.y, -thick / 2, q.x, q.y, thick / 2, q.x, q.y, -thick / 2, p.x, p.y, -thick / 2];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    rims.push(g);
  }
  return [front, rear, ...rims];
}

export function roadSign(variant: number, lod: number): THREE.BufferGeometry {
  const side = 0.9, bottom = 1.55;
  const parts: [THREE.BufferGeometry, number][] = [];
  const [front, rear, ...rims] = plate(FACES[variant % FACES.length], side, 0.02);
  for (const g of [front, rear]) parts.push([g.translate(0, bottom, 0.045), 0]);
  if (lod < 2) for (const g of rims) parts.push([shade(g.translate(0, bottom, 0.045), () => 0.75), 1]);
  // Poteau, bouchon, colliers.
  const H = bottom + side * 0.8;
  parts.push([shade(tube([V(0, 0, 0), V(0, H, 0)], [0.03, 0.03], lod === 0 ? 10 : 6, 1, true), () => 0.85), 1]);
  if (lod === 0) for (const y of [bottom + 0.12, bottom + 0.55]) parts.push([shade(block(0.09, 0.05, 0.08, 0, y, 0.01), () => 0.7), 1]);
  return assemble(parts);
}

export const panneau: AssetDef = {
  info: {
    id: 'panneau',
    name: 'Panneau routier',
    category: 'infrastructure',
    folder: 'infrastructure/panneau',
    variants: 3,
    variantNames: ['chaussée glissante', 'virage', 'descente dangereuse'],
    radius: 0.3,
    reach: 0.45,
    height: 2.3,
    scale: [0.95, 1.05],
    align: 'vertical',
    sink: 0.1,
    lods: [40, 140],
    drawDistance: 500,
    shadows: true,
    collision: { radius: 0.1, height: 2.3 },
  },
  build: (variant, lod) => ({ geometry: roadSign(variant, lod), material: materials('signaletique', 'metal') }),
};
