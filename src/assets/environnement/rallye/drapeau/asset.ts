/**
 * Drapeaux et banderole : trois drapeaux plume (mât courbé, voile qui suit le mât) aux couleurs
 * d'un rallye imaginaire, et une banderole tendue entre deux poteaux. Aucune vraie marque.
 */
import * as THREE from 'three';
import { assemble, block, lerp, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import { SIGN, signUv, type SignCell } from '../../kit/textures';
import type { AssetDef } from '../../types';

const FLAGS: SignCell[] = [SIGN.flagA, SIGN.flagB, SIGN.flagC];

function featherFlag(cell: SignCell, lod: number): [THREE.BufferGeometry, number][] {
  const H = 3.2, n = lod === 0 ? 16 : lod === 1 ? 8 : 4;
  // Mât : droit en bas, courbé en haut vers +x.
  const mast = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, y = 0.25 + t * (H - 0.25);
    return V(Math.pow(Math.max(0, t - 0.55) / 0.45, 2) * 0.42, y, 0);
  });
  const parts: [THREE.BufferGeometry, number][] = [];
  parts.push([shade(tube([V(0, 0, 0), ...mast], [0.018, ...mast.map((_, i) => lerp(0.016, 0.008, i / n))], lod === 0 ? 6 : 3, 1), () => 0.55), 1]);
  parts.push([shade(block(0.5, 0.03, 0.06), () => 0.3), 1], [shade(block(0.06, 0.03, 0.5), () => 0.3), 1]);
  // Voile : bande accrochée au mât, largeur en plume (arrondie en haut), légère ondulation.
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], flap: number[] = [];
  const [u0, v0, u1, v1] = signUv(cell);
  const start = Math.floor(n * 0.12);
  for (let i = start; i <= n; i++) {
    const t = (i - start) / (n - start);
    const w = 0.62 * (t < 0.75 ? 1 : Math.sqrt(Math.max(0, 1 - ((t - 0.75) / 0.25) ** 2)) * 0.9 + 0.1);
    const p = mast[i], q = mast[Math.min(n, i + 1)].clone().sub(mast[Math.max(0, i - 1)]).normalize();
    const side = V(q.y, -q.x, 0).normalize();
    for (const k of [0, 1]) {
      const bulge = k ? Math.sin(t * 3.1) * 0.05 : 0;
      pos.push(p.x + side.x * w * k, p.y + side.y * w * k, bulge);
      uv.push(lerp(u0, u1, k), lerp(v0, v1, t));
      // Part qui flotte au vent (aCover.w) : nulle le long du mât, entière au bord libre.
      flap.push(0, 0, 0, k * (0.6 + 0.4 * t));
    }
    if (i < n) {
      const a = (i - start) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const sail = new THREE.BufferGeometry();
  sail.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sail.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  sail.setAttribute('aCover', new THREE.Float32BufferAttribute(flap, 4));
  sail.setIndex(idx);
  sail.computeVertexNormals();
  parts.push([sail, 0]);
  return parts;
}

function banner(lod: number): [THREE.BufferGeometry, number][] {
  const L = 4, H = 0.8, top = 2.1, n = lod === 0 ? 12 : 4;
  const parts: [THREE.BufferGeometry, number][] = [];
  for (const s of [-1, 1]) parts.push([shade(tube([V(s * L / 2, 0, 0), V(s * L / 2, top + 0.05, 0)], [0.025, 0.025], lod === 0 ? 8 : 4, 1, true), () => 0.6), 1]);
  const [u0, v0, u1, v1] = signUv(SIGN.banner);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], flap: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = -L / 2 + t * L, sag = Math.sin(t * Math.PI) * 0.06, wave = Math.sin(t * 9) * 0.02;
    pos.push(x, top - sag * 0.4, wave, x, top - H - sag, wave);
    uv.push(lerp(u0, u1, t), v1, lerp(u0, u1, t), v0);
    // Banderole tendue : elle ne flotte qu'un peu, surtout au milieu et en bas.
    flap.push(0, 0, 0, Math.sin(t * Math.PI) * 0.15, 0, 0, 0, Math.sin(t * Math.PI) * 0.35);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  cloth.setAttribute('aCover', new THREE.Float32BufferAttribute(flap, 4));
  cloth.setIndex(idx);
  cloth.computeVertexNormals();
  parts.push([cloth, 0]);
  return parts;
}

export const drapeau: AssetDef = {
  info: {
    id: 'drapeau',
    name: 'Drapeau / Banderole',
    category: 'rallye',
    folder: 'rallye/drapeau',
    variants: 4,
    variantNames: ['plume blanche', 'plume bleue', 'plume rouge', 'banderole'],
    radius: 0.4,
    reach: 2,
    height: 3.2,
    scale: [0.95, 1.05],
    align: 'vertical',
    sink: 0.05,
    lods: [45, 150],
    drawDistance: 500,
    shadows: true,
  },
  build: (variant, lod) => ({ geometry: assemble(variant === 3 ? banner(lod) : featherFlag(FLAGS[variant], lod)), material: materials('drapeau', 'metal') }),
};
