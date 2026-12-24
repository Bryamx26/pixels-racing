/**
 * Chronométrage et télémétrie : tours, trois secteurs, vitesse et temps à chaque point du
 * circuit. Module pur (ni page ni Three.js), testé sous Node.
 */

/** Meilleur tour complet, avec de quoi tracer sa courbe et comparer le tour en cours. */
export interface BestLap {
  t: number;
  /** Temps écoulé à la fin des secteurs 1 et 2 (s). */
  splits: number[];
  /** Temps (s) et vitesse (km/h) à chaque point du circuit. */
  time: Float32Array;
  speed: Float32Array;
}

/** Tour terminé et compté. */
export interface LapDone {
  t: number;
  best: boolean;
}

export const SECTORS = 3;

export class LapTimer {
  /** Point du circuit le plus proche (−1 : inconnu), numéro du tour, temps du tour (s). */
  idx = -1;
  n = 0;
  t = 0;
  running = false;
  /** Tour non compté (remise en piste). */
  invalid = false;
  /** Mode libre : ni chrono, ni record. */
  free = false;
  last: number | null = null;
  best: number | null = null;
  bestLap: BestLap | null = null;
  splits: number[] = [];
  trace: Float32Array;
  speed: Float32Array;
  private halfway = false;

  constructor(readonly size: number) {
    this.trace = new Float32Array(size).fill(NaN);
    this.speed = new Float32Array(size).fill(NaN);
  }

  /** Retour à la grille : tout repart de zéro, sauf le dernier temps et le record. */
  reset(): void {
    this.idx = -1;
    this.n = 0;
    this.running = false;
    this.clear();
  }

  private clear(): void {
    this.t = 0;
    this.invalid = false;
    this.halfway = false;
    this.splits = [];
    this.trace.fill(NaN);
    this.speed.fill(NaN);
  }

  /** Secteur d'un point du circuit (0, 1 ou 2). */
  sector(idx = this.idx): number {
    return Math.min(SECTORS - 1, Math.max(0, Math.floor((idx * SECTORS) / this.size)));
  }

  /**
   * Avance le chrono. `idx` : point du circuit le plus proche ; `kmh` : vitesse affichée.
   * Renvoie le tour s'il vient d'être bouclé et compté.
   */
  update(dt: number, idx: number, kmh: number): LapDone | null {
    const prev = this.idx;
    this.idx = idx;
    if (this.free) return null;
    if (this.running) this.t += dt;
    if (prev < 0) return null;
    const N = this.size;
    if (idx > N * 0.45 && idx < N * 0.55) this.halfway = true;
    if (this.running && isNaN(this.trace[idx])) {
      this.trace[idx] = this.t;
      this.speed[idx] = kmh;
    }
    // Fin d'un secteur : première fois qu'on passe dans le suivant.
    if (this.running && this.splits.length < SECTORS - 1 && this.sector(idx) === this.splits.length + 1 && this.sector(prev) === this.splits.length) this.splits.push(this.t);
    // Ligne franchie vers l'avant.
    let done: LapDone | null = null;
    if (prev > N - 40 && idx < 40) {
      if (this.running && this.halfway && !this.invalid) {
        this.last = this.t;
        const best = this.best === null || this.t < this.best;
        if (best) {
          this.best = this.t;
          this.bestLap = { t: this.t, splits: [...this.splits], time: fill(this.trace, this.t), speed: fill(this.speed) };
        }
        done = { t: this.t, best };
      }
      this.clear();
      this.running = true;
      this.n++;
    }
    return done;
  }

  /** Écart avec le meilleur tour au même endroit (s, + = plus lent). */
  delta(): number | null {
    if (!this.running || !this.bestLap || this.idx < 0) return null;
    const d = this.trace[this.idx] - this.bestLap.time[this.idx];
    return isNaN(d) ? null : d;
  }

  save(): object {
    const { idx, n, t, running, invalid, free, halfway } = this;
    return { idx, n, t, running, invalid, free, halfway, splits: [...this.splits], trace: this.trace.slice(), speed: this.speed.slice() };
  }

  restore(s: object): void {
    const c = s as Pick<LapTimer, 'splits' | 'trace' | 'speed'>;
    Object.assign(this, s, { splits: [...c.splits], trace: c.trace.slice(), speed: c.speed.slice() });
  }
}

