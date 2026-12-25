/**
 * Moteur à combustion, synthèse « physiquement informée » (d'après Baldan et al., « Physically
 * informed car engine sound synthesis », 2015) : chaque cylindre lâche une bouffée de gaz à
 * l'ouverture de sa soupape d'échappement, au bon angle de vilebrequin. Les bouffées traversent
 * les tubes (guides d'ondes), le silencieux puis rayonnent à la sortie. La hauteur, le rythme et le
 * timbre découlent donc du régime, de la charge et de la géométrie, comme sur la vraie machine.
 *
 * Sorties à chaque échantillon : `exL`/`exR` (sorties d'échappement), `bay` (admission, mécanique,
 * boîte, turbo : ce qu'on entend sous le capot et dans l'habitacle).
 */
import type { AudioFrame } from '../frame';
import type { EngineProfile } from '../profiles';
import { Biquad, clamp, OnePole, Pipe, Rng, Smooth } from './core';

const EVO = 130; // ouverture de l'échappement (°après le point mort haut de combustion)
const EX_W = 115; // durée de la bouffée (°)
const IVO = 350; // ouverture de l'admission
const IN_W = 220;
const TAU = Math.PI * 2;

/** Bouffée : montée raide, descente lente, maximum 1 à x = 1/3. */
const puff = (x: number) => 6.75 * x * (1 - x) * (1 - x);

class Bank {
  pipes: Pipe[];
  muffler: Biquad[];
  tail: Biquad;
  rad: Biquad;
  dc: Biquad;
  input = 0;
  bang = 0;
  out = 0;
  /** `stretch` : la ligne de droite fait un détour (tubes un peu plus longs que ceux de gauche). */
  constructor(sr: number, p: EngineProfile, stretch: number) {
    this.pipes = p.pipes.map((s) => new Pipe(sr, s.len * stretch, s.reflect, s.damp));
    this.muffler = p.muffler.map(([f, q, db]) => new Biquad(sr).peak(f, q, db));
    this.tail = new Biquad(sr).lowpass(p.tailHz, 0.6);
    this.rad = new Biquad(sr).highpass(380, 0.6);
    this.dc = new Biquad(sr).highpass(22, 0.7);
  }
  run(noise: number): number {
    let s = this.input + this.bang * (0.6 + 0.8 * noise);
    for (const pipe of this.pipes) s = pipe.run(s);
    for (const m of this.muffler) s = m.run(s);
    s = this.tail.run(s);
    // Rayonnement d'une sortie ouverte : proportionnel à la fréquence dans le grave.
    s = 0.35 * s + 1.3 * this.rad.run(s);
    return (this.out = this.dc.run(s) * 4);
  }
}

export class EngineSynth {
  private rng = new Rng(0x51ed);
  /** Turbulence des gaz : bruit rose-rouge, pas blanc. */
  private gas: OnePole;
  private phase = 0;
  private rpm = new Smooth();
  private load = new Smooth();
  private thrFast = new Smooth();
  private thrSlow = new Smooth();
  private spool = new Smooth();
  private amp: Float32Array;
  private last: Float32Array;
  private bangDue: Float32Array;
  private banks: Bank[];
  /** Carburant imbrûlé dans l'échappement (retours de flamme). */
  private pool = 0;
  private released = false;
  private release = 0;
  private relPhase = 0;
  // Admission, mécanique.
  private helm: Biquad;
  private runner: Biquad;
  private hiss: Biquad;
  private clatter: Biquad;
  private tickF: Biquad;
  private block: OnePole;
  private tick = 0;
  // Turbo.
  private whPhase = 0;
  private turboHiss: Biquad;
  private dump: Biquad;
  // Démarreur, boîte.
  private stPhase = 0;
  private g1 = 0;
  private g2 = 0;
  private clack = 0;
  private clackPh = 0;
  private clackF: Biquad;
  private grindF: Biquad;
  private grindPh = 0;
  private gear = 0;
  private torque = new Smooth();
  private clutch = new Smooth(1);
  private shaft = new Smooth();
  private f!: AudioFrame;
  exL = 0;
  exR = 0;
  bay = 0;

  constructor(readonly sr: number, readonly p: EngineProfile) {
    const n = p.firing.length;
    this.amp = new Float32Array(n);
    this.last = new Float32Array(n).fill(720);
    this.bangDue = new Float32Array(n);
    const banks = Math.max(...p.bank) + 1;
    this.banks = Array.from({ length: banks }, (_, b) => new Bank(sr, p, 1 + b * p.asymmetry));
    this.gas = new OnePole(sr, 1200);
    this.helm = new Biquad(sr).bandpass(p.intakeHz, 2.5);
    this.runner = new Biquad(sr).bandpass(p.intakeHz * 3.4, 4);
    this.hiss = new Biquad(sr).bandpass(1900, 0.8);
    this.clatter = new Biquad(sr).bandpass(1500, 1.4);
    this.tickF = new Biquad(sr).bandpass(5200, 2.5);
    this.block = new OnePole(sr, 180);
    this.turboHiss = new Biquad(sr).bandpass(3000, 1.5);
    this.dump = new Biquad(sr).bandpass(2600, 0.6);
    this.clackF = new Biquad(sr).bandpass(2400, 1.5);
    this.grindF = new Biquad(sr).highpass(2500, 1);
  }

