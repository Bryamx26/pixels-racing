/**
 * Placement automatique du décor autour d'une piste, selon la matière de la route (forêt, terre,
 * neige, asphalte) et la forme du tracé (virages serrés, sauts, crêtes, départ).
 *
 * Règles tenues pour chaque objet :
 * - jamais sur la plateforme roulable (chaussée, accotements, dégagements) d'aucune portion de la
 *   piste, même d'une portion voisine qui repasse à côté : distance au bord + emprise de l'objet ;
 * - posé sur le sol tel qu'il est DESSINÉ (talus compris), pas sur le sol physique simplifié :
 *   ni flottant, ni enterré ; l'enfoncement tient compte de la pente et de la taille ;
 * - orienté selon sa nature (droit, qui épouse la pente, ou entre les deux) ;
 * - pas deux objets au même endroit (grille d'occupation) ;
 * - de la variété : variantes, échelle, rotation et teinte tirées au hasard, mais toujours les
 *   mêmes pour une piste donnée (tirage à graine fixe).
 *
 * Ce module ne dépend ni de Three.js ni du DOM : il tourne aussi dans les tests (Node).
 */
import { Surface } from '../../physics/ground';
import { Circuit, KERB_W, type Sample } from '../../track/circuit';
import { seeded } from '../../render/noise';
import { rulesOf, type Biome, type LineRule, type ScatterRule } from './biomes';
import { info } from './catalogue';

export type { Biome } from './biomes';

/** Un objet posé. */
export interface Placement {
  id: string;
  variant: number;
  x: number;
  y: number;
  z: number;
  /** Cap (rad, autour de y ; 0 = l'avant de l'objet regarde +z). */
  yaw: number;
  /** Normale voulue (sol ou verticale), après mélange selon `align`. */
  nx: number;
  ny: number;
  nz: number;
  scale: number;
  /** Luminosité de l'instance (variété), et nuance (chaud ↔ froid). */
  tint: number;
  hue: number;
  /** Tirage 0..1 : les réglages bas ne gardent que les plus petits (densité). */
  rank: number;
}

/** Ce que le placement sait d'un point au sol. */
export interface GroundInfo {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  /** Échantillon de piste le plus proche, écart latéral signé (m) et distance au-delà du bord (m). */
  sample: number;
  u: number;
  beyond: number;
}

const GRID = 24;

