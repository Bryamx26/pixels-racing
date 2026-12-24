import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KERB_WIDTH, ROAD_WIDTH, WALL_DIST } from '../../shared/constants';
import { mulberry32, wrapAngle } from '../../shared/math';
import { PIT } from '../../shared/race/race';
import { onBridge, wrapIdx, type Track } from '../../shared/track/track';
import { BRIDGE_H, zAt } from '../render/iso';
import { buildHeights, waterMaskOf, type Heights } from './heights';

/**
 * Décor 3D d'un circuit, construit une fois par course : terrain à facettes, chaussée,
 * barrières (rubalise, rail, pneus ou béton selon le décor), arbres, rochers, spectateurs,
 * immeubles, eau, arche de départ, ciel et montagnes au loin.
 */

export type Look = 'circuit' | 'forest' | 'snow' | 'coast' | 'city';

export interface Palette {
  sky: [string, string];
  fog: string;
  ground: string[];
  verge: string[];
  road: string[];
  rock: string;
  sun: string;
  hemiSky: string;
  hemiGround: string;
  dust: string;
}

export const PALETTES: Record<Look, Palette> = {
  circuit: { sky: ['#4f9be8', '#cfe6f7'], fog: '#cfe2ee', ground: ['#5fa443', '#549a3c', '#68ad48'], verge: ['#4f8f37', '#5a9a3e'], road: ['#4b4b52', '#47474e', '#504f57'], rock: '#8b8b86', sun: '#fff1d6', hemiSky: '#cfe6ff', hemiGround: '#55733a', dust: '#bfc4b0' },
  forest: { sky: ['#5c9fe0', '#e9dcc0'], fog: '#e3d8bf', ground: ['#86aa3c', '#7aa236', '#93b345', '#6f9631'], verge: ['#9a7a45', '#8a6c3c', '#7f8a3a'], road: ['#b8743c', '#ad6c36', '#c27f45', '#a56431'], rock: '#9b9284', sun: '#ffe7c0', hemiSky: '#d6e6ff', hemiGround: '#6b5a33', dust: '#c99a62' },
  snow: { sky: ['#6a9fd4', '#e8eef5'], fog: '#e4ebf3', ground: ['#f1f5fa', '#e6edf5', '#dce5ef'], verge: ['#e8eef5', '#d9e2ec'], road: ['#d3dbe5', '#ccd5df', '#d8dfe8', '#c4cdd8'], rock: '#7d8590', sun: '#fff6ea', hemiSky: '#dbe8ff', hemiGround: '#9aa6b6', dust: '#ffffff' },
  coast: { sky: ['#3f93e6', '#d9ecf7'], fog: '#d4e7f2', ground: ['#97ae52', '#8aa449', '#a3b75d', '#b8b26a'], verge: ['#9aa357', '#a8a764'], road: ['#55565d', '#505158', '#5a5b62'], rock: '#a89b88', sun: '#fff0d2', hemiSky: '#d2e8ff', hemiGround: '#7a7448', dust: '#d9cfae' },
  city: { sky: ['#5a8fd0', '#dfe3ea'], fog: '#d8dde5', ground: ['#8d929b', '#868b94', '#959aa2'], verge: ['#9da2aa', '#a6aab1'], road: ['#45464d', '#414249', '#4a4b52'], rock: '#8b8b86', sun: '#fff0dc', hemiSky: '#dfe8ff', hemiGround: '#6d6a66', dust: '#c8c8cc' },
};

export function lookOf(t: Track): Look {
  const th = t.def.theme;
  return th === 'forest' || th === 'snow' || th === 'coast' || th === 'city' ? th : 'circuit';
}

export interface TrackScene {
  group: THREE.Group;
  heights: Heights;
  look: Look;
  palette: Palette;
  /** Taille du terrain (pour le cadrage des ombres et de la caméra). */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  dispose(): void;
}

const col = (c: string) => new THREE.Color(c);

