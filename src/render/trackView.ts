/**
 * Maillages du circuit : chaussée, vibreurs, herbe, graviers, lignes peintes, terrain,
 * rails de sécurité, arbres, tribunes, passerelle de départ et panneaux de freinage.
 */
import * as THREE from 'three';
import { Surface, SURFACES, type SurfaceId } from '../physics/ground';
import { noise2, roadWear } from '../physics/relief';
import { Circuit, KERB_W, STEP, type Sample } from '../track/circuit';
import { dirtRoadMaterial, roadMaterial, vergeMaterial } from './groundMaterial';
import { seeded, tileFbm } from './noise';
import { bannerTexture, boardTexture, groundTextures, kerbTexture, type GroundTextures } from './textures';
import { biomeOf, lightShaftSpots, placeEnvironment, type Biome } from '../assets/environnement/placement';
import { AssetLibrary, type ModelSource } from '../assets/environnement/loader';
import { EnvironmentLayer } from '../assets/environnement/scatter';
import { settingFor, type Setting } from '../assets/environnement/ambiances';
import { EnvironmentLive } from '../assets/environnement/live';
import { LightShafts } from '../assets/environnement/ambiance/rayons';
import { GrassTufts } from './vegetation';

class Strip {
  pos: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]): void {
    // a-b le long du bord gauche, c-d le long du bord droit.
    const o = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p.x, p.y, p.z);
    this.uv.push(...ua, ...ub, ...uc, ...ud);
    this.idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export interface TrackView {
  group: THREE.Group;
  tufts: GrassTufts;
  /** Textures des sols, partagées avec les traces de pneus. */
  textures: GroundTextures;
  /** Décor de la bibliothèque d'environnement (arbres, rochers, public…), à mettre à jour à chaque image. */
  environment: EnvironmentLayer;
  /** Milieu (forêt, terre, neige, asphalte) de chaque échantillon de piste. */
  biomes: Biome[];
  /** Cadre d'ambiance (forêt, montagne, neige, campagne, collines) : paysage, brume, air. */
  setting: Setting;
  /** Vent, public, lumière sous les arbres, rayons de soleil : à mettre à jour à chaque image. */
  live: EnvironmentLive;
}

/** Trajectoire approchée (corde dans les virages) et gomme déposée, par échantillon. */
function racingLine(c: Circuit): { u: number[]; rubber: number[] } {
  const S = c.samples, N = S.length;
  const avg = (i: number, r: number) => {
    let v = 0;
    for (let k = -r; k <= r; k++) v += S[(i + k + N) % N].curv;
    return v / (2 * r + 1);
  };
  const u: number[] = [], rubber: number[] = [];
  for (let i = 0; i < N; i++) {
    const lim = S[i].hw - 1.6;
    // Corde au milieu du virage, extérieur avant et après : courbure locale moins courbure large.
    const d = avg(i, 8) - 0.75 * avg(i, 38);
    u.push(Math.max(-lim, Math.min(lim, d * 420)));
    // Gomme : dans les virages et dans la zone de freinage qui les précède.
    let ahead = 0;
    for (let k = 0; k < 45; k += 5) ahead = Math.max(ahead, Math.abs(S[(i + k) % N].curv) * (1 - k / 60));
    rubber.push(Math.min(1, 0.22 + ahead * 45));
  }
  return { u, rubber };
}

