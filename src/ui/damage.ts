/** Silhouette des dégâts : cinq zones de la carrosserie, vues de dessus, l'avant en haut. */
import { zoneDamage } from '../physics/softbody';
import type { Vehicle } from '../physics/vehicle';

export type Zone = 'front' | 'rear' | 'left' | 'right' | 'roof';
export type Damage = Record<Zone, number>;
const RECTS: [Zone, number, number, number, number][] = [
  ['front', 12, 4, 54, 30],
  ['left', 8, 38, 12, 58],
  ['right', 58, 38, 12, 58],
  ['roof', 25, 44, 28, 46],
  ['rear', 12, 100, 54, 30],
];

/** Dégâts par zone, de 0 (neuf) à 1 (très abîmé). */
export function carDamage(car: Vehicle): Damage {
  let left = 0, right = 0;
  for (const n of car.nodes) {
    if (n.zone !== 'side') continue;
    const d = Math.hypot(n.dx, n.dy, n.dz);
    if (n.z0 < 0) left = Math.max(left, d);
    else right = Math.max(right, d);
  }
  const cap = (v: number) => Math.min(1, v);
  return {
    front: cap(zoneDamage(car.nodes, 'front') / 0.4),
    rear: cap(zoneDamage(car.nodes, 'rear') / 0.35),
    roof: cap(zoneDamage(car.nodes, 'roof') / 0.25),
    left: cap(left / 0.2),
    right: cap(right / 0.2),
  };
}

/** Une zone est signalée au-delà de 3 % : en dessous, la tôle est à peine marquée. */
export const MARKED = 0.03;
export const damaged = (d: Damage): boolean => Object.values(d).some((v) => v > MARKED);

/** Prépare une silhouette ; la fonction renvoyée la colore. */
export function silhouette(svg: SVGSVGElement): (d: Damage) => void {
  svg.innerHTML = RECTS.map(([, x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('');
  const rects = [...svg.children] as SVGRectElement[];
  return (d) =>
    RECTS.forEach(([zone], i) => {
      const v = d[zone];
      // De l'orange pâle à l'orange vif ; sans dégât, la couleur vient de la feuille de style.
      rects[i].style.fill = v > MARKED ? `color-mix(in srgb, var(--alert) ${Math.round(40 + v * 60)}%, #ffd9cf)` : '';
    });
}
