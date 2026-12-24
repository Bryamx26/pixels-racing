/**
 * Rafale R5 : citadine de rallye cinq portes, fidèle à la planche de décoration du joueur
 * (vert acide à l'avant, rose et cyan à l'arrière, pavillon noir, écope blanche, aileron à
 * dérives vertes, jantes blanches à 16 branches et étriers roses).
 *
 * Elle expose la même interface que la Tempête (SportSedan) : le rendu, les feux, la
 * déformation de la carrosserie et la caméra embarquée marchent sans rien changer ailleurs.
 */
import * as THREE from 'three';
import type { SportSedan, SportSedanWheel, WheelName } from '../sportSedan';
import { SedanLights } from '../sportSedan/lights';
import { createMaterials } from '../sportSedan/materials';
import { buildBody, topAt, widthAt } from './body';
import liveryUrl from './livery.png';
import { R_AXLE_R, RALLY_DATA, RALLY_SPEC } from './spec';

export { RALLY_DATA, RALLY_SPEC } from './spec';

const LIME = 0x8afa04, PINK = 0xf23585, WHITE = 0xf2f2f0;

let liveryTex: THREE.Texture | null = null;
function livery(): THREE.Texture {
  if (!liveryTex) {
    liveryTex = new THREE.TextureLoader().load(liveryUrl);
    liveryTex.colorSpace = THREE.SRGBColorSpace;
    liveryTex.anisotropy = 8;
  }
  return liveryTex;
}

let bodyCache: ReturnType<typeof buildBody> | null = null;

/** Abscisse de la tôle à la demi-largeur z, sur la face avant (dir 1) ou arrière (−1). */
function surfaceX(z: number, dir: 1 | -1): number {
  let a = dir > 0 ? 1.4 : -1.6, b = dir * RALLY_SPEC.length * 0.5;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (widthAt(m) > z) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** Bande qui épouse la face avant ou arrière, de z0 à z1, entre y0 et y1. */
function wrapStrip(dir: 1 | -1, z0: number, z1: number, y0: number, y1: number, out = 0.004): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n, x = surfaceX(Math.abs(z), dir) + dir * out;
    pos.push(x, y0, z, x, y1, z);
    if (i < n) {
      const k = i * 2;
      // Face tournée vers l'extérieur de la voiture.
      if ((dir > 0) === z1 > z0) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Roue complète (pneu, jante blanche à 16 branches, liseré vert, disque), axe z, face vers +z. */
function buildWheel(m: ReturnType<typeof createMaterials>, rimMat: THREE.Material, lip: THREE.Material): THREE.Group {
  const R = RALLY_SPEC.wheelRadius, r = RALLY_SPEC.rimRadius, w = RALLY_SPEC.tyreWidth;
  const g = new THREE.Group();
  const prof = [
    [r - 0.005, -w / 2 + 0.01], [r + 0.02, -w / 2 - 0.004], [R - 0.035, -w / 2 - 0.006], [R - 0.008, -w / 2 + 0.02],
    [R, -w / 2 + 0.05], [R, w / 2 - 0.05], [R - 0.008, w / 2 - 0.02], [R - 0.035, w / 2 + 0.006], [r + 0.02, w / 2 + 0.004], [r - 0.005, w / 2 - 0.01],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 48).rotateX(Math.PI / 2), m.tyre);
  g.add(tyre);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.004, r - 0.004, w - 0.02, 40, 1, true).rotateX(Math.PI / 2), rimMat);
  (barrel.material as THREE.Material).side = THREE.DoubleSide;
  g.add(barrel);
  const face = w / 2 - 0.035;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r - 0.006, 0.007, 6, 48), lip);
  ring.position.z = w / 2 - 0.012;
  g.add(ring);
  const spoke = new THREE.BoxGeometry(r - 0.06, 0.017, 0.022);
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Mesh(spoke, rimMat);
    const a = (i / 16) * Math.PI * 2;
    s.position.set(Math.cos(a) * (r / 2 + 0.02), Math.sin(a) * (r / 2 + 0.02), face);
    s.rotation.z = a;
    g.add(s);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.03, 20).rotateX(Math.PI / 2), rimMat);
  hub.position.z = face;
  g.add(hub);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.034, 16).rotateX(Math.PI / 2), m.chromeDark);
  cap.position.z = face + 0.004;
  g.add(cap);
  for (let i = 0; i < 5; i++) {
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.036, 6).rotateX(Math.PI / 2), m.chromeDark);
    const a = (i / 5) * Math.PI * 2;
    nut.position.set(Math.cos(a) * 0.042, Math.sin(a) * 0.042, face + 0.002);
    g.add(nut);
  }
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.026, 36).rotateX(Math.PI / 2), m.disc);
  disc.position.z = -0.01;
  g.add(disc);
  return g;
}