export function buildTrack(c: Circuit, anisotropy: number, decor: ModelSource = 'procedural'): TrackView {
  const root = new THREE.Group();
  root.name = 'Circuit';
  const S = c.samples;
  const N = S.length;
  const hw = c.def.halfWidth;
  const rally = c.def.rally === true;

  // --- Chaussée, vibreurs et bas-côtés ---------------------------------------------------------
  const tex = groundTextures(anisotropy);
  const line = racingLine(c);
  const kerbs = new Strip(), verge = new Strip();
  const vergeA: number[] = [], tintA: number[] = [];
  // Chaussée : un maillage par matière (une piste peut passer de l'asphalte au gravier puis à la neige).
  const roads = new Map<SurfaceId, { st: Strip; roadA: number[]; lineA: number[] }>();
  const roadOf = (id: SurfaceId) => {
    let r = roads.get(id);
    if (!r) roads.set(id, (r = { st: new Strip(), roadA: [], lineA: [] }));
    return r;
  };
  // Couleur des bas-côtés selon leur matière : rgb prémultiplié par la part a (0 = sol d'origine).
  const tintOf = (id: SurfaceId): [number, number, number, number] => {
    const l = SURFACES[id]?.look;
    // Herbe, terre, graviers, vibreurs : le matériau des bas-côtés les dessine déjà.
    if (!l || id <= Surface.Dirt) return [0, 0, 0, 0];
    const snow = l.snow ?? 0;
    if (snow > 0.5) return [0.86 * snow, 0.89 * snow, 0.94 * snow, snow];
    if (!l.color) return [0, 0, 0, 0];
    const w = 1 - 0.35 * (l.wet ?? 0), a = 0.9;
    return [l.color[0] * w * a, l.color[1] * w * a, l.color[2] * w * a, a];
  };
  // Décor : tout est placé d'un coup (déterministe), dessiné ensuite case par case.
  const setting = settingFor(c);
  const placements = placeEnvironment(c, { setting });
  // Ombre douce au pied des arbres, posée sur les sommets du terrain.
  const spots = placements.filter((p) => p.id === 'arbre' || p.id === 'sapin');
  // Colonnes de la chaussée : assez de sommets pour que l'usure varie en travers.
  // Colonnes de la chaussée en fraction de la demi-largeur (qui peut varier le long de la piste).
  const cols = rally ? [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1] : [-1, -0.5, 0, 0.5, 1];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const a = S[i], b = S[j];
    const sa = a.s, sb = j === 0 ? c.length : b.s;
    const rd = roadOf(a.road);
    for (let k = 0; k < cols.length - 1; k++) {
      const ua0 = cols[k] * a.hw, ua1 = cols[k + 1] * a.hw, ub0 = cols[k] * b.hw, ub1 = cols[k + 1] * b.hw;
      const pts = [c.lateral(a, ua0, c.crown(ua0, a.hw)), c.lateral(b, ub0, c.crown(ub0, b.hw)), c.lateral(a, ua1, c.crown(ua1, a.hw)), c.lateral(b, ub1, c.crown(ub1, b.hw))];
      rd.st.quad(pts[0], pts[1], pts[2], pts[3], [0, 0], [0, 0], [0, 0], [0, 0]);
      pts.forEach((p, n) => {
        const smp = n % 2 ? j : i, w = n % 2 ? b.hw : a.hw;
        rd.roadA.push(cols[k + (n >> 1)] * w, n % 2 ? sb : sa, roadWear(p.x, p.z), w);
        rd.lineA.push(line.u[smp], line.rubber[smp]);
      });
    }
    const pa = c.profile(a), pb = c.profile(b);
    for (let k = 0; k < pa.length - 1; k++) {
      const surf = pa[k].surf;
      // La chaussée a son propre maillage ; seuls les accotements passent ici.
      if (pa[k].u >= -a.hw - 1e-6 && pa[k + 1].u <= a.hw + 1e-6) continue;
      const P = [c.lateral(a, pa[k].u, pa[k].h), c.lateral(b, pb[k].u, pb[k].h), c.lateral(a, pa[k + 1].u, pa[k + 1].h), c.lateral(b, pb[k + 1].u, pb[k + 1].h)];
      // Spéciale : l'accotement meuble est dessiné avec la matière de la route, qui s'y prolonge
      // sans couture ; l'herbe ne commence qu'au fossé.
      const shoulder = rally && SURFACES[surf]?.look?.base === 'dirt' && Math.abs(pa[k].u) <= a.hw + KERB_W + 1e-6 && Math.abs(pa[k + 1].u) <= a.hw + KERB_W + 1e-6;
      if (shoulder) {
        const r = roadOf(surf);
        r.st.quad(P[0], P[1], P[2], P[3], [0, 0], [0, 0], [0, 0], [0, 0]);
        const us = [pa[k].u, pb[k].u, pa[k + 1].u, pb[k + 1].u];
        P.forEach((p, n) => {
          const smp = n % 2 ? j : i, w = n % 2 ? b.hw : a.hw;
          r.roadA.push(us[n], n % 2 ? sb : sa, roadWear(p.x, p.z), w);
          r.lineA.push(line.u[smp], line.rubber[smp]);
        });
        continue;
      }
      if (surf === Surface.Kerb) {
        // Texture calée sur la largeur du vibreur.
        const side = pa[k].u < 0 ? -hw - KERB_W : hw;
        const u0 = (pa[k].u - side) / KERB_W, u1 = (pa[k + 1].u - side) / KERB_W;
        kerbs.quad(P[0], P[1], P[2], P[3], [u0, sa / 2.2], [u0, sb / 2.2], [u1, sa / 2.2], [u1, sb / 2.2]);
        continue;
      }
      verge.quad(P[0], P[1], P[2], P[3], [0, 0], [0, 0], [0, 0], [0, 0]);
      const tint = tintOf(surf);
      for (let n = 0; n < 4; n++) tintA.push(...tint);
      const left = pa[k].u < 0;
      for (const [smp, u] of [[a, pa[k].u], [b, pb[k].u], [a, pa[k + 1].u], [b, pb[k + 1].u]] as const) {
        // Derrière un vibreur, la bordure de terre commence au bord extérieur du vibreur.
        const kerb = left ? smp.kerbL : smp.kerbR;
        // Accotement de terre meuble : terre nue, qui passe à l'herbe dans le fossé.
        if (rally) {
          vergeA.push(SURFACES[surf]?.look?.base === 'dirt' ? 0 : Math.max(0, Math.abs(u) - smp.hw - KERB_W) * 0.8, 0, 99, 1);
          continue;
        }
        vergeA.push(Math.abs(u) - smp.hw - (kerb ? KERB_W : 0), (left ? smp.gravelL : smp.gravelR) ? 1 : 0, KERB_W + 0.8 - (kerb ? KERB_W : 0), 1);
      }
    }
    // Talus : relie le bord des dégagements au terrain (rendu seulement, derrière les rails).
    for (const left of [true, false]) {
      const foot = (smp: Sample, k: number) => {
        const pr = c.profile(smp)[left ? 0 : 10];
        const e = c.lateral(smp, pr.u, pr.h);
        const u = pr.u + (left ? -k : k);
        const q = c.lateral(smp, u, pr.h);
        q.y = k > 6 ? c.ground.sample(q.x, q.z).y - 0.15 : e.y - k * 0.03;
        return { e, q };
      };
      const a1 = foot(a, 1.2), b1 = foot(b, 1.2), a2 = foot(a, 8), b2 = foot(b, 8);
      for (const [p, q, r, t] of [[a1.e, b1.e, a1.q, b1.q], [a1.q, b1.q, a2.q, b2.q]]) {
        if (left) verge.quad(r, t, p, q, [0, 0], [0, 0], [0, 0], [0, 0]);
        else verge.quad(p, q, r, t, [0, 0], [0, 0], [0, 0], [0, 0]);
        const tint = tintOf(c.profile(a)[left ? 0 : 10].surf);
        for (let n = 0; n < 4; n++) vergeA.push(20, 0, 99, 1), tintA.push(...tint);
      }
    }
  }
  const add = (st: Strip, mat: THREE.Material, name: string, attrs: Record<string, [number[], number]> = {}) => {
    const g = st.build();
    for (const [k, [v, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.name = name;
    root.add(m);
    return m;
  };
  const vergeMat = vergeMaterial(tex);
  for (const [id, r] of roads) {
    const look = SURFACES[id]?.look;
    const mat = look?.base === 'asphalt' ? roadMaterial(tex, look) : dirtRoadMaterial(tex, look);
    add(r.st, mat, roads.size > 1 ? `Chaussee (${SURFACES[id].name})` : 'Chaussee', { aRoad: [r.roadA, 4], aLine: [r.lineA, 2] });
  }
  add(verge, vergeMat, 'BasCotes', { aVerge: [vergeA, 4], aTint: [tintA, 4] });
  const kt = kerbTexture();
  kt.anisotropy = anisotropy;
  add(kerbs, new THREE.MeshStandardMaterial({ map: kt, bumpMap: kt, bumpScale: 1.2, roughness: 0.78 }), 'Vibreurs');

  // --- Peinture au sol : cases de la grille (équerres) et ligne d'arrivée en damier ----------------
  if (!rally) {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 64;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    for (let x = 0; x < 24; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#1b1b1c' : '#d2d1cb';
      g.fillRect((x * 448) / 24, y * 32, 448 / 24 + 1, 32);
    }
    g.fillStyle = '#d2d1cb';
    g.fillRect(448, 0, 64, 64);
    // Peinture usée : le bitume réapparaît par endroits.
    const img = g.getImageData(0, 0, 512, 64);
    const wear = tileFbm(512, 40, 4, 81, 0.75);
    for (let k = 0; k < 512 * 64; k++) img.data[k * 4 + 3] = 255 * Math.min(1, Math.max(0.12, (0.66 - wear[k]) * 7));
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    const paint = new Strip();
    const lift = 0.006;
    // Rectangle peint de u0 à u1 (en travers), à la distance d0..d1 (m) derrière la ligne.
    const rect = (u0: number, u1: number, d0: number, d1: number, x0: number, x1: number) => {
      const at = (d: number, u: number) => {
        const f = N - d / STEP, i = Math.floor(f), k = f - i;
        const p = c.lateral(S[i % N], u, lift), q = c.lateral(S[(i + 1) % N], u, lift);
        return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k };
      };
      paint.quad(at(d1, u0), at(d0, u0), at(d1, u1), at(d0, u1), [x0, 0], [x0, 1], [x1, 0], [x1, 1]);
    };
    rect(-hw, hw, -1, 0, 0, 0.87);
    for (let k = 0; k < 6; k++) {
      const u = (k % 2 ? 1 : -1) * 2.6, d = 5 + k * 8;
      rect(u - 1.3, u + 1.3, d, d + 0.14, 0.9, 0.99);
      rect(u - 1.3, u - 1.16, d + 0.14, d + 1.1, 0.9, 0.93);
      rect(u + 1.16, u + 1.3, d + 0.14, d + 1.1, 0.9, 0.93);
    }
    add(paint, new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'Peinture');
  }

  // --- Terrain et montagnes au loin -------------------------------------------------------------
  {
    const { nx, nz, C, H } = c.terrain;
    const { x0, z0 } = c.bounds;
    // Ombre portée approchée des arbres sur les sommets voisins (visible au-delà des vraies ombres).
    const shade = new Float32Array((nx + 1) * (nz + 1)).fill(1);
    for (const t of spots) {
      const i = Math.round((t.x - x0) / C), j = Math.round((t.z - z0) / C);
      const k = j * (nx + 1) + i;
      if (i >= 0 && i <= nx && j >= 0 && j <= nz) shade[k] = Math.max(0.55, shade[k] - 0.16);
    }
    const st = new Strip();
    const attr: number[] = [], tint: number[] = [];
    // Matière du terrain : celle des bas-côtés de la portion de piste la plus proche, fondue.
    const cover = terrainCover(c, tintOf);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      st.pos.push(x0 + i * C, H[k] - 0.05, z0 + j * C);
      st.uv.push(0, 0);
      attr.push(30, 0, 99, shade[k]);
      tint.push(cover[k * 4], cover[k * 4 + 1], cover[k * 4 + 2], cover[k * 4 + 3]);
      if (i < nx && j < nz) st.idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
    }
    add(st, vergeMat, 'Terrain', { aVerge: [attr, 4], aTint: [tint, 4] });
    root.add(buildRelief(c, setting));
  }

  // --- Rails de sécurité ------------------------------------------------------------------------
  root.add(buildBarrier(c.wallL, true), buildBarrier(c.wallR, false));

  // --- Décor --------------------------------------------------------------------------------------
  // Arbres, rochers, public, obstacles de la piste… : bibliothèque d'environnement (instances, LOD).
  const environment = new EnvironmentLayer(placements, new AssetLibrary(decor));
  root.add(environment.group);
  const shafts = new LightShafts(lightShaftSpots(c, setting));
  root.add(shafts.mesh);
  const live = new EnvironmentLive(placements, shafts, setting, c.bounds);
  const tufts = new GrassTufts(c);
  root.add(tufts.group);
  root.add(buildGantry(c));
  if (!rally) {
    root.add(buildGrandstand(c, -1, -260, 140));
    root.add(buildPits(c));
    root.add(buildBoards(c));
  }
  return { group: root, tufts, textures: tex, environment, biomes: c.samples.map((smp) => biomeOf(c, smp)), setting, live };
}