/** Outils de requête sur une piste : échantillon le plus proche (toutes portions), sol dessiné. */
export class TrackQuery {
  private grid = new Map<number, number[]>();
  private edges: { L: number; R: number }[];
  private hit = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0 };

  constructor(readonly c: Circuit) {
    c.samples.forEach((s, i) => {
      const k = this.key(Math.floor(s.x / GRID), Math.floor(s.z / GRID));
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(i);
    });
    this.edges = c.samples.map((s) => ({ L: s.hw + KERB_W + s.runL, R: s.hw + KERB_W + s.runR }));
  }

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + (j + 4096);
  }

  /** Échantillon le plus proche, toutes portions de piste confondues (−1 au-delà de 72 m). */
  nearest(x: number, z: number): number {
    const ci = Math.floor(x / GRID), cj = Math.floor(z / GRID);
    let best = -1, bd = Infinity;
    for (let di = -3; di <= 3; di++)
      for (let dj = -3; dj <= 3; dj++) {
        const l = this.grid.get(this.key(ci + di, cj + dj));
        if (!l) continue;
        for (const i of l) {
          const s = this.c.samples[i], d = (s.x - x) ** 2 + (s.z - z) ** 2;
          if (d < bd) (bd = d), (best = i);
        }
      }
    return best;
  }

  /** Bord extérieur de la plateforme (m depuis l'axe) du côté `u`. */
  edge(i: number, u: number): number {
    return u < 0 ? this.edges[i].L : this.edges[i].R;
  }

  /** Distance (m) au-delà du bord de la plateforme la plus proche (négative = sur la plateforme). */
  beyond(x: number, z: number): { sample: number; u: number; beyond: number } {
    const i = this.nearest(x, z);
    if (i < 0) return { sample: -1, u: 0, beyond: 1e9 };
    const s = this.c.samples[i];
    const u = (x - s.x) * s.rx + (z - s.z) * s.rz;
    const along = Math.abs((x - s.x) * s.tx + (z - s.z) * s.tz);
    // Entre deux échantillons (2 m), l'écart latéral suffit ; plus loin (bout d'épingle), la distance vraie.
    const lat = along < 1.5 ? Math.abs(u) : Math.hypot(u, along);
    return { sample: i, u, beyond: lat - this.edge(i, u) };
  }

  /**
   * Hauteur du sol tel qu'il est dessiné en (x, z) : plateforme (profil en travers), talus qui
   * descend du bord de la plateforme (trackView.ts, sur 8 m) ou terrain (maillage abaissé de 5 cm).
   */
  heightAt(x: number, z: number): { y: number; sample: number; u: number; beyond: number } {
    const b = this.beyond(x, z);
    const terrain = this.c.ground.sample(x, z, Infinity, this.hit).y - 0.05;
    if (b.sample < 0) return { y: terrain, ...b };
    const s = this.c.samples[b.sample];
    const prof = this.c.profile(s);
    if (b.beyond <= 0) {
      // Sur la plateforme : le profil en travers (interpolé).
      const u = b.u;
      let h = prof[0].h;
      for (let k = 0; k < prof.length - 1; k++)
        if (u >= prof[k].u && u <= prof[k + 1].u) h = prof[k].h + ((prof[k + 1].h - prof[k].h) * (u - prof[k].u)) / (prof[k + 1].u - prof[k].u || 1);
      return { y: this.c.lateral(s, u, h).y, ...b };
    }
    const outer = prof[b.u < 0 ? 0 : prof.length - 1];
    const e = this.c.lateral(s, outer.u, outer.h).y;
    const k = b.beyond;
    if (k > 8) return { y: terrain, ...b };
    let talus: number;
    if (k <= 1.2) talus = e - k * 0.03;
    else {
      const q = this.c.lateral(s, outer.u + Math.sign(b.u) * 8, outer.h);
      const far = this.c.ground.sample(q.x, q.z, Infinity, this.hit).y - 0.15;
      talus = e - 0.036 + ((far - (e - 0.036)) * (k - 1.2)) / 6.8;
    }
    // Le talus et le terrain se recouvrent : on voit le plus haut des deux.
    return { y: Math.max(talus, terrain), ...b };
  }

  /** Sol dessiné et sa normale (différences finies sur ±`r` m). */
  groundAt(x: number, z: number, r = 0.6): GroundInfo {
    const c = this.heightAt(x, z);
    const ex = this.heightAt(x + r, z).y - this.heightAt(x - r, z).y;
    const ez = this.heightAt(x, z + r).y - this.heightAt(x, z - r).y;
    const nx = -ex / (2 * r), nz = -ez / (2 * r), l = Math.hypot(nx, 1, nz);
    return { y: c.y, nx: nx / l, ny: 1 / l, nz: nz / l, sample: c.sample, u: c.u, beyond: c.beyond };
  }
}

/** Matière de la portion de piste → milieu. */
export function biomeOf(c: Circuit, s: Sample): Biome {
  if (!c.def.rally) return 'circuit';
  const r = s.road;
  if (r === Surface.Snow || r === Surface.Ice || s.verge === Surface.Snow) return 'neige';
  if (r === Surface.Mud || s.verge === Surface.Mud) return 'foret';
  if (r === Surface.Asphalt || r === Surface.WetAsphalt || r === Surface.Concrete || r === Surface.DustyAsphalt) return 'asphalte';
  if (r === Surface.Sand) return 'terre';
  // Terre et gravier : forêt sur les tronçons boisés (bruit lent), lande sèche ailleurs.
  return Math.sin(s.x * 0.004 + 1.3) * Math.cos(s.z * 0.0035) > 0.1 ? 'foret' : 'terre';
}

/** Occupation au sol : cercles déjà posés, par cases de 4 m. */
class Occupancy {
  private cells = new Map<number, { x: number; z: number; r: number }[]>();
  private key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);
  free(x: number, z: number, r: number): boolean {
    const i0 = Math.floor((x - r - 6) / 4), i1 = Math.floor((x + r + 6) / 4), j0 = Math.floor((z - r - 6) / 4), j1 = Math.floor((z + r + 6) / 4);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const o of this.cells.get(this.key(i, j)) ?? []) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return false;
    return true;
  }
  add(x: number, z: number, r: number): void {
    const k = this.key(Math.floor(x / 4), Math.floor(z / 4));
    let l = this.cells.get(k);
    if (!l) this.cells.set(k, (l = []));
    l.push({ x, z, r });
  }
}

