import * as THREE from 'three';

import { seeded, tileCells, tileFbm } from './noise';

/** Textures fabriquées au chargement (aucun fichier image) : sols PBR, vibreurs, végétation, panneaux. */

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, height = size): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Couches des textures de sol (tableaux de textures de `groundTextures`). */
export const LAYER = { asphalt: 0, grass: 1, gravel: 2, dirt: 3, snow: 4 } as const;
const LAYERS = 5;

export interface GroundTextures {
  /** Couleur (RVB) et rugosité (A), une couche par sol. */
  albedo: THREE.DataArrayTexture;
  /** Pente du relief (RG) et occlusion des creux (B). */
  normal: THREE.DataArrayTexture;
  /** Grandes variations : trois bruits indépendants (R, G, A) et réseau de fissures (B). */
  macro: THREE.DataTexture;
}

const SIZE = 512;
const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

/** Fabrique les textures PBR tuilables des sols (aucun fichier image à télécharger). */
export function groundTextures(anisotropy: number): GroundTextures {
  const px = SIZE * SIZE;
  const albedo = new Uint8Array(px * 4 * LAYERS), normal = new Uint8Array(px * 4 * LAYERS);

  const layer = (index: number, height: Float32Array, bump: number, shade: (k: number, h: number) => [number, number, number, number]) => {
    const o = index * px * 4;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const k = y * SIZE + x, d = o + k * 4;
        const [r, g, b, rough] = shade(k, height[k]);
        albedo[d] = clamp255(r);
        albedo[d + 1] = clamp255(g);
        albedo[d + 2] = clamp255(b);
        albedo[d + 3] = clamp255(rough * 255);
        const dx = height[y * SIZE + ((x + 1) % SIZE)] - height[y * SIZE + ((x + SIZE - 1) % SIZE)];
        const dy = height[((y + 1) % SIZE) * SIZE + x] - height[((y + SIZE - 1) % SIZE) * SIZE + x];
        normal[d] = clamp255(127.5 - dx * bump * 127.5);
        normal[d + 1] = clamp255(127.5 - dy * bump * 127.5);
        normal[d + 2] = clamp255(110 + height[k] * 160);
        normal[d + 3] = 255;
      }
  };

  // Asphalte (tuile de 1,6 m) : granulats de quelques millimètres pris dans un liant sombre.
  {
    const stones = tileCells(SIZE, 150, 11), fine = tileFbm(SIZE, 64, 3, 12), mid = tileFbm(SIZE, 5, 4, 13);
    const h = new Float32Array(px);
    for (let k = 0; k < px; k++) h[k] = Math.min(1, Math.max(0, 1 - stones.f1[k] * 1.35)) * (0.5 + stones.id[k] * 0.5) + fine[k] * 0.25;
    layer(LAYER.asphalt, h, 0.85, (k, v) => {
      const stone = stones.id[k];
      const l = 70 + v * 34 + (stone > 0.86 ? 34 * v : 0) - (stone < 0.15 ? 14 : 0) + (mid[k] - 0.5) * 26;
      return [l * 1.01, l, l * 0.975, 0.95 - v * 0.14];
    });
  }
  // Herbe (tuile de 2,2 m) : brins dessinés, du plus sombre (dessous) au plus clair (dessus).
  {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const rnd = seeded(21);
    g.fillStyle = '#2c3a18';
    g.fillRect(0, 0, SIZE, SIZE);
    g.lineCap = 'round';
    const N = 15000;
    for (let i = 0; i < N; i++) {
      const t = i / N, x = rnd() * SIZE, y = rnd() * SIZE, a = rnd() * Math.PI * 2, len = 7 + rnd() * 13;
      const dry = rnd() < 0.13;
      g.strokeStyle = dry ? `hsl(${46 + rnd() * 12},${28 + rnd() * 14}%,${24 + t * 24}%)` : `hsl(${74 + rnd() * 26},${32 + rnd() * 18}%,${13 + t * 20 + rnd() * 5}%)`;
      g.lineWidth = 1 + rnd() * 1.3;
      const ex = Math.cos(a) * len, ey = Math.sin(a) * len, bend = (rnd() - 0.5) * 6;
      // Dessiné aussi de l'autre côté du bord, pour que la tuile se raccorde.
      for (const ox of x < 24 ? [0, SIZE] : x > SIZE - 24 ? [0, -SIZE] : [0])
        for (const oy of y < 24 ? [0, SIZE] : y > SIZE - 24 ? [0, -SIZE] : [0]) {
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.quadraticCurveTo(x + ox + ex * 0.5 - ey * 0.05 * bend, y + oy + ey * 0.5 + ex * 0.05 * bend, x + ox + ex, y + oy + ey);
          g.stroke();
        }
    }
    const d = g.getImageData(0, 0, SIZE, SIZE).data;
    const h = new Float32Array(px);
    for (let k = 0; k < px; k++) h[k] = Math.min(1, (d[k * 4] + d[k * 4 + 1] * 2) / 380);
    layer(LAYER.grass, h, 1.1, (k) => [d[k * 4], d[k * 4 + 1], d[k * 4 + 2], 0.93]);
  }
  // Graviers (tuile de 1,3 m) : galets de 1 à 3 cm, gris-beige, ombrés dans les creux.
  {
    const big = tileCells(SIZE, 52, 31), small = tileCells(SIZE, 110, 32), grain = tileFbm(SIZE, 90, 2, 33);
    const h = new Float32Array(px);
    for (let k = 0; k < px; k++) {
      const a = Math.max(0, 1 - big.f1[k] * 1.25) ** 0.6 * (0.55 + big.id[k] * 0.45);
      const b = Math.max(0, 1 - small.f1[k] * 1.3) ** 0.6 * 0.5;
      h[k] = Math.max(a, b);
    }
    layer(LAYER.gravel, h, 1.5, (k, v) => {
      const id = h[k] > 0.5 ? big.id[k] : small.id[k];
      const l = (92 + id * 68) * (0.42 + v * 0.66) + (grain[k] - 0.5) * 26;
      const warm = 0.5 + 0.5 * Math.sin(id * 41);
      return [l * (1.02 + warm * 0.05), l * 0.975, l * (0.92 - warm * 0.09), 0.9];
    });
  }
  // Terre de rallye (tuile de 2,6 m, 5 mm par pixel) : terre tassée au grain fin, craquelée par
  // endroits, semée de petits cailloux (5 à 20 mm) de teintes variées, enfoncés dans la terre.
  {
    const base = tileFbm(SIZE, 7, 6, 41, 0.62), fine = tileFbm(SIZE, 70, 3, 42), peb = tileCells(SIZE, 60, 43);
    const grit = tileCells(SIZE, 150, 44), tone = tileFbm(SIZE, 3, 4, 45), crack = tileCells(SIZE, 14, 46, tileFbm(SIZE, 8, 4, 47, 0.6), 1.1);
    const h = new Float32Array(px), kind = new Float32Array(px);
    for (let k = 0; k < px; k++) {
      // Cailloux moyens (rares) et gravillons (nombreux), qui dépassent un peu de la terre.
      const big = peb.id[k] > 0.8 ? Math.max(0, 0.55 - peb.f1[k]) * 1.3 : 0;
      const small = grit.id[k] > 0.8 ? Math.max(0, 0.45 - grit.f1[k]) * 0.8 : 0;
      const cr = Math.max(0, 1 - (crack.f2[k] - crack.f1[k]) * 9) * 0.25;
      h[k] = base[k] * 0.45 + fine[k] * 0.25 + Math.max(big, small) - cr;
      kind[k] = big > small ? peb.id[k] : small > 0 ? grit.id[k] : -1;
    }
    layer(LAYER.dirt, h, 1.7, (k, v) => {
      const id = kind[k];
      if (id >= 0) {
        // Caillou : gris, beige ou rouille selon l'identifiant, éclairé sur le dessus.
        const w = (id * 7.3) % 1, l = 78 + w * 70 + v * 40;
        const rust = w > 0.82 ? 1 : 0;
        return [l * (1.04 + rust * 0.18), l * (0.98 - rust * 0.06), l * (0.9 - rust * 0.2), 0.82];
      }
      // Terre : brun clair à brun-ocre, plus sombre dans les creux et les fissures.
      const l = 62 + v * 62 + (tone[k] - 0.5) * 28;
      const ochre = 0.5 + (tone[k] - 0.5) * 1.4;
      return [l * (1.06 + ochre * 0.05), l * (0.92 + ochre * 0.02), l * (0.74 - ochre * 0.05), 0.97];
    });
  }
  // Neige (tuile de 2 m) : neige tassée au grain fin, bosselée, avec des cristaux qui brillent
  // (rugosité plus basse) et de très légères nuances grises et bleutées.
  {
    const soft = tileFbm(SIZE, 5, 5, 61, 0.55), grain = tileFbm(SIZE, 96, 2, 62), cry = tileCells(SIZE, 170, 63), tint = tileFbm(SIZE, 3, 3, 64);
    const h = new Float32Array(px);
    for (let k = 0; k < px; k++) h[k] = soft[k] * 0.7 + grain[k] * 0.3;
    layer(LAYER.snow, h, 0.9, (k, v) => {
      const sparkle = cry.id[k] > 0.93 && cry.f1[k] < 0.25;
      const l = 212 + v * 30 + (sparkle ? 14 : 0);
      const blue = (tint[k] - 0.5) * 16;
      return [l - 4 - blue * 0.5, l - 1, l + 4 + blue, sparkle ? 0.38 : 0.78 - v * 0.08];
    });
  }
  const array = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, SIZE, SIZE, LAYERS);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };

  // Variations à grande échelle et fissures.
  const m = new Uint8Array(px * 4);
  const n1 = tileFbm(SIZE, 4, 6, 51), n2 = tileFbm(SIZE, 5, 6, 52), n3 = tileFbm(SIZE, 24, 4, 53);
  const cracks = tileCells(SIZE, 9, 54, tileFbm(SIZE, 10, 5, 55, 0.6), 1.3);
  for (let k = 0; k < px; k++) {
    m[k * 4] = clamp255((n1[k] - 0.5) * 420 + 127);
    m[k * 4 + 1] = clamp255((n2[k] - 0.5) * 420 + 127);
    m[k * 4 + 2] = clamp255((cracks.f2[k] - cracks.f1[k]) * 1400);
    m[k * 4 + 3] = clamp255((n3[k] - 0.5) * 380 + 127);
  }
  const macro = new THREE.DataTexture(m, SIZE, SIZE);
  macro.wrapS = macro.wrapT = THREE.RepeatWrapping;
  macro.minFilter = THREE.LinearMipmapLinearFilter;
  macro.magFilter = THREE.LinearFilter;
  macro.generateMipmaps = true;
  macro.anisotropy = anisotropy;
  macro.needsUpdate = true;
  return { albedo: array(albedo, true), normal: array(normal, false), macro };
}

