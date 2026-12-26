/**
 * Textures des assets, fabriquées au premier usage puis gardées (aucune image à télécharger) :
 * écorces, roche, terre, neige, béton, bois, paille, caoutchouc, métal, et deux planches
 * (feuillage, signalétique). Chaque texture de relief a sa carte de normales tirée de la même
 * hauteur : la lumière accroche les vrais creux du dessin.
 *
 * Toutes les fonctions sont mises en cache : un seul exemplaire par session, partagé par tous
 * les objets qui l'utilisent.
 */
import * as THREE from 'three';
import { seeded, tileCells, tileFbm } from '../../../render/noise';

const cache = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

const clamp = (v: number, a = 0, b = 255) => Math.max(a, Math.min(b, v));

function data(rgba: Uint8Array, size: number, srgb: boolean, h = size): THREE.DataTexture {
  const t = new THREE.DataTexture(rgba, size, h);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Carte de normales (espace tangent) depuis une carte de hauteurs tuilable. */
function normalFrom(h: Float32Array, size: number, strength: number, w = size): THREE.DataTexture {
  const out = new Uint8Array(w * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < w; x++) {
      const dx = (h[y * w + ((x + 1) % w)] - h[y * w + ((x + w - 1) % w)]) * strength;
      const dy = (h[((y + 1) % size) * w + x] - h[((y + size - 1) % size) * w + x]) * strength;
      const l = Math.hypot(dx, dy, 1);
      out.set([127.5 - (dx / l) * 127.5, 127.5 - (dy / l) * 127.5, (1 / l) * 255, 255], (y * w + x) * 4);
    }
  return data(out, size, false, size);
}

export interface Pbr {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
}

/** Couleur (fonction de la hauteur et du point) + normales, sur une tuile carrée. */
function pbr(size: number, height: Float32Array, strength: number, color: (k: number, h: number) => [number, number, number]): Pbr {
  const rgba = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    const [r, g, b] = color(k, height[k]);
    rgba.set([clamp(r), clamp(g), clamp(b), 255], k * 4);
  }
  return { map: data(rgba, size, true), normalMap: normalFrom(height, size, strength) };
}

/** Écorce de feuillu : sillons verticaux irréguliers, plaques, lichens gris-vert. */
export const barkTexture = () =>
  once('ecorce', () => {
    const S = 512;
    const a = tileFbm(S, 6, 5, 11, 0.55), b = tileFbm(S, 24, 4, 12, 0.6), lic = tileFbm(S, 5, 4, 13);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        // Sillons : bruit étiré le long du tronc (y), cassé par un second bruit.
        const k = y * S + x;
        const v = a[((y >> 3) % S) * S + x] * 0.65 + b[k] * 0.35;
        h[k] = Math.pow(Math.abs(Math.sin(v * 22 + b[k] * 3)), 0.6);
      }
    return pbr(S, h, 5, (k, v) => {
      const l = 36 + v * 62, m = Math.max(0, lic[k] - 0.58) * 3.2;
      return [l * 1.06 + m * 40, l * 0.95 + m * 52, l * 0.82 + m * 30];
    });
  });

/** Écorce de résineux : plaques rouge-brun, profondes. */
export const pineBarkTexture = () =>
  once('ecorce_pin', () => {
    const S = 512;
    const cells = tileCells(S, 10, 21, tileFbm(S, 4, 3, 22), 1.6);
    const f = tileFbm(S, 30, 3, 23);
    const h = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) h[k] = Math.min(1, (cells.f2[k] - cells.f1[k]) * 3) * 0.8 + f[k] * 0.2;
    return pbr(S, h, 6, (k, v) => {
      const l = 30 + v * 70, t = cells.id[k] * 18;
      return [l * 1.25 + t, l * 0.82 + t * 0.4, l * 0.6];
    });
  });

/** Écorce de bouleau : blanche, lenticelles horizontales sombres, plaques noires au pied. */
export const birchBarkTexture = () =>
  once('ecorce_bouleau', () => {
    const S = 512;
    const a = tileFbm(S, 4, 4, 51, 0.6), b = tileFbm(S, 32, 3, 52, 0.6), c = tileFbm(S, 10, 3, 53);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        // Lenticelles : traits courts horizontaux (bruit étiré en x).
        const len = b[(y % S) * S + ((x >> 3) % S)];
        h[k] = 0.7 + a[k] * 0.2 - (len > 0.72 ? (len - 0.72) * 3 : 0) - (c[k] > 0.7 ? 0.35 : 0);
      }
    return pbr(S, h, 3, (k, v) => {
      const l = Math.max(0, Math.min(1, v));
      const dark = l < 0.5 ? 1 - l * 2 : 0;
      const base = 200 + (a[k] - 0.5) * 40;
      return [base * (1 - dark * 0.85) + 6, base * (1 - dark * 0.86) + 4, base * 0.96 * (1 - dark * 0.86)];
    });
  });

