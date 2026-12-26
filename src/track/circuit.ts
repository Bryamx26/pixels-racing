/**
 * Le circuit : une ligne centrale (spline fermée en 3D, avec relief et dévers) d'où l'on tire
 * la chaussée, les vibreurs, les dégagements (herbe, graviers), les murs et le terrain autour.
 * Tout est en mètres. Ce module ne dépend pas de Three.js : la physique et le rendu
 * l'utilisent tous les deux.
 */
import { circuitRelief } from '../physics/relief';
import { Ground, Surface, surfaceId, type Post, type SurfaceId, type Wall } from '../physics/ground';
import { defaultRoad, featureHeight, inZone, toTrackData, type CircuitDef, type PropKind, type TrackData } from './trackData';
import { TROIS_VALLEES } from './stages/troisVallees';
import { CAUSSE } from './stages/causse';
import { LACETS } from './stages/lacets';
import { COL_BLANC } from './stages/colBlanc';

export type { CircuitDef } from './trackData';

/**
 * « Val d'Orage » : ~3,1 km, 40 m de dénivelé, grande ligne droite, épingle en descente,
 * esses en montée, bosse aveugle, chicane et grand droite rapide.
 */
export const VAL_DORAGE: CircuitDef = {
  name: "Val d'Orage",
  halfWidth: 6,
  points: [
    [-340, 0, 0],
    [0, 0, 0],
    [330, 0, -3],
    [440, 2, -6, 24],
    [490, 22, -8, 28],
    [500, 58, -8, 28],
    [470, 84, -8, 24],
    [420, 90, -6],
    [360, 110, -2],
    [290, 175, 3],
    [235, 240, 8, 16],
    [250, 320, 12],
    [210, 395, 17, 16],
    [120, 445, 22],
    [0, 450, 24, 14],
    [-110, 420, 21],
    [-200, 360, 16, 18],
    [-250, 362, 15, 16],
    [-275, 395, 14, 16],
    [-310, 425, 13, 18],
    [-360, 432, 12.5],
    [-420, 445, 12],
    [-540, 410, 9, 20],
    [-610, 320, 6, 24],
    [-630, 200, 3],
    [-610, 90, 1, 22],
    [-540, 20, 0, 24],
    [-450, 0, 0],
  ],
};

/**
 * « Spéciale des Crêtes » : spéciale de rallye en boucle, ~4,2 km de piste en terre étroite
 * (7 m) dans la forêt : départ en montée, épingles, crête rapide à 31 m, lacets en descente,
 * enchaînements aveugles et longue descente vers l'arrivée.
 */
export const CRETES: CircuitDef = {
  name: 'Spéciale des Crêtes',
  halfWidth: 3.5,
  rally: true,
  points: [
    [-150, 0, 0, 4], [0, 0, 0, 4], [120, -10, 2, 4], [200, -60, 5, 4], [225, -150, 8, 4], [240, -186, 9, 4], [270, -194, 9.5, 4], [293, -172, 10, 4], [302, -136, 11, 4], [340, -110, 12, 4], [400, -122, 13, 4],
    [430, -80, 15, 4], [520, -60, 18, 4], [600, -110, 20, 4], [640, -200, 22, 5], [600, -280, 24, 5], [520, -300, 25, 4],
    [470, -360, 27, 4], [500, -440, 30, 5], [590, -470, 31, 4], [680, -430, 30, 4], [760, -380, 28, 4], [830, -335, 26, 4],
    [858, -305, 25.5, 4], [848, -278, 25, 4], [810, -272, 24.5, 4], [786, -252, 24, 4], [800, -226, 23.5, 4], [862, -218, 23, 4],
    [888, -196, 22.5, 4], [878, -168, 22, 4], [846, -152, 21.5, 4], [852, -126, 21, 4], [900, -105, 20, 5], [880, -20, 16, 4], [800, 40, 12, 4], [720, 30, 10, 4], [650, 80, 9, 4],
    [640, 160, 8, 5], [700, 230, 7, 4], [680, 310, 6, 4], [590, 330, 5, 4], [500, 290, 4, 4], [420, 320, 3, 4],
    [330, 380, 4, 4], [230, 360, 5, 4], [150, 300, 4, 5], [80, 330, 3, 4], [-20, 380, 3, 4], [-120, 340, 2, 4],
    [-200, 260, 1, 5], [-230, 160, 1, 4], [-290, 90, 0, 4], [-280, 20, 0, 4],
  ],
};

