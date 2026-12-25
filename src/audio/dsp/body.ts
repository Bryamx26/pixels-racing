/**
 * Caisse : vent, chocs (bruit sourd, tôle qui sonne, verre), frottement de tôle sur le sol.
 */
import type { AudioFrame } from '../frame';
import { Biquad, clamp, OnePole, Rng, Smooth } from './core';

const TAU = Math.PI * 2;
const MODES = 7;

export class BodySynth {
  private rng = new Rng(0xb0d1);
  private f!: AudioFrame;
  private wind = new Smooth();
  private windHz = 0;
  private windF: Biquad;
  private buffet: OnePole;
  private gust: OnePole;
  private scrape = new Smooth();
  private scrapeF1: Biquad;
  private scrapeF2: Biquad;
  private scrapeLfo: OnePole;
  // Choc : grave sourd, éclat de bruit, modes de tôle.
  private thud = 0;
  private thudPh = 0;
  private crunch = 0;
  private crunchF: Biquad;
  private modeHz = new Float32Array(MODES);
  private modeAmp = new Float32Array(MODES);
  private modeK = new Float32Array(MODES);
  private modePh = new Float32Array(MODES);
  private glass = 0;
  private glassHit = 0;
  private glassF: Biquad;
  /** Bus extérieur (vent, frottements) et structure (chocs, ressentis dans la caisse). */
  air = 0;
  hit = 0;

  constructor(readonly sr: number) {
    this.windF = new Biquad(sr).bandpass(500, 0.6);
    this.buffet = new OnePole(sr, 70);
    this.gust = new OnePole(sr, 0.7);
    this.scrapeF1 = new Biquad(sr).bandpass(2100, 3);
    this.scrapeF2 = new Biquad(sr).bandpass(3700, 5);
    this.scrapeLfo = new OnePole(sr, 18);
    this.crunchF = new Biquad(sr).bandpass(700, 0.9);
    this.glassF = new Biquad(sr).bandpass(6500, 3);
  }

  set(f: AudioFrame): void {
    const sr = this.sr, r = this.rng;
    this.f = f;
    this.wind.coef(0.2, sr);
    this.scrape.coef(0.03, sr);
    const hz = 250 + f.speed * 18;
    if (Math.abs(hz - this.windHz) > 10) {
      this.windHz = hz;
      this.windF.bandpass(hz, 0.6);
    }
    if (f.impact > 0.04) {
      const p = clamp(f.impact, 0, 1.5);
      this.thud = Math.max(this.thud, p);
      this.crunch = Math.max(this.crunch, p);
      // Tôle : quelques modes de panneaux, à des fréquences tirées au sort à chaque choc.
      for (let i = 0; i < MODES; i++) {
        this.modeHz[i] = 180 + 3200 * r.next() * r.next();
        this.modeAmp[i] = Math.max(this.modeAmp[i], p * (0.15 + 0.35 * r.next()));
        this.modeK[i] = Math.exp(-1 / ((0.08 + 0.6 * r.next()) * sr));
      }
      if (p > 0.45) this.glass = Math.max(this.glass, (p - 0.4) * 1.5);
    }
  }

  run(): void {
    const f = this.f;
    if (!f) return;
    const r = this.rng, sr = this.sr, n = r.bi();
    const g = 1 + this.gust.run(r.bi()) * 30;
    const wind = this.wind.to(Math.pow(f.speed / 50, 2) * 0.13);
    let air = 0;
    if (wind > 1e-5) air += (this.windF.run(n) * 1.2 + this.buffet.run(r.bi()) * 6) * wind * clamp(g, 0.5, 1.6);
    const sc = this.scrape.to(clamp(f.scrape / 25000, 0, 1.2) * clamp(f.speed / 3, 0, 1));
    if (sc > 1e-4) {
      const grip = Math.max(0, 0.6 + this.scrapeLfo.run(r.bi()) * 12);
      const crack = r.next() < 0.004 ? r.bi() * 6 : 0;
      air += (this.scrapeF1.run(n + crack) * 1.4 + this.scrapeF2.run(n) * 0.8) * sc * grip * 0.45;
    }
    let hit = 0;
    if (this.thud > 1e-4) {
      this.thudPh += (TAU * (55 + 40 * this.thud)) / sr;
      hit += Math.sin(this.thudPh) * this.thud * 0.9;
      this.thud *= 0.99945;
    }
    if (this.crunch > 1e-4) {
      hit += this.crunchF.run(n) * this.crunch * 1.6;
      this.crunch *= 0.9988;
    }
    for (let i = 0; i < MODES; i++) {
      const a = this.modeAmp[i];
      if (a < 1e-4) continue;
      this.modePh[i] += (TAU * this.modeHz[i]) / sr;
      if (this.modePh[i] > TAU) this.modePh[i] -= TAU;
      hit += Math.sin(this.modePh[i]) * a * 0.35;
      this.modeAmp[i] = a * this.modeK[i];
    }
    if (this.glass > 1e-3) {
      // Éclats de verre : petits tintements épars.
      if (r.next() < 40 / sr) this.glassHit = this.glass * (0.3 + 0.7 * r.next());
      hit += this.glassF.run(n * this.glassHit) * 0.7;
      this.glassHit *= 0.995;
      this.glass *= 0.99993;
    }
    this.air = air;
    this.hit = hit;
  }
}
