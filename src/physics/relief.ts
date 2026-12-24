/**
 * Micro-relief du sol : la hauteur que les pneus rencontrent en plus du maillage (bosses de
 * l'asphalte, nids-de-poule des zones usées, mottes d'herbe, graviers, crans des vibreurs).
 * C'est du vrai relief : il passe par le pneu, la suspension puis la direction. Aucune
 * vibration n'est ajoutée ailleurs, ni au volant ni à la caméra.
 */
import { Surface } from './ground';

function hash(i: number, j: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Bruit de valeur lissé, −1..1, longueur d'onde ≈ 2 unités. */
export function noise2(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w) * 2 - 1;
}

/** Usure de la route (0 = lisse, 1 = dégradée). Le rendu s'en sert aussi pour les fissures. */
export function roadWear(x: number, z: number): number {
  const v = noise2(x * 0.011 + 3.7, z * 0.011 - 1.3) * 0.7 + noise2(x * 0.034, z * 0.034) * 0.3;
  const t = Math.max(0, Math.min(1, (v + 0.05) / 0.4));
  return t * t * (3 - 2 * t);
}

/** Hauteur du micro-relief (m). */
export function circuitRelief(x: number, z: number, s: Surface): number {
  switch (s) {
    case Surface.Grass:
      return noise2(x * 0.9, z * 0.9) * 0.016 + noise2(x * 2.6, z * 2.6) * 0.007;
    case Surface.Gravel:
      return noise2(x * 1.4, z * 1.4) * 0.011 + noise2(x * 4.1, z * 4.1) * 0.006;
    case Surface.Dirt:
      // Tôle ondulée légère, ornières et cailloux.
      return noise2(x * 0.35, z * 0.35) * 0.012 + noise2(x * 1.7, z * 1.7) * 0.006 + noise2(x * 5.3, z * 5.3) * 0.003;
    case Surface.Kerb:
      return 0.006 * (Math.sin(x * 10.5) + Math.sin(z * 10.5));
    default: {
      const w = roadWear(x, z);
      return noise2(x * 0.13, z * 0.13) * 0.007 + noise2(x * 0.7, z * 0.7) * (0.0008 + 0.0042 * w) + noise2(x * 2.4, z * 2.4) * (0.0004 + 0.0026 * w);
    }
  }
}