/** Roche (granit et calcaire) : grain, taches, veines. Projection triplanaire. */
export const rockTexture = () =>
  once('roche', () => {
    const S = 512;
    const n = tileFbm(S, 5, 6, 31, 0.55), fine = tileFbm(S, 64, 2, 32), cells = tileCells(S, 9, 33, n, 2.2);
    const h = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) h[k] = n[k] * 0.65 + fine[k] * 0.25 + Math.min(1, (cells.f2[k] - cells.f1[k]) * 8) * 0.1;
    return pbr(S, h, 7, (k, v) => {
      const speck = fine[k] > 0.74 ? 16 : fine[k] < 0.24 ? -12 : 0;
      const crack = cells.f2[k] - cells.f1[k] < 0.025 ? -14 : 0;
      const l = 92 + (v - 0.5) * 80 + speck + crack, warm = (n[k] - 0.5) * 24;
      return [l + warm, l + warm * 0.6, l - 4];
    });
  });

/** Terre meuble : mottes, gravillons, racines. Projection triplanaire. */
export const soilTexture = () =>
  once('terre', () => {
    const S = 512;
    const n = tileFbm(S, 8, 5, 41, 0.6), cells = tileCells(S, 40, 42), wet = tileFbm(S, 3, 3, 43);
    const h = new Float32Array(S * S);
    const isStone = (k: number) => cells.f1[k] < 0.2 && cells.id[k] > 0.82;
    for (let k = 0; k < S * S; k++) h[k] = n[k] * 0.6 + (isStone(k) ? 0.4 * (1 - cells.f1[k] / 0.2) : 0);
    return pbr(S, h, 6, (k, v) => {
      if (isStone(k)) return [74 + cells.id[k] * 30 + v * 20, 70 + cells.id[k] * 24 + v * 18, 64 + v * 16];
      const l = 52 + v * 46 - (wet[k] - 0.5) * 30;
      return [l * 1.32, l * 0.98, l * 0.7];
    });
  });

/** Neige : grain fin, croûte soufflée par le vent. */
export const snowTexture = () =>
  once('neige', () => {
    const S = 256;
    const n = tileFbm(S, 6, 5, 51, 0.6), f = tileFbm(S, 48, 2, 52);
    const h = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) h[k] = n[k] * 0.8 + f[k] * 0.2;
    return pbr(S, h, 3, (k, v) => {
      const l = 228 + (v - 0.5) * 26;
      return [l - 4, l, l + 8 + f[k] * 6];
    });
  });

/** Béton : coffrage, bulles, salissures du bas (projections de la route). */
export const concreteTexture = () =>
  once('beton', () => {
    const S = 512;
    const n = tileFbm(S, 6, 5, 61, 0.55), pores = tileCells(S, 70, 62), dirt = tileFbm(S, 3, 4, 63);
    const h = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) h[k] = n[k] * 0.7 + (pores.f1[k] < 0.12 ? -0.3 : 0) + 0.3;
    return pbr(S, h, 3, (k, v) => {
      const y = Math.floor(k / S) / S, grime = Math.max(0, 0.55 - y) * 1.4 * (0.6 + dirt[k]);
      const l = 150 + (v - 0.5) * 50 - grime * 70;
      return [l, l - 2, l - 6 - grime * 6];
    });
  });

/** Planche de bois patiné (veines le long de u), gris argenté au soleil, plus brun dans les creux. */
export const woodTexture = () =>
  once('bois', () => {
    const S = 512;
    const grain = tileFbm(S, 4, 5, 71, 0.6), fine = tileFbm(S, 32, 3, 72), knots = tileCells(S, 5, 73);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        const g = grain[((y * 8) % S) * S + (x >> 3)];
        const knot = Math.max(0, 0.1 - knots.f1[k]) * 5;
        const seam = y % 128 < 4 ? -0.9 : 0;
        h[k] = Math.max(0, Math.abs(Math.sin((y / S) * 36 + g * 9 + knot * 6)) * 0.45 + fine[k] * 0.35 + 0.2 + seam);
      }
    return pbr(S, h, 5, (k, v) => {
      const l = 78 + v * 56 - Math.max(0, 0.08 - knots.f1[k]) * 260;
      return [l * 1.05, l * 0.94, l * 0.8];
    });
  });

