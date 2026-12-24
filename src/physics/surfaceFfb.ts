/**
 * Caractère d'une surface dans le volant. Les VRAIES vibrations viennent du relief sous les pneus
 * (`Ground.relief`) ; ces valeurs ne servent qu'à l'effet facultatif « Grain des surfaces »
 * (src/input/ffbEffects.ts), coupé d'origine.
 */
import { SURFACES, type SurfaceInfo } from './ground';

export interface SurfaceFfb {
  /** Gain des vibrations physiques sur cette surface (1 = telles que simulées). */
  detail: number;
  /** Force du grain ajouté (0..1). */
  texture: number;
  /** Distance entre deux grains (m) : la fréquence suit donc la vitesse. */
  wavelength: number;
}

const cache: (SurfaceFfb | undefined)[] = [];

/** Réglage de la surface `id` ; à défaut d'un réglage `ffb`, il est déduit de sa rugosité. */
export function surfaceFfb(id: number): SurfaceFfb {
  const info = SURFACES[id] as (SurfaceInfo & { ffb?: SurfaceFfb }) | undefined;
  if (info?.ffb) return info.ffb;
  return (cache[id] ??= { detail: 1, texture: Math.min(1, info?.rough ?? 0), wavelength: 0.45 });
}
