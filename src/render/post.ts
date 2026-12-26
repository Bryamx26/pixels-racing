/**
 * Post-traitement HDR : image multi-échantillonnée → occlusion ambiante tirée de la profondeur
 * (demi-résolution) → halo des sources vives → étalonnage et tone mapping cinéma. L'occlusion
 * n'a besoin d'aucun second rendu de la scène ; l'étalonnage tient en une seule passe.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const AO_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 invProj;
  uniform vec2 texel;
  uniform float radius, projScale;
  varying vec2 vUv;
  vec3 at(vec2 uv) {
    float d = texture2D(tDepth, uv).r;
    vec4 p = invProj * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  void main() {
    vec3 p = at(vUv);
    float z = -p.z;
    if (z > 90.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
    // Normale : on garde le voisin le plus proche de chaque côté, pour des arêtes nettes.
    vec3 r = at(vUv + vec2(texel.x, 0.0)) - p, l = p - at(vUv - vec2(texel.x, 0.0));
    vec3 u = at(vUv + vec2(0.0, texel.y)) - p, d = p - at(vUv - vec2(0.0, texel.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
    float rad = min(radius * projScale / z, 0.16);
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float k = (float(i) + 0.5) / float(SAMPLES);
      float a = rot + float(i) * 2.39996;
      vec3 v = at(vUv + vec2(cos(a), sin(a) * ASPECT) * rad * k) - p;
      float vv = dot(v, v);
      float f = max(0.0, 1.0 - vv / (radius * radius));
      sum += f * max(0.0, dot(v, n) - 0.012 - z * 0.0012) / sqrt(vv + 0.0004);
    }
    float ao = max(0.0, 1.0 - sum * 2.1 / float(SAMPLES));
    gl_FragColor = vec4(mix(ao, 1.0, smoothstep(45.0, 90.0, z)), z, 0.0, 1.0);
  }`;

const COMBINE_FRAG = /* glsl */ `
  uniform sampler2D tColor, tAo;
  uniform vec2 texel;
  uniform float useAo;
  varying vec2 vUv;
  void main() {
    vec3 c = min(texture2D(tColor, vUv).rgb, vec3(40.0));
    if (useAo > 0.5) {
      // Flou 4 × 4 qui respecte la profondeur (efface le grain du tirage).
      float z = texture2D(tAo, vUv).g, s = 0.0, w = 0.0;
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
        vec2 t = texture2D(tAo, vUv + (vec2(float(x), float(y)) - 1.5) * texel).rg;
        float k = 1.0 / (0.02 + abs(t.g - z) / max(z, 0.1));
        s += t.r * k;
        w += k;
      }
      float ao = s / w;
      // Les surfaces très éclairées gardent leur lumière directe.
      c *= mix(ao, 1.0, smoothstep(0.7, 3.0, max(c.r, max(c.g, c.b))) * 0.6);
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

/**
 * Étalonnage, dans l'ordre d'une chaîne de cinéma : exposition → balance des blancs → courbe
 * filmique (ACES ajustée, épaule douce, hautes lumières qui se désaturent) → couleur des ombres
 * et des hautes lumières (split toning) → saturation → sRGB → contraste → vignettage, avec un
 * tramage d'un demi-niveau qui efface les bandes du ciel.
 */
const GRADE_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform float exposure, saturation, contrast, vignette, toe;
  uniform vec3 balance, shadows, highlights;
  varying vec2 vUv;
  // ACES ajustée (Hill) : la même que Three.js, appliquée ici pour placer l'étalonnage autour.
  vec3 rrt(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }
  vec3 aces(vec3 c) {
    const mat3 i = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 o = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    return clamp(o * rrt(i * c), 0.0, 1.0);
  }
  vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  void main() {
    vec3 c = texture2D(tColor, vUv).rgb * exposure * balance / 0.6;
    c = aces(c);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Ombres et hautes lumières teintées, en proportion (les noirs restent noirs).
    c *= 1.0 + shadows * (1.0 - smoothstep(0.0, 0.4, l)) + highlights * smoothstep(0.3, 1.0, l);
    c = max(mix(vec3(l), c, saturation), 0.0);
    c = srgb(clamp(c, 0.0, 1.0));
    // Contraste en S autour du gris moyen (à l'écran), pied relevé : les noirs ne sont jamais bouchés.
    c = clamp((c - 0.46) * contrast + 0.46, 0.0, 1.0);
    c = c + toe * (1.0 - c) * (1.0 - c) * (1.0 - c);
    vec2 q = vUv - 0.5;
    c *= 1.0 - vignette * smoothstep(0.2, 0.95, dot(q, q) * 2.2);
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(gl_FragCoord.xy + 0.37, vec2(39.346, 11.135))) * 24634.6345);
    gl_FragColor = vec4(c + (n - 1.0) / 255.0, 1.0);
  }`;

