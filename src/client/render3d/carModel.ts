import * as THREE from 'three';
import { CAR_LENGTH } from '../../shared/constants';
import { CARS } from '../../shared/cars/roster';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createSportSedan, SPEC } from './vehicles/sportSedan';

const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** La berline réaliste est dessinée à la même taille que les autres voitures. */
const CAR_SCALE_SEDAN = 0.96;

/**
 * Voitures 3D « low poly » façon rallye : caisse et habitacle à facettes (ombrage plat),
 * livrée bicolore, roues qui tournent et braquent, bavettes, phares. Chaque modèle est construit
 * une fois par voiture puis cloné. Repère du modèle : x vers l'avant, y vers le haut, z sur le
 * côté ; une unité = une unité du monde (la voiture fait CAR_LENGTH de long).
 */

type Kind = 'muscle' | 'sport' | 'hatch' | 'sedan' | 'suv' | 'monster' | 'drift';

interface Spec {
  len: number;
  hw: number;
  clearance: number;
  zNose: number;
  zBelt: number;
  zTail: number;
  cabRear: number;
  cabFront: number;
  roof: number;
  ws: number;
  rw: number;
  wheelR: number;
  wheelInset: number;
  wing: 'none' | 'lip' | 'ducktail' | 'gt' | 'rally';
}

const MODEL: Kind[] = [
  'sport', 'suv', 'hatch', 'muscle',
  'hatch', 'sedan', 'sport', 'hatch',
  'muscle', 'hatch', 'sport', 'sedan',
  'monster', 'suv', 'sport', 'suv',
  'drift', 'drift', 'drift', 'drift',
];

const SPECS: Record<Kind, Spec> = {
  muscle: { len: 50, hw: 12.5, clearance: 2.4, zNose: 8, zBelt: 10, zTail: 9.6, cabRear: -15, cabFront: 2, roof: 15, ws: 6, rw: 8, wheelR: 4.8, wheelInset: 9, wing: 'lip' },
  sport: { len: 47, hw: 12, clearance: 2.2, zNose: 6.5, zBelt: 9, zTail: 9.2, cabRear: -13, cabFront: 3, roof: 14, ws: 7, rw: 9, wheelR: 4.6, wheelInset: 8, wing: 'ducktail' },
  hatch: { len: 43, hw: 12, clearance: 2.6, zNose: 8.5, zBelt: 10.5, zTail: 11, cabRear: -18, cabFront: 4, roof: 17, ws: 6.5, rw: 2, wheelR: 4.6, wheelInset: 7, wing: 'rally' },
  sedan: { len: 50, hw: 12, clearance: 2.6, zNose: 8.5, zBelt: 10.5, zTail: 10.8, cabRear: -12.5, cabFront: 6, roof: 16.5, ws: 7, rw: 6, wheelR: 4.8, wheelInset: 9, wing: 'rally' },
  suv: { len: 48, hw: 12.5, clearance: 4.6, zNose: 12, zBelt: 14, zTail: 14.5, cabRear: -21, cabFront: 6, roof: 22, ws: 4.5, rw: 1, wheelR: 5.8, wheelInset: 9, wing: 'none' },
  monster: { len: 42, hw: 11, clearance: 9, zNose: 15, zBelt: 17, zTail: 16.5, cabRear: -10, cabFront: 4, roof: 24, ws: 4, rw: 1, wheelR: 8, wheelInset: 8, wing: 'none' },
  drift: { len: 50, hw: 12, clearance: 2, zNose: 7.5, zBelt: 9.8, zTail: 10, cabRear: -12.5, cabFront: 4, roof: 15, ws: 7, rw: 6.5, wheelR: 4.6, wheelInset: 9, wing: 'gt' },
};

