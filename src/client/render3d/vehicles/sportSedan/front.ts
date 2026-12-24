import * as THREE from 'three';
import type { SedanMaterials } from './materials';
import { HALF } from './spec';
import { endX } from './shape';

/**
 * Face avant : double calandre creusée (cadre, fond, lames verticales), phares effilés (coque
 * sombre, réflecteurs, signature LED, glace transparente), grande prise d'air centrale et deux
 * prises latérales avec leurs parois, lèvre basse.
 */

/** Rectangle aux coins arrondis (forme 2D), centré. */
export function roundedRect(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  const x0 = cx - w / 2, y0 = cy - h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + w - r, y0);
  s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  s.lineTo(x0 + w, y0 + h - r);
  s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  s.lineTo(x0 + r, y0 + h);
  s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

/** Polygone aux sommets arrondis (forme 2D). */
export function softPolygon(pts: [number, number][], r: number): THREE.Shape {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(r, da / 2), rb = Math.min(r, db / 2);
    const p1: [number, number] = [p[0] + ((a[0] - p[0]) / da) * ra, p[1] + ((a[1] - p[1]) / da) * ra];
    const p2: [number, number] = [p[0] + ((b[0] - p[0]) / db) * rb, p[1] + ((b[1] - p[1]) / db) * rb];
    if (i === 0) s.moveTo(p1[0], p1[1]);
    else s.lineTo(p1[0], p1[1]);
    s.quadraticCurveTo(p[0], p[1], p2[0], p2[1]);
  }
  s.closePath();
  return s;
}

/**
 * Ouverture creusée dans une face : cadre en relief, parois vers l'intérieur et fond sombre.
 * La forme est dessinée dans le plan (z, y) ; l'ouverture regarde vers +x (ou −x à l'arrière).
 */
export function recess(shape: THREE.Shape, depth: number, frame: number, m: { frame: THREE.Material; wall: THREE.Material; back: THREE.Material }, frameDepth = 0.012, open = false): THREE.Group {
  const g = new THREE.Group();
  // Cadre : la forme moins un contour intérieur, extrudé.
  const outer = new THREE.Shape(shape.getPoints(24));
  const inner = new THREE.Path(offsetPoints(shape.getPoints(24), -frame).reverse());
  outer.holes.push(inner);
  const fr = new THREE.ExtrudeGeometry(outer, { depth: frameDepth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 2, curveSegments: 12 });
  g.add(new THREE.Mesh(fr, m.frame));
  // Parois : contour intérieur extrudé vers l'arrière (sans couvercles).
  const wallShape = new THREE.Shape(offsetPoints(shape.getPoints(24), -frame));
  const wall = new THREE.ExtrudeGeometry(wallShape, { depth, bevelEnabled: false, curveSegments: 12 });
  // On ne garde que les faces latérales : groupe 1 d'ExtrudeGeometry.
  const side = wall.groups.find((gr) => gr.materialIndex === 1);
  // (avec un seul matériau les groupes sont ignorés : on limite donc la plage dessinée.)
  // Ouverte (optiques) : on voit l'intérieur ; sinon la face avant sombre bouche l'ouverture.
  if (side && open) wall.setDrawRange(side.start, side.count);
  const w = new THREE.Mesh(wall, m.wall);
  w.position.z = -depth;
  g.add(w);
  const back = new THREE.Mesh(new THREE.ShapeGeometry(wallShape), m.back);
  back.position.z = -depth + 0.001;
  g.add(back);
  return g;
}

/**
 * Pose une pièce dessinée face à +z (plan x, y) sur la face avant (dir = 1) ou arrière (−1) :
 * `yaw` l'oriente vers l'extérieur (positif = vers +z), `tilt` incline le haut vers l'arrière.
 * Le x local de la pièce devient −z (avant) ou +z (arrière).
 */
export function mount(obj: THREE.Object3D, x: number, y: number, z: number, dir: 1 | -1, yaw = 0, tilt = 0): THREE.Group {
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(obj);
  outer.add(inner);
  outer.position.set(x, y, z);
  outer.rotation.y = dir > 0 ? Math.PI / 2 - yaw : -Math.PI / 2 + yaw;
  inner.rotation.x = -tilt;
  return outer;
}

/** Points (z, y) du monde → points (x, y) d'une pièce posée sur la face avant (x = −z). */
export const fz = (pts: [number, number][]): [number, number][] => pts.map(([z, y]) => [-z, y]);
/** Idem pour la face arrière (x = +z). */
export const rz = (pts: [number, number][]): [number, number][] => pts;

/** Décale un contour fermé vers l'extérieur (d > 0) ou l'intérieur (d < 0), approximativement. */
export function offsetPoints(pts: THREE.Vector2[], d: number): THREE.Vector2[] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y;
  const sgn = area > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const tx = b.x - a.x, ty = b.y - a.y;
    const l = Math.hypot(tx, ty) || 1;
    // Normale extérieure pour un contour orienté dans le sens trigonométrique.
    return new THREE.Vector2(p.x + (ty / l) * d * sgn, p.y - (tx / l) * d * sgn);
  });
}