export interface PlaceOptions {
  /** Nombre d'arbres visés (forêt de fond) ; par défaut 3600 en spéciale, 2200 sur circuit. */
  trees?: number;
  seed?: number;
}

/** Tout le décor d'une piste. Déterministe : même piste, même décor. */
export function placeEnvironment(c: Circuit, opts: PlaceOptions = {}): Placement[] {
  const q = new TrackQuery(c);
  const rnd = seeded(opts.seed ?? 7001);
  const occ = new Occupancy();
  const out: Placement[] = [];
  const S = c.samples, N = S.length;
  const biomes = S.map((s) => biomeOf(c, s));
  const rally = c.def.rally === true;
  // Départ, stands et tribune d'un circuit : on n'y met rien.
  const reserved = (x: number, z: number, d: number) => !rally && z > -45 && z < 45 && x > -330 && x < 200 && d < 46;

  /** Pose un objet si l'endroit convient ; renvoie la pose ou null. */
  const put = (id: string, variant: number, x: number, z: number, yaw: number, scale: number, opt: { minBeyond?: number; free?: boolean; maxSlope?: number } = {}): Placement | null => {
    const inf = info(id);
    const foot = inf.radius * scale;
    const b = q.beyond(x, z);
    // Emprise au sol, et houppier ou bras au-dessus (la moitié : il peut déborder un peu sur l'accotement).
    const clear = Math.max(foot, (inf.reach ?? 0) * scale * 0.5);
    if (b.beyond < clear + (opt.minBeyond ?? 0.3)) return null;
    if (reserved(x, z, b.beyond)) return null;
    const { x0, z0, x1, z1 } = c.bounds;
    if (x < x0 + 6 || x > x1 - 6 || z < z0 + 6 || z > z1 - 6) return null;
    if (opt.free !== false && !occ.free(x, z, foot)) return null;
    const g = q.groundAt(x, z, Math.max(0.4, Math.min(1.5, foot)));
    const slope = Math.acos(Math.min(1, g.ny));
    if (slope > (opt.maxSlope ?? 0.6)) return null;
    // Orientation : droit, épouse la pente, ou entre les deux.
    const k = inf.align === 'ground' ? 1 : inf.align === 'lean' ? 0.5 : 0;
    let nx = g.nx * k, ny = 1 - k + g.ny * k, nz = g.nz * k;
    const l = Math.hypot(nx, ny, nz);
    nx /= l;
    ny /= l;
    nz /= l;
    // Enfoncement : de base, plus la moitié du dénivelé sous l'emprise de ce qui ne suit pas la pente.
    const sink = inf.sink * scale + foot * Math.tan(slope) * (1 - k) * 0.9 + foot * Math.tan(slope) * k * 0.1;
    const p: Placement = { id, variant, x, y: g.y - sink, z, yaw, nx, ny, nz, scale, tint: 0.86 + rnd() * 0.26, hue: rnd() * 2 - 1, rank: rnd() };
    out.push(p);
    occ.add(x, z, foot);
    return p;
  };

  const pickVariant = (r: ScatterRule | LineRule) => (Array.isArray(r.variants) ? r.variants[Math.floor(rnd() * r.variants.length)] : Math.floor(rnd() * info(r.id).variants));
  const scaleOf = (id: string, r?: { scale?: [number, number] }) => {
    const [a, b] = r?.scale ?? info(id).scale;
    return a + (b - a) * rnd();
  };
  /** Objet en longueur (le long de x) couché selon la route, sa face (+z) tournée vers elle. */
  const lineYaw = (s: Sample, side: number) => Math.atan2(-s.tz, s.tx) + (side > 0 ? Math.PI : 0);
  /** Cap qui tourne l'avant (+z) de l'objet vers la route. */
  const faceRoad = (s: Sample, side: number) => Math.atan2(-side * s.rx, -side * s.rz);

  // 1. Obstacles de la piste (rochers, bottes, cônes, troncs, panneaux) : la collision est déjà
  // dans la physique (Circuit) ; on remplace seulement leur dessin par les modèles de la bibliothèque.
  for (const pr of c.props) {
    const s = S[q.nearest(pr.x, pr.z)];
    const g = q.groundAt(pr.x, pr.z);
    const along = Math.atan2(s.tx, s.tz), line = Math.atan2(-s.tz, s.tx);
    const map: Record<string, [string, number, number, number]> = {
      rock: ['rocher', biomes[S.indexOf(s)] === 'neige' ? 3 : Math.floor(rnd() * 3), pr.size / 1.05, rnd() * 6.28],
      hay: ['botte_de_paille', 2, pr.size / 0.9, line],
      cone: ['signalisation', 0, pr.size / 0.5, rnd() * 6.28],
      log: ['debris', 4, pr.size / 0.42, along],
      sign: ['signalisation', 1, pr.size / 0.6, along + Math.PI],
    };
    const [id, variant, scale, yaw] = map[pr.kind];
    const inf = info(id);
    out.push({ id, variant, x: pr.x, y: g.y - inf.sink * scale, z: pr.z, yaw, nx: 0, ny: 1, nz: 0, scale, tint: 0.9 + rnd() * 0.15, hue: 0, rank: 0 });
    occ.add(pr.x, pr.z, inf.radius * scale);
  }

  // 2. Zones de spectateurs (spéciales) : sauts, crêtes, épingles, départ.
  if (rally) for (const z of spectatorZones(c)) placeSpectators(c, q, z, put, rnd, lineYaw, faceRoad);

  // 3. Panneaux de danger avant les virages serrés, chevrons à l'extérieur.
  if (rally) {
    for (let i = 0; i < N; i++) {
      const s = S[i], cu = Math.abs(s.curv);
      if (cu < 1 / 32 || Math.abs(S[(i + N - 1) % N].curv) >= 1 / 32) continue;
      const a = S[(i - 45 + N) % N];
      // Panneau à droite (côté de circulation), 90 m avant, face aux voitures qui arrivent.
      const v = biomes[i] === 'neige' || a.road === Surface.WetAsphalt ? 0 : 1;
      const off = q.edge((i - 45 + N) % N, 1) + 1.2;
      put('panneau', v, a.x + a.rx * off, a.z + a.rz * off, Math.atan2(-a.tx, -a.tz), 1);
      // Chevrons à l'extérieur du virage, tournés vers l'arrivée.
      const side = s.curv > 0 ? -1 : 1, b = S[(i + 6) % N], o = side * (q.edge((i + 6) % N, side) + 1.2);
      put('signalisation', 1, b.x + b.rx * o, b.z + b.rz * o, Math.atan2(-b.tx, -b.tz) + side * 0.5, 1);
    }
    // Poteau directionnel près du départ.
    const s = S[Math.floor(N * 0.985)], o = q.edge(Math.floor(N * 0.985), 1) + 2.5;
    put('poteau', 0, s.x + s.rx * o, s.z + s.rz * o, faceRoad(s, 1) + 0.6, 1);
  }

  // 4. Objets en ligne (barrières, clôtures, lampadaires) : par tronçons, le long de la route.
  for (let side = -1; side <= 1; side += 2)
    for (let i = 0; i < N; ) {
      const rules = rulesOf(biomes[i]).lines;
      let advanced = false;
      for (const r of rules) {
        // Un essai tous les 10 m : `perKm` tronçons par kilomètre en moyenne.
        if (rnd() > (r.perKm * 10) / 1000) continue;
        const len = r.run[0] + rnd() * (r.run[1] - r.run[0]);
        const v = pickVariant(r), seg = info(r.id).segment ?? r.spacing ?? 3;
        const step = r.spacing ?? seg;
        const d0 = r.offset[0] + rnd() * (r.offset[1] - r.offset[0]);
        let dist = 0, k = i;
        while (dist < len && k < i + 400) {
          const s = S[k % N];
          if (biomes[k % N] !== biomes[i]) break;
          const o = side * (q.edge(k % N, side) + d0);
          const p = put(r.id, v, s.x + s.rx * o, s.z + s.rz * o, r.facing === 'road' ? faceRoad(s, side) : lineYaw(s, side), 1, { minBeyond: 0.1 });
          // Élément couché selon la route : on l'incline comme la route (pente en long).
          if (p && r.facing !== 'road') {
            const nx = S[(k + 1) % N], pv = S[(k - 1 + N) % N];
            const slope = (nx.y - pv.y) / 4;
            p.nx = -s.tx * slope;
            p.nz = -s.tz * slope;
            p.ny = 1;
            const l = Math.hypot(p.nx, p.ny, p.nz);
            p.nx /= l;
            p.ny /= l;
            p.nz /= l;
          }
          k += Math.max(1, Math.round(step / 2));
          dist += step;
        }
        i = k + 10;
        advanced = true;
        break;
      }
      if (!advanced) i += 5;
    }

  // 5. Bords de route : herbes, pierres, débris, neige, buissons, rochers… selon le milieu.
  for (let i = 0; i < N; i++) {
    const s = S[i];
    const rules = rulesOf(biomes[i]).scatter;
    for (const side of [-1, 1])
      for (const r of rules) {
        // Nombre attendu sur ce pas de 2 m (règle donnée pour 100 m de bord).
        let n = (r.per100 * 2) / 100;
        while (n > 0) {
          if (rnd() >= Math.min(1, n)) break;
          n -= 1;
          const d = r.band[0] + Math.pow(rnd(), r.bias ?? 1) * (r.band[1] - r.band[0]);
          const o = side * (q.edge(i, side) + d), along = (rnd() - 0.5) * 2;
          const cx = s.x + s.rx * o + s.tx * along, cz = s.z + s.rz * o + s.tz * along;
          const count = r.cluster ? r.cluster[0] + Math.floor(rnd() * (r.cluster[1] - r.cluster[0] + 1)) : 1;
          for (let k = 0; k < count; k++) {
            const a = rnd() * 6.283, rr = k === 0 ? 0 : Math.sqrt(rnd()) * (r.spread ?? 2);
            const yaw = r.alongRoad ? lineYaw(s, side) + (rnd() - 0.5) * 0.3 : rnd() * 6.283;
            put(r.id, pickVariant(r), cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, yaw, scaleOf(r.id, r));
          }
        }
      }
  }

  // 6. Forêt de fond (et sapins enneigés en altitude), en bosquets : plus dense près de la piste.
  const trees = opts.trees ?? (rally ? 3600 : 2200);
  const { x0, z0, x1, z1 } = c.bounds;
  for (let tries = 0, n = 0; n < trees && tries < trees * 20; tries++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    const b = q.beyond(x, z);
    const d = b.beyond;
    if (d < (rally ? 2.5 : 7)) continue;
    const grove = Math.sin(x * 0.02) * Math.cos(z * 0.025);
    if (grove < -0.2 && rnd() < 0.75) continue;
    if (d > 170 && rnd() < 0.45) continue;
    const biome: Biome = b.sample >= 0 ? biomes[b.sample] : 'foret';
    const conifer = biome === 'neige' || rnd() < rulesOf(biome).conifers + grove * 0.3;
    const id = conifer ? 'sapin' : 'arbre';
    const variant = conifer ? (biome === 'neige' ? (rnd() < 0.75 ? 3 : Math.floor(rnd() * 3)) : Math.floor(rnd() * 3)) : Math.floor(rnd() * 3);
    if (put(id, variant, x, z, rnd() * 6.283, scaleOf(id), { maxSlope: 0.75 })) n++;
  }

  // 7. Brume : bancs dans les creux et sur les cols enneigés, jamais sur la route.
  if (rally)
    for (let i = 0; i < N; i += 30) {
      const s = S[i], prev = S[(i - 30 + N) % N], next = S[(i + 30) % N];
      const low = s.y < prev.y - 1.5 && s.y < next.y - 1.5;
      const cold = biomes[i] === 'neige';
      if (!low && !cold && rnd() > 0.06) continue;
      for (const side of [-1, 1]) {
        if (rnd() < 0.35) continue;
        const o = side * (q.edge(i, side) + 18 + rnd() * 50);
        put('brouillard', Math.floor(rnd() * 3), s.x + s.rx * o, s.z + s.rz * o, lineYaw(s, side), scaleOf('brouillard'), { minBeyond: 10, free: false, maxSlope: 1.2 });
      }
    }
  return out;
}

