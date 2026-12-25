/**
 * Traces de pneus persistantes : un seul maillage, donc un seul appel de dessin. Ses morceaux
 * forment un anneau de taille fixe : une nouvelle trace reprend la place de la plus ancienne, que
 * le shader a déjà effacée. Seuls les morceaux modifiés sont renvoyés à la carte graphique.
 */
import * as THREE from 'three';
import { tyreMarkMaterial } from './groundMaterial';
import type { GroundTextures } from './textures';

/** Position des bords du ruban, en demi-largeurs de pneu : au-delà de 1, c'est le bourrelet. */
const RIM = 1.7;
/** Longueur maximale d'un morceau (m) : le ruban suit les bosses et les virages du sol. */
const SEG = 0.6;
/** Le ruban est posé un peu au-dessus du sol (m), en plus du décalage de profondeur. */
const LIFT = 0.006;
/** Longueur de l'empreinte du pneu (m) : largeur d'une trace faite en travers. */
const PATCH = 0.16;

/** Où et comment une roue marque le sol, à un instant. */
export interface MarkPoint {
  x: number;
  y: number;
  z: number;
  /** Normale du sol. */
  nx: number;
  ny: number;
  nz: number;
  /** Déplacement du contact (horizontal, unitaire) et axe de roulement de la roue. */
  dx: number;
  dz: number;
  fx: number;
  fz: number;
  /** Intensité 0..1 (0 = pas de trace), glisse, bourrelet. */
  mark: number;
  smear: number;
  heap: number;
  /** Couleur du fond (linéaire) et nature : 0 gomme, 0,5 terre, 1 neige. */
  color: readonly [number, number, number];
  kind: number;
}

interface Node {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** Demi-largeur du ruban vers la droite de la trace (m, 3D). */
  ax: number;
  ay: number;
  az: number;
  s: number;
  mark: number;
  smear: number;
  heap: number;
  color: readonly [number, number, number];
  kind: number;
}

const node = (): Node => ({ x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, ax: 0, ay: 0, az: 1, s: 0, mark: 0, smear: 0, heap: 0, color: [0, 0, 0], kind: 0 });

interface Trail {
  on: boolean;
  /** Numéro du morceau en cours, son début et son bout (sous la roue). */
  seq: number;
  a: Node;
  b: Node;
  dx: number;
  dz: number;
}

export class TyreMarks {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private pos!: THREE.BufferAttribute;
  private nor!: THREE.BufferAttribute;
  private mark!: THREE.BufferAttribute;
  private tone!: THREE.BufferAttribute;
  private info!: THREE.BufferAttribute;
  private head = { value: 0 };
  private cap = { value: 1 };
  private trails: Trail[];
  /** Morceaux écrits depuis le dernier envoi. */
  private from = Infinity;
  private to = -1;

  constructor(tex: GroundTextures, private capacity: number, private width: number, trails = 4) {
    this.trails = Array.from({ length: trails }, () => ({ on: false, seq: -1, a: node(), b: node(), dx: 1, dz: 0 }));
    this.mesh = new THREE.Mesh(this.geo, tyreMarkMaterial(tex, this.head, this.cap));
    this.mesh.name = 'TracesPneus';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // Au-dessus des lignes peintes, sous l'ombre de contact de la voiture.
    this.mesh.renderOrder = 0.5;
    this.allocate(capacity);
  }

  /** Nombre de morceaux posés depuis le début (tests, mesures). */
  get count(): number {
    return this.head.value;
  }

  /** Change la quantité de traces gardées ; celles déjà posées sont effacées. */
  resize(capacity: number): void {
    if (capacity !== this.capacity) this.allocate(capacity);
  }

  private allocate(capacity: number): void {
    this.capacity = this.cap.value = capacity;
    this.head.value = 0;
    this.from = Infinity;
    this.to = -1;
    for (const t of this.trails) t.on = false;
    this.geo.dispose();
    const n = capacity * 4;
    const attr = (a: THREE.TypedArray, size: number, norm = false) => new THREE.BufferAttribute(a, size, norm).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', (this.pos = attr(new Float32Array(n * 3), 3)));
    this.geo.setAttribute('normal', (this.nor = attr(new Int8Array(n * 4), 4, true)));
    this.geo.setAttribute('aMark', (this.mark = attr(new Float32Array(n * 4), 4)));
    this.geo.setAttribute('aTone', (this.tone = attr(new Uint8Array(n * 4), 4, true)));
    this.geo.setAttribute('aInfo', (this.info = attr(new Float32Array(n * 4), 4)));
    const idx = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setDrawRange(0, 0);
  }

  /** Coupe la trace d'une roue (en l'air, voiture replacée). */
  lift(i: number): void {
    this.trails[i].on = false;
  }

