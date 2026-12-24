import * as THREE from 'three';
import { ARCH_R, AXLE_F, AXLE_R, HALF, SPEC } from './spec';

/**
 * Surface de la carrosserie, relevée sur l'image de référence (vues de profil, de face et
 * d'arrière). La caisse est décrite par son contour vu de dessus, parcouru par l'abscisse
 * curviligne s (0 = milieu du nez, S_MAX = milieu de la poupe), et par des retraits selon la
 * hauteur. Trois repères permettent d'y poser des pièces qui épousent la tôle :
 *   - « flanc »  (s, y) : faces avant et arrière, coins et côtés ;
 *   - « vitre »  (x, y) : côtés de l'habitacle ;
 *   - « dessus » (x, z) : capot, pare-brise, toit, lunette, coffre.
 */

export type P2 = [number, number];

export const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Interpolation 1D lisse (Hermite, tangentes bornées : pas de dépassement). */
export function curve1d(pts: P2[]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    const a = d[i - 1], b = d[i];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let k = 0;
    while (x > p[k + 1][0]) k++;
    const h = p[k + 1][0] - p[k][0];
    const t = (x - p[k][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * h * m[k + 1];
  };
}

// ---------- Contour vu de dessus ----------

const PLAN: P2[] = [
  [HALF, 0], [HALF - 0.008, 0.2], [HALF - 0.03, 0.38], [HALF - 0.075, 0.54], [HALF - 0.15, 0.68], [HALF - 0.26, 0.795],
  [HALF - 0.42, 0.885], [HALF - 0.62, 0.932], [AXLE_F, 0.947], [1.1, 0.942], [0.3, 0.936], [-0.6, 0.94], [AXLE_R, 0.951],
  [-1.85, 0.938], [-2.12, 0.9], [-2.3, 0.83], [-2.405, 0.72], [-2.452, 0.56], [-2.476, 0.34], [-HALF, 0],
];

interface Base { x: number; z: number; nx: number; nz: number }
const N_PLAN = 1600;
const plan: Base[] = [];
let sMax = 0;
{
  const c = new THREE.CatmullRomCurve3(PLAN.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  c.arcLengthDivisions = 1200;
  sMax = c.getLength();
  for (let i = 0; i <= N_PLAN; i++) {
    const p = c.getPointAt(i / N_PLAN), t = c.getTangentAt(i / N_PLAN);
    plan.push({ x: p.x, z: p.z, nx: t.z, nz: -t.x });
  }
  // Aux deux milieux, la normale est exactement dans l'axe.
  Object.assign(plan[0], { nx: 1, nz: 0 });
  Object.assign(plan[N_PLAN], { nx: -1, nz: 0 });
}
export const S_MAX = sMax;

export function baseAt(s: number): Base {
  const u = Math.max(0, Math.min(1, s / S_MAX)) * N_PLAN;
  const i = Math.min(N_PLAN - 1, Math.floor(u)), t = u - i;
  const a = plan[i], b = plan[i + 1];
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: a.nx + (b.nx - a.nx) * t, nz: a.nz + (b.nz - a.nz) * t };
}

/** Abscisse curviligne du point du flanc à l'abscisse x. */
export function sOfX(x: number): number {
  let a = 0, b = N_PLAN;
  while (b - a > 1) {
    const k = (a + b) >> 1;
    if (plan[k].x > x) a = k;
    else b = k;
  }
  const t = (plan[a].x - x) / (plan[a].x - plan[b].x || 1);
  return ((a + Math.max(0, Math.min(1, t))) / N_PLAN) * S_MAX;
}

/** Abscisse curviligne du point de la face avant (dir 1) ou arrière (−1) à la demi-largeur z. */
export function sOfZ(z: number, dir: 1 | -1): number {
  if (z < 0) return dir > 0 ? -sOfZ(-z, dir) : 2 * S_MAX - sOfZ(-z, dir);
  for (let k = 1; k < N_PLAN / 2; k++) {
    const i = dir > 0 ? k : N_PLAN - k, j = dir > 0 ? k - 1 : i + 1;
    if (plan[i].z >= z) return ((j + ((z - plan[j].z) / (plan[i].z - plan[j].z)) * (i - j)) / N_PLAN) * S_MAX;
  }
  return S_MAX / 2;
}

// ---------- Profils (relevés sur la vue de côté) ----------

/** Ligne haute dans l'axe : capot, pare-brise, toit, lunette, coffre. */
export const centerAt = curve1d([
  [2.4, 0.785], [2.34, 0.828], [2.2, 0.886], [1.986, 0.94], [1.666, 0.986], [1.345, 1.016], [0.965, 1.036],
  [0.68, 1.19], [0.3, 1.38], [0.05, 1.452], [-0.236, 1.48], [-0.49, 1.487], [-0.87, 1.462], [-1.09, 1.414],
  [-1.343, 1.32], [-1.597, 1.217], [-1.853, 1.13], [-2.07, 1.104], [-2.256, 1.092], [-2.42, 1.08],
]);

/** Arête haute des flancs : ailes avant, ceinture sous les vitres, ailes arrière. */
export const edgeAt = curve1d([
  [2.4, 0.76], [2.2, 0.808], [2.0, 0.856], [1.67, 0.905], [1.3, 0.935], [0.98, 0.95], [0.79, 0.957],
  [-0.236, 1.008], [-1.23, 1.046], [-1.7, 1.07], [-2.1, 1.062], [-2.42, 1.045],
]);

/** Ligne de caractère qui part de l'ouïe, passe par les poignées et rejoint le feu arrière. */
export const lineAt = curve1d([[1.4, 0.775], [1.31, 0.782], [0.11, 0.857], [-1.0, 0.912], [-2.05, 0.945], [-2.4, 0.95]]);

export const bottomAt = curve1d([[HALF, 0.2], [2.25, 0.175], [1.95, 0.165], [1.2, 0.19], [0, 0.195], [-1.0, 0.195], [-1.7, 0.225], [-2.2, 0.26], [-HALF, 0.275]]);

const frontInset = curve1d([[0.16, 0.09], [0.2, 0.03], [0.25, 0], [0.42, 0], [0.5, 0.008], [0.56, 0.028], [0.66, 0.044], [0.74, 0.068], [0.79, 0.09], [0.86, 0.12]]);
const rearInset = curve1d([[0.24, 0.07], [0.32, 0.02], [0.42, 0], [0.62, 0], [0.665, 0.018], [0.7, 0.062], [0.76, 0.074], [0.88, 0.07], [0.97, 0.05], [1.05, 0.045], [1.1, 0.05]]);

/** Hauteur du bord du passage de roue en x (0 hors des roues). */
export function archAt(x: number): number {
  for (const ax of [AXLE_F, AXLE_R]) {
    const dx = Math.abs(x - ax);
    if (dx < ARCH_R) return SPEC.wheelRadius + Math.sqrt(ARCH_R * ARCH_R - dx * dx);
  }
  return 0;
}

const sideCache = new Map<number, (y: number) => number>();
/** Retrait du flanc selon la hauteur : bas de caisse, pli de porte, ligne de caractère, épaule. */
function sideInset(x: number, y: number): number {
  const key = Math.round(x * 250);
  let f = sideCache.get(key);
  if (!f) {
    const L = lineAt(x), E = edgeAt(x);
    // Le pli s'efface devant l'ouïe ; le pli de porte n'existe qu'entre les roues.
    const k = smooth((1.45 - x) / 0.2);
    const door = smooth((1.35 - x) / 0.25) * smooth((x + 1.1) / 0.25);
    f = curve1d([
      [0.15, 0.09], [0.2, 0.05], [0.26, 0.022], [0.335, 0.012 - 0.008 * door], [0.375, 0.012 - 0.008 * door], [0.42, 0.01 + 0.024 * door],
      [0.54, 0.007 + 0.015 * door], [Math.min(0.68, L - 0.09), 0.004], [L - 0.02, 0], [L + 0.004, 0.002], [L + 0.03, 0.004 + 0.02 * k], [Math.max(L + 0.045, E - 0.02), 0.032], [E + 0.03, 0.05],
    ]);
    sideCache.set(key, f);
  }
  let ins = f(y);
  // Lèvre des passages de roues.
  for (const ax of [AXLE_F, AXLE_R]) {
    const d = Math.hypot(x - ax, y - SPEC.wheelRadius) - ARCH_R;
    if (d < 0.3) ins -= 0.014 * Math.exp(-((d / 0.07) ** 2));
  }
  return ins;
}

const EDGE_R = 0.035;
function insetAt(b: Base, y: number, top: number): number {
  const a = smooth((b.nx * b.nx - 0.05) / 0.8);
  let ins = (1 - a) * sideInset(b.x, y) + a * (b.nx > 0 ? frontInset(y) : rearInset(y));
  const t = (y - (top - EDGE_R)) / EDGE_R;
  if (t > 0) ins += EDGE_R * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, t) ** 2)));
  return ins;
}

