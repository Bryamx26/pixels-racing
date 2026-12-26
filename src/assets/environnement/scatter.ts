/**
 * Dessin du décor placé, en géométrie instanciée.
 *
 * - Niveaux de détail proches (0, 1…) : un lot par (case de 96 m, asset, variante, niveau). Une
 *   case n'affiche que les niveaux dont la plage de distance la touche ; les cases hors du champ
 *   sont écartées par Three.js (sphère englobante de chaque lot).
 * - Dernier niveau (silhouettes lointaines) : un seul lot par (asset, variante) pour toute la carte.
 * - Chaque lot ne dessine que les instances dont la distance tombe dans sa plage (rangedMaterial,
 *   kit/materials.ts : une copie de matériau par plage (asset, niveau), qui partage textures et
 *   programme) : chaque objet est dessiné une fois, au niveau qui convient à SA distance.
 *
 * Matrices et teintes sont calculées une fois par case et partagées par ses niveaux. Les cases
 * sont construites de la plus proche à la plus lointaine, quelques millisecondes par image.
 */
import * as THREE from 'three';
import { info } from './catalogue';
import { rangedMaterial } from './kit/materials';
import type { AssetLibrary } from './loader';
import type { Placement } from './placement';
import type { AssetInfo } from './types';

const CELL = 96;

interface Batch {
  info: AssetInfo;
  variant: number;
  list: Placement[];
  /** Un lot par niveau de détail proche (le dernier niveau est dans `far`). */
  meshes: THREE.InstancedMesh[];
}

interface Cell {
  x0: number;
  z0: number;
  y0: number;
  y1: number;
  /** Plus grande distance où un niveau proche peut servir (m, à l'échelle 1 du réglage). */
  reach: number;
  batches: Batch[];
  built: boolean;
}

