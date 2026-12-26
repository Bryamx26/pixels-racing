/**
 * Trajectoire de course et profil de vitesse, calculés une fois par circuit et par voiture.
 *
 * La trajectoire est une ligne de courbure minimale tenue dans la largeur de la chaussée :
 * on part de la ligne centrale et on la lisse, à plusieurs échelles, en ne déplaçant chaque
 * point qu'en travers de la piste. Elle coupe donc les cordes, prend l'extérieur à l'entrée et
 * à la sortie des virages, comme un pilote.
 *
 * Le profil de vitesse suit l'adhérence réelle : celle des pneus de la voiture sur la matière
 * de chaque tronçon (table SURFACES), la charge perdue sur une crête ou gagnée dans une
 * compression, et le cercle d'adhérence (on ne freine pas à fond en braquant à fond). Un
 * passage arrière place les freinages. Module pur (ni page ni Three.js), testé sous Node.
 */
import { SURFACES } from '../physics/ground';
import type { CarSpec } from '../physics/tempete';
import { surfaceGrip } from '../physics/vehicle';
import type { Circuit } from '../track/circuit';

const G = 9.81;

export interface RacingLine {
  readonly n: number;
  /** Écart à la ligne centrale (m, + = droite), par échantillon du circuit. */
  readonly offset: Float32Array;
  /** Position de la trajectoire (monde). */
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Courbure en plan de la trajectoire (1/m, signée) et courbure du profil en long (1/m, < 0 = crête). */
  readonly curv: Float32Array;
  readonly vcurv: Float32Array;
  /** Pente (montée > 0). */
  readonly slope: Float32Array;
  /** Adhérence disponible estimée (g) : pneus × matière. */
  readonly mu: Float32Array;
  /** Abscisse le long de la piste (m) et longueur de chaque pas. */
  readonly ds: Float32Array;
  /** Vitesse maxi imposée par un relief (saut, crête…), m/s. */
  readonly cap: Float32Array;
  /** Demi-largeur utilisable de chaque côté (m) : la voiture y tient entière. */
  readonly room: Float32Array;
}

/**
 * Part de l'adhérence de pointe du pneu réellement disponible en virage stabilisé : sensibilité
 * à la charge, transfert de charge et dérive. Mesurée avec la Tempête (0,95 g sur asphalte sec
 * pour un pneu à 1,14) et vérifiée avec la Rafale (tests/race.ts).
 */
const USABLE = 0.8;

export function buildRacingLine(c: Circuit, spec: CarSpec, halfWidth: number): RacingLine {
  const S = c.samples, N = S.length;
  const offset = new Float32Array(N);
  const room = new Float32Array(N);
  for (let i = 0; i < N; i++) room[i] = Math.max(0, S[i].hw - halfWidth - 0.45);
  // Lissage à plusieurs échelles : les grandes d'abord (forme générale), puis les détails.
  const px = new Float32Array(N), pz = new Float32Array(N);
  const place = () => {
    for (let i = 0; i < N; i++) {
      px[i] = S[i].x + S[i].rx * offset[i];
      pz[i] = S[i].z + S[i].rz * offset[i];
    }
  };
  for (const [k, iters] of [[24, 120], [12, 160], [6, 200], [3, 160]] as const) {
    for (let it = 0; it < iters; it++) {
      place();
      for (let i = 0; i < N; i++) {
        const a = (i - k + N) % N, b = (i + k) % N;
        const mx = (px[a] + px[b]) / 2, mz = (pz[a] + pz[b]) / 2;
        const want = (mx - S[i].x) * S[i].rx + (mz - S[i].z) * S[i].rz;
        const o = offset[i] + (want - offset[i]) * 0.5;
        offset[i] = Math.max(-room[i], Math.min(room[i], o));
      }
    }
  }
  place();
  // Courbure de la trajectoire : cercle passant par trois points espacés de ±3 échantillons.
  const curv = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 3 + N) % N, b = (i + 3) % N;
    const ax = px[i] - px[a], az = pz[i] - pz[a], bx = px[b] - px[i], bz = pz[b] - pz[i];
    const cx = px[b] - px[a], cz = pz[b] - pz[a];
    const cross = ax * bz - az * bx;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(cx, cz);
    // Signe : virage à droite (+), comme Sample.curv.
    curv[i] = (2 * cross) / Math.max(1e-6, la * lb * lc);
  }
  const ds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const b = (i + 1) % N;
    ds[i] = Math.max(0.5, Math.hypot(px[b] - px[i], pz[b] - pz[i]));
  }
  // Profil en long : crêtes (la voiture s'allège) et compressions (elle s'écrase).
  const vcurv = new Float32Array(N), slope = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = S[(i - 5 + N) % N], m = S[i], b = S[(i + 5) % N];
    const h = 10;
    vcurv[i] = (b.y - 2 * m.y + a.y) / (h * h);
    slope[i] = (b.y - a.y) / (2 * h);
  }
  // Adhérence : pneus de la voiture sur la matière de la chaussée (moyenne avant/arrière).
  const tyreMu = (spec.tyre.mu + spec.tyreRear.mu) / 2;
  const mu = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const sf = SURFACES[S[i].road];
    const g = surfaceGrip(sf, spec.tyre.loose, 0, 25);
    // Matière glissante (neige, glace) : le pneu y décroche plus tôt et plus franchement.
    const lat = g.lateral < 0.5 ? g.lateral * 0.9 : g.lateral;
    mu[i] = tyreMu * lat * USABLE;
  }
  // Reliefs : on lève le pied avant un saut ou une crête, comme le copilote l'annonce.
  const cap = new Float32Array(N).fill(Infinity);
  for (const f of c.data.features ?? []) {
    const at = c.posS(f.at);
    const v = f.kind === 'jump' ? 80 / 3.6 : f.kind === 'crest' ? 90 / 3.6 : f.kind === 'waves' ? 95 / 3.6 : 115 / 3.6;
    for (let i = 0; i < N; i++) {
      let d = S[i].s - at;
      if (d > c.length / 2) d -= c.length;
      if (d < -c.length / 2) d += c.length;
      if (d > -f.length / 2 - 4 && d < f.length / 2) cap[i] = Math.min(cap[i], v);
    }
  }
  return { n: N, offset, x: px, z: pz, curv: smoothF(curv, 2), vcurv: smoothF(vcurv, 3), slope, mu, ds, cap, room };
}