/**
 * Teinte du terrain (rgba par sommet) : celle des bas-côtés de l'échantillon de piste le plus
 * proche, puis floutée pour fondre les passages d'une matière à l'autre (neige en altitude…).
 */
function terrainCover(c: Circuit, tintOf: (id: SurfaceId) => [number, number, number, number]): Float32Array {
  const { nx, nz, near } = c.terrain;
  const W = nx + 1, n = W * (nz + 1);
  let out = new Float32Array(n * 4);
  let plain = true;
  for (let k = 0; k < n; k++) {
    const s = c.samples[near[k]];
    const id = c.profile(s)[0].surf;
    const t = tintOf(id);
    if (t[3] !== 0) plain = false;
    out.set(t, k * 4);
  }
  if (plain) return out;
  for (let pass = 0; pass < 6; pass++) {
    const next = new Float32Array(out.length);
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        let cnt = 0;
        const acc = [0, 0, 0, 0];
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii > nx || jj > nz) continue;
            const q = (jj * W + ii) * 4;
            for (let e = 0; e < 4; e++) acc[e] += out[q + e];
            cnt++;
          }
        const o = (j * W + i) * 4;
        for (let e = 0; e < 4; e++) next[o + e] = acc[e] / cnt;
      }
    out = next;
  }
  return out;
}

