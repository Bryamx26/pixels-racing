/**
 * Format de piste enregistrable (JSON), pensé pour un futur éditeur : tout ce qui fait une piste
 * est ici, sous forme de données. `Circuit` (circuit.ts) en tire la géométrie 3D, le sol
 * physique et les murs ; le rendu en tire les maillages.
 *
 * Les positions le long de la piste (zones de surface, bosses, sauts, obstacles) sont exprimées
 * en « unités de nœud » (`TrackPos`) : 4.5 = à mi-chemin entre le nœud 4 et le nœud 5. Quand
 * l'éditeur déplace un nœud, tout ce qui est posé autour suit ; quand il en insère un, les
 * fonctions d'édition ci-dessous décalent les positions.
 *
 * Ce module ne dépend ni de Three.js ni du DOM.
 */
import { surfaceId, Surface, SURFACES, type SurfaceId } from '../physics/ground';

export const TRACK_FORMAT = 'pixels-racing/track';
export const TRACK_VERSION = 1;

/** Position le long de la piste, en unités de nœud (voir plus haut). */
export type TrackPos = number;

/** Nœud du tracé : la ligne centrale passe par tous les nœuds (spline fermée). */
export interface TrackNode {
  /** Position (m) : x et z au sol, y = altitude. */
  x: number;
  z: number;
  y: number;
  /** Demi-largeur de la chaussée à ce nœud (m). Par défaut, celle de la piste. */
  width?: number;
  /** Largeur des dégagements (m) jusqu'aux murs. Par défaut 8. */
  run?: number;
  /** Dévers imposé (degrés, + = côté droit plus bas). Par défaut, dévers naturel selon le virage. */
  bank?: number;
}

/** Portion de piste d'une autre matière. `from` > `to` = la zone passe par la ligne de départ. */
export interface SurfaceZone {
  from: TrackPos;
  to: TrackPos;
  /** Numéro ou nom de la surface (« asphalte mouillé », « boue »…). */
  surface: SurfaceId | string;
  /** Chaussée (par défaut) ou bas-côtés. */
  part?: 'road' | 'verge';
}

/**
 * Relief local ajouté au profil en long, sur toute la largeur.
 * - bump : bosse en cloche ; dip : creux en cloche ;
 * - crest : crête (montée courte, descente plus longue) : la voiture s'allège ou décolle ;
 * - compression : fond de cuvette qui écrase les suspensions ;
 * - jump : tremplin (montée de plus en plus raide jusqu'à l'arête, réception en pente) ;
 * - waves : `count` ondulations régulières (tôle ondulée, « whoops »).
 */
export type FeatureKind = 'bump' | 'dip' | 'crest' | 'compression' | 'jump' | 'waves';

export interface TerrainFeature {
  kind: FeatureKind;
  /** Centre (arête pour un saut). */
  at: TrackPos;
  /** Longueur totale (m). */
  length: number;
  /** Hauteur (m, toujours positive : dip et compression creusent). */
  height: number;
  /** Nombre d'ondulations (waves). */
  count?: number;
}

export type PropKind = 'rock' | 'hay' | 'cone' | 'log' | 'sign';

/** Obstacle ou élément de décor posé au bord ou sur la piste. */
export interface TrackProp {
  kind: PropKind;
  at: TrackPos;
  /** Décalage latéral (m, + = à droite du centre). */
  offset: number;
  /** Taille (m), par défaut selon le type. */
  size?: number;
  /** La voiture le percute (par défaut : rochers, bottes et troncs oui ; cônes et panneaux non). */
  solid?: boolean;
}

export interface TrackData {
  format: typeof TRACK_FORMAT;
  version: number;
  name: string;
  /** circuit : enrobé, vibreurs, bacs à graviers ; rally : route bombée, accotements meubles, fossés. */
  style: 'circuit' | 'rally';
  /** Demi-largeur par défaut de la chaussée (m). */
  halfWidth: number;
  /** Matière de la chaussée hors zones (par défaut asphalte, ou terre en rallye). */
  road?: SurfaceId | string;
  nodes: TrackNode[];
  zones?: SurfaceZone[];
  features?: TerrainFeature[];
  props?: TrackProp[];
}

/** Ancienne description (liste de points [x, z, y, dégagement]) : toujours acceptée. */
export type Ctrl = [number, number, number, number?];
export interface CircuitDef {
  name: string;
  points: Ctrl[];
  halfWidth: number;
  rally?: boolean;
}

export function isTrackData(d: unknown): d is TrackData {
  return typeof d === 'object' && d !== null && (d as TrackData).format === TRACK_FORMAT;
}

/** Convertit l'ancienne description en piste au nouveau format (même géométrie). */
export function fromCircuitDef(def: CircuitDef): TrackData {
  return {
    format: TRACK_FORMAT,
    version: TRACK_VERSION,
    name: def.name,
    style: def.rally ? 'rally' : 'circuit',
    halfWidth: def.halfWidth,
    nodes: def.points.map(([x, z, y, run]) => (run === undefined ? { x, z, y } : { x, z, y, run })),
  };
}

