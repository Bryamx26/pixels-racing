/**
 * Ce que le travail d'un pneu produit au sol : trace, fumée, poussière, projections. Tout se
 * déduit de l'état physique de la roue (glissement, force, charge, vitesse) ; aucun effet n'est
 * déclenché par une touche ou une vitesse affichée. Sans Three.js : testé sous Node.
 */
import { SURFACES, type SurfaceFx, type SurfaceId } from './ground';
import type { WheelState } from './vehicle';

const cache: (SurfaceFx | undefined)[] = [];

/** Effets d'une surface ; à défaut d'un champ `fx`, ils sont déduits de sa nature. */
export function surfaceFx(id: SurfaceId): SurfaceFx {
  const s = SURFACES[id];
  if (s?.fx) return s.fx;
  const loose = s?.loose ?? 0;
  const c = s?.look?.color ?? (s?.look?.snow ? [0.85, 0.9, 0.95] : [0.3, 0.24, 0.17]);
  return (cache[id] ??= {
    mark: s?.look?.snow ? 'snow' : loose > 0.4 ? 'soil' : 'rubber',
    depth: loose * 0.5,
    color: [c[0], c[1], c[2]],
    track: loose > 0.4 ? [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35] : [0.012, 0.012, 0.013],
    smoke: 1 - loose,
    dust: loose * (1 - (s?.look?.wet ?? 0)),
    debris: loose,
    spray: s?.look?.wet ?? 0,
  });
}

/** Production d'un pneu : intensités 0..1 pour la trace, particules par seconde pour le reste. */
export interface TyreWork {
  /** Trace : intensité, part de glisse (0 = sculptures nettes, 1 = étalée), bourrelet sur les bords. */
  mark: number;
  smear: number;
  heap: number;
  smoke: number;
  /** Miettes de gomme. */
  crumbs: number;
  dust: number;
  debris: number;
  spray: number;
  /** Vitesse de la bande de roulement par rapport au sol (m/s). */
  slide: number;
}

export const newWork = (): TyreWork => ({ mark: 0, smear: 0, heap: 0, smoke: 0, crumbs: 0, dust: 0, debris: 0, spray: 0, slide: 0 });

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Charge (N) d'une roue de voiture à l'arrêt, référence des gains. */
const LOAD = 4000;

/**
 * Travail d'une roue au sol.
 * @param speed vitesse du point de contact (m/s)
 * @param heat chaleur accumulée par la gomme (kW, voir `heatUp`)
 */
export function tyreWork(w: WheelState, fx: SurfaceFx, speed: number, heat: number, out: TyreWork): TyreWork {
  out.mark = out.smear = out.heap = out.smoke = out.crumbs = out.dust = out.debris = out.spray = out.slide = 0;
  if (!w.contact || w.load < 50) return out;
  const slide = Math.hypot(w.slipX, w.slipY);
  const load = Math.min(1.6, w.load / LOAD);
  // Glisse par mètre parcouru : c'est elle, et non la vitesse, qui use le pneu et creuse le sol.
  const ratio = Math.min(1.6, slide / Math.max(speed, 1.5));
  out.slide = slide;
  out.smear = smooth(0.08, 0.5, ratio);
  if (fx.mark === 'rubber') {
    // Gomme arrachée par mètre = force de frottement × glisse par mètre.
    out.mark = smooth(380, 2100, Math.hypot(w.fx, w.fy) * ratio) * Math.min(1, 0.25 + fx.smoke);
    out.smoke = fx.smoke * 46 * smooth(14, 75, heat);
    out.crumbs = fx.smoke * 34 * smooth(45, 130, heat);
  } else {
    const dig = smooth(0.04, 0.7, ratio) * Math.min(1, slide / 1.2);
    // Le sol ne se marque que si la roue avance ou patine.
    const move = Math.min(1, (speed + slide) / 0.6);
    out.mark = move * Math.min(1, (fx.depth * (0.75 + 0.25 * load) + (1 - fx.depth) * dig * (0.45 + fx.debris * 0.5)));
    out.heap = Math.min(1, dig * load);
  }
  const roll = Math.min(1.6, speed / 28);
  out.dust = fx.dust * load * (48 * roll ** 1.4 + 80 * smooth(0.5, 7, slide));
  out.debris = fx.debris * load * (10 * smooth(5, 28, speed) + 100 * smooth(0.7, 9, slide));
  out.spray = fx.spray * load * (44 * smooth(5, 32, speed) + 14 * smooth(1, 9, slide));
  return out;
}

/** Chaleur de la bande de roulement : suit la puissance de frottement (kW) avec un peu de retard. */
export function heatUp(heat: number, w: WheelState, dt: number): number {
  const p = w.contact ? (Math.hypot(w.fx, w.fy) * Math.hypot(w.slipX, w.slipY)) / 1000 : 0;
  // La gomme chauffe vite et refroidit lentement.
  return heat + (Math.min(p, 220) - heat) * (1 - Math.exp(-dt / (p > heat ? 0.18 : 0.55)));
}