function buildBarrier(edge: { x: number; y: number; z: number }[], left: boolean): THREE.Group {
  const g = new THREE.Group();
  const st = new Strip();
  const N = edge.length;
  // Glissière à double onde : cinq facettes horizontales, tournées vers la piste.
  const wave: [number, number][] = [[0.74, 0], [0.68, 0.045], [0.6, 0], [0.56, 0], [0.48, 0.045], [0.42, 0]];
  const inward = edge.map((p, i) => {
    const q = edge[(i + 1) % N], l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    return left ? { x: -(q.z - p.z) / l, z: (q.x - p.x) / l } : { x: (q.z - p.z) / l, z: -(q.x - p.x) / l };
  });
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const at = (e: number, [y, out]: [number, number]) => ({ x: edge[e].x + inward[e].x * out, y: edge[e].y + y, z: edge[e].z + inward[e].z * out });
    for (let k = 0; k < wave.length - 1; k++) st.quad(at(i, wave[k]), at(j, wave[k]), at(i, wave[k + 1]), at(j, wave[k + 1]), [0, 1], [1, 1], [0, 0], [1, 0]);
  }
  const rail = new THREE.Mesh(st.build(), new THREE.MeshStandardMaterial({ color: 0x9aa0a5, metalness: 0.85, roughness: 0.48, side: THREE.DoubleSide }));
  rail.castShadow = true;
  rail.receiveShadow = true;
  g.add(rail);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.6, roughness: 0.5 }), Math.ceil(N / 2));
  const m = new THREE.Matrix4();
  let k = 0;
  for (let i = 0; i < N; i += 2) {
    const p = edge[i];
    m.makeTranslation(p.x, p.y + 0.4, p.z);
    posts.setMatrixAt(k++, m);
  }
  posts.count = k;
  posts.castShadow = true;
  g.add(posts);
  return g;
}

