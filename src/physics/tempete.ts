/**
 * Fiche technique de la Tempête (la berline sportive bleue du jeu) pour la physique.
 * Les cotes viennent du modèle 3D (src/vehicles/sportSedan/spec.ts) ; le reste correspond à
 * une grande berline sportive de 600 ch : V8 biturbo, boîte 6 rapports, 4 roues motrices à
 * dominante arrière (mode propulsion au choix).
 */
import { SPEC, VEHICLE_DATA } from '../vehicles/sportSedan/spec';
import type { EngineSpec, GearboxSpec, DiffSpec } from './drivetrain';
import type { CrashNode } from './softbody';
import { SPORT_TYRE, SPORT_TYRE_REAR, type TyreParams } from './tyre';

export interface WheelSpec {
  /** Position du moyeu à la hauteur de caisse nominale (repère du modèle, m). */
  x: number;
  z: number;
  front: boolean;
}

export interface CarSpec {
  mass: number;
  /** Inerties principales autour des axes de la voiture (roulis x, lacet y, tangage z), kg·m². */
  inertia: [number, number, number];
  centerOfMass: { x: number; y: number; z: number };
  wheels: WheelSpec[];
  wheelbase: number;
  track: number;
  /** Pneus avant et arrière (même rayon). */
  tyre: TyreParams;
  tyreRear: TyreParams;
  suspension: {
    /** Débattement total (m). */
    travel: number;
    /** Masse non suspendue par roue (kg), raideur (N/m) et amortissement (N·s/m) verticaux du pneu. */
    unsprung: number;
    tyreK: number;
    tyreC: number;
    /** Fréquences propres (Hz) avant et arrière. */
    freqFront: number;
    freqRear: number;
    /** Taux d'amortissement en compression et en détente (fraction du critique). */
    dampBump: number;
    dampRebound: number;
    /** Barres antiroulis (N/m d'écart de compression). */
    arbFront: number;
    arbRear: number;
  };
  steering: {
    /** Braquage maxi des roues (rad) et rotation du volant butée à butée (degrés). */
    maxAngle: number;
    lockDeg: number;
    /** Part d'épure d'Ackermann (0..1). */
    ackermann: number;
    /** Pivot de direction : chasse et inclinaison (rad), chasse au sol et déport (m). */
    caster: number;
    kingpin: number;
    casterTrail: number;
    scrub: number;
    /** Colonne : inertie ramenée au volant (kg·m²), frottement visqueux (N·m·s/rad) et sec (N·m). */
    inertia: number;
    damping: number;
    friction: number;
    /** Direction assistée : division de l'effort à l'arrêt et à 50 m/s. */
    assistLow: number;
    assistHigh: number;
  };
  brakes: {
    /** Couple de freinage maxi par roue (N·m), à pleine pression. */
    front: number;
    rear: number;
    handbrake: number;
    /**
     * Limiteur de pression arrière (répartiteur) : au-delà de `rearKnee` (part de la pression
     * maxi), la pression arrière ne monte plus qu'à `rearSlope` de celle de l'avant. Le poids passe
     * sur l'avant au freinage : sans lui, les roues arrière bloqueraient les premières.
     */
    rearKnee: number;
    rearSlope: number;
    /** Temps de montée de la pression dans le circuit (s). */
    lag: number;
  };
  engine: EngineSpec;
  gearbox: GearboxSpec;
  /** Part du couple envoyée à l'avant en 4 roues motrices. */
  frontSplit: number;
  diffFront: DiffSpec;
  diffRear: DiffSpec;
  diffCenter: DiffSpec;
  aero: { cdA: number; liftFront: number; liftRear: number };
  /** Nœuds de la carrosserie déformable (par défaut ceux de la berline). */
  crash?: () => CrashNode[];
}

const p = VEHICLE_DATA.wheelPositions;

export const TEMPETE: CarSpec = {
  mass: SPEC.mass,
  inertia: [620, 3500, 3300],
  // Moteur V8 à l'avant : 52 % du poids sur l'avant (le modèle 3D donne le centre géométrique).
  centerOfMass: { ...VEHICLE_DATA.centerOfMass, x: 0.17 },
  wheels: [
    { x: p.frontLeft.x, z: p.frontLeft.z, front: true },
    { x: p.frontRight.x, z: p.frontRight.z, front: true },
    { x: p.rearLeft.x, z: p.rearLeft.z, front: false },
    { x: p.rearRight.x, z: p.rearRight.z, front: false },
  ],
  wheelbase: SPEC.wheelbase,
  track: SPEC.trackFront,
  tyre: { ...SPORT_TYRE, radius: SPEC.wheelRadius },
  tyreRear: { ...SPORT_TYRE_REAR, radius: SPEC.wheelRadius },
  suspension: {
    travel: 0.24,
    unsprung: 46,
    tyreK: 330000,
    tyreC: 900,
    freqFront: 1.75,
    freqRear: 1.9,
    dampBump: 0.32,
    dampRebound: 0.62,
    arbFront: 32000,
    arbRear: 20000,
  },
  steering: {
    maxAngle: 0.6, lockDeg: 900, ackermann: 0.6, caster: 0.115, kingpin: 0.2, casterTrail: 0.028, scrub: 0.008,
    inertia: 0.05, damping: 0.22, friction: 0.22, assistLow: 11, assistHigh: 6.5,
  },
  brakes: { front: 2600, rear: 1500, handbrake: 2400, rearKnee: 0.35, rearSlope: 0.4, lag: 0.03 },
  engine: {
    torqueCurve: [
      [800, 320],
      [1500, 560],
      [1900, 750],
      [5600, 750],
      [6200, 715],
      [6800, 650],
      [7200, 590],
      [7600, 480],
    ],
    idleRpm: 800,
    redline: 7200,
    limiter: 7300,
    stallRpm: 380,
    inertia: 0.24,
    frictionA: 22,
    frictionB: 0.075,
    turboBase: 0.62,
    turboLag: 0.35,
  },
  gearbox: {
    gears: [4.11, 2.5, 1.71, 1.29, 1.03, 0.84],
    reverse: 3.68,
    final: 3.15,
    efficiency: 0.9,
    shiftTime: 0.16,
    clutchCapacity: 1100,
  },
  frontSplit: 0.32,
  diffFront: { viscous: 0, preload: 0, powerLock: 0 },
  diffRear: { viscous: 60, preload: 120, powerLock: 0.35 },
  diffCenter: { viscous: 120, preload: 60, powerLock: 0.25 },
  aero: { cdA: 0.82, liftFront: 0.04, liftRear: 0.06 },
};

/** Mesures sur asphalte plat, affichées au garage et vérifiées par les tests (tests/interface.ts). */
export const TOP_SPEED_KMH = 329;
export const ZERO_TO_100_S = 4.0;
