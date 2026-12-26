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
import { noise2, Surface } from '../../physics/ground';
import { Circuit, KERB_W, type Sample } from '../../track/circuit';
import { seeded } from '../../render/noise';
import { rulesOf, type Biome, type LineRule, type ScatterRule } from './biomes';
import { info } from './catalogue';
import { pickSpecies, settingFor, SPECIES, type Setting, type Species } from './ambiances';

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
  /** Nombre d'arbres visés (forêt) ; par défaut celui du cadre d'ambiance. */
  trees?: number;
  seed?: number;
  /** Cadre d'ambiance (par défaut celui de l'épreuve : ambiances.ts). */
  setting?: Setting;
}

/**
 * Bois et clairières : > 0 dans un bois. Massifs de la taille du cadre (`forest.patch`), part du
 * sol boisé `forest.cover`. Même carte pour le placement, la brume et les rayons de soleil.
 */
export function forestMask(st: Setting): (x: number, z: number) => number {
  const f = 1 / st.forest.patch;
  return (x, z) => noise2(x * f + 11.3, z * f - 7.1) * 0.62 + noise2(x * f * 2.3 + 3.1, z * f * 2.3) * 0.26 + noise2(x * f * 6.1, z * f * 6.1 - 5) * 0.12 + st.forest.cover;
}

/**
 * Dégagement de visibilité (m au-delà du bord) à l'intérieur des virages : rien de haut (arbre,
 * buisson) ne doit cacher la sortie. Flèche de la corde de 55 m (L² / 8R), bornée à 16 m,
 * étendue sur ±20 m autour du virage. Index : [0] côté gauche (u < 0), [1] côté droit.
 */
export function sightClearance(c: Circuit): [Float32Array, Float32Array] {
  const S = c.samples, N = S.length;
  const raw: [Float32Array, Float32Array] = [new Float32Array(N), new Float32Array(N)];
  for (let i = 0; i < N; i++) {
    const k = Math.abs(S[i].curv);
    if (k < 1 / 400) continue;
    raw[S[i].curv > 0 ? 1 : 0][i] = Math.min(16, (55 * 55 * k) / 8);
  }
  const out: [Float32Array, Float32Array] = [new Float32Array(N), new Float32Array(N)];
  for (let side = 0; side < 2; side++)
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let d = -10; d <= 10; d++) m = Math.max(m, raw[side][(i + d + N) % N] * (1 - Math.abs(d) / 14));
      out[side][i] = m;
    }
  return out;
}

/** Puits de lumière (rayons de soleil) : clairières et trouées des bois, près de la route. */
export interface ShaftSpot {
  x: number;
  y: number;
  z: number;
  /** Largeur et hauteur du rayon (m), intensité relative. */
  width: number;
  height: number;
  power: number;
}

