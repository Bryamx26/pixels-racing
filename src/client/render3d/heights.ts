import { WALL_DIST } from '../../shared/constants';
import { mulberry32 } from '../../shared/math';
import { nearestSample, wrapIdx, type Track } from '../../shared/track/track';
import { zAt } from '../render/iso';

/**
 * Relief de la vue 3D. La simulation reste à plat (vue de dessus) : le relief ne sert qu'au
 * dessin. Le terrain est une colline douce tirée d'un bruit ; la route suit ce relief lissé
 * le long de la piste, et le terrain est aplani autour d'elle pour que la chaussée et ses
 * bas-côtés restent au niveau.
 */
export interface Heights {
  /** Hauteur de la chaussée à chaque échantillon (pont compris). */
  road: Float32Array;
  /** Hauteur de la chaussée sans le pont (sert à aplanir le terrain dessous). */
  base: Float32Array;
  /** Hauteur du terrain (aplani autour de la route) en (x, y) du monde. */
  ground(x: number, y: number): number;
  /** Hauteur de la route sous un point proche de la piste (interpolée entre deux échantillons). */
  roadAt(x: number, y: number, idx: number): number;
  /** Échantillon le plus proche et distance à l'axe (grille de recherche rapide). */
  nearest(x: number, y: number): { i: number; d: number };
  /** Niveau de la mer (bord de mer) ou de l'eau ; null sans eau. */
  water: number | null;
}

/** Bruit de valeur lissé, répétable (graine du circuit). */
function valueNoise(seed: number): (x: number, y: number) => number {
  const rnd = mulberry32(seed);
  const N = 256;
  const perm = new Uint16Array(N * 2);
  const vals = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    perm[i] = i;
    vals[i] = rnd() * 2 - 1;
  }
  for (let i = N - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < N; i++) perm[N + i] = perm[i];
  const at = (ix: number, iy: number) => vals[perm[(perm[ix & 255] + iy) & 255]];
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

const smooth = (u: number) => {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
};

/** Ampleur du relief selon le décor. */
function reliefOf(t: Track): { amp: number; scale: number } {
  switch (t.def.theme) {
    case 'snow':
      return { amp: 150, scale: 900 };
    case 'forest':
      return { amp: 95, scale: 800 };
    case 'coast':
      return { amp: 80, scale: 700 };
    case 'city':
      return { amp: 0, scale: 1000 };
    default:
      return { amp: 36, scale: 900 };
  }
}

/** Distance d'un point à un segment. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * u, py - ay - dy * u);
}

/** 1 dans l'eau (rivière, étang), 0 au sec, transition sur les berges. */
export function waterMaskOf(t: Track): (x: number, y: number) => number {
  const river = t.def.river, pond = t.def.pond;
  if (!river && !pond) return () => 0;
  return (x, y) => {
    let m = 0;
    if (river) {
      let d = Infinity;
      const p = river.points;
      for (let k = 0; k + 1 < p.length; k++) d = Math.min(d, segDist(x, y, p[k][0], p[k][1], p[k + 1][0], p[k + 1][1]));
      m = Math.max(m, smooth((river.width / 2 + 20 - d) / 40));
    }
    if (pond) {
      const [cx, cy, rx, ry] = pond;
      const e = Math.hypot((x - cx) / rx, (y - cy) / ry);
      m = Math.max(m, smooth((1.08 - e) / 0.16));
    }
    return m;
  };
}

