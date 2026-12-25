/**
 * Groupe motopropulseur : moteur (courbe de couple, turbo, frein moteur, ralenti, rupteur,
 * calage), embrayage à friction, boîte (automatique, séquentielle ou en H) et différentiels.
 * Le couplage entre le moteur et les roues se fait dans vehicle.ts.
 */
import { clamp, RPM } from './math';

export interface EngineSpec {
  /** Couple à pleine charge (N·m) selon le régime (tr/min), turbo chargé. */
  torqueCurve: [number, number][];
  idleRpm: number;
  redline: number;
  limiter: number;
  stallRpm: number;
  inertia: number;
  /** Frein moteur : frottement = a + b·ω (N·m, ω en rad/s). */
  frictionA: number;
  frictionB: number;
  /** Couple sans pression de turbo (fraction) et temps de réponse du turbo (s). */
  turboBase: number;
  turboLag: number;
}

export interface GearboxSpec {
  /** Rapports de marche avant (1re…). */
  gears: number[];
  reverse: number;
  final: number;
  efficiency: number;
  /** Durée d'un passage de rapport automatique ou séquentiel (s). */
  shiftTime: number;
  /** Couple maximal transmis par l'embrayage (N·m). */
  clutchCapacity: number;
}

export type Drive = 'AWD' | 'RWD';

export class Engine {
  /** Vitesse de rotation (rad/s). */
  omega: number;
  running = true;
  boost = 1;
  /** Couple produit au dernier pas (N·m, avant embrayage). */
  torque = 0;
  /** Coupure d'allumage du rupteur. */
  limiting = false;
  private starting = 0;

  constructor(readonly spec: EngineSpec) {
    this.omega = spec.idleRpm / RPM;
  }

  /** Démarreur en action (pour le son). */
  get cranking(): boolean {
    return this.starting > 0;
  }

  get rpm(): number {
    return this.omega * RPM;
  }

  fullTorque(rpm: number): number {
    const c = this.spec.torqueCurve;
    if (rpm <= c[0][0]) return c[0][1] * Math.max(0, rpm / c[0][0]);
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) {
        const [r0, t0] = c[i - 1];
        const [r1, t1] = c[i];
        return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
      }
    }
    return c[c.length - 1][1];
  }

  /** Démarreur (touche ou bouton) : relance le moteur calé. */
  start(): void {
    if (!this.running) this.starting = 0.7;
  }

  /** Couple net (N·m) pour une pédale d'accélérateur 0..1, avant l'embrayage. */
  produce(throttle: number, dt: number): number {
    const s = this.spec;
    const rpm = this.rpm;
    if (this.starting > 0) {
      this.starting -= dt;
      // Le démarreur entraîne le moteur jusqu'au ralenti.
      if (rpm > s.idleRpm * 0.8) {
        this.running = true;
        this.starting = 0;
      } else return (this.torque = 140);
    }
    const friction = s.frictionA + s.frictionB * this.omega;
    if (!this.running) return (this.torque = -friction * Math.sign(this.omega));
    // Régulation du ralenti : petit filet de gaz quand le régime tombe.
    let thr = Math.max(throttle, clamp((s.idleRpm - rpm) / 250, 0, 0.3));
    // Rupteur : coupe l'allumage au-dessus du régime maxi.
    if (rpm > s.limiter) this.limiting = true;
    else if (rpm < s.limiter - 150) this.limiting = false;
    if (this.limiting) thr = 0;
    // Turbo : la pression monte avec la charge et le régime, avec un temps de réponse.
    const target = s.turboBase + (1 - s.turboBase) * clamp(thr * 1.2, 0, 1) * clamp((rpm - 1200) / 1800, 0, 1);
    this.boost += (target - this.boost) * Math.min(1, dt / s.turboLag);
    const full = this.fullTorque(rpm) * this.boost;
    this.torque = thr * full - (1 - thr) * friction;
    if (rpm < s.stallRpm && throttle < 0.05) this.running = false;
    return this.torque;
  }
}

/** Engagement de l'embrayage (0 débrayé, 1 embrayé) selon la pédale (0 relâchée, 1 enfoncée). */
export function clutchEngagement(pedal: number): number {
  // Point de patinage entre 30 % et 70 % de la course, comme sur une vraie voiture.
  const t = clamp((0.72 - pedal) / 0.42, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Différentiel autobloquant : couple de blocage pour un écart de vitesse (rad/s). */
export interface DiffSpec {
  /** 0 = libre, sinon couple de blocage par rad/s d'écart. */
  viscous: number;
  /** Précharge (N·m) et blocage proportionnel au couple transmis. */
  preload: number;
  powerLock: number;
}

export function diffLock(spec: DiffSpec, dOmega: number, inputTorque: number): number {
  const max = spec.preload + spec.powerLock * Math.abs(inputTorque);
  return clamp(spec.viscous * dOmega, -max, max);
}
