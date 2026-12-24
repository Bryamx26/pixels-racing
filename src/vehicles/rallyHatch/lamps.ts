/**
 * Optiques de la Rafale R5 : phares avant et feux arrière en relief, posés sur la tôle.
 *
 * Chaque optique est dessinée comme un contour vu de face (z, y), puis plaquée sur la carrosserie
 * grâce à une carte de profondeur de la coque (abscisse de la tôle en chaque point de la face avant
 * ou arrière). Le fond (réflecteur), les éléments internes (projecteurs, barres LED, clignotants,
 * stop, recul) et la glace bombée suivent ainsi exactement la forme du bouclier.
 *
 * Les éléments lumineux utilisent les matériaux émissifs pilotés par SedanLights : ils s'allument
 * vraiment (croisement, route, position, stop, clignotants, recul) et le halo du rendu les reprend.
 */
import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SedanMaterials } from '../sportSedan/materials';

type P2 = [number, number];

/** Abscisse de la tôle vue de face (dir 1) ou de l'arrière (dir −1), sur une grille (z, y). */
export class DepthMap {
  private static readonly STEP = 0.005;
  private readonly nz: number;
  private readonly ny: number;
  private readonly d: Float32Array;

  constructor(
    geo: THREE.BufferGeometry,
    private readonly dir: 1 | -1,
    private readonly zMax = 1.0,
    yMax = 1.5,
  ) {
    const S = DepthMap.STEP;
    this.nz = Math.round((2 * zMax) / S) + 1;
    this.ny = Math.round(yMax / S) + 1;
    this.d = new Float32Array(this.nz * this.ny).fill(NaN);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    const n = idx ? idx.count : p.count;
    const get = (k: number) => (idx ? idx.getX(k) : k);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < n; t += 3) {
      a.fromBufferAttribute(p, get(t));
      b.fromBufferAttribute(p, get(t + 1));
      c.fromBufferAttribute(p, get(t + 2));
      this.raster(a, b, c);
    }
  }

  private raster(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void {
    const S = DepthMap.STEP;
    const gz = (z: number) => (z + this.zMax) / S, gy = (y: number) => y / S;
    const az = gz(a.z), bz = gz(b.z), cz = gz(c.z), ay = gy(a.y), by = gy(b.y), cy = gy(c.y);
    const den = (by - cy) * (az - cz) + (cz - bz) * (ay - cy);
    if (Math.abs(den) < 1e-9) return;
    const i0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), i1 = Math.min(this.nz - 1, Math.floor(Math.max(az, bz, cz)));
    const j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), j1 = Math.min(this.ny - 1, Math.floor(Math.max(ay, by, cy)));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const w0 = ((by - cy) * (i - cz) + (cz - bz) * (j - cy)) / den;
        const w1 = ((cy - ay) * (i - cz) + (az - cz) * (j - cy)) / den;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const x = w0 * a.x + w1 * b.x + w2 * c.x;
        const k = j * this.nz + i, old = this.d[k];
        if (Number.isNaN(old) || x * this.dir > old * this.dir) this.d[k] = x;
      }
  }

  /** Abscisse de la tôle en (z, y) (interpolation bilinéaire). */
  at(z: number, y: number): number {
    const S = DepthMap.STEP;
    const fz = Math.max(0, Math.min(this.nz - 1.001, (z + this.zMax) / S));
    const fy = Math.max(0, Math.min(this.ny - 1.001, y / S));
    const i = Math.floor(fz), j = Math.floor(fy), u = fz - i, v = fy - j;
    const g = (ii: number, jj: number) => this.d[jj * this.nz + ii];
    const q = [g(i, j), g(i + 1, j), g(i, j + 1), g(i + 1, j + 1)];
    const w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    let s = 0, ws = 0;
    q.forEach((x, k) => {
      if (!Number.isNaN(x)) {
        s += x * w[k];
        ws += w[k];
      }
    });
    return ws > 0 ? s / ws : 0;
  }
}

