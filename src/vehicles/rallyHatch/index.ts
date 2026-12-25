/**
 * Rafale R5 : compacte de rallye cinq portes, copie de l'image fournie par le joueur (vues de côté,
 * de dessus, de face, d'arrière et de trois quarts), sans marque ni logo. La carrosserie est
 * sculptée hors ligne (model.ts, tools/rafale) ; roues, habitacle et échappement sont construits ici.
 * Teinte unie, au choix dans le garage.
 *
 * Elle expose la même interface que la Tempête (SportSedan) : le rendu, les feux, la
 * déformation de la carrosserie et la caméra embarquée marchent sans rien changer ailleurs.
 */
import * as THREE from 'three';
import type { SportSedan, SportSedanWheel, WheelName } from '../sportSedan';
import { SedanLights } from '../sportSedan/lights';
import { createMaterials } from '../sportSedan/materials';
import { rallyModel } from './model';
import { RALLY_DATA, RALLY_SPEC } from './spec';

export { loadRallyModel } from './model';
export { RALLY_DATA, RALLY_SPEC } from './spec';

/** Gris de l'image : teinte d'origine. */
export const RALLY_GREY = '#8a8c92';

/** Pneu dessiné un peu plus étroit que celui de la physique : il reste sous l'aile, comme sur l'image. */
const TYRE_WIDTH = 0.215;

type Materials = ReturnType<typeof createMaterials>;

/** Roue (pneu, jante grise à 14 branches et bord poli, disque), axe z, face vers +z. */
function buildWheel(m: Materials, rimMat: THREE.Material, lip: THREE.Material, dark: THREE.Material): THREE.Group {
  const R = RALLY_SPEC.wheelRadius, r = RALLY_SPEC.rimRadius, w = TYRE_WIDTH;
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = z;
    g.add(mesh);
    return mesh;
  };
  const lathe = (p: [number, number][], seg = 72) => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), seg).rotateX(Math.PI / 2);
  const f = w / 2;
  add(lathe([
    [r - 0.004, -f + 0.012], [r + 0.01, -f], [R - 0.022, -f + 0.002], [R - 0.006, -f + 0.014], [R, -f + 0.035],
    [R, f - 0.035], [R - 0.006, f - 0.014], [R - 0.022, f - 0.002], [r + 0.01, f], [r - 0.004, f - 0.012],
  ]), m.tyre);
  // Bord de jante : large lèvre polie, gorge sombre, puis le fût.
  add(lathe([[r - 0.024, f - 0.03], [r - 0.02, f - 0.014], [r - 0.012, f - 0.008], [r - 0.004, f - 0.007], [r + 0.002, f - 0.012]]), lip);
  add(lathe([[r - 0.028, -f + 0.02], [r - 0.034, f - 0.05], [r - 0.024, f - 0.03]]), rimMat);
  const back = add(new THREE.CircleGeometry(r - 0.02, 48), dark, -0.04);
  back.name = 'WheelBack';
  // 14 branches effilées, évasées au moyeu comme sur l'image.
  const spoke = new THREE.Shape();
  const half: [number, number][] = [[0.09, 0.0145], [0.104, 0.0105], [0.125, 0.0082], [0.17, 0.0066], [r - 0.03, 0.0052]];
  half.forEach(([a, b], i) => (i ? spoke.lineTo(a, b) : spoke.moveTo(a, b)));
  [...half].reverse().forEach(([a, b]) => spoke.lineTo(a, -b));
  const sg = new THREE.ExtrudeGeometry(spoke, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.0025, bevelSegments: 2 });
  // Branches légèrement bombées : le milieu avance vers l'extérieur.
  const at = sg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) + 0.008 * Math.sin((Math.PI * (at.getX(i) - 0.06)) / (r - 0.06)));
  sg.computeVertexNormals();
  const face = f - 0.05;
  for (let i = 0; i < 14; i++) add(sg, rimMat, face).rotation.z = ((i + 0.5) / 14) * Math.PI * 2 + Math.PI / 2;
  // Moyeu : couronne, cuvette, cinq écrous et cache.
  add(lathe([[0.1, face - 0.004], [0.098, face + 0.022], [0.09, face + 0.03], [0.074, face + 0.03], [0.07, face + 0.022], [0.068, face + 0.004], [0.0, face + 0.004]], 48), rimMat);
  add(new THREE.CylinderGeometry(0.029, 0.031, 0.026, 28).rotateX(Math.PI / 2), lip, face + 0.014);
  add(new THREE.CylinderGeometry(0.024, 0.024, 0.028, 28).rotateX(Math.PI / 2), rimMat, face + 0.0145);
  const nut = new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 6).rotateX(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const n = add(nut, dark, face + 0.009);
    n.position.x = Math.cos(a) * 0.05;
    n.position.y = Math.sin(a) * 0.05;
  }
  add(new THREE.CylinderGeometry(0.185, 0.185, 0.024, 48).rotateX(Math.PI / 2), m.disc);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 32).rotateX(Math.PI / 2), dark);
  return g;
}

