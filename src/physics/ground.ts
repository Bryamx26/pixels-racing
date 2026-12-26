/**
 * Monde physique statique : le sol (triangles rangés dans une grille) et les murs
 * (segments verticaux à une face : rails, murs de pneus, murets ; la normale (−ez, ex) du segment
 * a→b regarde la piste). Les roues et la carrosserie
 * l'interrogent des milliers de fois par seconde, d'où la grille.
 */
import type { SurfaceSound } from '../audio/surfaceSound';

/**
 * Surfaces intégrées. Leur numéro est l'indice dans `SURFACES` ; il est enregistré dans les
 * triangles du sol et dans les pistes sauvegardées, il ne doit donc jamais changer.
 * D'autres surfaces s'ajoutent sans toucher au moteur physique avec `registerSurface()`.
 */
export const enum Surface {
  Asphalt = 0,
  Kerb = 1,
  Grass = 2,
  /** Bac à graviers (cailloux épais, la voiture s'y enfonce). */
  Gravel = 3,
  Concrete = 4,
  /** Piste de rallye en terre battue, graviers roulés en surface. */
  Dirt = 5,
  WetAsphalt = 6,
  /** Route de rallye en gravier roulé (moins meuble qu'un bac à graviers). */
  RallyGravel = 7,
  Mud = 8,
  Sand = 9,
  /** Neige tassée. */
  Snow = 10,
  Ice = 11,
  /** Route mixte : asphalte couvert de gravillons et de poussière ramenés par les voitures. */
  DustyAsphalt = 12,
}

/** Numéro de surface : un `Surface` intégré ou un numéro rendu par `registerSurface()`. */
export type SurfaceId = number;

/**
 * Ce que le volant reçoit d'une surface (interface partagée avec le retour de force).
 * Les vraies vibrations sont physiques : elles viennent du micro-relief (`relief`) qui passe par
 * le pneu, la suspension puis la crémaillère. Ces champs ne règlent que le traitement du signal.
 */
export interface SurfaceFfb {
  /** Gain sur les vibrations physiques ressenties sur cette surface (1 = tel que simulé). */
  detail: number;
  /** Grain artificiel 0..1, coupé par défaut (réglage « Grain des surfaces ») : effet, pas physique. */
  texture: number;
  /** Distance entre deux grains (m). */
  wavelength: number;
}

/** Couche de micro-relief : bruit lissé d'amplitude `amp` (m) et de longueur d'onde `wavelength` (m). */
export interface ReliefLayer {
  wavelength: number;
  amp: number;
}

/** Apparence au rendu : le moteur graphique choisit un matériau de base, puis le teinte. */
export interface SurfaceLook {
  base: 'asphalt' | 'dirt' | 'kerb' | 'grass';
  /** Multiplicateur de couleur (1, 1, 1 = matériau de base). */
  tint?: [number, number, number];
  /** Couleur propre de la matière (rgb 0..1) : remplace celle du matériau de base, dont on garde le grain. */
  color?: [number, number, number];
  /** Eau en surface 0..1 : plus sombre et plus brillant. */
  wet?: number;
  /** Couche blanche (neige, givre) 0..1. */
  snow?: number;
  /** Glace : sol lisse et réfléchissant 0..1. */
  gloss?: number;
  /** Rides de vent (sable) 0..1 : dessin seulement, le relief physique reste celui de `relief`. */
  ripples?: number;
}

/**
 * Ce qu'un pneu arrache, soulève et marque sur une surface. Les quantités sont des gains : c'est le
 * travail réel du pneu (glissement, force, vitesse, voir surfaceFx.ts) qui décide de ce qui sort.
 */
export interface SurfaceFx {
  /** Nature de la trace : gomme déposée, sol creusé, ou neige tassée. */
  mark: 'rubber' | 'soil' | 'snow';
  /** Trace laissée par une roue qui roule sans glisser, 0..1 (0 = sol dur). */
  depth: number;
  /** Couleur (linéaire) de la matière soulevée, et de celle retournée au fond de la trace. */
  color: [number, number, number];
  track: [number, number, number];
  /** Gomme déposée et fumée (sols durs), poussière ou poudreuse, mottes et cailloux, eau pulvérisée. */
  smoke: number;
  dust: number;
  debris: number;
  spray: number;
}

