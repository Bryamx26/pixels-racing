/**
 * Particules des roues : une réserve de taille fixe, dessinée en un seul appel (géométrie
 * instanciée). Le processeur n'écrit qu'à la naissance d'une particule ; ensuite, tout son
 * mouvement (freinage de l'air, chute, rebond, dispersion) est calculé par la carte graphique à
 * partir du temps. Rien n'est créé ni détruit en roulant.
 */
import * as THREE from 'three';
import { tileFbm } from './noise';
import { FX } from './effects';

/** Nature d'une particule : son mouvement et son dessin (mêmes numéros dans le shader). */
export const enum Puff {
  /** Fumée de gomme : monte et s'étale. */
  Smoke = 0,
  Dust = 1,
  /** Neige poudreuse : reste en suspension puis retombe lentement. */
  Powder = 2,
  Spray = 3,
  /** Solides : trajectoire balistique, un rebond, puis posés au sol. */
  Clod = 4,
  Stone = 5,
  SnowLump = 6,
  Rubber = 7,
}

const VERT = /* glsl */ `
  attribute vec4 aPos;   // naissance (m), instant (s)
  attribute vec4 aVel;   // vitesse (m/s), durée (s)
  attribute vec4 aLook;  // taille au début et à la fin (m), opacité, tirage 0..1
  attribute vec4 aFloor; // hauteur du sol à la naissance, pentes en x et z, nature
  attribute vec3 aColor;
  uniform float uTime, uPixel;
  uniform mat4 uCar;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha, vAge, vSeed, vKind, vDist, vAbove, vSize;
  varying vec3 vCar;
  void main() {
    float t = uTime - aPos.w, life = aVel.w, kind = aFloor.w;
    float age = t / life;
    if (life <= 0.0 || t < 0.0 || age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = aPos.xyz, v = aVel.xyz;
    vec2 tilt = aFloor.yz;
    float size = mix(aLook.x, aLook.y, 1.0 - pow(1.0 - age, 1.8)), rot = aLook.w * 6.2832;
    float alpha = aLook.z;
    if (kind < 3.5) {
      // Aérosols : l'air les freine vite, puis ils dérivent avec le vent.
      float k = kind < 0.5 ? 2.4 : kind < 1.5 ? 2.0 : kind < 2.5 ? 1.7 : 2.6;
      float g = kind < 0.5 ? -0.75 : kind < 1.5 ? -0.12 : kind < 2.5 ? 1.0 : 2.4;
      float e = (1.0 - exp(-k * t)) / k;
      p += v * e + vec3(0.55, 0.0, 0.3) * (t - e);
      p.y -= g / k * (t - e);
      p.y = max(p.y, aFloor.x + dot(p.xz - aPos.xz, tilt) + size * 0.12);
      rot += (aLook.w - 0.5) * 1.6 * t;
      alpha *= smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.4);
    } else {
      // Solides : hauteur au-dessus de la pente, pour toucher le sol au bon moment.
      const float G = 9.81;
      float h0 = max(0.0, aPos.y - aFloor.x), up = v.y - dot(v.xz, tilt);
      float land = (up + sqrt(up * up + 2.0 * G * h0)) / G;
      float t1 = min(t, land);
      p.xz += v.xz * t1;
      float h = h0 + up * t1 - 0.5 * G * t1 * t1;
      if (t > land) {
        // Un rebond amorti, puis la particule reste là où elle est tombée.
        float up2 = (G * land - up) * (kind < 5.5 && kind > 4.5 ? 0.32 : 0.14);
        float t2 = min(t - land, 2.0 * up2 / G);
        p.xz += v.xz * 0.35 * t2;
        h = up2 * t2 - 0.5 * G * t2 * t2;
        rot += t1 * 14.0 * (aLook.w - 0.5) + t2 * 6.0;
      } else rot += t * 14.0 * (aLook.w - 0.5);
      p.y = aFloor.x + dot(p.xz - aPos.xz, tilt) + max(h, 0.0) + size * 0.3;
      alpha *= 1.0 - smoothstep(0.75, 1.0, age);
    }
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    // Jamais plus petit que le pixel : on perd de l'opacité plutôt que de scintiller.
    float least = vDist * uPixel * 1.3;
    if (size < least) { alpha *= size / least; size = least; }
    float c = cos(rot), s = sin(rot);
    vec2 q = mat2(c, s, -s, c) * position.xy * size;
    vUv = position.xy;
    // Hauteur du coin au-dessus du sol : la fumée s'y fond au lieu d'y être coupée net.
    vec3 upView = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vAbove = p.y + dot(upView.xy, q) - aFloor.x - dot(p.xz - aPos.xz, tilt);
    mv.xy += q;
    gl_Position = projectionMatrix * mv;
    // Position du coin dans le repère de la voiture (la vue est orthonormée : son inverse est sa transposée).
    vCar = (uCar * vec4(p + transpose(mat3(viewMatrix)) * vec3(q, 0.0), 1.0)).xyz;
    vColor = aColor;
    vAlpha = alpha;
    vAge = age;
    vSeed = aLook.w;
    vKind = kind;
    vSize = size;
  }`;

