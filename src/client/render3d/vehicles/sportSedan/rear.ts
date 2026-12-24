import * as THREE from 'three';
import { mesh, type Quality } from './body';
import type { SedanMaterials } from './materials';
import { DETAIL, FLANK, Sheet, TOP, flankPoint, flankTop, frame, inset, onRear, onSide, patch, path, ribbon, rounded, sOfZ } from './shape';

/** Feu arrière : de la malle à la pointe sur l'aile (vues arrière et de profil). */
const TAIL = rounded(
  [...onRear([[0.345, 0.795], [0.36, 0.86], [0.47, 0.905], [0.6, 0.95]]), ...onSide([[-2.36, 0.985], [-2.24, 0.985], [-2.06, 0.957], [-2.05, 0.94], [-2.14, 0.89], [-2.3, 0.828]]), ...onRear([[0.68, 0.8], [0.5, 0.79]])],
  0.015,
);
/** Partie basse noire : diffuseur et logements des échappements. */
const VALANCE = rounded(
  onRear([[0, 0.45], [0.42, 0.45], [0.53, 0.505], [0.68, 0.525], [0.83, 0.52], [0.845, 0.36], [0.8, 0.3], [0.4, 0.283], [0, 0.283], [-0.4, 0.283], [-0.8, 0.3], [-0.845, 0.36], [-0.83, 0.52], [-0.68, 0.525], [-0.53, 0.505], [-0.42, 0.45]]),
  0.025,
);

