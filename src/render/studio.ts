/**
 * Garage : la voiture seule, sur un fond plat aux couleurs de l'interface. Le grand titre passe
 * derrière elle : il est donc dessiné dans l'image, à la place exacte que lui donne la page.
 *
 * L'image se compose en deux couches : le fond (dessin 2D, couleurs de la page), puis la voiture,
 * rendue à part avec sa transparence et lissée. On ne redessine que si quelque chose a bougé.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { themed } from '../ui/themes';
import type { CarView } from './carView';
import type { GameScene } from './scene';

const FRAG = /* glsl */ `
  uniform sampler2D tCar, tBack;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(tCar, vUv);
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
    #ifdef TONE_MAPPING
      rgb = toneMapping(rgb);
    #endif
    rgb = linearToOutputTexel(vec4(rgb, 1.0)).rgb;
    // Le fond est déjà dans les couleurs de l'écran : mélange comme dans une page web.
    gl_FragColor = vec4(mix(texture2D(tBack, vUv).rgb, rgb, clamp(c.a, 0.0, 1.0)), 1.0);
  }`;

/** Largeurs des bandes de couleur derrière la voiture (sur 1600). */
const BANDS: [number, string][] = [[300, '#c2a5fb'], [90, '#d0b9fc'], [420, '#c2a5fb'], [330, '#cbb2fb'], [70, '#d9c9ff'], [390, '#c2a5fb']];
/** Distance de la caméra au centre de la voiture (m). */
const DISTANCE = 7.3;

export class Studio {
  /** Angle de la caméra autour de la voiture (degrés, 0 = face avant). */
  yaw = 325;
  dirty = true;
  private isOpen = false;
  private target: THREE.WebGLRenderTarget | null = null;
  private env: THREE.WebGLRenderTarget | null = null;
  private back = document.createElement('canvas');
  private backTexture = new THREE.CanvasTexture(this.back);
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  private restore: () => void = () => {};

  /**
   * @param hidden objets de la scène à cacher (la piste)
   * @param title titre et bande de la page, qui servent de gabarit
   * @param area zone de la page où la voiture doit tenir
   */
  constructor(private s: GameScene, private view: CarView, private hidden: THREE.Object3D[], private title: HTMLElement, private band: HTMLElement, private area: HTMLElement) {
    this.backTexture.minFilter = THREE.LinearFilter;
    this.backTexture.generateMipmaps = false;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      uniforms: { tCar: { value: null }, tBack: { value: this.backTexture } },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
    addEventListener('resize', () => (this.dirty = true));
    // Petit écran : la page défile, le fond et la voiture suivent.
    addEventListener('scroll', () => (this.dirty = true), true);
    void document.fonts?.load('300 100px "Geist Variable"', 'Tempête').then(() => (this.dirty = true));
  }

  open(): void {
    if (this.isOpen) return;
    this.isOpen = this.dirty = true;
    const { scene, renderer, sun, contact } = this.s;
    if (!this.env) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.env = pmrem.fromScene(new RoomEnvironment(), 0.03);
      pmrem.dispose();
    }
    const fog = scene.fog as THREE.FogExp2;
    const old = { background: scene.background, env: scene.environment, power: scene.environmentIntensity, fog: fog.density, exposure: renderer.toneMappingExposure, sun: sun.intensity, color: sun.color.getHex() };
    const seen = this.hidden.map((o) => o.visible);
    scene.background = null;
    scene.environment = this.env.texture;
    scene.environmentIntensity = 0.85;
    fog.density = 0;
    renderer.toneMappingExposure = 0.95;
    sun.intensity = 2.1;
    sun.color.setHex(0xfff4ea);
    for (const o of this.hidden) o.visible = false;
    // La voiture est posée à plat, au centre : la simulation n'est pas concernée.
    const g = this.view.group;
    g.position.set(0, 0, 0);
    g.quaternion.identity();
    contact.position.set(0, 0.012, 0);
    contact.quaternion.identity();
    (contact.material as THREE.MeshBasicMaterial).opacity = 0.75;
    sun.target.position.set(0, 0, 0);
    sun.position.set(90, 150, -70);
    sun.target.updateMatrixWorld();
    this.restore = () => {
      scene.background = old.background;
      scene.environment = old.env;
      scene.environmentIntensity = old.power;
      fog.density = old.fog;
      renderer.toneMappingExposure = old.exposure;
      sun.intensity = old.sun;
      sun.color.setHex(old.color);
      this.hidden.forEach((o, i) => (o.visible = seen[i]));
      this.s.camera.clearViewOffset();
    };
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.restore();
    this.target?.dispose();
    this.target = null;
  }

  turn(deg: number): void {
    this.yaw = (((this.yaw + deg) % 360) + 360) % 360;
    this.dirty = true;
  }

  render(): void {
    if (!this.dirty || !this.isOpen) return;
    this.dirty = false;
    const { renderer, scene, camera } = this.s;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.target || this.target.width !== size.x || this.target.height !== size.y) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      this.mat.uniforms.tCar.value = this.target.texture;
    }
    this.frame(camera);
    this.drawBack();
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(color, alpha);
    this.quad.render(renderer);
  }

  /** Cadre la voiture au centre de la zone prévue par la page, quelle que soit la taille de l'écran. */
  private frame(cam: THREE.PerspectiveCamera): void {
    const r = this.area.getBoundingClientRect();
    const f = Math.min((r.width * DISTANCE) / 5.5, (r.height * DISTANCE) / 2.15);
    const a = (this.yaw * Math.PI) / 180;
    cam.fov = (2 * Math.atan(innerHeight / 2 / f) * 180) / Math.PI;
    cam.aspect = innerWidth / innerHeight;
    cam.setViewOffset(innerWidth, innerHeight, innerWidth / 2 - (r.left + r.width / 2), innerHeight / 2 - (r.top + r.height / 2), innerWidth, innerHeight);
    cam.position.set(Math.cos(a) * DISTANCE, 1.35, Math.sin(a) * DISTANCE);
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0.6, 0);
    cam.updateProjectionMatrix();
  }

  /** Fond, bande de couleur et titre, aux mêmes places que leurs gabarits dans la page. */
  private drawBack(): void {
    const c = this.back, k = Math.min(devicePixelRatio, 2);
    const w = Math.round(innerWidth * k), h = Math.round(innerHeight * k);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
      this.backTexture.dispose();
    }
    const g = c.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = themed('#ebe1ff');
    g.fillRect(0, 0, innerWidth, innerHeight);
    const b = this.band.getBoundingClientRect();
    let x = 0;
    for (const [part, color] of BANDS) {
      const wide = (part / 1600) * innerWidth;
      g.fillStyle = themed(color);
      g.fillRect(Math.round(x), b.top, Math.ceil(wide) + 1, b.height);
      x += wide;
    }
    const t = this.title.getBoundingClientRect(), css = getComputedStyle(this.title);
    g.font = `300 ${css.fontSize} "Geist Variable", Arial, sans-serif`;
    if ('letterSpacing' in g) g.letterSpacing = css.letterSpacing;
    g.fillStyle = '#000';
    g.textAlign = 'center';
    const m = g.measureText(this.title.textContent!);
    const line = parseFloat(css.lineHeight) || t.height;
    g.fillText(this.title.textContent!, t.left + t.width / 2, t.top + (line - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent);
    this.backTexture.needsUpdate = true;
  }
}
