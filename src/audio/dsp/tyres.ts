/**
 * Un pneu sur le sol : roulement, crissement, grains écrasés, cailloux dans les passages de roue,
 * eau, boue, grain de la route et chocs de suspension. Chaque son est piloté par une grandeur
 * physique de la roue (vitesse de roulement, glisse, charge, mouvement de la suspension) multipliée
 * par ce que la surface sait produire (surfaceSound.ts).
 */
import type { WheelFrame } from '../frame';
import type { SurfaceSound } from '../surfaceSound';
import { Biquad, clamp, OnePole, Rng, Smooth } from './core';

const TAU = Math.PI * 2;

export class TyreSynth {
  private rng: Rng;
  private w!: WheelFrame;
  private s!: SurfaceSound;
  // Grandeurs lissées.
  private roll = new Smooth();
  private squeal = new Smooth();
  private squealHz = new Smooth(900);
  private grit = new Smooth();
  private wash = new Smooth();
  private rolling = new Smooth();
  private spray = new Smooth();
  private squelch = new Smooth();
  private texture = new Smooth();
  private stoneRate = 0;
  private grainRate = 0;
  // Filtres.
  private rollF: Biquad;
  private cavity: Biquad;
  private sq1: Biquad;
  private sq2: Biquad;
  private sq3: Biquad;
  private sqLfo: OnePole;
  private gritF: Biquad;
  private washF: Biquad;
  private stoneF: Biquad;
  private sprayF: Biquad;
  private mudF: OnePole;
  private mudLfo: OnePole;
  private texF: Biquad;
  private clankF: Biquad;
  private grain = 0;
  private grainK = 0.99;
  private stone = 0;
  private thump = 0;
  private thumpPh = 0;
  private clank = 0;
  private gritHz = 0;
  private texHz = 0;
  private rollHz = 0;
  out = 0;

  constructor(readonly sr: number, seed: number) {
    this.rng = new Rng(seed);
    this.rollF = new Biquad(sr).bandpass(900, 1.1);
    this.cavity = new Biquad(sr).bandpass(225, 9);
    this.sq1 = new Biquad(sr);
    this.sq2 = new Biquad(sr);
    this.sq3 = new Biquad(sr);
    this.sqLfo = new OnePole(sr, 6);
    this.gritF = new Biquad(sr).bandpass(1500, 1.2);
    this.washF = new Biquad(sr).bandpass(900, 0.7);
    this.stoneF = new Biquad(sr).bandpass(1800, 10);
    this.sprayF = new Biquad(sr).highpass(2600, 0.7);
    this.mudF = new OnePole(sr, 320);
    this.mudLfo = new OnePole(sr, 4);
    this.texF = new Biquad(sr).bandpass(60, 2);
    this.clankF = new Biquad(sr).bandpass(950, 7);
  }

