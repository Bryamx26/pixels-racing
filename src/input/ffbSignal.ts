/**
 * Du couple simulé au volant (N·m) à la commande du moteur (−1..1). Module pur, testé sous Node.
 *
 * Deux entrées bien séparées, dont le détail reste lisible jusqu'au bout :
 *  - le couple PHYSIQUE de la voiture (`Vehicle.steerTorque`), mis à l'échelle et filtré ici ;
 *  - les effets ARTIFICIELS (ffbEffects.ts), ajoutés ensuite, tous réglables.
 * Étapes : effort / détails → lissage → atténuation à l'arrêt → sensibilité → effets ajoutés →
 * gain → anti-saturation → compression douce → limites de sécurité.
 */
import { FfbEffects, NO_ROAD, type EffectTuning, type Road } from './ffbEffects';

export interface FfbTuning extends EffectTuning {
  /** Gain global (0..1,5). À 1, le moteur est à fond pour `FULL_NM` au volant. */
  strength: number;
  /** Sensibilité aux petites forces (0..1) : 0 = réponse linéaire. */
  sensitivity: number;
  /** Détails de route (0..3) : gain sur ce qui bouge plus vite que ~6 Hz (1 = tel que simulé). */
  detail: number;
  /** Lissage (0..1) : 0 = brut, 1 = très doux mais plus lent. */
  smoothing: number;
  /** Réduction de la force à basse vitesse et à l'arrêt (0..1). */
  parkingCut: number;
  /** Force maximale envoyée au moteur (0..1), limite de sécurité. */
  maxForce: number;
  /** Protection contre les effets violents (0..1) : plus haut, la force varie moins vite. */
  guard: number;
  /** Baisse seule le gain quand le moteur reste saturé, pour garder le relief des forces. */
  autoGain: boolean;
  /** Compensation du jeu mécanique des volants à engrenages (0..0,1). */
  minForce: number;
}

export const DEFAULT_TUNING: FfbTuning = {
  strength: 0.8, sensitivity: 0, detail: 2, smoothing: 0.25, parkingCut: 0.5, maxForce: 0.9, guard: 0.5, autoGain: true, minForce: 0.03,
  // Effets artificiels : seul l'amortissement est actif d'origine.
  damping: 0.4, friction: 0, grain: 0,
};

/** Couple au volant de la voiture (N·m) qui demande toute la force du moteur, à gain 100 %. */
export const FULL_NM = 7;
/** Au-delà de ce niveau, la force est comprimée au lieu d'être coupée net. */
const KNEE = 0.7;
/** L'anti-saturation ne descend jamais le gain sous cette part. */
const MIN_AUTO = 0.55;
/** Effort tenu qu'elle vise : juste sous la pleine force. */
const AUTO_LOAD = 0.95;

export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const room = 1 - KNEE;
  return Math.sign(x) * (KNEE + room * (1 - Math.exp(-(a - KNEE) / room)));
}

/** Sensibilité : relève les petites forces sans toucher à la pleine force (1 donne toujours 1). */
export function sensitive(x: number, k: number): number {
  return k > 0 ? (x * (1 + k)) / (1 + k * Math.min(1, Math.abs(x))) : x;
}

/** Variation maximale de la force (pleine échelle par seconde) selon la protection. */
export const slewLimit = (guard: number) => 30 - 24 * guard;

export class FfbSignal {
  tuning: FfbTuning = { ...DEFAULT_TUNING };
  readonly effects = new FfbEffects();
  private base = 0;
  private smooth = 0;
  private vel = 0;
  private out = 0;
  private ramp = 0;
  private load = 0;
  /** Part du temps passée en forte compression (0..1), pour le témoin de saturation. */
  clipping = 0;
  /** Demande avant compression (1 = plein moteur), et ses deux parts : physique et ajoutée. */
  demand = 0;
  physical = 0;
  added = 0;
  /** Gain de l'anti-saturation (1 = aucune réduction). */
  auto = 1;

  /** Coupe la force (pause, menu) ; elle reviendra progressivement. */
  reset(): void {
    this.base = this.smooth = this.vel = this.out = this.ramp = this.demand = this.clipping = this.physical = this.added = this.load = 0;
    this.auto = 1;
    this.effects.reset();
  }

  /**
   * @param torque couple PHYSIQUE au volant (N·m, + = droite), moyenné depuis le dernier appel
   * @param wheelVel vitesse du volant physique (rad/s, + = droite)
   * @param speed vitesse de la voiture (m/s)
   * @param road ce que les effets artificiels utilisent (centrage demandé, surface)
   */
  update(torque: number, wheelVel: number, speed: number, dt: number, road: Road = NO_ROAD): number {
    if (!(dt > 0)) return this.out;
    if (!Number.isFinite(torque) || !Number.isFinite(wheelVel) || !Number.isFinite(road.center)) {
      this.reset();
      return 0;
    }
    const t = this.tuning;
    const lp = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * dt);
    // --- Couple physique : effort (lent) et détails (rapides), réglables séparément.
    const detail = t.detail * (t.grain > 0 && road.surface ? 1 + (road.surface.detail - 1) * t.grain : 1);
    this.base += (torque - this.base) * lp(6);
    const mixed = this.base + (torque - this.base) * detail;
    this.smooth += (mixed - this.smooth) * lp(60 * Math.pow(0.07, t.smoothing));
    // À l'arrêt, le frottement des pneus est fort : on l'allège pour ménager le volant.
    const roll = Math.min(1, Math.abs(speed) / 5);
    const physical = sensitive((this.smooth / FULL_NM) * (1 - t.parkingCut * (1 - roll)), t.sensitivity);
    // --- Effets artificiels.
    this.vel += (wheelVel - this.vel) * lp(25);
    const added = this.effects.update(this.vel, speed, dt, t, road) / FULL_NM;
    // --- Gain et anti-saturation : seul un effort qui DURE baisse le gain, pas un choc.
    this.load += (Math.abs(physical + added) * t.strength - this.load) * lp(0.8);
    const goal = t.autoGain ? Math.max(MIN_AUTO, Math.min(1, AUTO_LOAD / Math.max(1e-6, this.load))) : 1;
    this.auto += (goal - this.auto) * lp(goal < this.auto ? 0.8 : 0.05);
    const gain = t.strength * this.auto;
    this.physical = physical * gain;
    this.added = added * gain;
    const f = this.physical + this.added;
    this.demand = f;
    this.clipping += ((Math.abs(f) > 1 ? 1 : 0) - this.clipping) * lp(0.5);
    let y = softClip(f);
    if (t.minForce > 0) y = Math.sign(y) * (Math.abs(y) * (1 - t.minForce) + t.minForce * Math.min(1, Math.abs(y) / 0.03));
    // --- Sécurité : montée progressive après une pause, plafond, et variation bornée (chocs).
    this.ramp = Math.min(1, this.ramp + dt / 0.8);
    y = Math.max(-t.maxForce, Math.min(t.maxForce, y)) * this.ramp;
    const step = slewLimit(t.guard) * dt;
    this.out += Math.max(-step, Math.min(step, y - this.out));
    return this.out;
  }
}
