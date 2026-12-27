/**
 * La voiture à l'écran (Tempête ou Rafale R5, src/vehicles), posée sur la simulation.
 * Caisse placée par le corps rigide, roues au bout de leur suspension, braquage, rotation,
 * feux, et carrosserie déformée par les nœuds de la carrosserie physique (softbody.ts).
 */
import * as THREE from 'three';
import type { Vehicle } from '../physics/vehicle';
import type { CarId } from '../cars';
import { createSportSedan, type SportSedan } from '../vehicles/sportSedan';
import { createRallyHatch } from '../vehicles/rallyHatch';
import { CarGrime } from './carLook';
import { mergeStatic } from './mergeStatic';

interface Deformable {
  attr: THREE.BufferAttribute;
  base: Float32Array;
  /** Pour chaque sommet : jusqu'à 4 nœuds et leurs poids. */
  nodes: Int16Array;
  weights: Float32Array;
  /** Repère du modèle → repère du maillage (rotation seule) pour les déplacements. */
  toLocal: THREE.Matrix3;
}

const RADIUS = 0.95;

export class CarView {
  readonly sedan: SportSedan;
  readonly group: THREE.Group;
  private deform: Deformable[] = [];
  /** Géométries copiées par cette voiture (les autres sont partagées entre voitures). */
  private readonly owned = new Set<THREE.BufferGeometry>();
  private steeringWheel: THREE.Object3D | null = null;
  /** La déformation du maillage est recalculée au plus ~15 fois par seconde. */
  private deformWait = 0;

  /** Poussière, boue et neige sur la caisse ; lumière de contour. */
  readonly grime: CarGrime;
  /** Maillages retirés par la fusion des pièces fixes. */
  readonly merged: number;
  /** La voiture projette son ombre. */
  castsShadow = true;