const HOOD_X = 0.98, DECK_X = -1.86;
const SHOULDER = 0.05 + EDGE_R;
const LEDGE = 0.03;

/** Demi-largeur de l'arête haute des flancs à l'abscisse x. */
export function shoulderZ(x: number): number {
  const b = baseAt(sOfX(Math.max(-HALF + 0.004, Math.min(HALF - 0.004, x))));
  return Math.max(0.05, b.z - SHOULDER);
}

/** Inclinaison des vitres latérales : rentrée en z pour une hauteur h au-dessus de la ceinture. */
const tumble = (h: number) => 0.36 * h + 0.4 * h * h;

/** Capot et coffre : hauteur en (x, z), nervures comprises. */
function lidY(x: number, z: number): number {
  const C = centerAt(x), E = edgeAt(x), zs = shoulderZ(x), u = Math.min(1, Math.abs(z) / zs);
  let y = C - (C - E) * u ** 2.3;
  if (x > HOOD_X - 0.05) {
    // Deux nervures par côté, qui convergent vers la calandre.
    const k = smooth((x - HOOD_X) / 0.2) * smooth((2.25 - x) / 0.45), az = Math.abs(z), t = (x - 1) / 1.35;
    const z1 = 0.62 - 0.22 * t, z2 = 0.27 - 0.1 * t;
    y += k * (0.017 * smooth((z1 - az) / 0.05 + 0.5) - 0.01 * smooth((z2 - az) / 0.05 + 0.5));
  }
  return y;
}