  /** Nouvelle image de la simulation (début de bloc). */
  set(f: AudioFrame, block: number): void {
    const sr = this.sr;
    if (this.f && f.gear !== this.gear && f.gear !== 0 && this.gear !== 0) this.clack = this.p.shiftClack;
    this.gear = f.gear;
    this.f = f;
    this.rpm.coef(0.022, sr);
    this.load.coef(0.04, sr);
    this.thrFast.coef(0.012, sr);
    this.thrSlow.coef(0.16, sr);
    this.spool.coef(0.06, sr);
    this.torque.coef(0.05, sr);
    this.clutch.coef(0.03, sr);
    this.shaft.coef(0.03, sr);
    const dt = block / sr;
    const hi = clamp((f.rpm - f.idle * 1.8) / (f.redline - f.idle * 1.8), 0, 1);
    // Levée de pied : la pression chute d'un coup dans le collecteur.
    const drop = this.thrSlow.v - this.thrFast.v;
    if (!this.released && drop > 0.3 && f.running) {
      this.released = true;
      this.release = Math.max(this.release, this.spool.v);
      // Mélange riche qui finit de brûler dans l'échappement chaud.
      this.pool = Math.max(this.pool, this.p.afterfire * hi * (0.4 + this.load.v));
    } else if (drop < 0.08) this.released = false;
    // Anti-lag : tant que le pied est levé et le turbo chargé, l'allumage retardé alimente l'échappement.
    if (this.p.turbo.release === 'antilag' && f.fuelCut && this.spool.v > 0.25) this.pool = Math.min(1.2, this.pool + dt * 1.8 * this.spool.v);
    if (f.limiter) this.pool = Math.min(1, this.pool + dt * 0.3 * this.p.afterfire);
    this.pool *= Math.exp(-dt / (this.p.turbo.release === 'antilag' ? 0.7 : 0.9));
    this.release *= Math.exp(-dt / (this.p.turbo.release === 'antilag' ? 0.5 : 0.3));
  }

  /** Allumage d'un cylindre (début de son cycle). */
  private fire(i: number): void {
    const f = this.f, p = this.p, r = this.rng;
    const burns = f.running && !f.fuelCut && !(f.limiter && r.next() < 0.8);
    const load = this.load.v;
    if (burns) {
      const cv = p.cycleVar[0] + (p.cycleVar[1] - p.cycleVar[0]) * load;
      this.amp[i] = (0.3 + 0.7 * load) * (1 + cv * r.bi() * 1.7);
      this.bangDue[i] = 0;
    } else {
      // Pas de combustion : seule la compression pousse l'air (démarreur, pied levé, rupteur).
      this.amp[i] = f.cranking ? 0.25 : 0.15;
      this.bangDue[i] = f.running && this.pool > 0.04 && r.next() < 0.45 * this.pool ? (0.8 + r.next() * 1.6) * Math.min(1, this.pool + 0.3) : 0;
      if (this.bangDue[i] > 0) this.pool *= 0.82;
    }
    this.tick = 1;
  }