const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/** Tube à facettes : `at(i, j)` donne le point j (autour) de la section i (de l'arrière à l'avant). */
function loft(ni: number, nj: number, at: (i: number, j: number) => { p: [number, number, number]; c: THREE.Color }): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const pts: { p: [number, number, number]; c: THREE.Color }[][] = [];
  for (let i = 0; i < ni; i++) {
    pts.push([]);
    for (let j = 0; j < nj; j++) pts[i].push(at(i, j));
  }
  const push = (q: { p: [number, number, number] }, c: THREE.Color) => {
    pos.push(q.p[0], q.p[1], q.p[2]);
    col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < nj; j++) {
      const a = pts[i][j], b = pts[i][(j + 1) % nj], c = pts[i + 1][j], d = pts[i + 1][(j + 1) % nj];
      const k = a.c;
      push(a, k), push(b, k), push(c, k);
      push(b, k), push(d, k), push(c, k);
    }
  }
  // Bouchons avant et arrière.
  for (const i of [0, ni - 1]) {
    const ring = pts[i];
    const avg = (k: number) => ring.reduce((s, q) => s + q.p[k], 0) / nj;
    const ctr = { p: [avg(0), avg(1), avg(2)] as [number, number, number] };
    for (let j = 0; j < nj; j++) {
      const a = ring[j], b = ring[(j + 1) % nj];
      if (i === 0) push(ctr, a.c), push(b, a.c), push(a, a.c);
      else push(ctr, a.c), push(a, a.c), push(b, a.c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Berline sportive détaillée (voiture n° 20, « Tempête »), d'après l'image envoyée par bryam. */
export const GT_SEDAN_ID = 20;

/** Échelle mètres → unités du jeu de la berline (elle mesure 4,97 m pour une voiture de 50). */
const SEDAN_SCALE = (CAR_LENGTH * CAR_SCALE_SEDAN) / SPEC.length;

/**
 * Berline réaliste (modèle modulaire de render3d/vehicles/sportSedan, en mètres) placée dans un
 * rig du jeu : la caisse suspendue penche, les roues tournent et braquent, les feux stop et de
 * recul s'allument. Nom et détails volontairement génériques : aucune marque ni logo.
 */
function sportSedanRig(carId: number, ghost: boolean): CarRig {
  const def = CARS[carId];
  const car = createSportSedan({ color: def?.color ?? 0x075be8, metallic: true, quality: touch ? 'medium' : 'high', lodDistances: [180, 600] });
  car.group.scale.setScalar(SEDAN_SCALE);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(car.group);
  const materials: THREE.Material[] = [];
  if (ghost) {
    const ghostMat = new THREE.MeshBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.32, depthWrite: false });
    car.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = ghostMat;
      m.castShadow = false;
    });
    materials.push(ghostMat);
  }
  car.setHeadlights(false);
  return {
    root,
    body,
    wheels: [],
    wheelR: SPEC.wheelRadius * SEDAN_SCALE,
    brake: new THREE.MeshBasicMaterial(),
    materials,
    drive(dt, vf, steer, braking) {
      car.setSteer(-steer);
      car.update(dt, vf / SEDAN_SCALE);
      car.setBrakeLights(braking);
      car.setReverseLights(vf < -8);
    },
  };
}

export interface CarRig {
  root: THREE.Group;
  /** Caisse (penche et tangue). */
  body: THREE.Group;
  /** Roues : pivot de braquage (avant) et roue qui tourne. */
  wheels: { steer: THREE.Group; spin: THREE.Object3D; front: boolean }[];
  wheelR: number;
  /** Phares arrière (s'allument au freinage). */
  brake: THREE.MeshBasicMaterial;
  /** Matériaux à rendre transparents pour le fantôme. */
  materials: THREE.Material[];
  /**
   * Animation propre au modèle (roues, braquage, feux) : remplace l'animation générique des
   * roues. vf : vitesse avant (unités du jeu / s), steer : braquage (rad, positif = gauche).
   */
  drive?: (dt: number, vf: number, steer: number, braking: boolean) => void;
}

const cache = new Map<number, CarRig>();

