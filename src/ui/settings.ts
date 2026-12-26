import { defaultEffects, type EffectFlags } from '../render/effects';
import type { CarId } from '../cars';
import type { EventId } from '../track/worlds';
import { mergeBindings, type Bindings } from '../input/bindings';
import { DEFAULT_PEDALS, G29_DEFAULT, type PedalTuning, type WheelConfig } from '../input/controls';
import { coarsePointer, TOUCH_DEFAULT, type TouchConfig } from '../input/touch';
import { DEFAULT_TUNING, type FfbTuning } from '../input/ffbSignal';
import type { Ambiance, Quality } from '../render/scene';
import { DEFAULT_ASSISTS, type Assists } from '../physics/vehicle';
import { OPACITY, type ThemeId } from './themes';
import { decodeLap, encodeLap, type BestLap } from './telemetry';
import { DEFAULT_RACE, type RaceConfig } from '../race/race';

/** Réglages du joueur, gardés dans le navigateur. */
export interface Settings {
  assists: Assists;
  wheel: WheelConfig;
  ffb: FfbTuning;
  touch: TouchConfig;
  ffbInvert: boolean;
  /** Affiche en conduite les forces au volant, par origine. */
  showForces: boolean;
  /** Sens du moteur déjà vérifié sur ce volant. */
  ffbChecked: boolean;
  fov: number;
  resolution: number;
  quality: Quality;
  ambiance: Ambiance;
  volume: number;
  /** Sensibilité de direction (1 = 1:1). */
  sensitivity: number;
  pedals: PedalTuning;
  bindings: Bindings;
  /** Limite affichée au tableau de bord (km/h) ; 0 = aucune. */
  speedLimit: number;
  /** Couleur de carrosserie de chaque voiture. */
  paints: Record<CarId, string>;
  /** Couleur de l'interface. */
  theme: ThemeId;
  /** Opacité des panneaux en piste (%). */
  opacity: number;
  /** Mode libre : ni chrono, ni record. */
  free: boolean;
  /** Voiture choisie au garage. */
  car: CarId;
  /** Épreuve : circuit, spéciale de rallye ou monde de l'éditeur (`monde:<id>`). */
  event: EventId;
  /** Le copilote lit ses notes à voix haute (spéciales de rallye). */
  coDriverVoice: boolean;
  /** Dernière course contre l'IA réglée (adversaires, niveau, tours, place sur la grille). */
  race: RaceConfig;
  /** Interrupteurs des effets du rendu réaliste (render/effects.ts). */
  effects: EffectFlags;
}

/** Peintures du garage, par voiture ; la première est celle d'origine. */
export const PAINTS: Record<CarId, { name: string; color: string }[]> = {
  tempete: [
    { name: 'Bleu orage', color: '#0c4fdc' },
    { name: 'Violet', color: '#6a34d6' },
    { name: 'Rouge', color: '#c4231b' },
    { name: 'Gris nuit', color: '#3a3a42' },
  ],
  rafale: [
    { name: 'Gris acier', color: '#8a8c92' },
    { name: 'Rouge', color: '#b3120e' },
    { name: 'Vert', color: '#0f7a34' },
    { name: 'Bleu', color: '#0c46b8' },
    { name: 'Jaune', color: '#e8b400' },
    { name: 'Orange', color: '#e0540a' },
    { name: 'Blanc', color: '#eceded' },
    { name: 'Noir', color: '#101113' },
  ],
};

const KEY = 'pixels-racing.settings.v2';

export function defaultSettings(): Settings {
  return {
    assists: { ...DEFAULT_ASSISTS },
    wheel: { ...G29_DEFAULT },
    ffb: { ...DEFAULT_TUNING },
    touch: { ...TOUCH_DEFAULT },
    ffbInvert: false,
    showForces: false,
    ffbChecked: false,
    fov: 58,
    resolution: 100,
    // Téléphone ou tablette : on démarre léger, le joueur peut monter ensuite.
    quality: coarsePointer() ? 'low' : 'high',
    ambiance: 'afternoon',
    volume: 80,
    sensitivity: 1,
    pedals: { ...DEFAULT_PEDALS },
    bindings: mergeBindings(),
    speedLimit: 130,
    paints: { tempete: PAINTS.tempete[0].color, rafale: PAINTS.rafale[0].color },
    theme: 'lavande',
    opacity: OPACITY.default,
    free: false,
    car: 'tempete',
    event: 'valdorage',
    coDriverVoice: true,
    // Sur téléphone, moins d'adversaires : chacun a sa physique complète.
    race: { ...DEFAULT_RACE, opponents: coarsePointer() ? 3 : DEFAULT_RACE.opponents },
    effects: defaultEffects(),
  };
}

/**
 * Volant enregistré avant l'arrivée de la réparation : le frein à main n'avait pas de bouton.
 * On lui donne ✕ et la réparation □, sauf si le joueur a déjà mis autre chose sur ces boutons.
 */
function upgradeWheel(d: WheelConfig, saved?: Partial<WheelConfig>): WheelConfig {
  const w = { ...d, ...saved };
  if (!saved || saved.repairButton !== undefined) return w;
  const used = (b: number) => (Object.keys(w) as (keyof WheelConfig)[]).some((k) => k.endsWith('Button') && w[k] === b) || w.gearButtons.includes(b);
  if (w.handbrakeButton < 0 && !used(d.handbrakeButton)) w.handbrakeButton = d.handbrakeButton;
  w.repairButton = -1;
  if (!used(d.repairButton)) w.repairButton = d.repairButton;
  return w;
}

/** Complète des réglages enregistrés (même anciens) avec les valeurs d'origine. */
export function mergeSettings(raw: string | null, d: Settings): Settings {
  try {
    // `paint` : ancien réglage, quand seule la Tempête se peignait.
    const { paint, ...s } = JSON.parse(raw ?? '{}') as Partial<Settings> & { paint?: string };
    return {
      ...d,
      ...s,
      assists: { ...d.assists, ...s.assists },
      paints: { ...d.paints, ...(paint ? { tempete: paint } : {}), ...s.paints },
      wheel: upgradeWheel(d.wheel, s.wheel),
      ffb: { ...d.ffb, ...s.ffb },
      touch: { ...d.touch, ...s.touch },
      pedals: { ...d.pedals, ...s.pedals },
      bindings: mergeBindings(s.bindings),
      race: { ...d.race, ...s.race },
      effects: { ...d.effects, ...s.effects },
    };
  } catch {
    return d;
  }
}

export function loadSettings(): Settings {
  try {
    return mergeSettings(localStorage.getItem(KEY), defaultSettings());
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* navigation privée : tant pis */
  }
}

const BEST = 'pixels-racing.best.';
const TRACE = 'pixels-racing.trace.';
/** Record et sa trace ; un ancien record sans trace reste valable (lap = null). */
export function loadBest(track: string, size: number): { t: number | null; lap: BestLap | null } {
  try {
    const v = Number(localStorage.getItem(BEST + track));
    const t = v > 0 ? v : null;
    const lap = decodeLap(localStorage.getItem(TRACE + track), size);
    return { t, lap: lap && t !== null && Math.abs(lap.t - t) < 0.002 ? lap : null };
  } catch {
    return { t: null, lap: null };
  }
}
export function saveBest(track: string, lap: BestLap): void {
  try {
    localStorage.setItem(BEST + track, String(lap.t));
    localStorage.setItem(TRACE + track, encodeLap(lap));
  } catch {
    /* rien */
  }
}

export function formatTime(t: number | null): string {
  if (t === null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
