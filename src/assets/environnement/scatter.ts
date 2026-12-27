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
 *
 * Tri côté processeur (pack) : le shader écarte une instance hors de sa plage, mais la carte
 * graphique passe quand même sur chacun de ses sommets ; en jeu, 80 % des triangles envoyés
 * l'étaient pour rien. Chaque lot ne garde donc dans son tampon que les instances proches de sa
 * plage (marge PACK_MARGIN, assez pour la prise de vue des reflets au-dessus de la voiture) et,
 * s'il porte l'ombre, celles qui peuvent tomber dans la zone d'ombre du soleil. Le tri est refait
 * quand la caméra a bougé de PACK_STEP ; un lot vide n'est pas dessiné du tout. L'image ne change
 * pas : le shader fait toujours le tri exact.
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
  /** Matrices et teintes de toutes les instances gardées, partagées par les niveaux. */
  src: Source | null;
}

/** Toutes les instances d'un lot ; le tampon du maillage n'en garde que la part utile. */
interface Source {
  matrix: Float32Array;
  color: Float32Array;
  /** Rayon de l'objet (sphère de la géométrie × échelle de l'instance), pour la zone d'ombre. */
  radius: Float32Array;
  n: number;
}

/** Zone où une ombre du soleil peut tomber : cylindre autour de l'axe de la caméra d'ombre. */
export interface ShadowVolume {
  /** Position de la lumière et direction vers la scène (unitaire). */
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** Rayon du cylindre (m) et portée le long de l'axe (m). */
  radius: number;
  far: number;
}

/** Marge du tri (m) et distance de caméra qui le fait refaire (m), pour un lot qui commence à 0 m. */
const PACK_MARGIN = 14, PACK_STEP = 4;

