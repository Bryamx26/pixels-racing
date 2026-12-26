/**
 * Mondes créés avec l'éditeur, gardés dans le navigateur (localStorage).
 *
 * Un monde = une piste au format de trackData.ts, avec un identifiant et ses dates. Tous les
 * mondes sont rangés sous une seule clé, en JSON, les surfaces écrites par leur nom
 * (serializeTrack) : un monde enregistré reste lisible si de nouvelles surfaces arrivent.
 *
 * L'épreuve choisie dans les réglages (`settings.event`) vaut soit un circuit intégré
 * (« valdorage »…), soit `monde:<id>` pour un monde de l'éditeur.
 *
 * Ce module ne dépend ni de Three.js ni du DOM : le stockage est passé en paramètre (tests).
 */
import { CIRCUITS, CRETES, VAL_DORAGE, type CircuitDef, type CircuitId } from './circuit';
import { TROIS_VALLEES } from './stages/troisVallees';
import { CAUSSE } from './stages/causse';
import { LACETS } from './stages/lacets';
import { COL_BLANC } from './stages/colBlanc';
import { isTrackData, parseTrack, serializeTrack, toTrackData, TRACK_FORMAT, TRACK_VERSION, validateTrack, type TrackData } from './trackData';

export const WORLDS_KEY = 'pixels-racing.worlds';
export const WORLD_PREFIX = 'monde:';

/** Épreuve : circuit intégré ou monde de l'éditeur. */
export type EventId = CircuitId | `${typeof WORLD_PREFIX}${string}`;

export interface SavedWorld {
  id: string;
  track: TrackData;
  /** Dates (ms depuis 1970). */
  created: number;
  updated: number;
}

/** Ce dont le magasin a besoin du stockage (localStorage, ou un faux dans les tests). */
export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

const store = (): KeyValue | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // stockage interdit (réglages du navigateur)
  }
};

/** Tous les mondes enregistrés, du plus récemment modifié au plus ancien. Un monde abîmé est ignoré. */
export function listWorlds(kv: KeyValue | null = store()): SavedWorld[] {
  let raw: unknown;
  try {
    raw = JSON.parse(kv?.getItem(WORLDS_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: SavedWorld[] = [];
  for (const w of raw as { id?: unknown; track?: unknown; created?: unknown; updated?: unknown }[]) {
    if (typeof w?.id !== 'string' || !isTrackData(w.track)) continue;
    if (validateTrack(w.track).length) continue;
    out.push({ id: w.id, track: w.track, created: Number(w.created) || 0, updated: Number(w.updated) || 0 });
  }
  return out.sort((a, b) => b.updated - a.updated);
}

export function getWorld(id: string, kv: KeyValue | null = store()): SavedWorld | null {
  return listWorlds(kv).find((w) => w.id === id) ?? null;
}

function writeAll(worlds: SavedWorld[], kv: KeyValue | null): void {
  if (!kv) throw new Error('Ce navigateur n’autorise pas l’enregistrement (navigation privée ?)');
  const text = `[${worlds.map((w) => `{"id":${JSON.stringify(w.id)},"created":${w.created},"updated":${w.updated},"track":${serializeTrack(w.track)}}`).join(',')}]`;
  try {
    kv.setItem(WORLDS_KEY, text);
  } catch {
    throw new Error('Plus de place dans ce navigateur : exporte des mondes puis supprime-les');
  }
}

/** Enregistre (crée ou remplace) un monde ; lève une erreur lisible si c'est impossible. */
export function saveWorld(w: SavedWorld, kv: KeyValue | null = store()): SavedWorld {
  const saved = { ...w, updated: Date.now() };
  const all = listWorlds(kv).filter((x) => x.id !== w.id);
  writeAll([saved, ...all], kv);
  return saved;
}

export function deleteWorld(id: string, kv: KeyValue | null = store()): void {
  writeAll(
    listWorlds(kv).filter((w) => w.id !== id),
    kv,
  );
}

/** Nouveau monde (pas encore enregistré) à partir d'une piste. */
export function makeWorld(track: TrackData): SavedWorld {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  return { id, track: JSON.parse(JSON.stringify(track)) as TrackData, created: now, updated: now };
}

/** Nom libre dans la liste : « Mon monde », « Mon monde 2 »… */
export function freeName(base: string, kv: KeyValue | null = store()): string {
  const names = new Set(listWorlds(kv).map((w) => w.track.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

// --- Modèles de départ ---------------------------------------------------------------------------

/** Boucle simple de ~1,2 km sur le plat : point de départ d'un monde vierge. */
export function blankTrack(name = 'Mon monde'): TrackData {
  const nodes = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // Ovale un peu allongé, parcouru dans le même sens que les circuits du jeu.
    nodes.push({ x: Math.round(Math.cos(a) * 240), z: Math.round(Math.sin(a) * 130), y: 0 });
  }
  return { format: TRACK_FORMAT, version: TRACK_VERSION, name, style: 'circuit', halfWidth: 6, nodes };
}

export interface Template {
  id: string;
  label: string;
  make: () => TrackData;
}

const copy = (src: TrackData | CircuitDef, name: string) => () => ({ ...JSON.parse(JSON.stringify(toTrackData(src))), name }) as TrackData;

export const TEMPLATES: Template[] = [
  { id: 'blank', label: 'Boucle vierge', make: () => blankTrack() },
  { id: 'valdorage', label: 'Copie de Val d’Orage', make: copy(VAL_DORAGE, 'Val d’Orage modifié') },
  { id: 'cretes', label: 'Copie des Crêtes', make: copy(CRETES, 'Crêtes modifiées') },
  { id: 'vallees', label: 'Copie des Trois Vallées', make: copy(TROIS_VALLEES, 'Trois Vallées modifiées') },
  { id: 'causse', label: 'Copie du Causse', make: copy(CAUSSE, 'Causse modifié') },
  { id: 'lacets', label: 'Copie des Lacets', make: copy(LACETS, 'Lacets modifiés') },
  { id: 'colblanc', label: 'Copie du Col Blanc', make: copy(COL_BLANC, 'Col Blanc modifié') },
];

// --- Épreuves ------------------------------------------------------------------------------------

export const isWorldEvent = (e: string): e is `${typeof WORLD_PREFIX}${string}` => e.startsWith(WORLD_PREFIX);
export const worldEvent = (id: string): EventId => `${WORLD_PREFIX}${id}`;

/**
 * Piste d'une épreuve. Un monde supprimé ou abîmé redonne Val d'Orage (`missing` = vrai) :
 * le jeu démarre toujours.
 */
export function eventTrack(event: string, kv: KeyValue | null = store()): { track: TrackData | CircuitDef; world: SavedWorld | null; missing: boolean } {
  if (isWorldEvent(event)) {
    const world = getWorld(event.slice(WORLD_PREFIX.length), kv);
    return world ? { track: world.track, world, missing: false } : { track: VAL_DORAGE, world: null, missing: true };
  }
  const builtIn = (CIRCUITS as Record<string, TrackData | CircuitDef>)[event];
  return { track: builtIn ?? VAL_DORAGE, world: null, missing: !builtIn };
}

/** Empreinte courte d'une piste : les records d'un monde repartent de zéro quand on le modifie. */
export function trackHash(t: TrackData): string {
  const s = serializeTrack({ ...t, name: '' });
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Lit un fichier de piste importé et en fait un nouveau monde (non enregistré). */
export function importWorld(json: string, kv: KeyValue | null = store()): SavedWorld {
  const t = parseTrack(json);
  return makeWorld({ ...t, name: freeName(t.name, kv) });
}