function buildCaliper(mat: THREE.Material): THREE.Mesh {
  // Arc serré sur l'avant du disque, derrière les branches (ne tourne pas).
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.2, -0.42, 0.62, false);
  s.absarc(0, 0, 0.125, 0.62, -0.42, true);
  const c = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 10 }), mat);
  c.position.z = 0.012;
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

function buildInterior(m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Interior';
  const cage = new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.4, metalness: 0.3 });
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Plancher, planche de bord et console.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.03, 1.5), m.interior);
  floor.position.set(-0.35, 0.2, 0);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 1.4), m.blackMatte);
  dash.position.set(0.56, 0.76, 0);
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.3), m.blackMatte);
  binnacle.position.set(0.42, 0.89, -0.36);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), m.screen);
  screen.position.set(0.358, 0.895, -0.36);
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
    const harness = new THREE.MeshStandardMaterial({ color: 0x8c1a1a, roughness: 0.8 });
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
  const roof = (x: number) => (x > 0 ? 1.29 : 1.255);
  const top = (x: number) => roof(x) - 0.07;
  const hoopX = -0.95, frontX = 0.62;
  for (const s of [-1, 1]) {
    const zl = 0.66 * s, zu = 0.44 * s;
    g.add(tube(v(hoopX, 0.22, zl), v(hoopX, top(hoopX) - 0.02, zu), 0.022, cage));
    g.add(tube(v(frontX, 0.4, zl), v(0.18, top(0.18) - 0.03, zu), 0.022, cage));
    g.add(tube(v(0.18, top(0.18) - 0.03, zu), v(hoopX, top(hoopX) - 0.02, zu), 0.022, cage));
    g.add(tube(v(frontX, 0.45, zl), v(hoopX, 0.6, zl), 0.02, cage));
    g.add(tube(v(frontX, 0.6, zl), v(hoopX, 0.45, zl), 0.02, cage));
    g.add(tube(v(hoopX, top(hoopX) - 0.02, zu), v(-1.75, 0.5, 0.6 * s), 0.02, cage));
  }
  g.add(tube(v(hoopX, top(hoopX) - 0.02, -0.44), v(hoopX, top(hoopX) - 0.02, 0.44), 0.022, cage));
  g.add(tube(v(hoopX, top(hoopX) - 0.02, -0.44), v(hoopX, 0.25, 0.64), 0.02, cage));
  g.add(tube(v(0.18, top(0.18) - 0.03, -0.44), v(0.18, top(0.18) - 0.03, 0.44), 0.016, cage));
  // Volant (diamètre 35 cm, daim noir, repère en haut) : il tourne autour de sa colonne.
  const col = new THREE.Group();
  col.position.set(0.12, 0.88, -0.36);
  col.rotation.y = -Math.PI / 2;
  col.rotation.x = -0.32;
  const spin = new THREE.Group();
  spin.name = 'SteeringWheelSpin';
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.015, 8, 36), m.blackMatte);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.036), new THREE.MeshStandardMaterial({ color: 0x8c1a1a }));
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

/**
 * Construit la Rafale R5 (loadRallyModel d'abord). Mètres ; x vers l'avant, y vers le haut, z à droite.
 */
