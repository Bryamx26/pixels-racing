import * as THREE from 'three';
import { CARS } from '../../shared/cars/roster';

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

/** Tube lissé (sommets partagés, ombrage doux) : pour les modèles détaillés. */
function loftSmooth(ni: number, nj: number, at: (i: number, j: number) => { p: [number, number, number]; c: THREE.Color }): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const { p, c } = at(i, j);
      pos.push(...p);
      col.push(c.r, c.g, c.b);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < ni - 1; i++) {
    for (let j = 0; j < nj; j++) {
      const a = i * nj + j, b = i * nj + ((j + 1) % nj), c = (i + 1) * nj + j, d = (i + 1) * nj + ((j + 1) % nj);
      idx.push(a, b, c, b, d, c);
    }
  }
  // Bouchons : un sommet au centre de chaque extrémité.
  for (const i of [0, ni - 1]) {
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < nj; j++) (cx += pos[(i * nj + j) * 3] / nj), (cy += pos[(i * nj + j) * 3 + 1] / nj), (cz += pos[(i * nj + j) * 3 + 2] / nj);
    const k = pos.length / 3;
    pos.push(cx, cy, cz);
    col.push(col[i * nj * 3], col[i * nj * 3 + 1], col[i * nj * 3 + 2]);
    for (let j = 0; j < nj; j++) {
      const a = i * nj + j, b = i * nj + ((j + 1) % nj);
      if (i === 0) idx.push(k, b, a);
      else idx.push(k, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Berline sportive détaillée (voiture n° 20, « Tempête »), d'après l'image envoyée par bryam. */
export const GT_SEDAN_ID = 20;

/**
 * Grande berline sportive quatre portes : long capot plongeant, pare-brise incliné, toit qui
 * file vers un coffre court à becquet, large calandre noire, phares fins, feux effilés, ouïes
 * derrière les roues avant, diffuseur et quatre sorties d'échappement, jantes sombres à
 * branches fines et étriers dorés. Peinture bleue brillante (ombrage doux, reflets).
 * Nom et détails volontairement génériques : aucune marque ni logo.
 */
function buildGtSedan(carId: number): CarRig {
  const def = CARS[carId];
  const main = new THREE.Color(def?.color ?? '#1f4fc8');
  const dark = new THREE.Color('#121216');
  const glass = new THREE.Color('#141c28');
  const len = 54, half = len / 2, hw = 12.4, clearance = 2.2;
  const zNose = 9, zBelt = 11, zTail = 11.4;
  const cabRear = -16, cabFront = 9, roof = 17.8, ws = 10.5, rw = 9.5;
  const wheelR = 5.1, wheelX = [half - 10, -half + 9.6];
  const materials: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => (materials.push(m), m);
  const paint = reg(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: new THREE.Color('#9fb4d8') }));
  const mat = (c: THREE.ColorRepresentation, shininess = 20) => reg(new THREE.MeshPhongMaterial({ color: c, shininess }));
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const model = new THREE.Group();
  model.rotation.x = -Math.PI / 2;
  body.add(model);

  // Ailes un peu galbées au droit des roues, bouts arrondis vus de dessus.
  const width = (x: number) => {
    let w = hw;
    for (const wx of wheelX) w += 0.55 * smooth(1 - Math.abs(x - wx) / (wheelR + 4));
    const e = (Math.abs(x) - (half - 6)) / 6;
    if (e > 0) w *= Math.sqrt(Math.max(0, 1 - Math.min(1, e) ** 2.6)) * 0.22 + 0.78 * (1 - 0.2 * e * e);
    return w;
  };
  const topAt = (x: number) => {
    let z: number;
    if (x >= cabFront) z = zBelt + (zNose - zBelt) * smooth((x - cabFront) / (half - cabFront)) ** 1.3;
    else if (x <= cabRear) z = zBelt + (zTail - zBelt) * smooth((cabRear - x) / (cabRear + half));
    else z = zBelt;
    const e = (Math.abs(x) - (half - 2.2)) / 2.2;
    if (e > 0) z -= (1 - Math.sqrt(Math.max(0, 1 - e * e))) * 2.4;
    return z;
  };
  const bottomAt = (x: number) => {
    let z = clearance;
    for (const wx of wheelX) {
      const r = wheelR + 0.7, dx = x - wx;
      if (Math.abs(dx) < r) z = Math.max(z, Math.min(wheelR + Math.sqrt(r * r - dx * dx) * 0.9, topAt(x) - 2.6));
    }
    return z;
  };
  const se = (c: number, n: number) => Math.sign(c) * Math.abs(c) ** (2 / n);
  const NI = 64, NJ = 32;
  model.add(
    new THREE.Mesh(
      loftSmooth(NI, NJ, (i, j) => {
        const x = -half + (len * i) / (NI - 1);
        const t = (j / NJ) * Math.PI * 2;
        const w = width(x), top = topAt(x), bot = bottomAt(x);
        const mid = (bot + top) / 2, hh = (top - bot) / 2;
        const zr = se(Math.sin(t), 5);
        const z = mid + hh * zr;
        // Ligne de caisse marquée : flanc légèrement creusé sous l'épaule.
        const y = w * se(Math.cos(t), 5) * (1 - 0.07 * Math.max(0, zr) - 0.03 * smooth(1 - Math.abs(zr - 0.1) / 0.3));
        let c = main;
        if (z < bot + 0.7) c = dark;
        return { p: [x, y, z], c };
      }),
      paint,
    ),
  );

  // Habitacle : pare-brise très incliné, lunette fuyante, vitres latérales cerclées de noir.
  const roofAt = (x: number) => {
    const up = Math.min(smooth((x - cabRear) / rw), smooth((cabFront - x) / ws));
    return zBelt + (roof - zBelt) * Math.sqrt(up);
  };
  const CI = 40, CJ = 28;
  model.add(
    new THREE.Mesh(
      loftSmooth(CI, CJ, (i, j) => {
        const x = cabRear + ((cabFront - cabRear) * i) / (CI - 1);
        const t = (j / CJ) * Math.PI * 2;
        const zb = zBelt - 0.8, zt = Math.max(zb + 0.4, roofAt(x));
        const zr = se(Math.sin(t), 6);
        const z = (zb + zt) / 2 + ((zt - zb) / 2) * zr;
        const rel = (z - zBelt) / (roof - zBelt);
        const y = (hw - 1.2 - 2.4 * Math.max(0, rel)) * se(Math.cos(t), 6);
        const sloped = x < cabRear + rw * 0.95 || x > cabFront - ws * 0.95;
        const side = Math.abs(Math.cos(t)) > 0.55;
        const top = Math.sin(t) > 0.82;
        let c = glass;
        // Pavillon peint, montants avant et arrière à la couleur de la caisse.
        if (top && !sloped) c = main;
        else if (side && sloped && rel > 0.1) c = main;
        // Montant central noir et joint de vitre.
        if (side && !sloped && Math.abs(x + 3.5) < 0.9) c = dark;
        if (rel < 0.08) c = main;
        else if (rel < 0.14) c = dark;
        return { p: [x, y, z], c };
      }),
      paint,
    ),
  );

  const box = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number, rz = 0, ry = 0) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    b.position.set(x, y, z);
    b.rotation.set(0, ry, rz);
    model.add(b);
    return b;
  };
  const endX = (y: number, sign: number, z: number) => {
    let x = half;
    while (x > 0 && (width(sign * x) < Math.abs(y) || topAt(sign * x) < z)) x -= 0.05;
    return sign * x;
  };
  const black = mat('#0e0e11', 30);
  const chrome = mat('#c8ccd4', 80);
  const head = reg(new THREE.MeshBasicMaterial({ color: '#f4f8ff' }));
  const drl = reg(new THREE.MeshBasicMaterial({ color: '#bfe3ff' }));
  const brake = reg(new THREE.MeshBasicMaterial({ color: '#7a0d12' }));
  const tailDark = mat('#4a0a10', 40);

  // Avant : large calandre noire à double entourage, prises d'air, phares fins.
  const fz = zNose - 2.6;
  box(1.4, hw * 0.95, 2.6, black, endX(0, 1, fz) - 0.5, 0, fz);
  box(1.6, hw * 1.02, 0.35, chrome, endX(0, 1, fz + 1.3) - 0.5, 0, fz + 1.4);
  box(1.2, hw * 1.5, 2.4, black, endX(0, 1, clearance + 2) - 0.4, 0, clearance + 1.8);
  for (const side of [-1, 1]) {
    box(1.4, 3.4, 2.6, black, endX(side * hw * 0.72, 1, clearance + 2.2) - 0.5, side * hw * 0.72, clearance + 2.2);
    const y = side * hw * 0.68;
    box(2.8, hw * 0.42, 0.9, head, endX(y, 1, zNose - 1.2) - 1.2, y, zNose - 1.1, 0, -0.18);
    box(2.8, hw * 0.4, 0.3, drl, endX(y, 1, zNose - 1.9) - 1.2, y, zNose - 1.85, 0, -0.18);
    // Rétroviseurs noirs.
    box(2, 2.4, 1.4, black, cabFront - ws * 0.72, side * (hw + 0.6), zBelt + 1.1);
    // Ouïe derrière la roue avant.
    box(3.2, 0.3, 1, black, wheelX[0] - wheelR - 3, side * (width(wheelX[0] - wheelR - 3) + 0.05), zBelt - 3.2);
    // Bas de caisse noir.
    box(wheelX[0] - wheelX[1] - wheelR * 2 - 1, 0.5, 1.2, black, (wheelX[0] + wheelX[1]) / 2, side * (hw - 0.1), clearance + 0.8);
    // Poignées de portes.
    for (const px of [1, -9]) box(1.8, 0.25, 0.4, chrome, px, side * (hw - 0.05), zBelt - 1.4);
    // Feux arrière effilés qui débordent sur le côté.
    const ty = side * hw * 0.66;
    box(0.8, hw * 0.55, 1.3, brake, endX(ty, -1, zTail - 1.6) + 0.35, ty, zTail - 1.6);
    box(4, 0.5, 1.1, tailDark, -half + 3, side * (width(-half + 3) - 0.1), zTail - 1.6);
  }
  // Arrière : becquet de coffre, diffuseur et quatre sorties d'échappement.
  box(2, hw * 1.7, 0.6, paint, -half + 2.6, 0, zTail + 0.35, -0.12);
  box(2, hw * 1.6, 2.4, black, -half + 0.9, 0, clearance + 1.4);
  for (const side of [-1, 1]) {
    for (const k of [0.45, 0.7]) {
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.2, 12), chrome);
      ex.rotation.z = Math.PI / 2;
      ex.position.set(-half - 0.4, side * hw * k, clearance + 1.2);
      model.add(ex);
    }
  }

  // Roues : pneus taille basse, jantes sombres à dix branches fines, étriers dorés.
  const wheels: CarRig['wheels'] = [];
  const tyreW = 3.8;
  const tyre = new THREE.CylinderGeometry(wheelR, wheelR, tyreW, 24);
  const tyreMat = mat('#18181b', 8);
  const rimMat = mat('#2c2f36', 70);
  const lip = new THREE.CylinderGeometry(wheelR * 0.74, wheelR * 0.74, tyreW + 0.15, 24);
  const disc = new THREE.CylinderGeometry(wheelR * 0.5, wheelR * 0.5, 0.4, 16);
  const caliperMat = mat('#e0aa2a', 60);
  for (const wx of wheelX) {
    for (const side of [-1, 1]) {
      const steer = new THREE.Group();
      steer.name = 'steer';
      steer.position.set(wx, side * (hw - 1.1), wheelR);
      const spin = new THREE.Group();
      spin.add(new THREE.Mesh(tyre, tyreMat));
      const rim = new THREE.Mesh(lip, mat('#0c0c0e', 10));
      spin.add(rim);
      for (let k = 0; k < 10; k++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(wheelR * 1.42, 0.5, 0.42), rimMat);
        spoke.rotation.y = (k / 10) * Math.PI;
        spoke.position.y = side * (tyreW / 2 + 0.1);
        spin.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.6, 10), rimMat);
      hub.position.y = side * (tyreW / 2 + 0.15);
      spin.add(hub);
      steer.add(spin);
      // Disque et étrier : ne tournent pas avec la roue.
      const d = new THREE.Mesh(disc, mat('#8a8d94', 40));
      d.position.y = side * (tyreW / 2 - 0.2);
      steer.add(d);
      const cal = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.6), caliperMat);
      cal.position.set(-wheelR * 0.32, side * (tyreW / 2 - 0.05), wheelR * 0.3);
      steer.add(cal);
      model.add(steer);
      wheels.push({ steer, spin, front: wx > 0 });
    }
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { root, body, wheels, wheelR, brake, materials };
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
  if (carId === GT_SEDAN_ID) return buildGtSedan(carId);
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