  /** Prolonge la trace de la roue `i` jusqu'au point `p`. */
  add(i: number, p: MarkPoint): void {
    const t = this.trails[i];
    if (p.mark < 0.015 && (!t.on || t.b.mark < 0.015)) {
      t.on = false;
      return;
    }
    if (t.on) {
      const jump = Math.hypot(p.x - t.b.x, p.z - t.b.z);
      // Téléportation, changement de matière ou demi-tour : on repart d'une trace neuve.
      if (jump > 4 || p.kind !== t.b.kind || p.dx * t.dx + p.dz * t.dz < -0.2) t.on = false;
    }
    if (!t.on) {
      this.fill(t.b, p, (this.head.value * 0.37) % 40);
      // La trace naît progressivement ; après une coupure en pleine glisse, elle reprend net.
      t.b.mark = 0;
      this.next(t);
      t.on = true;
      return;
    }
    const d = Math.hypot(p.x - t.a.x, p.y - t.a.y, p.z - t.a.z);
    if (d < 0.004) {
      // Roue qui patine sur place : la marque sous elle s'intensifie.
      t.a.mark = Math.max(t.a.mark, p.mark);
      return;
    }
    const turn = Math.abs(t.dx * p.dz - t.dz * p.dx);
    this.fill(t.b, p, t.a.s + d);
    this.write(t);
    // Nouveau morceau quand il est assez long, que la trace tourne ou que son aspect change.
    if (d > SEG || (d > 0.05 && (turn * d > 0.012 || Math.abs(p.mark - t.a.mark) > 0.12 || Math.abs(p.smear - t.a.smear) > 0.25))) this.next(t);
    else return;
    t.dx = p.dx;
    t.dz = p.dz;
  }

  /** Le bout du morceau devient le début du suivant. */
  private next(t: Trail): void {
    const a = t.a;
    t.a = t.b;
    t.b = a;
    t.dx = t.a.az;
    t.dz = -t.a.ax;
    const l = Math.hypot(t.dx, t.dz) || 1;
    t.dx /= l;
    t.dz /= l;
    Object.assign(t.b, t.a);
    t.seq = this.head.value++;
    this.write(t);
  }

  private fill(n: Node, p: MarkPoint, s: number): void {
    n.x = p.x + p.nx * LIFT;
    n.y = p.y + p.ny * LIFT;
    n.z = p.z + p.nz * LIFT;
    n.nx = p.nx;
    n.ny = p.ny;
    n.nz = p.nz;
    // Droite de la trace, couchée sur le sol. Un pneu en travers balaie son empreinte, pas sa largeur.
    const along = Math.abs(p.dx * p.fx + p.dz * p.fz), side = Math.sqrt(Math.max(0, 1 - along * along));
    const half = ((this.width * along + PATCH * side) / 2) * RIM;
    const ax = -p.dz * p.ny, ay = p.dz * p.nx - p.dx * p.nz, az = p.dx * p.ny;
    const l = half / (Math.hypot(ax, ay, az) || 1);
    n.ax = ax * l;
    n.ay = ay * l;
    n.az = az * l;
    n.s = s;
    n.mark = p.mark;
    n.smear = p.smear;
    n.heap = p.heap;
    n.color = p.color;
    n.kind = p.kind;
  }

  private write(t: Trail): void {
    const slot = t.seq % this.capacity;
    this.corner(slot * 4, t.a, -1, t.seq);
    this.corner(slot * 4 + 1, t.a, 1, t.seq);
    this.corner(slot * 4 + 2, t.b, -1, t.seq);
    this.corner(slot * 4 + 3, t.b, 1, t.seq);
    this.from = Math.min(this.from, t.seq);
    this.to = Math.max(this.to, t.seq);
  }

  private corner(v: number, n: Node, side: number, seq: number): void {
    this.pos.setXYZ(v, n.x + n.ax * side, n.y + n.ay * side, n.z + n.az * side);
    const N = this.nor.array, T = this.tone.array, M = this.mark.array, I = this.info.array, o = v * 4;
    N[o] = n.nx * 127;
    N[o + 1] = n.ny * 127;
    N[o + 2] = n.nz * 127;
    M[o] = side * RIM;
    M[o + 1] = n.s;
    M[o + 2] = n.mark;
    M[o + 3] = n.smear;
    T[o] = Math.min(255, n.color[0] * 255);
    T[o + 1] = Math.min(255, n.color[1] * 255);
    T[o + 2] = Math.min(255, n.color[2] * 255);
    T[o + 3] = n.kind * 255;
    I[o] = n.ax;
    I[o + 1] = n.az;
    I[o + 2] = seq;
    I[o + 3] = n.heap;
  }

  /** Envoie à la carte graphique ce qui a changé (une fois par image). */
  flush(): void {
    if (this.to < 0) return;
    const c = this.capacity;
    const lo = Math.max(this.from, this.to - c + 1);
    const a = lo % c, n = this.to - lo + 1;
    for (const at of [this.pos, this.nor, this.mark, this.tone, this.info]) {
      const k = at.itemSize * 4;
      const first = Math.min(n, c - a);
      at.addUpdateRange(a * k, first * k);
      if (n > first) at.addUpdateRange(0, (n - first) * k);
      at.needsUpdate = true;
    }
    this.geo.setDrawRange(0, Math.min(this.head.value, c) * 6);
    this.from = Infinity;
    this.to = -1;
  }

  /** Efface tout. */
  clear(): void {
    this.allocate(this.capacity);
  }
}