export function buildRear(m: SedanMaterials, q: Quality): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Rear';
  const cell = DETAIL[q].cell * 1.5;

  // ----- Feux rouges horizontaux -----
  const lights = new THREE.Group();
  lights.name = 'RearLights';
  const lens = new Sheet(), rim = new Sheet(), tail = new Sheet(), brake = new Sheet(), turn = new Sheet(), rev = new Sheet();
  patch(lens, FLANK, TAIL, q === 'low' ? 0.014 : 0.005, cell);
  if (q !== 'low') {
    frame(rim, FLANK, TAIL, 0.006, 0.008, 0);
    // Signature en L : une boucle sur l'aile, une autre sur la malle.
    const outer = [...onRear([[0.66, 0.945]]), ...onSide([[-2.36, 0.962], [-2.24, 0.962], [-2.13, 0.945], [-2.2, 0.9], [-2.32, 0.852]]), ...onRear([[0.665, 0.83]])];
    ribbon(tail, FLANK, path(outer, 50), 0.012, 0.007);
    ribbon(tail, FLANK, path(onRear([[0.605, 0.918], [0.5, 0.88], [0.4, 0.835], [0.6, 0.83]]), 30), 0.01, 0.007);
    ribbon(brake, FLANK, path([...onSide([[-2.24, 0.925], [-2.34, 0.91]]), ...onRear([[0.67, 0.89]])], 14), 0.02, 0.007);
    ribbon(brake, FLANK, path(onRear([[0.605, 0.872], [0.5, 0.855]]), 8), 0.014, 0.007);
    ribbon(turn, FLANK, path([...onSide([[-2.27, 0.89], [-2.35, 0.876]]), ...onRear([[0.67, 0.858]])], 12), 0.012, 0.007);
    ribbon(rev, FLANK, path(onRear([[0.6, 0.85], [0.47, 0.845]]), 8), 0.01, 0.0072);
  } else patch(tail, FLANK, inset(TAIL, 0.02), 0.018, 0.06);
  for (const s of [1, -1] as const) {
    const u = new THREE.Group();
    u.name = s < 0 ? 'TaillightLeft' : 'TaillightRight';
    u.add(mesh(lens.geometry(s), m.tailLens), mesh(rim.geometry(s), m.blackGloss), mesh(tail.geometry(s), m.tail), mesh(brake.geometry(s), m.brake), mesh(turn.geometry(s), s < 0 ? m.turnL : m.turnR), mesh(rev.geometry(s), m.reverse));
    lights.add(u);
  }
  g.add(lights);

  // ----- Becquet fin au bord de la malle -----
  const sp = new Sheet();
  const rows: THREE.Vector3[][] = [];
  const n = q === 'low' ? 8 : 28;
  for (let k = 0; k <= n; k++) {
    const u = k / n, s = sOfZ(0.7 * (1 - u), -1), y = flankTop(s), e = flankPoint(s, y);
    const h = 0.026 * Math.min(1, u * 5 + 0.05);
    const inX = e.x + 0.1;
    rows.push([new THREE.Vector3(inX, TOP(inX, e.z, 0.002).y, e.z), new THREE.Vector3(e.x + 0.03, y + h * 0.75 + 0.004, e.z), new THREE.Vector3(e.x - 0.03, y + h, e.z), new THREE.Vector3(e.x - 0.028, y + h - 0.012, e.z), new THREE.Vector3(e.x + 0.004, y - 0.018, e.z)]);
  }
  const up = [new THREE.Vector3(-0.2, 1, 0), new THREE.Vector3(-0.2, 1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-0.5, -1, 0)];
  for (let k = 0; k < n; k++) for (let j = 0; j < 4; j++) sp.quad(rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1], up[j].clone().normalize());
  const spoiler = mesh(sp.geometry(), m.blackGloss, 'Spoiler');
  spoiler.castShadow = true;
  g.add(spoiler);

  // ----- Bas de bouclier noir, diffuseur à ailettes -----
  const diff = new THREE.Group();
  diff.name = 'Diffuser';
  const val = new Sheet(), fins = new Sheet(), crease = new Sheet(), refl = new Sheet();
  patch(val, FLANK, VALANCE, q === 'low' ? 0.014 : 0.004, cell);
  if (q !== 'low') {
    for (const z of [0.115, 0.27]) ribbon(fins, FLANK, path(onRear([[z, 0.43], [z + 0.012, 0.36], [z + 0.02, 0.27]]), 8), 0.012, 0.03, 0.04);
    ribbon(fins, FLANK, path(onRear([[0.43, 0.3], [0.37, 0.405], [0.33, 0.425], [0, 0.427]]), 30), 0.014, 0.016, 0.02);
    // Arête peinte au-dessus des échappements, comme deux sourcils.
    ribbon(crease, FLANK, path(onRear([[0.42, 0.466], [0.53, 0.523], [0.68, 0.543], [0.84, 0.538]]), 24), 0.022, 0.012, 0.016);
    ribbon(refl, FLANK, path(onRear([[0.62, 0.478], [0.78, 0.486]]), 8), 0.016, 0.008, 0.006);
  }
  diff.add(mesh(val.geometry(1), m.blackGloss, 'Valance'), mesh(fins.geometry(), m.trimCarbon, 'Fins'), mesh(crease.geometry(), m.paint), mesh(refl.geometry(), m.brake, 'Reflectors'));
  g.add(diff);

  // ----- Quatre sorties d'échappement creuses -----
  const exhaust = new THREE.Group();
  exhaust.name = 'Exhaust';
  const seg = q === 'high' ? 32 : 14, R = 0.05;
  const pipe = new THREE.CylinderGeometry(R, R, 0.16, seg, 1, true).rotateZ(Math.PI / 2);
  const lipR = new THREE.TorusGeometry(R, 0.006, 8, seg).rotateY(Math.PI / 2);
  const hole = new THREE.CircleGeometry(R, seg).rotateY(-Math.PI / 2);
  for (const k of [0.535, 0.655, -0.535, -0.655]) {
    const e = flankPoint(sOfZ(Math.abs(k), -1), 0.36), y = 0.355;
    const p = mesh(pipe, m.exhaust), l = mesh(lipR, m.exhaust), d = mesh(hole, m.cavity);
    p.position.set(e.x + 0.055, y, k);
    l.position.set(e.x - 0.025, y, k);
    d.position.set(e.x - 0.008, y, k);
    exhaust.add(p, l, d);
  }
  g.add(exhaust);
  return g;
}