export interface SurfaceInfo {
  name: string;
  /** Adhérence longitudinale relative (accélération ; 1 = asphalte sec). */
  grip: number;
  /** Adhérence latérale relative (virage). Par défaut = grip. */
  lateral?: number;
  /** Multiplicateur de l'adhérence longitudinale au freinage (bourrelet devant un pneu bloqué). Par défaut 1. */
  brake?: number;
  /** Résistance au roulement (coefficient, × charge). */
  rolling: number;
  /** Secousses 0..1 (vibreurs, herbe), pour le son et le volant. */
  rough: number;
  /** Freinage par enfoncement (graviers, boue), N par N de charge × vitesse. */
  drag: number;
  /** Élargissement du pic d'adhérence : sur sol meuble, le pneu glisse progressivement. */
  peakScale: number;
  /** Part de l'avantage des pneus terre conservée ici (1 = sol meuble, 0 = aucun). Par défaut 0. */
  loose?: number;
  /** Film d'eau : part d'adhérence perdue à 50 m/s (aquaplanage progressif, ∝ v²). Par défaut 0. */
  water?: number;
  /** Raideur du sol (1 = rigide) : un sol mou se tasse sous le pneu, en série avec lui. Par défaut 1. */
  stiffness?: number;
  /** Enfoncement du pneu dans le sol (m) : la voiture roule plus bas. Par défaut 0. */
  sink?: number;
  /** Micro-relief (bosses, ornières, cailloux) : ce que les pneus, la suspension et le volant ressentent. */
  relief?: ReliefLayer[] | ((x: number, z: number) => number);
  /** Retour de force (voir SurfaceFfb). Sans ce champ, le volant déduit des valeurs de `rough`. */
  ffb?: SurfaceFfb;
  look?: SurfaceLook;
  /** Traces et particules (voir SurfaceFx). Sans ce champ, elles sont déduites de `loose` et `look`. */
  fx?: SurfaceFx;
  /** Sons sous le pneu (voir audio/surfaceSound.ts). Sans ce champ, ils sont déduits de la surface. */
  sound?: SurfaceSound;
}

/** Bruit de valeur lissé, −1..1, longueur d'onde ≈ 2 unités (identique à relief.ts, sans import circulaire). */
function hash2(i: number, j: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise2(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w) * 2 - 1;
}

/** Usure de la route (0 = lisse, 1 = dégradée). Le rendu s'en sert aussi pour les fissures. */
export function roadWear(x: number, z: number): number {
  const v = noise2(x * 0.011 + 3.7, z * 0.011 - 1.3) * 0.7 + noise2(x * 0.034, z * 0.034) * 0.3;
  const t = Math.max(0, Math.min(1, (v + 0.05) / 0.4));
  return t * t * (3 - 2 * t);
}

/** Enrobé : ondulations douces, plus des nids-de-poule là où la route est usée. */
export function asphaltRelief(x: number, z: number): number {
  const w = roadWear(x, z);
  return noise2(x * 0.13, z * 0.13) * 0.007 + noise2(x * 0.7, z * 0.7) * (0.0008 + 0.0042 * w) + noise2(x * 2.4, z * 2.4) * (0.0004 + 0.0026 * w);
}

/** Longueur d'onde (m) d'une fréquence de bruit : noise2(x · f) a une période d'environ 2 / f. */
const wl = (f: number) => 2 / f;
const ffb = (detail: number, texture: number, wavelength: number): SurfaceFfb => ({ detail, texture, wavelength });

/** Sol dur : la gomme marque et fume. */
const rubberFx = (smoke = 1): SurfaceFx => ({ mark: 'rubber', depth: 0, color: [0.3, 0.26, 0.2], track: [0.012, 0.012, 0.013], smoke, dust: 0, debris: 0, spray: 0 });
/** Sol meuble : couleur de la poussière et du fond de la trace, profondeur, poussière, mottes, eau. */
const soilFx = (color: SurfaceFx['color'], track: SurfaceFx['track'], depth: number, dust: number, debris: number, spray = 0): SurfaceFx => ({ mark: 'soil', depth, color, track, smoke: 0, dust, debris, spray });

/**
 * Table des surfaces. Chiffres de départ : coefficients d'adhérence publiés pour des pneus
 * routiers (asphalte sec ≈ 1, mouillé 0,6–0,75, gravier 0,5–0,65, terre 0,55–0,7, neige tassée
 * 0,25–0,4, glace 0,08–0,15), puis ajustés en piste.
 */
