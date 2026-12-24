/** Noms affichés, couleurs du plan et valeurs de départ des éléments de l'éditeur. */
import { SURFACES, type SurfaceId } from '../physics/ground';
import type { FeatureKind, PropKind, TerrainFeature } from '../track/trackData';

export const FEATURE_NAMES: Record<FeatureKind, string> = {
  bump: 'Bosse',
  dip: 'Creux',
  crest: 'Crête',
  compression: 'Compression',
  jump: 'Saut',
  waves: 'Ondulations',
};

/** Ce que fait chaque relief, en une ligne. */
export const FEATURE_HINTS: Record<FeatureKind, string> = {
  bump: 'Bosse en cloche : la suspension se comprime puis se détend.',
  dip: 'Creux en cloche : la voiture plonge puis remonte.',
  crest: 'Montée courte, descente longue : la voiture s’allège ou décolle.',
  compression: 'Fond de cuvette qui écrase les suspensions.',
  jump: 'Tremplin : décollage à l’arête, réception en pente.',
  waves: 'Tôle ondulée : une série de petites bosses régulières.',
};

/** Valeurs de départ : longueur (m), hauteur (m), ondulations. */
export const FEATURE_DEFAULTS: Record<FeatureKind, Omit<TerrainFeature, 'kind' | 'at'>> = {
  bump: { length: 16, height: 0.6 },
  dip: { length: 16, height: 0.6 },
  crest: { length: 40, height: 2.5 },
  compression: { length: 30, height: 1.5 },
  jump: { length: 26, height: 1.8 },
  waves: { length: 40, height: 0.15, count: 8 },
};

export const PROP_NAMES: Record<PropKind, string> = {
  rock: 'Rocher',
  hay: 'Botte de paille',
  cone: 'Cône',
  log: 'Tronc',
  sign: 'Panneau',
};

/** Taille d'origine (m) et obstacle percuté ou non : mêmes valeurs que le circuit. */
export const PROP_DEFAULTS: Record<PropKind, { size: number; solid: boolean }> = {
  rock: { size: 1.1, solid: true },
  hay: { size: 0.9, solid: true },
  cone: { size: 0.35, solid: false },
  log: { size: 0.5, solid: true },
  sign: { size: 0.6, solid: false },
};

export const PROP_COLORS: Record<PropKind, string> = { rock: '#9a948c', hay: '#e2c15b', cone: '#ff7a2f', log: '#8a5a32', sign: '#ffffff' };

/** Surfaces proposées dans l'éditeur (le vibreur est posé seul par le circuit). */
export function editableSurfaces(): { id: SurfaceId; name: string }[] {
  return SURFACES.map((s, id) => ({ id, name: s.name })).filter((s) => s.name !== 'vibreur');
}

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const BASE: Record<string, [number, number, number]> = {
  asphalt: [0.3, 0.3, 0.33],
  dirt: [0.52, 0.4, 0.27],
  kerb: [0.8, 0.2, 0.2],
  grass: [0.27, 0.46, 0.2],
};

/** Couleur d'une surface sur le plan, tirée de son apparence au rendu. */
export function surfaceColor(id: SurfaceId): string {
  const look = SURFACES[id]?.look;
  let c: [number, number, number] = look?.color ? [...look.color] : [...(BASE[look?.base ?? 'asphalt'] ?? BASE.asphalt)];
  if (look?.tint) c = [c[0] * look.tint[0], c[1] * look.tint[1], c[2] * look.tint[2]];
  if (look?.wet) c = [c[0] * (1 - 0.35 * look.wet), c[1] * (1 - 0.3 * look.wet), c[2] * (1 - 0.1 * look.wet) + 0.08 * look.wet];
  const mix = (to: [number, number, number], k: number) => (c = [c[0] + (to[0] - c[0]) * k, c[1] + (to[1] - c[1]) * k, c[2] + (to[2] - c[2]) * k]);
  if (look?.snow) mix([0.94, 0.96, 1], look.snow);
  if (look?.gloss) mix([0.72, 0.86, 0.98], 0.6 * look.gloss);
  const v = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255);
  return `rgb(${v(c[0])},${v(c[1])},${v(c[2])})`;
}
