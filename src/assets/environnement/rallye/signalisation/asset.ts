/**
 * Signalisation de course : cône de balisage (bandes réfléchissantes, socle carré), panneau de
 * chevrons sur pieds (sortie de virage), balise de bord de route (borne blanche à catadioptre).
 */
import * as THREE from 'three';
import { assemble, block, lathe, lerp, remapUv, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

export function cone(lod: number): THREE.BufferGeometry {
  const seg = lod === 0 ? 20 : lod === 1 ? 10 : 6;
  const H = 0.7;
  const prof: [number, number][] = [[0.17, 0.04], [0.16, 0.08], [0.03, H - 0.02], [0.001, H]];
  const [u0, v0, u1, v1] = signUv(SIGN.cone);
  // v de la planche : bas du cône en bas de la case (socle noir), bandes blanches au milieu.
  const g = remapUv(lathe(prof, seg), (p) => [lerp(u0, u1, 0.5), lerp(v0, v1, 0.1 + (p.y / H) * 0.9)]);
  const base = block(0.38, 0.04, 0.38);
  return assemble([
    [g, 0],
    [shade(base, () => [0.03, 0.03, 0.03]), 1],
  ]);
}

function chevron(lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const W = 1.6, Hh = 0.4, y0 = 0.55;
  const [u0, v0, u1, v1] = signUv(SIGN.chevron);
  const back = signUv(SIGN.signBack);
  const face = remapUv(block(W, Hh, 0.025, 0, y0, 0), (p, n) => (n.z > 0.5 ? [lerp(u0, u1, p.x / W + 0.5), lerp(v0, v1, (p.y - y0) / Hh)] : [lerp(back[0], back[2], 0.5), lerp(back[1], back[3], 0.5)]));
  parts.push([face, 0]);
  for (const s of [-1, 1]) {
    parts.push([shade(tube([V(s * W * 0.38, 0, -0.02), V(s * W * 0.38, y0 + Hh * 0.9, -0.02)], [0.025, 0.025], lod === 0 ? 8 : 4, 1), () => 0.8), 1]);
    if (lod < 2) parts.push([shade(block(0.05, 0.05, 0.6, s * W * 0.38, 0, -0.02), () => 0.8), 1]);
  }
  return assemble(parts);
}

function delineator(lod: number): THREE.BufferGeometry {
  const seg = lod === 0 ? 10 : 6;
  const g = lathe([[0.06, 0], [0.055, 1.0], [0.035, 1.07], [0.001, 1.08]], seg);
  g.scale(1, 1, 0.75);
  const parts: [THREE.BufferGeometry, number][] = [[shade(g, (p) => (p.y > 0.78 && p.y < 0.95 ? [0.03, 0.03, 0.03] : [0.86, 0.86, 0.84])), 1]];
  if (lod < 2) parts.push([shade(block(0.04, 0.1, 0.01, 0, 0.8, 0.047), () => [1, 0.15, 0.05]), 1]);
  return assemble(parts);
}

export const signalisation: AssetDef = {
  info: {
    id: 'signalisation',
    name: 'Signalisation',
    category: 'rallye',
    folder: 'rallye/signalisation',
    variants: 3,
    variantNames: ['cône de balisage', 'chevrons de virage', 'balise de bord de route'],
    radius: 0.3,
    reach: 0.8,
    height: 0.8,
    scale: [0.97, 1.03],
    align: 'lean',
    sink: 0.01,
    lods: [30, 110],
    drawDistance: 380,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: variant === 0 ? cone(lod) : variant === 1 ? chevron(lod) : delineator(lod), material: materials('signaletique', 'plastique') }),
};