/**
 * Reliefs autour de la carte, en deux plans : des collines boisées qui prolongent le terrain, puis
 * une chaîne lointaine (crêtes nettes) dont la hauteur, la roche et la neige suivent le cadre
 * d'ambiance. Couleur par sommet : bois, prés, roche (pentes raides et altitude), neige.
 * La brume y est plus légère que sur la piste (air plus sec au loin, silhouettes bleutées
 * lisibles), et rejoint la brume normale au bord de la carte.
 */
function buildRelief(c: Circuit, st: Setting): THREE.Group {
  const { x0, z0, x1, z1 } = c.bounds;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  const H = st.hills;
  const group = new THREE.Group();
  group.name = 'Reliefs';
  const ridge = (x: number, z: number, f: number) => 1 - Math.abs(noise2(x * f, z * f));
  /** Un anneau de relief : de `from` à `to` m au-delà du bord de la carte. */
  const ring = (from: number, to: number, A: number, R: number, height: (x: number, z: number, t: number) => number, far: boolean) => {
    const W = A + 1, pos = new Float32Array(W * (R + 1) * 3), idx: number[] = [];
    for (let r = 0; r <= R; r++)
      for (let a = 0; a <= A; a++) {
        const an = ((a % A) / A) * Math.PI * 2, dx = Math.cos(an), dz = Math.sin(an);
        const rim = Math.min(hx / Math.max(1e-3, Math.abs(dx)), hz / Math.max(1e-3, Math.abs(dz)));
        const t = r / R, d = rim * 0.985 + from + (to - from) * Math.pow(t, 1.2), x = cx + dx * d, z = cz + dz * d;
        pos.set([x, height(x, z, t), z], (r * W + a) * 3);
        if (r < R && a < A) {
          const k = r * W + a;
          idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Couleur : bois et prés en bas, roche sur les pentes raides et en altitude, neige au-dessus.
    const N = g.attributes.normal, col = new Float32Array(pos.length);
    for (let k = 0; k < pos.length / 3; k++) {
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2], ny = N.getY(k);
      const n = noise2(x * 0.013, z * 0.013) * 0.5 + noise2(x * 0.05, z * 0.05) * 0.25;
      const woodK = THREE.MathUtils.clamp(0.55 + n * 1.2 + (far ? -0.15 : 0.1), 0, 1);
      let r = H.grass[0] + (H.wood[0] - H.grass[0]) * woodK, gg = H.grass[1] + (H.wood[1] - H.grass[1]) * woodK, b = H.grass[2] + (H.wood[2] - H.grass[2]) * woodK;
      const rockK = THREE.MathUtils.clamp((y - H.rock) / 120 + n * 0.6, 0, 1) * 0.85 + THREE.MathUtils.clamp((0.62 - ny) * 3, 0, 1) * 0.5;
      const rk = Math.min(1, rockK);
      r += (0.1 - r) * rk;
      gg += (0.095 - gg) * rk;
      b += (0.09 - b) * rk;
      const snowK = THREE.MathUtils.clamp((y - H.snow) / 60 + n * 0.8, 0, 1) * THREE.MathUtils.clamp((ny - 0.45) * 3, 0.15, 1);
      r += (0.72 - r) * snowK;
      gg += (0.75 - gg) * snowK;
      b += (0.8 - b) * snowK;
      // Mouchetis des houppiers (masses d'arbres) sur les pentes boisées.
      const speck = 1 + (noise2(x * 0.11, z * 0.11) * 0.18) * (1 - rk) * (1 - snowK);
      col.set([r * speck, gg * speck, b * speck], k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRelief = { value: st.air.reliefFog };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRelief;').replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          #ifdef FOG_EXP2
            float reliefK = mix(1.0, uRelief, smoothstep(700.0, 2600.0, vFogDepth));
            float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * reliefK);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
          #else
            #include <fog_fragment>
          #endif
        #endif`,
      );
    };
    m.customProgramCacheKey = () => 'reliefs';
    const mesh = new THREE.Mesh(g, m);
    mesh.name = far ? 'Montagnes' : 'Collines';
    mesh.receiveShadow = false;
    return mesh;
  };
  // Collines : montent depuis le bord de la carte, ondulées.
  group.add(
    ring(0, 1100, 200, 16, (x, z, t) => {
      const n = noise2(x * 0.0022, z * 0.0022) + noise2(x * 0.006, z * 0.006) * 0.45 + noise2(x * 0.017, z * 0.017) * 0.16;
      const rise = Math.min(1, t * 2.4);
      return -4 + rise * rise * (3 - 2 * rise) * H.near * (0.6 + n * 0.45);
    }, false),
  );
  // Chaîne lointaine : crêtes en arêtes, sommets plus hauts au fond.
  group.add(
    ring(900, 3300, 240, 18, (x, z, t) => {
      const base = ridge(x + 900, z - 400, 0.0009) * 0.55 + ridge(x, z, 0.0023) * 0.3 + ridge(x - 300, z + 200, 0.006) * 0.15;
      const rise = THREE.MathUtils.smoothstep(t, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(t, 0.85, 1) * 0.6);
      return -10 + rise * H.far * Math.pow(base, 1.6) * 1.3 + H.near * 0.5 * rise;
    }, true),
  );
  return group;
}

