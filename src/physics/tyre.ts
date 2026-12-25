/**
 * Modèle de pneu : « formule magique » de Pacejka, combinée par la méthode des glissements
 * normalisés (le pneu a une seule réserve d'adhérence, partagée entre freinage/accélération et
 * virage), avec sensibilité à la charge et couple d'auto-alignement pour le volant.
 *
 * Les glissements arrivent déjà « relaxés » (voir vehicle.ts) : le pneu se déforme avant de
 * glisser, ce qui donne des forces progressives et une voiture stable à basse vitesse.
 */
export interface TyreParams {
  /** Adhérence maximale à la charge nominale (sport : ~1,15). */
  mu: number;
  /** Charge nominale (N) et perte d'adhérence quand la charge augmente. */
  loadRef: number;
  loadSens: number;
  /** Glissement longitudinal au pic (ratio) et dérive au pic (rad). */
  peakSlip: number;
  peakAngle: number;
  /** Forme de la courbe : C règle ce qui reste après le pic (glisse). */
  shapeC: number;
  shapeE: number;
  /** Chasse pneumatique à faible dérive (m), pour l'auto-alignement. */
  trail: number;
  /** Rayon (m), inertie de la roue complète (kg·m²) et longueurs de relaxation (m). */
  radius: number;
  inertia: number;
  relaxLong: number;
  relaxLat: number;
  /** Pneus terre : multiplie l'adhérence des sols meubles (herbe, terre, graviers). */
  loose?: number;
}

/** Pneus avant (réponse vive). */
export const SPORT_TYRE: TyreParams = {
  mu: 1.12,
  loadRef: 5000,
  loadSens: 0.12,
  peakSlip: 0.1,
  peakAngle: 0.13,
  shapeC: 1.45,
  shapeE: 0.25,
  trail: 0.045,
  radius: 0.336,
  inertia: 1.6,
  relaxLong: 0.12,
  relaxLat: 0.38,
};

/** Pneus arrière : plus larges, plus raides en dérive et un peu plus adhérents (stabilité). */
export const SPORT_TYRE_REAR: TyreParams = { ...SPORT_TYRE, mu: 1.16, peakAngle: 0.12, inertia: 1.7, shapeC: 1.42 };

/** B tel que la courbe atteigne son pic pour un glissement normalisé de 1. */
function solveB(C: number, E: number): number {
  const target = Math.PI / (2 * C);
  let lo = 0.01, hi = 50;
  for (let i = 0; i < 60; i++) {
    const B = (lo + hi) / 2;
    const v = Math.atan(B - E * (B - Math.atan(B)));
    if (v < target) lo = B;
    else hi = B;
  }
  return (lo + hi) / 2;
}

export interface TyreForces {
  /** Force longitudinale (N, positive = pousse vers l'avant de la roue). */
  fx: number;
  /** Force latérale (N, positive = vers la droite de la roue). */
  fy: number;
  /** Couple d'auto-alignement (N·m, autour de l'axe vertical, + = tourne la roue vers la gauche). */
  mz: number;
  /** Glissement combiné normalisé (1 = pic d'adhérence, >1 = la roue glisse). */
  slip: number;
}

export class Tyre {
  private B: number;
  constructor(readonly p: TyreParams) {
    this.B = solveB(p.shapeC, p.shapeE);
  }

  /** Courbe normalisée 0..1 (pic = 1 en s = 1). */
  shape(s: number): number {
    const { shapeC: C, shapeE: E } = this.p;
    const Bs = this.B * s;
    return Math.sin(C * Math.atan(Bs - E * (Bs - Math.atan(Bs))));
  }

  /** Adhérence disponible pour une charge (N) et une surface (grip relatif). */
  /** Glissement longitudinal (ratio) qui donne le pic d'adhérence à cette charge. */
  peakKappa(fz: number, peakScale = 1): number {
    return this.p.peakSlip * peakScale * clampLoad(0.85 + 0.15 * (fz / this.p.loadRef));
  }

  /**
   * Part de la longueur de relaxation qui reste quand le pneu travaille (modèle à brosse) : seule
   * la partie avant de l'aire de contact adhère encore et se déforme, l'arrière glisse déjà. Plus
   * le pneu approche de la limite, plus sa force suit vite un coup de volant ou de frein.
   */
  static relaxScale(slip: number): number {
    return 0.35 + 0.65 * Math.exp(-slip * slip);
  }

  maxForce(fz: number, grip: number): number {
    const { mu, loadRef, loadSens } = this.p;
    const m = mu * Math.max(0.6, 1 - loadSens * (fz / loadRef - 1));
    return m * fz * grip;
  }

  /**
   * @param fz charge verticale (N)
   * @param kappa glissement longitudinal (ratio, + = la roue tourne plus vite que le sol)
   * @param alpha dérive (tan de l'angle, + = la roue glisse vers sa droite)
   * @param grip adhérence de la surface
   * @param peakScale élargissement du pic (sol meuble)
   * @param lateral adhérence de la surface en travers (par défaut = grip) : ellipse d'adhérence
   */
  forces(fz: number, kappa: number, alpha: number, grip: number, out: TyreForces, peakScale = 1, lateral = grip): TyreForces {
    if (fz <= 0) {
      out.fx = out.fy = out.mz = out.slip = 0;
      return out;
    }
    // Plus le pneu est chargé, plus il lui faut de dérive pour donner son maximum.
    const wide = peakScale * clampLoad(0.85 + 0.15 * (fz / this.p.loadRef));
    const sx = kappa / (this.p.peakSlip * wide);
    const sy = alpha / (this.p.peakAngle * wide);
    const s = Math.hypot(sx, sy);
    const D = this.maxForce(fz, grip);
    if (s < 1e-9) {
      out.fx = out.fy = out.mz = out.slip = 0;
      return out;
    }
    const f = D * this.shape(s);
    out.fx = (f * sx) / s;
    // La roue glisse vers la droite : le sol la pousse vers la gauche.
    out.fy = ((-f * sy) / s) * (grip > 0 ? lateral / grip : 1);
    // Chasse pneumatique : l'aire de contact s'allonge avec la charge (√Fz) ; elle s'effondre à
    // l'approche de la limite, car l'arrière du contact glisse déjà. C'est ce qui allège le volant
    // AVANT que la force latérale ne chute.
    const t = this.p.trail * Math.sqrt(fz / this.p.loadRef) * (Math.exp(-1.5 * s * s) - 0.05 * Math.min(1, s));
    out.mz = out.fy * t;
    out.slip = s;
    return out;
  }
}

const clampLoad = (v: number) => (v < 0.8 ? 0.8 : v > 1.3 ? 1.3 : v);
