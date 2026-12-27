/**
 * Scène Three.js : rendu, ambiances (ciel, soleil, brume, reflets tirés de la vraie scène),
 * ombres qui suivent la voiture, niveaux de qualité, et caméras de jeu.
 */
import * as THREE from 'three';
import type { Vehicle } from '../physics/vehicle';
import { VEHICLE_DATA } from '../vehicles/sportSedan/spec';
import { PostPipeline, type Grade, type PostFrame, type PostSwitches } from './post';
import { defaultEffects, type EffectFlags, type EffectId, type EffectTarget } from './effects';
import { HdriSky } from './hdriSky';
import { WaterMirror, type Pool } from './mirror';
import { SkyBaker, type SkyLook } from './sky';
import { Atmosphere, installAtmosphere } from './atmosphere';
import { RIM } from './carLook';
import { MovingProbe } from './probe';
import type { Setting } from '../assets/environnement/ambiances';
import type { SceneHooks } from '../assets/environnement/live';
import { WIND } from '../assets/environnement/kit/materials';

// Le brouillard maison doit remplacer celui de Three.js avant la compilation du premier matériau.
installAtmosphere();

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'bumper' | 'far';
export const CAMERA_MODES: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'far'];
export const CAMERA_NAMES: Record<CameraMode, string> = {
  chase: 'Poursuite',
  cockpit: 'Cockpit',
  hood: 'Capot',
  bumper: 'Pare-chocs',
  far: 'Poursuite lointaine',
};

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Ambiance = 'morning' | 'afternoon' | 'sunset' | 'dusk';

interface QualityLevel {
  shadow: number;
  /** Post-traitement (null = rendu direct à l'écran). */
  post: { samples: number; ao: number; bloom: number } | null;
  /** Densité maximale de pixels de l'écran. */
  pixelRatio: number;
  /** Portée des touffes d'herbe (tronçons de 40 m). */
  tufts: number;
  sky: number;
  /** Traces de pneus gardées (morceaux de 0,6 m au plus) et particules vivantes au plus. */
  marks: number;
  particles: number;
  /** Décor de la bibliothèque : part des objets gardés, et facteur des distances d'affichage. */
  decor: { density: number; distance: number };
  /** Reflets repris au-dessus de la voiture tous les `probe` mètres (0 = seulement sur la grille). */
  probe: number;
}

const LEVELS: Record<Quality, QualityLevel> = {
  low: { shadow: 1024, post: null, pixelRatio: 1.5, tufts: 0, sky: 512, marks: 5000, particles: 400, decor: { density: 0.4, distance: 0.6 }, probe: 0 },
  medium: { shadow: 2048, post: { samples: 2, ao: 6, bloom: 0.22 }, pixelRatio: 1.25, tufts: 1, sky: 1024, marks: 14000, particles: 1000, decor: { density: 0.65, distance: 0.8 }, probe: 0 },
  high: { shadow: 4096, post: { samples: 4, ao: 10, bloom: 0.22 }, pixelRatio: 1.5, tufts: 2, sky: 1024, marks: 24000, particles: 2000, decor: { density: 0.9, distance: 1 }, probe: 140 },
  ultra: { shadow: 4096, post: { samples: 4, ao: 18, bloom: 0.22 }, pixelRatio: 2, tufts: 3, sky: 2048, marks: 40000, particles: 3600, decor: { density: 1, distance: 1.3 }, probe: 90 },
};

interface AmbianceLevel extends SkyLook {
  sun: number;
  sunColor: number;
  env: number;
  exposure: number;
  /** Densité de la brume (1/m). */
  fog: number;
  /** Étalonnage cinéma de l'heure. */
  grade: Grade;
  /** Lumière de contour des voitures (part du ciel, part du soleil). */
  rim: number;
  /** Nappe au ras du sol : densité au fond (1/m), hauteur (m), part des bancs ; diffusion du soleil et netteté du halo. */
  mist: { ground: number; height: number; patchy: number; scatter: number; sharp: number };
}

