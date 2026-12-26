/**
 * Post-traitement HDR : image multi-échantillonnée → occlusion ambiante tirée de la profondeur
 * (demi-résolution) → lumière volumétrique (demi-résolution, haute et ultra) → halo des sources
 * vives → flou de mouvement et étalonnage cinéma, dans la même passe finale. Rien ne demande un
 * second rendu de la scène : tout se lit dans la profondeur, la carte d'ombre et l'image.
 */
import * as THREE from 'three';
import { ATMO } from './atmosphere';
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

/**
 * Lumière volumétrique, 24 pas par pixel (demi-résolution), jusqu'au premier obstacle ou 110 m.
 * - Soleil : la brume de atmosphere.ts est éclairée partout ; ici, chaque pas lit la carte d'ombre
 *   du soleil, et la part de brume qui est à l'ombre (sous les arbres, derrière un talus) perd sa
 *   lumière. Ce sont ces trous qui dessinent les rayons : aucune lumière n'est inventée.
 * - Phares : cône du projecteur, atténuation, diffusion vers l'avant, dans la même brume (plus un
 *   fond d'air humide, sans quoi un faisceau ne se voit jamais).
 * Sortie : rgb = lumière ajoutée (phares) moins lumière retirée (ombres), signée.
 */
const VOLUME_FRAG = /* glsl */ `
  #include <packing>
  uniform sampler2D tDepth, tShadow;
  uniform mat4 invProj, camWorld, shadowMatrix;
  uniform vec3 camPos, fogColor;
  uniform float fogDensity, hasShadow, frame, gain;
  uniform vec4 uAtmoSun, uAtmoSunColor, uAtmoHeight;
  uniform vec4 beamPos[2], beamDir[2], beamColor[2];
  varying vec2 vUv;
  float density(vec3 p) {
    float d = 2.0 * fogDensity * fogDensity * length(p - camPos);
    if (uAtmoHeight.z > 0.0) d += uAtmoHeight.z * exp(-uAtmoHeight.y * (p.y - uAtmoHeight.x));
    return d;
  }
  void main() {
    float dz = texture2D(tDepth, vUv).r;
    vec4 v = invProj * vec4(vec3(vUv, dz) * 2.0 - 1.0, 1.0);
    vec3 pv = v.xyz / v.w;
    vec3 rd = normalize((camWorld * vec4(pv, 0.0)).xyz);
    float len = dz >= 1.0 ? 110.0 : min(length(pv), 110.0);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy + frame * 5.588238, vec2(0.06711056, 0.00583715))));
    float ds = len / float(STEPS);
    float mu = max(dot(rd, uAtmoSun.xyz), 0.0);
    vec3 sunFog = uAtmoSunColor.rgb * uAtmoSun.w * (pow(mu, uAtmoSunColor.w) * 0.7 + pow(mu, uAtmoSunColor.w * 8.0) * 1.6) + fogColor * 0.35 * max(uAtmoSun.y * 4.0, 0.0);
    float loss = 0.0, tau = 0.0;
    vec3 beam = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      float t = (float(i) + jitter) * ds;
      vec3 p = camPos + rd * t;
      float k = density(p);
      float w = k * ds * exp(-tau);
      tau += k * ds;
      if (hasShadow > 0.5) {
        vec4 sc = shadowMatrix * vec4(p, 1.0);
        if (all(greaterThan(sc.xyz, vec3(0.0))) && all(lessThan(sc.xyz, vec3(1.0)))) {
          float sd = unpackRGBAToDepth(texture2D(tShadow, sc.xy));
          loss += step(sd + 0.0015, sc.z) * w;
        }
      }
      for (int b = 0; b < 2; b++) {
        if (beamColor[b].w <= 0.0) continue;
        vec3 d = p - beamPos[b].xyz;
        float r2 = dot(d, d);
        vec3 dn = d * inversesqrt(r2 + 1e-4);
        float cone = smoothstep(beamPos[b].w, beamDir[b].w, dot(dn, beamDir[b].xyz));
        // Diffusion vers l'avant : on voit le faisceau surtout quand il vient vers soi.
        float ph = 0.35 + 0.65 * pow(max(dot(-dn, rd), 0.0), 3.0);
        beam += beamColor[b].rgb * cone * ph * (k + beamColor[b].w) * ds * exp(-tau) / (1.0 + r2 * 0.06);
      }
    }
    gl_FragColor = vec4(beam * gain - sunFog * loss * gain, 1.0);
  }`;