export const SURFACES: SurfaceInfo[] = [
  { name: 'asphalte', grip: 1.0, rolling: 0.012, rough: 0, drag: 0, peakScale: 1, relief: asphaltRelief, ffb: ffb(1, 0, 1), look: { base: 'asphalt' }, fx: rubberFx() },
  { name: 'vibreur', grip: 0.92, rolling: 0.016, rough: 0.55, drag: 0, peakScale: 1.05, relief: (x, z) => 0.006 * (Math.sin(x * 10.5) + Math.sin(z * 10.5)), ffb: ffb(1, 0.25, 0.3), look: { base: 'kerb' }, fx: rubberFx() },
  { name: 'herbe', grip: 0.55, rolling: 0.06, rough: 0.35, drag: 0.004, peakScale: 1.7, loose: 1, stiffness: 0.8, relief: [{ wavelength: wl(0.9), amp: 0.016 }, { wavelength: wl(2.6), amp: 0.007 }], ffb: ffb(1, 0.15, 0.8), look: { base: 'grass' }, fx: soilFx([0.16, 0.12, 0.07], [0.055, 0.05, 0.024], 0.3, 0.12, 0.5) },
  { name: 'graviers', grip: 0.5, rolling: 0.12, rough: 0.6, drag: 0.02, peakScale: 2.1, loose: 1, stiffness: 0.7, sink: 0.02, relief: [{ wavelength: wl(1.4), amp: 0.011 }, { wavelength: wl(4.1), amp: 0.006 }], ffb: ffb(1.1, 0.3, 0.25), look: { base: 'dirt', color: [0.4, 0.38, 0.35] }, fx: soilFx([0.34, 0.31, 0.26], [0.2, 0.185, 0.16], 0.75, 0.55, 1.5) },
  { name: 'béton', grip: 0.95, rolling: 0.012, rough: 0, drag: 0, peakScale: 1, relief: asphaltRelief, ffb: ffb(1, 0, 1), look: { base: 'asphalt', tint: [1.35, 1.33, 1.3] }, fx: rubberFx() },
  {
    name: 'terre', grip: 0.66, rolling: 0.03, rough: 0.28, drag: 0.002, peakScale: 1.7, loose: 1,
    relief: [{ wavelength: wl(0.35), amp: 0.012 }, { wavelength: wl(1.7), amp: 0.006 }, { wavelength: wl(5.3), amp: 0.003 }],
    ffb: ffb(1, 0.12, 0.6), look: { base: 'dirt' }, fx: soilFx([0.36, 0.27, 0.175], [0.066, 0.046, 0.029], 0.62, 1, 1),
  },
  // Eau sur l'enrobé : moins d'adhérence, pic plus étroit et aquaplanage qui croît avec la vitesse.
  { name: 'asphalte mouillé', grip: 0.72, lateral: 0.68, rolling: 0.014, rough: 0, drag: 0.0006, peakScale: 0.95, water: 0.35, relief: asphaltRelief, ffb: ffb(0.9, 0, 1), look: { base: 'asphalt', wet: 0.85 }, fx: { ...rubberFx(0.12), spray: 1 } },
  {
    name: 'gravier', grip: 0.62, lateral: 0.57, brake: 1.05, rolling: 0.025, rough: 0.4, drag: 0.003, peakScale: 1.9, loose: 1, stiffness: 0.9,
    relief: [{ wavelength: wl(0.5), amp: 0.01 }, { wavelength: wl(2.2), amp: 0.006 }, { wavelength: wl(6.5), amp: 0.003 }],
    ffb: ffb(1.15, 0.25, 0.2), look: { base: 'dirt', color: [0.42, 0.39, 0.34] }, fx: soilFx([0.36, 0.33, 0.27], [0.12, 0.107, 0.087], 0.6, 0.8, 1.3),
  },
  {
    name: 'boue', grip: 0.42, lateral: 0.36, brake: 0.9, rolling: 0.06, rough: 0.3, drag: 0.01, peakScale: 2.3, loose: 1, stiffness: 0.45, sink: 0.05,
    relief: [{ wavelength: wl(0.25), amp: 0.025 }, { wavelength: wl(0.9), amp: 0.012 }],
    ffb: ffb(0.8, 0.05, 1.2), look: { base: 'dirt', color: [0.2, 0.14, 0.09], wet: 0.85 }, fx: soilFx([0.075, 0.05, 0.03], [0.034, 0.023, 0.014], 0.9, 0, 1.5, 0.35),
  },
  {
    name: 'sable', grip: 0.55, lateral: 0.47, brake: 1.1, rolling: 0.11, rough: 0.2, drag: 0.016, peakScale: 2.4, loose: 1, stiffness: 0.4, sink: 0.06,
    relief: [{ wavelength: wl(0.2), amp: 0.03 }, { wavelength: wl(1.1), amp: 0.006 }],
    ffb: ffb(0.7, 0.05, 1.5), look: { base: 'dirt', color: [0.66, 0.55, 0.38], ripples: 1 }, fx: soilFx([0.52, 0.42, 0.27], [0.33, 0.25, 0.15], 0.85, 0.9, 0.7),
  },
  {
    name: 'neige', grip: 0.36, lateral: 0.32, brake: 1.12, rolling: 0.035, rough: 0.12, drag: 0.005, peakScale: 2.2, loose: 0.5, stiffness: 0.6, sink: 0.03,
    relief: [{ wavelength: wl(0.4), amp: 0.01 }, { wavelength: wl(1.6), amp: 0.004 }],
    ffb: ffb(0.7, 0.04, 0.8), look: { base: 'dirt', snow: 0.92 }, fx: { mark: 'snow', depth: 0.7, color: [0.86, 0.9, 0.96], track: [0.5, 0.57, 0.67], smoke: 0, dust: 0.9, debris: 0.9, spray: 0 },
  },
  { name: 'glace', grip: 0.12, lateral: 0.11, rolling: 0.008, rough: 0.02, drag: 0, peakScale: 1.2, water: 0.15, relief: [{ wavelength: wl(0.3), amp: 0.004 }], ffb: ffb(0.6, 0, 1), look: { base: 'asphalt', snow: 0.35, gloss: 1, tint: [0.95, 1.02, 1.12] }, fx: { mark: 'snow', depth: 0.06, color: [0.82, 0.88, 0.95], track: [0.66, 0.73, 0.82], smoke: 0, dust: 0.22, debris: 0.15, spray: 0 } },
  { name: 'asphalte gravillonné', grip: 0.8, lateral: 0.74, rolling: 0.014, rough: 0.1, drag: 0.0006, peakScale: 1.25, loose: 0.3, relief: asphaltRelief, ffb: ffb(1.05, 0.08, 0.15), look: { base: 'asphalt', tint: [1.12, 1.06, 0.97] }, fx: { ...rubberFx(0.7), color: [0.34, 0.29, 0.22], dust: 0.45, debris: 0.4 } },
];

