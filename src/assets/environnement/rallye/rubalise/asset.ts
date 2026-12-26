/**
 * Rubalise : ruban de balisage rouge et blanc tendu entre des piquets, devant le public et le long
 * des zones dangereuses (extérieur des virages serrés, réceptions de sauts). Le ruban flotte au
 * vent (aCover.w = part qui bouge, lue par le matériau « drapeau »).
 *
 * Objet en ligne : un élément = 4 m de ruban et un piquet, posé bout à bout le long de x.
 * Variantes : deux rangs de ruban, un rang, ruban sur piquets métalliques (zone interdite).
 */
import * as THREE from 'three';
import { assemble, lerp, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv } from '../../kit/textures';
import type { AssetDef } from '../../types';

const L = 4;

/** Ruban : bande verticale qui pend entre deux points, de largeur 7 cm. */
function ribbon(y: number, sag: number, n: number, phase: number): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = signUv(SIGN.tape);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], cov: number[] = [];
  const w = 0.07;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = -L / 2 + t * L, d = Math.sin(t * Math.PI);
    const yy = y - d * sag, z = Math.sin(t * 7 + phase) * 0.015 * d;
    pos.push(x, yy + w / 2, z, x, yy - w / 2, z);
    const u = lerp(u0, u1, (t * 3) % 1);
    uv.push(u, v1, u, v0);
    // Le milieu du ruban flotte, les attaches restent fixes.
    cov.push(0, 0, 0, d, 0, 0, 0, d);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCover', new THREE.Float32BufferAttribute(cov, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function tapeLine(variant: number, lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const metal = variant === 2;
  const H = metal ? 1.1 : 1.05;
  const post = metal ? [0.016, 0.014] : [0.028, 0.022];
  parts.push([shade(tube([V(-L / 2, -0.15, 0), V(-L / 2, H, 0)], post, lod === 0 ? 6 : 3, 1), () => (metal ? [0.55, 0.56, 0.58] : [0.55, 0.42, 0.28])), 1]);
  const n = lod === 0 ? 12 : lod === 1 ? 6 : 2;
  const rows = variant === 1 ? [0.95] : [0.98, 0.55];
  rows.forEach((y, k) => parts.push([ribbon(y, 0.08 + k * 0.02, n, k * 1.7), 0]));
  return assemble(parts);
}

export const rubalise: AssetDef = {
  info: {
    id: 'rubalise',
    name: 'Rubalise',
    category: 'rallye',
    folder: 'rallye/rubalise',
    variants: 3,
    variantNames: ['deux rangs', 'un rang', 'zone interdite (piquets métalliques)'],
    radius: 0.3,
    height: 1.1,
    scale: [1, 1],
    align: 'vertical',
    sink: 0.02,
    lods: [35, 110],
    drawDistance: 320,
    shadows: false,
    segment: L,
  },
  build: (variant, lod) => ({ geometry: tapeLine(variant, lod), material: materials('drapeau', 'metal') }),
};
