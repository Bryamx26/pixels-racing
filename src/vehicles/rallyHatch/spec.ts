/**
 * Compacte de rallye cinq portes (catégorie R5 / Rally2), d'après les vues de côté, de dessus et
 * de face fournies par le joueur (deuxième image) : dimensions réelles, en mètres. L'empattement,
 * les voies et les roues ne changent pas (la physique est la même). Même repère que la Tempête :
 * origine au sol sous le centre de la voiture, x vers l'avant, y vers le haut, z vers la droite.
 */
export const RALLY_SPEC = {
  length: 4.13,
  /** Caisse élargie (ailes rapportées). */
  width: 1.82,
  widthMirrors: 2.0,
  height: 1.346,
  wheelbase: 2.555,
  groundClearance: 0.17,
  trackFront: 1.6,
  trackRear: 1.6,
  /** Jantes 18 pouces blanches à 16 branches, pneu à flanc moyen. */
  wheelRadius: 0.33,
  rimRadius: 0.232,
  tyreWidth: 0.235,
  /** Masse mini réglementaire (avec pilote et copilote, 1 230 kg). */
  mass: 1230,
  /** Porte-à-faux avant (0,86 m) : voir R_AXLE_F. */
  frontOverhang: 0.8605,
} as const;

export const R_HALF = RALLY_SPEC.length / 2;
/**
 * Essieu avant, en x : il garde au bit près sa place de la première carrosserie (4,065 m de long,
 * 0,828 m de porte-à-faux), pour que la physique de la Rafale reste exactement la même.
 */
export const R_AXLE_F = 4.065 / 2 - 0.828;
export const R_AXLE_R = R_AXLE_F - RALLY_SPEC.wheelbase;
export const R_ARCH = 0.37;

export const RALLY_DATA = {
  mass: RALLY_SPEC.mass,
  wheelbase: RALLY_SPEC.wheelbase,
  width: RALLY_SPEC.width,
  length: RALLY_SPEC.length,
  height: RALLY_SPEC.height,
  centerOfMass: { x: 0.12, y: 0.5, z: 0 },
  wheelPositions: {
    frontLeft: { x: R_AXLE_F, y: RALLY_SPEC.wheelRadius, z: -RALLY_SPEC.trackFront / 2 },
    frontRight: { x: R_AXLE_F, y: RALLY_SPEC.wheelRadius, z: RALLY_SPEC.trackFront / 2 },
    rearLeft: { x: R_AXLE_R, y: RALLY_SPEC.wheelRadius, z: -RALLY_SPEC.trackRear / 2 },
    rearRight: { x: R_AXLE_R, y: RALLY_SPEC.wheelRadius, z: RALLY_SPEC.trackRear / 2 },
  },
  maxSteerAngle: 0.58,
  /** Points de caméra : siège baquet reculé et bas, conduite à gauche. */
  cameras: {
    driver: { x: -0.42, y: 1.1, z: -0.36 },
    cockpit: { x: -0.6, y: 1.16, z: -0.36 },
    hood: { x: 0.95, y: 1.08, z: 0 },
    front: { x: 2.8, y: 0.7, z: 0 },
    rear: { x: -2.9, y: 0.9, z: 0 },
    thirdPerson: { x: -6, y: 2.2, z: 0 },
  },
  /** Phares (centre des projecteurs). */
  headlight: { x: 1.9, y: 0.67, z: 0.6 },
} as const;
