/**
 * Scène Three.js : rendu, ciel physique, soleil avec ombres qui suivent la voiture,
 * reflets (carte d'environnement tirée du ciel), brume, et caméras de jeu.
 */
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Vehicle } from '../physics/vehicle';
import { VEHICLE_DATA } from '../vehicles/sportSedan/spec';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'bumper' | 'far';
export const CAMERA_MODES: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'far'];
export const CAMERA_NAMES: Record<CameraMode, string> = {
  chase: 'Poursuite',
  cockpit: 'Cockpit',
  hood: 'Capot',
  bumper: 'Pare-chocs',
  far: 'Poursuite lointaine',
};

export interface GraphicsOptions {
  shadows: boolean;
  /** Échelle de résolution (1 = écran). */
  resolution: number;
  cockpitFov: number;
}

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  private sunDir = new THREE.Vector3();
  mode: CameraMode = 'chase';
  /** Regard de côté (−1..1) ou vers l'arrière (2). */
  look = 0;
  private lookSmooth = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;
  private headOffset = new THREE.Vector3();
  private prevVel = new THREE.Vector3();
  options: GraphicsOptions;

  constructor(canvas: HTMLCanvasElement, options: GraphicsOptions) {
    this.options = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.enabled = options.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 4000);

    // Ciel et soleil (fin d'après-midi).
    const sky = new Sky();
    sky.scale.setScalar(10000);
    const u = sky.material.uniforms;
    u.turbidity.value = 4;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.85;
    const elevation = 32, azimuth = 210;
    this.sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth));
    u.sunPosition.value.copy(this.sunDir);
    this.scene.add(sky);

    // Reflets : environnement pré-filtré à partir du ciel.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    const ground = new THREE.Mesh(new THREE.CircleGeometry(5000, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3d5a2c }));
    ground.position.y = -5;
    envScene.add(ground);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = 0.85;

    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -45;
    sc.right = sc.top = 45;
    sc.near = 1;
    sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x4a5a32, 0.55));
    this.scene.fog = new THREE.Fog(0xb8c8d8, 350, 2600);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * this.options.resolution);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setShadows(on: boolean): void {
    this.options.shadows = on;
    this.renderer.shadowMap.enabled = on;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
  }

  /** Place la caméra selon le mode, avec inertie. */
  updateCamera(car: Vehicle, dt: number): void {
    this.lookSmooth += (this.look - this.lookSmooth) * Math.min(1, dt * 10);
    const q = new THREE.Quaternion(car.rot.x, car.rot.y, car.rot.z, car.rot.w);
    const o = car.modelOrigin();
    const origin = new THREE.Vector3(o.x, o.y, o.z);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const cams = VEHICLE_DATA.cameras;
    const inside = this.mode === 'cockpit' || this.mode === 'hood' || this.mode === 'bumper';
    if (inside) {
      const p = this.mode === 'cockpit' ? cams.driver : this.mode === 'hood' ? cams.hood : { x: 2.35, y: 0.55, z: 0 };
      // Tête du pilote : bouge un peu avec les accélérations (dans le repère de la voiture).
      const v = new THREE.Vector3(car.vel.x, car.vel.y, car.vel.z);
      const acc = v.clone().sub(this.prevVel).divideScalar(Math.max(dt, 1e-3));
      this.prevVel.copy(v);
      const accL = acc.applyQuaternion(q.clone().invert());
      const k = this.mode === 'cockpit' ? 0.004 : 0.0015;
      const target = new THREE.Vector3(-accL.x * k, -accL.y * k * 0.5, -accL.z * k).clampLength(0, 0.06);
      this.headOffset.lerp(target, Math.min(1, dt * 6));
      const local = new THREE.Vector3(p.x, p.y, p.z).add(this.headOffset);
      this.camera.position.copy(local.applyQuaternion(q).add(origin));
      const yaw = this.lookSmooth === 2 || this.look === 2 ? Math.PI : -this.lookSmooth * 1.2;
      const dir = new THREE.Vector3(Math.cos(yaw), -0.04, Math.sin(yaw)).applyQuaternion(q);
      this.camera.up.set(0, 1, 0).applyQuaternion(q);
      this.camera.lookAt(this.camera.position.clone().add(dir));
      this.camera.fov = this.mode === 'cockpit' ? this.options.cockpitFov : 70;
      this.camInit = false;
    } else {
      const far = this.mode === 'far';
      const dist = far ? 10 : 6.4, height = far ? 3.2 : 2.0;
      // Derrière la voiture, à l'horizontale (on suit le cap, pas le roulis).
      const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
      if (this.look === 2) flat.negate();
      else if (this.lookSmooth) flat.applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.lookSmooth * 1.4);
      const target = origin.clone().addScaledVector(flat, -dist).add(new THREE.Vector3(0, height, 0));
      const lookAt = origin.clone().addScaledVector(flat, 2.5).add(new THREE.Vector3(0, 0.9, 0));
      if (!this.camInit) {
        this.camPos.copy(target);
        this.camLook.copy(lookAt);
        this.camInit = true;
      }
      const k = 1 - Math.exp(-dt * 9);
      this.camPos.lerp(target, k);
      this.camLook.lerp(lookAt, 1 - Math.exp(-dt * 16));
      // Jamais sous le sol.
      const gy = car.ground.sample(this.camPos.x, this.camPos.z, this.camPos.y + 2).y;
      if (this.camPos.y < gy + 0.4) this.camPos.y = gy + 0.4;
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      const speed = car.vel.length();
      this.camera.fov = 58 + Math.min(12, speed * 0.12);
    }
    this.camera.updateProjectionMatrix();
    // Ombres centrées sur la voiture.
    this.sun.target.position.copy(origin);
    this.sun.position.copy(origin).addScaledVector(this.sunDir, 200);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
