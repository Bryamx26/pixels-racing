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
}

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
   */
  forces(fz: number, kappa: number, alpha: number, grip: number, out: TyreForces): TyreForces {
    if (fz <= 0) {
      out.fx = out.fy = out.mz = out.slip = 0;
      return out;
    }
    const sx = kappa / this.p.peakSlip;
    const sy = alpha / this.p.peakAngle;
    const s = Math.hypot(sx, sy);
    const D = this.maxForce(fz, grip);
    if (s < 1e-9) {
      out.fx = out.fy = out.mz = out.slip = 0;
      return out;
    }
    const f = D * this.shape(s);
    out.fx = (f * sx) / s;
    // La roue glisse vers la droite : le sol la pousse vers la gauche.
    out.fy = (-f * sy) / s;
    // Chasse pneumatique : forte en petite dérive, nulle au pic, un peu négative après.
    const t = this.p.trail * Math.max(-0.25, 1 - Math.abs(sy) * 0.9) * Math.max(0, 1 - Math.abs(sx) * 0.3);
    out.mz = out.fy * t;
    out.slip = s;
    return out;
  }
}
