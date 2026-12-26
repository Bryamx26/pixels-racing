/**
 * Miroir de l'eau : la mare (ou la flaque) la plus proche reflète vraiment la scène, voitures
 * comprises. La scène est rendue une seconde fois, à demi-résolution, par une caméra symétrique
 * par rapport au plan de l'eau, avec un plan de coupe oblique (rien de ce qui est sous l'eau ne
 * se reflète). Le matériau « eau » (kit/materials.ts) lit ce rendu là où il est à la hauteur du
 * plan ; les autres flaques gardent le reflet du ciel et du décor (probe.ts).
 *
 * Haute et ultra seulement, et seulement quand une eau est à moins de 70 m et dans le champ.
 */
import * as THREE from 'three';

const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
dummy.needsUpdate = true;

/** Uniformes partagés par tous les matériaux « eau ». */
export const MIRROR = {
  tMirror: { value: dummy as THREE.Texture },
  uMirrorMat: { value: new THREE.Matrix4() },
  /** x = hauteur du plan, y = 1 si le miroir est valable à cette image. */
  uMirror: { value: new THREE.Vector2(0, 0) },
};

export interface Pool {
  x: number;
  y: number;
  z: number;
  r: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class WaterMirror {
  /** Interrupteur (Paramètres > Effets visuels). */
  enabled = true;
  /** Permis par la qualité. */
  allowed = false;
  pools: Pool[] = [];
  private rt: THREE.WebGLRenderTarget | null = null;
  private cam = new THREE.PerspectiveCamera();
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private v = new THREE.Vector3();
  private t = new THREE.Vector3();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();

  constructor(private renderer: THREE.WebGLRenderer) {}

  /** Eau la plus proche dans le champ, ou null. */
  private pick(camera: THREE.PerspectiveCamera): Pool | null {
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const c = camera.position;
    let best: Pool | null = null, bd = 70 * 70;
    for (const p of this.pools) {
      const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
      if (d >= bd || c.y < p.y + 0.05) continue;
      if (!this.frustum.intersectsSphere(this.sphere.set(this.p.set(p.x, p.y, p.z), p.r))) continue;
      best = p;
      bd = d;
    }
    return best;
  }

  /** À appeler avant le rendu de l'image (la carte d'ombre de l'image précédente sert). */
  update(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const u = MIRROR.uMirror.value;
    u.y = 0;
    if (!this.enabled || !this.allowed) {
      MIRROR.tMirror.value = dummy;
      return;
    }
    const pool = this.pick(camera);
    if (!pool) return;
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(64, Math.ceil(size.x / 2)), h = Math.max(64, Math.ceil(size.y / 2));
    if (!this.rt) this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    else if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);

    // Caméra symétrique (comme three/examples Reflector), plan horizontal à la hauteur de l'eau.
    const cam = this.cam, mp = this.p.set(pool.x, pool.y, pool.z);
    const eye = this.v.setFromMatrixPosition(camera.matrixWorld);
    const rot = this.m.extractRotation(camera.matrixWorld);
    const view = new THREE.Vector3().subVectors(mp, eye).reflect(UP).negate().add(mp);
    const look = this.t.set(0, 0, -1).applyMatrix4(rot).add(eye);
    const target = new THREE.Vector3().subVectors(mp, look).reflect(UP).negate().add(mp);
    cam.position.copy(view);
    cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(UP);
    cam.lookAt(target);
    cam.far = camera.far;
    cam.near = camera.near;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    MIRROR.uMirrorMat.value.copy(BIAS).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // Plan de coupe oblique : le plan proche de la caméra devient le plan de l'eau.
    this.plane.setFromNormalAndCoplanarPoint(UP, mp).applyMatrix4(cam.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = cam.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + e[8]) / e[0], (Math.sign(this.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x;
    e[6] = this.clip.y;
    e[10] = this.clip.z + 1 - 0.003;
    e[14] = this.clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    // L'eau ne se lit pas elle-même pendant qu'on dessine son reflet.
    MIRROR.tMirror.value = dummy;
    const shadows = r.shadowMap.autoUpdate, old = r.getRenderTarget();
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    r.setRenderTarget(old);
    r.shadowMap.autoUpdate = shadows;
    MIRROR.tMirror.value = this.rt.texture;
    u.x = pool.y;
    u.y = 1;
  }

  dispose(): void {
    this.rt?.dispose();
    this.rt = null;
    MIRROR.tMirror.value = dummy;
    MIRROR.uMirror.value.y = 0;
  }
}