export interface Section { zs: number; ys: number; zb: number; yb: number; ze: number; ye: number; yc: number }
/** Repères de la section de l'habitacle en x : arête, ceinture, bord du toit, axe. */
export function sectionAt(x: number): Section {
  const zs = shoulderZ(x), ys = edgeAt(x), yc = centerAt(x);
  const zb = zs - LEDGE, yb = ys + 0.008;
  const drop = 0.044 + 0.014 * smooth((x + 0.1) / 0.5) + 0.02 * smooth((-0.9 - x) / 0.4);
  const ye = Math.max(yb, yc - drop);
  return { zs, ys, zb, yb, ze: zb - Math.max(0.04, tumble(ye - yb)), ye, yc };
}

const inCabin = (x: number) => x < HOOD_X && x > DECK_X;

/** Demi-largeur du côté de l'habitacle en (x, y). */
export function windowZ(x: number, y: number): number {
  const c = sectionAt(x);
  return c.zb - tumble(Math.max(0, y - c.yb));
}

/** Hauteur du dessus en (x, z). */
export function topY(x: number, z: number): number {
  const az = Math.abs(z);
  if (!inCabin(x)) return lidY(x, z);
  const c = sectionAt(x);
  if (az <= c.ze) return c.yc - (c.yc - c.ye) * (az / c.ze) ** 2.6;
  if (az >= c.zb) return c.ys + ((c.yb - c.ys) * (c.zs - az)) / LEDGE;
  return c.ye + ((c.yb - c.ye) * (az - c.ze)) / (c.zb - c.ze);
}

