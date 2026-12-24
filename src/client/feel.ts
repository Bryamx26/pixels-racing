import { CAR } from '../shared/cars/physics';
import { engineRpm, gearLabel, simSpecOf, type SimState } from '../shared/cars/sim';
import type { Sound } from './audio';
import { rumble } from './input/controls';
import type { WheelFfb } from './input/ffb';

/** Volant à retour de force et lecture de sa position (fournis par main). */
export interface FeelWheel {
  ffb: WheelFfb;
  /** Angle (degrés) et vitesse de rotation (degrés/s) du volant ; rotation en jeu. */
  read: () => { deg: number; vel: number; rotation: number; active: boolean };
}

/** Haut de chaque rapport, en fraction de la vitesse de pointe (6 rapports). */
const GEARS = [0.16, 0.3, 0.45, 0.61, 0.79, 1.3];

export interface FeelCar {
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  boostTicks: number;
  drift: boolean;
  offroad: boolean;
  /** Conduite simulation : vraie mécanique (rapport, régime). */
  sim?: SimState;
  carId?: number;
}

/**
 * Sensations de conduite côté client : boîte de vitesses simulée (son, compte-tours),
 * crissement des pneus, vent, vibreurs, vibrations de la manette.
 */
export class CarFeel {
  gear = 1;
  rpm = 0;
  /** Simulation : rapport affiché (R, N, 1..6), régime réel et rupteur. */
  gearText = '1';
  rpmReal = 0;
  limiter = false;
  private lastGear = 1;
  private grinding = false;
  slide = 0;
  speed01 = 0;
  private lastV = 0;
  private throttle = 0;
  private rumbleT = 0;

  constructor(private sound: Sound, private vibrate: () => boolean, private wheel: FeelWheel | null = null) {}

  update(c: FeelCar | null, dt: number, opts: { kerb?: boolean; rough?: boolean; on: boolean }): void {
    this.forces(c, dt, opts);
    if (!c || dt <= 0) {
      this.sound.setCar(null, false);
      return;
    }
    const cos = Math.cos(c.a), sin = Math.sin(c.a);
    const vf = c.vx * cos + c.vy * sin, vr = -c.vx * sin + c.vy * cos;
    const sp = Math.hypot(c.vx, c.vy);
    const s = Math.max(0, vf) / CAR.maxSpeed;
    this.speed01 = Math.min(1.3, sp / CAR.maxSpeed);
    // Gaz estimés d'après l'accélération (le rendu ne connaît pas les commandes).
    const acc = (vf - this.lastV) / dt;
    this.lastV = vf;
    this.throttle += ((acc > 15 || c.boostTicks > 0 ? 1 : 0) - this.throttle) * Math.min(1, dt * 8);
    if (c.sim) {
      this.simUpdate(c, c.sim, sp, vr, dt, opts);
      return;
    }
    this.gearText = String(this.gear);
    // Rapports avec hystérésis.
    const lo = this.gear > 1 ? GEARS[this.gear - 2] : 0, hi = GEARS[this.gear - 1];
    if (s > hi && this.gear < GEARS.length) {
      this.gear++;
      if (opts.on) this.sound.shift();
    } else if (s < lo - 0.04 && this.gear > 1) this.gear--;
    const glo = this.gear > 1 ? GEARS[this.gear - 2] : 0, ghi = GEARS[this.gear - 1];
    const target = 0.22 + 0.78 * Math.min(1, Math.max(0, (s - glo * 0.6) / (ghi - glo * 0.6)));
    this.rpm += (target - this.rpm) * Math.min(1, dt * 12);
    const slideTarget = sp > 60 ? Math.min(1, Math.max(0, (Math.abs(vr) - 40) / 160)) + (c.drift ? 0.3 : 0) : 0;
    this.slide += (Math.min(1, slideTarget) - this.slide) * Math.min(1, dt * 10);

    this.sound.setCar({ rpm: this.rpm, throttle: this.throttle, speed: Math.min(1, this.speed01), slide: this.slide, kerb: !!opts.kerb, boost: c.boostTicks > 0, rough: !!opts.rough || c.offroad }, opts.on);

    // Vibrations continues : vibreurs, hors-piste, glisse.
    this.rumbleT -= dt;
    if (opts.on && this.rumbleT <= 0) {
      const k = opts.kerb ? 0.45 : c.offroad && sp > 80 ? 0.3 : this.slide > 0.3 ? 0.18 * this.slide : 0;
      if (k > 0) rumble(this.vibrate(), k, 120);
      this.rumbleT = 0.1;
    }
  }

