import * as THREE from 'three';
import { buildGreenhouse, buildPanels, buildShell, DETAIL } from './body';
import { buildDetails } from './details';
import { buildFront } from './front';
import { buildInterior } from './interior';
import { SedanLights, type TurnSignal } from './lights';
import { createMaterials, type SedanMaterials } from './materials';
import { buildRear } from './rear';
import { SPEC, VEHICLE_DATA } from './spec';
import { buildCaliper, buildWheelSpin } from './wheels';

export { SPEC, VEHICLE_DATA } from './spec';
export type { TurnSignal } from './lights';

export type Quality = 'high' | 'medium' | 'low';

export interface SportSedanOptions {
  color?: THREE.ColorRepresentation;
  metallic?: boolean;
  caliper?: THREE.ColorRepresentation;
  /** Qualité maximale : 'high' = LOD0/1/2, 'medium' = LOD1/2, 'low' = LOD2 seul. */
  quality?: Quality;
  /** Ajoute deux vrais projecteurs pour les phares (garage, nuit). */
  realLights?: boolean;
  /** Distances de bascule des LOD, en mètres. */
  lodDistances?: [number, number];
}

export type WheelName = 'FrontLeft' | 'FrontRight' | 'RearLeft' | 'RearRight';

export interface SportSedanWheel {
  name: WheelName;
  /** Pivot de braquage (rotation.y). */
  steer: THREE.Group;
  /** Rotation de la roue (rotation.z, négative en marche avant). */
  spin: THREE.Group;
  front: boolean;
}

/** Voiture prête à l'emploi : unités en mètres, x vers l'avant, y vers le haut, z vers la droite. */
export interface SportSedan {
  group: THREE.Group;
  /** Caisse suspendue (roulis et tangage). */
  body: THREE.Group;
  wheels: SportSedanWheel[];
  materials: SedanMaterials;
  data: typeof VEHICLE_DATA;
  lights: SedanLights;
  setHeadlights(on: boolean): void;
  setHighBeam(on: boolean): void;
  setBrakeLights(on: boolean): void;
  setReverseLights(on: boolean): void;
  setTurnSignal(side: TurnSignal): void;
  /** Braquage des roues avant (radians, positif = gauche). */
  setSteer(angle: number): void;
  /** Fait tourner les roues pour une vitesse donnée (m/s) et met à jour les clignotants. */
  update(dt: number, speed: number): void;
  dispose(): void;
}

// Les géométries sont partagées entre toutes les voitures : on les construit une fois par qualité.
const cache = new Map<string, THREE.Object3D>();
const QUALITY_ORDER: Quality[] = ['high', 'medium', 'low'];

/** Carrosserie (sans roues ni intérieur) d'un niveau de détail, avec les matériaux donnés. */
function bodyLevel(target: SedanMaterials, q: Quality, interior: boolean): THREE.Group {
  let m = target;
  const key = `${q}:${interior}`;
  let proto = cache.get(key) as THREE.Group | undefined;
  if (!proto) {
    m = protoMaterials();
    proto = new THREE.Group();
    const body = new THREE.Group();
    body.name = 'Body';
    const shell = buildShell(m, DETAIL[q]);
    shell.name = 'BodyShell';
    body.add(shell);
    if (q !== 'low') body.add(buildPanels(m));
    const windows = buildGreenhouse(m, DETAIL[q]);
    windows.name = 'Windows';
    proto.add(body, windows, buildFront(m, q), buildRear(m, q));
    if (q !== 'low') proto.add(buildDetails(m, q));
    if (interior) proto.add(buildInterior(m));
    proto.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = mesh.castShadow || q !== 'low';
    });
    cache.set(key, proto);
  }
  return remap(proto.clone(), protoMaterials(), target);
}

/** Les prototypes du cache sont construits avec un jeu de matériaux de référence. */
let refMaterials: SedanMaterials | null = null;
function protoMaterials(): SedanMaterials {
  if (!refMaterials) refMaterials = createMaterials();
  return refMaterials;
}

/** Remplace, dans un clone, les matériaux de référence par ceux de la voiture. */
function remap<T extends THREE.Object3D>(obj: T, from: SedanMaterials, to: SedanMaterials): T {
  if (from === to) return obj;
  const map = new Map<THREE.Material, THREE.Material>();
  for (const k of Object.keys(from) as (keyof SedanMaterials)[]) map.set(from[k], to[k]);
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((x) => map.get(x) ?? x) : (map.get(mesh.material) ?? mesh.material);
  });
  return obj;
}