interface Cell {
  x0: number;
  z0: number;
  y0: number;
  y1: number;
  /** Plus grande distance où un niveau proche peut servir (m, à l'échelle 1 du réglage). */
  reach: number;
  batches: Batch[];
  built: boolean;
  /** Un de ses lots a pu être affiché à la dernière image. */
  shown: boolean;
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

/** Remplit le lot avec toutes ses instances et en garde une copie (la source des tris). */
function source(im: THREE.InstancedMesh, list: Placement[]): Source {
  fill(im, list);
  const g = im.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const r0 = g.boundingSphere!.radius + g.boundingSphere!.center.length();
  return {
    matrix: (im.instanceMatrix.array as Float32Array).slice(),
    color: (im.instanceColor!.array as Float32Array).slice(),
    radius: Float32Array.from(list, (p) => r0 * p.scale),
    n: list.length,
  };
}

/** Un autre niveau du même lot : mêmes instances, tampon à lui (il est trié pour sa plage). */
function load(im: THREE.InstancedMesh, src: Source): void {
  (im.instanceMatrix.array as Float32Array).set(src.matrix);
  im.instanceColor = new THREE.InstancedBufferAttribute(src.color.slice(), 3);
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
  private far: { info: AssetInfo; variant: number; list: Placement[]; mesh: THREE.InstancedMesh | null; src: Source | null }[] = [];
  /** Lots triés : leur source, et où la caméra était au dernier tri (NaN = à refaire). */
  private packed = new Map<THREE.InstancedMesh, { src: Source; range: THREE.Vector3; at: THREE.Vector3 }>();
  private shadow: ShadowVolume | null = null;
  private shadowDir = new THREE.Vector3();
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
        if (!b) batches.set(key, (b = { info: info(p.id), variant: p.variant, list: [], meshes: [], src: null }));
        b.list.push(p);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
        reach = Math.max(reach, b.info.lods[b.info.lods.length - 1] ?? b.info.drawDistance);
      }
      this.cells.push({ x0: i * CELL, z0: j * CELL, y0, y1, reach, batches: [...batches.values()], built: false, shown: false });
    }
    for (const list of byAsset.values()) this.far.push({ info: info(list[0].id), variant: list[0].variant, list, mesh: null, src: null });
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
    this.repack();
    if (!rebuild) return;
    for (const c of this.cells) this.clear(c);
    for (const f of this.far) {
      if (f.mesh) {
        this.group.remove(f.mesh);
        f.mesh.dispose();
        this.packed.delete(f.mesh);
      }
      f.mesh = null;
      f.src = null;
    }
  }

  private clear(c: Cell): void {
    for (const b of c.batches) {
      for (const m of b.meshes) {
        this.group.remove(m);
        m.dispose();
        this.packed.delete(m);
      }
      b.meshes = [];
      b.src = null;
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
        // Toutes les instances d'abord (sphère englobante du lot entier), puis le tri à la volée.
        if (l === 0) b.src = source(im, keep);
        else load(im, b.src!);
        this.finishMesh(im, b.info, l);
        this.track(im, b.src!, this.range(b.info, l));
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
    f.src = source(im, keep);
    this.finishMesh(im, f.info, lod);
    // Toute la carte : la sphère englobe tout, le tri par distance se fait ici et dans le shader.
    im.frustumCulled = false;
    this.track(im, f.src, this.range(f.info, lod));
    f.mesh = im;
  }

  private track(im: THREE.InstancedMesh, src: Source, range: THREE.Vector3): void {
    this.packed.set(im, { src, range, at: new THREE.Vector3(NaN, NaN, NaN) });
  }

  /** Les tris sont à refaire (plages, densité ou soleil changés). */
  private repack(): void {
    for (const p of this.packed.values()) p.at.set(NaN, NaN, NaN);
  }

  /**
   * Garde dans le tampon du lot les instances utiles depuis la caméra : celles qui peuvent tomber
   * dans la plage du lot, et, s'il porte l'ombre, celles qui peuvent ombrer la zone du soleil.
   * Renvoie le nombre gardé ; refait seulement si la caméra a assez bougé.
   */
  private pack(im: THREE.InstancedMesh): number {
    const p = this.packed.get(im);
    if (!p) return im.count;
    const cam = this.cam, { src, range } = p;
    // Lots lointains : plage large, tri refait moins souvent, avec une marge plus large d'autant.
    const step = PACK_STEP + range.x * 0.04, margin = PACK_MARGIN + range.x * 0.08;
    if (p.at.distanceToSquared(cam) < step * step) return im.count;
    p.at.copy(cam);
    const sh = im.castShadow ? this.shadow : null;
    const lo = Math.max(0, range.x - margin), hi = range.y + margin;
    const lo2 = lo * lo, hi2 = hi * hi;
    const M = src.matrix, C = src.color, R = src.radius;
    const dm = im.instanceMatrix.array as Float32Array, dc = im.instanceColor!.array as Float32Array;
    let k = 0;
    for (let i = 0; i < src.n; i++) {
      const x = M[i * 16 + 12], y = M[i * 16 + 13], z = M[i * 16 + 14];
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z, d2 = dx * dx + dy * dy + dz * dz;
      // Sans zone d'ombre connue, un lot qui porte l'ombre garde tout (comme avant le tri).
      let keep = (d2 >= lo2 && d2 < hi2) || (im.castShadow && !sh);
      if (!keep && sh) {
        // Distance à l'axe de la lumière (cylindre de la caméra d'ombre, élargi de la marge).
        const ox = x - sh.origin.x, oy = y - sh.origin.y, oz = z - sh.origin.z;
        const t = ox * sh.dir.x + oy * sh.dir.y + oz * sh.dir.z, r = R[i] + PACK_MARGIN;
        const ax = ox - sh.dir.x * t, ay = oy - sh.dir.y * t, az = oz - sh.dir.z * t;
        keep = t > -r && t < sh.far + r && ax * ax + ay * ay + az * az < (sh.radius + r) ** 2;
      }
      if (!keep) continue;
      if (k !== i) {
        dm.set(M.subarray(i * 16, i * 16 + 16), k * 16);
        dc.set(C.subarray(i * 3, i * 3 + 3), k * 3);
      }
      k++;
    }
    im.count = k;
    if (k) {
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, k * 16);
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.clearUpdateRanges();
      im.instanceColor!.addUpdateRange(0, k * 3);
      im.instanceColor!.needsUpdate = true;
    }
    return k;
  }

  /** À chaque image : lots visibles, et quelques cases de plus si besoin. */
  update(camera: THREE.Camera, budgetMs = 2.5, shadow: ShadowVolume | null = null): void {
    if (!this.lib.ready) return;
    camera.getWorldPosition(this.cam);
    // Zone d'ombre : un autre soleil (heure changée) refait tous les tris.
    if (shadow && this.shadowDir.dot(shadow.dir) < 0.99999) {
      this.shadowDir.copy(shadow.dir);
      this.repack();
    }
    this.shadow = shadow;
    const k = this.quality.distance;
    // Le budget ne compte que les constructions (les tris ont leur propre coût, petit et régulier).
    let spent = 0;
    const timed = (f: () => void) => {
      const t = performance.now();
      f();
      spent += performance.now() - t;
    };
    let built = 0, near = 0, farN = 0, draws = 0, instances = 0;
    for (const f of this.far) {
      if (!f.mesh && spent < budgetMs) timed(() => this.buildFar(f));
      if (f.mesh) {
        f.mesh.visible = this.pack(f.mesh) > 0;
        if (!f.mesh.visible) continue;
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
      // Case au-delà de tous ses niveaux proches : rien à voir, on ne la repasse pas en détail.
      if (d0 >= c.reach * k + PACK_MARGIN) {
        if (c.shown) {
          for (const b of c.batches) for (const m of b.meshes) m.visible = false;
          c.shown = false;
        }
        continue;
      }
      c.shown = true;
      for (const b of c.batches)
        b.meshes.forEach((m, l) => {
          const r = this.range(b.info, l);
          // Case dans la plage (avec la marge des reflets), puis au moins une instance utile.
          m.visible = d0 < r.y + PACK_MARGIN && d1 >= r.x - PACK_MARGIN && this.pack(m) > 0;
          if (m.visible) {
            near++;
            draws++;
            instances += m.count;
          }
        });
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, c] of todo) {
      if (spent > budgetMs && built > 0) break;
      timed(() => this.build(c));
      built++;
    }
    Object.assign(this.stats, { built, nearBatches: near, farBatches: farN, drawCalls: draws, instances });
  }

  /**
   * Préparation au chargement : un exemplaire de chaque modèle (asset, variante, niveau), posé au
   * point donné. Dessiné une fois avec la scène, il fait compiler tous les shaders du décor (image
   * et ombre) avant la course, au lieu d'un arrêt d'image la première fois qu'un objet paraît.
   * Fabrique aussi d'avance modèles et textures. À retirer de la scène après ce dessin (dispose).
   */
  warm(at: THREE.Vector3): { group: THREE.Group; dispose: () => void } {
    const group = new THREE.Group();
    group.name = 'Prechauffage';
    if (!this.lib.ready) return { group, dispose: () => {} };
    const seen = new Set<string>();
    const pose = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z);
    for (const p of this.placements) {
      const a = info(p.id), key = `${p.id}:${p.variant}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (let l = 0; l <= a.lods.length; l++) {
        const model = this.lib.model(a.id, p.variant, l);
        const im = new THREE.InstancedMesh(model.geometry, ranged(model.material, this.range(a, l)), 1);
        im.setMatrixAt(0, pose);
        im.setColorAt(0, col.setRGB(1, 1, 1));
        im.castShadow = a.shadows && l === shadowLod(a);
        im.receiveShadow = a.category !== 'ambiance' || a.id === 'debris';
        if (a.id === 'brouillard' || a.id === 'particules') im.renderOrder = 4;
        im.frustumCulled = false;
        group.add(im);
      }
    }
    return {
      group,
      dispose: () => {
        group.removeFromParent();
        for (const m of group.children as THREE.InstancedMesh[]) m.dispose();
      },
    };
  }

  /**
   * Construit, hors course (menus, garage), les cases pas encore prêtes, de la plus proche du
   * point à la plus lointaine, pendant `budgetMs` au plus. Renvoie le nombre de cases restantes.
   */
  prepare(at: THREE.Vector3, budgetMs: number): number {
    if (!this.lib.ready) return this.cells.length;
    const t0 = performance.now();
    for (const f of this.far) {
      if (!f.mesh) this.buildFar(f);
      if (performance.now() - t0 > budgetMs) return -1;
    }
    let left = 0;
    const dist = (c: Cell) => Math.hypot(c.x0 + CELL / 2 - at.x, c.z0 + CELL / 2 - at.z);
    const todo = this.cells.filter((c) => !c.built).sort((a, b) => dist(a) - dist(b));
    for (const c of todo) {
      if (performance.now() - t0 > budgetMs) {
        left++;
        continue;
      }
      this.build(c);
    }
    return left;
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
