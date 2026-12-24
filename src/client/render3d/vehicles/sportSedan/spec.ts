/**
 * Grande berline sportive quatre portes (inspirée d'une berline allemande de 600 ch de 2018-2023) :
 * dimensions réelles, en mètres. Repère du modèle : origine au sol sous le centre de la voiture,
 * x vers l'avant, y vers le haut, z vers la droite du conducteur. Le jeu passe de ces mètres
 * aux unités du monde avec une seule échelle (voir index.ts).
 */
export const SPEC = {
  length: 4.97,
  width: 1.9,
  widthMirrors: 2.1,
  height: 1.47,
  wheelbase: 2.98,
  groundClearance: 0.12,
  /** Voies avant et arrière (centre des pneus). */
  trackFront: 1.63,
  trackRear: 1.63,
  /** Roues : diamètre extérieur 0,68 m, jante 20 pouces, pneus de 275 mm. */
  wheelRadius: 0.34,
  rimRadius: 0.254,
  tyreWidth: 0.275,
  mass: 1970,
  /** Porte-à-faux avant : l'essieu avant est à 0,95 m du nez. */
  frontOverhang: 0.95,
} as const;

export const HALF = SPEC.length / 2;
/** Position des essieux (x). */
export const AXLE_F = HALF - SPEC.frontOverhang;
export const AXLE_R = AXLE_F - SPEC.wheelbase;
/** Rayon des passages de roues (un peu plus que la roue). */
export const ARCH_R = SPEC.wheelRadius + 0.045;

/** Repères de la caisse (mètres). */
export const BODY = {
  /** Bas de caisse. */
  sill: 0.19,
  /** Ligne de ceinture (bas des vitres) au milieu de la voiture. */
  belt: 0.97,
  /** Capot au pied du pare-brise et au nez. */
  cowl: 0.93,
  nose: 0.71,
  /** Bord du coffre. */
  deck: 1.03,
  /** Pied du pare-brise, début et fin du pavillon, pied de la lunette arrière (x). */
  wsBase: 0.8,
  roofFront: -0.12,
  roofRear: -1.02,
  rearGlassBase: -1.66,
  roof: 1.47,
  /** Demi-largeur maximale (épaules et ailes). */
  halfWidth: SPEC.width / 2,
};

/** Points utiles au jeu et à une physique de véhicule (mètres, repère du modèle). */
export const VEHICLE_DATA = {
  mass: SPEC.mass,
  wheelbase: SPEC.wheelbase,
  width: SPEC.width,
  length: SPEC.length,
  height: SPEC.height,
  centerOfMass: { x: -0.05, y: 0.52, z: 0 },
  wheelPositions: {
    frontLeft: { x: AXLE_F, y: SPEC.wheelRadius, z: -SPEC.trackFront / 2 },
    frontRight: { x: AXLE_F, y: SPEC.wheelRadius, z: SPEC.trackFront / 2 },
    rearLeft: { x: AXLE_R, y: SPEC.wheelRadius, z: -SPEC.trackRear / 2 },
    rearRight: { x: AXLE_R, y: SPEC.wheelRadius, z: SPEC.trackRear / 2 },
  },
  /** Points d'attache des suspensions (haut des amortisseurs). */
  suspensionMounts: {
    frontLeft: { x: AXLE_F, y: 0.78, z: -0.6 },
    frontRight: { x: AXLE_F, y: 0.78, z: 0.6 },
    rearLeft: { x: AXLE_R, y: 0.8, z: -0.58 },
    rearRight: { x: AXLE_R, y: 0.8, z: 0.58 },
  },
  steeringWheels: ['frontLeft', 'frontRight'],
  /** Transmission intégrale à dominante propulsion. */
  drivenWheels: ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'],
  maxSteerAngle: 0.6,
  /** Points de caméra. */
  cameras: {
    driver: { x: -0.32, y: 1.18, z: -0.37 },
    cockpit: { x: -0.55, y: 1.25, z: -0.37 },
    hood: { x: 1.05, y: 1.12, z: 0 },
    front: { x: 3.6, y: 0.75, z: 0 },
    rear: { x: -3.4, y: 0.9, z: 0 },
    thirdPerson: { x: -6.5, y: 2.3, z: 0 },
  },
} as const;
