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
import { buildBody, topAt, topUV, widthAt } from './body';
import { buildHeadlights, buildTaillights, DepthMap, lampMaterials } from './lamps';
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
let maps: { front: DepthMap; rear: DepthMap } | null = null;

/** Roue complète (pneu, jante blanche à 16 branches, liseré vert, disque), axe z, face vers +z. */
function buildWheel(m: ReturnType<typeof createMaterials>, rimMat: THREE.Material, lip: THREE.Material, dark: THREE.Material): THREE.Group {
  const R = RALLY_SPEC.wheelRadius, r = RALLY_SPEC.rimRadius, w = RALLY_SPEC.tyreWidth;
  const g = new THREE.Group();
  const prof = [
    [r - 0.005, -w / 2 + 0.01], [r + 0.02, -w / 2 - 0.004], [R - 0.035, -w / 2 - 0.006], [R - 0.008, -w / 2 + 0.02],
    [R, -w / 2 + 0.05], [R, w / 2 - 0.05], [R - 0.008, w / 2 - 0.02], [R - 0.035, w / 2 + 0.006], [r + 0.02, w / 2 + 0.004], [r - 0.005, w / 2 - 0.01],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 48).rotateX(Math.PI / 2), m.tyre);
  g.add(tyre);
  // Fût et fond de jante sombres : les branches blanches se détachent comme sur la planche.
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.004, r - 0.004, w - 0.02, 40, 1, true).rotateX(Math.PI / 2), dark);
  g.add(barrel);
  const face = w / 2 - 0.035;
  const back = new THREE.Mesh(new THREE.CircleGeometry(r - 0.006, 40), dark);
  back.position.z = face - 0.045;
  g.add(back);
  // Bord de jante (rebord blanc) devant le liseré vert.
  const flange = new THREE.Mesh(new THREE.RingGeometry(r - 0.03, r - 0.004, 48), rimMat);
  flange.position.z = w / 2 - 0.016;
  g.add(flange);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r - 0.006, 0.007, 6, 48), lip);
  ring.position.z = w / 2 - 0.012;
  g.add(ring);
  // 16 branches fines, légèrement en creux vers le moyeu (jante de rallye type « 16 rayons »).
  const len = r - 0.075;
  const spoke = new THREE.BoxGeometry(len, 0.014, 0.02);
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Mesh(spoke, rimMat);
    const a = (i / 16) * Math.PI * 2;
    const c = 0.06 + len / 2;
    s.position.set(Math.cos(a) * c, Math.sin(a) * c, face - 0.012);
    s.rotation.set(0, 0, a);
    s.rotateY(0.09);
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

/**
 * Aileron arrière (relevé sur la vue de côté de la planche) : plan noir posé en haut du hayon,
 * plus bas que le pavillon et relevé vers l'arrière, grandes dérives vert acide en « botte ».
 */