function buildCaliper(mat: THREE.Material): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.07, 0.05), mat);
  // En haut et vers l'arrière du disque, à l'intérieur de la jante (ne tourne pas).
  c.position.set(-0.11, 0.11, 0.03);
  c.rotation.z = -0.8;
  return c;
}

/** Tube de cage (ou de structure) entre deux points. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat);
  t.position.copy(a).addScaledVector(d, 0.5);
  t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return t;
}

function buildInterior(m: ReturnType<typeof createMaterials>): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Interior';
  const cage = new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.4, metalness: 0.3 });
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Plancher, planche de bord et console.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.03, 1.5), m.interior);
  floor.position.set(-0.35, 0.2, 0);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 1.4), m.blackMatte);
  dash.position.set(0.72, 0.84, 0);
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.3), m.blackMatte);
  binnacle.position.set(0.55, 0.96, -0.36);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), m.screen);
  screen.position.set(0.488, 0.965, -0.36);
  screen.rotation.y = -Math.PI / 2;
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.24), m.blackMatte);
  tunnel.position.set(0.05, 0.31, 0);
  g.add(floor, dash, binnacle, screen, tunnel);
  // Levier séquentiel et frein à main hydraulique.
  g.add(tube(v(0.2, 0.42, -0.08), v(0.12, 0.82, -0.14), 0.012, m.metal));
  g.add(tube(v(-0.05, 0.42, -0.09), v(0.0, 0.75, -0.16), 0.014, m.metal));
  // Baquets.
  const shell = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.7 });
  for (const z of [-0.36, 0.36]) {
    const seat = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.46), shell);
    base.position.set(0, 0.32, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.48), shell);
    back.position.set(-0.27, 0.7, 0);
    back.rotation.z = 0.2;
    const wing = new THREE.BoxGeometry(0.34, 0.5, 0.05);
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(wing, shell);
      b.position.set(-0.17, 0.62, s * 0.24);
      b.rotation.z = 0.2;
      seat.add(b);
    }
    const harness = new THREE.MeshStandardMaterial({ color: PINK, roughness: 0.8 });
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.05), harness);
      h.position.set(-0.2, 0.72, s * 0.09);
      h.rotation.z = 0.2;
      seat.add(h);
    }
    seat.add(base, back);
    seat.position.set(-0.5, 0, z);
    g.add(seat);
  }
  // Cage de sécurité : arceau principal, arceau avant le long des montants, croix, renforts de portes.
  const top = (x: number) => topAt(x) - 0.07;
  const hoopX = -0.95, frontX = 0.62;
  for (const s of [-1, 1]) {
    const zl = 0.66 * s, zu = 0.56 * s;
    g.add(tube(v(hoopX, 0.22, zl), v(hoopX, top(hoopX) - 0.02, zu), 0.022, cage));
    g.add(tube(v(frontX, 0.4, zl), v(0.18, top(0.18) - 0.03, zu), 0.022, cage));
    g.add(tube(v(0.18, top(0.18) - 0.03, zu), v(hoopX, top(hoopX) - 0.02, zu), 0.022, cage));
    g.add(tube(v(frontX, 0.45, zl), v(hoopX, 0.6, zl), 0.02, cage));
    g.add(tube(v(frontX, 0.6, zl), v(hoopX, 0.45, zl), 0.02, cage));
    g.add(tube(v(hoopX, top(hoopX) - 0.02, zu), v(-1.75, 0.5, 0.6 * s), 0.02, cage));
  }
  g.add(tube(v(hoopX, top(hoopX) - 0.02, -0.56), v(hoopX, top(hoopX) - 0.02, 0.56), 0.022, cage));
  g.add(tube(v(hoopX, top(hoopX) - 0.02, -0.56), v(hoopX, 0.25, 0.64), 0.02, cage));
  g.add(tube(v(0.18, top(0.18) - 0.03, -0.56), v(0.18, top(0.18) - 0.03, 0.56), 0.02, cage));
  // Volant (diamètre 35 cm, daim noir, repère rose en haut) : il tourne autour de sa colonne.
  const col = new THREE.Group();
  col.position.set(0.12, 0.88, -0.36);
  col.rotation.y = -Math.PI / 2;
  col.rotation.x = -0.32;
  const spin = new THREE.Group();
  spin.name = 'SteeringWheelSpin';
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.015, 8, 36), m.blackMatte);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.036), new THREE.MeshStandardMaterial({ color: PINK }));
  mark.position.y = 0.165;
  const hubW = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 16).rotateX(Math.PI / 2), m.blackMatte);
  spin.add(rim, mark, hubW);
  for (const a of [Math.PI / 2 + 0.3, Math.PI / 2 - 0.3 + Math.PI, -Math.PI / 2]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.025, 0.012), m.blackMatte);
    sp.position.set(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0);
    sp.rotation.z = a;
    spin.add(sp);
  }
  col.add(spin);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.4, 10).rotateX(Math.PI / 2), m.blackMatte);
  column.position.z = -0.2;
  col.add(column);
  g.add(col);
  return g;
}

/** Aileron arrière : plan noir sur deux mâts, dérives vert acide. */
function buildWing(m: ReturnType<typeof createMaterials>, lime: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = 'RearWing';
  const span = 1.5, x = -1.7, y = 1.385;
  const plane = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.022, span), m.blackGloss);
  plane.position.set(x, y, 0);
  plane.rotation.z = -0.1;
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.015, span), m.blackGloss);
  flap.position.set(x - 0.17, y + 0.035, 0);
  flap.rotation.z = -0.45;
  g.add(plane, flap);
  const plate = new THREE.Shape([new THREE.Vector2(0.12, 0.02), new THREE.Vector2(0.08, 0.07), new THREE.Vector2(-0.13, 0.08), new THREE.Vector2(-0.17, 0.035), new THREE.Vector2(-0.14, -0.06), new THREE.Vector2(0.09, -0.035)]);
  const plateGeo = new THREE.ExtrudeGeometry(plate, { depth: 0.012, bevelEnabled: false });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(plateGeo, lime);
    p.position.set(x - 0.02, y, s * (span / 2) - 0.006);
    g.add(p);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.014), m.blackGloss);
    mast.position.set(x + 0.02, y - 0.08, s * 0.32);
    g.add(mast);
  }
  return g;
}

