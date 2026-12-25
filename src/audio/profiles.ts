/**
 * Signature sonore d'une voiture : ce qui, dans la mécanique réelle, façonne son bruit. Ordre et
 * angles d'allumage, répartition des cylindres entre les lignes d'échappement, longueur des tubes,
 * silencieux, turbo, taille des pignons. Le régime, la charge et la pression de turbo viennent de
 * la simulation à chaque instant ; ces fiches ne décrivent que la machine.
 */

export interface PipeSpec {
  /** Longueur (m), réflexion au bout ouvert (−1..0) et amortissement des aigus (Hz). */
  len: number;
  reflect: number;
  damp: number;
}

export interface EngineProfile {
  /** Angle de vilebrequin de chaque allumage (degrés, 0..720) et ligne d'échappement du cylindre. */
  firing: number[];
  bank: number[];
  /** Tubes d'une ligne, du collecteur à la sortie. */
  pipes: PipeSpec[];
  /** Silencieux : résonances ou creux (Hz, Q, dB) et coupure des aigus (Hz). */
  muffler: [number, number, number][];
  tailHz: number;
  /** Écartement stéréo des lignes (0 = une seule sortie) et allongement des tubes de la seconde
   * ligne (les deux lignes ne font pas le même chemin sous la voiture). */
  spread: number;
  asymmetry: number;
  /** Variabilité de combustion d'un cycle à l'autre (ralenti / pleine charge). */
  cycleVar: [number, number];
  /** Bruits d'admission, de mécanique (distribution, bloc), niveau de l'échappement. */
  intake: number;
  intakeHz: number;
  mech: number;
  exhaust: number;
  /** Turbo : sifflement (Hz) à vide et à pleine pression, niveau, décharge à la levée de pied. */
  turbo: { minHz: number; maxHz: number; level: number; release: 'dump' | 'antilag' };
  /** Retours de flamme : propension (0..1) quand on lève le pied à haut régime. */
  afterfire: number;
  /** Boîte : dents du pignon primaire et du couple conique, niveau du sifflement (taillé droit = fort). */
  gearTeeth: number;
  finalTeeth: number;
  whine: number;
  /** Claquement des crabots au passage de rapport. */
  shiftClack: number;
  /** Filtrage de l'habitacle (insonorisation 0..1). */
  cabinDamping: number;
}

/**
 * V8 à vilebrequin croisé (plan à 90°), ordre 1-8-7-2-6-5-4-3, cylindres impairs à gauche.
 * Chaque ligne reçoit donc ses allumages à intervalles irréguliers (180°, 270°, 180°, 90°) :
 * c'est de là que vient le grondement saccadé d'un V8, pas d'un effet ajouté.
 */
export const V8_CROSSPLANE: EngineProfile = {
  firing: [0, 90, 180, 270, 360, 450, 540, 630],
  // 1 8 7 2 6 5 4 3 → G D G D D G D G
  bank: [0, 1, 0, 1, 1, 0, 1, 0],
  pipes: [
    { len: 0.55, reflect: -0.45, damp: 3500 },
    { len: 2.9, reflect: -0.35, damp: 1800 },
  ],
  muffler: [
    [95, 1.4, 4],
    [330, 2, 3],
    [900, 1, -5],
  ],
  tailHz: 3800,
  spread: 0.35,
  asymmetry: 0.14,
  cycleVar: [0.14, 0.035],
  intake: 1.4,
  intakeHz: 170,
  mech: 0.1,
  exhaust: 1,
  turbo: { minHz: 2400, maxHz: 7800, level: 0.5, release: 'dump' },
  afterfire: 0.35,
  gearTeeth: 27,
  finalTeeth: 12,
  whine: 0.1,
  shiftClack: 0.35,
  cabinDamping: 0.75,
};

/**
 * 4 cylindres en ligne 1,6 l turbo de rallye, ordre 1-3-4-2, collecteur 4-en-1, échappement
 * presque droit. Anti-lag : à la levée de pied, le carburant brûle dans l'échappement.
 * Boîte à crabots taillée droit : sifflement fort et claquements secs.
 */
export const I4_RALLY: EngineProfile = {
  firing: [0, 180, 360, 540],
  bank: [0, 0, 0, 0],
  pipes: [
    { len: 0.45, reflect: -0.55, damp: 5000 },
    { len: 2.1, reflect: -0.55, damp: 3200 },
  ],
  muffler: [
    [140, 1.2, 3],
    [520, 2.5, 4],
    [2200, 1.2, 2],
  ],
  tailHz: 7000,
  spread: 0,
  asymmetry: 0,
  cycleVar: [0.16, 0.05],
  intake: 0.42,
  intakeHz: 240,
  mech: 0.32,
  exhaust: 0.85,
  turbo: { minHz: 3000, maxHz: 10500, level: 0.36, release: 'antilag' },
  afterfire: 1,
  gearTeeth: 21,
  finalTeeth: 9,
  whine: 1,
  shiftClack: 1,
  cabinDamping: 0.25,
};
