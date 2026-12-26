/**
 * Panneaux de contrôle d'une spéciale, sur deux pieds : contrôle horaire (horloge, fond jaune),
 * arrivée (damier), stop (fond rouge) et zone public (vert). Panneau carré de 90 cm à 1,1 m du
 * sol, face en +z (vers la route une fois posé).
 */
import * as THREE from 'three';
import { assemble, block, lerp, remapUv, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv, type SignCell } from '../../kit/textures';
import type { AssetDef } from '../../types';

const FACES: SignCell[] = [SIGN.control, SIGN.finish, SIGN.stop, SIGN.zone];

export function board(variant: number, lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const W = 0.9, y0 = 1.1 + W / 2;
  const [u0, v0, u1, v1] = signUv(FACES[variant % FACES.length]);
  const back = signUv(SIGN.signBack);
  parts.push([remapUv(block(W, W, 0.03, 0, y0, 0), (p, n) => (n.z > 0.5 ? [lerp(u0, u1, p.x / W + 0.5), lerp(v0, v1, (p.y - y0) / W + 0.5)] : [lerp(back[0], back[2], 0.5), lerp(back[1], back[3], 0.5)])), 0]);
  for (const s of [-1, 1]) parts.push([shade(tube([V(s * W * 0.36, -0.1, -0.03), V(s * W * 0.36, y0 + W * 0.4, -0.03)], [0.03, 0.03], lod === 0 ? 8 : 4, 1), () => 0.75), 1]);
  return assemble(parts);
}

export const controle: AssetDef = {
  info: {
    id: 'controle',
    name: 'Panneaux de contrôle',
    category: 'rallye',
    folder: 'rallye/controle',
    variants: 4,
    variantNames: ['contrôle horaire', 'arrivée', 'stop', 'zone public'],
    radius: 0.5,
    reach: 0.5,
    height: 2,
    scale: [1, 1],
    align: 'vertical',
    sink: 0.05,
    lods: [45, 150],
    drawDistance: 500,
    shadows: true,
    collision: { radius: 0.1, height: 2 },
  },
  build: (variant, lod) => ({ geometry: board(variant, lod), material: materials('signaletique', 'metal') }),
};
