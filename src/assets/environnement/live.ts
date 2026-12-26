/**
 * Ce qui vit dans le décor, mis à jour une fois par image et pour presque rien :
 * - le vent (temps et force des rafales, partagés par tous les matériaux qui bougent) ;
 * - le public, qui suit les voitures (positions et vitesses envoyées au shader de la foule) ;
 * - la lumière sous les arbres : ciel masqué par le houppier quand la caméra entre dans un bois ;
 * - les rayons de soleil entre les arbres.
 *
 * Aucun objet n'est créé pendant la course ; tout le travail est fait par la carte graphique.
 */
import * as THREE from 'three';
import { CROWD, WIND } from './kit/materials';
import type { Setting } from './ambiances';
import type { Placement } from './placement';
import { LightShafts } from './ambiance/rayons';

/** Ce que le décor doit savoir d'une voiture (le joueur ou un adversaire). */
export interface CarLike {
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
}

/** Ce que le décor règle dans la scène (render/scene.ts). */
export interface SceneHooks {
  /** Direction vers le soleil, sa couleur et sa hauteur (degrés). */
  readonly sunDirection: THREE.Vector3;
  readonly sunColor: THREE.Color;
  readonly sunElevation: number;
  /** Ombre du houppier (0 = à découvert, 1 = sous un bois fermé). */
  setCanopy(k: number): void;
}

const CELL = 16;

export class EnvironmentLive {
  readonly shafts: LightShafts;
  /** Couvert des arbres, par cases de 16 m (0..1). */
  private cover: Float32Array;
  private nx: number;
  private nz: number;
  private canopy = 0;
  private time = 0;
  private cam = new THREE.Vector3();

  constructor(
    placements: Placement[],
    shafts: LightShafts,
    readonly setting: Setting,
    private bounds: { x0: number; z0: number; x1: number; z1: number },
  ) {
    this.shafts = shafts;
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / CELL) + 1;
    this.nz = Math.ceil((bounds.z1 - bounds.z0) / CELL) + 1;
    this.cover = new Float32Array(this.nx * this.nz);
    for (const p of placements) {
      if (p.id !== 'arbre' && p.id !== 'sapin') continue;
      const i = Math.floor((p.x - bounds.x0) / CELL), j = Math.floor((p.z - bounds.z0) / CELL);
      if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
      // Quatre grands arbres sur 256 m² ferment le couvert.
      this.cover[j * this.nx + i] += 0.26 * p.scale * p.scale;
    }
    for (let k = 0; k < this.cover.length; k++) this.cover[k] = Math.min(1, this.cover[k]);
    // Vent : plus fort en montagne, plus calme dans les bois.
    WIND.uWind.value = setting.id === 'montagne' ? 0.85 : setting.id === 'foret' ? 0.45 : 0.6;
  }

  /** Couvert (0..1) au point, lissé sur les cases voisines. */
  coverAt(x: number, z: number): number {
    const fx = (x - this.bounds.x0) / CELL - 0.5, fz = (z - this.bounds.z0) / CELL - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const at = (a: number, b: number) => (a < 0 || b < 0 || a >= this.nx || b >= this.nz ? 0 : this.cover[b * this.nx + a]);
    let s = 0, n = 0;
    // Moyenne sur 3×3 cases (48 m) : le couvert vu d'un point, pas l'arbre d'à côté.
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const w = (a === 0 ? 1 : 0.5) * (b === 0 ? 1 : 0.5);
        s += w * (at(i + a, j + b) * (1 - u) * (1 - v) + at(i + a + 1, j + b) * u * (1 - v) + at(i + a, j + b + 1) * (1 - u) * v + at(i + a + 1, j + b + 1) * u * v);
        n += w;
      }
    return s / n;
  }

  private near: CarLike[] = [];

  /**
   * Une image : `cars` = toutes les voitures en course (joueur et adversaires). Le public voit les
   * quatre plus proches de la caméra (le joueur toujours, s'il est premier de la liste).
   */
  update(dt: number, camera: THREE.Camera, scene: SceneHooks, cars: readonly CarLike[]): void {
    this.time += dt;
    WIND.uTime.value = this.time;
    camera.getWorldPosition(this.cam);
    const u = CROWD.uCars.value;
    const near = this.near;
    near.length = 0;
    if (cars.length <= u.length) near.push(...cars);
    else {
      const p = this.cam, d = (c: CarLike) => (c.pos.x - p.x) ** 2 + (c.pos.z - p.z) ** 2;
      near.push(cars[0], ...cars.slice(1).sort((a, b) => d(a) - d(b)).slice(0, u.length - 1));
    }
    for (let i = 0; i < u.length; i++) {
      const c = near[i];
      if (c) u[i].set(c.pos.x, c.pos.y, c.pos.z, Math.hypot(c.vel.x, c.vel.z));
      else u[i].w = -1;
    }
    const target = this.coverAt(this.cam.x, this.cam.z) * this.setting.canopy;
    // L'œil s'habitue en une seconde environ.
    this.canopy += (target - this.canopy) * (1 - Math.exp(-dt * 1.2));
    scene.setCanopy(this.canopy);
    // Rayons : visibles soleil bas ou moyen, plus nets sous le couvert.
    const el = scene.sunElevation;
    const low = el <= 0.5 ? 0 : Math.min(1, el / 6) * (1 - 0.55 * Math.min(1, Math.max(0, (el - 25) / 30)));
    this.shafts.set(scene.sunDirection, scene.sunColor, 0.11 * this.setting.shafts * low * (0.55 + 0.45 * this.canopy));
  }
}
