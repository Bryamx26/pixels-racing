/**
 * Ciel photographié au couchant : l'image HDR « Belfast Sunset (Pure Sky) » de Poly Haven (CC0),
 * chargée à la demande (environ 6 Mo) et seulement pour l'heure « Coucher ». Elle remplace le ciel
 * calculé comme fond ET comme source de la lumière indirecte et des reflets (la capture de
 * scene.ts photographie la scène avec ce fond).
 *
 * - Le soleil de la photo est retrouvé (pixel le plus lumineux) et l'image tournée pour qu'il soit
 *   dans l'axe du soleil du jeu : ombres, halo de brume et ciel concordent.
 * - L'image est mise à l'échelle du ciel calculé (luminance de l'horizon) : l'exposition, la brume
 *   et l'étalonnage du couchant restent justes. Le disque du soleil est plafonné (le halo du bloom
 *   le dessine), sinon il brûlerait la lumière indirecte.
 * - Sans réseau, ou si le chargement échoue, le ciel calculé reste : rien ne casse.
 */
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export const HDRI_URL = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/belfast_sunset_puresky_2k.hdr';

export interface HdriLook {
  texture: THREE.DataTexture;
  /** Direction du soleil de la photo (azimut atan2(z, x) et hauteur, radians). */
  sunAzimuth: number;
  sunElevation: number;
  /** Luminance moyenne de la bande d'horizon (0..10°). */
  horizon: number;
}

export class HdriSky {
  /** Interrupteur (Paramètres > Effets visuels). */
  enabled = true;
  look: HdriLook | null = null;
  failed = false;
  private loading: Promise<HdriLook | null> | null = null;

  constructor(readonly url = new URLSearchParams(location.search).get('hdri') ?? HDRI_URL) {}

  /** Charge l'image une fois ; null si elle n'est pas disponible. */
  load(): Promise<HdriLook | null> {
    if (!this.loading)
      this.loading = new HDRLoader()
        .setDataType(THREE.FloatType)
        .loadAsync(this.url)
        .then((t) => (this.look = prepare(t)))
        .catch((e) => {
          console.warn('Ciel HDRI indisponible, ciel calculé gardé :', e);
          this.failed = true;
          return null;
        });
    return this.loading;
  }
}

/** Trouve le soleil, plafonne son disque, passe en demi-flottants (filtrage linéaire partout). */
function prepare(t: THREE.DataTexture): HdriLook {
  const { width: w, height: h } = t.image as { width: number; height: number };
  const src = t.image.data as Float32Array;
  let best = 0, bi = 0, sum = 0, n = 0;
  for (let y = 0; y < h; y++) {
    // Rangée 0 = haut de l'image (zénith) ; hauteur = (0,5 − v) · π.
    const el = (0.5 - (y + 0.5) / h) * Math.PI;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = 0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2];
      if (l > best) (best = l), (bi = y * w + x);
      if (el > 0 && el < 0.17) (sum += l), n++;
    }
  }
  const horizon = sum / Math.max(1, n);
  const cap = horizon * 60;
  const out = new Uint16Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const r = src[i * 4], g = src[i * 4 + 1], b = src[i * 4 + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = l > cap ? cap / l : 1;
    out[i * 4] = THREE.DataUtils.toHalfFloat(r * k);
    out[i * 4 + 1] = THREE.DataUtils.toHalfFloat(g * k);
    out[i * 4 + 2] = THREE.DataUtils.toHalfFloat(b * k);
    out[i * 4 + 3] = 0x3c00;
  }
  t.dispose();
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.flipY = true;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const sx = bi % w, sy = Math.floor(bi / w);
  // Équirectangulaire de Three.js : u = atan(z, x) / 2π + 0,5.
  return { texture: tex, sunAzimuth: ((sx + 0.5) / w - 0.5) * Math.PI * 2, sunElevation: (0.5 - (sy + 0.5) / h) * Math.PI, horizon };
}