const COMBINE_FRAG = /* glsl */ `
  uniform sampler2D tColor, tAo, tVolume;
  uniform vec2 texel;
  uniform float useAo, useVolume;
  varying vec2 vUv;
  void main() {
    vec3 c = min(texture2D(tColor, vUv).rgb, vec3(40.0));
    if (useVolume > 0.5) {
      // Quatre lectures décalées : le tirage au hasard des pas s'efface.
      vec3 vol = 0.25 * (texture2D(tVolume, vUv + texel * vec2(0.6, 0.2)).rgb + texture2D(tVolume, vUv + texel * vec2(-0.2, 0.6)).rgb
        + texture2D(tVolume, vUv + texel * vec2(-0.6, -0.2)).rgb + texture2D(tVolume, vUv + texel * vec2(0.2, -0.6)).rgb);
      c = max(c + vol, c * 0.35);
    }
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
  uniform sampler2D tColor, tDepth;
  uniform float exposure, saturation, contrast, vignette, toe, aberration, grain, time;
  uniform vec3 balance, shadows, highlights;
  // Flou de mouvement : reprojection de la profondeur dans l'image précédente.
  uniform float blur;
  uniform mat4 invViewProj, prevViewProj;
  uniform vec4 keep[8];
  uniform float keepZ[8], keepZ0[8];
  uniform vec2 clip;
  varying vec2 vUv;
  float viewZ(float d) { return clip.x * clip.y / (clip.y - d * (clip.y - clip.x)); }
  vec3 scene(vec2 uv) {
    vec3 c = texture2D(tColor, uv).rgb;
    if (aberration > 0.0) {
      // Aberration chromatique de l'objectif : rouge et bleu glissent vers les bords.
      vec2 o = (uv - 0.5) * aberration;
      c.r = texture2D(tColor, uv + o).r;
      c.b = texture2D(tColor, uv - o).b;
    }
    return c;
  }
  vec3 blurred() {
    if (blur <= 0.0) return scene(vUv);
    float d = texture2D(tDepth, vUv).r;
    float z = viewZ(d);
    // Les voitures restent nettes : leur boîte à l'écran, entre leur avant et leur arrière, avec
    // un bord fondu (pas de rectangle net visible autour de la voiture).
    float sharp = 0.0;
    for (int i = 0; i < 8; i++) {
      vec4 r = keep[i];
      vec2 e = min(vUv - r.xy, r.zw - vUv);
      float inBox = smoothstep(0.0, 0.025, min(e.x, e.y));
      sharp = max(sharp, inBox * step(keepZ0[i], z) * (1.0 - smoothstep(keepZ[i] - 0.6, keepZ[i], z)));
    }
    if (sharp >= 0.999) return scene(vUv);
    vec4 w = invViewProj * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0);
    vec4 pc = prevViewProj * vec4(w.xyz / w.w, 1.0);
    vec2 vel = (vUv - (pc.xy / pc.w * 0.5 + 0.5)) * blur;
    float l = length(vel);
    // Au plus 8 % de l'écran ; en dessous d'un pixel, rien.
    if (l < 0.0015) return scene(vUv);
    vel *= min(l, 0.08) / l;
    vec3 c = vec3(0.0);
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    for (int i = 0; i < 16; i++) c += scene(vUv + vel * ((float(i) + n) / 16.0 - 0.5));
    return mix(c / 16.0, scene(vUv), sharp);
  }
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
    vec3 c = blurred() * exposure * balance / 0.6;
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
    // Grain de pellicule : tiré à nouveau à chaque image, plus visible dans les tons moyens.
    float gr = fract(sin(dot(gl_FragCoord.xy + fract(time * 7.13) * 97.0, vec2(41.31, 289.17))) * 15731.743) - 0.5;
    float lum = dot(c, vec3(0.333));
    c += gr * grain * (0.3 + 4.0 * lum * (1.0 - lum));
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
  /** Lumière volumétrique permise (haute et ultra). */
  volume?: boolean;
}

/** Ce que les passes lisent de la scène à chaque image (scene.ts le remplit). */
export interface PostFrame {
  dt: number;
  /** Soleil (carte d'ombre) pour la lumière volumétrique. */
  sun: THREE.DirectionalLight;
  fog: THREE.FogExp2;
  /** Phares : position, direction, cosinus du bord et du cœur, couleur × intensité ; 2 au plus. */
  beams: { pos: THREE.Vector3; dir: THREE.Vector3; outer: number; inner: number; color: THREE.Color; on: boolean }[];
  /** Voitures à garder nettes : rectangle à l'écran (uv), profondeur de leur avant et arrière (m). */
  keep: { rect: THREE.Vector4; z: number; z0: number }[];
}

/** Interrupteurs des passes (Paramètres > Effets visuels). */
export interface PostSwitches {
  ao: boolean;
  volume: boolean;
  blur: boolean;
  cinema: boolean;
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
  private vol: THREE.WebGLRenderTarget | null = null;
  private volMat: THREE.ShaderMaterial | null = null;
  private volQuad: FullScreenQuad | null = null;
  private graded: Grade = NEUTRAL_GRADE;
  private prev = new THREE.Matrix4();
  private hasPrev = false;
  private frame = 0;
  private time = 0;
  readonly on: PostSwitches = { ao: true, volume: true, blur: true, cinema: true };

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
      uniforms: { tColor: { value: this.scene.texture }, tAo: { value: this.half.texture }, tVolume: { value: null }, texel: { value: new THREE.Vector2() }, useAo: { value: o.ao ? 1 : 0 }, useVolume: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.aoQuad = new FullScreenQuad(this.aoMat);
    this.mixQuad = new FullScreenQuad(this.mixMat);
    if (o.volume) {
      this.vol = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { type, depthBuffer: false });
      const beams = () => [new THREE.Vector4(), new THREE.Vector4()];
      this.volMat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: VOLUME_FRAG,
        defines: { STEPS: 24 },
        uniforms: {
          ...ATMO,
          tDepth: { value: this.scene.depthTexture },
          tShadow: { value: null },
          hasShadow: { value: 0 },
          invProj: { value: new THREE.Matrix4() },
          camWorld: { value: new THREE.Matrix4() },
          shadowMatrix: { value: new THREE.Matrix4() },
          camPos: { value: new THREE.Vector3() },
          fogColor: { value: new THREE.Color() },
          fogDensity: { value: 0 },
          frame: { value: 0 },
          gain: { value: 1 },
          beamPos: { value: beams() },
          beamDir: { value: beams() },
          beamColor: { value: beams() },
        },
        depthTest: false,
        depthWrite: false,
      });
      this.volQuad = new FullScreenQuad(this.volMat);
      this.mixMat.uniforms.tVolume.value = this.vol.texture;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), o.bloom, 0.55, 1.15);
    this.bloom.renderToScreen = false;
    this.gradeMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: GRADE_FRAG,
      uniforms: {
        tColor: { value: this.mid.texture },
        tDepth: { value: this.scene.depthTexture },
        exposure: { value: 1 },
        aberration: { value: 0 },
        grain: { value: 0 },
        time: { value: 0 },
        blur: { value: 0 },
        invViewProj: { value: new THREE.Matrix4() },
        prevViewProj: { value: new THREE.Matrix4() },
        keep: { value: Array.from({ length: 8 }, () => new THREE.Vector4(2, 2, 2, 2)) },
        keepZ: { value: new Array(8).fill(0) },
        keepZ0: { value: new Array(8).fill(0) },
        clip: { value: new THREE.Vector2(0.1, 1000) },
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
    this.vol?.setSize(hw, hh);
    this.bloom.setSize(hw, hh);
    this.aoMat.uniforms.texel.value.set(1 / hw, 1 / hh);
    this.mixMat.uniforms.texel.value.set(1 / hw, 1 / hh);
    this.aoMat.defines.ASPECT = (w / h).toFixed(4);
    this.aoMat.needsUpdate = true;
  }

  /** Étalonnage de l'ambiance (appelé à chaque changement d'heure). */
  setGrade(g: Grade): void {
    this.graded = g;
    if (!this.on.cinema) g = { ...NEUTRAL_GRADE, bloom: g.bloom };
    const u = this.gradeMat.uniforms;
    // Objectif et pellicule : seulement avec l'étalonnage cinéma.
    u.aberration.value = this.on.cinema ? 0.0045 : 0;
    u.grain.value = this.on.cinema ? 0.022 : 0;
    u.balance.value.fromArray(g.balance);
    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    u.shadows.value.fromArray(g.shadows);
    u.highlights.value.fromArray(g.highlights);
    u.vignette.value = g.vignette;
    u.toe.value = g.toe;
    this.bloom.strength = this.o.bloom * g.bloom;
  }

  /** Coupe ou rallume une passe en pleine course. */
  setSwitches(on: Partial<PostSwitches>): void {
    Object.assign(this.on, on);
    this.mixMat.uniforms.useAo.value = this.o.ao && this.on.ao ? 1 : 0;
    this.setGrade(this.graded);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, f?: PostFrame): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    this.frame++;
    this.time += f?.dt ?? 0.016;
    if (this.o.ao && this.on.ao) {
      this.aoMat.uniforms.invProj.value.copy(camera.projectionMatrixInverse);
      this.aoMat.uniforms.projScale.value = camera.projectionMatrix.elements[0] * 0.5;
      r.setRenderTarget(this.half);
      this.aoQuad.render(r);
    }
    const vol = !!(f && this.volMat && this.on.volume);
    if (vol) this.volume(camera, f!);
    this.mixMat.uniforms.useVolume.value = vol ? 1 : 0;
    r.setRenderTarget(this.mid);
    this.mixQuad.render(r);
    // Le halo s'ajoute sur `mid`, que la sortie convertit ensuite pour l'écran.
    if (this.o.bloom) this.bloom.render(r, this.scene, this.mid, 0, false);
    const u = this.gradeMat.uniforms;
    u.exposure.value = r.toneMappingExposure;
    u.time.value = this.time;
    // Flou de mouvement : une demi-image d'obturation (180°), quelle que soit la cadence.
    const vp = (u.invViewProj.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.prevViewProj.value.copy(this.prev);
    this.prev.copy(vp);
    this.hasPrev = true;
    vp.invert();
    // Déplacement d'une image × (temps d'obturation / durée de l'image), obturation de 1/120 s.
    u.blur.value = f && this.on.blur && this.hasPrev && f.dt > 0 ? Math.min(2, 0.5 / 60 / f.dt) : 0;
    u.clip.value.set(camera.near, camera.far);
    const keep = u.keep.value as THREE.Vector4[], kz = u.keepZ.value as number[], kz0 = u.keepZ0.value as number[];
    for (let i = 0; i < 8; i++) {
      const k = f?.keep[i];
      if (k) keep[i].copy(k.rect);
      else keep[i].set(2, 2, 2, 2);
      kz[i] = k ? k.z : 0;
      kz0[i] = k ? k.z0 : 0;
    }
    r.setRenderTarget(null);
    this.gradeQuad.render(r);
  }

  /** Lumière volumétrique : soleil à travers la carte d'ombre, faisceaux des phares. */
  private volume(camera: THREE.PerspectiveCamera, f: PostFrame): void {
    const u = this.volMat!.uniforms, map = f.sun.shadow.map;
    u.invProj.value.copy(camera.projectionMatrixInverse);
    u.camWorld.value.copy(camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    u.tShadow.value = map?.texture ?? null;
    u.hasShadow.value = map ? 1 : 0;
    u.shadowMatrix.value.copy(f.sun.shadow.matrix);
    u.fogColor.value.copy(f.fog.color);
    u.fogDensity.value = f.fog.density;
    u.frame.value = this.frame % 64;
    for (let i = 0; i < 2; i++) {
      const b = f.beams[i], p = u.beamPos.value[i] as THREE.Vector4, d = u.beamDir.value[i] as THREE.Vector4, c = u.beamColor.value[i] as THREE.Vector4;
      if (!b || !b.on) {
        c.set(0, 0, 0, 0);
        continue;
      }
      p.set(b.pos.x, b.pos.y, b.pos.z, b.outer);
      d.set(b.dir.x, b.dir.y, b.dir.z, b.inner);
      // w : fond d'air humide (1/m), sans lequel un faisceau ne se voit pas par temps clair.
      c.set(b.color.r, b.color.g, b.color.b, 0.0009);
    }
    this.renderer.setRenderTarget(this.vol);
    this.volQuad!.render(this.renderer);
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.mid.dispose();
    this.half.dispose();
    this.vol?.dispose();
    this.volMat?.dispose();
    this.volQuad?.dispose();
    this.bloom.dispose();
    this.gradeMat.dispose();
    this.gradeQuad.dispose();
    this.aoMat.dispose();
    this.mixMat.dispose();
    this.aoQuad.dispose();
    this.mixQuad.dispose();
  }
}