function segDist(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function edgeDist(p: P2, poly: P2[]): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

export function circle(cz: number, cy: number, r: number, n = 20): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cz + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/**
 * Pièce plane (contour en z, y) plaquée sur la tôle, décalée vers l'extérieur de `lift(p)` mètres.
 * `edge` donne, pour une glace bombée, le contour dont la distance fait monter la bosse.
 */
export function onSurface(map: DepthMap, dir: 1 | -1, poly: P2[], lift: (p: P2) => number, mat: THREE.Material, maxEdge = 0.024): THREE.Mesh {
  // Contour dans le sens trigonométrique pour la triangulation.
  const area = poly.reduce((s, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);
  const pts = (area < 0 ? [...poly].reverse() : poly).map(([z, y]) => new THREE.Vector2(z, y));
  let geo: THREE.BufferGeometry = new THREE.ShapeGeometry(new THREE.Shape(pts), 1).toNonIndexed();
  geo = new TessellateModifier(maxEdge, 10).modify(geo);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getX(i), y = pos.getY(i);
    pos.setXYZ(i, map.at(z, y) + dir * lift([z, y]), y, z);
  }
  // Le plan (z, y) vu de l'avant est inversé par rapport à la vue de l'arrière : on remet les
  // faces vers l'extérieur de la voiture.
  if (dir > 0) {
    for (let i = 0; i < pos.count; i += 3) {
      const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, bx, by, bz);
    }
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/** Glace bombée : 4 mm au bord, jusqu'à `bulge` au centre. */
function domeLift(poly: P2[], base: number, bulge: number, ramp = 0.035): (p: P2) => number {
  return (p) => {
    const t = Math.min(1, edgeDist(p, poly) / ramp);
    return base + bulge * t * t * (3 - 2 * t);
  };
}
const flat = (h: number) => () => h;

/** Fusionne les pièces d'un groupe qui partagent un matériau (moins d'appels de dessin). */
function mergeByMaterial(g: THREE.Group): THREE.Group {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const c of g.children as THREE.Mesh[]) {
    const mat = c.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(c.geometry);
  }
  const out = new THREE.Group();
  out.name = g.name;
  for (const [mat, list] of byMat) {
    out.add(new THREE.Mesh(mergeGeometries(list), mat));
    for (const geo of list) geo.dispose();
  }
  return out;
}

/** Matériaux propres aux optiques (le reste vient de SedanMaterials). */
export interface LampMaterials {
  reflector: THREE.MeshStandardMaterial;
  headLens: THREE.MeshPhysicalMaterial;
  tailGlass: THREE.MeshPhysicalMaterial;
  bezel: THREE.MeshStandardMaterial;
}
export function lampMaterials(): LampMaterials {
  return {
    // Réflecteur chromé (fond de l'optique avant).
    reflector: new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.18, metalness: 1 }),
    // Glace de phare : polycarbonate clair.
    headLens: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transmission: 0, transparent: true, opacity: 0.16, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
    // Glace de feu arrière : rouge fumé.
    tailGlass: new THREE.MeshPhysicalMaterial({ color: 0x2a0306, roughness: 0.05, transparent: true, opacity: 0.5, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
    // Masque noir brillant autour des éléments.
    bezel: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.25, metalness: 0.4 }),
  };
}

// ---------- Contours relevés sur la planche (optique droite, z > 0) ----------

/** Phare avant droit, vu de face : arête haute presque droite, pointe intérieure vers la calandre. */
export const HEAD: P2[] = [
  [0.8, 0.692], [0.66, 0.704], [0.52, 0.686], [0.42, 0.648], [0.405, 0.6], [0.43, 0.566], [0.56, 0.54], [0.7, 0.522], [0.79, 0.53], [0.83, 0.58],
];
/** Feu arrière droit, vu de l'arrière : pentagone pointé vers le bas, côté extérieur. */
export const TAIL: P2[] = [
  [0.52, 0.965], [0.73, 0.968], [0.775, 0.9], [0.76, 0.8], [0.7, 0.755], [0.56, 0.76], [0.495, 0.86],
];

