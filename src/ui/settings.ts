import { G29_DEFAULT, type WheelConfig } from '../input/controls';
import { coarsePointer, TOUCH_DEFAULT, type TouchConfig } from '../input/touch';
import { DEFAULT_TUNING, type FfbTuning } from '../input/ffbSignal';
import type { Ambiance, Quality } from '../render/scene';
import { DEFAULT_ASSISTS, type Assists } from '../physics/vehicle';

/** Réglages du joueur, gardés dans le navigateur. */
export interface Settings {
  assists: Assists;
  wheel: WheelConfig;
  ffb: FfbTuning;
  touch: TouchConfig;
  ffbInvert: boolean;
  /** Sens du moteur déjà vérifié sur ce volant. */
  ffbChecked: boolean;
  fov: number;
  resolution: number;
  quality: Quality;
  ambiance: Ambiance;
  volume: number;
}

const KEY = 'pixels-racing.settings.v2';

export function defaultSettings(): Settings {
  return {
    assists: { ...DEFAULT_ASSISTS },
    wheel: { ...G29_DEFAULT },
    ffb: { ...DEFAULT_TUNING },
    touch: { ...TOUCH_DEFAULT },
    ffbInvert: false,
    ffbChecked: false,
    fov: 58,
    resolution: 100,
    // Téléphone ou tablette : on démarre léger, le joueur peut monter ensuite.
    quality: coarsePointer() ? 'low' : 'high',
    ambiance: 'afternoon',
    volume: 80,
  };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    return { ...d, ...s, assists: { ...d.assists, ...s.assists }, wheel: { ...d.wheel, ...s.wheel }, ffb: { ...d.ffb, ...s.ffb }, touch: { ...d.touch, ...s.touch } };
  } catch {
    return d;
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
export function loadBest(track: string): number | null {
  const v = Number(localStorage.getItem(BEST + track));
  return v > 0 ? v : null;
}
export function saveBest(track: string, t: number): void {
  try {
    localStorage.setItem(BEST + track, String(t));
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
