import * as THREE from 'three';
import { mesh, type Quality } from './body';
import type { SedanMaterials } from './materials';
import { FLANK, type P2, Sheet, TOP, onSide, patch, path, ribbon, rounded } from './shape';

/** Rétroviseurs noirs, poignées, ouïes d'aile, antenne. */
export function buildDetails(m: SedanMaterials, q: Quality): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Details';
  const hi = q === 'high';

  // ----- Rétroviseurs : coque noire en goutte, miroir, répétiteur, pied sur la porte -----
  const mirrors = new THREE.Group();
  mirrors.name = 'Mirrors';
  const shell = new THREE.SphereGeometry(1, hi ? 28 : 14, hi ? 18 : 10);
  const p = shell.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Forme de boîte arrondie, coupée net à l'arrière et effilée vers le bout.
    const k = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) ** 0.45;
    (x /= k), (y /= k), (z /= k);
    x = Math.max(-0.5, x);
    const t = (z + 1) / 2;
    p.setXYZ(i, x * 0.085 * (1 - 0.3 * t) - 0.03 * t, y * 0.058 * (1 - 0.18 * t) + 0.018 * t + (y < 0 ? 0.012 * x : 0), z * 0.118);
  }
  shell.computeVertexNormals();
  const X = 0.56, Y = 1.075, Z = 0.945;
  for (const s of [-1, 1]) {
    const u = new THREE.Group();
    u.name = s < 0 ? 'MirrorLeft' : 'MirrorRight';
    const sh = mesh(shell, m.blackGloss);
    sh.castShadow = true;
    const gl = mesh(new THREE.CircleGeometry(1, 24), m.chromeDark);
    gl.scale.set(0.095, 0.042, 1);
    gl.rotation.y = -Math.PI / 2;
    gl.position.set(-0.056, 0.008, 0.005);
    const rep = mesh(new THREE.BoxGeometry(0.012, 0.007, 0.08), s < 0 ? m.turnL : m.turnR);
    rep.position.set(0.069, 0.006, 0.02);
    rep.rotation.y = 0.12;
    const foot = mesh(new THREE.BoxGeometry(0.075, 0.022, 0.1), m.blackGloss);
    foot.position.set(0.01, -0.052, -0.1);
    foot.rotation.x = 0.35;
    u.add(sh, gl, rep, foot);
    u.scale.setScalar(1.12);
    u.position.set(X, Y, s * Z);
    if (s < 0) u.scale.z = -1.12;
    mirrors.add(u);
  }
  g.add(mirrors);

  // ----- Poignées de porte : barrette peinte dans une cuvette sombre -----
  const cup = new Sheet(), bar = new Sheet();
  for (const [x, y] of [[-0.0, 0.872], [-1.0, 0.922]] as const) {
    const o: P2[] = [];
    for (let k = 0; k < 24; k++) o.push([x + Math.cos((k / 24) * Math.PI * 2) * 0.1, y - 0.006 + Math.sin((k / 24) * Math.PI * 2) * 0.034]);
    ribbon(cup, FLANK, onSide(o), 0.004, 0.002, 0, true);
    ribbon(bar, FLANK, path(onSide([[x + 0.105, y - 0.004], [x + 0.05, y + 0.004], [x - 0.05, y + 0.006], [x - 0.105, y + 0.002]]), 14), 0.024, 0.022, 0.024);
  }
  const handles = new THREE.Group();
  handles.name = 'Handles';
  handles.add(mesh(cup.geometry(), m.seal), mesh(bar.geometry(), m.paint));
  g.add(handles);

  // ----- Ouïes : crosse noire qui lance la ligne de caractère -----
  const gill = new Sheet(), blade = new Sheet();
  patch(gill, FLANK, rounded(onSide([[1.335, 0.805], [1.25, 0.782], [1.06, 0.79], [1.06, 0.776], [1.19, 0.758], [1.135, 0.705], [1.16, 0.7], [1.255, 0.755]]), 0.006), 0.004, 0.03);
  ribbon(blade, FLANK, path(onSide([[1.31, 0.795], [1.24, 0.772], [1.07, 0.783]]), 12), 0.008, 0.01, 0.006);
  const gills = new THREE.Group();
  gills.name = 'Gills';
  gills.add(mesh(gill.geometry(), m.blackGloss), mesh(blade.geometry(), m.chromeDark));
  g.add(gills);

  // ----- Antenne en aileron, au bout du toit -----
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.lineTo(0.15, 0);
  fin.quadraticCurveTo(0.05, 0.015, 0, 0.042);
  const ant = mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 3 }), m.roof, 'Antenna');
  const at = TOP(-0.95, 0, 0);
  ant.position.set(-1.0, at.y - 0.008, -0.01);
  ant.rotation.z = 0.12;
  g.add(ant);
  return g;
}