/** Repère local d'un échantillon : origine au centre de la piste, x le long, z à droite. */
function frameAt(s: Sample): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.makeBasis(new THREE.Vector3(s.tx, 0, s.tz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(s.rx, 0, s.rz));
  m.setPosition(s.x, s.y, s.z);
  return m;
}

function buildGantry(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const s = c.samples[0];
  const w = c.def.halfWidth + 2.5;
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.5, roughness: 0.5 });
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.5, 0.6), steel);
    p.position.set(0, 3.75, side * w);
    p.castShadow = true;
    g.add(p);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, w * 2 + 0.6), steel);
  beam.position.set(0, 7.2, 0);
  beam.castShadow = true;
  g.add(beam);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 1.2), new THREE.MeshStandardMaterial({ map: bannerTexture(c.def.rally ? 'DÉPART · ARRIVÉE' : c.def.name.toUpperCase(), c.def.rally ? '#f23585' : '#0c3c8c', '#ffffff'), roughness: 0.6 }));
  banner.rotation.y = -Math.PI / 2;
  banner.position.set(-0.62, 7.2, 0);
  const back = banner.clone();
  back.rotation.y = Math.PI / 2;
  back.position.x = 0.62;
  g.add(banner, back);
  // Feux de départ.
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0x000000 }));
    l.position.set(-0.65, 6.2, (i - 2) * 0.5);
    l.name = `StartLight${i}`;
    g.add(l);
  }
  g.applyMatrix4(frameAt(s));
  return g;
}

