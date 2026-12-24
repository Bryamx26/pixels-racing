import * as THREE from 'three';
import { mount, recess, softPolygon } from './front';
import type { SedanMaterials } from './materials';
import { BODY, HALF } from './spec';
import { endX, topY } from './shape';

/**
 * Arrière : feux horizontaux en L avec segments LED (position, stop, clignotant, recul) qui
 * débordent sur l'aile, becquet de coffre, diffuseur à ailettes, quatre sorties d'échappement
 * creuses, plaque.
 */
export function buildRear(m: SedanMaterials, quality: 'high' | 'medium' | 'low'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Rear';
  const hi = quality === 'high';

  // ----- Feux arrière -----
  const lights = new THREE.Group();
  lights.name = 'RearLights';
  // Chaque feu est en deux parties : une sur le coffre (face plate) et une qui tourne sur l'aile.
  const outline: [number, number][] = [[-0.25, 0.04], [0.21, 0.058], [0.26, 0.03], [0.25, -0.05], [-0.21, -0.045], [-0.26, -0.006]];
  for (const side of [-1, 1]) {
    const lamp = new THREE.Group();
    lamp.name = side < 0 ? 'TaillightLeft' : 'TaillightRight';
    const part = (sx: number, inner: boolean) => {
      const unit = new THREE.Group();
      // Contour (z, y) côté droit, coordonnées de la pièce : x = +z ; sx l'allonge ou le raccourcit.
      const base = outline.map(([a, b]) => [a * sx, b] as [number, number]);
      const zy = side > 0 ? base : base.map(([a, b]) => [-a, b] as [number, number]).reverse();
      const shape = softPolygon(zy, 0.016);
      unit.add(recess(shape, 0.014, 0.006, { frame: m.blackGloss, wall: m.housing, back: m.tailLens }, 0.008, true));
      const led = (w: number, h: number, x: number, y: number, mat: THREE.Material) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), mat);
        b.position.set(x, y, -0.005);
        unit.add(b);
      };
      const hw = 0.26 * sx;
      if (inner) {
        // Barre haute et basse de la signature, stop au centre, clignotant et recul côté plaque.
        led(hw * 1.7, 0.016, side * hw * 0.1, 0.026, m.tail);
        led(hw * 1.6, 0.012, side * hw * 0.12, -0.032, m.tail);
        led(hw * 0.8, 0.022, side * hw * 0.25, -0.004, m.brake);
        led(0.07, 0.016, side * -hw * 0.7, -0.006, side < 0 ? m.turnL : m.turnR);
        led(0.05, 0.014, side * -hw * 0.7, 0.016, m.reverse);
      } else {
        // Coin de l'aile : retour en L de la signature.
        led(hw * 1.6, 0.016, side * -hw * 0.1, 0.026, m.tail);
        led(0.016, 0.07, side * hw * 0.78, -0.004, m.tail);
        led(hw * 1.5, 0.012, side * -hw * 0.1, -0.032, m.tail);
      }
      const cover = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 2 }), m.lensClear);
      cover.position.z = 0.003;
      unit.add(cover);
      return unit;
    };
    const cy = 0.915;
    const zi = side * 0.46, zo = side * 0.755;
    lamp.add(mount(part(0.62, true), endX(zi, cy, -1) - 0.012, cy, zi, -1, side * 0.03, 0.05));
    lamp.add(mount(part(0.36, false), endX(zo, cy, -1) - 0.012, cy, zo, -1, side * 0.47, 0.05));
    lights.add(lamp);
  }
  g.add(lights);

  // ----- Becquet de coffre (peint) -----
  const lipShape = new THREE.Shape();
  lipShape.moveTo(0, 0);
  lipShape.lineTo(0.09, 0);
  lipShape.quadraticCurveTo(0.03, 0.012, -0.012, 0.026);
  lipShape.lineTo(0, 0);
  const width = 1.36;
  const spoiler = new THREE.Mesh(new THREE.ExtrudeGeometry(lipShape, { depth: width, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 }), m.paint);
  // Profil dans le plan (x, y) de la voiture, extrudé en travers.
  const sx = -HALF + 0.085;
  spoiler.position.set(sx - 0.07, topY(sx, 0) - 0.006, -width / 2);
  spoiler.rotation.y = 0;
  spoiler.name = 'Spoiler';
  spoiler.castShadow = true;
  g.add(spoiler);

  // ----- Diffuseur : ailettes verticales -----
  const diff = new THREE.Group();
  diff.name = 'Diffuser';
  for (const z of [-0.3, -0.12, 0.12, 0.3]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.012), m.blackGloss);
    fin.position.set(endX(z, 0.32, -1) + 0.08, 0.29, z);
    diff.add(fin);
  }
  // Catadioptres.
  for (const side of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.022, 0.1), m.brake);
    r.position.set(endX(side * 0.78, 0.4, -1) - 0.002, 0.4, side * 0.78);
    r.rotation.y = side * 0.5;
    diff.add(r);
  }
  g.add(diff);

  // ----- Quatre sorties d'échappement -----
  const exhaust = new THREE.Group();
  exhaust.name = 'Exhaust';
  const seg = hi ? 28 : 14;
  const pipe = new THREE.CylinderGeometry(0.047, 0.047, 0.16, seg, 1, true);
  pipe.rotateZ(Math.PI / 2);
  const lipR = new THREE.TorusGeometry(0.047, 0.006, 6, seg);
  lipR.rotateY(Math.PI / 2);
  const inner = new THREE.CircleGeometry(0.044, seg);
  inner.rotateY(-Math.PI / 2);
  for (const side of [-1, 1]) {
    for (const k of [0.47, 0.6]) {
      const z = side * k, y = 0.255;
      const x = endX(z, 0.3, -1) - 0.02;
      const p = new THREE.Mesh(pipe, m.exhaust);
      p.position.set(x + 0.07, y, z);
      exhaust.add(p);
      const l = new THREE.Mesh(lipR, m.exhaust);
      l.position.set(x - 0.01, y, z);
      exhaust.add(l);
      const d = new THREE.Mesh(inner, m.cavity);
      d.position.set(x + 0.05, y, z);
      exhaust.add(d);
    }
  }
  g.add(exhaust);

  // ----- Séparation coffre / bouclier -----
  const seamPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 24; k++) {
    const z = -0.86 + (1.72 * k) / 24;
    seamPts.push(new THREE.Vector3(endX(z, 0.8, -1) - 0.0015, 0.8, z));
  }
  const seam = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 48, 0.0032, 4, false), m.seal);
  seam.name = 'BumperSeam';
  g.add(seam);

  // ----- Plaque arrière -----
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.11, 0.52), m.plate);
  plate.position.set(endX(0, 0.72, -1) - 0.004, 0.72, 0);
  plate.rotation.z = 0.06;
  g.add(plate);
  void BODY;
  return g;
}