/** Géométrie non indexée à couleurs par face (aspect « low poly »). */
class FaceBuilder {
  pos: number[] = [];
  colr: number[] = [];
  tri(a: number[], b: number[], c: number[], k: THREE.Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colr.push(k.r, k.g, k.b);
  }
  quad(a: number[], b: number[], c: number[], d: number[], k: THREE.Color): void {
    // a-b en bas, c-d en haut (a→b→d→c).
    this.tri(a, b, d, k);
    this.tri(a, d, c, k);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colr, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Colore une géométrie d'une seule couleur (avant fusion). */
function tint(g: THREE.BufferGeometry, c: string): THREE.BufferGeometry {
  const g2 = g.index ? g.toNonIndexed() : g;
  const k = col(c);
  const n = g2.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = k.r), (a[i * 3 + 1] = k.g), (a[i * 3 + 2] = k.b);
  g2.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g2.deleteAttribute('uv');
  return g2;
}

const moved = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
};

// ---------- Modèles du décor ----------
function pineGeo(snow: boolean): THREE.BufferGeometry {
  const parts = [tint(moved(new THREE.CylinderGeometry(1.6, 2.2, 14, 5), 0, 7, 0), '#6b4a2b')];
  const layers = [
    [16, 22, 12],
    [12.5, 18, 26],
    [8.5, 15, 38],
  ];
  layers.forEach(([r, h, y], k) => parts.push(tint(moved(new THREE.ConeGeometry(r, h, 7), 0, y, 0), snow && k > 0 ? (k === 2 ? '#f4f8fc' : '#dfe9f2') : k === 1 ? '#2f6b34' : '#2a6230')));
  if (snow) parts.push(tint(moved(new THREE.ConeGeometry(17, 5, 7), 0, 15, 0), '#eef4fa'));
  return mergeGeometries(parts)!;
}

function broadleafGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    tint(moved(new THREE.CylinderGeometry(1.6, 2.4, 16, 5), 0, 8, 0), '#6e4c2c'),
    tint(moved(new THREE.IcosahedronGeometry(15, 0), 0, 26, 0, 1, 0.85, 1), '#5c9a35'),
    tint(moved(new THREE.IcosahedronGeometry(10, 0), 7, 34, 3), '#69a83c'),
  ])!;
}

function umbrellaPineGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    tint(moved(new THREE.CylinderGeometry(1.4, 2.2, 30, 5), 0, 15, 0), '#7a5634'),
    tint(moved(new THREE.IcosahedronGeometry(16, 0), 0, 34, 0, 1.3, 0.45, 1.3), '#4d7f35'),
  ])!;
}

function rockGeo(): THREE.BufferGeometry {
  return tint(moved(new THREE.DodecahedronGeometry(10, 0), 0, 3, 0, 1, 0.6, 1), '#ffffff');
}

function bushGeo(): THREE.BufferGeometry {
  return tint(moved(new THREE.IcosahedronGeometry(7, 0), 0, 4, 0, 1.2, 0.8, 1), '#ffffff');
}

/** Spectateur : jambes, buste (teinté par instance), bras levés pour certains. */
function personBodyGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    tint(moved(new THREE.BoxGeometry(3.2, 7, 2.2), 0, 3.5, 0), '#2b2f3a'),
    tint(moved(new THREE.BoxGeometry(4, 7, 2.6), 0, 10.5, 0), '#ffffff'),
    tint(moved(new THREE.BoxGeometry(1.2, 6, 1.2), -2.6, 15, 0), '#ffffff'),
    tint(moved(new THREE.BoxGeometry(1.2, 6, 1.2), 2.6, 15, 0), '#ffffff'),
  ])!;
}

function personHeadGeo(): THREE.BufferGeometry {
  return tint(moved(new THREE.BoxGeometry(2.8, 3, 2.8), 0, 15.6, 0), '#e9b98f');
}

function personHatGeo(): THREE.BufferGeometry {
  return tint(moved(new THREE.BoxGeometry(3.1, 1.2, 3.1), 0, 17.6, 0), '#ffffff');
}

const vertexMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function instanced(geo: THREE.BufferGeometry, items: { x: number; y: number; z: number; s: number; r: number; c?: THREE.Color; sy?: number }[], shadow = true): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, vertexMat(), Math.max(1, items.length));
  m.count = items.length;
  const o = new THREE.Object3D();
  items.forEach((it, k) => {
    o.position.set(it.x, it.y, it.z);
    o.rotation.set(0, it.r, 0);
    o.scale.set(it.s, it.s * (it.sy ?? 1), it.s);
    o.updateMatrix();
    m.setMatrixAt(k, o.matrix);
    if (it.c) m.setColorAt(k, it.c);
  });
  m.castShadow = shadow;
  m.receiveShadow = false;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  return m;
}

