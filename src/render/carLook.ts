/**
 * Ce que la route laisse sur la voiture, et la lumière qui la détache du décor :
 *
 * - Salissure : poussière, boue ou neige projetées par les roues s'accumulent sur le bas de caisse
 *   et derrière les roues, à la couleur de la matière soulevée (champ `fx` de SURFACES). La
 *   quantité vient du travail réel des pneus (vitesse, glissement), roue par roue ; la pluie de
 *   projections d'une surface mouillée rend la couche plus sombre et plus brillante. Rien n'est
 *   décidé à l'avance : une voiture qui roule propre reste propre.
 * - Lumière de contour : un liseré de lumière du ciel et du soleil sur la silhouette, plus fort à
 *   contre-jour (rim lighting), qui sépare la voiture d'un fond sombre.
 *
 * Tout est dans le shader des matériaux extérieurs de chaque voiture (peinture, plastiques,
 * jantes) : aucune texture, aucune passe de plus.
 */
import * as THREE from 'three';
import { SURFACES } from '../physics/ground';
import type { Vehicle } from '../physics/vehicle';

/** Lumière de contour, partagée par toutes les voitures : couleur (linéaire) × force. Réglée par l'heure. */
export const RIM = { uRim: { value: new THREE.Color(0, 0, 0) } };

const HEAD = /* glsl */ `
  uniform mat4 uCarInv;
  uniform vec4 uGrime;
  uniform vec3 uGrimeBox;
  uniform float uGrimeWet;
  uniform vec3 uRim;
  varying vec3 vCarWorld;
  float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float gNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(gHash(i), gHash(i + vec3(1, 0, 0)), f.x), mix(gHash(i + vec3(0, 1, 0)), gHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(gHash(i + vec3(0, 0, 1)), gHash(i + vec3(1, 0, 1)), f.x), mix(gHash(i + vec3(0, 1, 1)), gHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float gMask, gTone;
`;

/**
 * Où la saleté prend : surtout en bas (projections), en traînées étirées vers l'arrière, plus
 * derrière les passages de roues ; un peu partout quand la couche devient épaisse.
 */
const MASK = /* glsl */ `
  {
    vec3 lp = (uCarInv * vec4(vCarWorld, 1.0)).xyz;
    float h = clamp((lp.y - uGrimeBox.x) / max(uGrimeBox.y - uGrimeBox.x, 0.1), 0.0, 1.0);
    float n = gNoise(lp * vec3(2.2, 9.0, 6.0)) * 0.6 + gNoise(lp * vec3(7.0, 26.0, 18.0)) * 0.4;
    // Traînées couchées vers l'arrière, et gouttelettes au-dessus de la ligne de saleté.
    float streak = gNoise(lp * vec3(1.3, 22.0, 10.0));
    float drops = gNoise(lp * vec3(48.0, 70.0, 48.0));
    float rear = smoothstep(uGrimeBox.z, -uGrimeBox.z, lp.x);
    float m = (1.0 - smoothstep(0.0, 0.58, h)) * (0.7 + 0.3 * rear) + (n - 0.5) * 0.45 + (streak - 0.5) * 0.3;
    float a = uGrime.a;
    float cover = smoothstep(1.0 - a, 1.35 - a, m) * (0.5 + 0.5 * n);
    float speck = step(0.83 - 0.25 * a, drops) * smoothstep(-0.1, 0.4, m + a * 0.3 - 0.5);
    gMask = clamp(cover + speck * 0.55, 0.0, 0.92) * min(1.0, a * 3.0);
    gTone = 0.75 + 0.35 * n;
  }
`;

/** Ajoute la salissure (et la lumière de contour si `rim`) à un matériau extérieur. */
function patchMaterial(m: THREE.MeshStandardMaterial, u: Record<string, THREE.IUniform>, rim: boolean): void {
  const before = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    Object.assign(sh.uniforms, u, RIM);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCarWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace(
        '#include <lights_physical_fragment>',
        `${MASK}
        diffuseColor.rgb = mix(diffuseColor.rgb, uGrime.rgb * gTone * mix(0.85, 0.5, uGrimeWet), gMask);
        metalnessFactor *= 1.0 - gMask;
        roughnessFactor = mix(roughnessFactor, mix(0.92, 0.35, uGrimeWet), gMask);
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - gMask * (1.0 - 0.6 * uGrimeWet);
        #endif`,
      );
    if (rim)
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          // Liseré : rasant à la surface, plus fort quand on regarde vers le soleil (contre-jour).
          vec3 v = normalize(vViewPosition);
          float k = pow(1.0 - saturate(dot(normal, v)), 4.0);
          float back = 0.35;
          #if NUM_DIR_LIGHTS > 0
            back += 0.65 * saturate(dot(-v, directionalLights[0].direction));
          #endif
          outgoingLight += uRim * k * back * (1.0 - 0.8 * gMask);
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `${key()}-salissure${rim ? '-contour' : ''}`;
  m.needsUpdate = true;
}