/** Tribune couverte le long de la ligne droite. */
function buildGrandstand(c: Circuit, side: number, s0: number, s1: number): THREE.Group {
  const g = new THREE.Group();
  const N = c.samples.length;
  const at = (s: number) => c.samples[Math.round(((s / c.length) * N + N) % N) % N];
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9c9d9f, roughness: 0.9 });
  const seats = [0x1f4fa8, 0xd7d7d7, 0xc0392b];
  // Public : petits points de couleur (texture).
  const rnd = seeded(91);
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const cg = cv.getContext('2d')!;
  cg.fillStyle = '#3a3f4a';
  cg.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 1400; i++) {
    cg.fillStyle = `hsl(${rnd() * 360},${40 + rnd() * 40}%,${35 + rnd() * 40}%)`;
    cg.fillRect(rnd() * 256, rnd() * 64, 2, 3);
  }
  const crowd = new THREE.CanvasTexture(cv);
  crowd.colorSpace = THREE.SRGBColorSpace;
  crowd.wrapS = THREE.RepeatWrapping;
  for (let s = s0; s < s1; s += 40) {
    const smp = at(s + 20);
    const part = new THREE.Group();
    const off = side * (c.def.halfWidth + KERB_W + smp.runL + 7);
    for (let r = 0; r < 8; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(38, 0.5, 1.1), r % 3 === 0 ? concrete : new THREE.MeshStandardMaterial({ color: seats[r % 3], roughness: 0.8 }));
      step.position.set(0, 0.6 + r * 0.55, off + side * r * 1.1);
      step.castShadow = step.receiveShadow = true;
      part.add(step);
      const people = new THREE.Mesh(new THREE.PlaneGeometry(38, 0.5), new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 }));
      people.position.set(0, 1.1 + r * 0.55, off + side * (r * 1.1 - 0.2));
      people.rotation.y = side > 0 ? Math.PI : 0;
      part.add(people);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 11), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5, metalness: 0.3 }));
    roof.position.set(0, 9, off + side * 4.5);
    roof.castShadow = true;
    part.add(roof);
    for (const x of [-18, 18]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9, 0.4), concrete);
      p.position.set(x, 4.5, off + side * 9.5);
      part.add(p);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(40, 9, 0.3), concrete);
    back.position.set(0, 4.5, off + side * 9.8);
    back.castShadow = true;
    part.add(back);
    part.applyMatrix4(frameAt(smp));
    g.add(part);
  }
  return g;
}

