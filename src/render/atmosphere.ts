/**
 * Atmosphère : brume de distance, nappe de brouillard au ras du sol (plus dense dans les creux),
 * poussière en suspension, et lumière du soleil diffusée par cet air (halo du côté du soleil,
 * rayons à contre-jour). Le tout remplace le brouillard de Three.js dans TOUS les matériaux, sans
 * rendu supplémentaire : quelques opérations par pixel.
 *
 * L'épaisseur traversée est calculée exactement pour une densité qui décroît avec l'altitude
 * (intégrale le long du rayon de vue). Aux niveaux de qualité haute et ultra, un bruit qui
 * dérive avec le vent rend la nappe irrégulière (bancs de brume, poussière).
 *
 * Les uniformes sont partagés : leurs valeurs sont des objets ordinaires {x, y, z, w}, que
 * Three.js ne copie pas d'un matériau à l'autre ; une seule mise à jour par image suffit. Un
 * matériau qui n'a pas ces uniformes (ShaderMaterial maison) garde le brouillard ordinaire.
 */
import * as THREE from 'three';

type V4 = { x: number; y: number; z: number; w: number };
const v4 = (): V4 => ({ x: 0, y: 0, z: 0, w: 0 });

/** Uniformes partagés (voir l'en-tête). */
export const ATMO = {
  /** Direction vers le soleil (monde), force de la diffusion. */
  uAtmoSun: { value: v4() },
  /** Couleur du soleil (linéaire, déjà multipliée), netteté du halo. */
  uAtmoSunColor: { value: v4() },
  /** Altitude du fond de la nappe (m), décroissance (1/m), densité au fond (1/m), part du bruit (0..1). */
  uAtmoHeight: { value: v4() },
  /** Couleur de la poussière (linéaire) et sa part dans la nappe. */
  uAtmoDust: { value: v4() },
  /** Temps (s), dérive du vent (m/s en x et z). */
  uAtmoTime: { value: v4() },
};

const PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;

// Position dans le monde sans matrice de plus : la vue est une rotation et une translation.
const VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif
`;

const PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  uniform vec4 uAtmoSun, uAtmoSunColor, uAtmoHeight, uAtmoDust, uAtmoTime;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  float atmoHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float atmoNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(atmoHash(i), atmoHash(i + vec3(1, 0, 0)), f.x), mix(atmoHash(i + vec3(0, 1, 0)), atmoHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(atmoHash(i + vec3(0, 0, 1)), atmoHash(i + vec3(1, 0, 1)), f.x), mix(atmoHash(i + vec3(0, 1, 1)), atmoHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
#endif
`;

const FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  {
    float d = vFogDepth;
    #ifdef FOG_EXP2
      float tau = fogDensity * fogDensity * d * d;
    #else
      float tau = -log(max(1e-4, 1.0 - smoothstep(fogNear, fogFar, d)));
    #endif
    vec3 ro = cameraPosition, rd = vFogWorld - ro;
    float len = max(length(rd), 1e-3);
    vec3 dir = rd / len;
    vec3 col = fogColor;
    if (uAtmoHeight.z > 0.0) {
      // Densité H·exp(-k (y - y0)) intégrée de l'œil au point.
      float k = uAtmoHeight.y, dy = rd.y;
      float g = abs(k * dy) > 1e-3 ? (1.0 - exp(-k * dy)) / (k * dy) : 1.0 - 0.5 * k * dy;
      float od = uAtmoHeight.z * exp(-k * (ro.y - uAtmoHeight.x)) * len * g;
      if (uAtmoHeight.w > 0.0) {
        // Bancs : le bruit est lu une fois, au milieu du trajet dans la nappe (au plus 70 m).
        vec3 p = ro + dir * min(len * 0.5, 70.0);
        p.xz -= uAtmoTime.yz * uAtmoTime.x;
        float n = atmoNoise(p * vec3(0.045, 0.12, 0.045)) * 0.65 + atmoNoise(p * vec3(0.11, 0.3, 0.11) + 7.3) * 0.35;
        od *= mix(1.0, 0.25 + 1.5 * n, uAtmoHeight.w);
      }
      // La poussière (ou la neige soufflée) colore la nappe, pas la brume lointaine.
      col = mix(col, uAtmoDust.rgb, uAtmoDust.w * od / (od + tau + 1e-5));
      tau += od;
    }
    float fogFactor = 1.0 - exp(-tau);
    // Diffusion vers l'avant : l'air s'éclaire du côté du soleil (halo large et cœur serré).
    float mu = max(dot(dir, uAtmoSun.xyz), 0.0);
    float phase = pow(mu, uAtmoSunColor.w) * 0.7 + pow(mu, uAtmoSunColor.w * 8.0) * 1.6;
    col += uAtmoSunColor.rgb * uAtmoSun.w * phase;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, col, fogFactor);
  }
#endif
`;

let installed = false;

/** Remplace les morceaux de shader du brouillard et ajoute les uniformes partagés. À faire avant la première image. */
export function installAtmosphere(): void {
  if (installed) return;
  installed = true;
  THREE.ShaderChunk.fog_pars_vertex = PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = PARS_FRAGMENT;
  THREE.ShaderChunk.fog_fragment = FRAGMENT;
  for (const lib of Object.values(THREE.ShaderLib)) if ('fogDensity' in lib.uniforms) Object.assign(lib.uniforms, ATMO);
}

/** Air d'une scène : ce que règlent l'heure et le cadre (voir scene.ts). */
export interface AtmosphereLook {
  /** Densité de la nappe au fond (1/m) et sa hauteur caractéristique (m). */
  ground: number;
  height: number;
  /** Part du bruit (bancs), 0..1. */
  patchy: number;
  /** Couleur et part de la poussière. */
  dust: [number, number, number, number];
  /** Force de la diffusion du soleil, netteté du halo. */
  scatter: number;
  sharp: number;
}

export class Atmosphere {
  private time = 0;
  /** Altitude du fond des vallées de l'épreuve (m). */
  floor = 0;
  look: AtmosphereLook = { ground: 0, height: 30, patchy: 0, dust: [0, 0, 0, 0], scatter: 0, sharp: 6 };
  /** Bruit des bancs permis par la qualité. */
  detail = true;

  constructor() {
    installAtmosphere();
  }

  /** Soleil (direction, couleur linéaire et intensité) : appelé à chaque changement d'heure. */
  setSun(dir: THREE.Vector3, color: THREE.Color, intensity: number): void {
    const l = this.look;
    ATMO.uAtmoSun.value.x = dir.x;
    ATMO.uAtmoSun.value.y = dir.y;
    ATMO.uAtmoSun.value.z = dir.z;
    ATMO.uAtmoSun.value.w = l.scatter;
    const c = ATMO.uAtmoSunColor.value;
    c.x = color.r * intensity * 0.06;
    c.y = color.g * intensity * 0.06;
    c.z = color.b * intensity * 0.06;
    c.w = l.sharp;
    this.apply();
  }

  private apply(): void {
    const l = this.look, h = ATMO.uAtmoHeight.value, d = ATMO.uAtmoDust.value;
    h.x = this.floor;
    h.y = 1 / Math.max(1, l.height);
    h.z = l.ground;
    h.w = this.detail ? l.patchy : 0;
    [d.x, d.y, d.z, d.w] = l.dust;
  }

  /** Une image : le vent fait dériver les bancs de brume. */
  update(dt: number, wind: { x: number; z: number }): void {
    this.time += dt;
    const t = ATMO.uAtmoTime.value;
    t.x = this.time;
    t.y = wind.x;
    t.z = wind.z;
    this.apply();
  }
}