/** Paille pressée : brins entremêlés, dorés à gris selon l'âge. */
export const strawTexture = () =>
  once('paille', () => {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#7a6230';
    g.fillRect(0, 0, S, S);
    const r = seeded(81);
    const hc = document.createElement('canvas');
    hc.width = hc.height = S;
    const hg = hc.getContext('2d', { willReadFrequently: true })!;
    hg.fillStyle = '#000';
    hg.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      const x = r() * S, y = r() * S, a = (r() - 0.5) * 1.1 + (r() < 0.2 ? 1.57 : 0), l = 10 + r() * 34;
      const t = r();
      g.strokeStyle = `hsl(${40 + t * 14},${42 + r() * 25}%,${30 + t * 32}%)`;
      hg.strokeStyle = `rgba(255,255,255,${0.25 + t * 0.5})`;
      for (const [ctx, w] of [[g, 1.6], [hg, 1.6]] as const) {
        ctx.lineWidth = w;
        ctx.beginPath();
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            ctx.moveTo(x + ox, y + oy);
            ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
          }
        ctx.stroke();
      }
    }
    const hd = hg.getImageData(0, 0, S, S).data, h = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) h[k] = hd[k * 4] / 255;
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { map: t, normalMap: normalFrom(h, S, 4) } as Pbr;
  });

/** Pneu : sculptures de la bande (u = tour, v = travers) et flanc lisse. */
export const rubberTexture = () =>
  once('caoutchouc', () => {
    const S = 256;
    const f = tileFbm(S, 16, 3, 91), h = new Float32Array(S * S), rgba = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x, v = y / S, u = x / S;
        // Bande de roulement au milieu (v 0,3..0,7) : pavés en chevrons.
        let d = 0.5;
        if (v > 0.3 && v < 0.7) {
          const lane = Math.floor((v - 0.3) / 0.1), shift = lane % 2 ? 0.5 : 0;
          const blk = (u * 24 + shift + (v - 0.5) * 3) % 1;
          d = blk < 0.18 || (v - 0.3) % 0.1 < 0.012 ? 0 : 1;
        } else d = 0.6 + Math.sin(u * 6.283 * 40) * 0.04;
        h[k] = d * 0.85 + f[k] * 0.15;
        const l = 24 + d * 12 + f[k] * 10;
        rgba.set([l, l, l + 1, 255], k * 4);
      }
    return { map: data(rgba, S, true), normalMap: normalFrom(h, S, 6) } as Pbr;
  });

/** Acier galvanisé : cristaux de zinc, légère oxydation. */
export const metalTexture = () =>
  once('metal', () => {
    const S = 256;
    const cells = tileCells(S, 26, 101), n = tileFbm(S, 4, 4, 102);
    const rgba = new Uint8Array(S * S * 4), rough = new Uint8Array(S * S * 4);
    for (let k = 0; k < S * S; k++) {
      const l = 150 + cells.id[k] * 40 + (n[k] - 0.5) * 40;
      rgba.set([l, l + 2, l + 6, 255], k * 4);
      const r = 90 + cells.id[k] * 70 + n[k] * 40;
      rough.set([0, r, 0, 255], k * 4);
    }
    return { map: data(rgba, S, true), roughnessMap: data(rough, S, false) } as Pbr;
  });

/** Tissu (vêtements) : trame fine qui casse l'aspect plastique ; la couleur vient des sommets. */
export const fabricTexture = () =>
  once('tissu', () => {
    const S = 128;
    const n = tileFbm(S, 32, 2, 111), h = new Float32Array(S * S), rgba = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        h[k] = (Math.sin(x * 1.6) * Math.sin(y * 1.6)) * 0.3 + n[k] * 0.7;
        const l = 215 + h[k] * 40;
        rgba.set([l, l, l, 255], k * 4);
      }
    return { map: data(rgba, S, true), normalMap: normalFrom(h, S, 1.5) } as Pbr;
  });

// --- Planche de feuillage ------------------------------------------------------------------------

/** Cases de la planche de feuillage (4 colonnes × 2 rangées, 256 × 512 px chacune). */
export const LEAF = {
  broadleaf: [0, 0],
  pine: [1, 0],
  bush: [2, 0],
  pineSnow: [3, 0],
  firShape: [0, 1],
  crownShape: [1, 1],
  litter: [2, 1],
  needles: [3, 1],
} as const;

/** Rectangle de texture [u0, v0, u1, v1] d'une case, éventuellement réduit à une partie (0..1). */
export function leafUv(cell: readonly [number, number], sub: [number, number, number, number] = [0, 0, 1, 1]): [number, number, number, number] {
  const [c, r] = cell;
  const u0 = c / 4, v1 = 1 - r / 2;
  return [u0 + sub[0] / 4, v1 - sub[3] / 2, u0 + sub[2] / 4, v1 - sub[1] / 2];
}