/** Couleur de ce qu'une surface projette sur la caisse (linéaire), et son poids. */
function thrown(surface: number): { color: [number, number, number]; rate: number; wet: number } {
  const s = SURFACES[surface];
  const fx = s?.fx;
  if (!fx || fx.mark === 'rubber') return { color: [0.06, 0.055, 0.05], rate: 0.02 * (1 + 4 * (fx?.spray ?? 0)), wet: fx?.spray ?? 0 };
  return { color: fx.color, rate: 0.35 * fx.dust + 0.65 * fx.debris + 0.6 * (fx.spray ?? 0), wet: Math.min(1, (s.look?.wet ?? 0) + (fx.spray ?? 0)) };
}

const ONE = new THREE.Vector3(1, 1, 1);

export class CarGrime {
  /** Quantité (0..1), couleur moyenne de la couche (linéaire) et part mouillée. */
  amount = 0;
  private readonly u = {
    uCarInv: { value: new THREE.Matrix4() },
    uGrime: { value: new THREE.Vector4(0.3, 0.25, 0.18, 0) },
    // Bas et haut de la caisse, demi-longueur (repère du modèle).
    uGrimeBox: { value: new THREE.Vector3(0, 1.4, 2) },
    uGrimeWet: { value: 0 },
  };

  constructor(private car: Vehicle, private group: THREE.Object3D, body: THREE.Object3D, materials: { m: THREE.Material; rim: boolean }[]) {
    // Boîte de la caisse dans le repère du modèle (la voiture est encore à l'origine).
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(body);
    if (!box.isEmpty()) this.u.uGrimeBox.value.set(box.min.y, box.max.y, (box.max.x - box.min.x) / 2);
    const seen = new Set<THREE.Material>();
    for (const { m, rim } of materials) {
      if (seen.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
      seen.add(m);
      patchMaterial(m as THREE.MeshStandardMaterial, this.u, rim);
    }
  }

  /** Voiture lavée (départ, garage). */
  wash(): void {
    this.amount = 0;
    this.u.uGrime.value.w = 0;
    this.u.uGrimeWet.value = 0;
  }

  /** Une image : chaque roue au sol ajoute ce qu'elle projette ; la couche sèche ou se lave doucement. */
  update(dt: number): void {
    if (dt <= 0) return;
    const g = this.u.uGrime.value;
    let add = 0, wet = 0, r = 0, gg = 0, b = 0;
    const speed = Math.hypot(this.car.vel.x, this.car.vel.z);
    for (const w of this.car.wheels) {
      if (!w.contact) continue;
      const t = thrown(w.surface);
      // Ce qu'un pneu soulève croît avec la vitesse et avec le glissement (patinage, dérapage).
      const k = t.rate * Math.min(1, speed / 25) * (1 + 2.5 * Math.min(1, Math.abs(w.slip))) * dt;
      add += k;
      wet += t.wet * k;
      r += t.color[0] * k;
      gg += t.color[1] * k;
      b += t.color[2] * k;
    }
    // Environ une minute de piste sèche pour une caisse couverte ; la pluie de projections lave un peu.
    const gain = add * 0.018;
    if (add > 0) {
      const mix = Math.min(1, gain / Math.max(0.02, this.amount + gain));
      g.x += (r / add - g.x) * mix;
      g.y += (gg / add - g.y) * mix;
      g.z += (b / add - g.z) * mix;
      this.u.uGrimeWet.value += (wet / add - this.u.uGrimeWet.value) * Math.min(1, mix * 2);
    }
    this.amount = Math.min(1, this.amount + gain);
    // La boue sèche lentement.
    this.u.uGrimeWet.value = Math.max(0, this.u.uGrimeWet.value - dt * 0.004);
    g.w = this.amount;
    this.u.uCarInv.value.compose(this.group.position, this.group.quaternion, ONE).invert();
  }
}
