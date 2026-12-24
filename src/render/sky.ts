/** Ciel physique avec nuages, calculé une fois par ambiance dans une carte cubique HDR. */
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export interface SkyLook {
  /** Hauteur et direction du soleil (degrés). */
  elevation: number;
  azimuth: number;
  turbidity: number;
  rayleigh: number;
  /** Luminosité du ciel et part de nuages (0..1). */
  gain: number;
  clouds: number;
  cloudLit: [number, number, number];
  cloudShade: [number, number, number];
}

const CLOUDS = /* glsl */ `
  uniform float uClouds, uGain;
  uniform vec3 uLit, uShade;
  float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 7; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
`;

export class SkyBaker {
  private sky = new Sky();
  private scene = new THREE.Scene();
  readonly sunDir = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer) {
    this.sky.scale.setScalar(1000);
    this.scene.add(this.sky);
    const m = this.sky.material;
    Object.assign(m.uniforms, { uClouds: { value: 0 }, uGain: { value: 1 }, uLit: { value: new THREE.Vector3() }, uShade: { value: new THREE.Vector3() } });
    m.fragmentShader = m.fragmentShader.replace('void main() {', `${CLOUDS}\nvoid main() {`).replace(
      'gl_FragColor = vec4( retColor, 1.0 );',
      /* glsl */ `
      vec3 dir = normalize(vWorldPosition - cameraPosition);
      // Disque solaire borné : le reste de l'éclat vient de la lumière directionnelle.
      retColor = min(retColor, vec3(14.0)) * uGain;
      if (dir.y > 0.0) {
        vec2 p = dir.xz / (dir.y + 0.09) * 1.15;
        float n = fbm(p + 0.35 * fbm(p * 1.9 + 4.0));
        float cover = smoothstep(0.62 - uClouds * 0.3, 0.86 - uClouds * 0.2, n);
        // Épaisseur vers le soleil : les nuages ont un côté clair et un ventre gris.
        float toSun = fbm(p + normalize(vSunDirection.xz + 1e-4) * 0.16);
        float light = clamp(0.62 + (n - toSun) * 3.2, 0.0, 1.0);
        float glow = pow(max(dot(dir, vSunDirection), 0.0), 9.0);
        vec3 cl = mix(uShade, uLit, light) + uLit * glow * 0.6;
        // Voile fin en altitude.
        float veil = smoothstep(0.45, 0.9, fbm(p * vec2(0.35, 1.3) + 9.0)) * 0.3;
        retColor = mix(retColor, uLit * 0.85, veil * smoothstep(0.02, 0.3, dir.y) * uClouds);
        retColor = mix(retColor, cl, cover * smoothstep(0.0, 0.16, dir.y));
      }
      gl_FragColor = vec4(retColor, 1.0);`,
    );
  }

  /** Calcule le ciel ; renvoie la carte et la couleur moyenne de l'horizon (pour la brume). */
  bake(look: SkyLook, size: number): { cube: THREE.WebGLCubeRenderTarget; horizon: THREE.Color } {
    const u = this.sky.material.uniforms;
    u.turbidity.value = look.turbidity;
    u.rayleigh.value = look.rayleigh;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;
    this.sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - look.elevation), THREE.MathUtils.degToRad(look.azimuth));
    u.sunPosition.value.copy(this.sunDir);
    u.uGain.value = look.gain;
    u.uClouds.value = look.clouds;
    u.uLit.value.set(...look.cloudLit);
    u.uShade.value.set(...look.cloudShade);
    const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    new THREE.CubeCamera(0.1, 2000, cube).update(this.renderer, this.scene);
    // Horizon : moyenne d'une ligne juste au-dessus du milieu, sur les quatre faces latérales.
    const horizon = new THREE.Color(0, 0, 0);
    const row = new Uint16Array(size * 4);
    let n = 0;
    for (const face of [0, 1, 4, 5])
      for (const y of [0.46, 0.54]) {
        this.renderer.readRenderTargetPixels(cube as unknown as THREE.WebGLRenderTarget, 0, Math.round(size * y), size, 1, row, face);
        // Une des deux lignes est sous l'horizon selon l'orientation : on garde la plus claire.
        const c = new THREE.Color(0, 0, 0);
        for (let i = 0; i < size; i += 8) {
          c.r += Math.min(2, THREE.DataUtils.fromHalfFloat(row[i * 4]));
          c.g += Math.min(2, THREE.DataUtils.fromHalfFloat(row[i * 4 + 1]));
          c.b += Math.min(2, THREE.DataUtils.fromHalfFloat(row[i * 4 + 2]));
        }
        horizon.add(c.multiplyScalar(8 / size));
        n++;
      }
    return { cube, horizon: horizon.multiplyScalar(1 / n) };
  }
}
