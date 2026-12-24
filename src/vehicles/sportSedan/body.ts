import * as THREE from 'three';
import type { SedanMaterials } from './materials';
import { ARCH_R, AXLE_F, AXLE_R, SPEC } from './spec';
import {
  DETAIL, FLANK, TOP, WINDOW, flankTop, frame, inset, inside, onSide, patch, path, rib, ribStations, ribbon, rounded, sectionAt, 
  type P2, Sheet, onRear,
} from './shape';

export type Quality = 'high' | 'medium' | 'low';

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => {
  const o = new THREE.Mesh(g, m);
  o.name = name;
  return o;
};
export { mesh };

// ---------- Contours des vitres (relevés sur la vue de profil) ----------

/** Vitrage latéral, encadrement noir compris, en (x, y). */
export const DLO: P2[] = rounded(
  ([
    [0.8, 0.974], [0.3, 1.0], [-0.236, 1.026], [-0.75, 1.044], [-1.18, 1.062], [-1.31, 1.11], [-1.35, 1.19], [-1.3, 1.255], [-1.12, 1.33],
    [-0.87, 1.385], [-0.49, 1.41], [-0.236, 1.402], [0.048, 1.372], [0.27, 1.305], [0.49, 1.19], [0.66, 1.075],
  ] as P2[]).map(([x, y]) => [x, Math.min(y, sectionAt(x).ye - 0.026)] as P2),
  0.05,
);

/** Pare-brise et lunette, en (x, z), sur toute la largeur. */
function screen(xs: number[], edge: (x: number) => number, base: (z: number) => number): P2[] {
  const right = xs.map((x) => [x, edge(x)] as P2);
  const zb = right[0][1];
  const pts: P2[] = [];
  for (let k = -5; k <= 5; k++) pts.push([base((zb * k) / 6), (zb * k) / 6]);
  return rounded([...pts, ...right, ...right.map(([x, z]) => [x, -z] as P2).reverse()], 0.03, 0.03);
}
const railZ = (x: number, d: number) => sectionAt(x).ze - d;
export const WINDSHIELD = screen([0.8, 0.65, 0.5, 0.35, 0.2, 0.05], (x) => railZ(x, 0.022), (z) => 0.97 - 0.17 * (z / 0.72) ** 2);
export const BACKLIGHT = screen([-1.72, -1.6, -1.45, -1.3, -1.15, -1.04], (x) => railZ(x, 0.05), (z) => -1.83 + 0.11 * (z / 0.72) ** 2);
const ROOF: P2[] = (() => {
  const xs = [0.05, -0.2, -0.45, -0.7, -0.9, -1.04];
  const r = xs.map((x) => [x, railZ(x, 0.05)] as P2);
  return [...r, ...r.map(([x, z]) => [x, -z] as P2).reverse()];
})();