/** Vibreur : béton peint rouge et blanc, peinture écaillée et traces de gomme (v le long de la piste). */
export function kerbTexture(): THREE.CanvasTexture {
  return canvas(512, (g, s) => {
    const img = g.createImageData(s, s);
    const n = tileFbm(s, 6, 6, 61, 0.6), fine = tileFbm(s, 80, 2, 62), streak = tileFbm(s, 12, 4, 63);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const k = y * s + x;
        const red = y < s / 2;
        const joint = Math.min(Math.abs(y - s / 2), y, s - y) < 3;
        let c = red ? [158, 28, 26] : [205, 203, 196];
        if (n[k] > 0.62) c = [128, 124, 116];
        const rub = Math.max(0, streak[(y >> 3) * s + x] - 0.45) * 1.5;
        const l = (0.86 + fine[k] * 0.28) * (1 - rub * 0.75) * (joint ? 0.45 : 1);
        for (let i = 0; i < 3; i++) img.data[k * 4 + i] = c[i] * l;
        img.data[k * 4 + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  });
}

/**
 * Planche de végétation : feuillage (haut gauche), branche de pin (haut droite), écorce (bas).
 * La couleur déborde sous les parties transparentes, pour éviter un liseré clair au loin.
 */
export function foliageTexture(): THREE.DataTexture {
  const S = 512;
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  const col = make(), mask = make();
  const rnd = seeded(71);
  const H = S / 2;
  col.fillStyle = '#2f4420';
  col.fillRect(0, 0, H, H);
  col.fillStyle = '#1f3320';
  col.fillRect(H, 0, H, H);
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, S, S);
  // Feuilles : touffe dense au centre, ajourée au bord.
  for (let i = 0; i < 620; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * H * 0.44;
    const x = H / 2 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r, rot = rnd() * 6.283, l = 5 + rnd() * 6;
    const t = i / 620;
    for (const [g, style] of [[col, `hsl(${78 + rnd() * 30},${34 + rnd() * 16}%,${13 + t * 17 + rnd() * 6}%)`], [mask, '#fff']] as const) {
      g.fillStyle = style;
      g.beginPath();
      g.ellipse(x, y, l, l * 0.5, rot, 0, 6.283);
      g.fill();
    }
  }
  // Branche de pin : tige horizontale (de gauche à droite) et aiguilles.
  for (let i = 0; i < 1500; i++) {
    const u = rnd(), side = rnd() < 0.5 ? -1 : 1, t = i / 1500;
    const x = H + 6 + u * (H - 30), spread = (H * 0.42) * Math.sin(Math.min(1, u * 3 + 0.25) * 1.57) * (1 - u * 0.72);
    const y0 = H / 2 + side * rnd() * spread * 0.75, len = 14 + rnd() * 14;
    for (const [g, style] of [[col, `hsl(${100 + rnd() * 30},${24 + rnd() * 16}%,${10 + t * 13 + rnd() * 5}%)`], [mask, '#fff']] as const) {
      g.strokeStyle = style;
      g.lineWidth = 1.7;
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(Math.min(S - 2, x + len * 0.8), y0 + side * len * 0.6);
      g.stroke();
    }
  }
  const bark = tileFbm(S, 16, 5, 72, 0.6);
  const cd = col.getImageData(0, 0, S, S).data, md = mask.getImageData(0, 0, S, S).data;
  const out = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const k = (y * S + x) * 4;
      if (y >= H) {
        const v = 40 + bark[(y >> 3) * S + x] * 70;
        out.set([v * 1.08, v * 0.9, v * 0.72, 255], k);
      } else out.set([cd[k], cd[k + 1], cd[k + 2], md[k]], k);
    }
  const t = new THREE.DataTexture(out, S, S);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Panneau de distance (100 / 200 / 300 m avant un freinage). */
export function boardTexture(text: string): THREE.CanvasTexture {
  const t = canvas(128, (g, s) => {
    g.fillStyle = '#fafafa';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#111';
    g.lineWidth = 8;
    g.strokeRect(4, 4, s - 8, s - 8);
    g.fillStyle = '#111';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, s / 2, s / 2 + 4);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Bandeau publicitaire générique pour la passerelle et les tribunes. */
export function bannerTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const t = canvas(
    1024,
    (g, s) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, s, 128);
      g.fillStyle = fg;
      g.font = 'italic bold 84px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, s / 2, 68);
    },
    128,
  );
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