export interface DecorQuality {
  /** Part des objets gardés (0..1, les plus petits tirages d'abord). */
  density: number;
  /** Multiplie les distances d'affichage et de changement de détail. */
  distance: number;
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const nrm = new THREE.Vector3(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();

/** Écrit les matrices et teintes des poses dans un lot instancié. */
function fill(im: THREE.InstancedMesh, list: Placement[]): void {
  list.forEach((p, i) => {
    qy.setFromAxisAngle(UP, p.yaw);
    q.setFromUnitVectors(UP, nrm.set(p.nx, p.ny, p.nz)).multiply(qy);
    im.setMatrixAt(i, m4.compose(pos.set(p.x, p.y, p.z), q, sc.setScalar(p.scale)));
    im.setColorAt(i, col.setRGB(p.tint * (1 + p.hue * 0.05), p.tint, p.tint * (1 - p.hue * 0.07)));
  });
}

/** Matériau(x) du modèle, copiés pour la plage de distance du lot. */
function ranged(material: THREE.Material | THREE.Material[], range: THREE.Vector3): THREE.Material | THREE.Material[] {
  return Array.isArray(material) ? material.map((m) => rangedMaterial(m, range)) : rangedMaterial(material, range);
}

/** Niveau de détail qui porte l'ombre d'un asset. */
const shadowLod = (a: AssetInfo) => (a.category === 'vegetation' && a.lods.length > 1 ? 1 : 0);

export class EnvironmentLayer {
  readonly group = new THREE.Group();
  private cells: Cell[] = [];
  /** Silhouettes lointaines : un lot par (asset, variante) pour toute la carte. */
  private far: { info: AssetInfo; variant: number; list: Placement[]; mesh: THREE.InstancedMesh | null }[] = [];
  private quality: DecorQuality = { density: 1, distance: 1 };
  private cam = new THREE.Vector3();
  /** Plages de distance par (asset, niveau), recalculées quand la qualité change. */
  private ranges = new Map<string, THREE.Vector3>();
  /** État de la dernière image (débogage, captures). */
  readonly stats = { cells: 0, built: 0, nearBatches: 0, farBatches: 0, drawCalls: 0, instances: 0 };

  constructor(readonly placements: Placement[], private lib: AssetLibrary) {
    this.group.name = 'Decor';
    const byCell = new Map<string, Placement[]>();
    const byAsset = new Map<string, Placement[]>();
    for (const p of placements) {
      const k = `${Math.floor(p.x / CELL)}:${Math.floor(p.z / CELL)}`;
      let l = byCell.get(k);
      if (!l) byCell.set(k, (l = []));
      l.push(p);
      const a = `${p.id}:${p.variant}`;
      let f = byAsset.get(a);
      if (!f) byAsset.set(a, (f = []));
      f.push(p);
    }
    for (const [k, list] of byCell) {
      const [i, j] = k.split(':').map(Number);
      const batches = new Map<string, Batch>();
      let y0 = Infinity, y1 = -Infinity, reach = 0;
      for (const p of list) {
        const key = `${p.id}:${p.variant}`;
        let b = batches.get(key);
        if (!b) batches.set(key, (b = { info: info(p.id), variant: p.variant, list: [], meshes: [] }));
        b.list.push(p);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
        reach = Math.max(reach, b.info.lods[b.info.lods.length - 1] ?? b.info.drawDistance);
      }
      this.cells.push({ x0: i * CELL, z0: j * CELL, y0, y1, reach, batches: [...batches.values()], built: false });
    }
    for (const list of byAsset.values()) this.far.push({ info: info(list[0].id), variant: list[0].variant, list, mesh: null });
    this.stats.cells = this.cells.length;
    this.setRanges();
    void lib.preload();
  }

  /** Plage [début, fin[ du niveau `lod` d'un asset, au réglage courant. */
  private range(a: AssetInfo, lod: number): THREE.Vector3 {
    const key = `${a.id}:${lod}`;
    let r = this.ranges.get(key);
    if (!r) this.ranges.set(key, (r = new THREE.Vector3()));
    return r;
  }

  private setRanges(): void {
    const k = this.quality.distance;
    for (const id of new Set(this.placements.map((p) => p.id))) {
      const a = info(id), L = a.lods;
      // Dernier niveau : densité progressive (une part `thin` s'efface vers la distance d'affichage).
      for (let l = 0; l <= L.length; l++) this.range(a, l).set(l ? L[l - 1] * k : 0, l < L.length ? L[l] * k : a.drawDistance * k, l === L.length ? (a.thin ?? 0) : 0);
    }
  }

  /** Densité et distances (réglage de qualité). Une nouvelle densité refait les lots. */
  setQuality(q: DecorQuality): void {
    if (q.density === this.quality.density && q.distance === this.quality.distance) return;
    const rebuild = q.density !== this.quality.density;
    this.quality = { ...q };
    this.setRanges();
    if (!rebuild) return;
    for (const c of this.cells) this.clear(c);
    for (const f of this.far) {
      if (f.mesh) {
        this.group.remove(f.mesh);
        f.mesh.dispose();
      }
      f.mesh = null;
    }
  }

  private clear(c: Cell): void {
    for (const b of c.batches) {
      for (const m of b.meshes) {
        this.group.remove(m);
        m.dispose();
      }
      b.meshes = [];
    }
    c.built = false;
  }

  /** Distances (m) du point le plus proche et du plus éloigné de la case. */
  private span(c: Cell): [number, number] {
    const p = this.cam;
    const dx = Math.max(c.x0 - p.x, 0, p.x - (c.x0 + CELL)), dz = Math.max(c.z0 - p.z, 0, p.z - (c.z0 + CELL));
    const fx = Math.max(Math.abs(p.x - c.x0), Math.abs(p.x - c.x0 - CELL)), fz = Math.max(Math.abs(p.z - c.z0), Math.abs(p.z - c.z0 - CELL));
    const dy = Math.max(0, c.y0 - p.y, p.y - c.y1), fy = Math.max(Math.abs(p.y - c.y0), Math.abs(p.y - c.y1)) + 15;
    return [Math.hypot(dx, dz, dy), Math.hypot(fx, fz, fy)];
  }

  private kept(list: Placement[]): Placement[] {
    return list.filter((p) => p.rank <= this.quality.density);
  }

  private build(c: Cell): void {
    for (const b of c.batches) {
      const keep = this.kept(b.list);
      if (!keep.length) continue;
      for (let l = 0; l < b.info.lods.length; l++) {
        const model = this.lib.model(b.info.id, b.variant, l);
        const im = new THREE.InstancedMesh(model.geometry, ranged(model.material, this.range(b.info, l)), keep.length);
        if (l === 0) fill(im, keep);
        else {
          // Mêmes matrices et teintes que le niveau 0 (un seul envoi à la carte graphique).
          im.instanceMatrix = b.meshes[0].instanceMatrix;
          im.instanceColor = b.meshes[0].instanceColor;
        }
        this.finishMesh(im, b.info, l);
        b.meshes.push(im);
      }
    }
    c.built = true;
  }

  private finishMesh(im: THREE.InstancedMesh, a: AssetInfo, lod: number): void {
    im.computeBoundingSphere();
    // Ombres : un seul niveau porte l'ombre (la zone d'ombre suit la voiture, ~60 m), sans doublon.
    // La passe d'ombre ignore la plage de distance et dessine tout le lot : pour les arbres, très
    // nombreux, c'est le niveau 1 (six fois moins de triangles) qui la porte.
    im.castShadow = a.shadows && lod === shadowLod(a);
    im.receiveShadow = a.category !== 'ambiance' || a.id === 'debris';
    im.visible = false;
    im.name = `${a.id}:lod${lod}`;
    // Brume et particules transparentes : dessinées après le reste.
    if (a.id === 'brouillard' || a.id === 'particules') im.renderOrder = 4;
    this.group.add(im);
  }

  private buildFar(f: (typeof this.far)[number]): void {
    const keep = this.kept(f.list);
    const lod = f.info.lods.length;
    if (!keep.length) return;
    const model = this.lib.model(f.info.id, f.variant, lod);
    const im = new THREE.InstancedMesh(model.geometry, ranged(model.material, this.range(f.info, lod)), keep.length);
    fill(im, keep);
    this.finishMesh(im, f.info, lod);
    // Toute la carte : la sphère englobe tout, le tri par distance se fait dans le shader.
    im.frustumCulled = false;
    f.mesh = im;
  }

  /** À chaque image : lots visibles, et quelques cases de plus si besoin. */
  update(camera: THREE.Camera, budgetMs = 2.5): void {
    if (!this.lib.ready) return;
    camera.getWorldPosition(this.cam);
    const k = this.quality.distance;
    const t0 = performance.now();
    let built = 0, near = 0, farN = 0, draws = 0, instances = 0;
    for (const f of this.far) {
      if (!f.mesh && performance.now() - t0 < budgetMs) this.buildFar(f);
      if (f.mesh) {
        f.mesh.visible = true;
        farN++;
        draws++;
        instances += f.mesh.count;
      }
    }
    const todo: [number, Cell][] = [];
    for (const c of this.cells) {
      const [d0, d1] = this.span(c);
      if (!c.built) {
        if (d0 < c.reach * k) todo.push([d0, c]);
        continue;
      }
      built++;
      for (const b of c.batches)
        b.meshes.forEach((m, l) => {
          const r = this.range(b.info, l);
          m.visible = d0 < r.y && d1 >= r.x;
          if (m.visible) {
            near++;
            draws++;
            instances += m.count;
          }
        });
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, c] of todo) {
      if (performance.now() - t0 > budgetMs && built > 0) break;
      this.build(c);
      built++;
    }
    Object.assign(this.stats, { built, nearBatches: near, farBatches: farN, drawCalls: draws, instances });
  }

  /** Construit d'un coup les cases à moins de `radius` m du point (chargement, reflets). */
  prime(at: THREE.Vector3, radius = 160): void {
    if (!this.lib.ready) return;
    this.cam.copy(at);
    for (const c of this.cells) if (!c.built && this.span(c)[0] < Math.min(radius, c.reach * this.quality.distance)) this.build(c);
    for (const f of this.far) if (!f.mesh) this.buildFar(f);
    // Premier passage : les lots proches s'affichent tout de suite.
    const cam = new THREE.Object3D();
    cam.position.copy(at);
    cam.updateMatrixWorld();
    this.update(cam as unknown as THREE.Camera, 0);
  }
}