/** Profil « naturel » du terrain, avant aplanissement autour de la route. */
export function naturalHeight(t: Track): (x: number, y: number) => number {
  const noise = valueNoise(t.def.seed * 7 + 1);
  const { amp, scale } = reliefOf(t);
  const W = t.def.width, H = t.def.height;
  const theme = t.def.theme;
  const waterMask = waterMaskOf(t);
  return (x, y) => {
    let h = amp * (noise(x / scale, y / scale) * 0.75 + noise(x / (scale * 0.37), y / (scale * 0.37)) * 0.25);
    if (theme === 'snow') {
      // Le col monte vers le nord ; montagnes autour.
      h += (H - y) * 0.11;
      const out = Math.max(0, -x, x - W, -y) / 600;
      h += out * out * 260;
    } else if (theme === 'coast') {
      // Collines au nord, falaise puis mer au sud.
      h += Math.max(0, H * 0.72 - y) * 0.09;
      const cliff = smooth((y - (H - 260)) / 260);
      h = h * (1 - cliff) - 70 * cliff;
    } else if (theme === 'forest') {
      const out = Math.max(0, -x, x - W, -y, y - H) / 900;
      h += out * out * 200;
    }
    // Rivière et étang (Centre-Ville) : lit creusé sous le niveau de l'eau.
    const wet = waterMask(x, y);
    if (wet > 0) h = h * (1 - wet) - 22 * wet;
    return h;
  };
}

export function buildHeights(t: Track): Heights {
  const nat = naturalHeight(t);
  const n = t.n;
  // Hauteur brute sous l'axe, puis lissage le long de la piste (pas de bosses brutales).
  let raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = nat(t.xs[i], t.ys[i]);
  const passes = t.def.theme === 'snow' ? 4 : 3;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(n);
    const R = 14;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += raw[wrapIdx(t, i + k)];
      out[i] = s / (2 * R + 1);
    }
    raw = out;
  }
  // Bord de mer : la route reste au-dessus de l'eau.
  const water = t.def.theme === 'coast' ? -40 : t.def.river || t.def.pond ? -6 : null;
  if (water !== null) {
    const min = t.def.theme === 'coast' ? water + 18 : 0;
    for (let i = 0; i < n; i++) raw[i] = Math.max(raw[i], min);
  }
  const base = raw;
  const road = new Float32Array(n);
  for (let i = 0; i < n; i++) road[i] = base[i] + zAt(t, i);

  // Grille de recherche des échantillons proches.
  const CELL = 160;
  const gw = Math.ceil(t.def.width / CELL) + 24, gh = Math.ceil(t.def.height / CELL) + 24;
  const off = 12;
  const grid: number[][] = Array.from({ length: gw * gh }, () => []);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(t.xs[i] / CELL) + off, cy = Math.floor(t.ys[i] / CELL) + off;
    if (cx >= 0 && cy >= 0 && cx < gw && cy < gh) grid[cy * gw + cx].push(i);
  }
  const nearest = (x: number, y: number) => {
    const cx = Math.floor(x / CELL) + off, cy = Math.floor(y / CELL) + off;
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 4 && (best < 0 || r <= 2); r++) {
      for (let yy = cy - r; yy <= cy + r; yy++) {
        for (let xx = cx - r; xx <= cx + r; xx++) {
          if (Math.max(Math.abs(xx - cx), Math.abs(yy - cy)) !== r) continue;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          for (const i of grid[yy * gw + xx]) {
            const d = (t.xs[i] - x) ** 2 + (t.ys[i] - y) ** 2;
            if (d < bd) (bd = d), (best = i);
          }
        }
      }
    }
    if (best < 0) return { i: nearestSample(t, x, y), d: 1e9 };
    return { i: best, d: Math.sqrt(bd) };
  };

  const flat = WALL_DIST + 26;
  const ground = (x: number, y: number) => {
    const h = nat(x, y);
    // Dans l'eau, on garde le lit : la route passe dessus comme un pont.
    if (water !== null && h < water) return h;
    const { i, d } = nearest(x, y);
    if (d > flat + 320) return h;
    const w = smooth((d - flat) / 320);
    return (base[i] - 0.6) * (1 - w) + h * w;
  };

  const roadAt = (x: number, y: number, idx: number) => {
    const i = wrapIdx(t, Math.round(idx));
    // Projection sur la tangente : interpolation avec l'échantillon voisin.
    const along = (x - t.xs[i]) * t.txs[i] + (y - t.ys[i]) * t.tys[i];
    const j = wrapIdx(t, i + (along >= 0 ? 1 : -1));
    const u = Math.min(1, Math.abs(along) / 8);
    return road[i] * (1 - u) + road[j] * u;
  };

  return { road, base, ground, roadAt, nearest, water };
}