const topCache = new Map<number, number>();
/** Hauteur où le flanc rejoint le dessus. */
export function flankTop(s: number): number {
  const key = Math.round(s * 1000);
  let y = topCache.get(key);
  if (y === undefined) {
    const b = baseAt(s);
    y = edgeAt(b.x);
    for (let k = 0; k < 6; k++) {
      const ins = insetAt(b, y, y);
      const x = b.x - b.nx * ins, z = b.z - b.nz * ins;
      y = Math.abs(b.nx) < 0.05 ? edgeAt(x) : lidY(x, z);
    }
    topCache.set(key, y);
  }
  return y;
}

/** Point du flanc en (s, y), décalé de `off` vers l'extérieur. */
export function flankPoint(s: number, y: number, off = 0): THREE.Vector3 {
  // De l'autre côté des deux milieux : moitié gauche, en miroir.
  if (s < 0 || s > S_MAX) {
    const p = flankPoint(s < 0 ? -s : 2 * S_MAX - s, y, off);
    p.z *= -1;
    return p;
  }
  const b = baseAt(s);
  const ins = insetAt(b, y, flankTop(s)) - off;
  return new THREE.Vector3(b.x - b.nx * ins, y, b.z - b.nz * ins);
}

// ---------- Nervures de la coque ----------

export interface Detail { ribs: number; side: number; win: number; roof: number; cell: number }
export const DETAIL: Record<'high' | 'medium' | 'low', Detail> = {
  high: { ribs: 250, side: 44, win: 16, roof: 18, cell: 0.02 },
  medium: { ribs: 130, side: 22, win: 8, roof: 10, cell: 0.04 },
  low: { ribs: 90, side: 14, win: 6, roof: 8, cell: 0.06 },
};

/** Abscisses curvilignes des nervures, resserrées au bord des passages de roues. */
export function ribStations(n: number): number[] {
  const out: number[] = [];
  const cuts = [0, sOfX(AXLE_F + ARCH_R), sOfX(AXLE_F - ARCH_R), sOfX(AXLE_R + ARCH_R), sOfX(AXLE_R - ARCH_R), S_MAX];
  for (let k = 0; k < 5; k++) {
    const a = cuts[k], b = cuts[k + 1], wheel = k === 1 || k === 3;
    const m = Math.max(5, Math.round(((b - a) / S_MAX) * n * (wheel ? 1.7 : 1)));
    for (let i = k ? 1 : 0; i <= m; i++) {
      const u = i / m;
      out.push(a + (b - a) * (wheel ? 0.5 - 0.5 * Math.cos(u * Math.PI) : u));
    }
  }
  return out;
}

