/**
 * Post-traitement HDR : image multi-échantillonnée → occlusion ambiante tirée de la profondeur
 * (demi-résolution) → halo des sources vives → tone mapping. L'occlusion n'a besoin d'aucun
 * second rendu de la scène.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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
  private output = new OutputPass();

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
    this.output.renderToScreen = true;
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
    this.output.setSize(w, h);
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
    this.output.render(r, this.scene, this.mid, 0, false);
    r.setRenderTarget(null);
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.mid.dispose();
    this.half.dispose();
    this.bloom.dispose();
    this.output.dispose();
    this.aoMat.dispose();
    this.mixMat.dispose();
    this.aoQuad.dispose();
    this.mixQuad.dispose();
  }
}
