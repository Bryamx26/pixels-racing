/**
 * Les pilotes IA : quatre niveaux, trois styles de conduite et une grille de pilotes fictifs.
 * Un pilote = un niveau (ce qu'il sait faire) × un style (comment il s'en sert).
 */

export type Level = 'debutant' | 'intermediaire' | 'expert' | 'elite';
export type Style = 'agressif' | 'prudent' | 'propre';
/** Difficulté d'une course : un niveau pour tous, ou un plateau mélangé. */
export type Difficulty = Level | 'mixte';

export const LEVELS: Level[] = ['debutant', 'intermediaire', 'expert', 'elite'];
export const LEVEL_NAMES: Record<Level, string> = { debutant: 'Débutant', intermediaire: 'Intermédiaire', expert: 'Expert', elite: 'Élite' };
export const STYLE_NAMES: Record<Style, string> = { agressif: 'Agressif', prudent: 'Prudent', propre: 'Trajectoires propres' };

/** Ce qu'un pilote sait faire. */
export interface Skill {
  /** Part de l'adhérence exploitée en virage et au freinage. */
  corner: number;
  brake: number;
  /** Vitesse dans les reliefs (sauts, crêtes) par rapport à l'annonce du copilote. */
  bold: number;
  /** Erreurs par minute de course (freinage tardif, sortie large, levée de pied, blocage). */
  errors: number;
  /** Envie de dépasser (0..1) et fermeté en défense (0..1). */
  aggression: number;
  defence: number;
  /** Écart à la trajectoire idéale (m) : un débutant n'est jamais deux fois au même endroit. */
  noise: number;
  /** Écart tenu derrière une voiture (s). */
  gap: number;
  /** Temps de réaction au départ (s) et vitesse des mains au volant (fraction de tour par s). */
  reaction: number;
  hands: number;
  /** Contre-braquage quand l'arrière glisse. */
  counter: number;
  /** Ce que le pilote gagne en apprenant le circuit, au plus (part de l'adhérence). */
  learn: number;
  /** Antipatinage branché. */
  tcs: boolean;
}

const BASE: Record<Level, Skill> = {
  debutant: { corner: 0.8, brake: 0.72, bold: 0.85, errors: 1.6, aggression: 0.15, defence: 0.2, noise: 0.7, gap: 1.1, reaction: 0.45, hands: 1.7, counter: 0.35, learn: 0.02, tcs: true },
  intermediaire: { corner: 0.88, brake: 0.83, bold: 0.95, errors: 0.7, aggression: 0.4, defence: 0.45, noise: 0.4, gap: 0.8, reaction: 0.3, hands: 2.2, counter: 0.45, learn: 0.03, tcs: true },
  expert: { corner: 0.94, brake: 0.92, bold: 1, errors: 0.28, aggression: 0.7, defence: 0.7, noise: 0.2, gap: 0.55, reaction: 0.22, hands: 2.7, counter: 0.55, learn: 0.035, tcs: false },
  elite: { corner: 0.98, brake: 0.97, bold: 1.05, errors: 0.12, aggression: 0.75, defence: 0.8, noise: 0.1, gap: 0.45, reaction: 0.17, hands: 3.1, counter: 0.6, learn: 0.04, tcs: false },
};

/** Le style modifie le niveau sans le changer : un prudent freine plus tôt, un agressif plus tard. */
export function skillOf(level: Level, style: Style): Skill {
  const s = { ...BASE[level] };
  if (style === 'agressif') {
    s.aggression = Math.min(1, s.aggression + 0.25);
    s.defence = Math.min(1, s.defence + 0.2);
    s.brake += 0.02;
    s.gap *= 0.75;
    s.errors *= 1.25;
  } else if (style === 'prudent') {
    s.aggression = Math.max(0.05, s.aggression - 0.2);
    s.defence *= 0.5;
    s.brake -= 0.03;
    s.corner -= 0.01;
    s.gap *= 1.35;
    s.errors *= 0.8;
  } else {
    s.noise *= 0.5;
    s.errors *= 0.6;
    s.corner += 0.005;
  }
  return s;
}

export interface DriverProfile {
  name: string;
  /** Trois lettres pour le classement. */
  tag: string;
  number: number;
  /** Couleur de carrosserie. */
  paint: string;
  style: Style;
}

/** Pilotes fictifs (aucune personne réelle). */
export const ROSTER: DriverProfile[] = [
  { name: 'Léa Marchetti', tag: 'MAR', number: 7, paint: '#c4231b', style: 'agressif' },
  { name: 'Hugo Ferrand', tag: 'FER', number: 12, paint: '#e8b400', style: 'propre' },
  { name: 'Nina Duval', tag: 'DUV', number: 3, paint: '#0f7a34', style: 'prudent' },
  { name: 'Théo Brassac', tag: 'BRA', number: 21, paint: '#e0540a', style: 'agressif' },
  { name: 'Sofia Lindqvist', tag: 'LIN', number: 9, paint: '#eceded', style: 'propre' },
  { name: 'Malik Ouedraogo', tag: 'OUE', number: 44, paint: '#6a34d6', style: 'prudent' },
  { name: 'Camille Roux', tag: 'ROU', number: 17, paint: '#101113', style: 'propre' },
  { name: 'Enzo Valsecchi', tag: 'VAL', number: 5, paint: '#0c46b8', style: 'agressif' },
];

/** Plateau de `count` pilotes pour une difficulté : niveau commun, ou mélange du débutant à l'élite. */
export function field(count: number, difficulty: Difficulty, seed = 1): { profile: DriverProfile; level: Level }[] {
  const rng = mulberry(seed);
  const pool = ROSTER.slice();
  // Mélange stable : même graine, même plateau.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count).map((profile, i) => ({
    profile,
    level: difficulty === 'mixte' ? LEVELS[Math.min(3, Math.floor((i * 4) / Math.max(1, count)))] : difficulty,
  }));
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
