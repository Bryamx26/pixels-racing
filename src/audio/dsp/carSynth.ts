/**
 * Mélange de tous les sons d'une voiture selon la place de l'auditeur. À l'extérieur, la sortie
 * d'échappement domine ; dans l'habitacle, la caisse filtre les aigus du dehors (l'insonorisation
 * dépend de la voiture) et l'on entend surtout l'admission, la mécanique et la boîte.
 * Rendu par blocs, sans allocation : tourne tel quel dans l'AudioWorklet et sous Node.
 */
import type { AudioFrame, Listener } from '../frame';
import type { EngineProfile } from '../profiles';
import type { SurfaceSound } from '../surfaceSound';
import { BodySynth } from './body';
import { Biquad, Smooth } from './core';
import { EngineSynth } from './engine';
import { TyreSynth } from './tyres';

interface Mix {
  ex: number;
  bay: number;
  tyre: number;
  air: number;
  hit: number;
  cabin: number;
  /** Distance : coupe des aigus (Hz). */
  far: number;
  /** Écart stéréo des pneus. */
  pan: number;
}

const MIX: Record<Listener, Mix> = {
  exterior: { ex: 1, bay: 0.45, tyre: 1, air: 0.7, hit: 1, cabin: 0, far: 16000, pan: 0.35 },
  far: { ex: 0.55, bay: 0.2, tyre: 0.55, air: 0.35, hit: 0.6, cabin: 0, far: 4500, pan: 0.2 },
  front: { ex: 0.5, bay: 0.9, tyre: 1, air: 1, hit: 1, cabin: 0, far: 16000, pan: 0.5 },
  cockpit: { ex: 0.85, bay: 1.15, tyre: 0.9, air: 0.5, hit: 1.2, cabin: 1, far: 16000, pan: 0.6 },
};
const KEYS: (keyof Mix)[] = ['ex', 'bay', 'tyre', 'air', 'hit', 'cabin', 'pan'];

class Chain {
  lp: Biquad;
  shelf: Biquad;
  far: Biquad;
  constructor(sr: number, cabinHz: number) {
    this.lp = new Biquad(sr).lowpass(cabinHz, 0.6);
    this.shelf = new Biquad(sr).lowshelf(140, 5);
    this.far = new Biquad(sr).lowpass(16000, 0.7);
  }
}

export class CarSynth {
  readonly engine: EngineSynth;
  readonly tyres: TyreSynth[];
  readonly body: BodySynth;
  private sounds: SurfaceSound[] = [];
  private mix: Record<keyof Mix, Smooth>;
  private L: Chain;
  private R: Chain;
  private bayLp: Biquad;
  private wallLp: Biquad;
  private farHz = 0;
  private frame: AudioFrame | null = null;
  volume = 1;

  constructor(readonly sr: number, readonly profile: EngineProfile) {
    this.engine = new EngineSynth(sr, profile);
    this.tyres = [0, 1, 2, 3].map((i) => new TyreSynth(sr, 0x7e11 + i * 977));
    this.body = new BodySynth(sr);
    const m = MIX.exterior;
    this.mix = Object.fromEntries((Object.keys(m) as (keyof Mix)[]).map((k) => [k, new Smooth(m[k])])) as Record<keyof Mix, Smooth>;
    // Insonorisation : de 8 kHz (voiture de course nue) à 1,5 kHz (berline de luxe).
    const cabinHz = 8000 * Math.pow(1500 / 8000, profile.cabinDamping);
    this.L = new Chain(sr, cabinHz);
    this.R = new Chain(sr, cabinHz);
    this.bayLp = new Biquad(sr).lowpass(6000, 0.7);
    // Tablier entre le compartiment moteur et l'habitacle : il laisse passer le grave et les vibrations.
    this.wallLp = new Biquad(sr).lowpass(cabinHz, 0.6);
  }

  setSurfaces(s: SurfaceSound[]): void {
    this.sounds = s;
  }

  setFrame(f: AudioFrame): void {
    this.frame = f;
  }

  /** Remplit `n` échantillons de `outL`/`outR` (à partir de `off`). */
  render(outL: Float32Array, outR: Float32Array, n: number, off = 0): void {
    const f = this.frame;
    if (!f) {
      outL.fill(0, off, off + n);
      outR.fill(0, off, off + n);
      return;
    }
    const sr = this.sr;
    this.engine.set(f, n);
    this.body.set(f);
    const fallback = this.sounds[0];
    for (let i = 0; i < this.tyres.length; i++) {
      const w = f.wheels[i];
      if (w) this.tyres[i].set(w, this.sounds[w.surface] ?? fallback, n);
    }
    const target = MIX[f.listener] ?? MIX.exterior;
    for (const k of KEYS) this.mix[k].coef(0.15, sr);
    if (target.far !== this.farHz) {
      this.farHz = target.far;
      this.L.far.lowpass(target.far, 0.7);
      this.R.far.lowpass(target.far, 0.7);
    }
    const vol = this.volume;
    for (let j = 0; j < n; j++) {
      const ex = this.mix.ex.to(target.ex), bay = this.mix.bay.to(target.bay), ty = this.mix.tyre.to(target.tyre);
      const air = this.mix.air.to(target.air), hit = this.mix.hit.to(target.hit), cab = this.mix.cabin.to(target.cabin);
      const pan = this.mix.pan.to(target.pan);
      this.engine.run();
      this.body.run();
      let tl = 0, tr = 0;
      for (let i = 0; i < this.tyres.length; i++) {
        const s = this.tyres[i].run();
        const side = f.wheels[i]?.side ?? 0;
        tl += s * (1 - side * pan);
        tr += s * (1 + side * pan);
      }
      const e = this.engine, b = this.body;
      // Ce qui vient du dehors : échappement, pneus, vent.
      let xl = e.exL * ex + tl * ty * 0.5 + b.air * air;
      let xr = e.exR * ex + tr * ty * 0.5 + b.air * air;
      if (cab > 0.001) {
        const cl = this.L.shelf.run(this.L.lp.run(xl)), cr = this.R.shelf.run(this.R.lp.run(xr));
        xl += (cl - xl) * cab;
        xr += (cr - xr) * cab;
      }
      // Sous le capot / dans la caisse : admission, mécanique, boîte, turbo, chocs.
      let engineBay = this.bayLp.run(e.bay);
      if (cab > 0.001) engineBay += (this.wallLp.run(engineBay) * 1.2 - engineBay) * cab;
      const inner = engineBay * bay + b.hit * hit;
      let l = this.L.far.run(xl + inner), r = this.R.far.run(xr + inner);
      l *= vol;
      r *= vol;
      // Limiteur doux : jamais d'écrêtage dur, même au plus fort d'un choc.
      outL[off + j] = Math.tanh(l * 1.1) / 1.1;
      outR[off + j] = Math.tanh(r * 1.1) / 1.1;
    }
  }
}