/**
 * Construit la Rafale R5. Unités en mètres ; x vers l'avant, y vers le haut, z vers la droite.
 */
export function createRallyHatch(o: { realLights?: boolean } = {}): SportSedan {
  const m = createMaterials({ caliper: PINK });
  // La décoration remplace la peinture unie : le garage ne la teinte pas (couleur blanche).
  const paint = new THREE.MeshPhysicalMaterial({ map: livery(), color: 0xffffff, roughness: 0.34, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.06 });
  m.paint.dispose();
  m.paint = paint;
  const lime = new THREE.MeshPhysicalMaterial({ color: LIME, roughness: 0.35, clearcoat: 1 });
  const white = new THREE.MeshPhysicalMaterial({ color: WHITE, roughness: 0.3, clearcoat: 1 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xeeeeec, roughness: 0.35, metalness: 0.25 });

  const group = new THREE.Group();
  group.name = 'RallyHatch';
  const chassis = new THREE.Group();
  chassis.name = 'Chassis';
  group.add(chassis);
  const body = new THREE.Group();
  body.name = 'SprungBody';
  chassis.add(body);

  bodyCache ??= buildBody();
  const shell = new THREE.Mesh(bodyCache.shell, paint);
  shell.name = 'Shell';
  // Dessous des tôles (vu de l'habitacle) : gris sombre.
  const inner = new THREE.Mesh(bodyCache.shell, m.lining);
  inner.name = 'Lining';
  const glass = new THREE.Mesh(bodyCache.glass, m.glass);
  glass.name = 'Glass';
  (m.glass as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
  body.add(shell, inner, glass);

  // Écope de toit blanche.
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.42), white);
  scoop.position.set(0.0, topAt(0) + 0.012, 0);
  scoop.rotation.z = -0.03;
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.03), m.cavity);
  mouth.position.set(0.232, topAt(0) + 0.015, 0);
  mouth.rotation.y = Math.PI / 2;
  body.add(scoop, mouth);
  body.add(buildWing(m, lime));

  // Rétroviseurs : coque blanche, miroir côté arrière.
  for (const s of [-1, 1]) {
    const shellM = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.085, 0.16), white);
    shellM.position.set(0.62, 1.03, s * (widthAt(0.62) + 0.06));
    shellM.rotation.y = s * 0.12;
    const glassM = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), m.chromeDark);
    glassM.position.set(0.564, 1.03, s * (widthAt(0.62) + 0.06));
    glassM.rotation.y = -Math.PI / 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.08), m.blackMatte);
    arm.position.set(0.64, 1.0, s * (widthAt(0.64) - 0.01));
    body.add(shellM, glassM, arm);
  }
  // Lame avant et diffuseur.
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.014, 1.5), m.blackMatte);
  splitter.position.set(1.84, 0.09, 0);
  const diff = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 1.3), m.blackMatte);
  diff.position.set(-1.86, 0.27, 0);
  diff.rotation.z = 0.25;
  body.add(splitter, diff);
  // Échappement central.
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 16, 1, true).rotateZ(Math.PI / 2), m.exhaust);
  pipe.position.set(-1.98, 0.3, 0);
  body.add(pipe);

  // Feux : bandes émissives posées sur les phares et les feux dessinés dans la décoration.
  const lights = new THREE.Group();
  lights.name = 'Lights';
  for (const s of [-1, 1]) {
    const head = new THREE.Mesh(wrapStrip(1, s * 0.27, s * 0.6, 0.6, 0.665), m.headBeam);
    const drl = new THREE.Mesh(wrapStrip(1, s * 0.3, s * 0.62, 0.585, 0.598, 0.006), m.headLed);
    const turn = new THREE.Mesh(wrapStrip(1, s * 0.62, s * 0.7, 0.6, 0.63, 0.006), s < 0 ? m.turnL : m.turnR);
    const tail = new THREE.Mesh(wrapStrip(-1, s * 0.55, s * 0.82, 0.8, 0.9), m.tail);
    const brake = new THREE.Mesh(wrapStrip(-1, s * 0.58, s * 0.8, 0.83, 0.87, 0.006), m.brake);
    const rev = new THREE.Mesh(wrapStrip(-1, s * 0.5, s * 0.56, 0.8, 0.84, 0.006), m.reverse);
    lights.add(head, drl, turn, tail, brake, rev);
  }
  body.add(lights);
  body.add(buildInterior(m));

  // Roues.
  const wheelsG = new THREE.Group();
  wheelsG.name = 'Wheels';
  chassis.add(wheelsG);
  const wheels: SportSedanWheel[] = [];
  const pos = RALLY_DATA.wheelPositions;
  const defs: [WheelName, keyof typeof pos, boolean][] = [
    ['FrontLeft', 'frontLeft', true],
    ['FrontRight', 'frontRight', true],
    ['RearLeft', 'rearLeft', false],
    ['RearRight', 'rearRight', false],
  ];
  const proto = buildWheel(m, rimMat, lime);
  for (const [name, key, front] of defs) {
    const p = pos[key];
    const steer = new THREE.Group();
    steer.name = name;
    steer.position.set(p.x, p.y, p.z);
    const mirror = new THREE.Group();
    if (p.z < 0) mirror.rotation.y = Math.PI;
    const spin = proto.clone();
    spin.name = `${name}Spin`;
    mirror.add(spin, buildCaliper(m.caliper));
    steer.add(mirror);
    wheelsG.add(steer);
    wheels.push({ name, steer, spin, front });
  }
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.name !== 'Glass') obj.castShadow = true;
  });

  const sl = new SedanLights(m, body, o.realLights ?? false, RALLY_DATA.headlight);
  group.userData.vehicle = RALLY_DATA;
  let spinAngle = 0;
  void R_AXLE_R;
  return {
    group,
    body,
    wheels,
    materials: m,
    data: RALLY_DATA as unknown as SportSedan['data'],
    lights: sl,
    setHeadlights: (on) => sl.setHeadlights(on),
    setHighBeam: (on) => sl.setHighBeam(on),
    setBrakeLights: (on) => sl.setBrakeLights(on),
    setReverseLights: (on) => sl.setReverseLights(on),
    setTurnSignal: (s) => sl.setTurnSignal(s),
    setSteer(angle) {
      for (const w of wheels) if (w.front) w.steer.rotation.y = angle;
    },
    update(dt, speed) {
      spinAngle -= (speed * dt) / RALLY_SPEC.wheelRadius;
      for (const w of wheels) w.spin.rotation.z = w.steer.position.z < 0 ? -spinAngle : spinAngle;
      sl.update(dt);
    },
    dispose() {
      for (const mat of Object.values(m)) (mat as THREE.Material).dispose();
      lime.dispose();
      white.dispose();
      rimMat.dispose();
    },
  };
}