/** Où mettre du public : arêtes de saut, crêtes, épingles (au plus serré), et le départ. */
export function spectatorZones(c: Circuit): { sample: number; side: number; length: number }[] {
  const S = c.samples, N = S.length;
  const zones: { sample: number; side: number; length: number }[] = [];
  const near = (i: number) => zones.some((z) => Math.min(Math.abs(z.sample - i), N - Math.abs(z.sample - i)) < 160);
  for (const f of c.data.features ?? []) {
    if (f.kind !== 'jump' && f.kind !== 'crest') continue;
    const i = Math.round((c.posS(f.at) / c.length) * N) % N;
    if (!near(i)) zones.push({ sample: i, side: zones.length % 2 ? 1 : -1, length: 40 });
  }
  const order = S.map((s, i) => ({ i, k: Math.abs(s.curv) })).sort((a, b) => b.k - a.k);
  for (const { i, k } of order) {
    if (k < 1 / 45 || zones.length > Math.max(4, c.length / 700)) break;
    // Public à l'extérieur du virage (là où l'on voit les voitures arriver de face).
    if (!near(i)) zones.push({ sample: i, side: S[i].curv > 0 ? -1 : 1, length: 46 });
  }
  if (!near(15)) zones.push({ sample: 15, side: 1, length: 50 });
  return zones;
}