const AMBIANCES: Record<Ambiance, AmbianceLevel> = {
  // Matin : soleil bas à l'est, lumière dorée et fraîche, brume qui traîne encore.
  morning: { elevation: 11, azimuth: 108, turbidity: 3.4, rayleigh: 1.5, gain: 0.7, clouds: 0.4, cloudLit: [1.0, 0.84, 0.68], cloudShade: [0.36, 0.39, 0.47], sun: 3.8, sunColor: 0xffd6a8, env: 0.95, exposure: 0.92, fog: 0.00085, grade: { balance: [1.03, 1.0, 0.96], saturation: 1.05, contrast: 1.05, shadows: [-0.04, 0.0, 0.06], highlights: [0.05, 0.02, -0.05], vignette: 0.16, toe: 0.02, bloom: 1.1 }, rim: 0.9, mist: { ground: 0.0065, height: 16, patchy: 0.85, scatter: 0.9, sharp: 5 } },
  afternoon: { elevation: 34, azimuth: 215, turbidity: 1.6, rayleigh: 0.9, gain: 0.72, clouds: 0.5, cloudLit: [0.92, 0.95, 1.0], cloudShade: [0.42, 0.47, 0.55], sun: 4.6, sunColor: 0xfff0dc, env: 0.9, exposure: 0.82, fog: 0.00042, grade: { balance: [1.0, 1.0, 0.99], saturation: 1.07, contrast: 1.07, shadows: [-0.03, 0.0, 0.04], highlights: [0.025, 0.01, -0.03], vignette: 0.14, toe: 0.015, bloom: 0.9 }, rim: 0.45, mist: { ground: 0.0006, height: 22, patchy: 0.5, scatter: 0.3, sharp: 6 } },
  sunset: { elevation: 7, azimuth: 250, turbidity: 6, rayleigh: 2.2, gain: 0.75, clouds: 0.6, cloudLit: [1.0, 0.62, 0.36], cloudShade: [0.26, 0.24, 0.32], sun: 3.4, sunColor: 0xffb06a, env: 1, exposure: 0.95, fog: 0.0006, grade: { balance: [1.05, 1.0, 0.93], saturation: 1.1, contrast: 1.07, shadows: [-0.05, 0.0, 0.08], highlights: [0.06, 0.02, -0.06], vignette: 0.2, toe: 0.02, bloom: 1.25 }, rim: 1.2, mist: { ground: 0.0028, height: 20, patchy: 0.65, scatter: 1.15, sharp: 5 } },
  dusk: { elevation: 0.6, azimuth: 262, turbidity: 5, rayleigh: 2.6, gain: 0.42, clouds: 0.62, cloudLit: [0.26, 0.17, 0.16], cloudShade: [0.05, 0.06, 0.1], sun: 0.25, sunColor: 0xff9a66, env: 1.3, exposure: 1.7, fog: 0.0008, grade: { balance: [0.96, 0.99, 1.05], saturation: 0.94, contrast: 1.05, shadows: [-0.04, 0.0, 0.08], highlights: [0.04, 0.01, -0.03], vignette: 0.24, toe: 0.025, bloom: 1.7 }, rim: 1.0, mist: { ground: 0.0035, height: 16, patchy: 0.6, scatter: 0.5, sharp: 4 } },
};

export interface GraphicsOptions {
  quality: Quality;
  ambiance: Ambiance;
  /** Échelle de résolution (1 = écran). */
  resolution: number;
  cockpitFov: number;
}

/** Demi-largeur de la zone couverte par les ombres (m), et avance devant la voiture. */
const SHADOW_HALF = 58, SHADOW_AHEAD = 34;

export class GameScene implements SceneHooks, EffectTarget {
  /** Points de caméra de la voiture en jeu (repère du modèle) et position de la vue pare-chocs. */
  cams: { driver: { x: number; y: number; z: number }; hood: { x: number; y: number; z: number } } = VEHICLE_DATA.cameras;
  bumperX = 2.35;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  private fog = new THREE.FogExp2(0xffffff, 0.0005);
  private sky: SkyBaker;
  /** Brume, nappe au sol, poussière et diffusion du soleil (dans tous les matériaux). */
  readonly atmosphere = new Atmosphere();
  /** Poussière ou neige soulevée par le pays (couleur linéaire, part) : réglée par l'épreuve. */
  dust: [number, number, number, number] = [0, 0, 0, 0];
  private skyCube: THREE.WebGLCubeRenderTarget | null = null;
  private envMap: THREE.WebGLRenderTarget | null = null;
  /** Reflets repris en route (probe.ts) ; `envMap` n'est alors plus utilisée. */
  private moving: MovingProbe;
  private probeAt = new THREE.Vector3();
  private post: PostPipeline | null = null;
  /** Ombre de contact sous la voiture. */
  readonly contact: THREE.Mesh;
  /** Objets cachés pendant la prise de vue des reflets (la voiture, ses feux). */
  readonly dynamic = new Set<THREE.Object3D>();
  /** Point d'où sont pris les reflets. */
  readonly probe = new THREE.Vector3(0, 2, 0);
  mode: CameraMode = 'chase';
  /** Regard de côté (−1..1) ou vers l'arrière (2). */
  look = 0;
  private lookSmooth = 0;
  private yaw = 0;
  private height = 0;
  private camInit = false;
  options: GraphicsOptions;
  /** Air du cadre d'ambiance (brume, voile, nuages), appliqué à chaque changement d'heure. */
  air: Setting['air'] = { fog: 1, haze: 0, clouds: 1, reliefFog: 0.5 };
  /** Lumière de l'heure choisie, avant l'ombre des arbres. */
  private base = { sun: 1, env: 1, exposure: 1 };
  private grade: Grade | null = null;
  readonly sunColor = new THREE.Color();
  sunElevation = 30;
  /** Résolution adaptative : baisse l'échelle quand les images prennent trop de temps. */
  adaptive = true;
  private scale = 1;
  private slow = 0;
  private fast = 0;
  // Objets de travail : rien n'est alloué pendant la conduite.
  private q = new THREE.Quaternion();
  private origin = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  /** État des interrupteurs (Paramètres > Effets visuels), tenu par setEffect. */
  readonly fx: EffectFlags = defaultEffects();
  private postOn: PostSwitches = { ao: true, volume: true, blur: true, cinema: true };
  /** Ciel photo du couchant. */
  readonly hdri = new HdriSky();
  /** Miroir de la mare la plus proche. */
  private mirror: WaterMirror;
  /** Voitures gardées nettes par le flou de mouvement (le joueur d'abord). */
  keepSharp: Vehicle[] = [];
  /** Projecteurs des phares du joueur (lumière volumétrique). */
  beams: readonly THREE.SpotLight[] = [];
  private frame: PostFrame;
  private lastCam = new THREE.Vector3();
  private lastMode: CameraMode = 'chase';
  private keepPool = Array.from({ length: 8 }, () => ({ rect: new THREE.Vector4(), z: 0, z0: 0 }));