/** Temps de chaque secteur (null : pas encore bouclé), à partir des temps de passage. */
export function sectorTimes(splits: number[], total: number | null): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < SECTORS; i++) {
    const end = i < SECTORS - 1 ? splits[i] : splits.length === SECTORS - 1 ? total : null;
    const start = i ? splits[i - 1] : 0;
    out.push(end === undefined || end === null || start === undefined ? null : end - start);
  }
  return out;
}

/** Bouche les trous d'une trace (points sautés à grande vitesse) par interpolation. */
export function fill(a: Float32Array, end?: number): Float32Array {
  const out = a.slice();
  const N = a.length;
  let prev = -1;
  for (let i = 0; i <= N; i++) {
    if (i < N && isNaN(a[i])) continue;
    const from = prev >= 0 ? a[prev] : end !== undefined ? 0 : i < N ? a[i] : 0;
    const to = i < N ? a[i] : (end ?? from);
    for (let k = prev + 1; k < i; k++) out[k] = from + ((to - from) * (k - prev)) / (i - prev);
    prev = i;
  }
  return out;
}

/** Meilleur tour → texte compact pour le navigateur (ms et dixièmes de km/h). */
export function encodeLap(l: BestLap): string {
  return JSON.stringify({ t: l.t, splits: l.splits, time: Array.from(l.time, (v) => Math.round(v * 1000)), speed: Array.from(l.speed, (v) => Math.round(v * 10)) });
}

/** Relit un meilleur tour ; null si le texte est abîmé ou vient d'un autre tracé. */
export function decodeLap(raw: string | null, size: number): BestLap | null {
  try {
    const o = JSON.parse(raw ?? 'null') as { t: number; splits: number[]; time: number[]; speed: number[] } | null;
    if (!o || !(o.t > 0) || o.time?.length !== size || o.speed?.length !== size || o.splits?.length !== SECTORS - 1) return null;
    return { t: o.t, splits: o.splits, time: Float32Array.from(o.time, (v) => v / 1000), speed: Float32Array.from(o.speed, (v) => v / 10) };
  } catch {
    return null;
  }
}

// --- Tracés SVG ------------------------------------------------------------------------------------

/** Vitesses affichées tout en bas et tout en haut des courbes (km/h). */
export const SPEED_LO = 30;
export const SPEED_HI = 255;

/** Courbe dans un cadre de `size` points de large et 100 de haut (haut = grande valeur). */
export function curvePath(values: ArrayLike<number>, lo: number, hi: number, step = 6): string {
  const N = values.length;
  let d = '';
  for (let i = 0; i < N; i += step) {
    // Moyenne courte : la courbe se lit mieux et ne tremble pas.
    let s = 0, c = 0;
    for (let k = i - 4; k <= i + 4; k += 2) (s += values[Math.max(0, Math.min(N - 1, k))]), c++;
    d += `${d ? 'L' : 'M'}${i} ${level(s / c, lo, hi).toFixed(1)}`;
  }
  return `${d}L${N} ${level(values[N - 1], lo, hi).toFixed(1)}`;
}

/** Hauteur d'une valeur dans le cadre des courbes (0 en haut, 100 en bas). */
export const level = (v: number, lo: number, hi: number): number => 100 - Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100;

export interface TrackMap {
  d: string;
  viewBox: string;
  /** Coordonnées du monde → coordonnées du plan. */
  at(x: number, z: number): [number, number];
}

/** Plan du circuit, 400 unités de large, avec une marge. */
export function trackMap(samples: { x: number; z: number }[], margin: number): TrackMap {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const s of samples) {
    x0 = Math.min(x0, s.x);
    x1 = Math.max(x1, s.x);
    z0 = Math.min(z0, s.z);
    z1 = Math.max(z1, s.z);
  }
  const k = 400 / (x1 - x0);
  const at = (x: number, z: number): [number, number] => [(x - x0) * k, (z - z0) * k];
  let d = '';
  for (let i = 0; i < samples.length; i += 6) d += `${d ? 'L' : 'M'}${at(samples[i].x, samples[i].z).map((v) => v.toFixed(1)).join(' ')}`;
  return { d: `${d}Z`, viewBox: `${-margin} ${-margin} ${400 + margin * 2} ${((z1 - z0) * k + margin * 2).toFixed(1)}`, at };
}