// ---------- Construction ----------
/** `detail` (0..1) : densité du décor (réduite sur mobile). */
export function buildTrackScene(t: Track, detail = 1): TrackScene {
  const look = lookOf(t);
  const pal = PALETTES[look];
  const hts = buildHeights(t);
  const rnd = mulberry32(t.def.seed * 13 + 5);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const add = <T extends THREE.Object3D>(o: T): T => {
    group.add(o);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry) disposables.push(m.geometry);
      if (m.material) disposables.push(...([] as THREE.Material[]).concat(m.material));
    });
    return o;
  };
  const W = t.def.width, H = t.def.height;
  const M = 1400;
  const bounds = { x0: -M, y0: -M, x1: W + M, y1: H + M };
  const R = ROAD_WIDTH / 2;
  const dirt = look === 'forest' || look === 'snow';
  const wet = waterMaskOf(t);

  // ----- Terrain -----
  {
    const S = Math.max(40, Math.ceil(Math.max(W, H) + 2 * M) / 200);
    const nx = Math.ceil((bounds.x1 - bounds.x0) / S), ny = Math.ceil((bounds.y1 - bounds.y0) / S);
    const hs = new Float32Array((nx + 1) * (ny + 1));
    const jit = (i: number, j: number) => {
      // Décalage pseudo-aléatoire des sommets (facettes irrégulières), nul près de la route.
      const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
      return (h - Math.floor(h) - 0.5) * S * 0.5;
    };
    const vx = new Float32Array((nx + 1) * (ny + 1)), vy = new Float32Array((nx + 1) * (ny + 1));
    const dist = new Float32Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        let x = bounds.x0 + i * S, y = bounds.y0 + j * S;
        const near = hts.nearest(x, y);
        if (near.d > WALL_DIST + 60) (x += jit(i, j)), (y += jit(j, i));
        vx[k] = x;
        vy[k] = y;
        hs[k] = hts.ground(x, y);
        dist[k] = hts.nearest(x, y).d;
      }
    }
    const fb = new FaceBuilder();
    const ground = pal.ground.map(col), verge = pal.verge.map(col), rock = col(pal.rock);
    const sand = col('#e3cf98'), seabed = col('#c9b98a'), riverbed = col('#6d7f6a');
    const faceColor = (ks: number[]) => {
      let cx = 0, cy = 0, h = 0, d = 0;
      let hmin = Infinity, hmax = -Infinity;
      for (const k of ks) {
        cx += vx[k] / 3;
        cy += vy[k] / 3;
        h += hs[k] / 3;
        d += dist[k] / 3;
        hmin = Math.min(hmin, hs[k]);
        hmax = Math.max(hmax, hs[k]);
      }
      const steep = (hmax - hmin) / S;
      if (hts.water !== null && h < hts.water + 3) return look === 'coast' ? (h < hts.water - 4 ? seabed : sand) : riverbed;
      if (look === 'coast' && h < hts.water! + 14 && cy > H - 420) return sand;
      if (steep > (look === 'snow' ? 0.9 : 0.6)) return rock.clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
      if (d < WALL_DIST + 30) return pick(verge);
      const c = pick(ground).clone();
      if (look === 'city' && wet(cx, cy) <= 0) {
        // Parc en herbe, sinon trottoirs et places.
        const park = t.def.park && inPoly(cx, cy, t.def.park);
        if (park) return pick(PALETTES.circuit.ground.map(col));
      }
      return c.offsetHSL(0, 0, (rnd() - 0.5) * 0.04);
    };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        const P = (k: number) => [vx[k], hs[k], vy[k]];
        // Diagonale alternée (motif en losanges).
        if ((i + j) % 2) {
          fb.tri(P(a), P(c), P(b), faceColor([a, c, b]));
          fb.tri(P(b), P(c), P(d), faceColor([b, c, d]));
        } else {
          fb.tri(P(a), P(c), P(d), faceColor([a, c, d]));
          fb.tri(P(a), P(d), P(b), faceColor([a, d, b]));
        }
      }
    }
    const mesh = new THREE.Mesh(fb.geometry(), vertexMat());
    mesh.receiveShadow = true;
    add(mesh);
  }

  // ----- Eau -----
  if (hts.water !== null) {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.x1 - bounds.x0 + 8000, bounds.y1 - bounds.y0 + 8000),
      new THREE.MeshLambertMaterial({ color: look === 'coast' ? '#2b8fc4' : '#3f86a8', transparent: true, opacity: 0.88 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set((bounds.x0 + bounds.x1) / 2, hts.water, (bounds.y0 + bounds.y1) / 2);
    water.receiveShadow = true;
    add(water);
  }

  // ----- Chaussée -----
  const n = t.n;
  const elevated = (i: number) => zAt(t, i) > 0.5;
  {
    const fb = new FaceBuilder();
    const roadC = pal.road.map(col);
    const vergeC = pal.verge.map(col);
    const kerbR = col('#d8262e'), kerbW = col('#f4f4f4');
    const concrete = col('#a7a39b');
    const edges = [-WALL_DIST - 2, -R - KERB_WIDTH, -R, -R / 2, 0, R / 2, R, R + KERB_WIDTH, WALL_DIST + 2];
    const P = (i: number, off: number, lift = 0.5) => {
      const k = wrapIdx(t, i);
      return [t.xs[k] - t.tys[k] * off, hts.road[k] + lift, t.ys[k] + t.txs[k] * off];
    };
    for (let i = 0; i < n; i++) {
      const up = elevated(i) || elevated(i + 1);
      for (let e = 0; e + 1 < edges.length; e++) {
        const a = edges[e], b = edges[e + 1];
        const mid = (a + b) / 2;
        let c: THREE.Color;
        if (Math.abs(mid) > R + KERB_WIDTH) {
          if (!up) continue; // bas-côté : le terrain aplani suffit
          c = concrete;
        } else if (Math.abs(mid) > R) {
          // Vibreurs (circuits) ; sur la terre, bord plus sombre entre route et herbe.
          c = dirt ? roadC[roadC.length - 1].clone().lerp(vergeC[0], 0.5) : look === 'coast' || look === 'city' ? roadC[1] : Math.floor(i / 3) % 2 ? kerbR : kerbW;
        } else {
          c = roadC[Math.floor(rnd() * roadC.length)];
          // Ornières plus sombres au centre des voies (terre, neige).
          if (dirt && Math.abs(Math.abs(mid) - R * 0.5) < R * 0.3 && rnd() < 0.5) c = c.clone().offsetHSL(0, 0, -0.035);
        }
        fb.quad(P(i, a), P(i, b), P(i + 1, a), P(i + 1, b), c);
      }
      // Tablier du pont et rampes : flancs jusqu'au sol.
      if (up) {
        for (const side of [-1, 1]) {
          const off = side * (WALL_DIST + 2);
          const top0 = P(i, off), top1 = P(i + 1, off);
          const b0 = [...top0], b1 = [...top1];
          const k0 = wrapIdx(t, i), k1 = wrapIdx(t, i + 1);
          b0[1] = hts.base[k0] - 4;
          b1[1] = hts.base[k1] - 4;
          // Au-dessus de la route du dessous : pas de mur, une poutre.
          if (onBridge(t, k0) && zAt(t, k0) >= BRIDGE_H - 0.5) (b0[1] = top0[1] - 6), (b1[1] = top1[1] - 6);
          if (side < 0) fb.quad(b0, b1, top0, top1, concrete);
          else fb.quad(b1, b0, top1, top0, concrete);
        }
      }
    }
    const mesh = new THREE.Mesh(fb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    add(mesh);

    // Marquages : 4 voies en pointillés (asphalte), lignes de rive pleines (corniche, ville).
    if (!dirt) {
      const mk = new FaceBuilder();
      const white = col('#f2f2ee'), yellow = col('#f2c230');
      for (let i = 0; i < n; i++) {
        const lines: [number, number, THREE.Color][] = [];
        if (Math.floor(i / 3) % 2 === 0) for (const o of [-R / 2, 0, R / 2]) lines.push([o - 0.9, o + 0.9, look === 'coast' && o === 0 ? yellow : white]);
        if (look === 'coast' || look === 'city') for (const s of [-1, 1]) lines.push([s * (R - 3.5) - 1, s * (R - 3.5) + 1, white]);
        for (const [a, b, c] of lines) fb2(mk, P, i, a, b, c, 0.75);
      }
      // Ligne de départ en damier.
      const chk = [col('#111114'), col('#f6f6f6')];
      for (let r = 0; r < 2; r++) {
        for (let q = 0; q < 14; q++) {
          const a = -R + (q * ROAD_WIDTH) / 14, b = a + ROAD_WIDTH / 14;
          const p = (off: number, s: number) => {
            const k = 0;
            const along = (r + s) * 4 - 4;
            return [t.xs[k] - t.tys[k] * off + t.txs[k] * along, hts.road[k] + 0.8, t.ys[k] + t.txs[k] * off + t.tys[k] * along];
          };
          mk.quad(p(a, 0), p(b, 0), p(a, 1), p(b, 1), chk[(q + r) % 2]);
        }
      }
      const m2 = new THREE.Mesh(mk.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
      m2.receiveShadow = true;
      add(m2);
    } else {
      // Ligne de départ peinte sur la terre.
      const mk = new FaceBuilder();
      const k = 0;
      const p = (off: number, along: number) => [t.xs[k] - t.tys[k] * off + t.txs[k] * along, hts.road[k] + 0.8, t.ys[k] + t.txs[k] * off + t.tys[k] * along];
      mk.quad(p(-R, -2), p(R, -2), p(-R, 2), p(R, 2), col('#f4f4f4'));
      add(new THREE.Mesh(mk.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
    }

    // Stands : bande jaune hachurée sur le bas-côté droit avant la ligne.
    const pit = new FaceBuilder();
    const yel = col('#f2c230'), blk = col('#2a2a2e');
    for (let i = PIT.from; i < PIT.to; i++) pit.quad(P(i, PIT.minLat, 0.7), P(i, PIT.maxLat - 4, 0.7), P(i + 1, PIT.minLat, 0.7), P(i + 1, PIT.maxLat - 4, 0.7), Math.floor(i / 2) % 2 ? yel : blk);
    add(new THREE.Mesh(pit.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  }

  // ----- Barrières -----
  {
    const fb = new FaceBuilder();
    const posts: { x: number; y: number; z: number; s: number; r: number; c?: THREE.Color }[] = [];
    const P = (i: number, off: number, h: number) => {
      const k = wrapIdx(t, i);
      return [t.xs[k] - t.tys[k] * off, hts.road[k] + h, t.ys[k] + t.txs[k] * off];
    };
    const red = col('#d8262e'), white = col('#f4f4f4'), grey = col('#b9bcc2'), black = col('#1e1e22'), conc = col('#c8c4bb');
    const style = dirt ? 'tape' : look === 'coast' ? 'rail' : look === 'city' ? 'concrete' : 'tyres';
    for (const side of [-1, 1]) {
      const off = side * (WALL_DIST + 1);
      for (let i = 0; i < n; i++) {
        if (style === 'tape') {
          if (i % 4 === 0) {
            const [x, y, z] = P(i, off, 0);
            posts.push({ x, y, z, s: 1, r: 0, c: col('#7a5a36') });
          }
          const c = Math.floor(i / 2) % 2 ? red : white;
          const sag = (u: number) => 9 - Math.sin(((i % 4) + u) / 4 * Math.PI) * 1.2;
          fb.quad(P(i, off, sag(0) - 1.4), P(i + 1, off, sag(1) - 1.4), P(i, off, sag(0)), P(i + 1, off, sag(1)), c);
        } else if (style === 'rail') {
          if (i % 3 === 0) {
            const [x, y, z] = P(i, off + side * 1.5, 0);
            posts.push({ x, y, z, s: 0.8, r: 0, c: col('#8d9096') });
          }
          fb.quad(P(i, off, 4), P(i + 1, off, 4), P(i, off, 9), P(i + 1, off, 9), grey);
          fb.quad(P(i, off, 9), P(i + 1, off, 9), P(i, off + side * 1.5, 9), P(i + 1, off + side * 1.5, 9), grey);
        } else {
          const h = style === 'concrete' ? 12 : 9;
          const c = style === 'concrete' ? (Math.floor(i / 4) % 2 ? red : conc) : i % 2 ? black : Math.floor(i / 2) % 4 === 0 ? red : white;
          fb.quad(P(i, off, 0), P(i + 1, off, 0), P(i, off, h), P(i + 1, off, h), c);
          fb.quad(P(i, off, h), P(i + 1, off, h), P(i, off + side * 6, h), P(i + 1, off + side * 6, h), c);
          fb.quad(P(i, off + side * 6, h), P(i + 1, off + side * 6, h), P(i, off + side * 6, -2), P(i + 1, off + side * 6, -2), c);
        }
      }
    }
    const mesh = new THREE.Mesh(fb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    add(mesh);
    if (posts.length) add(instanced(tint(moved(new THREE.BoxGeometry(1.2, 11, 1.2), 0, 5.5, 0), '#ffffff'), posts));
  }

  // ----- Pont : piliers -----
  if (t.bridge) {
    const pil: { x: number; y: number; z: number; s: number; r: number; sy?: number }[] = [];
    for (let i = t.bridge[0]; i <= t.bridge[1]; i += 5) {
      for (const side of [-1, 1]) {
        const off = side * (WALL_DIST - 6);
        const x = t.xs[i] - t.tys[i] * off, y = t.ys[i] + t.txs[i] * off;
        const under = hts.nearest(x, y);
        // Pas de pilier sur la route du dessous.
        let blocked = false;
        if (t.under) for (let u = t.under[0] - 6; u <= t.under[1] + 6; u++) {
          const k = wrapIdx(t, u);
          if (Math.hypot(t.xs[k] - x, t.ys[k] - y) < WALL_DIST + 8) blocked = true;
        }
        if (blocked || under.d > 1e8) continue;
        const top = hts.road[i];
        const bottom = hts.base[i] - 4;
        pil.push({ x, y: bottom, z: y, s: 1, r: -Math.atan2(t.tys[i], t.txs[i]), sy: (top - bottom) / 10 });
      }
    }
    add(instanced(tint(moved(new THREE.BoxGeometry(8, 10, 8), 0, 5, 0), '#b4afa6'), pil));
  }

  // ----- Arche de départ -----
  {
    const k = 0;
    const tx = t.txs[k], ty = t.tys[k];
    const arch = new THREE.Group();
    const cx = t.xs[k], cz = t.ys[k], cy = hts.road[k];
    const pillarMat = new THREE.MeshLambertMaterial({ color: '#7a1420', flatShading: true });
    const off = WALL_DIST - 10;
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(10, 70, 10), pillarMat);
      p.position.set(-ty * off * side, 35, tx * off * side);
      p.castShadow = true;
      arch.add(p);
      for (const yy of [18, 44]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(10.6, 3, 10.6), new THREE.MeshLambertMaterial({ color: '#f2c230' }));
        band.position.set(-ty * off * side, yy, tx * off * side);
        arch.add(band);
      }
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * off + 10, 16, 3), [pillarMat, pillarMat, pillarMat, pillarMat, bannerMat(), bannerMat()]);
    banner.position.set(0, 66, 0);
    banner.rotation.y = -Math.atan2(ty, tx) + Math.PI / 2;
    banner.castShadow = true;
    arch.add(banner);
    arch.position.set(cx, cy, cz);
    add(arch);
  }

  // ----- Décor : arbres, rochers, buissons, immeubles -----
  const freeAt = (x: number, y: number, clear: number) => {
    const { d } = hts.nearest(x, y);
    if (d < WALL_DIST + clear) return false;
    if (wet(x, y) > 0) return false;
    if (hts.water !== null && hts.ground(x, y) < hts.water + 4) return false;
    return true;
  };
  const scatter = (count: number, clear: number, region = 1) => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let k = 0; k < count * 3 && out.length < count; k++) {
      const x = bounds.x0 + M * (1 - region) + rnd() * (bounds.x1 - bounds.x0 - 2 * M * (1 - region));
      const y = bounds.y0 + M * (1 - region) + rnd() * (bounds.y1 - bounds.y0 - 2 * M * (1 - region));
      if (!freeAt(x, y, clear)) continue;
      out.push({ x, y: hts.ground(x, y) - 1, z: y });
    }
    return out;
  };
  const shade = (base: string, v: number) => col(base).offsetHSL((rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * v);
  const trees = (geo: THREE.BufferGeometry, count: number, clear: number, s0: number, s1: number) => {
    const items = scatter(Math.round(count * detail), clear).map((p) => ({ ...p, s: s0 + rnd() * (s1 - s0), r: rnd() * 6.28, c: shade('#ffffff', 0.18) }));
    if (items.length) add(instanced(geo, items));
  };
  const rocks = (count: number) => {
    const items = scatter(Math.round(count * detail), 30).map((p) => ({ ...p, s: 0.5 + rnd() * 1.6, r: rnd() * 6.28, c: shade(pal.rock, 0.12) }));
    if (items.length) add(instanced(rockGeo(), items));
  };
  const bushes = (count: number, base: string) => {
    const items = scatter(Math.round(count * detail), 22).map((p) => ({ ...p, s: 0.7 + rnd() * 0.9, r: rnd() * 6.28, c: shade(base, 0.12) }));
    if (items.length) add(instanced(bushGeo(), items, false));
  };
  switch (look) {
    case 'forest':
      trees(pineGeo(false), 2400, 36, 1.1, 2.1);
      trees(broadleafGeo(), 500, 40, 1, 1.6);
      bushes(700, '#5f8f2e');
      rocks(160);
      break;
    case 'snow':
      trees(pineGeo(true), 1900, 36, 1.1, 2.2);
      rocks(260);
      break;
    case 'coast':
      trees(umbrellaPineGeo(), 420, 40, 1, 1.5);
      bushes(600, '#6f8f3a');
      rocks(320);
      break;
    case 'circuit':
      trees(broadleafGeo(), 900, 60, 1, 1.7);
      trees(pineGeo(false), 300, 60, 1, 1.6);
      bushes(400, '#4f8f37');
      break;
    case 'city': {
      // Immeubles sur une grille, hors du parc et de la rivière.
      const blocks: { x: number; y: number; z: number; s: number; r: number; c: THREE.Color; sy: number }[] = [];
      const roofs: typeof blocks = [];
      const colors = ['#c9b8a0', '#a7b4c2', '#d8d2c4', '#9c8f86', '#b9a48e', '#8fa0b3', '#e0c9a8', '#7d8792'];
      for (let y = bounds.y0 + 200; y < bounds.y1 - 200; y += 190) {
        for (let x = bounds.x0 + 200; x < bounds.x1 - 200; x += 190) {
          const px = x + (rnd() - 0.5) * 30, py = y + (rnd() - 0.5) * 30;
          if (!freeAt(px, py, 120)) continue;
          if (t.def.park && inPoly(px, py, t.def.park)) continue;
          const hgt = 50 + rnd() ** 2 * 330 * (1 - Math.min(1, Math.hypot(px - W / 2, py - H / 2) / (W * 0.9)) * 0.5);
          const s = 9 + rnd() * 4;
          blocks.push({ x: px, y: hts.ground(px, py) - 2, z: py, s, r: 0, c: col(pick(colors)), sy: hgt / (s * 10) });
          if (rnd() < 0.6) roofs.push({ x: px + (rnd() - 0.5) * 30, y: hts.ground(px, py) + hgt - 2, z: py + (rnd() - 0.5) * 30, s: 2.5 + rnd() * 2, r: 0, c: col('#6b6f76'), sy: 1 });
        }
      }
      add(instanced(windowBox(), blocks));
      if (roofs.length) add(instanced(tint(moved(new THREE.BoxGeometry(10, 10, 10), 0, 5, 0), '#ffffff'), roofs));
      // Arbres du parc.
      if (t.def.park) {
        const park = t.def.park;
        const items: { x: number; y: number; z: number; s: number; r: number; c: THREE.Color }[] = [];
        for (let k = 0; k < 1500 && items.length < 260; k++) {
          const x = rnd() * W, y = rnd() * H;
          if (!inPoly(x, y, park) || !freeAt(x, y, 40)) continue;
          items.push({ x, y: hts.ground(x, y) - 1, z: y, s: 1 + rnd() * 0.6, r: rnd() * 6.28, c: shade('#ffffff', 0.18) });
        }
        if (items.length) add(instanced(broadleafGeo(), items));
      }
      break;
    }
  }

  // ----- Spectateurs dans les virages et au départ -----
  {
    const spots: { i: number; side: number; count: number }[] = [{ i: 0, side: 1, count: 22 }, { i: 0, side: -1, count: 22 }];
    let lastI = -999;
    for (let i = 0; i < n; i++) {
      const k = wrapIdx(t, i + 6), k0 = wrapIdx(t, i - 6);
      const turn = wrapAngle(Math.atan2(t.tys[k], t.txs[k]) - Math.atan2(t.tys[k0], t.txs[k0]));
      if (Math.abs(turn) > 0.5 && i - lastI > 70 && !elevated(i)) {
        // Le public se tient à l'extérieur du virage.
        spots.push({ i, side: turn > 0 ? -1 : 1, count: 8 + Math.floor(rnd() * 10) });
        lastI = i;
      }
    }
    const bodies: { x: number; y: number; z: number; s: number; r: number; c: THREE.Color }[] = [];
    const heads: typeof bodies = [];
    const shirts = ['#d8262e', '#f2c230', '#1c4fd8', '#2a9d4a', '#f07b1c', '#ffffff', '#8a3ad8', '#13a3b8'];
    for (const s of spots) {
      for (let q = 0; q < s.count; q++) {
        const i = wrapIdx(t, s.i + Math.round((rnd() - 0.5) * 22));
        const off = s.side * (WALL_DIST + 12 + rnd() * 34);
        const x = t.xs[i] - t.tys[i] * off, y = t.ys[i] + t.txs[i] * off;
        if (!freeAt(x, y, 8)) continue;
        // Tourné vers la route.
        const face = Math.atan2(-t.txs[i] * s.side, t.tys[i] * s.side);
        const base = { x, y: hts.ground(x, y) - 0.5, z: y, s: 1 + rnd() * 0.25, r: face + (rnd() - 0.5) * 0.8 };
        bodies.push({ ...base, c: col(pick(shirts)) });
        heads.push({ ...base, c: col(pick(shirts)) });
      }
    }
    if (bodies.length) {
      add(instanced(personBodyGeo(), bodies));
      add(instanced(personHeadGeo(), heads.map((h) => ({ ...h, c: col('#ffffff').offsetHSL(0, 0, -rnd() * 0.3) }))));
      add(instanced(personHatGeo(), heads));
    }
  }

  // ----- Montagnes au loin -----
  {
    const items: { x: number; y: number; z: number; s: number; r: number; c: THREE.Color; sy: number }[] = [];
    const cx = W / 2, cy = H / 2;
    const R0 = Math.max(W, H) / 2 + M + 900;
    const count = 46;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + rnd() * 0.1;
      const r = R0 + rnd() * 900;
      const s = 50 + rnd() * 60;
      items.push({ x: cx + Math.cos(a) * r, y: -60, z: cy + Math.sin(a) * r, s, r: rnd() * 6, c: col(look === 'snow' ? '#c9d6e6' : look === 'coast' && Math.sin(a) > 0.3 ? '#9fc3dc' : '#8fa8a0').offsetHSL(0, 0, (rnd() - 0.5) * 0.08), sy: 0.6 + rnd() * 0.9 });
    }
    const geo = mergeGeometries([tint(moved(new THREE.ConeGeometry(10, 12, 6), 0, 6, 0), '#ffffff')])!;
    if (look !== 'coast') add(instanced(geo, items, false));
    else add(instanced(geo, items.filter((it) => it.z < cy + R0 * 0.2), false));
  }

  return {
    group,
    heights: hts,
    look,
    palette: pal,
    bounds,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/** Bande de marquage (quadrilatère au ras de la chaussée). */
function fb2(fb: FaceBuilder, P: (i: number, off: number, lift?: number) => number[], i: number, a: number, b: number, c: THREE.Color, lift: number): void {
  fb.quad(P(i, a, lift), P(i, b, lift), P(i + 1, a, lift), P(i + 1, b, lift), c);
}

function inPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Immeuble : boîte à étages (bandes de fenêtres plus sombres). */
function windowBox(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [tint(moved(new THREE.BoxGeometry(10, 10, 10), 0, 5, 0), '#ffffff')];
  for (let f = 1; f < 10; f += 1.6) parts.push(tint(moved(new THREE.BoxGeometry(10.15, 0.55, 10.15), 0, f, 0), '#5b6878'));
  return mergeGeometries(parts)!;
}

let bannerTex: THREE.CanvasTexture | null = null;
function bannerMat(): THREE.MeshBasicMaterial {
  if (!bannerTex) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#7a1420';
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#f2c230';
    g.fillRect(0, 0, 512, 6);
    g.fillRect(0, 58, 512, 6);
    g.font = 'bold 40px "Press Start 2P", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText('PIXELS RACING', 256, 34);
    bannerTex = new THREE.CanvasTexture(c);
    bannerTex.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshBasicMaterial({ map: bannerTex });
}
