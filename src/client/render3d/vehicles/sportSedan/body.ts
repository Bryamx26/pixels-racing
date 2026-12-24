import * as THREE from 'three';
import type { SedanMaterials } from './materials';
import { ARCH_R, AXLE_F, AXLE_R, BODY, HALF, SPEC } from './spec';
import { END_BULGE, archAt, bodySectionRight, curve1d, endLean, loft, planWidth, sideZ, smooth, topAt, topY } from './shape';

/** Densité des surfaces selon le niveau de détail. */
export interface Detail {
  stations: number;
  side: number;
  top: number;
}

export const DETAIL: Record<'high' | 'medium' | 'low', Detail> = {
  high: { stations: 150, side: 26, top: 16 },
  medium: { stations: 70, side: 14, top: 9 },
  low: { stations: 30, side: 7, top: 5 },
};

/** Abscisses des sections : plus serrées aux extrémités et autour des roues. */
function stations(n: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    // Répartition en cosinus : plus de sections près du nez et de la poupe.
    xs.push(-HALF * Math.cos(u * Math.PI));
  }
  return xs;
}

/** Anneau complet (droite puis gauche en miroir) d'une section de caisse. */
function bodyRing(x: number, d: Detail): THREE.Vector3[] {
  const right = bodySectionRight(x, d.side, d.top);
  const arch = archAt(x);
  const pts = right.map(([z, y]) => {
    const yy = Math.max(y, arch && z > 0.42 ? arch : y);
    return new THREE.Vector3(x - endLean(x, yy), yy, z);
  });
  const left = pts.slice(1, -1).reverse().map((v) => new THREE.Vector3(v.x, v.y, -v.z));
  return [...pts, ...left];
}