/** Étalonnage d'une ambiance (voir GRADE_FRAG). */
export interface Grade {
  /** Multiplicateur de chaque canal avant la courbe (température). */
  balance: [number, number, number];
  saturation: number;
  contrast: number;
  /** Teinte des ombres et des hautes lumières (écarts relatifs par canal, autour de 0). */
  shadows: [number, number, number];
  highlights: [number, number, number];
  vignette: number;
  /** Relève des noirs (0..0,05). */
  toe: number;
  /** Force du halo (bloom) : plus fort à la nuit tombante, quand les feux comptent. */
  bloom: number;
}

export const NEUTRAL_GRADE: Grade = { balance: [1, 1, 1], saturation: 1, contrast: 1, shadows: [0, 0, 0], highlights: [0, 0, 0], vignette: 0.15, toe: 0.01, bloom: 1 };

export interface PostOptions {
  samples: number;
  /** Nombre de tirages d'occlusion ambiante (0 = coupée). */
  ao: number;
  bloom: number;
}

export class PostPipeline {
  private scene: THREE.WebGLRenderTarget;
  private mid: THREE.WebGLRenderTarget;
  private half: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private mixMat: THREE.ShaderMaterial;
  private aoQuad: FullScreenQuad;
  private mixQuad: FullScreenQuad;
  private bloom: UnrealBloomPass;
  private gradeMat: THREE.ShaderMaterial;
  private gradeQuad: FullScreenQuad;

  constructor(private renderer: THREE.WebGLRenderer, w: number, h: number, private o: PostOptions) {
    const type = THREE.HalfFloatType;
    this.scene = new THREE.WebGLRenderTarget(w, h, { type, samples: o.samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.mid = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
    this.half = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { type, format: THREE.RGFormat, depthBuffer: false });
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: AO_FRAG,
      defines: { SAMPLES: Math.max(1, o.ao), ASPECT: '1.0' },
      uniforms: { tDepth: { value: this.scene.depthTexture }, invProj: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, radius: { value: 0.75 }, projScale: { value: 1 } },
      depthTest: false,
      depthWrite: false,
    });
    this.mixMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMBINE_FRAG,
      uniforms: { tColor: { value: this.scene.texture }, tAo: { value: this.half.texture }, texel: { value: new THREE.Vector2() }, useAo: { value: o.ao ? 1 : 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.aoQuad = new FullScreenQuad(this.aoMat);
    this.mixQuad = new FullScreenQuad(this.mixMat);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), o.bloom, 0.55, 1.15);
    this.bloom.renderToScreen = false;
    this.gradeMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: GRADE_FRAG,
      uniforms: {
        tColor: { value: this.mid.texture },
        exposure: { value: 1 },
        balance: { value: new THREE.Vector3(1, 1, 1) },
        saturation: { value: 1 },
        contrast: { value: 1 },
        shadows: { value: new THREE.Vector3() },
        highlights: { value: new THREE.Vector3() },
        vignette: { value: 0.15 },
        toe: { value: 0.01 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.gradeQuad = new FullScreenQuad(this.gradeMat);
    this.setGrade(NEUTRAL_GRADE);
    this.setSize(w, h);
  }

  setSize(w: number, h: number): void {
    this.scene.setSize(w, h);
    this.mid.setSize(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.half.setSize(hw, hh);
    this.bloom.setSize(hw, hh);
    this.aoMat.uniforms.texel.value.set(1 / hw, 1 / hh);
    this.mixMat.uniforms.texel.value.set(1 / hw, 1 / hh);
    this.aoMat.defines.ASPECT = (w / h).toFixed(4);
    this.aoMat.needsUpdate = true;
  }

  /** Étalonnage de l'ambiance (appelé à chaque changement d'heure). */
  setGrade(g: Grade): void {
    const u = this.gradeMat.uniforms;
    u.balance.value.fromArray(g.balance);
    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    u.shadows.value.fromArray(g.shadows);
    u.highlights.value.fromArray(g.highlights);
    u.vignette.value = g.vignette;
    u.toe.value = g.toe;
    this.bloom.strength = this.o.bloom * g.bloom;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    if (this.o.ao) {
      this.aoMat.uniforms.invProj.value.copy(camera.projectionMatrixInverse);
      this.aoMat.uniforms.projScale.value = camera.projectionMatrix.elements[0] * 0.5;
      r.setRenderTarget(this.half);
      this.aoQuad.render(r);
    }
    r.setRenderTarget(this.mid);
    this.mixQuad.render(r);
    // Le halo s'ajoute sur `mid`, que la sortie convertit ensuite pour l'écran.
    if (this.o.bloom) this.bloom.render(r, this.scene, this.mid, 0, false);
    this.gradeMat.uniforms.exposure.value = r.toneMappingExposure;
    r.setRenderTarget(null);
    this.gradeQuad.render(r);
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.mid.dispose();
    this.half.dispose();
    this.bloom.dispose();
    this.gradeMat.dispose();
    this.gradeQuad.dispose();
    this.aoMat.dispose();
    this.mixMat.dispose();
    this.aoQuad.dispose();
    this.mixQuad.dispose();
  }
}
