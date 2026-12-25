/**
 * Fiche technique de la Rafale R5, la voiture de rallye du jeu, pour la physique.
 * Les cotes viennent du modèle 3D (src/vehicles/rallyHatch/spec.ts) ; le reste correspond à une
 * voiture de la catégorie R5 / Rally2 : 1,6 l turbo à bride de 32 mm (≈ 300 ch, 420 N·m),
 * boîte séquentielle 5 rapports courts, 4 roues motrices permanentes à différentiels
 * autobloquants mécaniques, suspensions à long débattement et pneus terre.
 */
import { RALLY_DATA, RALLY_SPEC } from '../vehicles/rallyHatch/spec';
import { hatchCrashNodes } from './softbody';
import type { CarSpec } from './tempete';
import type { TyreParams } from './tyre';

const p = RALLY_DATA.wheelPositions;

/**
 * Pneus terre : gomme tendre et pains profonds. Moins d'adhérence que des pneus sport sur
 * l'asphalte, mais ils mordent dans la terre et les graviers, et glissent progressivement.
 */
export const GRAVEL_TYRE: TyreParams = {
  mu: 1.02,
  loadRef: 3400,
  loadSens: 0.1,
  peakSlip: 0.13,
  peakAngle: 0.16,
  shapeC: 1.38,
  shapeE: 0.1,
  trail: 0.04,
  radius: RALLY_SPEC.wheelRadius,
  inertia: 1.25,
  relaxLong: 0.14,
  relaxLat: 0.42,
  loose: 1.32,
};

export const RAFALE: CarSpec = {
  mass: RALLY_SPEC.mass,
  inertia: [380, 1750, 1650],
  // Moteur transversal à l'avant : 58 % du poids sur l'avant.
  centerOfMass: { ...RALLY_DATA.centerOfMass, x: R_COM_X() },
  wheels: [
    { x: p.frontLeft.x, z: p.frontLeft.z, front: true },
    { x: p.frontRight.x, z: p.frontRight.z, front: true },
    { x: p.rearLeft.x, z: p.rearLeft.z, front: false },
    { x: p.rearRight.x, z: p.rearRight.z, front: false },
  ],
  wheelbase: RALLY_SPEC.wheelbase,
  track: RALLY_SPEC.trackFront,
  tyre: GRAVEL_TYRE,
  tyreRear: { ...GRAVEL_TYRE, mu: 1.04 },
  suspension: {
    // Réglage terre : long débattement, ressorts souples, amortisseurs fermes en détente.
    travel: 0.3,
    unsprung: 38,
    tyreK: 240000,
    tyreC: 800,
    freqFront: 1.6,
    freqRear: 1.65,
    dampBump: 0.3,
    dampRebound: 0.55,
    arbFront: 14000,
    arbRear: 9000,
  },
  steering: {
    // Direction très directe : 540° butée à butée.
    maxAngle: RALLY_DATA.maxSteerAngle, lockDeg: 540, ackermann: 0.4, caster: 0.1, kingpin: 0.18, casterTrail: 0.024, scrub: 0.01,
    inertia: 0.04, damping: 0.2, friction: 0.2, assistLow: 9, assistHigh: 5.5,
  },
  // Frein à main hydraulique de rallye : il bloque l'arrière d'un coup.
  brakes: { front: 1500, rear: 1000, handbrake: 2600, rearKnee: 0.45, rearSlope: 0.6, lag: 0.03 },
  engine: {
    torqueCurve: [
      [900, 160],
      [2000, 300],
      [2800, 400],
      [3200, 420],
      [5000, 420],
      [5600, 380],
      [6200, 330],
      [6800, 280],
      [7300, 240],
    ],
    idleRpm: 1100,
    redline: 7000,
    limiter: 7200,
    stallRpm: 450,
    inertia: 0.12,
    frictionA: 15,
    frictionB: 0.05,
    turboBase: 0.5,
    // Anti-lag : le turbo reste presque chargé au lever de pied.
    turboLag: 0.18,
  },
  gearbox: {
    gears: [3.0, 2.1, 1.62, 1.3, 1.08],
    reverse: 3.2,
    final: 4.4,
    efficiency: 0.9,
    shiftTime: 0.06,
    clutchCapacity: 700,
  },
  // Pas de différentiel central actif en R5 : répartition fixe, avant et arrière autobloquants.
  frontSplit: 0.5,
  diffFront: { viscous: 30, preload: 80, powerLock: 0.45 },
  diffRear: { viscous: 30, preload: 90, powerLock: 0.5 },
  diffCenter: { viscous: 400, preload: 150, powerLock: 0.6 },
  aero: { cdA: 0.78, liftFront: 0.01, liftRear: -0.04 },
  crash: hatchCrashNodes,
};

function R_COM_X(): number {
  const xf = p.frontLeft.x, xr = p.rearLeft.x;
  return xr + (xf - xr) * 0.58;
}

/** Mesures sur asphalte plat (tests/interface.ts). */
export const RAFALE_TOP_SPEED_KMH = 187;
export const RAFALE_ZERO_TO_100_S = 5.1;