/** Stands : bâtiment bas en face de la tribune. */
function buildPits(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const N = c.samples.length;
  const smp = c.samples[N - 60];
  const off = c.def.halfWidth + KERB_W + smp.runR + 6;
  const wall = new THREE.MeshStandardMaterial({ color: 0xdedfe2, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(150, 7, 16), wall);
  body.position.set(0, 3.5, off + 8);
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  for (let i = 0; i < 12; i++) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.6, metalness: 0.4 }));
    door.position.set(-66 + i * 12, 2.25, off - 0.01);
    door.rotation.y = Math.PI;
    g.add(door);
  }
  const band = new THREE.Mesh(new THREE.PlaneGeometry(150, 1.4), new THREE.MeshStandardMaterial({ map: bannerTexture('PIXELS RACING', '#c0392b', '#ffffff'), roughness: 0.6 }));
  band.position.set(0, 5.8, off - 0.02);
  band.rotation.y = Math.PI;
  g.add(band);
  g.applyMatrix4(frameAt(smp));
  return g;
}

/** Panneaux 300 / 200 / 100 avant les gros freinages. */
function buildBoards(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const S = c.samples;
  const N = S.length;
  const tex = ['100', '200', '300'].map((t) => boardTexture(t));
  for (let i = 0; i < N; i++) {
    const cv = Math.abs(S[i].curv);
    if (cv < 1 / 70) continue;
    // Début d'un virage serré précédé d'au moins 250 m presque droits.
    let straight = true;
    for (let k = 4; k < 125; k++) if (Math.abs(S[(i - k + N) % N].curv) > 1 / 300) straight = false;
    if (!straight || Math.abs(S[(i - 1 + N) % N].curv) >= 1 / 70) continue;
    const outside = S[i].curv > 0 ? -1 : 1;
    [50, 100, 150].forEach((k, j) => {
      const s = S[(i - k + N) % N];
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshStandardMaterial({ map: tex[j], roughness: 0.7 }));
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), new THREE.MeshStandardMaterial({ color: 0x777777 }));
      const u = outside * (c.def.halfWidth + KERB_W + 3);
      const p = c.lateral(s, u, 0);
      board.position.set(p.x, p.y + 1.9, p.z);
      post.position.set(p.x, p.y + 0.6, p.z);
      // Face au pilote qui arrive.
      board.lookAt(p.x - s.tx * 10, p.y + 1.9, p.z - s.tz * 10);
      board.castShadow = true;
      g.add(board, post);
    });
  }
  return g;
}
