/**
 * Aperçu rapide d'une piste pour l'éditeur : ligne centrale, altitude (avec les reliefs),
 * largeur et matière, recalculés à chaque mouvement de la souris.
 *
 * `Circuit` (track/circuit.ts) construit en plus le sol physique, les murs et le terrain, ce qui
 * prend ~200 ms : trop pour suivre un glisser. L'aperçu reprend la même spline et les mêmes
 * profils de reliefs (fonctions partagées), avec un pas plus grand ; le jeu, lui, construit
 * toujours le vrai circuit au chargement.
 */
import { spline } from '../track/circuit';
import { defaultRoad, featureHeight, inZone, type TrackData } from '../track/trackData';
import { surfaceId, type SurfaceId } from '../physics/ground';

/** Pas de l'aperçu (m). */
const STEP = 4;

export interface PreviewPt {
  x: number;
  y: number;
  z: number;
  /** Abscisse (m) et position en unités de nœud. */
  s: number;
  p: number;
  /** Direction et normale à droite (horizontales, unitaires). */
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  hw: number;
  road: SurfaceId;
  /** Matière des bas-côtés si une zone la change, sinon −1. */
  verge: SurfaceId;
}

export interface Preview {
  pts: PreviewPt[];
  length: number;
  /** Abscisse (m) de chaque nœud. */
  nodeS: number[];
  /** Altitudes extrêmes (m) et dénivelé positif cumulé (m). */
  lo: number;
  hi: number;
  climb: number;
  /** Endroits où le tracé se croise lui-même à la même hauteur. */
  crossings: { x: number; z: number }[];
  /** Abscisse (m) d'une position en unités de nœud. */
  posS(p: number): number;
  /** Point de la ligne centrale à l'abscisse `s` (m). */
  atS(s: number): PreviewPt;
}

function smooth(v: number[], r: number): number[] {
  const n = v.length;
  return v.map((_, i) => {
    let s = 0;
    for (let k = -r; k <= r; k++) s += v[(((i + k) % n) + n) % n];
    return s / (2 * r + 1);
  });
}

export function buildPreview(t: TrackData): Preview {
  const nodes = t.nodes, NN = nodes.length;
  const node = (i: number) => nodes[((i % NN) + NN) % NN];
  const raw = spline(
    nodes.map((p) => [p.x, p.z, p.y, p.run]),
    16,
    (i) => node(i).width ?? t.halfWidth,
    () => undefined,
  );
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[raw.length];
  const n = Math.max(8, Math.round(total / STEP));
  const base: { x: number; y: number; z: number; s: number; p: number; hw: number }[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (i * total) / n;
    while (cum[j + 1] < s) j++;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    const u = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    const pb = j + 1 === raw.length ? NN : b.p;
    const L = (x: number, y: number) => x + (y - x) * u;
    base.push({ x: L(a.x, b.x), y: L(a.y, b.y), z: L(a.z, b.z), s, p: L(a.p, pb), hw: L(a.hw, b.hw) });
  }
  const posS = (pos: number) => {
    const q = ((pos % NN) + NN) % NN;
    let k = 0;
    while (k + 1 < n && base[k + 1].p <= q) k++;
    const a = base[k], b = base[(k + 1) % n];
    const pb = k + 1 === n ? NN : b.p, sb = k + 1 === n ? total : b.s;
    return a.s + ((sb - a.s) * (q - a.p)) / Math.max(1e-9, pb - a.p);
  };
  // Même lissage que le circuit (±24 m), puis reliefs locaux.
  const ys = smooth(
    base.map((b) => b.y),
    Math.round(24 / STEP),
  );
  for (const f of t.features ?? []) {
    const sf = posS(f.at);
    for (let i = 0; i < n; i++) {
      let d = base[i].s - sf;
      if (d > total / 2) d -= total;
      else if (d < -total / 2) d += total;
      ys[i] += featureHeight(f, d);
    }
  }
  const hws = nodes.some((p) => p.width !== undefined)
    ? smooth(
        base.map((b) => b.hw),
        Math.round(20 / STEP),
      )
    : base.map(() => t.halfWidth);
  const road0 = defaultRoad(t);
  const zones = (t.zones ?? []).flatMap((z) => {
    try {
      return [{ z, id: surfaceId(z.surface) }];
    } catch {
      return [];
    }
  });
  const pts: PreviewPt[] = base.map((b, i) => {
    const a = base[(i - 1 + n) % n], c = base[(i + 1) % n];
    const h = Math.atan2(c.z - a.z, c.x - a.x);
    const tx = Math.cos(h), tz = Math.sin(h);
    let road = road0, verge = -1;
    for (const { z, id } of zones) if (inZone(z, b.p)) z.part === 'verge' ? (verge = id) : (road = id);
    return { x: b.x, y: ys[i], z: b.z, s: b.s, p: b.p, tx, tz, rx: -tz, rz: tx, hw: hws[i], road, verge };
  });
  let lo = Infinity, hi = -Infinity, climb = 0;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, ys[i]);
    hi = Math.max(hi, ys[i]);
    if (i) climb += Math.max(0, ys[i] - ys[i - 1]);
  }
  const atS = (s: number): PreviewPt => {
    const q = (((s % total) + total) % total) / (total / n);
    const i = Math.floor(q) % n, u = q - Math.floor(q);
    const a = pts[i], b = pts[(i + 1) % n];
    const L = (x: number, y: number) => x + (y - x) * u;
    return { ...a, x: L(a.x, b.x), y: L(a.y, b.y), z: L(a.z, b.z), s, p: a.p + ((i + 1 === n ? NN : b.p) - a.p) * u, hw: L(a.hw, b.hw) };
  };
  return { pts, length: total, nodeS: nodes.map((_, i) => posS(i)), lo, hi, climb, crossings: crossings(pts), posS, atS };
}

/** Le tracé se croise-t-il à moins de 6 m de hauteur (pas de pont possible) ? */
function crossings(pts: PreviewPt[]): { x: number; z: number }[] {
  const n = pts.length, out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 4; j < n; j++) {
      if (i === 0 && j >= n - 4) continue;
      const c = pts[j], d = pts[(j + 1) % n];
      // Rejet rapide par boîtes.
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)) continue;
      if (Math.max(a.z, b.z) < Math.min(c.z, d.z) || Math.max(c.z, d.z) < Math.min(a.z, b.z)) continue;
      const r = { x: b.x - a.x, z: b.z - a.z }, s = { x: d.x - c.x, z: d.z - c.z };
      const den = r.x * s.z - r.z * s.x;
      if (Math.abs(den) < 1e-9) continue;
      const u = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den, v = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      if (Math.abs(a.y - c.y) > 6) continue;
      const x = a.x + r.x * u, z = a.z + r.z * u;
      if (!out.some((o) => Math.hypot(o.x - x, o.z - z) < 30)) out.push({ x, z });
    }
  }
  return out;
}

/** Point de la ligne centrale le plus proche : indice, distance (m) et côté (+ = droite). */
export function nearestPt(pv: Preview, x: number, z: number): { i: number; d: number; side: number } {
  let bi = 0, bd = Infinity;
  pv.pts.forEach((q, i) => {
    const d = (q.x - x) ** 2 + (q.z - z) ** 2;
    if (d < bd) (bd = d), (bi = i);
  });
  const q = pv.pts[bi];
  return { i: bi, d: Math.sqrt(bd), side: (x - q.x) * q.rx + (z - q.z) * q.rz };
}
