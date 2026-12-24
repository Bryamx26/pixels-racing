import * as THREE from 'three';
import type { SedanMaterials } from './materials';
import { AXLE_F, BODY } from './spec';
import { loft, sideZ, smooth, topAt, topY } from './shape';
import { roofAt, B_PILLAR } from './body';

/**
 * Détails : rétroviseurs profilés (pied, coque peinte et noire, miroir, répétiteur), poignées
 * affleurantes, ouïes d'aile avant, antenne de toit en aileron de requin.
 */
export function buildDetails(m: SedanMaterials, quality: 'high' | 'medium' | 'low'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Details';
  const hi = quality === 'high';

  // ----- Rétroviseurs -----
  const mirrors = new THREE.Group();
  mirrors.name = 'Mirrors';
  const shellRings: THREE.Vector3[][] = [];
  const NI = hi ? 14 : 8, NJ = hi ? 16 : 10;
  for (let i = 0; i < NI; i++) {
    const u = i / (NI - 1);
    // Coque en goutte : arrondie devant, tronquée derrière (où se trouve le miroir).
    const x = -0.06 + u * 0.2;
    const k = Math.sqrt(Math.max(0, 1 - ((u - 0.15) / 0.85) ** 2)) * smooth(u / 0.15 + 0.4);
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < NJ; j++) {
      const t = (j / NJ) * Math.PI * 2;
      ring.push(new THREE.Vector3(x, Math.sin(t) * 0.055 * k, Math.cos(t) * 0.11 * k + 0.11));
    }
    shellRings.push(ring);
  }
  const shell = loft(shellRings, { caps: true, mat: (_i, j) => (Math.sin(((j + 0.5) / NJ) * Math.PI * 2) < -0.35 ? 1 : 0) });
  for (const side of [-1, 1]) {
    const mir = new THREE.Group();
    mir.name = side < 0 ? 'MirrorLeft' : 'MirrorRight';
    const s = new THREE.Mesh(shell, [m.paint, m.blackGloss]);
    s.castShadow = true;
    mir.add(s);
    // Miroir à l'arrière de la coque.
    const glass = new THREE.Mesh(new THREE.CircleGeometry(1, hi ? 20 : 10), m.chromeDark);
    glass.scale.set(0.1, 0.046, 1);
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(-0.058, 0, 0.11);
    mir.add(glass);
    // Répétiteur de clignotant sous la coque.
    const rep = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.006, 0.12), side < 0 ? m.turnL : m.turnR);
    rep.position.set(0.04, -0.05, 0.13);
    mir.add(rep);
    // Pied fin et aérodynamique.
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.12), m.blackGloss);
    stalk.position.set(0.03, -0.045, -0.01);
    stalk.rotation.x = 0.25;
    mir.add(stalk);
    const x = 0.56, y = topAt(0.56) + 0.06;
    mir.position.set(x, y, side * (sideZ(x, topAt(x) - 0.05) - 0.08));
    if (side < 0) mir.scale.z = -1;
    mirrors.add(mir);
  }
  g.add(mirrors);

  // ----- Poignées affleurantes -----
  const handles = new THREE.Group();
  handles.name = 'Handles';
  const handleGeo = new THREE.BoxGeometry(0.16, 0.022, 0.016);
  for (const side of [-1, 1]) {
    for (const x of [0.28, B_PILLAR - 0.42]) {
      const y = topAt(x) - 0.13;
      const h = new THREE.Mesh(handleGeo, m.chromeDark);
      h.position.set(x, y, side * (sideZ(x, y) + 0.002));
      handles.add(h);
    }
  }
  g.add(handles);

  // ----- Ouïes derrière les roues avant -----
  const gills = new THREE.Group();
  gills.name = 'Gills';
  for (const side of [-1, 1]) {
    const x = AXLE_F - 0.52, y = 0.66;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.012), m.blackGloss);
    frame.position.set(x, y, side * (sideZ(x, y) + 0.002));
    frame.rotation.z = 0.08;
    gills.add(frame);
    for (const dy of [-0.016, 0.016]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.016), m.chromeDark);
      fin.position.set(x, y + dy, side * (sideZ(x, y) + 0.006));
      fin.rotation.z = 0.08;
      gills.add(fin);
    }
  }
  g.add(gills);

  // ----- Antenne en aileron de requin -----
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.lineTo(0.17, 0);
  fin.quadraticCurveTo(0.05, 0.02, 0.0, 0.055);
  fin.lineTo(0, 0);
  const ant = new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3 }), m.paint);
  const ax = BODY.roofRear + 0.02;
  ant.position.set(ax - 0.17, roofAt(ax) + 0.02, -0.02);
  ant.name = 'Antenna';
  g.add(ant);
  void topY;
  return g;
}