/** Ajoute une surface au registre et rend son numéro (à garder stable dans les pistes sauvegardées). */
export function registerSurface(info: SurfaceInfo): SurfaceId {
  if (SURFACES.length >= 255) throw new Error('Trop de surfaces (255 au plus)');
  SURFACES.push(info);
  return SURFACES.length - 1;
}

/** Numéro d'une surface à partir de son numéro ou de son nom (« boue », « neige »…). */
export function surfaceId(ref: SurfaceId | string): SurfaceId {
  if (typeof ref === 'number') {
    if (!SURFACES[ref]) throw new Error(`Surface inconnue : ${ref}`);
    return ref;
  }
  const i = SURFACES.findIndex((s) => s.name === ref);
  if (i < 0) throw new Error(`Surface inconnue : ${ref}`);
  return i;
}

/** Hauteur du micro-relief (m) d'une surface au point (x, z). */
export function surfaceRelief(x: number, z: number, s: SurfaceId): number {
  const r = SURFACES[s]?.relief;
  if (!r) return 0;
  if (typeof r === 'function') return r(x, z);
  let h = 0;
  for (const l of r) {
    const f = 2 / l.wavelength;
    h += noise2(x * f, z * f) * l.amp;
  }
  return h;
}

export interface GroundHit {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  surface: SurfaceId;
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

/** Obstacle rond et plein (rocher, botte de paille, poteau) : cylindre vertical. */
export interface Post {
  x: number;
  z: number;
  r: number;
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
  private postGrid = new Map<number, number[]>();
  readonly walls: Wall[];
  readonly posts: Post[];
  /** Micro-relief ajouté sous les pneus (voir relief.ts) ; null = sol parfaitement lisse. */
  relief: ((x: number, z: number, s: SurfaceId) => number) | null = null;
  /** Sol plat de secours (sous la carte), pour ne jamais tomber dans le vide. */
  floorY = -50;

  /**
   * @param positions sommets des triangles, 9 nombres par triangle (x,y,z ×3)
   * @param surfaces surface de chaque triangle
   */
  constructor(positions: ArrayLike<number>, surfaces: ArrayLike<number>, walls: Wall[] = [], posts: Post[] = []) {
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
    this.posts = posts;
    posts.forEach((p, i) => this.addBox(this.postGrid, p.x - p.r - 4, p.z - p.r - 4, p.x + p.r + 4, p.z + p.r + 4, i));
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
        out.surface = this.surf[t];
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
    const cell = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let best: WallHit | null = null;
    // Obstacles ronds : la normale part de leur axe.
    for (const i of this.postGrid.get(cell) ?? []) {
      const p = this.posts[i];
      if (y < p.y0 - r || y > p.y1 + r) continue;
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      const depth = p.r + r - d;
      if (depth <= 0 || (best && depth <= best.depth)) continue;
      best = d > 1e-6 ? { depth, nx: dx / d, nz: dz / d } : { depth, nx: 1, nz: 0 };
    }
    const list = this.wallGrid.get(cell);
    if (!list) return best;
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
export function flatGround(size = 2000, surface: SurfaceId = Surface.Asphalt, walls: Wall[] = []): Ground {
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