  constructor(canvas: HTMLCanvasElement, options: GraphicsOptions) {
    this.options = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: options.quality === 'low', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.06, 5000);
    this.sky = new SkyBaker(this.renderer);
    this.moving = new MovingProbe(this.renderer);
    this.mirror = new WaterMirror(this.renderer);
    this.scene.fog = this.fog;

    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW_HALF;
    sc.right = sc.top = SHADOW_HALF;
    sc.near = 1;
    sc.far = 420;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun, this.sun.target);
    this.contact = this.buildContact();
    this.dynamic.add(this.contact);
    this.scene.add(this.contact);
    this.frame = {
      dt: 0.016,
      sun: this.sun,
      fog: this.fog,
      beams: [0, 1].map(() => ({ pos: new THREE.Vector3(), dir: new THREE.Vector3(), outer: 0.9, inner: 0.95, color: new THREE.Color(), on: false })),
      keep: [],
    };
    this.setQuality(options.quality);
    addEventListener('resize', () => this.resize());
  }

  /** Taille des touffes d'herbe voulue par la qualité (lue par la boucle de jeu). */
  get tuftRange(): number {
    return LEVELS[this.options.quality].tufts;
  }

  /** Densité et portée du décor voulues par la qualité. */
  get decor(): { density: number; distance: number } {
    return LEVELS[this.options.quality].decor;
  }

  /** Budget des effets de roues ; `load` baisse avec la résolution quand le GPU ne suit pas. */
  get effects(): { marks: number; particles: number; load: number } {
    const l = LEVELS[this.options.quality];
    return { marks: l.marks, particles: l.particles, load: this.scale * this.scale };
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, LEVELS[this.options.quality].pixelRatio) * this.options.resolution * this.scale);
    this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(s.x, s.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(q: Quality): void {
    this.options.quality = q;
    const l = LEVELS[q];
    this.sun.shadow.mapSize.set(l.shadow, l.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.post?.dispose();
    const top = q === 'high' || q === 'ultra';
    this.post = l.post ? new PostPipeline(this.renderer, 4, 4, { ...l.post, volume: top }) : null;
    this.post?.setSwitches(this.postOn);
    if (this.grade) this.post?.setGrade(this.grade);
    this.mirror.allowed = top && !!l.post;
    if (!this.mirror.allowed) this.mirror.dispose();
    this.atmosphere.detail = q === 'high' || q === 'ultra';
    this.moving.spacing = l.probe;
    this.scale = 1;
    this.resize();
  }

  /** Change l'heure : ciel, soleil, brume, exposition et reflets sont recalculés ensemble. */
  setAmbiance(a: Ambiance): void {
    this.options.ambiance = a;
    const air = this.air;
    const l = { ...AMBIANCES[a] };
    l.turbidity = Math.max(1, l.turbidity + air.haze);
    l.clouds = Math.min(1, l.clouds * air.clouds);
    l.fog *= air.fog;
    this.sunElevation = l.elevation;
    const { cube, horizon } = this.sky.bake(l, LEVELS[this.options.quality].sky);
    this.skyCube?.dispose();
    this.skyCube = cube;
    this.scene.background = cube.texture;
    this.scene.backgroundIntensity = 1;
    this.scene.backgroundRotation.set(0, 0, 0);
    if (a === 'sunset' && this.fx.ciel) this.useHdri(horizon);
    this.fog.color.copy(horizon);
    this.fog.density = l.fog;
    this.sun.color.setHex(l.sunColor);
    this.sun.intensity = l.sun;
    this.renderer.toneMappingExposure = l.exposure;
    // Nappe au sol : le cadre l'épaissit (bois, vallées) ; la poussière vient du pays.
    const m = l.mist, relief = air.reliefFog * 2;
    this.atmosphere.look = { ground: m.ground * relief, height: m.height, patchy: m.patchy, dust: this.dust, scatter: m.scatter * (0.7 + 0.3 * air.fog), sharp: m.sharp };
    this.atmosphere.setSun(this.sky.sunDir, this.sunColor.setHex(l.sunColor), l.sun);
    // Contour des voitures : la couleur de l'horizon, réchauffée par le soleil.
    RIM.uRim.value.copy(horizon).multiplyScalar(0.18 * l.rim).add(new THREE.Color().copy(this.sunColor).multiplyScalar(l.sun * 0.025 * l.rim));
    this.scene.environmentIntensity = l.env;
    this.base = { sun: l.sun, env: l.env, exposure: l.exposure };
    this.grade = l.grade;
    this.post?.setGrade(l.grade);
    this.captureEnvironment();
    this.setCanopy(this.canopy);
  }

  /**
   * Ciel photo (hdriSky.ts) à la place du ciel calculé, tourné pour que son soleil soit celui du
   * jeu et mis à l'échelle de l'horizon calculé. Pas encore chargé : on le charge, puis on refait
   * l'heure (si elle n'a pas changé entre-temps).
   */
  private useHdri(horizon: THREE.Color): void {
    const look = this.hdri.look;
    if (!look) {
      if (!this.hdri.failed)
        void this.hdri.load().then((l) => {
          if (l && this.options.ambiance === 'sunset' && this.fx.ciel) this.setAmbiance('sunset');
        });
      return;
    }
    const d = this.sky.sunDir;
    this.scene.background = look.texture;
    this.scene.backgroundIntensity = (0.2126 * horizon.r + 0.7152 * horizon.g + 0.0722 * horizon.b) / Math.max(1e-6, look.horizon);
    this.scene.backgroundRotation.set(0, look.sunAzimuth - Math.atan2(d.z, d.x), 0);
  }

  /** Interrupteur d'un effet (effects.ts) : ce qui ne tient pas dans un uniforme partagé. */
  setEffect(id: EffectId, on: boolean): void {
    const was = this.fx[id];
    this.fx[id] = on;
    const post = (k: keyof PostSwitches) => {
      this.postOn[k] = on;
      this.post?.setSwitches(this.postOn);
    };
    if (id === 'occlusion') post('ao');
    else if (id === 'volumetrique') post('volume');
    else if (id === 'flou') post('blur');
    else if (id === 'etalonnage') post('cinema');
    else if (id === 'contact') setContacts(on);
    else if (id === 'miroir') {
      this.mirror.enabled = on;
      if (!on) this.mirror.dispose();
    } else if (id === 'ombres') {
      const type = on ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      if (this.renderer.shadowMap.type !== type) {
        this.renderer.shadowMap.type = type;
        // Le type d'ombre est compilé dans les shaders : chaque matériau est recompilé une fois.
        this.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material;
          if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
        });
      }
    } else if (id === 'ciel' && was !== on && this.options.ambiance === 'sunset' && this.skyCube) this.setAmbiance('sunset');
  }

  /** Eaux qui peuvent servir de miroir (centre de la surface, rayon), posées par la piste. */
  setWaters(pools: Pool[]): void {
    this.mirror.pools = pools;
  }

  private shadowZone = { origin: new THREE.Vector3(), dir: new THREE.Vector3(), radius: SHADOW_HALF * Math.SQRT2, far: 420 };
  /**
   * Volume où les ombres du soleil sont calculées (cylindre autour de la caméra d'ombre) : le décor
   * n'envoie à la passe d'ombre que ce qui peut y tomber. Valable après updateCamera/showcase.
   */
  get shadowVolume(): { origin: THREE.Vector3; dir: THREE.Vector3; radius: number; far: number } {
    const z = this.shadowZone;
    z.origin.copy(this.sun.position);
    z.dir.copy(this.sun.target.position).sub(this.sun.position).normalize();
    z.far = this.sun.shadow.camera.far;
    return z;
  }

  /** Direction vers le soleil (celle du ciel et des ombres). */
  get sunDirection(): THREE.Vector3 {
    return this.sky.sunDir;
  }

  private canopy = 0;
  /**
   * Sous les arbres : le houppier cache une partie du ciel (moins de lumière indirecte) et du
   * soleil ; l'œil compense un peu (exposition). À découvert, k = 0.
   */
  setCanopy(k: number): void {
    this.canopy = k;
    this.sun.intensity = this.base.sun * (1 - 0.14 * k);
    this.scene.environmentIntensity = this.base.env * (1 - 0.38 * k);
    this.renderer.toneMappingExposure = this.base.exposure * (1 + 0.1 * k);
  }

  /**
   * Lumière indirecte et reflets : la vraie scène (ciel, piste, arbres, tribunes) photographiée
   * depuis la grille, d'abord éclairée par le ciel seul, puis par elle-même (un rebond).
   */
  private captureEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const hidden = [...this.dynamic].filter((o) => o.visible);
    const old = this.envMap;
    this.scene.environment = null;
    const only = new THREE.Scene();
    only.background = this.scene.background;
    only.backgroundIntensity = this.scene.backgroundIntensity;
    only.backgroundRotation.copy(this.scene.backgroundRotation);
    let env = pmrem.fromScene(only, 0, 0.1, 5000);
    this.scene.environment = env.texture;
    for (const o of hidden) o.visible = false;
    this.aimSun(this.probe, 1, 0);
    const real = pmrem.fromScene(this.scene, 0, 0.1, 5000, { position: this.probe });
    for (const o of hidden) o.visible = true;
    env.dispose();
    env = real;
    this.scene.environment = env.texture;
    this.envMap = env;
    old?.dispose();
    pmrem.dispose();
    this.moving.reset(this.probe);
  }

  private buildContact(): THREE.Mesh {
    return contactShadow();
  }

  /** Soleil calé sur la grille de la carte d'ombre : les bords d'ombre ne grouillent pas. */
  private aimSun(p: THREE.Vector3, fx: number, fz: number): void {
    const dir = this.sky.sunDir;
    const right = this.v1.set(dir.z, 0, -dir.x).normalize(), up = this.v2.crossVectors(dir, right);
    const c = this.v3.set(p.x + fx * SHADOW_AHEAD, p.y, p.z + fz * SHADOW_AHEAD);
    const texel = (SHADOW_HALF * 2) / this.sun.shadow.mapSize.x;
    const a = c.dot(right), b = c.dot(up);
    c.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(dir, 200);
    this.sun.target.updateMatrixWorld();
  }

  /** Place les ombres (portées et de contact) autour de la voiture. */
  follow(car: Vehicle): void {
    const o = car.modelOrigin();
    this.origin.set(o.x, o.y, o.z);
    this.q.set(car.rot.x, car.rot.y, car.rot.z, car.rot.w);
    const f = this.v1.set(1, 0, 0).applyQuaternion(this.q);
    const l = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / l, fz = f.z / l;
    this.aimSun(this.origin, fx, fz);
    placeContact(this.contact, car);
  }

  /**
   * Place la caméra. Aucun flottement ajouté : à bord, elle est vissée à la caisse et ne bouge
   * que par la suspension ; derrière, la distance est fixe et seul le cap est amorti.
   */
  updateCamera(car: Vehicle, dt: number): void {
    this.follow(car);
    this.lookSmooth += (this.look - this.lookSmooth) * (1 - Math.exp(-dt * 12));
    const cam = this.camera, origin = this.origin;
    if (this.mode === 'cockpit' || this.mode === 'hood' || this.mode === 'bumper') {
      const cams = this.cams;
      const p = this.mode === 'cockpit' ? cams.driver : this.mode === 'hood' ? cams.hood : null;
      this.v1.set(p?.x ?? this.bumperX, p?.y ?? 0.55, p?.z ?? 0).applyQuaternion(this.q).add(origin);
      cam.position.copy(this.v1);
      const yaw = this.look === 2 ? Math.PI : -Math.min(1, this.lookSmooth) * 1.2;
      this.v2.set(Math.cos(yaw), -0.04, -Math.sin(yaw)).applyQuaternion(this.q).add(cam.position);
      cam.up.set(0, 1, 0).applyQuaternion(this.q);
      cam.lookAt(this.v2);
      cam.fov = this.mode === 'cockpit' ? this.options.cockpitFov : 70;
      this.camInit = false;
    } else {
      const far = this.mode === 'far';
      const dist = far ? 9.6 : 6.3, height = far ? 3 : 1.95;
      const f = this.v1.set(1, 0, 0).applyQuaternion(this.q);
      const speed = Math.hypot(car.vel.x, car.vel.z);
      // Cap visé : entre l'axe de la voiture et sa trajectoire (en glisse, on voit où l'on va).
      let aim = Math.atan2(f.z, f.x);
      if (speed > 4 && car.speed > 0) aim += angle(Math.atan2(car.vel.z, car.vel.x) - aim) * 0.35 * Math.min(1, (speed - 4) / 10);
      if (!this.camInit) {
        this.yaw = aim;
        this.height = origin.y;
        this.camInit = true;
      }
      this.yaw += angle(aim - this.yaw) * (1 - Math.exp(-dt * 7));
      // Les petites secousses verticales restent à la voiture, pas à la caméra.
      this.height += (origin.y - this.height) * (1 - Math.exp(-dt * 14));
      const yaw = this.yaw + (this.look === 2 ? Math.PI : Math.min(1, this.lookSmooth) * 1.4);
      const cx = Math.cos(yaw), cz = Math.sin(yaw);
      cam.position.set(origin.x - cx * dist, this.height + height, origin.z - cz * dist);
      const gy = car.ground.sample(cam.position.x, cam.position.z, cam.position.y + 2).y;
      if (cam.position.y < gy + 0.4) cam.position.y = gy + 0.4;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.v2.set(origin.x + cx * 2.5, this.height + 0.9, origin.z + cz * 2.5));
      // Champ de vision à la vitesse (éteint par défaut) : 58° → 63° de 180 à 230 km/h.
      const kmh = speed * 3.6;
      cam.fov = 58 + (this.fx.champVitesse ? 5 * THREE.MathUtils.smoothstep(kmh, 180, 230) : 0);
    }
    cam.updateProjectionMatrix();
  }

  /**
   * Accueil : la voiture de trois quarts avant, dans la partie droite de l'image. La caméra est
   * placée dans le repère de la voiture et dérive à peine ; `time` en secondes.
   */
  showcase(car: Vehicle, time: number): void {
    this.follow(car);
    const cam = this.camera;
    const sway = Math.sin(time * 0.13), lift = Math.sin(time * 0.09 + 1);
    // Écran étroit : on recule pour garder la voiture entière.
    const back = Math.max(1, 1.55 / cam.aspect);
    cam.position.set(5.4 * back + sway * 0.12, 0.6 + lift * 0.05, (-2.4 + sway * 0.3) * back).applyQuaternion(this.q).add(this.origin);
    // Téléphone : le menu prend la moitié gauche (ou le bas à la verticale), la voiture se décale d'autant.
    const small = innerHeight <= 520 && cam.aspect > 1.2, tall = cam.aspect < 1;
    this.v2.set(0.3, tall ? 0.78 - 1.15 * back * cam.aspect ** 0.5 : 0.78, cam.aspect < 1.2 ? 0 : small ? 2.6 : 1.6).applyQuaternion(this.q).add(this.origin);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.v2);
    cam.fov = 36;
    cam.updateProjectionMatrix();
    this.camInit = false;
  }

  /**
   * Compile d'avance les shaders de la scène et de `extra` (un exemplaire de chaque objet du décor) :
   * une image dessinée avec la carte de reflets de départ, puis, si les reflets sont repris en route
   * (qualités haute et ultra), une autre avec une carte de leur taille. Sans cela, chaque shader est
   * compilé la première fois qu'il sert, en pleine course, et l'image se fige le temps de le faire.
   */
  warmShaders(extra: THREE.Object3D): void {
    this.scene.add(extra);
    this.render(0);
    if (this.moving.spacing) {
      const env = this.scene.environment, tmp = this.moving.blank();
      this.scene.environment = tmp.texture;
      this.render(0);
      this.scene.environment = env;
      tmp.dispose();
    }
    this.scene.remove(extra);
  }

  render(dt: number): void {
    if (this.adaptive) this.adapt(dt);
    const w = WIND.uWindDir.value, k = 1.5 + 3 * WIND.uWind.value;
    this.atmosphere.update(dt, { x: w.x * k, z: w.z * k });
    // Reflets : nouvelle prise de vue au-dessus de la voiture quand elle s'est assez éloignée.
    const env = this.moving.step(this.scene, this.probeAt.set(this.origin.x, this.origin.y + 2.2, this.origin.z), this.dynamic);
    if (env) {
      this.envMap?.dispose();
      this.envMap = null;
      this.scene.environment = env.texture;
    }
    this.mirror.update(this.scene, this.camera);
    if (this.post) this.post.render(this.scene, this.camera, this.postFrame(dt));
    else this.renderer.render(this.scene, this.camera);
  }

  /** Ce que lisent la lumière volumétrique et le flou de mouvement à cette image. */
  private postFrame(dt: number): PostFrame {
    const f = this.frame, cam = this.camera;
    // Coupure (changement de vue, téléportation) : pas de flou sur l'image du saut.
    const jump = cam.position.distanceTo(this.lastCam) > 12 || this.mode !== this.lastMode;
    this.lastCam.copy(cam.position);
    this.lastMode = this.mode;
    f.dt = jump ? 0 : dt;
    for (let i = 0; i < 2; i++) {
      const s = this.beams[i], b = f.beams[i];
      b.on = !!s && s.intensity > 0;
      if (!s || !b.on) continue;
      s.getWorldPosition(b.pos);
      s.target.getWorldPosition(b.dir).sub(b.pos).normalize();
      b.outer = Math.cos(s.angle);
      b.inner = Math.cos(s.angle * (1 - s.penumbra));
      b.color.copy(s.color).multiplyScalar(s.intensity * 0.0011);
    }
    f.keep.length = 0;
    const inside = this.mode === 'cockpit' || this.mode === 'hood' || this.mode === 'bumper';
    this.keepSharp.forEach((car, i) => {
      if (f.keep.length >= 8) return;
      const k = this.keepPool[f.keep.length];
      // À bord, la caisse bouge avec la caméra : tout ce qui est à moins de 3,5 m reste net.
      if (i === 0 && inside) f.keep.push(keepAll(k, this.mode === 'bumper' ? 0.4 : 3.5));
      else if (keepRect(car, cam, k)) f.keep.push(k);
    });
    return f;
  }

  /** Sous 50 images/s pendant 1,5 s : résolution −12 %. Remonte prudemment si tout va bien. */
  private adapt(dt: number): void {
    if (dt <= 0 || dt > 0.09) return;
    this.slow = dt > 0.02 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    this.fast = dt < 0.0175 ? this.fast + dt : 0;
    if (this.slow > 1.5 && this.scale > 0.5) this.rescale(Math.max(0.5, this.scale * 0.88));
    else if (this.fast > 20 && this.scale < 1) this.rescale(Math.min(1, this.scale * 1.08));
  }

  private rescale(v: number): void {
    this.scale = v;
    this.slow = this.fast = 0;
    this.resize();
  }
}

