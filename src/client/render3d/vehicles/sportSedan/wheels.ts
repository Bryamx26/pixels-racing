import * as THREE from 'three';
import type { SedanMaterials } from './materials';
import { SPEC } from './spec';

/**
 * Roue complète de 20 pouces, face extérieure vers +z : pneu taille basse (flancs bombés, bande
 * de roulement rainurée), jante à branches doubles concaves bicolores (noir et usiné), moyeu,
 * écrous, disque percé. L'étrier, qui ne tourne pas, est fourni à part.
 */
export function buildWheelSpin(m: SedanMaterials, quality: 'high' | 'medium' | 'low'): THREE.Group {
  const g = new THREE.Group();
  const seg = quality === 'high' ? 48 : quality === 'medium' ? 28 : 16;
  const R = SPEC.wheelRadius, W = SPEC.tyreWidth / 2, RR = SPEC.rimRadius;
  // ----- Pneu : profil tourné autour de l'axe -----
  const prof: THREE.Vector2[] = [];
  const P = (r: number, y: number) => prof.push(new THREE.Vector2(r, y));
  P(RR - 0.004, -W * 0.82);
  P(RR + 0.02, -W * 0.98);
  P(R - 0.045, -W * 1.02);
  P(R - 0.018, -W * 0.96);
  P(R - 0.004, -W * 0.82);
  P(R, -W * 0.6);
  P(R, W * 0.6);
  P(R - 0.004, W * 0.82);
  P(R - 0.018, W * 0.96);
  P(R - 0.045, W * 1.02);
  P(RR + 0.02, W * 0.98);
  P(RR - 0.004, W * 0.82);
  const tyre = new THREE.LatheGeometry(prof, seg);
  tyre.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(tyre, m.tyre));
  // Rainures longitudinales de la bande de roulement.
  if (quality !== 'low') {
    for (const y of [-0.06, -0.02, 0.02, 0.06]) {
      const groove = new THREE.Mesh(new THREE.TorusGeometry(R - 0.0005, 0.0035, 4, seg), m.cavity);
      groove.position.z = y;
      g.add(groove);
    }
    // Inscription du flanc : anneau légèrement plus clair.
    const wall = new THREE.Mesh(new THREE.RingGeometry(R - 0.05, R - 0.035, seg), m.tyreWall);
    wall.position.z = W * 1.025;
    g.add(wall);
  }
  // ----- Jante -----
  const barrel = new THREE.CylinderGeometry(RR, RR, W * 1.7, seg, 1, true);
  barrel.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(barrel, m.rim));
  const lip = new THREE.Mesh(new THREE.TorusGeometry(RR - 0.004, 0.008, 8, seg), m.rimMachined);
  lip.position.z = W * 0.8;
  g.add(lip);
  // Fond de jante sombre (on ne voit pas à travers la roue).
  const back = new THREE.Mesh(new THREE.CircleGeometry(RR, seg), m.cavity);
  back.position.z = -W * 0.6;
  g.add(back);
  // Branches doubles concaves : du moyeu (en retrait) jusqu'au bord de jante.
  const pairs = quality === 'low' ? 5 : 5;
  const zRim = W * 0.78, zHub = W * 0.45;
  const r0 = 0.07, r1 = RR - 0.01;
  const L = r1 - r0;
  const spokeGeo = new THREE.BoxGeometry(0.026, L, 0.03);
  const faceGeo = new THREE.BoxGeometry(0.014, L * 0.92, 0.004);
  for (let p = 0; p < pairs; p++) {
    for (const off of [-0.11, 0.11]) {
      const a = (p / pairs) * Math.PI * 2 + off;
      const arm = new THREE.Group();
      arm.rotation.z = a;
      const tilt = Math.atan2(zRim - zHub, L);
      const sp = new THREE.Mesh(spokeGeo, m.rim);
      sp.position.set(0, r0 + L / 2, (zHub + zRim) / 2);
      sp.rotation.x = tilt;
      // Les deux branches d'une paire se rejoignent vers le moyeu.
      sp.rotation.z = -off * 0.9;
      arm.add(sp);
      if (quality !== 'low') {
        const face = new THREE.Mesh(faceGeo, m.rimMachined);
        face.position.set(0, r0 + L / 2, (zHub + zRim) / 2 + 0.017);
        face.rotation.x = tilt;
        face.rotation.z = -off * 0.9;
        arm.add(face);
      }
      g.add(arm);
    }
  }
  // Moyeu, cache central et écrous.
  const hub = new THREE.CylinderGeometry(0.075, 0.08, 0.04, 20);
  hub.rotateX(Math.PI / 2);
  const hubM = new THREE.Mesh(hub, m.rim);
  hubM.position.z = zHub;
  g.add(hubM);
  const cap = new THREE.CylinderGeometry(0.03, 0.03, 0.012, 20);
  cap.rotateX(Math.PI / 2);
  const capM = new THREE.Mesh(cap, m.rimMachined);
  capM.position.z = zHub + 0.024;
  g.add(capM);
  if (quality !== 'low') {
    const bolt = new THREE.CylinderGeometry(0.0085, 0.0085, 0.018, 6);
    bolt.rotateX(Math.PI / 2);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      const b = new THREE.Mesh(bolt, m.metal);
      b.position.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, zHub + 0.022);
      g.add(b);
    }
  }
  // ----- Disque de frein percé -----
  const disc = new THREE.CylinderGeometry(0.2, 0.2, 0.032, seg);
  disc.rotateX(Math.PI / 2);
  const discM = new THREE.Mesh(disc, m.disc);
  discM.position.z = W * 0.05;
  g.add(discM);
  const bell = new THREE.CylinderGeometry(0.095, 0.1, 0.06, 20);
  bell.rotateX(Math.PI / 2);
  const bellM = new THREE.Mesh(bell, m.rim);
  bellM.position.z = W * 0.25;
  g.add(bellM);
  if (quality === 'high') {
    const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.006, 6), m.cavity, 40);
    const o = new THREE.Object3D();
    let k = 0;
    for (const [r, n, ph] of [[0.15, 20, 0], [0.175, 20, 0.08]] as const) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ph;
        o.position.set(Math.cos(a) * r, Math.sin(a) * r, W * 0.05 + 0.0165);
        o.updateMatrix();
        holes.setMatrixAt(k++, o.matrix);
      }
    }
    g.add(holes);
  }
  g.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.castShadow = true;
  });
  return g;
}

/** Étrier de frein (fixe) : arc posé sur le disque, à l'arrière en haut de la roue. */
export function buildCaliper(m: SedanMaterials, front: boolean): THREE.Mesh {
  // Étrier en arc : quatre pistons sous un capot arrondi, posé à cheval sur le disque.
  const geo = new THREE.TorusGeometry(0.185, 0.032, 8, 16, 0.42 * Math.PI);
  geo.scale(1, 1, 1.25);
  const c = new THREE.Mesh(geo, m.caliper);
  c.position.z = SPEC.tyreWidth * 0.05 + 0.02;
  // Derrière l'axe, en haut (vu du côté droit, x avant) ; un peu plus bas à l'arrière.
  c.rotation.z = front ? 0.53 * Math.PI : 0.6 * Math.PI;
  c.castShadow = true;
  return c;
}