function colorsOf(carId: number): [THREE.Color, THREE.Color] {
  const def = CARS[carId];
  const main = new THREE.Color(def?.color ?? '#d02030');
  let accent: THREE.Color;
  if (def?.accent) accent = new THREE.Color(def.accent);
  else {
    // Livrée : blanc sur les couleurs sombres, bleu nuit sur les claires.
    const hsl = { h: 0, s: 0, l: 0 };
    main.getHSL(hsl);
    accent = hsl.l > 0.6 ? new THREE.Color('#1b2340') : new THREE.Color(carId % 3 === 0 ? '#ffd23a' : '#f4f4f6');
  }
  return [main, accent];
}

function build(carId: number): CarRig {
  const kind = MODEL[carId] ?? 'sedan';
  const s = SPECS[kind];
  const [main, accent] = colorsOf(carId);
  const dark = new THREE.Color('#1a1a1f');
  const glass = new THREE.Color('#1c2a3c');
  const half = s.len / 2;
  const wheelX = [half - s.wheelInset, -half + s.wheelInset];
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const materials: THREE.Material[] = [paint];
  const mat = (c: THREE.ColorRepresentation) => {
    const m = new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    materials.push(m);
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const model = new THREE.Group();
  // Le modèle est construit z vers le haut : on le redresse (y vers le haut).
  model.rotation.x = -Math.PI / 2;
  body.add(model);

  const width = (x: number) => {
    const e = (Math.abs(x) - (half - 5)) / 5;
    return e > 0 ? s.hw * (1 - 0.28 * smooth(e)) : s.hw;
  };
  const topAt = (x: number) => {
    if (x >= s.cabFront) return s.zBelt + (s.zNose - s.zBelt) * smooth((x - s.cabFront) / (half - s.cabFront));
    if (x <= s.cabRear) return s.zBelt + (s.zTail - s.zBelt) * smooth((s.cabRear - x) / (s.cabRear + half));
    return s.zBelt;
  };
  const NI = 11, NJ = 10;
  const stripe = carId % 2 === 0;
  model.add(
    new THREE.Mesh(
      loft(NI, NJ, (i, j) => {
        const x = -half + (s.len * i) / (NI - 1);
        const t = (j / NJ) * Math.PI * 2 + Math.PI / NJ;
        const w = width(x), top = topAt(x), bot = s.clearance;
        const mid = (bot + top) / 2, hh = (top - bot) / 2;
        const sn = Math.sin(t), cs = Math.cos(t);
        const zr = Math.sign(sn) * Math.abs(sn) ** 0.6;
        const z = mid + hh * zr;
        const y = w * Math.sign(cs) * Math.abs(cs) ** 0.5;
        let c = main;
        if (zr < -0.6) c = dark;
        // Livrée : bande sur le flanc, ou capot et coffre à la couleur d'accent.
        else if (stripe ? Math.abs(zr) < 0.35 && Math.abs(cs) > 0.6 : zr > 0.8 && Math.abs(y) < s.hw * 0.4) c = accent;
        return { p: [x, y, z], c };
      }),
      paint,
    ),
  );

  // Habitacle vitré.
  const roofAt = (x: number) => {
    const up = Math.min(smooth((x - s.cabRear) / s.rw), smooth((s.cabFront - x) / s.ws));
    return s.zBelt + (s.roof - s.zBelt) * Math.sqrt(up);
  };
  const CI = 7, CJ = 8;
  model.add(
    new THREE.Mesh(
      loft(CI, CJ, (i, j) => {
        const x = s.cabRear + ((s.cabFront - s.cabRear) * i) / (CI - 1);
        const t = (j / CJ) * Math.PI * 2 + Math.PI / CJ;
        const zb = s.zBelt - 0.6, zt = Math.max(zb + 0.5, roofAt(x));
        const sn = Math.sin(t), cs = Math.cos(t);
        const z = (zb + zt) / 2 + ((zt - zb) / 2) * Math.sign(sn) * Math.abs(sn) ** 0.5;
        const rel = (z - zb) / Math.max(0.1, zt - zb);
        const y = (s.hw - 1.4 - 2.4 * rel) * Math.sign(cs) * Math.abs(cs) ** 0.5;
        const top = sn > 0.9;
        const sloped = i === 0 || i === CI - 1 || i === 1 || i === CI - 2;
        let c = glass;
        if (top && !sloped) c = i % 2 === 0 && stripe ? accent : main;
        if (sn < -0.3) c = main;
        return { p: [x, y, z], c };
      }),
      paint,
    ),
  );

  const box = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    b.position.set(x, y, z);
    b.rotation.z = ry;
    model.add(b);
    return b;
  };
  const darkMat = mat('#16161a');
  const head = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  const brake = new THREE.MeshBasicMaterial({ color: '#7a0d12' });
  materials.push(head, brake);
  for (const side of [-1, 1]) {
    box(0.8, s.hw * 0.5, 1.6, head, half - 1.4, side * s.hw * 0.55, s.zNose - 1.6);
    box(0.8, s.hw * 0.5, 1.4, brake, -half + 1.1, side * s.hw * 0.6, s.zTail - 1.8);
    // Rétroviseurs.
    box(1.4, 1.8, 1.2, paint.clone(), s.cabFront - s.ws * 0.7, side * (s.hw + 0.4), s.zBelt + 1);
  }
  // Calandre et pare-chocs.
  box(1, s.hw * 1.3, 2, darkMat, half - 1.2, 0, s.clearance + 2.2);
  box(1.2, s.hw * 1.7, 1.2, darkMat, -half + 0.9, 0, s.clearance + 1);
  // Phares additionnels de rallye.
  if (s.wing === 'rally' || kind === 'suv') for (const side of [-1, 1]) box(1, 2.4, 2.4, head, half - 0.6, side * 3.2, s.zNose - 0.4);
  // Ailerons.
  const accentMat = mat(accent);
  if (s.wing === 'gt' || s.wing === 'rally') {
    const zw = s.wing === 'rally' ? s.roof - 0.8 : s.zTail + 4.6;
    const xw = s.wing === 'rally' ? s.cabRear - 1.2 : -half + 2.6;
    box(3.8, s.hw * 2 + 0.4, 0.6, accentMat, xw, 0, zw);
    for (const side of [-1, 1]) box(3.6, 0.5, 2.2, darkMat, xw, side * (s.hw + 0.2), zw - 0.6);
    if (s.wing === 'gt') for (const side of [-1, 1]) box(1.2, 0.6, zw - s.zTail, darkMat, xw + 0.6, side * 6, (zw + s.zTail) / 2);
  } else if (s.wing === 'ducktail') box(3.6, s.hw * 1.6, 1.2, accentMat, -half + 3, 0, s.zTail + 0.4);
  else if (s.wing === 'lip') box(1.6, s.hw * 1.7, 0.7, accentMat, -half + 1.6, 0, s.zTail + 0.2);
  if (kind === 'muscle') box(7, 5, 1.4, darkMat, 10, 0, topAt(10) + 0.4);
  // Prise d'air de toit (rallye) et barres de toit (4×4).
  if (s.wing === 'rally') box(3, 3, 1.4, darkMat, s.cabFront - s.ws - 3, 0, s.roof + 0.4);
  if (kind === 'suv' || kind === 'monster') for (const side of [-1, 1]) box(s.cabFront - s.cabRear - s.ws - 2, 0.8, 0.8, darkMat, (s.cabFront - s.ws + s.cabRear) / 2, side * (s.hw - 4), s.roof + 0.6);
  // Bavettes derrière les roues.
  const flap = mat(carId % 2 ? '#d8262e' : '#1c4fd8');
  for (const wx of wheelX) for (const side of [-1, 1]) box(0.5, 2.8, s.wheelR * 0.9, flap, wx - s.wheelR - 1, side * (s.hw - 1.6), s.clearance + s.wheelR * 0.45);

  // Roues : tube à 9 facettes et jante.
  const wheels: CarRig['wheels'] = [];
  const tyreW = kind === 'monster' ? 5.5 : 3.4;
  const tyre = new THREE.CylinderGeometry(s.wheelR, s.wheelR, tyreW, 9);
  const rimG = new THREE.CylinderGeometry(s.wheelR * 0.6, s.wheelR * 0.6, tyreW + 0.2, 6);
  const tyreMat = mat('#1b1b1e');
  const rimMat = mat(carId % 3 === 0 ? '#e4b63a' : carId % 3 === 1 ? '#d8dbe2' : '#3a3d46');
  const wheelY = kind === 'monster' ? s.hw + 2.4 : s.hw - 1.4;
  for (const wx of wheelX) {
    for (const side of [-1, 1]) {
      const steer = new THREE.Group();
      steer.name = 'steer';
      steer.position.set(wx, side * wheelY, s.wheelR);
      const spin = new THREE.Group();
      spin.add(new THREE.Mesh(tyre, tyreMat));
      spin.add(new THREE.Mesh(rimG, rimMat));
      steer.add(spin);
      model.add(steer);
      wheels.push({ steer, spin, front: wx > 0 });
    }
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { root, body, wheels, wheelR: s.wheelR, brake, materials };
}

/** Taille à l'écran par rapport à la zone de choc (les voitures font 1/4 de la chaussée). */
export const CAR_SCALE_3D = 0.96;

function rigFrom(src: CarRig, ghost: boolean): CarRig {
  const root = src.root.clone(true);
  const body = root.children[0] as THREE.Group;
  const model = body.children[0];
  const steers = model.children.filter((c) => c.name === 'steer') as THREE.Group[];
  const wheels = steers.map((steer, k) => ({ steer, spin: steer.children[0], front: src.wheels[k].front }));
  const brake = src.brake.clone();
  const materials: THREE.Material[] = [];
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.32, depthWrite: false });
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (ghost) {
      m.material = ghostMat;
      m.castShadow = false;
    } else if (m.material === src.brake) m.material = brake;
  });
  materials.push(ghostMat);
  root.scale.setScalar(CAR_SCALE_3D);
  return { root, body, wheels, wheelR: src.wheelR, brake, materials };
}