const kq = new THREE.Quaternion(), kv = new THREE.Vector3(), kc = new THREE.Vector3();
type Keep = { rect: THREE.Vector4; z: number; z0: number };
const keepAll = (k: Keep, z: number): Keep => (k.rect.set(-1, -1, 2, 2), (k.z = z), (k.z0 = 0), k);

/**
 * Rectangle d'une voiture à l'écran (uv) et profondeur de son point le plus éloigné : le flou de
 * mouvement n'y touche pas. false si elle est hors champ.
 */
function keepRect(car: Vehicle, cam: THREE.PerspectiveCamera, k: Keep): boolean {
  const o = car.modelOrigin();
  kq.set(car.rot.x, car.rot.y, car.rot.z, car.rot.w);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z = 0, zn = Infinity, behind = false;
  for (let i = 0; i < 8; i++) {
    kc.set(i & 1 ? 2.3 : -2.3, i & 2 ? 1.5 : 0.05, i & 4 ? 1.0 : -1.0).applyQuaternion(kq).add(kv.set(o.x, o.y, o.z));
    kv.copy(kc).applyMatrix4(cam.matrixWorldInverse);
    z = Math.max(z, -kv.z);
    zn = Math.min(zn, -kv.z);
    if (kv.z > -cam.near) {
      behind = true;
      continue;
    }
    kc.project(cam);
    x0 = Math.min(x0, kc.x);
    x1 = Math.max(x1, kc.x);
    y0 = Math.min(y0, kc.y);
    y1 = Math.max(y1, kc.y);
  }
  if (z <= 0) return false;
  if (behind) return !!keepAll(k, z + 0.5);
  if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return false;
  k.rect.set(x0 * 0.5 + 0.5, y0 * 0.5 + 0.5, x1 * 0.5 + 0.5, y1 * 0.5 + 0.5);
  k.z = z + 0.5;
  k.z0 = zn - 0.3;
  return true;
}