/**
 * Feuillage : bouquets de feuilles, rameaux de sapin (nus et enneigés), feuilles de buisson,
 * silhouettes pour les arbres lointains, litière de feuilles mortes et aiguilles au sol.
 * La couleur déborde sous les parties transparentes (pas de liseré clair au loin).
 */
export const foliageAtlas = () =>
  once('feuillage', () => {
    const W = 1024, H = 1024, CW = 256, CH = 512;
    const col = document.createElement('canvas'), mask = document.createElement('canvas');
    col.width = mask.width = W;
    col.height = mask.height = H;
    const g = col.getContext('2d', { willReadFrequently: true })!, m = mask.getContext('2d', { willReadFrequently: true })!;
    m.fillStyle = '#000';
    m.fillRect(0, 0, W, H);
    const bg = ['#2c4119', '#1b2e1a', '#2d4a1c', '#3a4a40', '#18291a', '#2a3c19', '#5a4425', '#4a3a22'];
    const cells = Object.values(LEAF);
    cells.forEach(([c, r], i) => {
      g.fillStyle = bg[i];
      g.fillRect(c * CW, r * CH, CW, CH);
    });
    const r = seeded(121);
    const both = (draw: (ctx: CanvasRenderingContext2D, isMask: boolean) => void) => {
      draw(g, false);
      draw(m, true);
    };
    const leaf = (x: number, y: number, len: number, rot: number, color: string, ctx: CanvasRenderingContext2D, isMask: boolean) => {
      ctx.fillStyle = isMask ? '#fff' : color;
      ctx.beginPath();
      ctx.ellipse(x, y, len, len * 0.46, rot, 0, 6.283);
      ctx.fill();
      if (!isMask && len > 5) {
        // Nervure centrale, plus claire.
        ctx.strokeStyle = 'rgba(200,220,140,0.18)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(rot) * len, y - Math.sin(rot) * len);
        ctx.lineTo(x + Math.cos(rot) * len, y + Math.sin(rot) * len);
        ctx.stroke();
      }
    };
    // Bouquet de feuilles de feuillu : rameaux qui partent du bas, feuilles le long.
    const cluster = (ox: number, oy: number, hue: number, sat: number, light: number, count: number, size: number) => {
      const cx = ox + CW / 2, cy = oy + CW / 2;
      for (let t = 0; t < 7; t++) {
        const a = -1.57 + (r() - 0.5) * 2.4, len = CW * (0.25 + r() * 0.2);
        both((ctx, mk) => {
          ctx.strokeStyle = mk ? '#fff' : '#3b2e1e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy + CW * 0.36);
          ctx.quadraticCurveTo(cx + Math.cos(a) * len * 0.5, cy + CW * 0.1, cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.8);
          ctx.stroke();
        });
      }
      for (let i = 0; i < count; i++) {
        const a = r() * 6.283, rad = Math.sqrt(r()) * CW * 0.43;
        const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad * 0.92, t = i / count;
        const c = `hsl(${hue + r() * 22},${sat + r() * 14}%,${light + t * 16 + r() * 7}%)`;
        both((ctx, mk) => leaf(x, y, size * (0.75 + r() * 0.5), r() * 6.283, c, ctx, mk));
      }
    };
    cluster(0, 0, 76, 36, 12, 900, 7);
    cluster(0, CW, 80, 34, 13, 800, 7.5);
    cluster(2 * CW, 0, 92, 30, 11, 1100, 5);
    cluster(2 * CW, CW, 70, 38, 12, 1000, 5.5);
    // Rameau de sapin : tige au centre de la case, aiguilles en écailles, plus clair au bout.
    const spray = (ox: number, oy: number, snow: boolean) => {
      for (let b = 0; b < 2; b++) {
        const x0 = ox + 16, y0 = oy + CW / 2 + (b ? CW : 0), L = CW - 34;
        both((ctx, mk) => {
          ctx.strokeStyle = mk ? '#fff' : '#3a2a1a';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + L, y0 - 4);
          ctx.stroke();
        });
        for (let i = 0; i < 1500; i++) {
          const u = r(), side = r() < 0.5 ? -1 : 1, x = x0 + u * L;
          const spread = CW * 0.44 * Math.sin(Math.min(1, u * 3 + 0.2) * 1.57) * (1 - u * 0.65);
          const y = y0 - u * 4 + side * r() * spread * 0.8, len = 11 + r() * 12;
          const top = side < 0;
          const c = snow && top && r() < 0.75 ? `hsl(210,${10 + r() * 10}%,${78 + r() * 16}%)` : `hsl(${105 + r() * 28},${22 + r() * 18}%,${9 + u * 12 + r() * 6}%)`;
          both((ctx, mk) => {
            ctx.strokeStyle = mk ? '#fff' : c;
            ctx.lineWidth = snow && top ? 2.6 : 1.7;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(Math.min(ox + CW - 2, x + len * 0.75), y + side * len * 0.55);
            ctx.stroke();
          });
        }
      }
    };
    spray(CW, 0, false);
    spray(3 * CW, 0, true);
    // Silhouettes lointaines : un sapin entier (pointe en haut), un houppier de feuillu sur son tronc.
    {
      const ox = 0, oy = CH;
      for (let i = 0; i < 5200; i++) {
        const t = r(), y = oy + 8 + t * (CH - 30), half = (CW * 0.47) * Math.pow(t, 0.9) * (0.75 + 0.25 * Math.sin(t * 40));
        const side = r() < 0.5 ? -1 : 1, x = ox + CW / 2 + side * r() * half;
        const c = `hsl(${110 + r() * 24},${22 + r() * 16}%,${8 + r() * 10 + (side > 0 ? 3 : 0)}%)`;
        both((ctx, mk) => {
          ctx.strokeStyle = mk ? '#fff' : c;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + side * (6 + r() * 8), y + 5 + r() * 6);
          ctx.stroke();
        });
      }
      both((ctx, mk) => {
        ctx.fillStyle = mk ? '#fff' : '#3a2a1c';
        ctx.fillRect(ox + CW / 2 - 4, oy + CH - 26, 8, 26);
      });
    }
    {
      const ox = CW, oy = CH;
      both((ctx, mk) => {
        ctx.fillStyle = mk ? '#fff' : '#3d3022';
        ctx.beginPath();
        ctx.moveTo(ox + CW / 2 - 9, oy + CH);
        ctx.lineTo(ox + CW / 2 - 4, oy + CH * 0.45);
        ctx.lineTo(ox + CW / 2 + 4, oy + CH * 0.45);
        ctx.lineTo(ox + CW / 2 + 9, oy + CH);
        ctx.fill();
      });
      const lobes = Array.from({ length: 9 }, () => [ox + CW / 2 + (r() - 0.5) * CW * 0.55, oy + CH * (0.12 + r() * 0.45), CW * (0.16 + r() * 0.12)]);
      for (let i = 0; i < 4200; i++) {
        const [lx, ly, lr] = lobes[i % lobes.length], a = r() * 6.283, d = Math.sqrt(r()) * lr;
        const x = lx + Math.cos(a) * d, y = ly + Math.sin(a) * d, lit = (oy + CH * 0.7 - y) / CH;
        const c = `hsl(${78 + r() * 22},${32 + r() * 14}%,${9 + lit * 18 + r() * 8}%)`;
        both((ctx, mk) => leaf(x, y, 5 + r() * 3, r() * 6.283, c, ctx, mk));
      }
    }
    // Litière : feuilles mortes à plat, brindilles.
    {
      const ox = 2 * CW, oy = CH;
      for (let i = 0; i < 1400; i++) {
        const x = ox + 10 + r() * (CW - 20), y = oy + 10 + r() * (CH - 20);
        const dx = (x - ox - CW / 2) / (CW / 2), dy = (y - oy - CH / 2) / (CH / 2);
        if (dx * dx + dy * dy > 0.9 + r() * 0.15) continue;
        const c = `hsl(${18 + r() * 26},${40 + r() * 30}%,${18 + r() * 22}%)`;
        both((ctx, mk) => leaf(x, y, 6 + r() * 5, r() * 6.283, c, ctx, mk));
      }
    }
    // Aiguilles et brindilles au sol.
    {
      const ox = 3 * CW, oy = CH;
      for (let i = 0; i < 3000; i++) {
        const x = ox + 10 + r() * (CW - 20), y = oy + 10 + r() * (CH - 20);
        const dx = (x - ox - CW / 2) / (CW / 2), dy = (y - oy - CH / 2) / (CH / 2);
        if (dx * dx + dy * dy > 0.85 + r() * 0.2) continue;
        const a = r() * 6.283, l = 4 + r() * 8;
        const c = `hsl(${22 + r() * 16},${30 + r() * 30}%,${16 + r() * 22}%)`;
        both((ctx, mk) => {
          ctx.strokeStyle = mk ? '#fff' : c;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
          ctx.stroke();
        });
      }
    }
    const cd = g.getImageData(0, 0, W, H).data, md = m.getImageData(0, 0, W, H).data;
    const out = new Uint8Array(W * H * 4);
    // Ligne y de la toile → ligne H-1-y de la texture (v = 0 en bas, comme une image chargée).
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const s = (y * W + x) * 4, d = ((H - 1 - y) * W + x) * 4;
        out.set([cd[s], cd[s + 1], cd[s + 2], md[s]], d);
      }
    const t = data(out, W, true, H);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });

