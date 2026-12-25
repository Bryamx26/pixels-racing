/**
 * Bottes de paille : petite botte carrée (protection des cordes), grosse botte carrée, botte
 * ronde couchée (les protections de virage des spéciales). Surface bourrue, ficelles.
 */
import * as THREE from 'three';
import { assemble, fbm3, lathe, lerp, shade, tube, V } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

/** Pavé arrondi et bourru, posé au sol, centré. */
function bale(w: number, h: number, d: number, seg: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const P = g.attributes.position, p = V();
  const rr = Math.min(w, h, d) * 0.12;
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    // Arêtes arrondies : on rapproche les sommets des coins vers une boîte réduite.
    const inner = V(Math.max(-w / 2 + rr, Math.min(w / 2 - rr, p.x)), Math.max(-h / 2 + rr, Math.min(h / 2 - rr, p.y)), Math.max(-d / 2 + rr, Math.min(d / 2 - rr, p.z)));
    const dir = p.clone().sub(inner);
    if (dir.lengthSq() > 1e-9) p.copy(inner.add(dir.normalize().multiplyScalar(rr)));
    p.multiplyScalar(1 + fbm3(p.x * 6, p.y * 6, p.z * 6, 2, seed) * 0.05);
    P.setXYZ(i, p.x, p.y + h / 2, p.z);
  }
  g.computeVertexNormals();
  const T = g.attributes.uv, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    const nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i));
    const [u, v] = nx > 0.6 ? [p.z, p.y] : ny > 0.6 ? [p.x, p.z] : [p.x, p.y];
    T.setXY(i, u / 0.9, v / 0.9);
  }
  return g;
}

const TWINE: [number, number, number] = [0.55, 0.25, 0.05];

export function hayBale(variant: number, lod: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const age = (g: THREE.BufferGeometry, k = 1) => shade(g, (p, n) => {
    const v = lerp(0.72, 1, Math.min(1, p.y / 0.4)) * (0.92 + n.y * 0.08) * k;
    return [v, v * 0.97, v * 0.9];
  });
  if (variant === 2) {
    // Botte ronde : rouleau couché selon x, spirale sur les flancs.
    const R = 0.75, W = 1.2, seg = lod === 0 ? 28 : lod === 1 ? 14 : 8;
    const prof: [number, number][] = [[0.001, -W / 2], [R * 0.92, -W / 2], [R, -W / 2 + 0.08], [R, W / 2 - 0.08], [R * 0.92, W / 2], [0.001, W / 2]];
    const g = lathe(prof, seg, 4);
    const T = g.attributes.uv, P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i), x = P.getX(i), z = P.getZ(i);
      T.setXY(i, Math.abs(y) > W / 2 - 0.05 ? x / 0.6 : T.getX(i), Math.abs(y) > W / 2 - 0.05 ? z / 0.6 : (y + W / 2) / 0.9);
    }
    g.rotateZ(Math.PI / 2).translate(0, R * 0.96, 0);
    parts.push([age(g), 0]);
    if (lod === 0) for (const x of [-0.35, 0, 0.35]) parts.push([shade(tube(Array.from({ length: 25 }, (_, k) => V(x, R * 0.96 + Math.cos((k / 24) * 6.283) * (R + 0.004), Math.sin((k / 24) * 6.283) * (R + 0.004))), new Array(25).fill(0.006), 3, 1), () => TWINE), 1]);
    return assemble(parts);
  }
  const [w, h, d] = variant === 0 ? [0.95, 0.38, 0.47] : [2.3, 0.9, 1.2];
  parts.push([age(bale(w, h, d, lod === 0 ? 6 : lod === 1 ? 3 : 1, variant + 3)), 0]);
  if (lod < 2) {
    const n = variant === 0 ? 2 : 4;
    for (let k = 0; k < n; k++) {
      const x = lerp(-w / 2, w / 2, (k + 0.5) / n) * 0.8;
      const loop = [V(x, -0.002, d / 2 + 0.004), V(x, h + 0.004, d / 2 + 0.004), V(x, h + 0.004, -d / 2 - 0.004), V(x, -0.002, -d / 2 - 0.004)];
      for (let s = 0; s < 3; s++) parts.push([shade(tube([loop[s], loop[s + 1]], [0.008, 0.008], 3, 1), () => TWINE), 1]);
    }
  }
  return assemble(parts);
}

export const botteDePaille: AssetDef = {
  info: {
    id: 'botte_de_paille',
    name: 'Botte de paille',
    category: 'rallye',
    folder: 'rallye/botte_de_paille',
    variants: 3,
    variantNames: ['petite botte', 'grosse botte carrée', 'botte ronde'],
    radius: 0.8,
    height: 0.9,
    scale: [0.95, 1.05],
    align: 'lean',
    sink: 0.04,
    lods: [35, 120],
    drawDistance: 450,
    shadows: true,
    collision: { radius: 0.77, height: 1.3 },
  },
  build: (variant, lod) => ({ geometry: hayBale(variant, lod), material: materials('paille', 'tissu') }),
};