export function buildFront(m: SedanMaterials, quality: 'high' | 'medium' | 'low'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Front';
  const hi = quality === 'high';

  // ----- Double calandre -----
  const grille = new THREE.Group();
  grille.name = 'Grille';
  for (const side of [-1, 1]) {
    const cz = side * 0.175, cy = 0.6;
    // Haricot (coordonnées z, y autour de son centre) : coin intérieur bas étiré vers l'axe.
    const right: [number, number][] = [[-0.135, 0.085], [0.12, 0.09], [0.15, -0.02], [0.13, -0.095], [-0.145, -0.1], [-0.15, 0.0]];
    const zy = side > 0 ? right.map(([a, b]) => [-a, b] as [number, number]).reverse() : right;
    const kidney = softPolygon(fz(zy), 0.045);
    const unit = recess(kidney, 0.07, 0.016, { frame: m.chromeDark, wall: m.grille, back: m.cavity }, 0.014);
    // Lames verticales en retrait.
    if (quality !== 'low') {
      const n = hi ? 9 : 5;
      for (let k = 0; k < n; k++) {
        const xx = -0.115 + (0.23 * (k + 0.5)) / n;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.17, 0.035), m.grille);
        bar.position.set(xx, -0.005, -0.03);
        unit.add(bar);
      }
    }
    grille.add(mount(unit, endX(cz, cy, 1) - 0.004, cy, cz, 1, 0, 0.2));
  }
  g.add(grille);

  // ----- Phares -----
  const lights = new THREE.Group();
  lights.name = 'FrontLights';
  for (const side of [-1, 1]) {
    const head = new THREE.Group();
    head.name = side < 0 ? 'HeadlightLeft' : 'HeadlightRight';
    // Contour effilé (z, y) côté droit : large vers l'extérieur, pointe vers la calandre.
    const outline: [number, number][] = [[-0.23, 0.05], [0.05, 0.085], [0.22, 0.066], [0.235, -0.02], [0.13, -0.075], [-0.21, -0.04]];
    const zy = side > 0 ? outline : outline.map(([a, b]) => [-a, b] as [number, number]).reverse();
    const shape = softPolygon(fz(zy), 0.025);
    const cz = side * 0.585, cy = 0.665;
    head.add(recess(shape, 0.018, 0.008, { frame: m.blackGloss, wall: m.housing, back: m.housing }, 0.01, true));
    // Réflecteurs : deux optiques et la signature LED (deux anneaux).
    for (const k of [-0.09, 0.04]) {
      const lx = -side * k;
      const refl = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.008, hi ? 24 : 12), m.metal);
      refl.rotation.x = Math.PI / 2;
      refl.position.set(lx, -0.005, -0.013);
      head.add(refl);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.022, hi ? 16 : 8, hi ? 10 : 6, 0, Math.PI * 2, 0, Math.PI / 2), m.headBeam);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(lx, -0.005, -0.009);
      head.add(lens);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.0055, 6, hi ? 28 : 14), m.headLed);
      ring.position.set(lx, -0.005, -0.004);
      head.add(ring);
    }
    // Clignotant : trait orangé en bas du phare.
    const turn = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.006), side < 0 ? m.turnL : m.turnR);
    turn.position.set(-side * 0.06, -0.05, -0.004);
    turn.rotation.z = 0.12;
    head.add(turn);
    // Glace bombée transparente.
    const cover = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 3 }), m.lensClear);
    cover.position.z = 0.004;
    head.add(cover);
    lights.add(mount(head, endX(cz, cy, 1) + 0.022, cy, cz, 1, side * 0.42, 0.12));
  }
  g.add(lights);

  // ----- Bouclier : prises d'air -----
  const bumper = new THREE.Group();
  bumper.name = 'FrontBumper';
  const mats = { frame: m.blackGloss, wall: m.grille, back: m.cavity };
  // Prise centrale basse, large et trapézoïdale.
  const central = softPolygon([[-0.4, 0.06], [0.4, 0.06], [0.46, -0.07], [-0.46, -0.07]], 0.03);
  const cy = 0.31;
  const c = recess(central, 0.12, 0.014, mats);
  if (quality !== 'low') {
    // Lames horizontales de la prise centrale.
    for (const yy of [-0.02, 0.025]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.01, 0.03), m.grille);
      slat.position.set(0, yy, -0.05);
      c.add(slat);
    }
  }
  bumper.add(mount(c, endX(0, cy, 1) - 0.004, cy, 0, 1, 0, -0.05));
  // Prises latérales verticales, anguleuses.
  for (const side of [-1, 1]) {
    const pts: [number, number][] = [[-0.09, 0.11], [0.1, 0.07], [0.11, -0.1], [-0.11, -0.1]];
    const zy = side > 0 ? pts : pts.map(([a, b]) => [-a, b] as [number, number]).reverse();
    const sh = softPolygon(fz(zy), 0.02);
    const cz = side * 0.61, yy = 0.33;
    bumper.add(mount(recess(sh, 0.1, 0.012, mats), endX(cz, yy, 1) - 0.006, yy, cz, 1, side * 0.35, 0));
    // Rideau d'air vertical à l'extérieur.
    const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.025), m.cavity);
    curtain.position.set(endX(side * 0.79, 0.42, 1) - 0.02, 0.42, side * 0.79);
    curtain.rotation.y = side * 0.6;
    bumper.add(curtain);
  }
  // Lèvre avant noire.
  const lip = new THREE.Mesh(new THREE.ExtrudeGeometry(softPolygon([[-0.78, 0.012], [0.78, 0.012], [0.74, -0.012], [-0.74, -0.012]], 0.01), { depth: 0.09, bevelEnabled: false }), m.blackGloss);
  bumper.add(mount(lip, HALF - 0.26, 0.17, 0, 1));
  // Plaque avant.
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.11, 0.52), m.plate);
  plate.position.set(endX(0, 0.46, 1) + 0.002, 0.46, 0);
  plate.rotation.z = 0.08;
  bumper.add(plate);
  g.add(bumper);
  return g;
}
