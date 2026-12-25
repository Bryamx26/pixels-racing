/**
 * Les deux vues de l'éditeur, dessinées en Canvas 2D :
 * - le plan, vu de dessus (chaussée colorée par matière, points du tracé, reliefs, objets) ;
 * - le profil en long (altitude le long de la piste, poignées des points pour monter ou descendre).
 * Elles disent aussi ce qui se trouve sous le pointeur.
 */
import { featureHeight, type TrackData } from '../track/trackData';
import { FEATURE_NAMES, PROP_COLORS, surfaceColor } from './labels';
import { nearestPt, type Preview } from './preview';
import { themed } from '../ui/themes';

export type ItemKind = 'node' | 'zone' | 'feature' | 'prop';
export type Sel = { k: ItemKind; i: number } | null;
/** Sous le pointeur : un élément, ou un endroit de la piste (position en unités de nœud, côté en m). */
export type Hit = { k: ItemKind; i: number } | { k: 'road'; p: number; side: number; onRoad: boolean } | null;

/** Repère d'un relief sur le plan : son centre. */
const FEATURE_MARK = '#ffb347';

function sizeCanvas(c: HTMLCanvasElement): { w: number; h: number; ctx: CanvasRenderingContext2D } {
  const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== W || c.height !== H) (c.width = W), (c.height = H);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: r.width, h: r.height, ctx };
}

/** Point d'un objet posé (coordonnées du monde). */
export function propPoint(pv: Preview, at: number, offset: number): { x: number; z: number } {
  const q = pv.atS(pv.posS(at));
  return { x: q.x + q.rx * offset, z: q.z + q.rz * offset };
}

export class PlanView {
  /** Centre de la vue (m) et échelle (px par m). */
  cx = 0;
  cz = 0;
  k = 1;
  private w = 1;
  private h = 1;

  constructor(readonly canvas: HTMLCanvasElement) {}

  toScreen(x: number, z: number): [number, number] {
    return [(x - this.cx) * this.k + this.w / 2, (z - this.cz) * this.k + this.h / 2];
  }
  toWorld(px: number, py: number): { x: number; z: number } {
    return { x: (px - this.w / 2) / this.k + this.cx, z: (py - this.h / 2) / this.k + this.cz };
  }

