/**
 * Ce que le son lit de la simulation. Rien n'est écrit dans la voiture : la sonde suit les pas de
 * physique (1000 Hz) en lecture seule pour ne rien manquer des chocs et du grain de la route, que
 * les images (60 Hz) ne verraient pas.
 */
import { RPM } from '../physics/math';
import type { Vehicle } from '../physics/vehicle';

export type Listener = 'exterior' | 'cockpit' | 'front' | 'far';

export interface WheelFrame {
  contact: boolean;
  surface: number;
  /** Vitesse de roulement (m/s), glisse sur le sol (m/s), glissement normalisé (1 = limite). */
  roll: number;
  slide: number;
  slip: number;
  /** Part de la glisse due au blocage (0 = dérive, 1 = roue bloquée). */
  lock: number;
  /** Charge (N) et force transmise au sol (N). */
  load: number;
  force: number;
  /** Grain de la route vu par la suspension : secousses du moyeu (m/s², efficace). */
  texture: number;
  /** Plus fort à-coup de suspension depuis la dernière image (m/s) et fin de course atteinte. */
  thump: number;
  bottom: boolean;
  /** Côté (−1 gauche, 1 droite) et avant/arrière (1 avant). */
  side: number;
  front: number;
}

export interface AudioFrame {
  dt: number;
  rpm: number;
  running: boolean;
  /** Démarreur en action. */
  cranking: boolean;
  /** Charge des cylindres 0..1 (couple produit / couple maxi) et pédale transmise 0..1. */
  load: number;
  throttle: number;
  /** Injection coupée (pied levé à haut régime) ou rupteur. */
  fuelCut: boolean;
  limiter: boolean;
  /** Pression de turbo 0..1 (0 = atmosphérique). */
  spool: number;
  gear: number;
  /** Embrayage transmis 0..1, rotation de l'arbre de transmission (tr/min). */
  clutch: number;
  shaftRpm: number;
  /** Couple qui traverse la boîte (N·m, + = moteur, − = frein moteur). */
  driveTorque: number;
  speed: number;
  scrape: number;
  impact: number;
  grind: boolean;
  listener: Listener;
  /** Régime maxi, pour situer le régime actuel. */
  redline: number;
  idle: number;
  wheels: WheelFrame[];
}

interface Probe {
  lastVel: number;
  sumSq: number;
  thump: number;
  bottom: boolean;
}

/** Construit les images sonores d'une voiture. */
export class SoundProbe {
  private probes: Probe[];
  private steps = 0;
  private peakTorque: number;
  readonly frame: AudioFrame;

  constructor(readonly car: Vehicle) {
    this.probes = car.wheels.map(() => ({ lastVel: 0, sumSq: 0, thump: 0, bottom: false }));
    const spec = car.spec.engine;
    this.peakTorque = Math.max(...spec.torqueCurve.map((p) => p[1]));
    this.frame = {
      dt: 0, rpm: 0, running: false, cranking: false, load: 0, throttle: 0, fuelCut: false, limiter: false, spool: 0, gear: 0, clutch: 1,
      shaftRpm: 0, driveTorque: 0, speed: 0, scrape: 0, impact: 0, grind: false, listener: 'exterior', redline: spec.redline, idle: spec.idleRpm,
      wheels: car.wheels.map((w) => ({ contact: false, surface: 0, roll: 0, slide: 0, slip: 0, lock: 0, load: 0, force: 0, texture: 0, thump: 0, bottom: false, side: w.left ? -1 : 1, front: w.front ? 1 : 0 })),
    };
  }

  /** À appeler à chaque pas de physique (Vehicle.onStep), en lecture seule. */
  step(dt: number): void {
    this.steps++;
    const travel = this.car.spec.suspension.travel;
    this.car.wheels.forEach((w, i) => {
      const p = this.probes[i];
      const v = w.compressionVel;
      const dv = v - p.lastVel;
      p.lastVel = v;
      p.sumSq += (dv / dt) ** 2;
      p.thump = Math.max(p.thump, Math.abs(dv));
      if (w.compression > travel * 0.97) p.bottom = true;
    });
  }

  /** Image sonore de l'instant (réutilisée : la copier avant de la garder). */
  read(dt: number, impact: number, listener: Listener): AudioFrame {
    const car = this.car, e = car.engine, f = this.frame, spec = car.spec;
    const R = spec.tyre.radius;
    f.dt = dt;
    f.rpm = e.rpm;
    f.running = e.running;
    f.cranking = e.cranking;
    f.load = e.running ? Math.max(0, e.torque) / this.peakTorque : 0;
    f.throttle = car.throttleOut;
    f.limiter = e.limiting;
    f.fuelCut = e.running && car.throttleOut < 0.02 && e.rpm > spec.engine.idleRpm * 1.4;
    f.spool = Math.max(0, (e.boost - spec.engine.turboBase) / (1 - spec.engine.turboBase));
    f.gear = car.gear;
    f.clutch = car.clutchEngage;
    let shaft = 0, torque = 0;
    for (const w of car.wheels) {
      shaft += w.omega / car.wheels.length;
      torque += w.driveTorque;
    }
    f.shaftRpm = Math.abs(shaft * spec.gearbox.final * RPM);
    f.driveTorque = torque / Math.max(1e-3, spec.gearbox.final);
    f.speed = car.vel.length();
    f.scrape = car.scrape;
    f.impact = impact;
    f.grind = car.grinding;
    f.listener = listener;
    const n = Math.max(1, this.steps);
    car.wheels.forEach((w, i) => {
      const o = f.wheels[i], p = this.probes[i];
      o.contact = w.contact;
      o.surface = w.surface;
      o.roll = Math.abs(w.omega * R);
      o.slide = w.contact ? w.slideSpeed : 0;
      o.slip = w.contact ? w.slip : 0;
      const sx = Math.abs(w.slipX), sy = Math.abs(w.slipY);
      o.lock = w.contact && w.slipX < 0 && sx + sy > 0.01 ? sx / (sx + sy) : 0;
      o.load = w.contact ? w.load : 0;
      o.force = w.contact ? Math.hypot(w.fx, w.fy) : 0;
      o.texture = w.contact ? Math.sqrt(p.sumSq / n) : 0;
      o.thump = p.thump;
      o.bottom = p.bottom;
      p.sumSq = 0;
      p.thump = 0;
      p.bottom = false;
    });
    this.steps = 0;
    return f;
  }
}