/** Nervure en s : points du bas vers le haut du flanc, puis jusqu'à l'axe. */
export function rib(s: number, d: Detail): THREE.Vector3[] {
  const b = baseAt(s), top = flankTop(s);
  const lo = Math.max(bottomAt(b.x), archAt(b.x));
  const pts: THREE.Vector3[] = [flankPoint(s, lo, -0.06)];
  for (let k = 0; k <= d.side; k++) {
    // Un peu plus de points vers l'arête haute, qui est arrondie.
    const u = k / d.side;
    pts.push(flankPoint(s, lo + (top - lo) * (u + 0.12 * u * (1 - u) + 0.1 * u * u * (1 - u)), 0));
  }
  const P = pts[pts.length - 1];
  const end = Math.abs(b.nx);
  const c = sectionAt(P.x);
  const cabin = inCabin(P.x) && end < 0.3;
  const zs: P2[] = [];
  const zTop = cabin ? P.z : c.zs;
  zs.push([c.zb, c.yb]);
  // Vitre, puis arrondi du bord de toit, puis dessus.
  const h = c.ye - c.yb, r = Math.min(0.045, h * 0.3 + 0.004);
  const zA = c.zb - (cabin ? Math.max(0.03 * (1 - Math.min(1, h / 0.08)), tumble(Math.max(0, h - r))) : 0.03), yA = c.ye - (h > r ? r : 0);
  for (let k = 1; k <= d.win; k++) {
    const y = c.yb + ((yA - c.yb) * k) / d.win;
    zs.push([h > 0.08 ? c.zb - tumble(y - c.yb) : c.zb + ((zA - c.zb) * k) / d.win, y]);
  }
  const last = zs[zs.length - 1];
  const zB = Math.max(0.02, c.ze - 0.05);
  const yB = c.yc - (c.yc - c.ye) * (zB / c.ze) ** 2.6;
  for (let k = 1; k <= 5; k++) {
    const t = k / 5, w0 = (1 - t) ** 2, w1 = 2 * t * (1 - t), w2 = t * t;
    zs.push([last[0] * w0 + c.ze * w1 + zB * w2, last[1] * w0 + (c.ye + 0.004) * w1 + yB * w2]);
  }
  for (let k = 1; k <= d.roof; k++) {
    const z = zB * (1 - k / d.roof);
    zs.push([z, c.yc - (c.yc - c.ye) * (z / c.ze) ** 2.6]);
  }
  // Près du nez et de la poupe, les nervures reviennent en biais vers l'axe.
  let cx = P.x;
  const sNose = sOfX(1.8), sTail = S_MAX - sOfX(-1.95);
  if (s < sNose) cx = 2.07 - 0.27 * (s / sNose);
  else if (S_MAX - s < sTail) cx = -2.13 + 0.18 * ((S_MAX - s) / sTail);
  for (const [z, y] of zs) {
    if (cabin) pts.push(new THREE.Vector3(P.x, y, z));
    else {
      const t = 1 - z / zTop;
      const x = P.x + (cx - P.x) * t, zz = P.z * (1 - t);
      pts.push(new THREE.Vector3(x, lidY(x, zz), zz));
    }
  }
  return pts;
}

// ---------- Pièces posées sur la tôle ----------

/** Passage d'un point du dessin (repère de la pièce) à un point 3D, décalé de `off`. */
export type Surf = (u: number, v: number, off: number) => THREE.Vector3;

export const FLANK: Surf = (s, y, off) => flankPoint(s, y, off);
export const WINDOW: Surf = (x, y, off) => new THREE.Vector3(x, y + off * 0.45, windowZ(x, y) + off * 0.9);
export const TOP: Surf = (x, z, off) => {
  const e = 0.01, y = topY(x, z);
  const n = new THREE.Vector3(-(topY(x + e, z) - topY(x - e, z)) / (2 * e), 1, -(topY(x, z + e) - topY(x, z - e)) / (2 * e)).normalize();
  return new THREE.Vector3(x, y, z).addScaledVector(n, off);
};

/** Polygone aux coins arrondis, échantillonné finement. */
export function rounded(pts: P2[], r: number, step = 0.02): P2[] {
  const n = pts.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], p = pts[i], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(r, la * 0.48), rb = Math.min(r, lb * 0.48);
    const A: P2 = [p[0] + ((a[0] - p[0]) * ra) / la, p[1] + ((a[1] - p[1]) * ra) / la];
    const B: P2 = [p[0] + ((b[0] - p[0]) * rb) / lb, p[1] + ((b[1] - p[1]) * rb) / lb];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      out.push([A[0] * (1 - t) ** 2 + 2 * p[0] * t * (1 - t) + B[0] * t * t, A[1] * (1 - t) ** 2 + 2 * p[1] * t * (1 - t) + B[1] * t * t]);
    }
    const rest = lb - rb - Math.min(r, lb * 0.48), m = Math.floor(rest / step);
    for (let k = 1; k <= m; k++) {
      const t = (rb + (rest * k) / (m + 1)) / lb;
      out.push([p[0] + (b[0] - p[0]) * t, p[1] + (b[1] - p[1]) * t]);
    }
  }
  return out;
}