  set(w: WheelFrame, s: SurfaceSound, block: number): void {
    const sr = this.sr;
    this.w = w;
    this.s = s;
    for (const sm of [this.roll, this.squeal, this.grit, this.wash, this.rolling, this.spray, this.squelch, this.texture]) sm.coef(0.03, sr);
    this.squealHz.coef(0.05, sr);
    const on = w.contact ? 1 : 0;
    const v = w.roll, load = clamp(w.load / 4000, 0, 2.5);
    // Crissement : la gomme accroche et décroche (stick-slip) au-delà du pic d'adhérence.
    const over = clamp((w.slip - 0.7) / 0.6, 0, 1.4);
    this.squealT = on * s.squeal * over * clamp(w.slide / 1.2, 0, 1.3) * Math.sqrt(load) * 0.09;
    this.squealHzT = (w.lock > 0.6 ? 620 : 860) + Math.min(w.slide, 15) * 9;
    this.rollingT = on * s.roll * Math.pow(v / 25, 1.5) * Math.pow(load, 0.3) * 0.15;
    this.washT = on * s.grit * Math.min(1, w.slide / 4) * Math.sqrt(load) * 0.035;
    this.grainRate = on * s.grit * (v * 22 + w.slide * 130) * (0.5 + 0.5 * load);
    this.stoneRate = on * s.stones * (v * 0.9 + w.slide * 4.5);
    this.sprayT = on * s.spray * (Math.pow(v / 30, 1.5) * 0.08 + w.slide * 0.012);
    this.squelchT = on * s.squelch * clamp((v + w.slide * 2) / 15, 0, 1.2) * 0.12;
    this.textureT = on * clamp(w.texture / 30, 0, 1.5) * clamp(v / 8, 0, 1) * 0.07;
    if (Math.abs(s.gritHz - this.gritHz) > 1) {
      this.gritHz = s.gritHz;
      this.gritF.bandpass(s.gritHz, 1.2);
      this.washF.bandpass(s.gritHz * 0.55, 0.7);
      this.grainK = Math.exp(-1 / ((s.gritMs / 1000) * sr));
    }
    if (Math.abs(s.rollHz - this.rollHz) > 1) {
      this.rollHz = s.rollHz;
      this.rollF.bandpass(s.rollHz, 1.1);
    }
    const th = clamp(v / s.bumpM, 15, 400);
    if (Math.abs(th - this.texHz) > 2) {
      this.texHz = th;
      this.texF.bandpass(th, 2.2);
    }
    // Hauteur qui erre : les pains de gomme décrochent à des rythmes voisins, jamais tout à fait réguliers.
    this.wander += this.rng.bi() * 0.25 - this.wander * 0.1;
    const hz = (this.squeal.v > 1e-4 ? this.squealHz.v : this.squealHzT) * (1 + 0.035 * this.wander);
    this.sq1.bandpass(hz, 22);
    this.sq2.bandpass(hz * 1.97, 26);
    this.sq3.bandpass(hz * 3.05, 30);
    // Choc de suspension (bosse, réception de saut) et talonnage.
    if (w.thump > 0.35) this.thump = Math.max(this.thump, clamp((w.thump - 0.3) * 0.5, 0, 1));
    if (w.bottom) this.clank = Math.max(this.clank, 0.6);
    void block;
  }
  private squealT = 0;
  private wander = 0;
  private squealHzT = 900;
  private rollingT = 0;
  private washT = 0;
  private sprayT = 0;
  private squelchT = 0;
  private textureT = 0;

  run(): number {
    if (!this.w) return 0;
    const r = this.rng, sr = this.sr;
    const n = r.bi();
    let out = 0;
    const rolling = this.rolling.to(this.rollingT);
    if (rolling > 1e-5) out += (this.rollF.run(n) + this.cavity.run(n) * 2.2) * rolling;
    const sq = this.squeal.to(this.squealT);
    this.squealHz.to(this.squealHzT);
    if (sq > 1e-5) {
      const wob = 1 + this.sqLfo.run(r.bi()) * 2;
      const e = n * (0.85 + 0.3 * wob);
      out += (this.sq1.run(e) * 14 + this.sq2.run(e) * 7 + this.sq3.run(e) * 3) * sq;
    }
    // Grains : chaque caillou écrasé ou projeté est un petit claquement.
    if (this.grainRate > 0 && r.next() < this.grainRate / sr) this.grain = Math.max(this.grain, 0.3 + 0.7 * r.next());
    if (this.grain > 1e-4) {
      out += this.gritF.run(n * this.grain) * 0.9 * this.s.grit;
      this.grain *= this.grainK;
    }
    const wash = this.wash.to(this.washT);
    if (wash > 1e-5) out += this.washF.run(n) * wash * 3;
    // Cailloux contre la tôle : chacun fait sonner un panneau à sa propre fréquence.
    if (this.stoneRate > 0 && r.next() < this.stoneRate / sr) {
      this.stone = 0.3 + 0.7 * r.next() * r.next() * 1.6;
      this.stoneF.bandpass(1100 + 2200 * r.next(), 9 + 8 * r.next());
    }
    if (this.stone > 1e-4) {
      out += this.stoneF.run(n * this.stone) * 0.8;
      this.stone *= 0.9965;
    }
    const spray = this.spray.to(this.sprayT);
    if (spray > 1e-5) out += this.sprayF.run(n) * spray;
    const mud = this.squelch.to(this.squelchT);
    if (mud > 1e-5) out += this.mudF.run(n) * Math.max(0, this.mudLfo.run(r.bi()) * 25) * mud;
    const tex = this.texture.to(this.textureT);
    if (tex > 1e-5) out += this.texF.run(n) * tex * 4;
    if (this.thump > 1e-4) {
      this.thumpPh += (TAU * 62) / sr;
      out += (Math.sin(this.thumpPh) * 0.8 + n * 0.15) * this.thump * 0.5;
      this.thump *= 0.9993;
    }
    if (this.clank > 1e-4) {
      out += this.clankF.run(n * this.clank) * 1.2;
      this.clank *= 0.998;
    }
    return (this.out = out);
  }
}