/** Coque : capot, ailes, portes, bas de caisse, boucliers et coffre en une seule surface lisse. */
export function buildShell(m: SedanMaterials, d: Detail): THREE.Mesh {
  const xs = stations(d.stations);
  const rings = xs.map((x) => bodyRing(x, d));
  // Faces avant et arrière : anneaux qui se resserrent vers l'axe (surface légèrement bombée),
  // plutôt qu'un bouchon plat en éventail, pour que les matériaux suivent la hauteur.
  const close = (ring: THREE.Vector3[], dir: 1 | -1) => {
    const out: THREE.Vector3[][] = [];
    for (const s of [0.9, 0.72, 0.5, 0.26, 0]) {
      out.push(ring.map((v) => new THREE.Vector3(v.x + dir * END_BULGE * (1 - s * s) * smooth((v.y - 0.16) / 0.12), v.y, v.z * s)));
    }
    return out;
  };
  rings.unshift(...close(rings[0], -1).reverse());
  rings.push(...close(rings[rings.length - 1], 1));
  const nj = rings[0].length;
  const g = loft(rings, {
    mat: (i, j) => {
      const a = rings[i][j], b = rings[i + 1][(j + 1) % nj];
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, z = Math.abs((a.z + b.z) / 2);
      if (y < BODY.sill + 0.015 && z < planWidth(x) - 0.1) return 2; // dessous
      if (x > HALF - 0.3 && y < 0.215) return 1; // lame avant noire
      if (x < -HALF + 0.35 && y < 0.36 && z < 0.82) return 1; // diffuseur
      return 0;
    },
  });
  const mesh = new THREE.Mesh(g, [m.paint, m.blackGloss, m.blackMatte]);
  mesh.name = 'Shell';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Hauteur du pavillon : pare-brise incliné, toit, lunette fuyante vers le coffre. */
export const roofAt = curve1d([
  [BODY.wsBase, BODY.cowl + 0.01],
  [0.55, 1.12],
  [0.25, 1.32],
  [BODY.roofFront, 1.44],
  [-0.55, BODY.roof],
  [BODY.roofRear, 1.43],
  [-1.3, 1.3],
  [-1.5, 1.16],
  [BODY.rearGlassBase, topAt(BODY.rearGlassBase) + 0.01],
]);

const ROOF_HALF = 0.63;
/** Montant central (B) et custode (C) : abscisses. */
export const B_PILLAR = -0.36;
export const C_PILLAR: [number, number] = [-1.3, -1.12];
/** Ouverture des vitres latérales (x). */
const DLO: [number, number] = [0.66, -1.38];

/**
 * Habitacle : pare-brise, vitres latérales, custodes, lunette (verre teinté), pavillon peint,
 * montants et encadrements noirs brillants (« shadow line »).
 */
export function buildGreenhouse(m: SedanMaterials, d: Detail): THREE.Mesh {
  const n = Math.round(d.stations * 0.6);
  const ns = Math.max(6, Math.round(d.side * 0.6)), nr = Math.max(5, d.top);
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    xs.push(BODY.rearGlassBase + (BODY.wsBase - BODY.rearGlassBase) * (0.5 - 0.5 * Math.cos(u * Math.PI)));
  }
  const sideS: number[] = [];
  const rings = xs.map((x) => {
    const yb = topAt(x) - 0.004;
    const yr = Math.max(yb, roofAt(x));
    const wb = planWidth(x) - 0.07;
    const wr = Math.min(wb, ROOF_HALF * (0.92 + 0.08 * smooth((x - BODY.roofRear) / 0.4) * smooth((BODY.roofFront + 0.3 - x) / 0.4)));
    const pts: THREE.Vector3[] = [];
    // Côté droit : de la ceinture au bord du toit (rentrée de caisse et léger galbe du verre).
    for (let k = 0; k < ns; k++) {
      const s = k / (ns - 1);
      const z = wb + (wr - wb) * s ** 1.15 + 0.03 * Math.sin(Math.PI * s) * (wb - wr > 0.1 ? 1 : (wb - wr) / 0.1);
      pts.push(new THREE.Vector3(x, yb + (yr - yb) * s, z));
      if (sideS.length < ns) sideS.push(s);
    }
    // Pavillon bombé.
    for (let k = 1; k <= nr; k++) {
      const z = wr * (1 - k / nr);
      pts.push(new THREE.Vector3(x, yr + 0.028 * (1 - (z / wr) ** 2) * smooth((yr - yb) / 0.12), z));
    }
    const left = pts.slice(0, -1).reverse().map((v) => new THREE.Vector3(v.x, v.y, -v.z));
    return [...pts, ...left];
  });
  const nj = rings[0].length;
  const g = loft(rings, {
    open: true,
    mat: (i, j) => {
      const x = (xs[i] + xs[i + 1]) / 2;
      // Position dans l'anneau : 0 = ceinture, 1 = milieu du toit.
      const jj = j < nj / 2 ? j : nj - 2 - j;
      const onSide = jj < ns - 1;
      const sv = onSide ? (sideS[jj] + sideS[jj + 1]) / 2 : 1;
      if (onSide) {
        if (sv < 0.08) return 0; // ceinture peinte
        if (sv < 0.15 || sv > 0.9) return 2; // encadrement noir
        if (x > DLO[0] || x < DLO[1]) return x > DLO[0] ? 2 : 0;
        if (Math.abs(x - B_PILLAR) < 0.06) return 2; // montant B
        if (x > C_PILLAR[0] && x < C_PILLAR[1]) return 2; // séparation de custode
        return 1;
      }
      // Dessus : pare-brise, pavillon peint, lunette.
      if (x > BODY.roofFront + 0.02) return 1;
      if (x < BODY.roofRear - 0.02) return 1;
      return 0;
    },
  });
  const mesh = new THREE.Mesh(g, [m.paint, m.glass, m.blackGloss]);
  mesh.name = 'Greenhouse';
  mesh.castShadow = true;
  return mesh;
}

/** Joint fin qui suit la carrosserie (ligne de porte, de capot, de coffre). */
function seam(points: THREE.Vector3[], r: number, m: THREE.Material): THREE.Mesh {
  const c = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return new THREE.Mesh(new THREE.TubeGeometry(c, Math.max(8, points.length * 3), r, 4, false), m);
}