/** Tout le décor d'une piste. Déterministe : même piste, même décor. */
export function placeEnvironment(c: Circuit, opts: PlaceOptions = {}): Placement[] {
  const q = new TrackQuery(c);
  const rnd = seeded(opts.seed ?? 7001);
  const occ = new Occupancy();
  const st = opts.setting ?? settingFor(c);
  const sight = sightClearance(c);
  const wood = forestMask(st);
  const out: Placement[] = [];
  const S = c.samples, N = S.length;
  const biomes = S.map((s) => biomeOf(c, s));
  const rally = c.def.rally === true;
  // Départ, stands et tribune d'un circuit : on n'y met rien.
  const reserved = (x: number, z: number, d: number) => !rally && z > -45 && z < 45 && x > -330 && x < 200 && d < 46;

  /** Pose un objet si l'endroit convient ; renvoie la pose ou null. */
  const put = (id: string, variant: number, x: number, z: number, yaw: number, scale: number, opt: PutOptions = {}): Placement | null => {
    const inf = info(id);
    const foot = inf.radius * scale;
    const b = q.beyond(x, z);
    // Emprise au sol, et houppier ou bras au-dessus (la moitié : il peut déborder un peu sur l'accotement).
    const clear = Math.max(foot, (inf.reach ?? 0) * scale * 0.5);
    if (b.beyond < clear + (opt.minBeyond ?? 0.3)) return null;
    // Ce qui est haut (arbres, buissons) laisse voir la sortie des virages.
    if (opt.tall && b.sample >= 0 && b.beyond < clear + sight[b.u < 0 ? 0 : 1][b.sample]) return null;
    if (reserved(x, z, b.beyond)) return null;
    const { x0, z0, x1, z1 } = c.bounds;
    if (x < x0 + 6 || x > x1 - 6 || z < z0 + 6 || z > z1 - 6) return null;
    if (opt.free !== false && !occ.free(x, z, foot)) return null;
    const g = q.groundAt(x, z, Math.max(0.4, Math.min(1.5, foot)));
    const slope = Math.acos(Math.min(1, g.ny));
    if (slope > (opt.maxSlope ?? inf.maxSlope ?? 0.6)) return null;
    // Orientation : droit, épouse la pente, ou entre les deux.
    const k = inf.align === 'ground' ? 1 : inf.align === 'lean' ? 0.5 : 0;
    let nx = g.nx * k, ny = 1 - k + g.ny * k, nz = g.nz * k;
    const l = Math.hypot(nx, ny, nz);
    nx /= l;
    ny /= l;
    nz /= l;
    // Enfoncement : de base, plus la moitié du dénivelé sous l'emprise de ce qui ne suit pas la pente.
    const sink = inf.level ? inf.sink : inf.sink * scale + foot * Math.tan(slope) * (1 - k) * 0.9 + foot * Math.tan(slope) * k * 0.1;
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

  // 2. Zones de spectateurs (spéciales) : sauts, crêtes, épingles, départ ; décor de départ ;
  // rubalise des zones dangereuses et postes de commissaires.
  if (rally) {
    startArea(c, q, put, lineYaw, faceRoad);
    for (const z of spectatorZones(c)) placeSpectators(c, q, z, put, rnd, lineYaw, faceRoad);
    dangerZones(c, q, put, rnd, lineYaw, faceRoad);
  }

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
            put(r.id, pickVariant(r), cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, yaw, scaleOf(r.id, r), { tall: r.id === 'buisson' });
          }
        }
      }
  }

  // 6. Forêt : bois et clairières (forestMask), essences du cadre, troncs espacés, lisières plus
  // basses, sous-bois près de la route ; quelques arbres épars dans les prés.
  const F = st.forest;
  const target = opts.trees ?? F.trees;
  const canopy = new Occupancy();
  const { x0, z0, x1, z1 } = c.bounds;
  const edgeMin = rally ? F.edge : 7;
  /** Essence posée (asset, variante) selon le milieu : neige → résineux, souvent enneigés, aucun feuillu. */
  const speciesAt = (biome: Biome, sp: Species): readonly [string, number] => {
    if (biome === 'neige') {
      // Feuillus en hiver : on les remplace par des résineux (le modèle porte ses feuilles).
      if (SPECIES[sp][0] === 'arbre') return rnd() < 0.8 ? SPECIES.sapinNeige : SPECIES.epicea;
      if (sp === 'epicea' || sp === 'epiceaHaut') return rnd() < 0.55 ? SPECIES.sapinNeige : SPECIES[sp];
    } else if (sp === 'sapinNeige') return SPECIES.epicea;
    return SPECIES[sp];
  };
  /** Rayon d'espacement des troncs (m) : les grands arbres prennent plus de place. */
  const crownOf = (sp: Species, scale: number) => F.spacing * 0.5 * scale * (sp === 'chene' ? 1.35 : sp === 'jeune' || sp === 'sapinJeune' ? 0.65 : sp === 'peuplier' ? 0.7 : sp === 'pin' ? 0.9 : 1);
  const plant = (x: number, z: number, sp: Species, scale: number, biome: Biome, spacing = true): Placement | null => {
    const [id, variant] = speciesAt(biome, sp);
    const r = crownOf(sp, scale);
    if (spacing && !canopy.free(x, z, r)) return null;
    const p = put(id, variant, x, z, rnd() * 6.283, scale, { maxSlope: 0.75, tall: true });
    if (p) canopy.add(x, z, r);
    return p;
  };
  for (let tries = 0, n = 0; n < target && tries < target * 14; tries++) {
    let x: number, z: number;
    if (rnd() < F.corridor) {
      // Près de la route : là où on les voit, et de plus en plus clairsemés en s'éloignant.
      const i = Math.floor(rnd() * N), s = S[i], side = rnd() < 0.5 ? -1 : 1;
      const o = side * (q.edge(i, side) + edgeMin + Math.pow(rnd(), 1.35) * 140);
      x = s.x + s.rx * o + s.tx * (rnd() - 0.5) * 2;
      z = s.z + s.rz * o + s.tz * (rnd() - 0.5) * 2;
    } else {
      x = x0 + rnd() * (x1 - x0);
      z = z0 + rnd() * (z1 - z0);
    }
    const b = q.beyond(x, z);
    if (b.beyond < edgeMin) continue;
    const m = wood(x, z);
    const biome: Biome = b.sample >= 0 ? biomes[b.sample] : 'foret';
    if (m <= 0) {
      // Pré : un arbre épars de temps en temps, plutôt un grand feuillu bien étalé.
      if (rnd() > F.open) continue;
      if (plant(x, z, pickSpecies(st, rnd(), rnd() < 0.25), 1 + rnd() * 0.35, biome)) n++;
      continue;
    }
    // Lisière (bord du bois) : arbres jeunes et bouleaux, buissons ; cœur du bois : toutes essences.
    const edge = m < 0.07;
    const sp: Species = edge && rnd() < 0.55 ? (rnd() < 0.5 ? 'jeune' : rnd() < 0.5 ? 'bouleau' : 'sapinJeune') : pickSpecies(st, rnd());
    const scale = (edge ? 0.7 : 0.8) + rnd() * 0.45;
    const p = plant(x, z, sp, scale, biome);
    if (!p) continue;
    n++;
    // Sous-bois près de la route : buissons et fougères au pied, branches mortes.
    if (b.beyond < 70 && rnd() < (edge ? 0.6 : 0.3)) {
      const a = rnd() * 6.283, r = 1.6 + rnd() * 2.2;
      const snowy = biome === 'neige';
      if (edge || rnd() < 0.5) put(snowy ? 'neige' : 'buisson', snowy ? 0 : Math.floor(rnd() * 3), x + Math.cos(a) * r, z + Math.sin(a) * r, rnd() * 6.283, snowy ? 0.5 + rnd() * 0.4 : 0.7 + rnd() * 0.5, { tall: !snowy });
      else put('herbe', snowy ? 1 : rnd() < 0.5 ? 0 : 2, x + Math.cos(a) * r, z + Math.sin(a) * r, rnd() * 6.283, 0.9 + rnd() * 0.5);
      if (rnd() < 0.25) put('debris', biome === 'neige' || SPECIES[sp][0] === 'sapin' ? 2 : rnd() < 0.5 ? 0 : 1, x + Math.cos(a + 2) * r, z + Math.sin(a + 2) * r, rnd() * 6.283, 1);
    }
  }

  // Arbres remarquables : un grand arbre isolé à l'extérieur de certains virages (repère visuel).
  if (rally)
    for (let i = 0, last = -999; i < N; i++) {
      const k = Math.abs(S[i].curv);
      if (k < 1 / 70 || k < Math.abs(S[(i + N - 1) % N].curv) || k < Math.abs(S[(i + 1) % N].curv) || i - last < 50) continue;
      last = i;
      if (rnd() > st.specimens) continue;
      const s = S[i], side = s.curv > 0 ? -1 : 1, o = side * (q.edge(i, side) + 5 + rnd() * 9);
      const sp: Species = biomes[i] === 'neige' ? 'sapinNeige' : st.id === 'montagne' ? (rnd() < 0.6 ? 'pin' : 'epiceaHaut') : rnd() < 0.7 ? 'chene' : 'frene';
      plant(s.x + s.rx * o, s.z + s.rz * o, sp, 1.2 + rnd() * 0.25, biomes[i], false);
    }

  // Haies de bocage (campagne, collines) : buissons serrés et un arbre de temps en temps, dans les prés.
  if (st.hedges > 0)
    for (let side = -1; side <= 1; side += 2)
      for (let i = 0; i < N; i += 5) {
        if (rnd() > (st.hedges * 10) / 1000) continue;
        const len = 80 + rnd() * 170, d0 = 14 + rnd() * 30;
        for (let k = 0, dist = 0; dist < len; k++, dist += 2.4) {
          const j = (i + Math.round(dist / 2)) % N, s = S[j];
          const o = side * (q.edge(j, side) + d0 + Math.sin(dist * 0.05) * 1.5);
          const x = s.x + s.rx * o, z = s.z + s.rz * o;
          if (wood(x, z) > 0.05 || biomes[j] === 'neige') continue;
          if (k % 6 === 3 && rnd() < 0.55) plant(x, z, rnd() < 0.45 ? 'peuplier' : rnd() < 0.6 ? 'chene' : 'frene', 0.85 + rnd() * 0.35, biomes[j], false);
          else put('buisson', rnd() < 0.6 ? 0 : 1, x + (rnd() - 0.5), z + (rnd() - 0.5), rnd() * 6.283, 0.95 + rnd() * 0.5, { tall: true });
        }
        i += Math.round(len / 2);
      }

  // 7. Brume : bancs dans les creux et sur les cols enneigés, nappes basses dans les bois ; jamais sur la route.
  if (rally)
    for (let i = 0; i < N; i += 30) {
      const s = S[i], prev = S[(i - 30 + N) % N], next = S[(i + 30) % N];
      const low = s.y < prev.y - 1.5 && s.y < next.y - 1.5;
      const cold = biomes[i] === 'neige';
      for (const side of [-1, 1]) {
        const o = side * (q.edge(i, side) + 18 + rnd() * 50);
        const x = s.x + s.rx * o, z = s.z + s.rz * o;
        const inWood = wood(x, z) > 0.1;
        const chance = (low || cold ? 0.65 : 0.04) * Math.min(1.6, st.mist) + (inWood ? 0.22 * st.mist : 0);
        if (rnd() > chance) continue;
        put('brouillard', inWood && rnd() < 0.6 ? 1 : Math.floor(rnd() * 3), x, z, lineYaw(s, side), scaleOf('brouillard') * (inWood ? 0.8 : 1), { minBeyond: 10, free: false, maxSlope: 1.2 });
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

interface PutOptions {
  minBeyond?: number;
  free?: boolean;
  maxSlope?: number;
  /** Objet haut (arbre, buisson) : respecte le dégagement de visibilité des virages. */
  tall?: boolean;
}

type Put = (id: string, variant: number, x: number, z: number, yaw: number, scale: number, opt?: PutOptions) => Placement | null;
type Yaw = (s: Sample, side: number) => number;

/** Commissaires (variantes de l'asset spectateur, jamais tirées pour le public). */
const MARSHAL = [8, 9];

/** Ruban de balisage le long de la route, de l'échantillon i0 à i1, à `d` m au-delà du bord. */
function tape(c: Circuit, q: TrackQuery, put: Put, lineYaw: Yaw, i0: number, i1: number, side: number, d: number, variant: number): number {
  const S = c.samples, N = S.length;
  let n = 0;
  // Un élément = 4 m (2 échantillons), posé au milieu de son tronçon.
  for (let k = i0; k < i1; k += 2) {
    const j = ((k % N) + N) % N, s = S[j], o = side * (q.edge(j, side) + d);
    if (put('rubalise', variant, s.x + s.rx * o + s.tx, s.z + s.rz * o + s.tz, lineYaw(s, side), 1, { minBeyond: 0.1, free: false })) n++;
  }
  return n;
}

/**
 * Départ d'une spéciale : drapeaux plume des deux côtés de la ligne, panneau jaune de contrôle
 * horaire avant, damier d'arrivée sur la ligne, stop après ; le portique est dessiné par trackView.
 * Rien sur la chaussée : la grille de départ reste libre.
 */
function startArea(c: Circuit, q: TrackQuery, put: Put, lineYaw: Yaw, faceRoad: Yaw): void {
  const S = c.samples, N = S.length;
  const at = (k: number) => ((k % N) + N) % N;
  const pose = (k: number, side: number, d: number) => {
    const i = at(k), s = S[i], o = side * (q.edge(i, side) + d);
    return { s, x: s.x + s.rx * o, z: s.z + s.rz * o };
  };
  for (let k = -24, f = 0; k <= 24; k += 3, f++)
    for (const side of [-1, 1]) {
      const p = pose(k, side, 3.4);
      put('drapeau', f % 3, p.x, p.z, faceRoad(p.s, side), 1, { minBeyond: 1.5 });
    }
  // Panneaux face aux voitures qui arrivent (avant de la planche vers −t).
  const face = (s: Sample) => Math.atan2(-s.tx, -s.tz);
  const ctl = pose(-32, 1, 1.6);
  put('controle', 0, ctl.x, ctl.z, face(ctl.s), 1, { minBeyond: 0.4 });
  const fin = pose(-1, -1, 1.6);
  put('controle', 1, fin.x, fin.z, face(fin.s), 1, { minBeyond: 0.4 });
  const stop = pose(70, 1, 1.6);
  put('controle', 2, stop.x, stop.z, face(stop.s), 1, { minBeyond: 0.4 });
  // Rubalise de part et d'autre de la zone de départ, derrière les drapeaux.
  for (const side of [-1, 1]) tape(c, q, put, lineYaw, -30, 30, side, 4.6, 0);
}

/**
 * Zones dangereuses : rubalise « zone interdite » à l'extérieur des virages serrés et après les
 * sauts ; postes de commissaires (un ou deux, tournés vers la route) tous les 800 m environ.
 */
function dangerZones(c: Circuit, q: TrackQuery, put: Put, rnd: () => number, lineYaw: Yaw, faceRoad: Yaw): void {
  const S = c.samples, N = S.length;
  for (let i = 0, last = -999; i < N; i++) {
    const k = Math.abs(S[i].curv);
    if (k < 1 / 38 || i - last < 40 || k < Math.abs(S[(i + 1) % N].curv)) continue;
    last = i;
    tape(c, q, put, lineYaw, i - 10, i + 14, S[i].curv > 0 ? -1 : 1, 3.2, 2);
  }
  for (const f of c.data.features ?? []) {
    if (f.kind !== 'jump') continue;
    const i = Math.round((c.posS(f.at) / c.length) * N) % N;
    for (const side of [-1, 1]) tape(c, q, put, lineYaw, i + 4, i + 26, side, 3, 2);
  }
  for (let i = 160; i < N - 120; i += 380 + Math.floor(rnd() * 120)) {
    const side = rnd() < 0.5 ? -1 : 1, s = S[i];
    for (let m = 0; m < 1 + (rnd() < 0.5 ? 1 : 0); m++) {
      const o = side * (q.edge(i, side) + 3.2 + m * 1.2);
      put('spectateur', MARSHAL[m % 2], s.x + s.rx * o + s.tx * m * 1.3, s.z + s.rz * o + s.tz * m * 1.3, faceRoad(s, side) + (rnd() - 0.5) * 0.6, 1, { minBeyond: 2.4 });
    }
    const o = side * (q.edge(i, side) + 5.5);
    put('caisse', 0, s.x + s.rx * o + s.tx * 2, s.z + s.rz * o + s.tz * 2, rnd() * 6.28, 0.8);
  }
}

/** Rayons de soleil : dans les bois et à leurs lisières, de 4 à 40 m du bord, tous les ~16 m. */
export function lightShaftSpots(c: Circuit, st: Setting = settingFor(c), seed = 91): ShaftSpot[] {
  if (st.shafts <= 0) return [];
  const q = new TrackQuery(c), wood = forestMask(st), rnd = seeded(seed);
  const S = c.samples, N = S.length, out: ShaftSpot[] = [];
  for (let i = 0; i < N; i += 8)
    for (const side of [-1, 1]) {
      if (rnd() > 0.55 * st.shafts) continue;
      const s = S[i], o = side * (q.edge(i, side) + 4 + rnd() * 36);
      const x = s.x + s.rx * o, z = s.z + s.rz * o;
      const m = wood(x, z);
      if (m < 0.02 || q.beyond(x, z).beyond < 3) continue;
      out.push({ x, y: q.heightAt(x, z).y, z, width: 1.4 + rnd() * 2.6, height: 10 + rnd() * 9, power: (0.5 + rnd() * 0.5) * Math.min(1, 0.4 + m * 2) });
    }
  return out;
}

function placeSpectators(c: Circuit, q: TrackQuery, zone: { sample: number; side: number; length: number }, put: Put, rnd: () => number, lineYaw: Yaw, faceRoad: Yaw): void {
  const S = c.samples, N = S.length, side = zone.side;
  const half = Math.round(zone.length / 4);
  const at = (k: number) => S[(zone.sample + k + N) % N];
  const lateral = (k: number, d: number) => {
    const s = at(k), o = side * (q.edge((zone.sample + k + N) % N, side) + d);
    return { s, x: s.x + s.rx * o, z: s.z + s.rz * o };
  };
  // Barrières plastiques en première ligne, rubalise juste derrière (le public reste au-delà).
  for (let k = -half; k <= half; k += 1) {
    const p = lateral(k, 1.6);
    put('barriere', 2, p.x, p.z, lineYaw(p.s, side), 1, { minBeyond: 0.5 });
  }
  tape(c, q, put, lineYaw, zone.sample - half - 3, zone.sample + half + 3, side, 2.5, 0);
  // Un commissaire à chaque bout de la zone, et le panneau « zone public ».
  for (const [k, v] of [[-half - 4, 8], [half + 4, 9]]) {
    const p = lateral(k, 2.6);
    put('spectateur', v, p.x, p.z, faceRoad(p.s, side) + (rnd() - 0.5) * 0.5, 1, { minBeyond: 2.4 });
  }
  const sign = lateral(-half - 7, 3);
  put('controle', 3, sign.x, sign.z, faceRoad(sign.s, side), 0.8, { minBeyond: 1 });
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