  /** Cadre toute la piste. */
  fit(pv: Preview): void {
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width || 1;
    this.h = r.height || 1;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pv.pts) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    this.k = Math.min((this.w - 140) / Math.max(40, x1 - x0), (this.h - 100) / Math.max(40, z1 - z0));
  }

  /** Zoom autour d'un point de l'écran. */
  zoom(px: number, py: number, factor: number): void {
    const before = this.toWorld(px, py);
    this.k = Math.max(0.05, Math.min(40, this.k * factor));
    const after = this.toWorld(px, py);
    this.cx += before.x - after.x;
    this.cz += before.z - after.z;
  }

  draw(t: TrackData, pv: Preview, sel: Sel, paint: { from: number; to: number; color: string } | null, ghost: { x: number; z: number } | null): void {
    const { w, h, ctx } = sizeCanvas(this.canvas);
    this.w = w;
    this.h = h;
    ctx.fillStyle = themed('#0a0710');
    ctx.fillRect(0, 0, w, h);
    this.grid(ctx);
    const pts = pv.pts, n = pts.length;
    const S = (x: number, z: number) => this.toScreen(x, z);
    // Dégagements (et bas-côtés changés par une zone), puis chaussée, segment par segment.
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const wa = pass ? a.hw : a.hw + 5, wb = pass ? b.hw : b.hw + 5;
        const color = pass ? surfaceColor(a.road) : a.verge >= 0 ? surfaceColor(a.verge) : '#1c2a1a';
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(...S(a.x - a.rx * wa, a.z - a.rz * wa));
        ctx.lineTo(...S(b.x - b.rx * wb, b.z - b.rz * wb));
        ctx.lineTo(...S(b.x + b.rx * wb, b.z + b.rz * wb));
        ctx.lineTo(...S(a.x + a.rx * wa, a.z + a.rz * wa));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    // Zone en cours de peinture, et zone choisie.
    const band = (from: number, to: number, color: string, width: number) => {
      const s0 = pv.posS(from);
      let s1 = pv.posS(to);
      if (s1 <= s0) s1 += pv.length;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let s = s0; s <= s1 + 0.01; s += Math.min(4, s1 - s0 + 0.01)) {
        const q = pv.atS(s);
        if (s === s0) ctx.moveTo(...S(q.x, q.z));
        else ctx.lineTo(...S(q.x, q.z));
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    };
    if (sel?.k === 'zone' && t.zones?.[sel.i]) band(t.zones[sel.i].from, t.zones[sel.i].to, themed('#c2a5fb', 0.9), 5);
    if (paint) band(paint.from, paint.to, paint.color, Math.max(6, pts[0].hw * this.k * 1.6));
    // Ligne centrale.
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(...S(p.x, p.z)) : ctx.moveTo(...S(p.x, p.z))));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    // Départ et sens de la course.
    const p0 = pts[0], hw0 = p0.hw + 2;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(...S(p0.x - p0.rx * hw0, p0.z - p0.rz * hw0));
    ctx.lineTo(...S(p0.x + p0.rx * hw0, p0.z + p0.rz * hw0));
    ctx.stroke();
    const [ax, ay] = S(p0.x + p0.tx * 18, p0.z + p0.tz * 18), ang = Math.atan2(p0.tz, p0.tx);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(ax + Math.cos(ang) * 9, ay + Math.sin(ang) * 9);
    ctx.lineTo(ax + Math.cos(ang + 2.4) * 8, ay + Math.sin(ang + 2.4) * 8);
    ctx.lineTo(ax + Math.cos(ang - 2.4) * 8, ay + Math.sin(ang - 2.4) * 8);
    ctx.fill();
    ctx.font = '600 12px Geist Variable, sans-serif';
    const [lx, ly] = S(p0.x - p0.rx * (hw0 + 6), p0.z - p0.rz * (hw0 + 6));
    ctx.fillText('Départ', lx - 18, ly);
    // Reliefs : étendue le long de la piste et repère au centre.
    (t.features ?? []).forEach((f, i) => {
      const s = pv.posS(f.at), on = sel?.k === 'feature' && sel.i === i;
      ctx.strokeStyle = on ? themed('#c2a5fb') : 'rgba(255,179,71,0.75)';
      ctx.lineWidth = on ? 4 : 3;
      ctx.beginPath();
      for (let d = -f.length / 2; d <= f.length / 2 + 0.01; d += 2) {
        const q = pv.atS(s + d), side = q.hw + 1.5;
        const [x, y] = S(q.x + q.rx * side, q.z + q.rz * side);
        if (d === -f.length / 2) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const q = pv.atS(s);
      const [x, y] = S(q.x, q.z);
      ctx.fillStyle = on ? themed('#c2a5fb') : FEATURE_MARK;
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 8, y + 6);
      ctx.lineTo(x - 8, y + 6);
      ctx.closePath();
      ctx.fill();
      if (this.k > 0.6 || on) {
        ctx.fillStyle = '#fff';
        ctx.fillText(FEATURE_NAMES[f.kind], x + 11, y + 4);
      }
    });
    // Objets.
    (t.props ?? []).forEach((pr, i) => {
      const p = propPoint(pv, pr.at, pr.offset), [x, y] = S(p.x, p.z), on = sel?.k === 'prop' && sel.i === i;
      const r = Math.max(4, (pr.size ?? 1) * this.k * 0.9);
      ctx.fillStyle = PROP_COLORS[pr.kind];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = on ? themed('#c2a5fb') : '#000';
      ctx.lineWidth = on ? 3 : 1.5;
      ctx.stroke();
    });
    // Croisements impossibles.
    for (const c of pv.crossings) {
      const [x, y] = S(c.x, c.z);
      ctx.strokeStyle = '#ff5a36';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Points du tracé.
    t.nodes.forEach((nd, i) => {
      const [x, y] = S(nd.x, nd.z), on = sel?.k === 'node' && sel.i === i;
      ctx.fillStyle = on ? themed('#c2a5fb') : themed('#0a0710');
      ctx.strokeStyle = on ? '#fff' : themed('#ebe1ff');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, on ? 8 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (on || this.k > 1.2) {
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.font = '11px Geist Variable, sans-serif';
        ctx.fillText(String(i + 1), x + 9, y - 8);
        ctx.font = '600 12px Geist Variable, sans-serif';
      }
    });
    if (ghost) {
      const [x, y] = S(ghost.x, ghost.z);
      ctx.strokeStyle = themed('#c2a5fb');
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.scale(ctx);
  }

  private grid(ctx: CanvasRenderingContext2D): void {
    // Maille de 10, 50, 100, 500 m… selon le zoom.
    const steps = [10, 25, 50, 100, 250, 500, 1000];
    const step = steps.find((s) => s * this.k >= 40) ?? 1000;
    const a = this.toWorld(0, 0), b = this.toWorld(this.w, this.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(a.x / step) * step; x <= b.x; x += step) {
      const [sx] = this.toScreen(x, 0);
      ctx.moveTo(Math.round(sx) + 0.5, 0);
      ctx.lineTo(Math.round(sx) + 0.5, this.h);
    }
    for (let z = Math.floor(a.z / step) * step; z <= b.z; z += step) {
      const [, sy] = this.toScreen(0, z);
      ctx.moveTo(0, Math.round(sy) + 0.5);
      ctx.lineTo(this.w, Math.round(sy) + 0.5);
    }
    ctx.stroke();
  }

  /** Échelle graphique en bas à gauche. */
  private scale(ctx: CanvasRenderingContext2D): void {
    const steps = [5, 10, 25, 50, 100, 250, 500, 1000];
    const m = steps.find((s) => s * this.k >= 70) ?? 1000;
    const x = 16, y = this.h - 18, len = m * this.k;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.lineTo(x + len, y - 5);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '12px Geist Variable, sans-serif';
    ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, x + len + 8, y + 1);
  }

  /** Ce qu'il y a sous le pointeur (px, py en pixels CSS du canevas). */
  hit(t: TrackData, pv: Preview, px: number, py: number): Hit {
    const near = (x: number, z: number, r: number) => {
      const [sx, sy] = this.toScreen(x, z);
      return Math.hypot(sx - px, sy - py) <= r;
    };
    for (let i = t.nodes.length - 1; i >= 0; i--) if (near(t.nodes[i].x, t.nodes[i].z, 11)) return { k: 'node', i };
    const props = t.props ?? [];
    for (let i = props.length - 1; i >= 0; i--) {
      const p = propPoint(pv, props[i].at, props[i].offset);
      if (near(p.x, p.z, Math.max(9, (props[i].size ?? 1) * this.k))) return { k: 'prop', i };
    }
    const feats = t.features ?? [];
    for (let i = feats.length - 1; i >= 0; i--) {
      const q = pv.atS(pv.posS(feats[i].at));
      if (near(q.x, q.z, 11)) return { k: 'feature', i };
    }
    return this.road(pv, px, py);
  }

  /** Endroit de la piste sous le pointeur, en ignorant points, reliefs et objets. */
  road(pv: Preview, px: number, py: number): Extract<Hit, { k: 'road' }> | null {
    const w = this.toWorld(px, py), r = nearestPt(pv, w.x, w.z), q = pv.pts[r.i];
    const reach = q.hw + 6 + 8 / this.k;
    if (r.d > reach) return null;
    return { k: 'road', p: q.p, side: r.side, onRoad: Math.abs(r.side) <= q.hw };
  }
}