export const CIRCUITS = { valdorage: VAL_DORAGE, cretes: CRETES, vallees: TROIS_VALLEES, causse: CAUSSE, lacets: LACETS, colblanc: COL_BLANC } as const;
export type CircuitId = keyof typeof CIRCUITS;

export interface Sample {
  x: number;
  y: number;
  z: number;
  /** Direction (unitaire, horizontale) et normale à droite (horizontale). */
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  /** Abscisse curviligne (m), courbure signée (1/m, + = virage à droite), dévers (rad, + = côté droit plus bas). */
  s: number;
  curv: number;
  bank: number;
  /** Vibreurs à gauche / à droite, dégagement (m) à gauche / à droite, graviers. */
  kerbL: boolean;
  kerbR: boolean;
  runL: number;
  runR: number;
  gravelL: boolean;
  gravelR: boolean;
  /** Demi-largeur de la chaussée (m) à cet endroit. */
  hw: number;
  /** Matière de la chaussée, et des bas-côtés si une zone la change (−1 = herbe ou graviers d'origine). */
  road: SurfaceId;
  verge: SurfaceId;
  /** Position en unités de nœud (voir trackData.ts). */
  p: number;
}

/** Obstacle ou décor placé (coordonnées du monde). */
export interface PlacedProp {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  /** Cap de la piste à cet endroit (rad, autour de y) et taille (m). */
  heading: number;
  size: number;
  solid: boolean;
}

/** Description normalisée de la piste, pour le reste du jeu. */
export interface CircuitInfo {
  name: string;
  /** Demi-largeur par défaut de la chaussée (m) ; la largeur réelle est `Sample.hw`. */
  halfWidth: number;
  /** Spéciale de rallye : route bombée, accotements meubles, ni vibreurs ni bacs à graviers. */
  rally: boolean;
}

const PROP_SIZE: Record<PropKind, number> = { rock: 1.1, hay: 0.9, cone: 0.35, log: 0.5, sign: 0.6 };
const PROP_SOLID: Record<PropKind, boolean> = { rock: true, hay: true, cone: false, log: true, sign: false };

export const KERB_W = 1.3;
export const STEP = 2;

/** Catmull-Rom centripète fermée sur les points de contrôle. */
type Ctrl = [number, number, number, number?];
export interface RawPt {
  x: number;
  y: number;
  z: number;
  run: number;
  /** Position en unités de nœud, demi-largeur, dévers imposé (rad) et poids de ce dévers (0..1). */
  p: number;
  hw: number;
  bank: number;
  bankW: number;
}

export function spline(points: Ctrl[], perSeg: number, width: (i: number) => number, bank: (i: number) => number | undefined): RawPt[] {
  const out: RawPt[] = [];
  const n = points.length;
  const P = (i: number) => points[((i % n) + n) % n];
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const d = (a: Ctrl, b: Ctrl) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-3, 0.5);
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let k = 0; k < perSeg; k++) {
      const t = t1 + ((t2 - t1) * k) / perSeg;
      const lerp = (a: number, b: number, ta: number, tb: number) => ((tb - t) / (tb - ta)) * a + ((t - ta) / (tb - ta)) * b;
      const v = [0, 1, 2].map((c) => {
        const A1 = lerp(p0[c]!, p1[c]!, t0, t1), A2 = lerp(p1[c]!, p2[c]!, t1, t2), A3 = lerp(p2[c]!, p3[c]!, t2, t3);
        const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
        return lerp(B1, B2, t1, t2);
      });
      const u = k / perSeg;
      const run = (p1[3] ?? 8) * (1 - u) + (p2[3] ?? 8) * u;
      const ba = bank(i), bb = bank(i + 1);
      const bv = ba === undefined ? bb ?? 0 : bb === undefined ? ba : ba * (1 - u) + bb * u;
      const bw = (ba === undefined ? 0 : 1 - u) + (bb === undefined ? 0 : u);
      out.push({ x: v[0], z: v[1], y: v[2], run, p: i + u, hw: width(i) * (1 - u) + width(i + 1) * u, bank: bv, bankW: bw });
    }
  }
  return out;
}