/** Nouvelle voiture prête à poser dans la scène (ou fantôme transparent). */
export function makeCar(carId: number, ghost = false): CarRig {
  if (carId === GT_SEDAN_ID) return sportSedanRig(carId, ghost);
  let src = cache.get(carId);
  if (!src) cache.set(carId, (src = build(carId)));
  return rigFrom(src, ghost);
}

// ---------- Vignettes des menus (même planche que la vue isométrique : 4 voitures par ligne) ----------
const THUMB_W = 72, THUMB_H = 52, THUMB_RES = 3;
let thumbUrl = '';

/** Planche des voitures 3D vues de trois quarts avant, pour les menus. */
export function thumbAtlas3dUrl(): string {
  if (thumbUrl) return thumbUrl;
  const cw = THUMB_W * THUMB_RES, ch = THUMB_H * THUMB_RES;
  const rows = Math.ceil(CARS.length / 4);
  const out = document.createElement('canvas');
  out.width = cw * 4;
  out.height = ch * rows;
  const g = out.getContext('2d')!;
  let gl: THREE.WebGLRenderer;
  try {
    gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return '';
  }
  gl.setPixelRatio(1);
  gl.setSize(cw, ch, false);
  gl.setClearColor(0x000000, 0);
  gl.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(gl);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#e6efff', '#5a5040', 1.4));
  const sun = new THREE.DirectionalLight('#fff2dc', 2.4);
  sun.position.set(60, 120, 80);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, cw / ch, 1, 1000);
  cam.position.set(60, 34, 54);
  cam.lookAt(0, 6, 0);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(26, 20), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.3 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.1, 0.6, 1);
  scene.add(shadow);
  for (let id = 0; id < CARS.length; id++) {
    const rig = makeCar(id);
    rig.root.rotation.y = 0.35;
    if (rig.drive) rig.drive(0, 0, 0.3, false);
    for (const w of rig.wheels) if (w.front) w.steer.rotation.z = -0.3;
    scene.add(rig.root);
    gl.render(scene, cam);
    g.drawImage(gl.domElement, (id % 4) * cw, Math.floor(id / 4) * ch);
    scene.remove(rig.root);
  }
  gl.dispose();
  gl.forceContextLoss();
  thumbUrl = out.toDataURL();
  return thumbUrl;
}