type Put = (id: string, variant: number, x: number, z: number, yaw: number, scale: number, opt?: { minBeyond?: number; free?: boolean; maxSlope?: number }) => Placement | null;

function placeSpectators(c: Circuit, q: TrackQuery, zone: { sample: number; side: number; length: number }, put: Put, rnd: () => number, lineYaw: (s: Sample, side: number) => number, faceRoad: (s: Sample, side: number) => number): void {
  const S = c.samples, N = S.length, side = zone.side;
  const half = Math.round(zone.length / 4);
  const at = (k: number) => S[(zone.sample + k + N) % N];
  const lateral = (k: number, d: number) => {
    const s = at(k), o = side * (q.edge((zone.sample + k + N) % N, side) + d);
    return { s, x: s.x + s.rx * o, z: s.z + s.rz * o };
  };
  // Barrières plastiques en première ligne (le public reste derrière).
  for (let k = -half; k <= half; k += 1) {
    const p = lateral(k, 1.6);
    put('barriere', 2, p.x, p.z, lineYaw(p.s, side), 1, { minBeyond: 0.5 });
  }
  // Public : petits groupes de 2 à 6, de 3 à 10 m derrière les barrières, tournés vers la route.
  for (let g = 0; g < Math.max(3, zone.length / 8); g++) {
    const k = Math.round((rnd() - 0.5) * 2 * half), n = 2 + Math.floor(rnd() * 5);
    const base = lateral(k, 3 + rnd() * 6);
    for (let m = 0; m < n; m++) {
      const a = rnd() * 6.283, r = 0.5 + rnd() * 1.6;
      const x = base.x + Math.cos(a) * r, z = base.z + Math.sin(a) * r;
      put('spectateur', Math.floor(rnd() * 8), x, z, faceRoad(base.s, side) + (rnd() - 0.5) * 0.9, 0.92 + rnd() * 0.16, { minBeyond: 2.6 });
    }
  }
  // Drapeaux, banderole, caisses, pneus, bottes, cônes.
  for (let f = 0; f < 3; f++) {
    const p = lateral(Math.round((rnd() - 0.5) * 2 * half), 10 + rnd() * 3);
    put('drapeau', Math.floor(rnd() * 3), p.x, p.z, faceRoad(p.s, side), 1);
  }
  const ban = lateral(0, 12);
  put('drapeau', 3, ban.x, ban.z, faceRoad(ban.s, side), 1);
  for (let k = 0; k < 2; k++) {
    const p = lateral(Math.round((rnd() - 0.5) * 2 * half), 11 + rnd() * 4);
    put('caisse', Math.floor(rnd() * 3), p.x, p.z, rnd() * 6.28, 1);
  }
  for (let k = 0; k < 3; k++) {
    const p = lateral(Math.round((rnd() - 0.5) * half), 0.6);
    put('botte_de_paille', rnd() < 0.5 ? 0 : 1, p.x, p.z, lineYaw(p.s, side), 1, { minBeyond: 0.4 });
  }
  const t = lateral(half + 2, 1);
  put('pneu', 2, t.x, t.z, lineYaw(t.s, side), 1);
  for (const k of [-half - 3, half + 3]) {
    const p = lateral(k, 0.6);
    put('signalisation', 0, p.x, p.z, 0, 1, { minBeyond: 0.4 });
  }
}
