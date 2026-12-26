/**
 * Fantôme du meilleur temps du joueur (contre-la-montre) : la position et l'orientation de sa
 * voiture vingt fois par seconde, gardées dans le navigateur, puis rejouées sur une voiture
 * « marionnette » (une Vehicle jamais simulée, que l'on pose à chaque image).
 */
import { Quat, V3 } from '../physics/math';
import type { Vehicle } from '../physics/vehicle';

const RATE = 20;
const KEY = 'pixels-racing.ghost.';
/** Valeurs par image : x, y, z, quaternion (4), vitesse (pour la rotation des roues). */
const STRIDE = 8;

export interface GhostRun {
  t: number;
  frames: Float32Array;
}

export class GhostRecorder {
  private data: number[] = [];
  private next = 0;

  reset(): void {
    this.data = [];
    this.next = 0;
  }

  /** `clock` : temps de course (s) ; une image tous les 1/20 s. */
  record(clock: number, car: Vehicle): void {
    if (clock < 0) return;
    while (clock >= this.next) {
      const p = car.pos, q = car.rot;
      this.data.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, car.speed);
      this.next += 1 / RATE;
    }
  }

  finish(t: number): GhostRun {
    return { t, frames: Float32Array.from(this.data) };
  }
}

export function loadGhost(key: string): GhostRun | null {
  try {
    const raw = localStorage.getItem(KEY + key);
    if (!raw) return null;
    const { t, b } = JSON.parse(raw) as { t: number; b: string };
    const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
    const frames = new Float32Array(bytes.buffer);
    return frames.length >= STRIDE && t > 0 ? { t, frames } : null;
  } catch {
    return null;
  }
}

export function saveGhost(key: string, run: GhostRun): void {
  try {
    const bytes = new Uint8Array(run.frames.buffer, run.frames.byteOffset, run.frames.byteLength);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    localStorage.setItem(KEY + key, JSON.stringify({ t: run.t, b: btoa(s) }));
  } catch {
    /* stockage plein ou navigation privée : le fantôme n'est pas gardé */
  }
}

/** Pose la marionnette à l'instant `clock` du fantôme (interpolé entre deux images). */
export function poseGhost(run: GhostRun, clock: number, puppet: Vehicle): boolean {
  const n = run.frames.length / STRIDE;
  const f = Math.max(0, Math.min(n - 1.001, clock * RATE));
  const i = Math.floor(f), k = f - i;
  const a = i * STRIDE, b = Math.min(n - 1, i + 1) * STRIDE, F = run.frames;
  const lerp = (o: number) => F[a + o] + (F[b + o] - F[a + o]) * k;
  puppet.pos = new V3(lerp(0), lerp(1), lerp(2));
  // Quaternions voisins : interpolation linéaire puis normalisation (assez juste à 20 Hz).
  const sgn = F[a + 3] * F[b + 3] + F[a + 4] * F[b + 4] + F[a + 5] * F[b + 5] + F[a + 6] * F[b + 6] < 0 ? -1 : 1;
  const q = new Quat(
    F[a + 3] + (sgn * F[b + 3] - F[a + 3]) * k,
    F[a + 4] + (sgn * F[b + 4] - F[a + 4]) * k,
    F[a + 5] + (sgn * F[b + 5] - F[a + 5]) * k,
    F[a + 6] + (sgn * F[b + 6] - F[a + 6]) * k,
  );
  puppet.rot = q.normalizeSelf();
  const v = lerp(7);
  puppet.vel = puppet.forward.scale(v);
  for (const w of puppet.wheels) {
    w.angle += (v / puppet.spec.tyre.radius) / 60;
    w.contact = true;
  }
  return clock * RATE < n;
}

const REF = 'pixels-racing.refs.';
/** Temps de référence d'une épreuve : meilleur temps réalisé par niveau de pilote IA (s). */
export function loadRefs(key: string): Partial<Record<string, number>> {
  try {
    return JSON.parse(localStorage.getItem(REF + key) ?? '{}') as Partial<Record<string, number>>;
  } catch {
    return {};
  }
}
export function saveRef(key: string, level: string, t: number): void {
  const refs = loadRefs(key);
  if (refs[level] !== undefined && refs[level]! <= t) return;
  refs[level] = t;
  try {
    localStorage.setItem(REF + key, JSON.stringify(refs));
  } catch {
    /* rien */
  }
}
