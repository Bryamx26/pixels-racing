/**
 * Détail du couple au volant : d'où vient ce que le pilote sent.
 *
 * Chaque origine PHYSIQUE est le moment, autour du pivot de direction, d'une force que la
 * simulation applique réellement à la voiture. Leur somme est exactement `Vehicle.steerTorque`
 * (vérifié par les tests) : rien n'est ajouté pour « faire sentir » quelque chose.
 * Ce qui est ajouté pour le confort (centrage, friction, amortissement, grain) vit à part, dans
 * src/input/ffbEffects.ts.
 */
export const FORCE_KEYS = ['align', 'trail', 'load', 'drive', 'twist', 'column', 'impact'] as const;
export type ForceKey = (typeof FORCE_KEYS)[number];

/** Couples au volant (N·m, + = tire vers la droite). */
export type SteeringForces = Record<ForceKey, number>;

export const FORCE_NAMES: Record<ForceKey, string> = {
  /** Couple propre du pneu : il s'effondre avant la perte d'adhérence (sous-virage). */
  align: 'Auto-alignement du pneu',
  /** Force latérale × chasse mécanique : le poids du virage, et le contre-braquage en survirage. */
  trail: 'Force latérale et chasse',
  /** Charge verticale : poids de l'avant, bosses, suspension, butées. */
  load: 'Charge, bosses, suspension',
  /** Traction et freinage × déport au sol, et leurs écarts entre gauche et droite. */
  drive: 'Traction et freinage',
  /** Gomme tordue au sol en braquant, surtout à l'arrêt. */
  twist: 'Gomme tordue',
  /** Amortissement propre de la colonne et de la crémaillère de la voiture. */
  column: 'Colonne de direction',
  /** Chocs reçus par les roues avant (murs, rails, sol). */
  impact: 'Chocs sur les roues',
};

export const noForces = (): SteeringForces => ({ align: 0, trail: 0, load: 0, drive: 0, twist: 0, column: 0, impact: 0 });

export function clearForces(f: SteeringForces): void {
  for (const k of FORCE_KEYS) f[k] = 0;
}

/** Raideur (N·m par radian de volant) et plafond (N·m) du centrage artificiel à 100 %. */
const CENTER_K = 2.2, CENTER_MAX = 3.5;

/**
 * Centrage ARTIFICIEL (N·m, + = droite) : un ressort ajouté, qui n'existe pas dans la voiture.
 * `gain` vaut 0 d'origine : seuls les pneus ramènent alors le volant.
 */
export function centeringTorque(angle: number, gain: number): number {
  if (!(gain > 0)) return 0;
  return -Math.max(-CENTER_MAX, Math.min(CENTER_MAX, angle * CENTER_K)) * gain;
}