function angle(a: number): number {
  return a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
}

let contactTexture: THREE.CanvasTexture | null = null;
let tyreTexture: THREE.CanvasTexture | null = null;
/** Interrupteur des ombres de contact (Paramètres > Effets visuels). */
let contactsOn = true;

function blob(S: number, f: (u: number, v: number) => number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) img.data[(y * S + x) * 4 + 3] = 255 * Math.min(1, f(Math.abs((x / (S - 1)) * 2 - 1), Math.abs((y / (S - 1)) * 2 - 1)));
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/**
 * Ombre de contact : tache douce sous la caisse, là où la lumière du ciel n'entre pas, et une
 * petite ombre serrée sous chaque pneu, posée au vrai point de contact de la roue (elle suit la
 * suspension, le braquage et le relief, et s'efface quand la roue décolle). Une par voiture
 * (joueur et adversaires) : sans elle, une voiture semble flotter dès que l'ombre du soleil tombe
 * de côté.
 */
export function contactShadow(): THREE.Mesh {
  contactTexture ??= blob(128, (u, v) => {
    const d = Math.hypot(Math.max(0, u - 0.62) / 0.36, Math.max(0, v - 0.5) / 0.46);
    const k = Math.max(0, 1 - d);
    return k * k * (3 - 2 * k) * 0.82;
  });
  // Pneu : ombre allongée dans le sens de la marche, très noire au contact, qui s'ouvre vers l'avant et l'arrière.
  tyreTexture ??= blob(64, (u, v) => {
    const d = Math.hypot(u / 1, v / 1);
    const k = Math.max(0, 1 - d);
    return k * k * (3 - 2 * k) * (0.6 + 0.4 * Math.exp(-(u * u) / 0.08));
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(5.7, 2.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactTexture, color: 0x000000, transparent: true, opacity: 0.8, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  );
  m.name = 'OmbreContact';
  m.renderOrder = 1;
  const tm = new THREE.MeshBasicMaterial({ map: tyreTexture, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const tg = new THREE.PlaneGeometry(0.78, 0.4).rotateX(-Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Mesh(tg, i ? tm.clone() : tm);
    t.name = 'OmbreRoue';
    t.renderOrder = 2;
    m.add(t);
  }
  return m;
}

/** Libère une ombre de contact (la texture partagée reste). */
export function disposeContact(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  for (const t of mesh.children) ((t as THREE.Mesh).material as THREE.Material).dispose();
  (mesh.children[0] as THREE.Mesh | undefined)?.geometry.dispose();
}

/** Coupe ou rallume toutes les ombres de contact (elles se recachent à la pose suivante). */
export function setContacts(on: boolean): void {
  contactsOn = on;
}

const cq = new THREE.Quaternion(), cf = new THREE.Vector3(), cn = new THREE.Vector3(), ct = new THREE.Vector3(), cb = new THREE.Vector3(), cm = new THREE.Matrix4();
const cqi = new THREE.Quaternion(), wq = new THREE.Quaternion(), wp = new THREE.Vector3();

/** Base posée sur le sol de normale (nx, ny, nz), axe avant (fx, fz) : écrit dans `out`. */
function flatOn(fx: number, fz: number, nx: number, ny: number, nz: number, out: THREE.Quaternion): THREE.Quaternion {
  cn.set(nx, ny, nz);
  ct.set(fx, -(fx * nx + fz * nz) / ny, fz).normalize();
  cm.makeBasis(ct, cn, cb.crossVectors(ct, cn));
  return out.setFromRotationMatrix(cm);
}

/** Pose l'ombre de contact à plat sur le sol réel, sous la voiture ; plus pâle quand elle décolle. */
export function placeContact(mesh: THREE.Mesh, car: Vehicle): void {
  if (!contactsOn) {
    mesh.visible = false;
    return;
  }
  const o = car.modelOrigin();
  cq.set(car.rot.x, car.rot.y, car.rot.z, car.rot.w);
  cf.set(1, 0, 0).applyQuaternion(cq);
  const l = Math.hypot(cf.x, cf.z) || 1;
  const g = car.ground.sample(o.x, o.z, o.y + 1);
  flatOn(cf.x / l, cf.z / l, g.nx, g.ny, g.nz, mesh.quaternion);
  mesh.position.set(o.x, g.y + 0.012, o.z);
  (mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * Math.max(0, 1 - Math.max(0, o.y - g.y - 0.05) * 1.6);
  // Une ombre par pneu, au point de contact (repère de la grande ombre : son parent).
  cqi.copy(mesh.quaternion).invert();
  mesh.children.forEach((t, i) => {
    const w = car.wheels[i], c = w && car.contactOf(i);
    const tm = (t as THREE.Mesh).material as THREE.MeshBasicMaterial;
    if (!w || !c) {
      t.visible = false;
      return;
    }
    const gw = car.ground.sample(c.point.x, c.point.z, c.point.y + 0.5);
    // En l'air : l'ombre pâlit sur 25 cm et disparaît.
    const lift = w.contact ? 0 : Math.max(0, c.point.y - gw.y);
    t.visible = lift < 0.25;
    tm.opacity = 0.85 * (1 - lift / 0.25);
    const fl = Math.hypot(c.f.x, c.f.z) || 1;
    flatOn(c.f.x / fl, c.f.z / fl, gw.nx, gw.ny, gw.nz, wq);
    t.quaternion.copy(cqi).multiply(wq);
    wp.set(c.point.x, gw.y + 0.016, c.point.z).sub(mesh.position).applyQuaternion(cqi);
    t.position.copy(wp);
  });
}