// --- Planche de signalétique ---------------------------------------------------------------------

/** Cases de la signalétique (8 × 8 cases de 128 px ; un rectangle peut en couvrir plusieurs). */
export const SIGN = {
  /** Panneaux triangulaires de danger (face) et dos gris. */
  slippery: [0, 0, 2, 2],
  bend: [2, 0, 4, 2],
  descent: [4, 0, 6, 2],
  signBack: [6, 0, 8, 2],
  /** Chevrons de virage rouge et blanc. */
  chevron: [0, 2, 4, 3],
  /** Planches du poteau directionnel. */
  arrowA: [4, 2, 8, 3],
  arrowB: [4, 3, 8, 4],
  /** Bandes réfléchissantes du cône (v le long du profil). */
  cone: [0, 3, 1, 5],
  /** Banderole et voiles de drapeaux plume. */
  banner: [0, 5, 8, 6],
  flagA: [1, 3, 2, 5],
  flagB: [2, 3, 3, 5],
  flagC: [3, 3, 4, 5],
  /** Barrière en béton peinte (longueur = u). */
  stripes: [0, 6, 8, 7],
  /** Tête de lampadaire, diffuseur. */
  lamp: [0, 7, 1, 8],
  /** Ruban de balisage. */
  tape: [1, 7, 8, 8],
  /** Panneaux de contrôle : horloge (contrôle horaire), damier (arrivée), stop, zone public. */
  control: [4, 4, 5, 5],
  finish: [5, 4, 6, 5],
  stop: [6, 4, 7, 5],
  zone: [7, 4, 8, 5],
} as const;