/** Comment un pilote exploite l'adhérence : part en virage, part au freinage, vitesse de pointe. */
export interface Pace {
  corner: number;
  brake: number;
  /** Les reliefs sont passés plus ou moins vite (1 = comme annoncé). */
  bold: number;
}

/**
 * Vitesse visée en chaque point (m/s) : limite du virage, puis passage arrière pour freiner à
 * temps (cercle d'adhérence, pente). `local` multiplie l'adhérence tronçon par tronçon (ce que
 * le pilote a appris du circuit) ; il peut être omis.
 */
export function speedProfile(line: RacingLine, pace: Pace, local?: Float32Array, out: Float32Array = new Float32Array(line.n)): Float32Array {
  const N = line.n;
  const VMAX = 95;
  for (let i = 0; i < N; i++) {
    const mu = line.mu[i] * pace.corner * (local ? local[i] : 1);
    const k = Math.abs(line.curv[i]);
    // v² κ = μ (g + v² κv) : sur une crête (κv < 0), la voiture s'allège et tient moins.
    const den = k - mu * line.vcurv[i];
    let v = den > 1e-5 ? Math.sqrt((mu * G) / den) : VMAX;
    // Crête à grande vitesse : les roues décollent quand v² |κv| ≥ g.
    if (line.vcurv[i] < -1e-4) v = Math.min(v, Math.sqrt((0.92 * G) / -line.vcurv[i]));
    out[i] = Math.min(VMAX, v, line.cap[i] * pace.bold);
  }
  // Deux tours en arrière : un freinage peut commencer avant la ligne d'arrivée.
  for (let pass = 0; pass < 2; pass++)
    for (let j = N - 1; j >= 0; j--) {
      const i = j, nx = (i + 1) % N;
      const v1 = out[nx];
      const mu = line.mu[i] * pace.brake * (local ? local[i] : 1);
      // Ce qui reste d'adhérence pour freiner une fois le virage tenu.
      const lat = Math.min(1, (v1 * v1 * Math.abs(line.curv[i])) / (mu * G));
      const a = Math.max(0.8, G * (mu * Math.sqrt(1 - lat * lat) + line.slope[i]));
      const v = Math.sqrt(v1 * v1 + 2 * a * line.ds[i]);
      if (v < out[i]) out[i] = v;
    }
  return out;
}

function smoothF(v: Float32Array, r: number): Float32Array {
  const n = v.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += v[(i + k + n) % n];
    out[i] = s / (2 * r + 1);
  }
  return out;
}