function buildWing(m: ReturnType<typeof createMaterials>, lime: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = 'RearWing';
  const span = 1.38;
  // Plan principal : de (−1,47 ; 1,29) à (−1,82 ; 1,35).
  const plane = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, span), m.blackGloss);
  plane.position.set(-1.645, 1.318, 0);
  plane.rotation.z = -0.17;
  // Volet relevé au bord de fuite.
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.014, span), m.blackGloss);
  flap.position.set(-1.83, 1.365, 0);
  flap.rotation.z = -0.6;
  g.add(plane, flap);
  const outline: [number, number][] = [[-1.835, 1.375], [-1.773, 1.346], [-1.761, 1.29], [-1.58, 1.3], [-1.607, 1.217], [-1.777, 1.213], [-1.823, 1.254]];
  const plateGeo = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.012, bevelEnabled: false });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(plateGeo, lime);
    p.position.z = s * (span / 2) - 0.006;
    g.add(p);
    // Mâts en col de cygne : du plan jusqu'au haut du hayon.
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.014), m.blackGloss);
    mast.position.set(-1.6, 1.265, s * 0.3);
    mast.rotation.z = -0.35;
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
  const paint = new THREE.MeshPhysicalMaterial({ map: livery(), color: 0xa4a4a4, roughness: 0.42, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.1, specularIntensity: 0.6 });
  m.paint.dispose();
  m.paint = paint;
  const lime = new THREE.MeshPhysicalMaterial({ color: LIME, roughness: 0.35, clearcoat: 1 });
  const white = new THREE.MeshPhysicalMaterial({ color: WHITE, roughness: 0.3, clearcoat: 1 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xdfe1e3, roughness: 0.32, metalness: 0.55 });
  const rimDark = new THREE.MeshStandardMaterial({ color: 0x26282b, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
  const inside = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, side: THREE.BackSide, depthWrite: false });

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
  // Vitres teintées comme sur la planche : presque noires vues de dehors, claires de l'intérieur
  // (la face arrière des triangles, vue depuis l'habitacle, est bien plus transparente). Elles
  // reprennent la planche : bandeaux « pixels rally team » du pare-brise et de la lunette.
  const tint = m.glass;
  tint.map = livery();
  tint.color.set(0xa4a4a4);
  tint.opacity = 0.97;
  tint.roughness = 0.03;
  tint.envMapIntensity = 0.35;
  tint.specularIntensity = 0.6;
  tint.side = THREE.FrontSide;
  const glass = new THREE.Mesh(bodyCache.glass, tint);
  glass.name = 'Glass';
  const glassIn = new THREE.Mesh(bodyCache.glass, inside);
  glassIn.name = 'GlassInside';
  body.add(shell, inner, glass, glassIn);

  // Écope de toit : blanche, avec le drapeau de la planche sur le dessus.
  const scoopGeo = new THREE.BoxGeometry(0.57, 0.05, 0.52, 4, 1, 4);
  {
    const p = scoopGeo.attributes.position as THREE.BufferAttribute, uv = scoopGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) uv.setXY(i, ...topUV(p.getX(i) - 0.025, p.getZ(i)));
  }
  const scoop = new THREE.Mesh(scoopGeo, paint);
  scoop.position.set(-0.025, topAt(0) + 0.018, 0);
  scoop.rotation.z = -0.035;
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.03), m.cavity);
  mouth.position.set(0.262, topAt(0) + 0.022, 0);
  mouth.rotation.y = Math.PI / 2;
  body.add(scoop, mouth);
  body.add(buildWing(m, lime));

  // Rétroviseurs (relevés sur la planche) : coque blanche arrondie, pied noir, miroir à l'arrière.
  const mirrorGeo = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI);
  for (const s of [-1, 1]) {
    const mx = 0.47, my = 1.05, mz = s * 0.93;
    const shellM = new THREE.Mesh(mirrorGeo, white);
    shellM.scale.set(0.085, 0.045, 0.085);
    shellM.position.set(mx, my, mz);
    const back = new THREE.Mesh(new THREE.CircleGeometry(1, 24), m.blackGloss);
    back.scale.set(0.07, 0.038, 1);
    back.position.set(mx - 0.035, my, mz);
    back.rotation.y = -Math.PI / 2;
    const glassM = new THREE.Mesh(new THREE.CircleGeometry(1, 24), m.chromeDark);
    glassM.scale.set(0.062, 0.032, 1);
    glassM.position.set(mx - 0.037, my, mz);
    glassM.rotation.y = -Math.PI / 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, Math.abs(mz) - widthAt(mx) + 0.1), m.blackGloss);
    arm.position.set(mx + 0.01, my - 0.045, s * ((Math.abs(mz) + widthAt(mx) - 0.12) / 2));
    body.add(shellM, back, glassM, arm);
  }
  // Lame avant et diffuseur.
  // Lame avant fine, juste sous le bouclier (liseré cyan peint sur la planche).
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 1.36), m.blackMatte);
  splitter.position.set(1.93, 0.085, 0);
  const diff = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 1.3), m.blackMatte);
  diff.position.set(-1.86, 0.27, 0);
  diff.rotation.z = 0.25;
  body.add(splitter, diff);
  // Échappement central.
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 16, 1, true).rotateZ(Math.PI / 2), m.exhaust);
  pipe.position.set(-1.98, 0.3, 0);
  body.add(pipe);

  // Feux : vraies optiques en relief, plaquées sur les boucliers (lamps.ts).
  const lm = lampMaterials();
  const lights = new THREE.Group();
  lights.name = 'Lights';
  maps ??= { front: new DepthMap(bodyCache.shell, 1), rear: new DepthMap(bodyCache.shell, -1) };
  lights.add(buildHeadlights(maps.front, m, lm), buildTaillights(maps.rear, m, lm));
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
  const proto = buildWheel(m, rimMat, lime, rimDark);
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
      rimDark.dispose();
      inside.dispose();
      for (const mat of Object.values(lm)) mat.dispose();
      white.dispose();
      rimMat.dispose();
    },
  };
}