const mirror = (poly: P2[], s: number): P2[] => (s > 0 ? poly : poly.map(([z, y]) => [-z, y] as P2).reverse());

/** Phares avant (deux côtés) : réflecteur, deux projecteurs, signature LED, clignotant, glace. */
export function buildHeadlights(map: DepthMap, m: SedanMaterials, lm: LampMaterials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Headlights';
  for (const s of [-1, 1]) {
    const S = (p: P2[]) => mirror(p, s);
    // Fond chromé et masque noir intérieur.
    g.add(onSurface(map, 1, S(HEAD), flat(0.002), lm.bezel));
    g.add(onSurface(map, 1, S([[0.78, 0.678], [0.6, 0.684], [0.47, 0.652], [0.45, 0.6], [0.6, 0.575], [0.79, 0.56]]), flat(0.004), lm.reflector));
    // Projecteurs : croisement (intérieur) et route (extérieur). Cuvelage chromé, lentille émissive.
    for (const [cz, beam] of [[0.53, m.headBeam], [0.69, m.headBeam]] as const) {
      g.add(onSurface(map, 1, S(circle(cz, 0.62, 0.042)), flat(0.008), m.chromeDark));
      g.add(onSurface(map, 1, S(circle(cz, 0.62, 0.03)), domeLift(circle(cz, 0.62, 0.03), 0.012, 0.012, 0.025), beam, 0.012));
    }
    // Signature LED (feux de jour) : arc sous les projecteurs, remontant à l'extérieur.
    g.add(onSurface(map, 1, S([[0.44, 0.576], [0.58, 0.556], [0.72, 0.542], [0.8, 0.552], [0.82, 0.584], [0.805, 0.588], [0.785, 0.565], [0.72, 0.56], [0.58, 0.572], [0.45, 0.592]]), flat(0.01), m.headLed));
    // Clignotant : bande ambre le long de l'arête extérieure.
    g.add(onSurface(map, 1, S([[0.775, 0.688], [0.81, 0.684], [0.835, 0.62], [0.82, 0.612], [0.795, 0.66]]), flat(0.009), s < 0 ? m.turnL : m.turnR));
    // Glace bombée.
    g.add(onSurface(map, 1, S(HEAD), domeLift(S(HEAD), 0.004, 0.026), lm.headLens, 0.016));
  }
  return mergeByMaterial(g);
}

/** Feux arrière : fond rouge fumé, barres LED en L (position), stop, clignotant, recul, glace. */
export function buildTaillights(map: DepthMap, m: SedanMaterials, lm: LampMaterials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Taillights';
  for (const s of [-1, 1]) {
    const S = (p: P2[]) => mirror(p, s);
    g.add(onSurface(map, -1, S(TAIL), flat(0.002), m.tailLens));
    // Barre haute et barre extérieure (position, toujours visibles la nuit).
    g.add(onSurface(map, -1, S([[0.54, 0.935], [0.72, 0.938], [0.745, 0.9], [0.722, 0.9], [0.705, 0.918], [0.55, 0.916]]), flat(0.006), m.tail));
    g.add(onSurface(map, -1, S([[0.722, 0.9], [0.745, 0.9], [0.738, 0.82], [0.717, 0.83]]), flat(0.006), m.tail));
    // Stop : bloc intérieur sous la barre.
    g.add(onSurface(map, -1, S([[0.56, 0.895], [0.69, 0.895], [0.69, 0.855], [0.56, 0.855]]), flat(0.006), m.brake));
    // Clignotant ambre et recul blanc, en bas.
    g.add(onSurface(map, -1, S([[0.6, 0.835], [0.7, 0.835], [0.69, 0.81], [0.6, 0.81]]), flat(0.006), s < 0 ? m.turnL : m.turnR));
    g.add(onSurface(map, -1, S([[0.57, 0.835], [0.595, 0.835], [0.595, 0.79], [0.57, 0.79]]), flat(0.006), m.reverse));
    g.add(onSurface(map, -1, S(TAIL), domeLift(S(TAIL), 0.004, 0.018), lm.tailGlass, 0.016));
  }
  return mergeByMaterial(g);
}
