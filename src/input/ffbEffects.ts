/**
 * Effets ARTIFICIELS du retour de force : tout ce qui ne vient pas de la voiture simulée.
 *
 * Le couple physique est calculé par src/physics/vehicle.ts. Ici vivent, à part, les couples
 * ajoutés pour le confort ou la stabilité. Chacun a son réglage ; seul l'amortissement, qui évite
 * les oscillations dues au retard du volant, est actif d'origine. À zéro, un effet ne pousse rien.
 */
import type { SurfaceFfb } from '../physics/surfaceFfb';

/** Couples ajoutés (N·m au volant de la voiture, + = droite). */
export interface AddedForces {
  center: number;
  damping: number;
  friction: number;
  grain: number;
}
export const ADDED_KEYS = ['center', 'damping', 'friction', 'grain'] as const satisfies (keyof AddedForces)[];
export const ADDED_NAMES: Record<keyof AddedForces, string> = {
  center: 'Centrage',
  damping: 'Amortissement',
  friction: 'Friction',
  grain: 'Grain des surfaces',
};

export interface EffectTuning {
  /** Amortissement contre les oscillations (0..1). */
  damping: number;
  /** Friction ajoutée (0..1) : résistance constante au mouvement. */
  friction: number;
  /** Grain des surfaces (0..1). */
  grain: number;
}

/** Ce que l'effet doit savoir de la voiture. */
export interface Road {
  /** Centrage artificiel demandé (N·m, + = droite) ; 0 d'origine. */
  center: number;
  /** Surface sous les roues avant, ou null (roues en l'air). */
  surface: SurfaceFfb | null;
}
export const NO_ROAD: Road = { center: 0, surface: null };

/**
 * Amortissement (N·m) : s'oppose à la vitesse du volant, jamais à son angle. Il augmente avec la
 * vitesse, comme sur une direction assistée : à 160 km/h, le retard du volant (moteur, USB)
 * suffirait sinon à entretenir un guidonnage.
 */
export const dampingTorque = (vel: number, speed: number, k: number) => -vel * 1.54 * k * (0.35 + Math.min(1.8, Math.abs(speed) / 27));

/**
 * Friction (N·m) : constante dès que le volant tourne. Près de l'arrêt elle s'annule en douceur,
 * sinon elle ferait trembler le moteur à chaque changement de sens.
 */
export const frictionTorque = (vel: number, k: number) => -1.4 * k * Math.tanh(vel / 0.6);

const GRAIN_NM = 0.8;
/** Au-delà, le grain est trop fin pour le moteur (et pour les mains) : il s'efface. */
const GRAIN_MAX_HZ = 55;

export class FfbEffects {
  readonly forces: AddedForces = { center: 0, damping: 0, friction: 0, grain: 0 };
  private phase = 0;

  reset(): void {
    const f = this.forces;
    f.center = f.damping = f.friction = f.grain = this.phase = 0;
  }

  /**
   * @param vel vitesse filtrée du volant (rad/s, + = droite)
   * @returns couple total ajouté (N·m)
   */
  update(vel: number, speed: number, dt: number, t: EffectTuning, road: Road): number {
    const f = this.forces;
    f.center = road.center;
    f.damping = dampingTorque(vel, speed, t.damping);
    f.friction = t.friction > 0 ? frictionTorque(vel, t.friction) : 0;
    f.grain = 0;
    const s = road.surface;
    if (t.grain > 0 && s && s.texture > 0) {
      // Le motif avance avec la distance parcourue ; deux périodes sans rapport simple le
      // rendent irrégulier au lieu d'un bourdonnement.
      const hz = Math.abs(speed) / Math.max(0.05, s.wavelength);
      this.phase = (this.phase + hz * dt) % 1000;
      const a = this.phase * 2 * Math.PI;
      const fade = Math.min(1, Math.abs(speed) / 3) * Math.max(0, Math.min(1, 2 - hz / GRAIN_MAX_HZ));
      f.grain = GRAIN_NM * t.grain * s.texture * fade * (0.6 * Math.sin(a) + 0.4 * Math.sin(a * 0.618 + 1));
    }
    return f.center + f.damping + f.friction + f.grain;
  }
}
