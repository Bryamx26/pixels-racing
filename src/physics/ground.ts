/**
 * Monde physique statique : le sol (triangles rangés dans une grille) et les murs
 * (segments verticaux à une face : rails, murs de pneus, murets ; la normale (−ez, ex) du segment
 * a→b regarde la piste). Les roues et la carrosserie
 * l'interrogent des milliers de fois par seconde, d'où la grille.
 */

export const enum Surface {
  Asphalt = 0,
  Kerb = 1,
  Grass = 2,
  Gravel = 3,
  Concrete = 4,
  /** Piste de rallye en terre battue, graviers roulés en surface. */
  Dirt = 5,
}

export interface SurfaceInfo {
  name: string;
  /** Adhérence relative (1 = asphalte sec). */
  grip: number;
  /** Résistance au roulement (coefficient, × charge). */
  rolling: number;
  /** Secousses (vibreurs, herbe) pour le volant et le son. */
  rough: number;
  /** Freinage par enfoncement (graviers), N par N de charge × vitesse. */
  drag: number;
  /** Élargissement du pic d'adhérence : sur sol meuble, le pneu glisse progressivement. */
  peakScale: number;
}

export const SURFACES: SurfaceInfo[] = [
  { name: 'asphalte', grip: 1.0, rolling: 0.012, rough: 0, drag: 0, peakScale: 1 },
  { name: 'vibreur', grip: 0.92, rolling: 0.016, rough: 0.55, drag: 0, peakScale: 1.05 },
  { name: 'herbe', grip: 0.55, rolling: 0.06, rough: 0.35, drag: 0.004, peakScale: 1.7 },
  { name: 'graviers', grip: 0.5, rolling: 0.12, rough: 0.6, drag: 0.02, peakScale: 2.1 },
  { name: 'béton', grip: 0.95, rolling: 0.012, rough: 0, drag: 0, peakScale: 1 },
  { name: 'terre', grip: 0.66, rolling: 0.03, rough: 0.28, drag: 0.002, peakScale: 1.7 },
];

export interface GroundHit {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  surface: Surface;
}

export interface Wall {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Hauteur du bas et du haut du mur. */
  y0: number;
  y1: number;
}

export interface WallHit {
  /** Pénétration (m) et normale horizontale sortant du mur. */
  depth: number;
  nx: number;
  nz: number;
}

const CELL = 8;

export class Ground {
  private tris: Float64Array;
  private surf: Uint8Array;
  private grid = new Map<number, number[]>();
  private wallGrid = new Map<number, number[]>();
  readonly walls: Wall[];
  /** Micro-relief ajouté sous les pneus (voir relief.ts) ; null = sol parfaitement lisse. */
  relief: ((x: number, z: number, s: Surface) => number) | null = null;
  /** Sol plat de secours (sous la carte), pour ne jamais tomber dans le vide. */
  floorY = -50;

  /**
   * @param positions sommets des triangles, 9 nombres par triangle (x,y,z ×3)
   * @param surfaces surface de chaque triangle
   */
  constructor(positions: ArrayLike<number>, surfaces: ArrayLike<number>, walls: Wall[] = []) {
    this.tris = Float64Array.from(positions);
    this.surf = Uint8Array.from(surfaces);
    const n = this.surf.length;
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const xs = [this.tris[o], this.tris[o + 3], this.tris[o + 6]];
      const zs = [this.tris[o + 2], this.tris[o + 5], this.tris[o + 8]];
      this.addBox(this.grid, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), t);
    }
    this.walls = walls;
    walls.forEach((w, i) => this.addBox(this.wallGrid, Math.min(w.ax, w.bx) - 4, Math.min(w.az, w.bz) - 4, Math.max(w.ax, w.bx) + 4, Math.max(w.az, w.bz) + 4, i));
  }

  private addBox(g: Map<number, number[]>, x0: number, z0: number, x1: number, z1: number, id: number): void {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        let l = g.get(k);
        if (!l) g.set(k, (l = []));
        l.push(id);
      }
  }

  /**
   * Sol sous le point (x, z) : le plus haut triangle situé sous `fromY`
   * (ce qui permet des ponts). Renvoie toujours quelque chose (sol de secours).
   */
  sample(x: number, z: number, fromY = Infinity, out: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0, surface: Surface.Grass }): GroundHit {
    const list = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let found = false;
    if (list) {
      const T = this.tris;
      for (const t of list) {
        const o = t * 9;
        const ax = T[o], ay = T[o + 1], az = T[o + 2];
        const bx = T[o + 3], by = T[o + 4], bz = T[o + 5];
        const cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
        // Coordonnées barycentriques dans le plan xz.
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-12) continue;
        const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
        const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
        const y = l1 * ay + l2 * by + l3 * cy;
        if (y > fromY || (found && y <= out.y)) continue;
        // Normale (orientée vers le haut).
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (ny < 0) (nx = -nx), (ny = -ny), (nz = -nz);
        const l = Math.hypot(nx, ny, nz) || 1;
        found = true;
        out.y = y;
        out.nx = nx / l;
        out.ny = ny / l;
        out.nz = nz / l;
        out.surface = this.surf[t] as Surface;
      }
    }
    if (!found) {
      out.y = this.floorY;
      out.nx = out.nz = 0;
      out.ny = 1;
      out.surface = Surface.Grass;
    }
    return out;
  }

  /** Point (x, y, z) dans un mur ? Renvoie la pénétration la plus forte, rayon `r` compris. */
  wallHit(x: number, y: number, z: number, r: number): WallHit | null {
    const list = this.wallGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    let best: WallHit | null = null;
    for (const i of list) {
      const w = this.walls[i];
      if (y < w.y0 - r || y > w.y1 + r) continue;
      const ex = w.bx - w.ax, ez = w.bz - w.az;
      const len = Math.hypot(ex, ez);
      const t = ((x - w.ax) * ex + (z - w.az) * ez) / (len * len);
      if (t < -0.02 || t > 1.02) continue;
      // Murs à une face : la normale (−ez, ex) regarde la piste. Un mur a 2 m
      // d'épaisseur, ce qui empêche un point rapide de le traverser entre deux pas.
      const nx = -ez / len, nz = ex / len;
      const dist = (x - w.ax) * nx + (z - w.az) * nz;
      const depth = r - dist;
      if (depth <= 0 || dist < -2 || (best && depth <= best.depth)) continue;
      best = { depth, nx, nz };
    }
    return best;
  }
}

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Grand sol plat (tests, garage). */
export function flatGround(size = 2000, surface = Surface.Asphalt, walls: Wall[] = []): Ground {
  const s = size / 2;
  const pos: number[] = [];
  const sf: number[] = [];
  const step = 50;
  for (let x = -s; x < s; x += step)
    for (let z = -s; z < s; z += step) {
      pos.push(x, 0, z, x, 0, z + step, x + step, 0, z);
      pos.push(x + step, 0, z, x, 0, z + step, x + step, 0, z + step);
      sf.push(surface, surface);
    }
  return new Ground(pos, sf, walls);
}