export type SignCell = (typeof SIGN)[keyof typeof SIGN];

/** Rectangle de texture d'une case de signalétique, avec une sous-partie (0..1). */
export function signUv(cell: SignCell, sub: [number, number, number, number] = [0, 0, 1, 1]): [number, number, number, number] {
  const [c0, r0, c1, r1] = cell;
  const u0 = c0 / 8, u1 = c1 / 8, vt = 1 - r0 / 8, vb = 1 - r1 / 8;
  return [u0 + (u1 - u0) * sub[0], vb + (vt - vb) * sub[1], u0 + (u1 - u0) * sub[2], vb + (vt - vb) * sub[3]];
}

/** Signalétique : panneaux, chevrons, flèches de direction, cône, drapeaux, banderole, peinture. */
export const signAtlas = () =>
  once('signaletique', () => {
    const S = 1024, U = 128;
    const rnd = seeded(141);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#808080';
    g.fillRect(0, 0, S, S);
    const rect = (cell: SignCell) => ({ x: cell[0] * U, y: cell[1] * U, w: (cell[2] - cell[0]) * U, h: (cell[3] - cell[1]) * U });
    // Panneau triangulaire : bord rouge, fond blanc, pictogramme noir.
    const triangle = (cell: SignCell, picto: (cx: number, cy: number, s: number) => void) => {
      const { x, y, w, h } = rect(cell);
      g.fillStyle = '#d9d9d6';
      g.fillRect(x, y, w, h);
      const tri = (inset: number, fill: string) => {
        g.fillStyle = fill;
        g.beginPath();
        g.moveTo(x + w / 2, y + 10 + inset * 1.6);
        g.lineTo(x + w - 8 - inset * 1.4, y + h - 22 - inset * 0.8);
        g.lineTo(x + 8 + inset * 1.4, y + h - 22 - inset * 0.8);
        g.closePath();
        g.fill();
      };
      tri(0, '#c4161c');
      tri(22, '#f4f4f0');
      g.fillStyle = '#151515';
      g.strokeStyle = '#151515';
      picto(x + w / 2, y + h * 0.6, w);
    };
    triangle(SIGN.slippery, (cx, cy, s) => {
      // Voiture vue de derrière et traces en S.
      g.fillRect(cx - s * 0.1, cy - s * 0.12, s * 0.2, s * 0.1);
      g.fillRect(cx - s * 0.07, cy - s * 0.17, s * 0.14, s * 0.06);
      g.lineWidth = 4;
      for (const k of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + k * s * 0.06, cy);
        g.bezierCurveTo(cx + k * s * 0.06 - s * 0.1, cy + s * 0.06, cx + k * s * 0.06 + s * 0.1, cy + s * 0.1, cx + k * s * 0.06 - s * 0.04, cy + s * 0.16);
        g.stroke();
      }
    });
    triangle(SIGN.bend, (cx, cy, s) => {
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(cx - s * 0.05, cy + s * 0.17);
      g.lineTo(cx - s * 0.05, cy);
      g.quadraticCurveTo(cx - s * 0.05, cy - s * 0.1, cx + s * 0.08, cy - s * 0.12);
      g.stroke();
      g.beginPath();
      g.moveTo(cx + s * 0.14, cy - s * 0.12);
      g.lineTo(cx + s * 0.05, cy - s * 0.19);
      g.lineTo(cx + s * 0.05, cy - s * 0.05);
      g.fill();
    });
    triangle(SIGN.descent, (cx, cy, s) => {
      g.beginPath();
      g.moveTo(cx - s * 0.2, cy - s * 0.1);
      g.lineTo(cx + s * 0.2, cy + s * 0.14);
      g.lineTo(cx - s * 0.2, cy + s * 0.14);
      g.fill();
      g.font = `bold ${s * 0.1}px sans-serif`;
      g.fillStyle = '#f4f4f0';
      g.fillText('12%', cx - s * 0.17, cy + s * 0.11);
    });
    {
      const { x, y, w, h } = rect(SIGN.signBack);
      g.fillStyle = '#8d9196';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(60,60,60,0.35)';
      for (let i = 0; i < 40; i++) g.fillRect(x + rnd() * w, y + rnd() * h, 2, 8 + rnd() * 20);
    }
    {
      const { x, y, w, h } = rect(SIGN.chevron);
      g.fillStyle = '#f2f2ee';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#c4161c';
      for (let i = 0; i < 4; i++) {
        const cx = x + 40 + i * (w / 4);
        g.beginPath();
        g.moveTo(cx, y + 14);
        g.lineTo(cx + 40, y + h / 2);
        g.lineTo(cx, y + h - 14);
        g.lineTo(cx + 34, y + h - 14);
        g.lineTo(cx + 74, y + h / 2);
        g.lineTo(cx + 34, y + 14);
        g.fill();
      }
    }
    // Planches de direction : bois peint, flèche, lettres gravées (lieux imaginaires).
    const arrow = (cell: SignCell, text: string, km: string) => {
      const { x, y, w, h } = rect(cell);
      g.fillStyle = '#6b4d2c';
      g.fillRect(x, y, w, h);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(${30 + rnd() * 40},${20 + rnd() * 20},10,0.35)`;
        g.fillRect(x, y + rnd() * h, w, 1 + rnd() * 2);
      }
      g.fillStyle = '#efe6d2';
      g.textBaseline = 'middle';
      g.font = 'bold 40px serif';
      const kmW = g.measureText(km).width;
      g.fillText(km, x + w - 110 - kmW / 2, y + h / 2 + 2);
      let size = 54;
      g.font = `bold ${size}px serif`;
      while (g.measureText(text).width > w - 190 && size > 30) g.font = `bold ${--size}px serif`;
      g.fillText(text, x + 26, y + h / 2 + 2);
    };
    arrow(SIGN.arrowA, 'LES CRÊTES', '4 km');
    arrow(SIGN.arrowB, "VAL D'ORAGE", '12 km');
    {
      const { x, y, w, h } = rect(SIGN.cone);
      g.fillStyle = '#ef5a14';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#f4f4f4';
      g.fillRect(x, y + h * 0.3, w, h * 0.12);
      g.fillRect(x, y + h * 0.55, w, h * 0.1);
      g.fillStyle = '#1b1b1b';
      g.fillRect(x, y + h * 0.9, w, h * 0.1);
    }
    // Banderole : le nom du jeu, sur fond bleu nuit ; drapeaux plume de trois couleurs.
    {
      const { x, y, w, h } = rect(SIGN.banner);
      const gr = g.createLinearGradient(x, y, x + w, y);
      gr.addColorStop(0, '#0d1b3d');
      gr.addColorStop(1, '#1d3570');
      g.fillStyle = gr;
      g.fillRect(x, y, w, h);
      g.fillStyle = '#f2f2f2';
      g.font = 'italic bold 84px sans-serif';
      g.textBaseline = 'middle';
      g.fillText('PIXELS RALLYE', x + 40, y + h / 2 + 4);
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? '#f2f2f2' : '#111';
        g.fillRect(x + w - 260 + (i % 4) * 30, y + 26 + Math.floor(i / 4) * 30, 30, 30);
      }
      g.fillStyle = '#e63a2e';
      g.fillRect(x, y + h - 12, w, 12);
    }
    const flag = (cell: SignCell, bg: string, fg: string, accent: string) => {
      const { x, y, w, h } = rect(cell);
      g.fillStyle = bg;
      g.fillRect(x, y, w, h);
      g.fillStyle = accent;
      g.beginPath();
      g.moveTo(x, y + h * 0.7);
      g.quadraticCurveTo(x + w, y + h * 0.6, x + w, y + h * 0.95);
      g.lineTo(x, y + h);
      g.fill();
      g.save();
      g.translate(x + w / 2 + 14, y + h * 0.5);
      g.rotate(-Math.PI / 2);
      g.fillStyle = fg;
      g.font = 'italic bold 46px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('RALLYE', 0, 0);
      g.restore();
    };
    flag(SIGN.flagA, '#f2f2f2', '#14254f', '#d9262b');
    flag(SIGN.flagB, '#14254f', '#f2f2f2', '#f2c21b');
    flag(SIGN.flagC, '#d9262b', '#f2f2f2', '#14254f');
    // Peinture de la barrière : chevrons rouges et blancs, usés et salis.
    {
      const { x, y, w, h } = rect(SIGN.stripes);
      g.fillStyle = '#e9e6df';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#c51f22';
      for (let i = -2; i < 10; i++) {
        g.beginPath();
        g.moveTo(x + i * 128, y);
        g.lineTo(x + i * 128 + 64, y);
        g.lineTo(x + i * 128 + 64 + h * 0.6, y + h);
        g.lineTo(x + i * 128 + h * 0.6, y + h);
        g.fill();
      }
      for (let i = 0; i < 700; i++) {
        g.fillStyle = `rgba(${90 + rnd() * 40},${80 + rnd() * 30},70,${0.15 + rnd() * 0.3})`;
        const yy = y + h * (0.55 + rnd() * 0.45);
        g.fillRect(x + rnd() * w, yy, 2 + rnd() * 8, 1 + rnd() * 4);
      }
    }
    {
      const { x, y, w, h } = rect(SIGN.lamp);
      const gr = g.createRadialGradient(x + w / 2, y + h / 2, 4, x + w / 2, y + h / 2, w / 2);
      gr.addColorStop(0, '#fff7e0');
      gr.addColorStop(1, '#c9c0a8');
      g.fillStyle = gr;
      g.fillRect(x, y, w, h);
    }
    {
      const { x, y, w, h } = rect(SIGN.tape);
      for (let i = 0; i < w / 32; i++) {
        g.fillStyle = i % 2 ? '#f2f2ee' : '#d8261e';
        g.fillRect(x + i * 32, y, 32, h);
      }
    }
    // Panneaux de contrôle : liseré blanc, pictogramme simple, sans texte de marque.
    const panel = (cell: SignCell, bg: string, draw: (x: number, y: number, w: number) => void) => {
      const { x, y, w } = rect(cell);
      g.fillStyle = '#f2f2ee';
      g.fillRect(x, y, w, w);
      g.fillStyle = bg;
      g.fillRect(x + 8, y + 8, w - 16, w - 16);
      draw(x, y, w);
    };
    panel(SIGN.control, '#f2c21b', (x, y, w) => {
      g.strokeStyle = '#151515';
      g.lineWidth = 9;
      g.beginPath();
      g.arc(x + w / 2, y + w / 2, w * 0.3, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(x + w / 2, y + w / 2);
      g.lineTo(x + w / 2, y + w * 0.29);
      g.moveTo(x + w / 2, y + w / 2);
      g.lineTo(x + w * 0.66, y + w * 0.56);
      g.stroke();
    });
    panel(SIGN.finish, '#f2f2ee', (x, y, w) => {
      const k = (w - 16) / 6;
      g.fillStyle = '#111';
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i + j) % 2) g.fillRect(x + 8 + i * k, y + 8 + j * k, k, k);
    });
    panel(SIGN.stop, '#c8161d', (x, y, w) => {
      g.fillStyle = '#f2f2ee';
      g.font = 'bold 40px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('STOP', x + w / 2, y + w / 2 + 2);
      g.textAlign = 'left';
    });
    panel(SIGN.zone, '#1f7a3a', (x, y, w) => {
      g.fillStyle = '#f2f2ee';
      // Trois silhouettes (zone réservée au public).
      for (let i = 0; i < 3; i++) {
        const cx = x + w * (0.3 + i * 0.2), cy = y + w * 0.42;
        g.beginPath();
        g.arc(cx, cy, w * 0.06, 0, Math.PI * 2);
        g.fill();
        g.fillRect(cx - w * 0.06, cy + w * 0.08, w * 0.12, w * 0.24);
      }
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });

/** Bouffée de brume : nuage doux, bords effilochés (canal alpha). */
export const fogTexture = () =>
  once('brume', () => {
    const S = 256;
    const n = tileFbm(S, 4, 5, 131, 0.55), out = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x, dx = x / S - 0.5, dy = y / S - 0.5;
        const r = Math.sqrt(dx * dx * 4 + dy * dy * 4);
        const a = Math.max(0, 1 - r) ** 1.6 * Math.max(0, Math.min(1, (n[k] - 0.28) * 2.4));
        out.set([a * 255, a * 255, a * 255, 255], k * 4);
      }
    const t = data(out, S, false);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