/** Coque : une seule surface lisse, percée au droit des vitres et des ouvertures `holes` (s, y). */
export function buildShell(m: SedanMaterials, q: Quality, holes: P2[][]): THREE.Group {
  const d = DETAIL[q];
  const ss = ribStations(d.ribs);
  const ribs = ss.map((s) => rib(s, d));
  const nj = ribs[0].length, ni = ribs.length;
  const pos: number[] = [];
  for (const r of ribs) for (const p of r) pos.push(p.x, p.y, p.z);
  const cut = q === 'high';
  // Au bord des ouvertures, les mailles sont recoupées en petits carreaux : le bord suit le
  // contour de près et reste caché sous les encadrements.
  const extra: { p: THREE.Vector3; at: number; u: number; v: number }[] = [];
  const SUB = 6;
  const dlo = inset(DLO, 0.02), ws = inset(WINDSHIELD, 0.02), bl = inset(BACKLIGHT, 0.02);
  const jTop = d.side + 1;
  const idx: number[] = [], late: number[] = [], edge: number[] = [];
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < nj - 1; j++) {
      const a = i * nj + j, b = a + 1, c = a + nj, e = c + 1;
      if (cut) {
        const A = ribs[i][j], B = ribs[i][j + 1], C = ribs[i + 1][j], E = ribs[i + 1][j + 1];
        const at = (u: number, v: number) => A.clone().lerp(C, u).lerp(B.clone().lerp(E, u), v);
        const open = (u: number, v: number) => {
          const p = at(u, v);
          if (j < jTop) return holes.some((h) => inside(h, ss[i] + (ss[i + 1] - ss[i]) * u, p.y));
          return inside(ws, p.x, p.z) || inside(bl, p.x, p.z) || (j < jTop + d.win + 5 && inside(dlo, p.x, p.y));
        };
        const probe = [open(0, 0), open(1, 0), open(0, 1), open(1, 1), open(0.5, 0.5), open(0.5, 0), open(0.5, 1), open(0, 0.5), open(1, 0.5)];
        if (probe.every(Boolean)) continue;
        if (probe.some(Boolean)) {
          const base = ni * nj + extra.length;
          for (let u = 0; u <= SUB; u++) for (let v = 0; v <= SUB; v++) extra.push({ p: at(u / SUB, v / SUB), at: a, u: u / SUB, v: v / SUB });
          for (let u = 0; u < SUB; u++) {
            for (let v = 0; v < SUB; v++) {
              if (open((u + 0.5) / SUB, (v + 0.5) / SUB)) continue;
              const k = base + u * (SUB + 1) + v;
              late.push(k, k + 1, k + SUB + 1, k + 1, k + SUB + 2, k + SUB + 1);
            }
          }
          edge.push(a, b, c, b, e, c);
          continue;
        }
      }
      idx.push(a, b, c, b, e, c);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const o of extra) pos.push(o.p.x, o.p.y, o.p.z);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([...idx, ...edge]);
  g.computeVertexNormals();
  g.setIndex([...idx, ...late]);
  // Les normales sont continues d'une moitié à l'autre.
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const flat = (k: number) => {
    const v = new THREE.Vector3(n.getX(k), n.getY(k), 0).normalize();
    n.setXYZ(k, v.x, v.y, 0);
  };
  for (let i = 0; i < ni; i++) flat(i * nj + nj - 1);
  for (let j = 0; j < nj; j++) flat(j), flat((ni - 1) * nj + j);

  const nv = (k: number) => new THREE.Vector3(n.getX(k), n.getY(k), n.getZ(k));
  extra.forEach((o, k) => {
    const v = nv(o.at).lerp(nv(o.at + nj), o.u).lerp(nv(o.at + 1).lerp(nv(o.at + nj + 1), o.u), o.v).normalize();
    n.setXYZ(ni * nj + k, v.x, v.y, v.z);
  });

  const left = g.clone();
  const lp = left.getAttribute('position') as THREE.BufferAttribute, ln = left.getAttribute('normal') as THREE.BufferAttribute;
  for (let k = 0; k < lp.count; k++) lp.setZ(k, -lp.getZ(k)), ln.setZ(k, -ln.getZ(k));
  const li = left.getIndex()!;
  for (let k = 0; k < li.count; k += 3) {
    const t = li.getX(k + 1);
    li.setX(k + 1, li.getX(k + 2));
    li.setX(k + 2, t);
  }
  const out = new THREE.Group();
  out.name = 'BodyShell';
  for (const [geo, name] of [[g, 'ShellRight'], [left, 'ShellLeft']] as const) {
    const o = mesh(geo, m.paint, name);
    o.castShadow = o.receiveShadow = true;
    out.add(o);
    if (cut) out.add(mesh(geo, m.lining, `${name}Lining`));
  }
  return out;
}

/** Vitres séparées, encadrements noirs, montant central et pavillon noir. */
export function buildWindows(m: SedanMaterials, q: Quality): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Windows';
  const cell = Math.max(0.04, DETAIL[q].cell), deep = q === 'high';
  const glass = deep ? m.glass : m.glassDark;
  // Le niveau bas a une coque plus grossière : on décolle davantage les pièces posées.
  const lift = q === 'low' ? 0.014 : 0.002, off = deep ? -0.006 : lift;

  const side = new Sheet(), trim = new Sheet();
  const inner = inset(DLO, 0.03);
  if (q === 'low') patch(trim, WINDOW, DLO, lift, 0.08);
  else {
    // Deux vitres et la custode, séparées par le montant B et un fin montant arrière.
    patch(side, WINDOW, inner, off, cell);
    frame(trim, WINDOW, DLO, 0.034, 0.004, deep ? 0.02 : 0);
    const y0 = (x: number) => sectionAt(x).yb + 0.03;
    patch(trim, WINDOW, [[-0.15, y0(-0.15)], [-0.33, y0(-0.33)], [-0.375, 1.395], [-0.21, 1.385]], 0.004, 0.05);
    ribbon(trim, WINDOW, [[-0.925, y0(-0.925)], [-0.93, 1.2], [-0.94, 1.355]], 0.03, 0.004);
  }
  const names = ['WindowsRight', 'WindowsLeft'] as const;
  ([1, -1] as const).forEach((s, k) => {
    if (q !== 'low') g.add(mesh(side.geometry(s), glass, names[k]));
    g.add(mesh(trim.geometry(s), m.blackGloss, `${names[k]}Trim`));
  });
  for (const [o, name] of [[WINDSHIELD, 'Windshield'], [BACKLIGHT, 'RearGlass']] as const) {
    const gl = new Sheet(), fr = new Sheet();
    patch(gl, TOP, inset(o, 0.03), off, cell * 1.5);
    frame(fr, TOP, o, 0.036, lift + 0.001, deep ? 0.015 : 0);
    g.add(mesh(gl.geometry(1), glass, name), mesh(fr.geometry(1), m.blackGloss, `${name}Trim`));
  }
  const roof = new Sheet();
  patch(roof, TOP, ROOF, lift + 0.001, Math.max(0.05, cell * 1.5));
  g.add(mesh(roof.geometry(1), m.roof, 'RoofPanel'));
  return g;
}