export function toTrackData(d: TrackData | CircuitDef): TrackData {
  return isTrackData(d) ? d : fromCircuitDef(d);
}

// --- Validation -------------------------------------------------------------------------------

const FEATURES: FeatureKind[] = ['bump', 'dip', 'crest', 'compression', 'jump', 'waves'];
const PROPS: PropKind[] = ['rock', 'hay', 'cone', 'log', 'sign'];

/** Liste des problèmes d'une piste (vide = piste utilisable). Messages destinés à l'éditeur. */
export function validateTrack(t: TrackData): string[] {
  const err: string[] = [];
  const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (t.format !== TRACK_FORMAT) err.push('Ce fichier n’est pas une piste Pixels Racing');
  if (!(t.version >= 1 && t.version <= TRACK_VERSION)) err.push(`Version ${t.version} non prise en charge`);
  if (!t.name) err.push('La piste n’a pas de nom');
  if (t.style !== 'circuit' && t.style !== 'rally') err.push('Style inconnu (circuit ou rally)');
  if (!(t.halfWidth >= 2 && t.halfWidth <= 15)) err.push('Demi-largeur hors limites (2 à 15 m)');
  const n = t.nodes?.length ?? 0;
  if (n < 4) err.push('Il faut au moins 4 nœuds');
  t.nodes?.forEach((p, i) => {
    if (!fin(p.x) || !fin(p.y) || !fin(p.z)) err.push(`Nœud ${i} : coordonnées invalides`);
    if (p.width !== undefined && !(p.width >= 2 && p.width <= 15)) err.push(`Nœud ${i} : largeur hors limites`);
    if (p.bank !== undefined && !(Math.abs(p.bank) <= 25)) err.push(`Nœud ${i} : dévers hors limites (±25°)`);
    const q = t.nodes[(i + 1) % n];
    if (q && Math.hypot(q.x - p.x, q.z - p.z) < 3) err.push(`Nœuds ${i} et ${(i + 1) % n} trop proches`);
  });
  const inRange = (v: number) => fin(v) && v >= 0 && v <= n;
  const surf = (ref: SurfaceId | string | undefined, what: string) => {
    if (ref === undefined) return;
    try {
      surfaceId(ref);
    } catch {
      err.push(`${what} : surface inconnue « ${ref} »`);
    }
  };
  surf(t.road, 'Chaussée');
  t.zones?.forEach((z, i) => {
    if (!inRange(z.from) || !inRange(z.to)) err.push(`Zone ${i} : position hors de la piste`);
    surf(z.surface, `Zone ${i}`);
  });
  t.features?.forEach((f, i) => {
    if (!FEATURES.includes(f.kind)) err.push(`Relief ${i} : type inconnu`);
    if (!inRange(f.at)) err.push(`Relief ${i} : position hors de la piste`);
    if (!(f.length >= 4 && f.length <= 400)) err.push(`Relief ${i} : longueur hors limites (4 à 400 m)`);
    if (!(f.height > 0 && f.height <= 12)) err.push(`Relief ${i} : hauteur hors limites (0 à 12 m)`);
  });
  t.props?.forEach((p, i) => {
    if (!PROPS.includes(p.kind)) err.push(`Objet ${i} : type inconnu`);
    if (!inRange(p.at) || !fin(p.offset)) err.push(`Objet ${i} : position invalide`);
  });
  return err;
}

// --- Enregistrement ---------------------------------------------------------------------------

/** Texte JSON de la piste (les surfaces sont enregistrées par leur nom : lisible et stable). */
export function serializeTrack(t: TrackData): string {
  const name = (ref: SurfaceId | string) => (typeof ref === 'number' ? SURFACES[ref]?.name ?? ref : ref);
  const out: TrackData = { ...t, road: t.road === undefined ? undefined : name(t.road), zones: t.zones?.map((z) => ({ ...z, surface: name(z.surface) })) };
  return JSON.stringify(out, null, 1);
}

/** Lit une piste enregistrée ; lève une erreur lisible si elle est invalide. */
export function parseTrack(json: string): TrackData {
  let d: unknown;
  try {
    d = JSON.parse(json);
  } catch {
    throw new Error('Fichier illisible (JSON invalide)');
  }
  if (!isTrackData(d)) throw new Error('Ce fichier n’est pas une piste Pixels Racing');
  const err = validateTrack(d);
  if (err.length) throw new Error(err.join('\n'));
  return d;
}

// --- Édition (pour l'éditeur) : chaque fonction rend une nouvelle piste ---------------------------

const clone = (t: TrackData): TrackData => JSON.parse(JSON.stringify(t)) as TrackData;