  /** Simulation : son et compte-tours tirés du vrai régime moteur. */
  private simUpdate(c: FeelCar, m: SimState, sp: number, vr: number, dt: number, opts: { kerb?: boolean; rough?: boolean; on: boolean }): void {
    const spec = simSpecOf(c.carId ?? 0);
    const rpm = engineRpm(m);
    this.rpmReal = rpm;
    this.rpm = Math.min(1, rpm / spec.redline);
    this.limiter = rpm > spec.redline * 0.97;
    this.gear = m.gear;
    this.gearText = gearLabel(m.gear);
    if (m.gear !== this.lastGear && opts.on && m.gear !== 0 && this.lastGear !== 0) this.sound.shift();
    this.lastGear = m.gear;
    if (m.grind > 0 && !this.grinding && opts.on) this.sound.grind();
    this.grinding = m.grind > 0;
    const slideTarget = sp > 40 ? Math.min(1, Math.max(0, Math.max(m.slipR, m.slipF) - 0.85) * 1.2) + Math.min(0.6, Math.abs(m.spin) / 8) : 0;
    this.slide += (Math.min(1, slideTarget) - this.slide) * Math.min(1, dt * 10);
    void vr;
    const thr = m.stall > 0 ? 0 : Math.max(0, Math.min(1, (rpm - spec.idle) / (spec.redline - spec.idle) + (m.locked ? 0 : 0.2)));
    this.throttle += (thr - this.throttle) * Math.min(1, dt * 8);
    this.sound.setCar(
      { rpm: m.stall > 0 ? 0 : this.rpm, throttle: this.throttle, speed: Math.min(1, this.speed01), slide: this.slide, kerb: !!opts.kerb, boost: c.boostTicks > 0, rough: !!opts.rough || c.offroad },
      opts.on && (m.stall <= 0 || rpm > 100),
    );
    this.rumbleT -= dt;
    if (opts.on && this.rumbleT <= 0) {
      const k = opts.kerb ? 0.45 : c.offroad && sp > 80 ? 0.3 : this.slide > 0.3 ? 0.18 * this.slide : 0;
      if (k > 0) rumble(this.vibrate(), k, 120);
      this.rumbleT = 0.1;
    }
  }

  /** Retour de force et LED du volant. */
  private forces(c: FeelCar | null, dt: number, opts: { kerb?: boolean; rough?: boolean; on: boolean }): void {
    const w = this.wheel;
    if (!w?.ffb.connected) return;
    const r = w.read();
    if (!c || !opts.on || dt <= 0 || !r.active) {
      w.ffb.update({ align: 0, speed: 0, slipFront: 0, wheelVel: 0, wheelDeg: 0, rough: 0, driving: false }, dt);
      w.ffb.setLeds(0);
      return;
    }
    const speed = Math.hypot(c.vx, c.vy) / 10;
    // Arcade : pas de pneus simulés, un rappel au centre qui durcit avec la vitesse.
    const align = c.sim ? c.sim.ffb : -Math.max(-1, Math.min(1, r.deg / (r.rotation / 2))) * (0.25 + Math.min(0.5, speed / 60));
    const rough = (opts.kerb ? 0.7 : 0) + (c.offroad ? 0.5 : opts.rough ? 0.2 : 0);
    w.ffb.update({ align, speed, slipFront: c.sim?.slipF ?? 0, wheelVel: r.vel, wheelDeg: r.deg, rough: Math.min(1, rough * Math.min(1, speed / 8)), driving: true }, dt);
    // LED : s'allument de 60 % à 97 % du régime maximal, clignotent au rupteur.
    w.ffb.setLeds(Math.max(0, (this.rpm - 0.6) / 0.37), this.rpm > 0.97);
  }

  /** Choc : vibration proportionnelle à la violence. */
  impact(power: number): void {
    this.wheel?.ffb.impact(power / 300);
    rumble(this.vibrate(), Math.min(1, power / 300), 90 + Math.min(200, power / 2));
  }

  /** Texte du compte-tours (rapport + barre), pour le HUD. */
  gauge(): string {
    const n = 10, on = Math.round(this.rpm * n);
    const cls = this.rpm > 0.92 ? 'rpm red' : 'rpm';
    const tr = this.rpmReal > 0 ? `<span class="rpmnum">${Math.round(this.rpmReal / 100) * 100} tr/min</span>` : '';
    return `<span class="gear">${this.gearText}</span><span class="${cls}${this.limiter ? ' limit' : ''}">${'▮'.repeat(on)}<i>${'▮'.repeat(n - on)}</i></span>${tr}`;
  }

  /** Sortie de la simulation (retour en arcade) : compteur classique. */
  resetSim(): void {
    this.rpmReal = 0;
    this.limiter = false;
  }
}