/** Joints de portes, de capot et de coffre, passages de roues et dessous de caisse. */
export function buildPanels(m: SedanMaterials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Panels';
  const sh = new Sheet();
  const seam = (pts: P2[], w = 0.0055) => ribbon(sh, FLANK, path(onSide(pts), 28), w, 0.0015);
  const top = (x: number) => flankTop(baseSX(x)) - 0.004;
  seam([[0.915, top(0.915)], [0.935, 0.8], [0.945, 0.65], [0.935, 0.31]]);
  seam([[-0.236, top(-0.236)], [-0.18, 0.85], [-0.158, 0.7], [-0.165, 0.31]]);
  seam([[-1.25, top(-1.25)], [-1.235, 0.92], [-1.14, 0.77], [-1.0, 0.63], [-0.945, 0.5], [-0.94, 0.4]]);
  seam([[0.935, 0.31], [0.3, 0.305], [-0.4, 0.305], [-0.93, 0.31]], 0.004);
  // Bouclier arrière : du passage de roue au feu.
  seam([[-1.68, 0.7], [-1.9, 0.735], [-2.16, 0.79]], 0.004);
  // Coffre (à travers les feux) et sa ligne basse.
  const trunk = onRear([[0.62, 1.02], [0.625, 0.8], [0.6, 0.69], [0.56, 0.672]]);
  ribbon(sh, FLANK, path(trunk, 20), 0.006, 0.006);
  ribbon(sh, FLANK, path(onRear([[0.56, 0.672], [0.3, 0.668], [0, 0.667]]), 20), 0.006, 0.0015);
  // Capot : le long des ailes.
  ribbon(sh, TOP, path([[0.96, 0.795], [1.5, 0.79], [1.9, 0.755], [2.08, 0.7]], 30), 0.005, 0.0015);
  // Coffre : bords du couvercle.
  ribbon(sh, TOP, path([[-1.88, 0.7], [-2.1, 0.69], [-2.3, 0.62]], 16), 0.005, 0.0015);
  g.add(mesh(sh.geometry(), m.seal, 'Seams'));

  // Passages de roues : doublure et cloison noires ; dessous de caisse.
  const liner = new THREE.CylinderGeometry(ARCH_R + 0.004, ARCH_R + 0.004, 0.42, 36, 1, true, Math.PI * 0.5, Math.PI);
  liner.rotateX(Math.PI / 2);
  const wall = new THREE.CircleGeometry(ARCH_R + 0.01, 32, -0.4, Math.PI + 0.8);
  for (const ax of [AXLE_F, AXLE_R]) {
    for (const s of [-1, 1]) {
      const l = mesh(liner, m.cavity);
      l.position.set(ax, SPEC.wheelRadius, s * 0.71);
      const w = mesh(wall, m.cavity);
      w.position.set(ax, SPEC.wheelRadius + 0.02, s * 0.52);
      g.add(l, w);
    }
  }
  const floor = mesh(new THREE.BoxGeometry(2.18, 0.05, 1.74), m.blackMatte, 'Floor');
  floor.position.set((AXLE_F + AXLE_R) / 2, 0.215, 0);
  const mid = mesh(new THREE.BoxGeometry(4.5, 0.05, 1.05), m.blackMatte);
  mid.position.set(-0.05, 0.26, 0);
  g.add(floor, mid);
  return g;
}

function baseSX(x: number): number {
  return onSide([[x, 0]])[0][0];
}