/** Ligne verticale sur le flanc droit à l'abscisse x, entre deux hauteurs. */
function sideLine(x: number, y0: number, y1: number, side: number, off = 0.0015): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 10; k++) {
    const y = y0 + ((y1 - y0) * k) / 10;
    pts.push(new THREE.Vector3(x - endLean(x, y), y, side * (sideZ(x, y) + off)));
  }
  return pts;
}

/** Portes, capot, coffre : joints de carrosserie, et passages de roues (doublures noires). */
export function buildPanels(m: SedanMaterials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Panels';
  const r = 0.0032;
  for (const side of [-1, 1]) {
    // Portes avant et arrière : bord avant, séparation, bord arrière qui contourne la roue.
    const doorTop = (x: number) => topAt(x) - 0.012;
    g.add(seam(sideLine(1.04, 0.3, doorTop(1.04), side), r, m.seal));
    g.add(seam(sideLine(B_PILLAR + 0.02, 0.27, doorTop(B_PILLAR), side), r, m.seal));
    const rear: THREE.Vector3[] = sideLine(-1.0, doorTop(-1.0), 0.78, side);
    for (let k = 1; k <= 8; k++) {
      // Contourne le haut du passage de roue arrière.
      const a = Math.PI * 0.42 * (1 - k / 8) + Math.PI * 0.08;
      const x = AXLE_R + Math.cos(a) * (ARCH_R + 0.05), y = SPEC.wheelRadius + Math.sin(a) * (ARCH_R + 0.05);
      if (y < 0.27) break;
      rear.push(new THREE.Vector3(x, y, side * (sideZ(x, y) + 0.0015)));
    }
    g.add(seam(rear, r, m.seal));
    // Bas des portes.
    const bottom: THREE.Vector3[] = [];
    for (let x = 1.04; x >= -0.95; x -= 0.1) bottom.push(new THREE.Vector3(x, 0.27, side * (sideZ(x, 0.27) + 0.0015)));
    g.add(seam(bottom, r, m.seal));
    // Capot : joint le long des ailes.
    const hood: THREE.Vector3[] = [];
    for (let x = BODY.wsBase + 0.02; x <= HALF - 0.1; x += 0.08) {
      const z = 0.7 * (1 - 0.18 * smooth((x - 1.6) / 0.7));
      hood.push(new THREE.Vector3(x - endLean(x, topY(x, z)), topY(x, z) + 0.002, side * z));
    }
    g.add(seam(hood, r, m.seal));
    // Coffre : joints latéraux.
    const deck: THREE.Vector3[] = [];
    for (let x = -1.72; x >= -HALF + 0.12; x -= 0.08) deck.push(new THREE.Vector3(x - endLean(x, topY(x, 0.7)), topY(x, 0.7) + 0.002, side * 0.7));
    g.add(seam(deck, r, m.seal));
  }
  // Coffre : joint transversal au pied de la lunette.
  const across: THREE.Vector3[] = [];
  for (let z = -0.7; z <= 0.701; z += 0.1) across.push(new THREE.Vector3(-1.72, topY(-1.72, z) + 0.002, z));
  g.add(seam(across, r, m.seal));

  // Passages de roues : doublure noire et cloison intérieure (on ne voit pas à travers).
  const liner = new THREE.CylinderGeometry(ARCH_R + 0.004, ARCH_R + 0.004, 0.42, 28, 1, true, Math.PI * 0.5, Math.PI * 1.05);
  liner.rotateX(Math.PI / 2);
  const wall = new THREE.CircleGeometry(ARCH_R + 0.01, 28, 0, Math.PI);
  for (const ax of [AXLE_F, AXLE_R]) {
    for (const side of [-1, 1]) {
      const l = new THREE.Mesh(liner, m.cavity);
      l.position.set(ax, SPEC.wheelRadius, side * (BODY.halfWidth - 0.21));
      g.add(l);
      const w = new THREE.Mesh(wall, m.cavity);
      w.position.set(ax, SPEC.wheelRadius, side * (BODY.halfWidth - 0.42));
      g.add(w);
    }
  }
  return g;
}
