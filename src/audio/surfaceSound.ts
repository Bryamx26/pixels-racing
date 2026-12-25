/**
 * Ce qu'une surface fait entendre sous un pneu. Comme pour les traces (surfaceFx.ts), ce sont des
 * gains : c'est le travail réel du pneu (vitesse de roulement, glisse, charge) qui décide du volume.
 * Une surface peut donner les siens dans son champ `sound` ; sinon ils sont déduits de sa nature.
 */
import { Surface, SURFACES, type SurfaceId } from '../physics/ground';

export interface SurfaceSound {
  /** Crissement de la gomme (sols durs et secs) 0..1. */
  squeal: number;
  /** Bruit de roulement (air chassé des sculptures) 0..1 et sa bande principale (Hz). */
  roll: number;
  rollHz: number;
  /** Grains écrasés ou projetés (cailloux, terre, neige) 0..1, leur couleur (Hz) et leur durée (ms). */
  grit: number;
  gritHz: number;
  gritMs: number;
  /** Cailloux qui frappent les passages de roue et le plancher 0..1. */
  stones: number;
  /** Eau chassée par le pneu 0..1. */
  spray: number;
  /** Sol mou qui colle et aspire (boue) 0..1. */
  squelch: number;
  /** Écart typique entre les bosses (m) : le grain de la route vibre à vitesse / écart. */
  bumpM: number;
}

const S = (o: Partial<SurfaceSound>): SurfaceSound => ({ squeal: 0, roll: 0, rollHz: 900, grit: 0, gritHz: 1500, gritMs: 4, stones: 0, spray: 0, squelch: 0, bumpM: 0.5, ...o });

/** Valeurs des surfaces du jeu, réglées d'après des prises de son de rallye et de circuit. */
const BUILTIN: Record<number, SurfaceSound> = {
  [Surface.Asphalt]: S({ squeal: 1, roll: 1, rollHz: 950 }),
  [Surface.Kerb]: S({ squeal: 0.9, roll: 1.2, rollHz: 700, bumpM: 0.6 }),
  [Surface.Grass]: S({ roll: 0.35, rollHz: 1800, grit: 0.25, gritHz: 900, gritMs: 9, stones: 0.05, bumpM: 1.2 }),
  [Surface.Gravel]: S({ roll: 0.3, rollHz: 600, grit: 1, gritHz: 2300, gritMs: 3, stones: 1, bumpM: 0.8 }),
  [Surface.Concrete]: S({ squeal: 0.95, roll: 1.15, rollHz: 1100, bumpM: 0.4 }),
  [Surface.Dirt]: S({ roll: 0.35, rollHz: 500, grit: 0.55, gritHz: 1100, gritMs: 6, stones: 0.35, bumpM: 0.9 }),
  [Surface.WetAsphalt]: S({ squeal: 0.2, roll: 0.9, rollHz: 1300, spray: 1 }),
  [Surface.RallyGravel]: S({ roll: 0.3, rollHz: 600, grit: 0.85, gritHz: 1900, gritMs: 3.5, stones: 0.8, bumpM: 0.7 }),
  [Surface.Mud]: S({ roll: 0.2, rollHz: 300, grit: 0.2, gritHz: 500, gritMs: 12, squelch: 1, spray: 0.3, bumpM: 1.5 }),
  [Surface.Sand]: S({ roll: 0.25, rollHz: 2500, grit: 0.7, gritHz: 3200, gritMs: 1.5, stones: 0.05, bumpM: 1.2 }),
  [Surface.Snow]: S({ roll: 0.2, rollHz: 1500, grit: 0.8, gritHz: 1400, gritMs: 10, stones: 0.02, bumpM: 1 }),
  [Surface.Ice]: S({ squeal: 0.1, roll: 0.45, rollHz: 2200, grit: 0.1, gritHz: 4000, gritMs: 2 }),
  [Surface.DustyAsphalt]: S({ squeal: 0.7, roll: 0.95, rollHz: 1000, grit: 0.35, gritHz: 2600, gritMs: 2.5, stones: 0.3 }),
};

const cache: SurfaceSound[] = [];

export function surfaceSound(id: SurfaceId): SurfaceSound {
  const s = SURFACES[id];
  if (s?.sound) return s.sound;
  if (BUILTIN[id] && id <= Surface.DustyAsphalt) return BUILTIN[id];
  // Surface ajoutée (éditeur, registerSurface) : déduite de ses propriétés physiques.
  const loose = s?.loose ?? 0, water = s?.water ?? 0, rough = s?.rough ?? 0, stiff = s?.stiffness ?? 1;
  return (cache[id] ??= S({
    squeal: (1 - loose) * Math.max(0.1, 1 - water * 2.3),
    roll: 1 - 0.7 * loose,
    rollHz: 900 + water * 1200,
    grit: loose * Math.min(1, 0.3 + rough * 1.5),
    gritHz: (600 + rough * 3000) * stiff,
    gritMs: 3 + (1 - stiff) * 10,
    stones: loose * rough * 1.6,
    spray: s?.look?.wet ?? water * 2,
    squelch: loose * (s?.sink ?? 0) * 15,
    bumpM: 0.5 + loose * 0.5,
  }));
}

/** Table complète, envoyée une fois au processeur audio. */
export function surfaceSounds(): SurfaceSound[] {
  return SURFACES.map((_, i) => surfaceSound(i as SurfaceId));
}