/** Contour rentré de d vers l'intérieur. */
export function inset(pts: P2[], d: number): P2[] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  const g = area > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const a = pts[(i + n - 2) % n], b = pts[(i + 2) % n];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    return [p[0] - (ty / l) * d * g, p[1] + (tx / l) * d * g];
  });
}

export function inside(pts: P2[], u: number, v: number): boolean {
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) r = !r;
  }
  return r;
}

/** Géométrie en construction : triangles, normales calculées, copie en miroir (côté gauche). */
export class Sheet {
  pos: number[] = [];
  nor: number[] = [];
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, na: THREE.Vector3, nb = na, nc = na): void {
    // Oriente la face du côté de sa normale.
    const f = b.clone().sub(a).cross(c.clone().sub(a));
    if (f.dot(na) < 0) [b, c, nb, nc] = [c, b, nc, nb];
    for (const p of [a, b, c]) this.pos.push(p.x, p.y, p.z);
    for (const n of [na, nb, nc]) this.nor.push(n.x, n.y, n.z);
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3): void {
    this.tri(a, b, c, n);
    this.tri(a, c, d, n);
  }
  geometry(side: 1 | -1 | 0 = 0): THREE.BufferGeometry {
    const P: number[] = [], N: number[] = [];
    if (side >= 0) {
      P.push(...this.pos);
      N.push(...this.nor);
    }
    if (side <= 0) {
      for (let i = 0; i < this.pos.length; i += 9) {
        for (const k of [0, 6, 3]) {
          P.push(this.pos[i + k], this.pos[i + k + 1], -this.pos[i + k + 2]);
          N.push(this.nor[i + k], this.nor[i + k + 1], -this.nor[i + k + 2]);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    return g;
  }
}

/** Normale sortante de la surface en (u, v). */
export function normalAt(map: Surf, u: number, v: number): THREE.Vector3 {
  const e = 0.006;
  const du = map(u + e, v, 0).sub(map(u - e, v, 0)), dv = map(u, v + e, 0).sub(map(u, v - e, 0));
  const n = du.cross(dv).normalize();
  const out = map(u, v, 0.05).sub(map(u, v, 0));
  return n.dot(out) < 0 ? n.negate() : n;
}

/** Peau posée sur la tôle : le contour est exact, l'intérieur est maillé finement. */
export function patch(sh: Sheet, map: Surf, outline: P2[], off: number, cell: number): void {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [u, v] of outline) (u0 = Math.min(u0, u)), (u1 = Math.max(u1, u)), (v0 = Math.min(v0, v)), (v1 = Math.max(v1, v));
  const clip = (poly: P2[], axis: 0 | 1, lim: number, keepAbove: boolean): P2[] => {
    const out: P2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = keepAbove ? a[axis] >= lim : a[axis] <= lim, ib = keepAbove ? b[axis] >= lim : b[axis] <= lim;
      if (ia) out.push(a);
      if (ia !== ib) {
        const t = (lim - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };
  const cache = new Map<string, [THREE.Vector3, THREE.Vector3]>();
  const at = (p: P2) => {
    const k = `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
    let r = cache.get(k);
    if (!r) cache.set(k, (r = [map(p[0], p[1], off), normalAt(map, p[0], p[1])]));
    return r;
  };
  const nu = Math.ceil((u1 - u0) / cell), nv = Math.ceil((v1 - v0) / cell);
  for (let i = 0; i < nu; i++) {
    const a = u0 + ((u1 - u0) * i) / nu, b = u0 + ((u1 - u0) * (i + 1)) / nu;
    const col = clip(clip(outline, 0, a, true), 0, b, false);
    if (col.length < 3) continue;
    for (let j = 0; j < nv; j++) {
      const c = v0 + ((v1 - v0) * j) / nv, d = v0 + ((v1 - v0) * (j + 1)) / nv;
      const poly = clip(clip(col, 1, c, true), 1, d, false);
      if (poly.length < 3) continue;
      const v2 = poly.map(([x, y]) => new THREE.Vector2(x, y));
      for (const [p, q, r] of THREE.ShapeUtils.triangulateShape(v2, [])) {
        const A = at(poly[p]), B = at(poly[q]), C = at(poly[r]);
        sh.tri(A[0], B[0], C[0], A[1], B[1], C[1]);
      }
    }
  }
}

/** Cadre en relief autour d'une ouverture : jonc de largeur w et hauteur h, puis paroi de profondeur depth. */
export function frame(sh: Sheet, map: Surf, outline: P2[], w: number, h: number, depth: number, walls: Sheet | null = null): P2[] {
  const inn = inset(outline, w), n = outline.length;
  const row = (i: number) => {
    const o = outline[i], q = inn[i];
    const N = normalAt(map, (o[0] + q[0]) / 2, (o[1] + q[1]) / 2);
    const po = map(o[0], o[1], 0), pq = map(q[0], q[1], 0);
    const dir = po.clone().sub(pq).normalize();
    return { o0: map(o[0], o[1], -0.004), o1: map(o[0], o[1], h), i1: map(q[0], q[1], h), i0: map(q[0], q[1], -depth), N, dir };
  };
  const rows = outline.map((_, i) => row(i));
  for (let i = 0; i < n; i++) {
    const a = rows[i], b = rows[(i + 1) % n];
    sh.tri(a.o1, b.o1, b.i1, a.N, b.N, b.N);
    sh.tri(a.o1, b.i1, a.i1, a.N, b.N, a.N);
    sh.quad(a.o0, b.o0, b.o1, a.o1, a.dir);
    if (depth > 0) (walls ?? sh).quad(a.i1, b.i1, b.i0, a.i0, a.dir.clone().negate());
  }
  return inn;
}

/** Ruban le long d'une ligne : joint, LED, lame ; `thick` lui donne des flancs. */
export function ribbon(sh: Sheet, map: Surf, line: P2[], width: number, off: number, thick = 0, closed = false): void {
  const n = line.length;
  const pt = line.map((p, i) => {
    const a = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    const nx = ((-ty / l) * width) / 2, ny = ((tx / l) * width) / 2;
    const N = normalAt(map, p[0], p[1]);
    const L = map(p[0] + nx, p[1] + ny, off), R = map(p[0] - nx, p[1] - ny, off);
    return { L, R, L0: map(p[0] + nx, p[1] + ny, off - thick), R0: map(p[0] - nx, p[1] - ny, off - thick), N, D: L.clone().sub(R).normalize() };
  });
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pt[i], b = pt[(i + 1) % n];
    sh.tri(a.L, b.L, b.R, a.N, b.N, b.N);
    sh.tri(a.L, b.R, a.R, a.N, b.N, a.N);
    if (thick) {
      sh.quad(a.L, b.L, b.L0, a.L0, a.D);
      sh.quad(a.R, b.R, b.R0, a.R0, a.D.clone().negate());
    }
  }
}

/** Ligne brisée adoucie et échantillonnée. */
export function path(pts: P2[], n = 24): P2[] {
  const c = new THREE.CatmullRomCurve3(pts.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'centripetal');
  return c.getSpacedPoints(n).map((v) => [v.x, v.y]);
}

/** Points donnés en (z, y) sur la face avant ou arrière → (s, y). */
export const onFront = (pts: P2[]): P2[] => pts.map(([z, y]) => [sOfZ(z, 1), y]);
export const onRear = (pts: P2[]): P2[] => pts.map(([z, y]) => [sOfZ(z, -1), y]);
/** Points donnés en (x, y) sur le côté → (s, y). */
export const onSide = (pts: P2[]): P2[] => pts.map(([x, y]) => [sOfX(x), y]);
