/**
 * Du couple simulé au volant (N·m) à la commande du moteur (−1..1). Module pur, testé sous Node.
 *
 * Il ne crée aucune force : il met à l'échelle, filtre et borne ce que la physique calcule.
 * Il n'y a ni ressort de rappel, ni effet scripté (vibreur, choc) : les vibrations viennent du
 * relief sous les pneus. Étapes : séparation effort / détails → lissage → atténuation à l'arrêt
 * → amortissement → gain → compression douce (anti-clipping) → limites de sécurité.
 */
export interface FfbTuning {
  /** Intensité générale (0..1,5). À 1, le moteur est à fond pour `FULL_NM` au volant. */
  strength: number;
  /** Détails de route (0..3) : gain sur ce qui bouge plus vite que ~6 Hz (1 = tel que simulé). */
  detail: number;
  /** Lissage (0..1) : 0 = brut, 1 = très doux mais plus lent. */
  smoothing: number;
  /** Amortissement contre les oscillations (0..1). */
  damping: number;
  /** Réduction de la force à basse vitesse et à l'arrêt (0..1). */
  parkingCut: number;
  /** Force maximale envoyée au moteur (0..1), limite de sécurité. */
  maxForce: number;
  /** Compensation du jeu mécanique des volants à engrenages (0..0,1). */
  minForce: number;
}

export const DEFAULT_TUNING: FfbTuning = { strength: 0.8, detail: 2, smoothing: 0.25, damping: 0.4, parkingCut: 0.5, maxForce: 0.9, minForce: 0.03 };

/** Couple au volant de la voiture (N·m) qui demande toute la force du moteur, à intensité 100 %. */
export const FULL_NM = 7;
/** Au-delà de ce niveau, la force est comprimée au lieu d'être coupée net. */
const KNEE = 0.7;

export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const room = 1 - KNEE;
  return Math.sign(x) * (KNEE + room * (1 - Math.exp(-(a - KNEE) / room)));
}

export class FfbSignal {
  tuning: FfbTuning = { ...DEFAULT_TUNING };
  private base = 0;
  private smooth = 0;
  private vel = 0;
  private out = 0;
  private ramp = 0;
  /** Part du temps passée en forte compression (0..1), pour le témoin de saturation. */
  clipping = 0;
  /** Demande avant compression (1 = plein moteur). */
  demand = 0;

  /** Coupe la force (pause, menu) ; elle reviendra progressivement. */
  reset(): void {
    this.base = this.smooth = this.vel = this.out = this.ramp = this.demand = this.clipping = 0;
  }

  /**
   * @param torque couple au volant (N·m, + = droite), moyenné depuis le dernier appel
   * @param wheelVel vitesse du volant physique (rad/s, + = droite)
   * @param speed vitesse de la voiture (m/s)
   */
  update(torque: number, wheelVel: number, speed: number, dt: number): number {
    if (!(dt > 0)) return this.out;
    if (!Number.isFinite(torque) || !Number.isFinite(wheelVel)) {
      this.reset();
      return 0;
    }
    const t = this.tuning;
    const lp = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * dt);
    // Effort (lent) et détails (rapides), réglables séparément.
    this.base += (torque - this.base) * lp(6);
    const mixed = this.base + (torque - this.base) * t.detail;
    this.smooth += (mixed - this.smooth) * lp(60 * Math.pow(0.07, t.smoothing));
    this.vel += (wheelVel - this.vel) * lp(25);
    let f = this.smooth / FULL_NM;
    // À l'arrêt, le frottement des pneus est fort : on l'allège pour ménager le volant.
    const roll = Math.min(1, Math.abs(speed) / 5);
    f *= 1 - t.parkingCut * (1 - roll);
    // Amortissement : s'oppose à la vitesse du volant, jamais à son angle.
    // Il augmente avec la vitesse, comme sur une direction assistée : à 160 km/h, le retard du
    // volant (moteur, USB) suffirait sinon à entretenir un guidonnage.
    f -= this.vel * 0.22 * t.damping * (0.35 + Math.min(1.8, Math.abs(speed) / 27));
    f *= t.strength;
    this.demand = f;
    this.clipping += ((Math.abs(f) > 1 ? 1 : 0) - this.clipping) * lp(0.5);
    let y = softClip(f);
    if (t.minForce > 0) y = Math.sign(y) * (Math.abs(y) * (1 - t.minForce) + t.minForce * Math.min(1, Math.abs(y) / 0.03));
    // Sécurité : montée progressive après une pause, plafond, et variation bornée (chocs).
    this.ramp = Math.min(1, this.ramp + dt / 0.8);
    y = Math.max(-t.maxForce, Math.min(t.maxForce, y)) * this.ramp;
    const step = 18 * dt;
    this.out += Math.max(-step, Math.min(step, y - this.out));
    return this.out;
  }
}
