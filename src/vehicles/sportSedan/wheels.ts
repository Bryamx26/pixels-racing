import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SedanMaterials } from './materials';
import { SPEC } from './spec';

/**
 * Roue complète de 20 pouces, face extérieure vers +z : pneu taille basse (flancs bombés, bande
 * de roulement rainurée), jante à dix branches en Y, noire à arêtes usinées, moyeu,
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
  // v proportionnel à la longueur du profil : le relief n'est pas étiré sur la bande de roulement.
  const cum = [0];
  for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + prof[i].distanceTo(prof[i - 1]));
  const tuv = tyre.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setY(i, cum[i % prof.length] / cum[prof.length - 1]);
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
  g.add(new THREE.Mesh(barrel, m.cavity));
  const lip = new THREE.Mesh(new THREE.TorusGeometry(RR - 0.004, 0.008, 8, seg), m.rimMachined);
  lip.position.z = W * 0.8;
  g.add(lip);
  // Fond de jante sombre (on ne voit pas à travers la roue).
  const back = new THREE.Mesh(new THREE.CircleGeometry(RR, seg), m.cavity);
  back.position.z = -W * 0.6;
  g.add(back);
  // Dix branches fines en Y, noires à arêtes usinées, qui s'ouvrent vers le bord de jante.
  const zRim = W * 0.8, zHub = W * 0.5;
  const N = 10, rFork = 0.135, r0 = 0.045, r1 = RR - 0.006;
  const beam = (a0: number, ra: number, a1: number, rb: number, w: number, za: number, zb: number) => {
    const A = new THREE.Vector3(Math.cos(a0) * ra, Math.sin(a0) * ra, za), B = new THREE.Vector3(Math.cos(a1) * rb, Math.sin(a1) * rb, zb);
    const len = A.distanceTo(B), dir = B.clone().sub(A).normalize();
    const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize(), up = dir.clone().cross(side).normalize();
    if (up.z < 0) up.negate();
    const place = (geo: THREE.BufferGeometry, mat: THREE.Material, lift: number) => {
      const o = new THREE.Mesh(geo, mat);
      o.matrix.makeBasis(dir, side.clone(), dir.clone().cross(side)).setPosition(A.clone().add(B).multiplyScalar(0.5).addScaledVector(up, lift));
      o.matrix.decompose(o.position, o.quaternion, o.scale);
      g.add(o);
    };
    place(new THREE.BoxGeometry(len, w, 0.028), m.rim, -0.014);
    if (quality !== 'low') place(new THREE.BoxGeometry(len, w * 0.5, 0.003), m.rimMachined, 0.0012);
  };
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2 + Math.PI / 2;
    const zF = zHub + (zRim - zHub) * 0.35;
    beam(a, r0, a, rFork, 0.019, zHub, zF);
    beam(a, rFork - 0.006, a + 0.13, r1, 0.0135, zF, zRim);
    beam(a, rFork - 0.006, a - 0.13, r1, 0.0135, zF, zRim);
  }
  // Moyeu, cache central et écrous.
  const hub = new THREE.CylinderGeometry(0.052, 0.058, 0.04, 24);
  hub.rotateX(Math.PI / 2);
  const hubM = new THREE.Mesh(hub, m.rim);
  hubM.position.z = zHub;
  g.add(hubM);
  const cap = new THREE.CylinderGeometry(0.026, 0.026, 0.012, 24);
  cap.rotateX(Math.PI / 2);
  const capM = new THREE.Mesh(cap, m.rimMachined);
  capM.position.z = zHub + 0.024;
  g.add(capM);
  if (quality !== 'low') {
    const bolt = new THREE.CylinderGeometry(0.007, 0.007, 0.018, 6);
    bolt.rotateX(Math.PI / 2);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      const b = new THREE.Mesh(bolt, m.metal);
      b.position.set(Math.cos(a) * 0.04, Math.sin(a) * 0.04, zHub + 0.022);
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
  return merged(g);
}

/** Regroupe les pièces par matériau : une roue ne coûte que quelques appels de dessin. */
function merged(src: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const c of [...src.children]) {
    const o = c as THREE.Mesh;
    if (!o.isMesh || (o as unknown as THREE.InstancedMesh).isInstancedMesh) {
      out.add(c);
      continue;
    }
    o.updateMatrix();
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix);
    const mat = o.material as THREE.Material;
    by.set(mat, [...(by.get(mat) ?? []), geo]);
  }
  for (const [mat, list] of by) {
    const o = new THREE.Mesh(mergeGeometries(list), mat);
    o.castShadow = true;
    out.add(o);
  }
  return out;
}

/** Étrier de frein (fixe) : arc posé sur le disque, à l'arrière en haut de la roue. */
export function buildCaliper(m: SedanMaterials, back: boolean): THREE.Mesh {
  // Étrier en arc : quatre pistons sous un capot arrondi, posé à cheval sur le disque.
  const geo = new THREE.TorusGeometry(0.185, 0.032, 8, 16, 0.42 * Math.PI);
  geo.scale(1, 1, 1.25);
  const c = new THREE.Mesh(geo, m.caliper);
  c.position.z = SPEC.tyreWidth * 0.05 + 0.02;
  // Du côté de l'arrière (−x) ou de l'avant du repère local de la roue.
  c.rotation.z = (back ? 0.8 : -0.2) * Math.PI;
  c.castShadow = true;
  return c;
}