const wheelCache = new Map<string, THREE.Group>();
function wheelProto(q: Quality): THREE.Group {
  let w = wheelCache.get(q);
  if (!w) wheelCache.set(q, (w = buildWheelSpin(protoMaterials(), q)));
  return w;
}

/**
 * Berline sportive quatre portes bleue (proportions : 4,97 × 1,90 × 1,47 m, empattement 2,98 m,
 * jantes 20 pouces). Renvoie un groupe hiérarchisé et nommé, avec LOD, feux pilotables et
 * données physiques. Les axes suivent la convention du véhicule : x avant, y haut, z droite.
 */
export function createSportSedan(o: SportSedanOptions = {}): SportSedan {
  const q = o.quality ?? 'high';
  const m = createMaterials({ color: o.color ?? 0x0b55d8, metallic: o.metallic ?? true, caliper: o.caliper });
  // Le cache est construit avec les matériaux de référence : on s'assure qu'ils existent d'abord.
  protoMaterials();

  const group = new THREE.Group();
  group.name = 'SportSedan';
  const chassis = new THREE.Group();
  chassis.name = 'Chassis';
  group.add(chassis);
  const body = new THREE.Group();
  body.name = 'SprungBody';
  chassis.add(body);

  const levels = QUALITY_ORDER.slice(QUALITY_ORDER.indexOf(q));
  const [d1, d2] = o.lodDistances ?? [14, 45];
  if (levels.length === 1) {
    body.add(bodyLevel(m, levels[0], false));
  } else {
    const lod = new THREE.LOD();
    lod.name = 'BodyLOD';
    levels.forEach((lv, i) => {
      const lvl = bodyLevel(m, lv, lv === 'high');
      lvl.name = `LOD${QUALITY_ORDER.indexOf(lv)}`;
      lod.addLevel(lvl, i === 0 ? 0 : i === 1 ? d1 : d2);
    });
    body.add(lod);
  }

  // Roues : hors LOD (elles tournent), géométrie partagée.
  const wheelsG = new THREE.Group();
  wheelsG.name = 'Wheels';
  chassis.add(wheelsG);
  const wheels: SportSedanWheel[] = [];
  const pos = VEHICLE_DATA.wheelPositions;
  const defs: [WheelName, keyof typeof pos, boolean][] = [
    ['FrontLeft', 'frontLeft', true],
    ['FrontRight', 'frontRight', true],
    ['RearLeft', 'rearLeft', false],
    ['RearRight', 'rearRight', false],
  ];
  const wq: Quality = q === 'high' ? 'high' : q;
  for (const [name, key, front] of defs) {
    const p = pos[key];
    const steer = new THREE.Group();
    steer.name = name;
    steer.position.set(p.x, p.y, p.z);
    const mirror = new THREE.Group();
    // Face extérieure de la jante vers l'extérieur de la voiture.
    if (p.z < 0) mirror.rotation.y = Math.PI;
    const spin = remap(wheelProto(wq).clone(), protoMaterials(), m);
    spin.name = `${name}Spin`;
    mirror.add(spin);
    mirror.add(buildCaliper(m, front));
    steer.add(mirror);
    wheelsG.add(steer);
    wheels.push({ name, steer, spin, front });
  }

  const lights = new SedanLights(m, body, o.realLights ?? false);
  group.userData.vehicle = VEHICLE_DATA;

  let spinAngle = 0;
  return {
    group,
    body,
    wheels,
    materials: m,
    data: VEHICLE_DATA,
    lights,
    setHeadlights: (on) => lights.setHeadlights(on),
    setHighBeam: (on) => lights.setHighBeam(on),
    setBrakeLights: (on) => lights.setBrakeLights(on),
    setReverseLights: (on) => lights.setReverseLights(on),
    setTurnSignal: (s) => lights.setTurnSignal(s),
    setSteer(angle) {
      for (const w of wheels) if (w.front) w.steer.rotation.y = angle;
    },
    update(dt, speed) {
      spinAngle -= (speed * dt) / SPEC.wheelRadius;
      for (const w of wheels) w.spin.rotation.z = w.steer.position.z < 0 ? -spinAngle : spinAngle;
      lights.update(dt);
    },
    dispose() {
      for (const k of Object.keys(m) as (keyof SedanMaterials)[]) m[k].dispose();
    },
  };
}
