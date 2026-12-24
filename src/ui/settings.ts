import { G29_DEFAULT, type WheelConfig } from '../input/controls';
import { DEFAULT_ASSISTS, type Assists } from '../physics/vehicle';

/** Réglages du joueur, gardés dans le navigateur. */
export interface Settings {
  assists: Assists;
  wheel: WheelConfig;
  ffbStrength: number;
  ffbInvert: boolean;
  fov: number;
  resolution: number;
  shadows: boolean;
  volume: number;
}

const KEY = 'pixels-racing.settings.v2';

export function defaultSettings(): Settings {
  return {
    assists: { ...DEFAULT_ASSISTS },
    wheel: { ...G29_DEFAULT },
    ffbStrength: 70,
    ffbInvert: false,
    fov: 58,
    resolution: 100,
    shadows: true,
    volume: 80,
  };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    return { ...d, ...s, assists: { ...d.assists, ...s.assists }, wheel: { ...d.wheel, ...s.wheel } };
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