/** Décale les positions situées après `at` de `by` unités (insertion ou suppression de nœud). */
function shift(t: TrackData, at: number, by: number): void {
  const f = (p: number) => (p > at ? Math.max(at, p + by) : p);
  t.zones?.forEach((z) => ((z.from = f(z.from)), (z.to = f(z.to))));
  t.features?.forEach((x) => (x.at = f(x.at)));
  t.props?.forEach((x) => (x.at = f(x.at)));
}

/** Insère un nœud après l'indice `after` (ajouter un virage). Les objets posés plus loin suivent. */
export function insertNode(t: TrackData, after: number, node: TrackNode): TrackData {
  const r = clone(t);
  r.nodes.splice(after + 1, 0, { ...node });
  shift(r, after, 1);
  return r;
}

export function removeNode(t: TrackData, index: number): TrackData {
  const r = clone(t);
  r.nodes.splice(index, 1);
  shift(r, index, -1);
  return r;
}

/** Modifie un nœud (déplacer, changer la hauteur, la largeur, le dévers). */
export function updateNode(t: TrackData, index: number, patch: Partial<TrackNode>): TrackData {
  const r = clone(t);
  Object.assign(r.nodes[index], patch);
  return r;
}

export function addZone(t: TrackData, z: SurfaceZone): TrackData {
  const r = clone(t);
  (r.zones ??= []).push({ ...z });
  return r;
}

export function addFeature(t: TrackData, f: TerrainFeature): TrackData {
  const r = clone(t);
  (r.features ??= []).push({ ...f });
  return r;
}

export function addProp(t: TrackData, p: TrackProp): TrackData {
  const r = clone(t);
  (r.props ??= []).push({ ...p });
  return r;
}

type ListKey = 'zones' | 'features' | 'props';
type Item<K extends ListKey> = NonNullable<TrackData[K]>[number];

/** Modifie une zone, un relief ou un objet. */
export function updateItem<K extends ListKey>(t: TrackData, list: K, index: number, patch: Partial<Item<K>>): TrackData {
  const r = clone(t);
  const arr = r[list] as Item<K>[] | undefined;
  if (arr?.[index]) Object.assign(arr[index], patch);
  return r;
}

/** Retire une zone, un relief ou un objet. */
export function removeItem(t: TrackData, list: ListKey, index: number): TrackData {
  const r = clone(t);
  r[list]?.splice(index, 1);
  if (r[list]?.length === 0) delete r[list];
  return r;
}

/** Change les réglages généraux (nom, style, largeur, chaussée). */
export function updateTrack(t: TrackData, patch: Partial<Pick<TrackData, 'name' | 'style' | 'halfWidth' | 'road'>>): TrackData {
  const r = clone(t);
  Object.assign(r, patch);
  if (patch.road === undefined && 'road' in patch) delete r.road;
  return r;
}

// --- Profils des reliefs ------------------------------------------------------------------------

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Hauteur ajoutée par un relief à la distance `d` (m, signée) de son centre. Fonction pure,
 * partagée par la construction de la piste et par les tests.
 */
export function featureHeight(f: TerrainFeature, d: number): number {
  const L = f.length, h = f.height;
  switch (f.kind) {
    case 'bump':
    case 'dip': {
      if (Math.abs(d) >= L / 2) return 0;
      const v = 0.5 * (1 + Math.cos((2 * Math.PI * d) / L));
      return f.kind === 'bump' ? h * v : -h * v;
    }
    case 'crest': {
      // Montée sur 40 % de la longueur, redescente plus douce sur 60 %.
      const up = 0.4 * L, down = 0.6 * L;
      if (d <= -up || d >= down) return 0;
      return h * (d < 0 ? smoothstep(1 + d / up) : 1 - smoothstep(d / down));
    }
    case 'compression': {
      const x = Math.abs(d) / (L / 2);
      return x >= 1 ? 0 : -h * (1 - smoothstep(x));
    }
    case 'jump': {
      // Montée de plus en plus raide jusqu'à l'arête (d = 0), puis réception qui redescend.
      const up = 0.4 * L, down = 0.6 * L;
      if (d <= -up || d >= down) return 0;
      if (d <= 0) {
        const t = 1 + d / up;
        return h * t * t;
      }
      return h * (1 - smoothstep(d / down));
    }
    case 'waves': {
      if (Math.abs(d) >= L / 2) return 0;
      const n = Math.max(1, Math.round(f.count ?? 4));
      const t = d / L + 0.5;
      return h * 0.5 * (1 - Math.cos(2 * Math.PI * n * t));
    }
  }
}

/** Surface de chaussée par défaut d'un style. */
export function defaultRoad(t: TrackData): SurfaceId {
  return t.road !== undefined ? surfaceId(t.road) : t.style === 'rally' ? Surface.Dirt : Surface.Asphalt;
}

/** La position `p` (unités de nœud) est-elle dans la zone ? */
export function inZone(z: SurfaceZone, p: number): boolean {
  return z.from <= z.to ? p >= z.from && p < z.to : p >= z.from || p < z.to;
}