export class Circuit {
  readonly def: CircuitInfo;
  /** La piste telle qu'enregistrée (format éditeur). */
  readonly data: TrackData;
  /** Obstacles et décors posés. */
  readonly props: PlacedProp[] = [];
  readonly samples: Sample[] = [];
  readonly length: number;
  readonly ground: Ground;
  /** Bord des murs (gauche, droite) par échantillon : utile au rendu. */
  readonly wallL: { x: number; y: number; z: number }[] = [];
  readonly wallR: { x: number; y: number; z: number }[] = [];
  /** Triangles du sol (9 nombres par triangle) et surfaces, pour le rendu. */
  readonly tris: number[] = [];
  readonly surfaces: number[] = [];
  /** Emprise du terrain. */
  readonly bounds: { x0: number; z0: number; x1: number; z1: number };

  constructor(source: TrackData | CircuitDef) {
    const data = toTrackData(source);
    this.data = data;
    const def: CircuitInfo = { name: data.name, halfWidth: data.halfWidth, rally: data.style === 'rally' };
    this.def = def;
    const nodes = data.nodes, NN = nodes.length;
    const node = (i: number) => nodes[((i % NN) + NN) % NN];
    const ctrl: Ctrl[] = nodes.map((p) => (p.run === undefined ? [p.x, p.z, p.y] : [p.x, p.z, p.y, p.run]));
    const varWidth = nodes.some((p) => p.width !== undefined);
    const anyBank = nodes.some((p) => p.bank !== undefined);
    // 1. Ligne centrale ré-échantillonnée tous les STEP mètres.
    const raw = spline(
      ctrl,
      60,
      (i) => node(i).width ?? data.halfWidth,
      (i) => {
        const b = node(i).bank;
        return b === undefined ? undefined : (b * Math.PI) / 180;
      },
    );
    const cum = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    const total = cum[raw.length];
    const n = Math.round(total / STEP);
    this.length = total;
    let j = 0;
    const pts: { x: number; y: number; z: number; run: number; s: number; p: number; hw: number; bank: number; bankW: number }[] = [];
    for (let i = 0; i < n; i++) {
      const s = (i * total) / n;
      while (cum[j + 1] < s) j++;
      const a = raw[j], b = raw[(j + 1) % raw.length];
      const u = (s - cum[j]) / (cum[j + 1] - cum[j]);
      const pb = j + 1 === raw.length ? NN : b.p;
      const L = (x: number, y: number) => x + (y - x) * u;
      pts.push({ x: L(a.x, b.x), y: L(a.y, b.y), z: L(a.z, b.z), run: L(a.run, b.run), s, p: L(a.p, pb), hw: L(a.hw, b.hw), bank: L(a.bank, b.bank), bankW: L(a.bankW, b.bankW) });
    }
    // Position (unités de nœud) → abscisse (m).
    this.posS = (pos: number) => {
      const q = ((pos % NN) + NN) % NN;
      let k = 0;
      while (k + 1 < pts.length && pts[k + 1].p <= q) k++;
      const a = pts[k], b = pts[(k + 1) % pts.length];
      const pb = k + 1 === pts.length ? NN : b.p, sb = k + 1 === pts.length ? total : b.s;
      return a.s + ((sb - a.s) * (q - a.p)) / Math.max(1e-9, pb - a.p);
    };
    // Altitude lissée (pas de marche d'escalier), puis reliefs locaux (bosses, sauts), gardés nets.
    const ys = smooth(pts.map((p) => p.y), 12);
    for (const f of data.features ?? []) {
      const sf = this.posS(f.at);
      for (let i = 0; i < pts.length; i++) {
        let d = pts[i].s - sf;
        if (d > total / 2) d -= total;
        else if (d < -total / 2) d += total;
        ys[i] += featureHeight(f, d);
      }
    }
    // Largeur de la chaussée, qui varie doucement d'un nœud à l'autre.
    const hws = varWidth ? smooth(pts.map((p) => p.hw), 10) : pts.map(() => data.halfWidth);
    // 2. Directions, courbure, dévers.
    const N = pts.length;
    const at = (i: number) => pts[((i % N) + N) % N];
    const heads: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = at(i - 1), b = at(i + 1);
      heads.push(Math.atan2(b.z - a.z, b.x - a.x));
    }
    const curvRaw = heads.map((_h, i) => {
      let d = heads[(i + 1) % N] - heads[(i - 1 + N) % N];
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return d / (2 * STEP);
    });
    const curv = smooth(curvRaw, 6);
    let bank = smooth(curv.map((c) => clampN(c * 1.6, -0.06, 0.06)), 20);
    // Dévers imposés par les nœuds (virage relevé, dévers inversé), raccordés au dévers naturel.
    if (anyBank) bank = smooth(bank.map((b, i) => b * (1 - pts[i].bankW) + pts[i].bank * pts[i].bankW), 6);
    // Matières : chaussée par défaut, puis zones (dans l'ordre : la dernière l'emporte).
    const road0 = defaultRoad(data);
    const zones = (data.zones ?? []).map((z) => ({ z, id: surfaceId(z.surface) }));
    const matter = (p: number) => {
      let road = road0, verge = -1;
      for (const { z, id } of zones) if (inZone(z, p)) z.part === 'verge' ? (verge = id) : (road = id);
      return { road, verge };
    };
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      const h = heads[i];
      const tx = Math.cos(h), tz = Math.sin(h);
      const c = curv[i];
      // Vibreurs dans les virages serrés, à la corde et à l'extérieur de la sortie.
      const tight = !def.rally && Math.abs(c) > 1 / 140;
      const run = p.run;
      this.samples.push({
        x: p.x,
        y: ys[i],
        z: p.z,
        tx,
        tz,
        rx: -tz,
        rz: tx,
        s: p.s,
        curv: c,
        bank: bank[i],
        kerbL: tight,
        kerbR: tight,
        // Plus de dégagement à l'extérieur des virages.
        runL: def.rally ? run : c < 0 ? run : Math.max(5, run * 0.45),
        runR: def.rally ? run : c > 0 ? run : Math.max(5, run * 0.45),
        gravelL: !def.rally && c < -1 / 220,
        gravelR: !def.rally && c > 1 / 220,
        hw: hws[i],
        p: p.p,
        ...matter(p.p),
      });
    }
    // Le dégagement varie doucement.
    const rl = smooth(this.samples.map((s) => s.runL), 10);
    const rr = smooth(this.samples.map((s) => s.runR), 10);
    const gl = smooth(this.samples.map((s) => (s.gravelL ? 1 : 0)), 8);
    const gr = smooth(this.samples.map((s) => (s.gravelR ? 1 : 0)), 8);
    // À la corde d'un virage serré, le mur ne doit pas croiser le mur d'en face (rayon trop petit).
    const inner = (i: number, left: boolean) => {
      let lim = Infinity;
      for (let k = -20; k <= 20; k++) {
        const m = (((i + k) % N) + N) % N;
        const c = this.samples[m].curv;
        const cr = Math.max(Math.abs(c), Math.abs(curvRaw[m]));
        if (left ? c < 0 : c > 0) lim = Math.min(lim, 0.7 / cr - this.samples[i].hw - KERB_W);
      }
      return lim;
    };
    const limL = this.samples.map((_, i) => inner(i, true));
    const limR = this.samples.map((_, i) => inner(i, false));
    const cl = smooth(rl.map((v, i) => Math.min(v, limL[i])), 6);
    const cr = smooth(rr.map((v, i) => Math.min(v, limR[i])), 6);
    this.samples.forEach((s, i) => {
      s.runL = Math.max(2.5, Math.min(cl[i], limL[i]));
      s.runR = Math.max(2.5, Math.min(cr[i], limR[i]));
      s.gravelL = gl[i] > 0.3;
      s.gravelR = gr[i] > 0.3;
    });
    // Vibreurs : on retire les bouts isolés.
    for (const side of ['kerbL', 'kerbR'] as const) {
      const v = smooth(this.samples.map((s) => (s[side] ? 1 : 0)), 4);
      this.samples.forEach((s, i) => (s[side] = v[i] > 0.5));
    }

    // 3. Sol (chaussée, vibreurs, dégagements) et murs.
    const walls: Wall[] = [];
    for (let i = 0; i < N; i++) {
      const a = this.samples[i], b = this.samples[(i + 1) % N];
      const cols = (s: Sample) => this.profile(s);
      const ca = cols(a), cb = cols(b);
      for (let k = 0; k < ca.length - 1; k++) {
        const pa0 = this.lateral(a, ca[k].u, ca[k].h), pa1 = this.lateral(a, ca[k + 1].u, ca[k + 1].h);
        const pb0 = this.lateral(b, cb[k].u, cb[k].h), pb1 = this.lateral(b, cb[k + 1].u, cb[k + 1].h);
        const sf = ca[k].surf;
        this.tris.push(pa0.x, pa0.y, pa0.z, pb0.x, pb0.y, pb0.z, pa1.x, pa1.y, pa1.z);
        this.tris.push(pa1.x, pa1.y, pa1.z, pb0.x, pb0.y, pb0.z, pb1.x, pb1.y, pb1.z);
        this.surfaces.push(sf, sf);
      }
      const wa = ca[0], wb = cb[0];
      const la = this.lateral(a, wa.u, wa.h), lb = this.lateral(b, wb.u, wb.h);
      const ra = this.lateral(a, ca[ca.length - 1].u, ca[ca.length - 1].h), rb = this.lateral(b, cb[cb.length - 1].u, cb[cb.length - 1].h);
      this.wallL.push(la);
      this.wallR.push(ra);
      // La normale (−ez, ex) doit regarder la piste : à gauche on va de a vers b, à droite de b vers a.
      walls.push({ ax: la.x, az: la.z, bx: lb.x, bz: lb.z, y0: Math.min(la.y, lb.y) - 1, y1: Math.max(la.y, lb.y) + 1.1 });
      walls.push({ ax: rb.x, az: rb.z, bx: ra.x, bz: ra.z, y0: Math.min(ra.y, rb.y) - 1, y1: Math.max(ra.y, rb.y) + 1.1 });
    }

    // 4. Terrain autour (sous les dégagements, puis collines au loin).
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const s of this.samples) {
      x0 = Math.min(x0, s.x);
      x1 = Math.max(x1, s.x);
      z0 = Math.min(z0, s.z);
      z1 = Math.max(z1, s.z);
    }
    const M = 450;
    this.bounds = { x0: x0 - M, z0: z0 - M, x1: x1 + M, z1: z1 + M };
    this.buildTerrain();
    // 5. Obstacles et décors.
    const posts: Post[] = [];
    for (const pr of data.props ?? []) {
      const sp = this.posS(pr.at), f = (sp / total) * N, i = Math.floor(f) % N, k = f - Math.floor(f);
      const A = this.samples[i], B = this.samples[(i + 1) % N];
      const pa = this.lateral(A, pr.offset), pb = this.lateral(B, pr.offset);
      const size = pr.size ?? PROP_SIZE[pr.kind], solid = pr.solid ?? PROP_SOLID[pr.kind];
      const x = pa.x + (pb.x - pa.x) * k, z = pa.z + (pb.z - pa.z) * k;
      const y = pa.y + (pb.y - pa.y) * k;
      this.props.push({ kind: pr.kind, x, y, z, heading: -Math.atan2(A.tz, A.tx), size, solid });
      if (solid) posts.push({ x, z, r: pr.kind === 'log' ? size * 0.9 : size * 0.85, y0: y - 0.5, y1: y + size * (pr.kind === 'rock' ? 1.1 : 1.4) });
    }
    this.ground = new Ground(this.tris, this.surfaces, walls, posts);
    this.ground.relief = circuitRelief;
  }

  /** Profil en travers : bords des bandes (u, m depuis le centre ; h, hauteur relative ; surface à droite du bord). */
  profile(s: Sample, hw = s.hw): { u: number; h: number; surf: SurfaceId }[] {
    const R = s.road;
    if (this.def.rally) {
      // Route bombée, accotements meubles plus bas, fossé, talus.
      const outL = hw + KERB_W + s.runL, outR = hw + KERB_W + s.runR, K = KERB_W;
      const wintry = R === Surface.Snow || R === Surface.Ice;
      const G = s.verge >= 0 ? s.verge : wintry ? Surface.Snow : Surface.Grass;
      // Accotement : de la terre, ou la matière de la route si elle est elle-même meuble.
      const D = s.verge >= 0 ? s.verge : wintry ? Surface.Snow : R === Surface.Mud || R === Surface.Sand ? R : Surface.Dirt;
      // Accotement dans le prolongement de la route (quelques centimètres de pente), puis
      // fossé large et peu profond : aucune marche entre la route et ses côtés.
      return [
        { u: -outL, h: 0, surf: G },
        { u: -hw - K - 1.6, h: -0.07, surf: G },
        { u: -hw - K, h: -0.03, surf: D },
        { u: -hw - K / 2, h: -0.012, surf: D },
        { u: -hw, h: 0, surf: R },
        { u: 0, h: 0.05, surf: R },
        { u: hw, h: 0, surf: D },
        { u: hw + K / 2, h: -0.012, surf: D },
        { u: hw + K, h: -0.03, surf: G },
        { u: hw + K + 1.6, h: -0.07, surf: G },
        { u: outR, h: 0, surf: G },
      ];
    }
    const outL = hw + KERB_W + s.runL, outR = hw + KERB_W + s.runR;
    const K = KERB_W;
    const G = s.verge >= 0 ? s.verge : Surface.Grass;
    const edge = (gravel: boolean) => (gravel ? Surface.Gravel : G);
    const kerb = (on: boolean) => (on ? Surface.Kerb : G);
    // Le vibreur est à peine bombé (3 cm) ; l'herbe et les graviers descendent en pente douce
    // depuis le bord de la chaussée, sans marche.
    return [
      { u: -outL, h: -0.07, surf: edge(s.gravelL) },
      { u: -hw - K - 0.8, h: -0.035, surf: G },
      { u: -hw - K, h: s.kerbL ? 0 : -0.02, surf: kerb(s.kerbL) },
      { u: -hw - K / 2, h: s.kerbL ? 0.03 : -0.01, surf: kerb(s.kerbL) },
      { u: -hw, h: 0, surf: R },
      { u: 0, h: 0, surf: R },
      { u: hw, h: 0, surf: kerb(s.kerbR) },
      { u: hw + K / 2, h: s.kerbR ? 0.03 : -0.01, surf: kerb(s.kerbR) },
      { u: hw + K, h: s.kerbR ? 0 : -0.02, surf: G },
      { u: hw + K + 0.8, h: -0.035, surf: edge(s.gravelR) },
      { u: outR, h: -0.07, surf: G },
    ];
  }

  /** Bombé de la chaussée (m au-dessus des bords) : seule la route en terre en a un. */
  crown(u: number, hw = this.def.halfWidth): number {
    return this.def.rally ? 0.05 * Math.max(0, 1 - Math.abs(u) / hw) : 0;
  }

  /** Abscisse (m) d'une position en unités de nœud (voir trackData.ts). */
  readonly posS: (pos: number) => number;

  /** Point à la distance latérale `u` (+ = droite) de l'échantillon, avec dévers. */
  lateral(s: Sample, u: number, h = 0): { x: number; y: number; z: number } {
    // Dévers limité à la chaussée et aux vibreurs ; au-delà, le terrain reste à plat.
    const ub = Math.max(-s.hw - KERB_W, Math.min(s.hw + KERB_W, u));
    return { x: s.x + s.rx * u, y: s.y - Math.tan(s.bank) * ub + h, z: s.z + s.rz * u };
  }

  private buildTerrain(): void {
    const { x0, z0, x1, z1 } = this.bounds;
    const C = 12;
    const nx = Math.ceil((x1 - x0) / C), nz = Math.ceil((z1 - z0) / C);
    const H: number[] = [];
    const near = new Int32Array((nx + 1) * (nz + 1));
    // Creux du profil en long (1/m, > 0 = cuvette) : sous une cuvette, la grille du terrain (12 m)
    // tendrait ses mailles au-dessus de la route ; on la descend d'autant.
    const S = this.samples, NS = S.length;
    const sag = S.map((_, i) => Math.max(0, (S[(i + 1) % NS].y - 2 * S[i].y + S[(i - 1 + NS) % NS].y) / (STEP * STEP)));
    const sagNear = sag.map((_, i) => {
      let m = 0;
      for (let k = -10; k <= 10; k++) m = Math.max(m, sag[(i + k + NS) % NS]);
      return m;
    });
    const profiles = S.map((smp) => this.profile(smp));
    /** Hauteur de la plateforme (route, accotements, dégagements) à l'écart u de l'échantillon i. */
    const platform = (i: number, u: number) => {
      const smp = S[i], pr = profiles[i];
      const uc = Math.max(pr[0].u, Math.min(pr[pr.length - 1].u, u));
      let h = pr[0].h;
      for (let k = 0; k < pr.length - 1; k++)
        if (uc >= pr[k].u && uc <= pr[k + 1].u) h = pr[k].h + ((pr[k + 1].h - pr[k].h) * (uc - pr[k].u)) / (pr[k + 1].u - pr[k].u || 1);
      return this.lateral(smp, uc, h).y;
    };
    // Distance à la piste et altitude de la piste la plus proche, par recherche locale.
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const x = x0 + i * C, z = z0 + j * C;
        let best = Infinity, by = 0, bw = 0, bi = 0, side = 0;
        for (let k = 0; k < this.samples.length; k += 2) {
          const s = this.samples[k];
          const d = (s.x - x) ** 2 + (s.z - z) ** 2;
          if (d < best) {
            best = d;
            bi = k;
            by = s.y;
            side = (x - s.x) * s.rx + (z - s.z) * s.rz;
            bw = s.hw + KERB_W + (side < 0 ? s.runL : s.runR);
          }
        }
        const d = Math.sqrt(best);
        const free = clampN((d - bw - 14) / 90, 0, 1), f = free * free * (3 - 2 * free);
        const hills = 14 * noise(x * 0.004, z * 0.004) + 5 * noise(x * 0.013 + 7, z * 0.013 - 3) + 10;
        near[H.length] = bi;
        // Près de la piste, le terrain prolonge la plateforme, juste en dessous (jamais au-dessus,
        // même au milieu d'une maille) : pas de remblai visible. Plus loin, les collines.
        let base = by - 0.6;
        if (free < 1) {
          // Plus bas point de la plateforme à moins d'une maille (17 m) en travers : elle est
          // linéaire par morceaux, son minimum est à un bout ou à une cassure du profil.
          let low = Math.min(platform(bi, side - 17), platform(bi, side + 17));
          const hw = S[bi].hw + KERB_W;
          for (const u of [-hw, hw, ...profiles[bi].map((q) => q.u)]) if (Math.abs(u - side) < 17) low = Math.min(low, platform(bi, u));
          const close = low - 0.1 - (sagNear[bi] * 17 * 17) / 8;
          base = close + (base - close) * f;
        }
        H.push(base + f * hills);
      }
    const at = (i: number, j: number) => ({ x: x0 + i * C, y: H[j * (nx + 1) + i], z: z0 + j * C });
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
        this.tris.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
        this.surfaces.push(Surface.Grass, Surface.Grass);
      }
    this.terrain = { nx, nz, C, H, near };
  }

  /** Grille du terrain : hauteurs, et échantillon de piste le plus proche de chaque sommet. */
  terrain!: { nx: number; nz: number; C: number; H: number[]; near: Int32Array };

  /** Échantillon le plus proche d'un point, en partant d'un indice connu (suivi de la voiture). */
  nearest(x: number, z: number, hint = -1): number {
    const N = this.samples.length;
    const d2 = (i: number) => {
      const s = this.samples[((i % N) + N) % N];
      return (s.x - x) ** 2 + (s.z - z) ** 2;
    };
    if (hint < 0) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = d2(i);
        if (d < bd) (bd = d), (best = i);
      }
      return best;
    }
    let best = hint, bd = d2(hint);
    for (let k = -40; k <= 40; k++) {
      const d = d2(hint + k);
      if (d < bd) (bd = d), (best = hint + k);
    }
    return ((best % N) + N) % N;
  }
}

function smooth(v: number[], r: number): number[] {
  const n = v.length;
  return v.map((_, i) => {
    let s = 0;
    for (let k = -r; k <= r; k++) s += v[(((i + k) % n) + n) % n];
    return s / (2 * r + 1);
  });
}

const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Bruit de valeur lissé, déterministe (collines). */
function noise(x: number, z: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w - 0.5;
}