  run(): void {
    const f = this.f, p = this.p, sr = this.sr, r = this.rng;
    if (!f) return;
    const rpm = this.rpm.to(Math.max(0, f.rpm));
    const load = this.load.to(f.running ? f.load : 0);
    this.thrFast.to(f.throttle);
    this.thrSlow.to(f.throttle);
    const spool = this.spool.to(f.spool);
    const rate = clamp(rpm / f.redline, 0, 1.2);
    // Sans rotation, aucun gaz ne bouge : les bouffées s'éteignent avec le régime.
    const moving = clamp(rpm / 150, 0, 1);
    this.phase += (rpm * 6) / sr;
    if (this.phase >= 720) this.phase -= 720;
    const noise = r.bi();
    const gas = this.gas.run(noise) * 2.5;
    for (const b of this.banks) {
      b.input = 0;
      b.bang *= 0.9975;
    }
    let intake = 0, burn = 0, compress = 0;
    const n = this.amp.length;
    for (let i = 0; i < n; i++) {
      let rel = this.phase - p.firing[i];
      if (rel < 0) rel += 720;
      if (rel < this.last[i]) this.fire(i);
      this.last[i] = rel;
      const a = this.amp[i];
      if (rel < 40) burn += a * Math.sin((rel / 40) * Math.PI) * moving;
      else if (rel > 660) compress += Math.sin(((rel - 660) / 60) * Math.PI);
      const x = (rel - EVO) / EX_W;
      if (x >= 0 && x < 1) {
        const bank = this.banks[p.bank[i]];
        // La bouffée porte plus de gaz quand le moteur tourne vite (débit) ; le gaz est turbulent.
        bank.input += a * puff(x) * (0.55 + 0.45 * rate) * moving * (1 + gas * (0.12 + 0.25 * load));
        if (this.bangDue[i] > 0 && x < 0.05) {
          bank.bang = Math.max(bank.bang, this.bangDue[i]);
          this.bangDue[i] = 0;
        }
      }
      const y = (rel - IVO) / IN_W;
      if (y >= 0 && y < 1) intake -= Math.sin(y * Math.PI) * (0.15 + 0.85 * this.thrFast.v) * moving;
    }
    // Échappement.
    // La turbine freine les bouffées : un peu moins de bruit quand le turbo est chargé.
    const k = p.exhaust * (1 - 0.15 * spool * (p.turbo.level > 0 ? 1 : 0));
    if (this.banks.length === 1) {
      const s = this.banks[0].run(noise) * k;
      this.exL = this.exR = s;
    } else {
      const a = this.banks[0].run(noise) * k, b = this.banks[1].run(r.bi()) * k;
      const w = p.spread;
      this.exL = (a * (1 + w) + b * (1 - w)) * 0.5;
      this.exR = (b * (1 + w) + a * (1 - w)) * 0.5;
    }
    // Admission : résonateur de la boîte à air et des pipes, souffle proportionnel au débit.
    let bay = (this.helm.run(intake) * 1.4 + this.runner.run(intake) * 0.5) * p.intake * (0.4 + 0.6 * rate);
    bay += this.hiss.run(noise) * p.intake * 0.12 * this.thrFast.v * rate;
    // Mécanique : claquement de combustion transmis au bloc, distribution, grondement du bloc.
    this.tick *= 0.985;
    const mech = this.clatter.run(noise * burn) * (0.25 + 0.75 * load) + this.tickF.run(r.bi() * this.tick) * 0.35 + this.block.run(burn) * 0.35;
    bay += mech * p.mech * (0.35 + 0.65 * rate);
    // Turbo : sifflement de la roue du compresseur et souffle.
    if (p.turbo.level > 0) {
      const flow = rate * (0.3 + 0.7 * load);
      const hz = p.turbo.minHz + (p.turbo.maxHz - p.turbo.minHz) * Math.pow(spool, 0.8) * (0.6 + 0.4 * Math.min(1, rate));
      this.whPhase += (TAU * hz) / sr;
      if (this.whPhase > TAU) this.whPhase -= TAU;
      const wh = (Math.sin(this.whPhase) * 0.8 + Math.sin(2 * this.whPhase) * 0.12) * Math.pow(spool, 1.6) * (0.15 + flow);
      bay += (wh * 0.05 + this.turboHiss.run(noise) * spool * flow * 0.18) * p.turbo.level;
      // Décharge : soupape (« pschitt ») ou pompage du compresseur sous anti-lag (« tutututu »).
      if (this.release > 0.01) {
        const d = this.dump.run(r.bi()) * this.release;
        if (p.turbo.release === 'dump') bay += d * 0.55 * p.turbo.level * 3;
        else {
          this.relPhase += (TAU * 19) / sr;
          bay += d * (0.5 + 0.5 * Math.sin(this.relPhase)) * 0.5 * p.turbo.level * 3;
        }
      }
    }
    // Démarreur : moteur électrique démultiplié, freiné à chaque compression.
    if (f.cranking) {
      this.stPhase += (TAU * Math.max(40, rpm * 0.18) * (1 - 0.12 * compress)) / sr;
      bay += (Math.sin(this.stPhase) + 0.4 * Math.sin(3 * this.stPhase) + noise * 0.15) * 0.06;
    }
    // Boîte : engrènement des pignons, proportionnel au couple transmis.
    const clutch = this.clutch.to(f.clutch);
    const shaft = this.shaft.to(f.shaftRpm);
    const torque = this.torque.to(Math.abs(f.driveTorque));
    if (f.gear !== 0 && p.whine > 0) {
      this.g1 += (TAU * (rpm / 60) * p.gearTeeth) / sr;
      this.g2 += (TAU * (shaft / 60) * p.finalTeeth) / sr;
      if (this.g1 > TAU) this.g1 -= TAU;
      if (this.g2 > TAU) this.g2 -= TAU;
      const a = p.whine * 0.05 * (0.2 + Math.min(1.5, torque / 600)) * Math.min(1, shaft / 600);
      bay += a * (clutch * (Math.sin(this.g1) + 0.3 * Math.sin(2 * this.g1)) + 0.7 * Math.sin(this.g2));
    }
    if (this.clack > 0.001) {
      this.clackPh += (TAU * 150) / sr;
      bay += this.clack * (Math.sin(this.clackPh) * 0.3 + this.clackF.run(noise) * 0.9) * 0.25;
      this.clack *= 0.9985;
    }
    if (f.grind) {
      this.grindPh += (TAU * 85) / sr;
      bay += this.grindF.run(noise) * (Math.sin(this.grindPh) > 0 ? 0.25 : 0.06);
    }
    this.bay = bay;
  }
}