export function createRallyHatch(o: { realLights?: boolean; color?: THREE.ColorRepresentation } = {}): SportSedan {
  const m = createMaterials({ caliper: 0x3c3e43 });
  // Teinte unie satinée, comme le gris de l'image ; le garage change sa couleur.
  m.paint.dispose();
  m.paint = new THREE.MeshPhysicalMaterial({ color: o.color ?? RALLY_GREY, roughness: 0.42, metalness: 0.25, clearcoat: 0.55, clearcoatRoughness: 0.18 });
  // Vitres très teintées vues du dehors ; de l'habitacle, seul leur envers (GlassInside) assombrit.
  Object.assign(m.glass, { opacity: 0.985, roughness: 0.16, envMapIntensity: 0.3, side: THREE.FrontSide });
  m.glass.color.set(0x222327);
  m.disc.color.set(0x4a4c50);
  m.tyre.color.set(0x2a2b2e);
  // Feux arrière fumés : barres claires éteintes, rouges allumées.
  m.tail.color.set(0xa4a6ac);
  m.tail.emissive.set(0xd01212);
  m.brake.color.set(0x35363a);
  m.brake.emissive.set(0xff1010);
  m.reverse.color.set(0x3c3d41);
  m.turnL.color.set(0x4a4b50);
  m.turnR.color.set(0x4a4b50);
  m.headLed.color.set(0xeceef2);
  m.headBeam.color.set(0x24262a);
  m.tailLens.color.set(0x28292c);
  m.tailLens.emissiveIntensity = 0;
  m.housing.color.set(0x2b2d31);
  const own = {
    rim: new THREE.MeshStandardMaterial({ color: 0x5f6166, roughness: 0.38, metalness: 0.65, side: THREE.DoubleSide }),
    lip: new THREE.MeshStandardMaterial({ color: 0x9fa1a7, roughness: 0.2, metalness: 0.9, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.8, metalness: 0.2 }),
    seam: new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    honey: new THREE.MeshStandardMaterial({ color: 0x4a4c51, roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide }),
    mesh: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.75, metalness: 0.2 }),
    trim: new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.4, envMapIntensity: 0.5 }),
    pillar: new THREE.MeshPhysicalMaterial({ color: 0x34353a, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.04, metalness: 1 }),
    inside: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, side: THREE.BackSide, depthWrite: false }),
  };
  const lens = new THREE.MeshPhysicalMaterial({ color: 0x8f959e, roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.1 });

  const group = new THREE.Group();
  group.name = 'RallyHatch';
  const chassis = new THREE.Group();
  chassis.name = 'Chassis';
  group.add(chassis);
  const body = new THREE.Group();
  body.name = 'SprungBody';
  chassis.add(body);

  // Carrosserie : une pièce par matière.
  const skin: Record<string, THREE.Material> = {
    paint: m.paint, glass: m.glass, trim: own.trim, pillar: own.pillar, black: m.blackMatte, cavity: m.cavity, housing: m.housing, mesh: own.mesh,
    seam: own.seam, honey: own.honey, mirror: own.mirror, lens, chrome: own.lip, headLed: m.headLed, headBeam: m.headBeam,
    tailLens: m.tailLens, tail: m.tail, brake: m.brake, reverse: m.reverse,
  };
  const model = rallyModel();
  const piece = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    body.add(mesh);
  };
  for (const [name, geo] of model.both) {
    const mat = skin[name];
    if (!mat) throw new Error(`Matière inconnue dans model.bin : ${name}`);
    piece(geo, mat, name);
    // Envers des tôles et des joncs, vu de l'habitacle.
    if (name === 'paint' || name === 'trim') piece(geo, m.lining, `${name}Lining`);
    if (name === 'glass') piece(geo, own.inside, 'GlassInside');
  }
  piece(model.left.get('turn')!, m.turnL, 'turnL');
  piece(model.right.get('turn')!, m.turnR, 'turnR');

  // Écusson neutre au centre de la calandre et du hayon (aucune marque).
  const badge = (x: number, y: number, r: number, lean: number, dir: 1 | -1) => {
    const b = new THREE.Group();
    b.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.012, 36), own.trim), new THREE.Mesh(new THREE.TorusGeometry(r * 0.93, r * 0.09, 8, 40).rotateX(Math.PI / 2).translate(0, 0.006, 0), own.lip));
    b.position.set(x, y, 0);
    b.rotation.z = dir * (-Math.PI / 2 + lean);
    body.add(b);
  };
  badge(2.036, 0.575, 0.066, 0.2, 1);
  badge(-1.968, 0.775, 0.06, 0.06, -1);
  // Essuie-glace arrière et sortie d'échappement centrale.
  const wiper = new THREE.Group();
  wiper.add(new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.022, 0.3).translate(0, 0, 0.13), own.trim), new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.035, 16).rotateZ(Math.PI / 2), own.trim), new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.38).translate(0, 0, 0.2), own.dark));
  wiper.position.set(-1.872, 0.935, 0);
  wiper.rotation.z = -0.8;
  body.add(wiper);
  const pipe = new THREE.Mesh(new THREE.LatheGeometry([[0.044, -0.2], [0.046, 0], [0.053, 0.004], [0.053, -0.02], [0.05, -0.2]].map(([a, b]) => new THREE.Vector2(a, b)), 36).rotateZ(Math.PI / 2), m.exhaust);
  pipe.position.set(-2.005, 0.226, 0);
  const soot = new THREE.Mesh(new THREE.CircleGeometry(0.045, 28).rotateY(-Math.PI / 2), m.cavity);
  soot.position.set(-1.9, 0.226, 0);
  body.add(pipe, soot);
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
  const proto = buildWheel(m, own.rim, own.lip, own.dark);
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
    if ((obj as THREE.Mesh).isMesh && !(((obj as THREE.Mesh).material as THREE.Material).transparent)) obj.castShadow = true;
  });

  const sl = new SedanLights(m, body, o.realLights ?? false, RALLY_DATA.headlight, 0.03);
  group.userData.vehicle = RALLY_DATA;
  let spinAngle = 0;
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
      for (const mat of Object.values(own)) mat.dispose();
      lens.dispose();
    },
  };
}
