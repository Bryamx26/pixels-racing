/**
 * Eau : flaques de bord de route et flaque d'ornière allongée (la mare, plus grande, est un asset à
 * part : terrain/mare, même forme et même matériau). Un disque irrégulier posé
 * à plat (l'eau reste horizontale, même sur un sol en pente : seuls les endroits presque plats
 * sont retenus). Tout le reste est dans le matériau « eau » (kit/materials.ts) : fond vu à
 * travers l'eau et décalé par la réfraction, absorption selon la profondeur, caustiques du soleil
 * sur le fond, rides du vent, reflets du ciel et du décor (Fresnel), bord fondu dans le sol.
 *
 * La profondeur relative de chaque sommet (0 au bord, 1 au plus creux) est rangée dans aCover.x.
 */
import * as THREE from 'three';
import { assemble, range, rng } from '../../kit/geometry';
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';

/** Demi-axes (m), irrégularité du contour, anneaux et secteurs aux trois niveaux de détail. */
const SHAPES = [
  { a: 0.95, b: 0.7, wobble: 0.22, seed: 11 },
  { a: 1.5, b: 0.42, wobble: 0.12, seed: 23 },
  { a: 3.2, b: 2.3, wobble: 0.28, seed: 37 },
];
const DETAIL = [
  [5, 28],
  [3, 16],
  [2, 10],
];

export function pool(variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[variant % SHAPES.length];
  const [rings, sectors] = DETAIL[Math.min(lod, DETAIL.length - 1)];
  const r = rng(S.seed);
  // Contour : quelques harmoniques tirées une fois (même forme à tous les niveaux de détail).
  const harm = Array.from({ length: 4 }, (_, k) => ({ amp: range(r, 0.3, 1) * S.wobble / (k + 1), ph: r() * 6.283, f: k + 2 }));
  const edge = (t: number) => 1 + harm.reduce((s, h) => s + h.amp * Math.sin(h.f * t + h.ph), 0);
  const pos: number[] = [0, 0, 0], cover: number[] = [1, 0, 0, 0], idx: number[] = [];
  for (let k = 1; k <= rings; k++) {
    const t = k / rings;
    for (let j = 0; j < sectors; j++) {
      const a = (j / sectors) * Math.PI * 2, e = edge(a) * t;
      pos.push(Math.cos(a) * S.a * e, 0, Math.sin(a) * S.b * e);
      cover.push(1 - t * t, 0, 0, 0);
    }
  }
  for (let j = 0; j < sectors; j++) idx.push(0, 1 + ((j + 1) % sectors), 1 + j);
  for (let k = 1; k < rings; k++)
    for (let j = 0; j < sectors; j++) {
      const a = 1 + (k - 1) * sectors + j, b = 1 + (k - 1) * sectors + ((j + 1) % sectors);
      const c = a + sectors, d = b + sectors;
      idx.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aCover', new THREE.Float32BufferAttribute(cover, 4));
  g.setIndex(idx);
  return assemble([[g, 0]]);
}

export const eau: AssetDef = {
  info: {
    id: 'eau',
    name: 'Eau',
    category: 'terrain',
    folder: 'terrain/eau',
    variants: 2,
    variantNames: ['flaque', "flaque d'ornière"],
    radius: 1.1,
    height: 0.05,
    scale: [0.75, 1.3],
    align: 'vertical',
    // Posée 3 cm au-dessus du sol moyen : le bord, transparent, se fond dans la terre ; du côté
    // haut de la pente, le sol recouvre l'eau (une rive naturelle).
    sink: -0.03,
    maxSlope: 0.06,
    level: true,
    lods: [35, 90],
    drawDistance: 220,
    shadows: false,
  },
  build: (variant, lod) => ({ geometry: pool(variant, lod), material: materials('eau') }),
};
