/** Bruits tuilables et tirage déterministe pour les textures générées et le décor. */

/** Générateur pseudo-aléatoire : même graine, même décor à chaque chargement. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Bruit fractal tuilable, 0..1, sur une image `size` × `size` ; `freq` = cellules de la 1re octave. */
export function tileFbm(size: number, freq: number, octaves: number, seed: number, gain = 0.5): Float32Array {
  const out = new Float32Array(size * size);
  const rnd = seeded(seed);
  let amp = 1, sum = 0;
  for (let o = 0, f = freq; o < octaves && f <= size; o++, f *= 2, amp *= gain) {
    const lattice = new Float32Array(f * f).map(() => rnd());
    sum += amp;
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * f, j = Math.floor(gy), ty = gy - j;
      const wy = ty * ty * (3 - 2 * ty);
      const r0 = j * f, r1 = ((j + 1) % f) * f;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * f, i = Math.floor(gx), tx = gx - i;
        const wx = tx * tx * (3 - 2 * tx), i1 = (i + 1) % f;
        const a = lattice[r0 + i] + (lattice[r0 + i1] - lattice[r0 + i]) * wx;
        const b = lattice[r1 + i] + (lattice[r1 + i1] - lattice[r1 + i]) * wx;
        out[y * size + x] += (a + (b - a) * wy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

export interface Cells {
  /** Distance au centre le plus proche, puis au deuxième (en cellules). */
  f1: Float32Array;
  f2: Float32Array;
  /** Valeur aléatoire 0..1 de la cellule. */
  id: Float32Array;
}

/** Cellules de Voronoï tuilables (`n` par côté) : cailloux, granulats, réseau de fissures. */
export function tileCells(size: number, n: number, seed: number, warp?: Float32Array, warpAmp = 0): Cells {
  const rnd = seeded(seed);
  const px = new Float32Array(n * n).map(() => rnd()), py = new Float32Array(n * n).map(() => rnd());
  const val = new Float32Array(n * n).map(() => rnd());
  const f1 = new Float32Array(size * size), f2 = new Float32Array(size * size), id = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = y * size + x;
      let gx = (x / size) * n, gy = (y / size) * n;
      if (warp) {
        gx += (warp[k] - 0.5) * warpAmp;
        gy += (warp[y + x * size] - 0.5) * warpAmp;
      }
      const cx = Math.floor(gx), cy = Math.floor(gy);
      let a = 9, b = 9, v = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const c = wrap(cy + j, n) * n + wrap(cx + i, n);
          const dx = cx + i + px[c] - gx, dy = cy + j + py[c] - gy;
          const d = dx * dx + dy * dy;
          if (d < a) {
            b = a;
            a = d;
            v = val[c];
          } else if (d < b) b = d;
        }
      f1[k] = Math.sqrt(a);
      f2[k] = Math.sqrt(b);
      id[k] = v;
    }
  return { f1, f2, id };
}
