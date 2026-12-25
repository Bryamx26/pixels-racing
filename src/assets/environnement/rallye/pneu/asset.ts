/**
 * Pneus usagés : un pneu couché, une pile de trois, un mur de cinq (deux rangées) cerclé.
 * Bande de roulement sculptée (texture et relief), flancs lisses.
 */
import * as THREE from 'three';
import { assemble, lathe, lerp, rng, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

const RO = 0.33, RI = 0.2, W = 0.22;

/** Pneu couché à plat (axe vertical), dessous à y = 0. */
export function tyre(lod: number): THREE.BufferGeometry {
  const seg = lod === 0 ? 32 : lod === 1 ? 16 : 10;
  // Profil (rayon, hauteur) : talon intérieur, flanc bas, bande, flanc haut ; v = 0..1 le long.
  const prof: [number, number][] = [
    [RI, W * 0.12], [RI + 0.02, 0.0], [RO - 0.05, 0.0], [RO - 0.008, W * 0.12], [RO, W * 0.3], [RO, W * 0.7], [RO - 0.008, W * 0.88], [RO - 0.05, W], [RI + 0.02, W], [RI, W * 0.88],
  ];
  const all = [...prof, prof[0]];
  const g = lathe(lod === 2 ? all.filter((_, i) => i % 2 === 0 || i === all.length - 1) : all, seg, 6);
  // La bande (de 0,3 à 0,7 de la texture) tombe sur la face extérieure.
  const T = g.attributes.uv, P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const r = Math.hypot(P.getX(i), P.getZ(i)), y = P.getY(i);
    const v = r > RO - 0.01 ? lerp(0.3, 0.7, (y - W * 0.3) / (W * 0.4)) : y < W / 2 ? 0.1 : 0.9;
    T.setXY(i, T.getX(i), v);
  }
  g.computeVertexNormals();
  return g;
}

export function tyres(variant: number, lod: number): THREE.BufferGeometry {
  const r = rng(2301 + variant);
  const parts: [THREE.BufferGeometry, number][] = [];
  const place: [number, number, number][] = variant === 0 ? [[0, 0, 0]] : variant === 1 ? [[0, 0, 0], [0.01, 1, 0], [-0.015, 2, 0]] : [[-0.34, 0, 0], [0.34, 0, 0], [-0.34, 1, 0], [0.34, 1, 0], [0, 2, 0]];
  for (const [x, k, z] of place) {
    const g = tyre(lod).rotateY(r() * 6.28).translate(x + (r() - 0.5) * 0.02, k * W, z + (r() - 0.5) * 0.02);
    parts.push([shade(g, (p) => lerp(0.75, 1, Math.min(1, p.y / 0.5)) * (0.9 + r() * 0.0)), 0]);
  }
  if (variant === 2 && lod < 2) {
    // Sangle autour du mur.
    const y = W * 1.5;
    const loop = Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * 6.283;
      return V(Math.cos(a) * (0.34 + RO + 0.006), y, Math.sin(a) * (RO + 0.006));
    });
    parts.push([shade(tube(loop, loop.map(() => 0.012), 4, 1), () => [0.05, 0.08, 0.25]), 1]);
  }
  return assemble(parts);
}

export const pneu: AssetDef = {
  info: {
    id: 'pneu',
    name: 'Pneu',
    category: 'rallye',
    folder: 'rallye/pneu',
    variants: 3,
    variantNames: ['pneu couché', 'pile de trois', 'mur de pneus'],
    radius: 0.45,
    height: 0.5,
    scale: [0.97, 1.03],
    align: 'lean',
    sink: 0.02,
    lods: [30, 100],
    drawDistance: 320,
    shadows: true,
    collision: { radius: 0.4, height: 0.7 },
  },
  build: (variant, lod) => ({ geometry: tyres(variant, lod), material: materials('caoutchouc', 'tissu') }),
};
