import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SedanMaterials } from './materials';

/**
 * Habitacle visible à travers les vitres (conduite à gauche) : plancher, sièges baquets avant,
 * banquette arrière, appuie-têtes, planche de bord, volant, console, écran, contre-portes.
 * Peu de polygones : seuls les volumes visibles de l'extérieur et depuis le siège conducteur.
 */
export function buildInterior(m: SedanMaterials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Interior';
  const rb = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => {
    const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat);
    b.position.set(x, y, z);
    b.rotation.z = rz;
    g.add(b);
    return b;
  };
  // Plancher et tunnel central.
  rb(2.3, 0.06, 1.5, 0.02, m.interior, -0.45, 0.32, 0);
  rb(1.6, 0.16, 0.24, 0.04, m.interior, -0.3, 0.42, 0);
  // Sièges avant : assise, dossier enveloppant (joues), appuie-tête intégré.
  for (const z of [-0.37, 0.37]) {
    rb(0.5, 0.12, 0.5, 0.04, m.leather, -0.25, 0.47, z);
    rb(0.5, 0.06, 0.1, 0.03, m.leather, -0.25, 0.54, z - 0.22);
    rb(0.5, 0.06, 0.1, 0.03, m.leather, -0.25, 0.54, z + 0.22);
    rb(0.12, 0.62, 0.5, 0.05, m.leather, -0.53, 0.8, z, -0.2);
    rb(0.1, 0.18, 0.28, 0.05, m.leather, -0.62, 1.17, z, -0.2);
    // Logo de siège lumineux : un simple liseré bleu.
    rb(0.02, 0.025, 0.12, 0.01, m.screen, -0.555, 1.02, z, -0.2);
  }
  // Banquette arrière et appuie-têtes.
  rb(0.5, 0.14, 1.0, 0.05, m.leather, -1.12, 0.5, 0);
  rb(0.14, 0.52, 1.0, 0.06, m.leather, -1.38, 0.8, 0, -0.25);
  for (const z of [-0.42, 0, 0.42]) rb(0.09, 0.14, 0.24, 0.04, m.leather, -1.46, 1.11, z, -0.25);
  // Tablette arrière.
  rb(0.42, 0.03, 1.42, 0.01, m.interior, -1.68, 1.0, 0, 0.12);
  // Planche de bord : volume qui épouse le pare-brise, avec une bande décorative.
  const dashShape = new THREE.Shape();
  dashShape.moveTo(0.78, 0.6);
  dashShape.lineTo(0.78, 0.92);
  dashShape.quadraticCurveTo(0.6, 0.98, 0.42, 0.96);
  dashShape.quadraticCurveTo(0.3, 0.94, 0.3, 0.84);
  dashShape.lineTo(0.42, 0.62);
  dashShape.lineTo(0.78, 0.6);
  const dash = new THREE.Mesh(new THREE.ExtrudeGeometry(dashShape, { depth: 1.44, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }), m.interior);
  dash.position.z = -0.72;
  g.add(dash);
  rb(0.02, 0.03, 1.36, 0.01, m.trimCarbon, 0.31, 0.83, 0);
  // Combiné d'instruments et grand écran central.
  rb(0.04, 0.12, 0.3, 0.02, m.screen, 0.45, 0.98, -0.37, 0.35);
  rb(0.03, 0.16, 0.34, 0.015, m.screen, 0.48, 1.0, 0, 0.25);
  // Console centrale et levier.
  rb(0.6, 0.12, 0.22, 0.03, m.trimCarbon, 0.05, 0.6, 0);
  rb(0.08, 0.06, 0.06, 0.02, m.leather, -0.02, 0.69, 0);
  // Volant : jante, branches, moyeu, colonne.
  const wheel = new THREE.Group();
  wheel.name = 'SteeringWheel';
  // Partie qui tourne avec le volant du joueur (rotation.z, positif = vers la gauche).
  const spinner = new THREE.Group();
  spinner.name = 'SteeringWheelSpin';
  wheel.add(spinner);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 10, 36), m.leather);
  spinner.add(rim);
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.02), m.trimCarbon);
    s.position.set(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0);
    s.rotation.z = a;
    spinner.add(s);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.05, 16), m.trimCarbon);
  hub.rotation.x = Math.PI / 2;
  spinner.add(hub);
  // Plan du volant face au conducteur, incliné.
  wheel.rotateY(Math.PI / 2);
  wheel.rotateX(0.42);
  wheel.position.set(0.26, 0.93, -0.37);
  g.add(wheel);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.26, 10), m.interior);
  column.rotation.z = Math.PI / 2 - 0.42;
  column.position.set(0.38, 0.88, -0.37);
  g.add(column);
  // Contre-portes et accoudoirs.
  for (const z of [-0.69, 0.69]) {
    rb(1.9, 0.42, 0.05, 0.02, m.interior, -0.45, 0.7, z);
    rb(1.5, 0.05, 0.12, 0.02, m.leather, -0.45, 0.78, z - Math.sign(z) * 0.06);
  }
  g.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.receiveShadow = true;
  });
  return g;
}