export class ProfileView {
  private w = 1;
  private h = 1;
  private lo = 0;
  private hi = 1;
  private length = 1;

  constructor(readonly canvas: HTMLCanvasElement) {}

  private X(s: number): number {
    return 12 + (s / this.length) * (this.w - 24);
  }
  private Y(y: number): number {
    return this.h - 18 - ((y - this.lo) / (this.hi - this.lo)) * (this.h - 34);
  }
  /** Altitude (m) à une hauteur de l'écran. */
  altAt(py: number): number {
    return this.lo + ((this.h - 18 - py) / (this.h - 34)) * (this.hi - this.lo);
  }
  sAt(px: number): number {
    return Math.max(0, Math.min(this.length, ((px - 12) / (this.w - 24)) * this.length));
  }

  draw(t: TrackData, pv: Preview, sel: Sel): void {
    const { w, h, ctx } = sizeCanvas(this.canvas);
    this.w = w;
    this.h = h;
    this.length = pv.length;
    const ys = t.nodes.map((nd) => nd.y);
    const lo = Math.min(pv.lo, ...ys), hi = Math.max(pv.hi, ...ys);
    const pad = Math.max(2, (12 - (hi - lo)) / 2);
    this.lo = lo - pad;
    this.hi = hi + pad;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    // Lignes d'altitude.
    const step = [1, 2, 5, 10, 20, 50, 100].find((s) => ((this.h - 34) * s) / (this.hi - this.lo) >= 22) ?? 100;
    ctx.font = '11px Geist Variable, sans-serif';
    ctx.lineWidth = 1;
    for (let y = Math.ceil(this.lo / step) * step; y <= this.hi; y += step) {
      const sy = Math.round(this.Y(y)) + 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillText(`${y} m`, w - 44, sy - 3);
    }
    // Profil rempli, couleur de la chaussée : un polygone par suite de même matière.
    const pts = pv.pts;
    for (let i = 0; i < pts.length; ) {
      const road = pts[i].road;
      let j = i;
      while (j < pts.length && pts[j].road === road) j++;
      ctx.fillStyle = surfaceColor(road);
      ctx.beginPath();
      ctx.moveTo(this.X(pts[i].s), this.h);
      for (let k = i; k <= j; k++) {
        const q = pts[k % pts.length], s = k === pts.length ? pv.length : q.s;
        ctx.lineTo(this.X(s), this.Y(q.y));
      }
      ctx.lineTo(this.X(j === pts.length ? pv.length : pts[j].s), this.h);
      ctx.fill();
      i = j;
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(this.X(p.s), this.Y(p.y)) : ctx.moveTo(this.X(p.s), this.Y(p.y))));
    ctx.lineTo(this.X(pv.length), this.Y(pts[0].y));
    ctx.stroke();
    // Reliefs.
    (t.features ?? []).forEach((f, i) => {
      const s = pv.posS(f.at), on = sel?.k === 'feature' && sel.i === i;
      const x = this.X(s), top = this.Y(pv.atS(s).y + Math.max(0, featureHeight(f, 0)));
      ctx.fillStyle = on ? themed('#c2a5fb') : FEATURE_MARK;
      ctx.beginPath();
      ctx.moveTo(x, top - 14);
      ctx.lineTo(x + 6, top - 4);
      ctx.lineTo(x - 6, top - 4);
      ctx.fill();
    });
    // Points du tracé : altitude demandée (le profil est ensuite lissé).
    t.nodes.forEach((nd, i) => {
      const x = this.X(pv.nodeS[i]), y = this.Y(nd.y), on = sel?.k === 'node' && sel.i === i;
      ctx.strokeStyle = on ? themed('#c2a5fb') : themed('#ebe1ff', 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, this.h);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = on ? themed('#c2a5fb') : themed('#0a0710');
      ctx.strokeStyle = on ? '#fff' : themed('#ebe1ff');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, on ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('Départ', 12, h - 4);
    const km = pv.length / 1000;
    ctx.fillText(`${km.toFixed(2).replace('.', ',')} km`, w - 60, h - 4);
  }

  /** Point du tracé sous le pointeur, ou −1. */
  hitNode(t: TrackData, pv: Preview, px: number, py: number): number {
    let best = -1, bd = 14;
    t.nodes.forEach((nd, i) => {
      const d = Math.hypot(this.X(pv.nodeS[i]) - px, this.Y(nd.y) - py);
      if (d < bd) (bd = d), (best = i);
    });
    if (best >= 0) return best;
    // Sinon, le point le plus proche en abscisse (clic sur sa ligne).
    t.nodes.forEach((_, i) => {
      const d = Math.abs(this.X(pv.nodeS[i]) - px);
      if (d < 6 && (best < 0 || d < bd)) (bd = d), (best = i);
    });
    return best;
  }
}
