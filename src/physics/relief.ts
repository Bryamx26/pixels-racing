/**
 * Micro-relief du sol : la hauteur que les pneus rencontrent en plus du maillage (bosses de
 * l'asphalte, nids-de-poule des zones usées, mottes d'herbe, graviers, crans des vibreurs).
 * C'est du vrai relief : il passe par le pneu, la suspension puis la direction. Aucune
 * vibration n'est ajoutée ailleurs, ni au volant ni à la caméra.
 *
 * Chaque surface décrit son propre relief dans `SURFACES` (ground.ts) : une nouvelle surface
 * apporte le sien sans rien changer ici.
 */
import { surfaceRelief, type SurfaceId } from './ground';

export { noise2, roadWear } from './ground';

/** Hauteur du micro-relief (m) sous un pneu, selon la surface. */
export function circuitRelief(x: number, z: number, s: SurfaceId): number {
  return surfaceRelief(x, z, s);
}