  /**
   * `light` : voiture d'un adversaire (src/race) : détail réduit plus tôt avec la distance et
   * phares sans vraie lumière (ce sont eux qui coûtent le plus cher à l'image).
   */
  constructor(private car: Vehicle, model: CarId = 'tempete', o: { light?: boolean } = {}) {
    const lights = !o.light;
    this.sedan = model === 'rafale' ? createRallyHatch({ realLights: lights }) : createSportSedan({ quality: 'high', lodDistances: o.light ? [18, 55] : [40, 120], realLights: lights });
    this.group = this.sedan.group;
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      if (o.name === 'SteeringWheelSpin') this.steeringWheel = o;
    });
    // Pièces fixes de même matière fondues en un maillage : ~4 fois moins d'appels de dessin, même
    // image. Avant la déformation, qui lie alors les sommets des pièces fusionnées.
    const moving: THREE.Object3D[] = [this.sedan.body, ...this.sedan.wheels.flatMap((w) => [w.steer, w.spin])];
    if (this.steeringWheel) moving.push(this.steeringWheel);
    const merged = mergeStatic(this.group, moving);
    this.merged = merged.removed;
    for (const g of merged.geometries) this.owned.add(g);
    this.prepareDeform();
    const m = this.sedan.materials;
    this.grime = new CarGrime(car, this.group, this.sedan.body, [
      { m: m.paint, rim: true },
      { m: m.blackMatte, rim: false },
      { m: m.grille, rim: false },
      { m: m.rim, rim: false },
      { m: m.rimMachined, rim: false },
      { m: m.tyreWall, rim: false },
      { m: m.housing, rim: false },
    ]);
  }

  /** Copie les géométries de la caisse (partagées par défaut) et lie chaque sommet aux nœuds proches. */
  private prepareDeform(): void {
    const nodes = this.car.nodes;
    this.sedan.body.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.sedan.body.matrixWorld).invert();
    const v = new THREE.Vector3();
    this.sedan.body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
      const geo = mesh.geometry.clone();
      mesh.geometry = geo;
      this.owned.add(geo);
      const attr = geo.attributes.position as THREE.BufferAttribute;
      const toModel = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      const rot = new THREE.Matrix3().setFromMatrix4(toModel);
      const toLocal = rot.clone().invert();
      const n = attr.count;
      const ids = new Int16Array(n * 4).fill(-1);
      const ws = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(attr, i).applyMatrix4(toModel);
        // Les 4 nœuds les plus proches dans le rayon d'influence.
        const best: [number, number][] = [];
        for (let k = 0; k < nodes.length; k++) {
          const nd = nodes[k];
          const d = Math.hypot(v.x - nd.x0, v.y - nd.y0, v.z - nd.z0);
          if (d > RADIUS) continue;
          best.push([d, k]);
        }
        best.sort((a, b) => a[0] - b[0]);
        let sum = 0;
        const top = best.slice(0, 4);
        for (const [d] of top) sum += (1 - d / RADIUS) ** 2;
        // Un sommet loin de tout nœud bouge peu (le poids total reste < 1).
        const norm = Math.max(sum, 0.35);
        top.forEach(([d, k], j) => {
          ids[i * 4 + j] = k;
          ws[i * 4 + j] = (1 - d / RADIUS) ** 2 / norm;
        });
      }
      this.deform.push({ attr, base: Float32Array.from(attr.array as ArrayLike<number>), nodes: ids, weights: ws, toLocal });
    });
  }

  private applyDeform(): void {
    const nodes = this.car.nodes;
    const d = new THREE.Vector3();
    for (const df of this.deform) {
      const arr = df.attr.array as Float32Array;
      const n = df.attr.count;
      for (let i = 0; i < n; i++) {
        d.set(0, 0, 0);
        for (let j = 0; j < 4; j++) {
          const k = df.nodes[i * 4 + j];
          if (k < 0) break;
          const w = df.weights[i * 4 + j];
          const nd = nodes[k];
          d.x += nd.dx * w;
          d.y += nd.dy * w;
          d.z += nd.dz * w;
        }
        if (d.x || d.y || d.z) d.applyMatrix3(df.toLocal);
        arr[i * 3] = df.base[i * 3] + d.x;
        arr[i * 3 + 1] = df.base[i * 3 + 1] + d.y;
        arr[i * 3 + 2] = df.base[i * 3 + 2] + d.z;
      }
      df.attr.needsUpdate = true;
    }
  }

  setShadows(on: boolean): void {
    this.castsShadow = on;
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = on;
    });
  }

  /** Libère les géométries copiées pour la déformation et les matériaux propres à la voiture. */
  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && this.owned.has(mesh.geometry)) mesh.geometry.dispose();
    });
    this.sedan.dispose();
  }

  /** Projecteurs des phares (vides pour un adversaire). */
  get beams(): readonly THREE.SpotLight[] {
    return this.sedan.lights.beams;
  }

  update(dt: number, opts: { headlights: boolean }): void {
    const car = this.car;
    const o = car.modelOrigin();
    this.group.position.set(o.x, o.y, o.z);
    this.group.quaternion.set(car.rot.x, car.rot.y, car.rot.z, car.rot.w);
    // Roues : hauteur selon la compression de la suspension.
    const travel = car.spec.suspension.travel;
    car.wheels.forEach((w, i) => {
      const vw = this.sedan.wheels[i];
      // Moyeu = attache − débattement restant (roue pendante en l'air).
      vw.steer.position.y = w.hy - (travel - Math.min(w.compression, travel + 0.05));
      vw.steer.rotation.y = w.steer;
      vw.spin.rotation.z = (vw.steer.position.z < 0 ? 1 : -1) * w.angle;
    });
    // Volant de l'habitacle : 900° butée à butée → angle des roues × démultiplication.
    if (this.steeringWheel) this.steeringWheel.rotation.z = -car.steerInput * ((car.spec.steering.lockDeg / 2) * Math.PI) / 180;
    this.sedan.setBrakeLights(car.wheels[0].brakeTorque > 50);
    this.sedan.setReverseLights(car.gear < 0);
    this.sedan.setHeadlights(opts.headlights);
    this.sedan.lights.update(dt);
    this.grime.update(dt);
    this.deformWait -= dt;
    if (car.deformDirty && this.deformWait <= 0) {
      car.deformDirty = false;
      this.deformWait = 0.066;
      this.applyDeform();
    }
  }
}