const FRAG = /* glsl */ `
  uniform sampler2D tNoise;
  uniform vec3 uSun, uAmbient, uSunView, uFogColor;
  uniform float uFxBacklit;
  uniform float uFog;
  uniform vec3 uBox;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha, vAge, vSeed, vKind, vDist, vAbove, vSize;
  varying vec3 vCar;
  void main() {
    float r = length(vUv), a;
    vec3 n;
    if (vKind < 3.5) {
      vec2 q = vUv * 0.21 + vec2(vSeed * 7.31, vSeed * 3.17);
      vec4 t = texture2D(tNoise, q);
      float fine = texture2D(tNoise, q * 2.7 + 0.4).g;
      // Le nuage se déchire en vieillissant ; la poudreuse et l'eau restent plus grenues.
      float grain = vKind > 1.5 ? mix(fine, texture2D(tNoise, q * 9.0).r, 0.55) : fine;
      float body = 1.0 - smoothstep(0.15, 1.0, r + (t.r - 0.5) * 0.7);
      a = body * smoothstep(0.12 + 0.3 * vAge, 0.75 + 0.15 * vAge, t.g * 0.55 + grain * 0.5 + body * 0.28);
      n = normalize(vec3(vUv * 0.9 + (t.rg - 0.5) * 1.4, sqrt(max(0.05, 1.0 - r * r))));
      // Fondu au ras du sol et tout près de la caméra (l'habitacle ne se remplit pas).
      a *= smoothstep(0.0, 0.1 + vSize * 0.3, vAbove) * smoothstep(0.7, 3.2, vDist);
      // Fondu contre la caisse (boîte arrondie), pour qu'elle ne tranche pas les nuages.
      vec3 d = max(abs(vCar) - uBox + 0.25, 0.0);
      a *= smoothstep(0.0, 0.3, length(d) - 0.25);
    } else {
      // Motte, caillou, flocon : contour anguleux tiré du bruit, ombré comme un petit volume.
      float an = atan(vUv.y, vUv.x);
      float lim = 0.74 + 0.12 * sin(an * 2.0 + vSeed * 40.0) + 0.07 * sin(an * 5.0 + vSeed * 91.0);
      float w = fwidth(r) + 0.02;
      a = 1.0 - smoothstep(lim - w, lim + w, r);
      n = normalize(vec3(vUv / lim, 0.7));
      a *= smoothstep(0.25, 0.6, vDist);
    }
    a *= vAlpha;
    if (a < 0.004) discard;
    // Soleil enveloppant : la lumière traverse les nuages fins.
    float wrap = vKind < 3.5 ? 0.45 : 0.1;
    float sun = max(0.0, (dot(n, uSunView) + wrap) / (1.0 + wrap));
    float through = vKind < 3.5 ? pow(max(0.0, -uSunView.z), mix(4.0, 3.0, uFxBacklit)) * mix(0.5, 1.8, uFxBacklit) : 0.0;
    vec3 col = vColor * (uSun * (sun + through) + uAmbient * (0.75 + 0.25 * n.y));
    float f = 1.0 - exp(-uFog * uFog * vDist * vDist);
    gl_FragColor = vec4(mix(col, uFogColor, f), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Ce qu'il faut pour faire naître une particule. */
export interface Birth {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size0: number;
  size1: number;
  alpha: number;
  floor: number;
  slopeX: number;
  slopeZ: number;
  kind: Puff;
  color: readonly [number, number, number];
}

const FIELDS = [['aPos', 4], ['aVel', 4], ['aLook', 4], ['aFloor', 4], ['aColor', 3]] as const;

export class Particles {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private next = 0;
  private fresh = 0;
  /** Fin de vie de chaque place, pour compter les particules vivantes. */
  private until = new Float32Array(0);
  time = 0;
  /** Naissances depuis le début. */
  born = 0;

  constructor(private capacity: number) {
    const N = 128;
    const a = tileFbm(N, 4, 5, 501), b = tileFbm(N, 7, 5, 502);
    const data = new Uint8Array(N * N * 4);
    const stretch = (v: number) => Math.max(0, Math.min(255, (v - 0.5) * 420 + 127));
    for (let i = 0; i < N * N; i++) data.set([stretch(a[i]), stretch(b[i]), 0, 255], i * 4);
    const noise = new THREE.DataTexture(data, N, N);
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
    noise.magFilter = THREE.LinearFilter;
    noise.minFilter = THREE.LinearMipmapLinearFilter;
    noise.generateMipmaps = true;
    noise.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        tNoise: { value: noise },
        uTime: { value: 0 },
        uPixel: { value: 0.001 },
        uSun: { value: new THREE.Vector3() },
        uAmbient: { value: new THREE.Vector3() },
        uSunView: { value: new THREE.Vector3(0, 1, 0) },
        uFogColor: { value: new THREE.Color() },
        uFog: { value: 0 },
        uCar: { value: new THREE.Matrix4() },
        uBox: { value: new THREE.Vector3(2.1, 0.7, 0.92) },
        uFxBacklit: FX.uFxBacklit,
      },
    });
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.mat);
    this.mesh.name = 'ParticulesRoues';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.allocate(capacity);
  }

  resize(capacity: number): void {
    if (capacity !== this.capacity) this.allocate(capacity);
  }

  private allocate(capacity: number): void {
    this.capacity = capacity;
    this.next = this.fresh = 0;
    this.until = new Float32Array(capacity);
    this.mesh.geometry.dispose();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    this.attrs = FIELDS.map(([name, size]) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, at);
      return at;
    });
    g.instanceCount = 0;
    this.mesh.geometry = g;
  }

  /** Particules encore en vie. */
  get alive(): number {
    let n = 0;
    for (const t of this.until) if (t > this.time) n++;
    return n;
  }

  emit(b: Birth): void {
    const i = this.next;
    this.next = (i + 1) % this.capacity;
    this.fresh = Math.min(this.fresh + 1, this.capacity);
    this.born++;
    this.until[i] = this.time + b.life;
    const [pos, vel, look, floor, color] = this.attrs;
    pos.setXYZW(i, b.x, b.y, b.z, this.time);
    vel.setXYZW(i, b.vx, b.vy, b.vz, b.life);
    look.setXYZW(i, b.size0, b.size1, b.alpha, Math.random());
    floor.setXYZW(i, b.floor, b.slopeX, b.slopeZ, b.kind);
    color.setXYZ(i, b.color[0], b.color[1], b.color[2]);
  }

  /** Place de la caisse : `centre` au milieu de sa boîte, demi-dimensions en mètres. */
  setCar(centre: THREE.Matrix4, half: THREE.Vector3): void {
    this.mat.uniforms.uCar.value.copy(centre).invert();
    this.mat.uniforms.uBox.value.copy(half);
  }

  /** Lumière du moment et envoi des nouvelles particules (une fois par image). */
  update(scene: THREE.Scene, sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera, height: number): void {
    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    u.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    // Éclairement → luminance d'une surface mate, comme les autres matériaux de la scène.
    const k = sun.intensity / Math.PI;
    u.uSun.value.set(sun.color.r * k, sun.color.g * k, sun.color.b * k);
    const fog = scene.fog as THREE.FogExp2;
    u.uFogColor.value.copy(fog.color);
    u.uFog.value = fog.density;
    // Lumière du ciel : l'horizon en donne la mesure, mais il est plus vif et plus coloré que la
    // voûte entière, surtout quand le soleil est bas.
    const c0 = fog.color, l = 0.3 * c0.r + 0.59 * c0.g + 0.11 * c0.b;
    const e = scene.environmentIntensity * (0.12 + 0.58 * Math.min(1, sun.intensity / 3));
    u.uAmbient.value.set((l + (c0.r - l) * 0.12) * e, (l + (c0.g - l) * 0.12) * e, (l + (c0.b - l) * 0.12) * e);
    camera.updateMatrixWorld();
    u.uSunView.value.subVectors(sun.position, sun.target.position).transformDirection(camera.matrixWorldInverse);
    if (!this.fresh) return;
    const c = this.capacity, a = (this.next - this.fresh + c) % c, first = Math.min(this.fresh, c - a);
    for (const at of this.attrs) {
      at.addUpdateRange(a * at.itemSize, first * at.itemSize);
      if (this.fresh > first) at.addUpdateRange(0, (this.fresh - first) * at.itemSize);
      at.needsUpdate = true;
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(this.born, c);
    this.fresh = 0;
  }
}
