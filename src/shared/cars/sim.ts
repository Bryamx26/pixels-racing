/**
 * Conduite « simulation » : un vrai modèle de voiture, pensé pour un volant à retour de force
 * (Logitech G29 et compatibles) avec pédalier trois pédales et levier en H.
 *
 * - Pneus : courbe de Pacejka simplifiée, glissement combiné (frein ou motricité + virage
 *   se partagent l'adhérence), sensibilité à la charge.
 * - Châssis : modèle « bicyclette » dynamique (deux essieux), inertie de lacet, transfert
 *   de charge longitudinal et latéral.
 * - Transmission : moteur avec courbe de couple, frein moteur, rupteur et ralenti, embrayage
 *   qui patine, boîte à 6 rapports (auto, séquentielle ou en H), roues motrices qui peuvent
 *   patiner (burn, perte de motricité) ou se bloquer au freinage (sauf avec l'ABS).
 * - Le couple d'auto-alignement du train avant est exporté pour le retour de force.
 *
 * Les calculs internes sont en unités SI (mètres, kg, N) ; le monde est en unités jeu
 * (10 unités = 1 m : la voiture de 50 unités mesure 5 m). Déterministe : le serveur et la
 * prédiction du client obtiennent exactement le même résultat.
 */
import type { CarInput } from '../input';
import { clamp } from '../math';
import { carClass, type CarClass } from './stats';

/** Unités monde par mètre. */
export const UNITS_PER_M = 10;
const G = 9.81;
/** Sous-pas par tick de 1/60 s : les pneus sont raides, il faut un pas fin. */
const SUBSTEPS = 8;
const TAU = Math.PI * 2;
const RPM = 60 / TAU;

/** Boîte de vitesses choisie par le joueur. */
export const enum GearboxMode {
  Auto = 0,
  Sequential = 1,
  HPattern = 2,
}

export type Drive = 'rwd' | 'fwd' | 'awd';

export interface SimSpec {
  name: string;
  mass: number;
  /** Distance centre de gravité → essieu avant / arrière (m). */
  lf: number;
  lr: number;
  /** Hauteur du centre de gravité (m). */
  cgh: number;
  /** Voie (m). */
  track: number;
  /** Part du transfert de charge latéral prise par l'avant (plus = plus sous-vireuse). */
  rollF: number;
  /** Adhérence maximale des pneus (sur asphalte sec). */
  mu: number;
  /** Adhérence de l'arrière par rapport à l'avant (> 1 : voiture stable, sous-vireuse). */
  rearGrip: number;
  /** Angle de dérive au pic d'adhérence (rad). */
  slipAngle: number;
  /** Rayon des roues (m). */
  wheelR: number;
  /** Courbe de couple : [tr/min, N·m]. */
  torque: [number, number][];
  idle: number;
  redline: number;
  limiter: number;
  gears: number[];
  reverse: number;
  final: number;
  drive: Drive;
  /** Force de freinage maximale (N) et répartition vers l'avant. */
  brake: number;
  brakeBias: number;
  /** Angle de braquage maximal des roues (rad). */
  maxSteer: number;
  /** Rotation du volant de la vraie voiture, butée à butée (degrés). */
  lock: number;
  /** Surface frontale × coefficient de traînée (m²). */
  cda: number;
  /** Appui aérodynamique (N par (m/s)²), réparti sur les deux essieux. */
  downforce: number;
}

const GEARS6 = [3.36, 2.1, 1.49, 1.16, 0.94, 0.79];

/** Une voiture par famille : les valeurs sont celles de vraies voitures de chaque catégorie. */
export const SIM_SPECS: Record<CarClass['id'], SimSpec> = {
  // Compacte sportive, traction, 230 ch.
  equilibree: {
    name: 'Compacte traction 230 ch', mass: 1320, lf: 1.02, lr: 1.62, cgh: 0.52, track: 1.56, rollF: 0.6,
    mu: 1.02, rearGrip: 1.12, slipAngle: 0.105, wheelR: 0.315,
    torque: [[800, 150], [1500, 260], [2000, 340], [4500, 350], [5500, 330], [6500, 280], [7000, 240]],
    idle: 850, redline: 6600, limiter: 6800, gears: GEARS6, reverse: 3.2, final: 4.06, drive: 'fwd',
    brake: 1.25 * 1320 * G, brakeBias: 0.68, maxSteer: 0.6, lock: 900, cda: 0.7, downforce: 0.05,
  },
  // Grosse berline / GT intégrale, 480 ch.
  vitesse: {
    name: 'GT intégrale 480 ch', mass: 1640, lf: 1.38, lr: 1.48, cgh: 0.5, track: 1.62, rollF: 0.56,
    mu: 1.08, rearGrip: 1.08, slipAngle: 0.1, wheelR: 0.34,
    torque: [[800, 220], [1500, 420], [2200, 620], [5000, 620], [6000, 580], [7000, 500], [7400, 450]],
    idle: 800, redline: 7000, limiter: 7200, gears: [3.6, 2.19, 1.54, 1.21, 1.0, 0.83], reverse: 3.4, final: 3.46, drive: 'awd',
    brake: 1.35 * 1640 * G, brakeBias: 0.64, maxSteer: 0.56, lock: 800, cda: 0.66, downforce: 0.12,
  },
  // Petit roadster propulsion, léger et vif, 200 ch.
  agile: {
    name: 'Roadster propulsion 200 ch', mass: 1080, lf: 1.1, lr: 1.2, cgh: 0.46, track: 1.5, rollF: 0.55,
    mu: 1.1, rearGrip: 1.04, slipAngle: 0.1, wheelR: 0.3,
    torque: [[800, 120], [1500, 170], [3000, 200], [5000, 210], [6500, 195], [7500, 170], [7800, 150]],
    idle: 900, redline: 7500, limiter: 7700, gears: [3.82, 2.3, 1.64, 1.26, 1.0, 0.84], reverse: 3.6, final: 4.1, drive: 'rwd',
    brake: 1.3 * 1080 * G, brakeBias: 0.62, maxSteer: 0.58, lock: 540, cda: 0.6, downforce: 0.04,
  },
  // Muscle car lourde, gros V8 propulsion, 420 ch.
  lourde: {
    name: 'V8 propulsion 420 ch', mass: 1820, lf: 1.32, lr: 1.48, cgh: 0.56, track: 1.6, rollF: 0.6,
    mu: 0.98, rearGrip: 1.05, slipAngle: 0.11, wheelR: 0.345,
    torque: [[700, 300], [1500, 470], [3000, 560], [4500, 570], [5500, 520], [6200, 450], [6500, 400]],
    idle: 700, redline: 6200, limiter: 6400, gears: [2.97, 2.07, 1.43, 1.0, 0.84, 0.56], reverse: 3.0, final: 3.73, drive: 'rwd',
    brake: 1.2 * 1820 * G, brakeBias: 0.66, maxSteer: 0.56, lock: 900, cda: 0.78, downforce: 0.04,
  },
  // Coupé de drift propulsion, gros angle de braquage, 340 ch.
  drift: {
    name: 'Coupé drift propulsion 340 ch', mass: 1260, lf: 1.25, lr: 1.27, cgh: 0.48, track: 1.52, rollF: 0.5,
    mu: 1.0, rearGrip: 0.98, slipAngle: 0.1, wheelR: 0.32,
    torque: [[800, 180], [2000, 330], [3500, 420], [5500, 430], [6800, 380], [7600, 320], [7900, 290]],
    idle: 900, redline: 7600, limiter: 7800, gears: [3.25, 1.95, 1.36, 1.03, 0.82, 0.69], reverse: 3.3, final: 4.3, drive: 'rwd',
    brake: 1.25 * 1260 * G, brakeBias: 0.6, maxSteer: 0.92, lock: 720, cda: 0.68, downforce: 0.05,
  },
};

/** État de la mécanique (copié tel quel dans les instantanés réseau). */
export interface SimState {
  /** Rapport engagé : −1 marche arrière, 0 point mort, 1..6. */
  gear: number;
  /** Régime moteur (rad/s). */
  eng: number;
  /** Vitesse de rotation des roues avant / arrière (rad/s). */
  wf: number;
  wr: number;
  /** Embrayage verrouillé (moteur et roues tournent ensemble). */
  locked: boolean;
  /** Temps de passage de rapport restant (s) : couple coupé. */
  shift: number;
  /** Moteur calé, et temps avant de pouvoir redémarrer. */
  stall: number;
  /** Accélérations filtrées (m/s², repère voiture) : transfert de charge. */
  ax: number;
  ay: number;
  /** Angle des roues avant (rad), pour le rendu. */
  delta: number;
  /** Couple au volant (−1..1, positif = tire vers la droite) pour le retour de force. */
  ffb: number;
  /** Glissement combiné normalisé des essieux (1 = limite d'adhérence). */
  slipF: number;
  slipR: number;
  /** Patinage des roues motrices (> 0) ou blocage au freinage (< 0), en m/s de glissement. */
  spin: number;
  /** Boîte qui craque : rapport refusé faute d'embrayage (pour le son). */
  grind: number;
  /** Dernier rapport demandé au levier en H (pour n'agir qu'au changement). */
  lever: number;
}

export interface SimResult {
  drift: boolean;
}

export const simSpec = (cls: CarClass['id']): SimSpec => SIM_SPECS[cls];

/** Fiche technique de la voiture `carId` (celle de sa famille). */
export const simSpecOf = (carId: number): SimSpec => SIM_SPECS[carClass(carId).id];

/** Couple du moteur à plein gaz (N·m) à un régime donné (tr/min). */
export function torqueAt(spec: SimSpec, rpm: number): number {
  const c = spec.torque;
  if (rpm <= c[0][0]) return c[0][1] * Math.max(0, rpm / c[0][0]);
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
      return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
    }
  }
  return c[c.length - 1][1];
}

const peakTorque = (s: SimSpec) => Math.max(...s.torque.map((p) => p[1]));

export function gearRatio(spec: SimSpec, gear: number): number {
  if (gear === 0) return 0;
  return (gear < 0 ? -spec.reverse : spec.gears[gear - 1]) * spec.final;
}

/** Vitesse de pointe théorique (m/s) au rupteur sur le dernier rapport. */
export function topSpeed(spec: SimSpec): number {
  return ((spec.redline / RPM) / gearRatio(spec, spec.gears.length)) * spec.wheelR;
}

export function newSimState(spec: SimSpec, vf: number): SimState {
  const w = vf / spec.wheelR;
  let gear = 1;
  // On repart sur le rapport adapté à la vitesse (téléportation, départ lancé).
  while (gear < spec.gears.length && w * gearRatio(spec, gear) * RPM > spec.redline * 0.7) gear++;
  const eng = Math.max(spec.idle / RPM, w * gearRatio(spec, gear));
  return {
    gear, eng, wf: w, wr: w, locked: vf > 2, shift: 0, stall: 0, ax: 0, ay: 0, delta: 0,
    ffb: 0, slipF: 0, slipR: 0, spin: 0, grind: 0, lever: 0,
  };
}

// Pneu : forme de la courbe (pic à σ = 1, il reste ~80 % de l'adhérence en pleine glisse).
const SHAPE_C = 1.45;
const SHAPE_B = Math.tan(Math.PI / (2 * SHAPE_C));
const shape = (s: number) => Math.sin(SHAPE_C * Math.atan(SHAPE_B * s));
/** Glissement longitudinal au pic. */
const SLIP_RATIO_PEAK = 0.11;
/** Vitesses minimales pour les calculs de glissement (évite les divisions par zéro à l'arrêt). */
const V_MIN_LAT = 1.5;
const V_MIN_LONG = 2.5;
/** Inertie d'un essieu (deux roues, freins, arbres). */
const AXLE_INERTIA = 2.2;
const ENGINE_INERTIA = 0.2;
const DRIVELINE_EFF = 0.9;

interface Axle {
  /** Charge verticale (N) et capacité d'adhérence (N). */
  fz: number;
  cap: number;
  /** Vitesse du sol au contact, dans l'axe de la roue et en travers (m/s). */
  vl: number;
  vt: number;
  /** Angle de dérive (rad). */
  alpha: number;
}

/** Forces d'un essieu (repère roue) pour une rotation `w` donnée. */
function tyre(ax: Axle, w: number, spec: SimSpec, slipAngle: number): { fx: number; fy: number; sigma: number; sx: number } {
  const sx = (w * spec.wheelR - ax.vl) / Math.max(Math.abs(ax.vl), V_MIN_LONG);
  const nx = sx / SLIP_RATIO_PEAK;
  const ny = ax.alpha / slipAngle;
  const sigma = Math.hypot(nx, ny);
  if (sigma < 1e-9) return { fx: 0, fy: 0, sigma: 0, sx };
  const f = (ax.cap * shape(sigma)) / sigma;
  return { fx: f * nx, fy: -f * ny, sigma, sx };
}

/**
 * Commande de la boîte et de l'embrayage pour ce tick (une fois par tick, pas par sous-pas).
 * Renvoie l'embrayage voulu (0 = débrayé, 1 = embrayé) et l'accélérateur effectif.
 */
function gearbox(s: SimState, spec: SimSpec, inp: CarInput, vf: number, dt: number): { clutch: number | null; throttle: number; brake: number } {
  const mode = inp.box ?? GearboxMode.Auto;
  let throttle = inp.throttle, brake = inp.brake;
  const n = spec.gears.length;
  s.grind = Math.max(0, s.grind - dt);
  const engage = (g: number) => {
    if (g === s.gear) return;
    // Marche arrière ou première depuis la marche arrière : seulement presque à l'arrêt.
    if ((g < 0 && vf > 1.5) || (s.gear < 0 && g > 0 && vf < -1.5)) {
      s.grind = 0.25;
      return;
    }
    s.gear = g;
    s.shift = mode === GearboxMode.HPattern ? 0 : 0.14;
    s.locked = false;
  };

  if (mode === GearboxMode.HPattern) {
    // Levier en H : le rapport ne passe qu'embrayage enfoncé (sinon : craquement, point mort).
    const want = clamp(Math.round(inp.gear ?? 0), -1, n);
    const pedal = inp.clutch ?? 0;
    const free = inp.autoClutch === true;
    if (want === 0) s.gear = 0;
    else if (want !== s.gear) {
      if (free || pedal > 0.55) engage(want);
      else if (want !== s.lever) {
        s.grind = 0.3;
        s.gear = 0;
      }
    }
    s.lever = want;
    if (free) return { clutch: null, throttle, brake };
    // Point de patinage réaliste : rien jusqu'à 25 % de remontée, embrayé à 80 %.
    return { clutch: clamp((1 - pedal - 0.2) / 0.6, 0, 1), throttle, brake };
  }

  if (mode === GearboxMode.Sequential) {
    if (inp.shiftUp) engage(s.gear >= n ? n : s.gear + 1);
    if (inp.shiftDown) {
      const g = s.gear <= -1 ? -1 : s.gear - 1;
      // Rétrograder ne fait pas sur-régimer le moteur.
      const wheel = Math.abs(vf) / spec.wheelR;
      if (g > 0 && wheel * gearRatio(spec, g) * RPM > spec.limiter * 1.02) s.grind = 0.2;
      else engage(g);
    }
    if (s.gear === 0 && throttle > 0.1 && !inp.shiftDown) engage(1);
    return { clutch: null, throttle, brake };
  }

  // Automatique : D / R comme une boîte auto. Frein à l'arrêt = marche arrière.
  if (s.gear <= 0) {
    if (s.gear === 0) engage(1);
  }
  if (s.gear > 0 && vf < 0.6 && brake > 0.4 && throttle < 0.05) engage(-1);
  else if (s.gear < 0) {
    if (throttle > 0.1 && vf > -0.6) engage(1);
    else {
      // En marche arrière, la pédale de frein recule, l'accélérateur freine.
      const t = throttle;
      throttle = brake;
      brake = t;
    }
  }
  if (s.gear > 0 && s.shift <= 0) {
    const wheel = Math.max(0, vf) / spec.wheelR;
    const at = (g: number) => wheel * gearRatio(spec, g) * RPM;
    const up = spec.redline * (0.72 + 0.24 * throttle);
    if (s.gear < n && at(s.gear) > up) engage(s.gear + 1);
    else if (s.gear > 1) {
      // Rétrograde quand le régime tombe (plus tôt en accélérant fort, et au freinage).
      const down = spec.redline * (brake > 0.2 ? 0.5 : 0.3 + 0.28 * throttle);
      if (at(s.gear) < down && at(s.gear - 1) < spec.redline * 0.9) engage(s.gear - 1);
    }
  }
  return { clutch: null, throttle, brake };
}

export interface SimBody {
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  w: number;
  load?: number;
  boostTicks: number;
  spin: number;
  damage: number;
  sim?: SimState;
}

export interface SimEnv {
  /** Adhérence du revêtement (1 = asphalte sec). */
  grip: number;
  /** Roues dans l'herbe ou le sable. */
  offroad: boolean;
}

/** Avance une voiture « simulation » d'un tick. */
export function stepSim(b: SimBody, inp: CarInput, dt: number, spec: SimSpec, env: SimEnv): SimResult {
  const U = UNITS_PER_M;
  let vx = b.vx / U, vy = b.vy / U;
  let vf0 = vx * Math.cos(b.a) + vy * Math.sin(b.a);
  const s = (b.sim ??= newSimState(spec, vf0));
  const spinning = b.spin > 0;
  if (spinning) {
    b.spin--;
    inp = { ...inp, throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  }
  s.shift = Math.max(0, s.shift - dt);
  const box = gearbox(s, spec, inp, vf0, dt);
  let { throttle, brake } = box;
  const handbrake = inp.handbrake ?? 0;

  const L = spec.lf + spec.lr;
  const m = spec.mass;
  const iz = m * spec.lf * spec.lr * 1.05;
  const peak = peakTorque(spec);
  const mu = spec.mu * env.grip * (env.offroad ? 0.62 : 1) * (spinning ? 0.25 : 1);
  const crr = env.offroad ? 0.09 : 0.014;
  const fzStaticF = (m * G * spec.lr) / L, fzStaticR = (m * G * spec.lf) / L;
  const boost = b.boostTicks > 0;
  if (boost) b.boostTicks--;
  const power = (boost ? 1.45 : 1) * (1 - 0.25 * b.damage);

  // Direction : au volant, l'angle des roues suit le volant (rapport de direction fixe).
  // Au clavier / à la manette, une assistance limite l'angle au pic d'adhérence.
  const speed0 = Math.hypot(vx, vy);
  let delta: number;
  if (inp.raw) delta = inp.steer * spec.maxSteer;
  else {
    const best = Math.min(spec.maxSteer, Math.atan((L * mu * G) / Math.max(speed0 * speed0, 1)) + spec.slipAngle * 0.9);
    // Les roues se placent d'elles-mêmes dans l'axe de la trajectoire (contre-braquage
    // automatique en glisse, comme un volant qu'on laisse filer), puis on braque par-dessus.
    const cos0 = Math.cos(b.a), sin0 = Math.sin(b.a);
    const vfA = vx * cos0 + vy * sin0, vrA = -vx * sin0 + vy * cos0;
    const along = vfA > 3 ? clamp(Math.atan2(vrA + b.w * spec.lf, vfA), -spec.maxSteer, spec.maxSteer) * 0.85 : 0;
    delta = clamp(along + inp.steer * best, -spec.maxSteer, spec.maxSteer);
  }
  s.delta = delta;
  const cd = Math.cos(delta), sd = Math.sin(delta);

  const driven = spec.drive;
  const frontDriven = driven !== 'rwd', rearDriven = driven !== 'fwd';
  const nDriven = driven === 'awd' ? 2 : 1;
  const ratio = gearRatio(spec, s.gear);
  const clutchCap = 1.7 * peak;

  // Freins (N·m par essieu) ; le frein à main bloque l'arrière.
  const brakeT = brake * spec.brake * spec.wheelR;
  let tbF = brakeT * spec.brakeBias;
  let tbR = brakeT * (1 - spec.brakeBias);
  const abs = inp.abs !== false;
  const tcs = inp.tcs === true;

  const h = dt / SUBSTEPS;
  let ffb = 0, slipF = 0, slipR = 0, spinAcc = 0;
  for (let k = 0; k < SUBSTEPS; k++) {
    const cos = Math.cos(b.a), sin = Math.sin(b.a);
    const vf = vx * cos + vy * sin;
    const vr = -vx * sin + vy * cos;
    const v2 = vx * vx + vy * vy;

    // Charges : statique + transfert longitudinal + appui.
    const aero = spec.downforce * v2;
    const dLong = (m * s.ax * spec.cgh) / L;
    const fzF = Math.max(0.12 * m * G, fzStaticF - dLong + aero * 0.45);
    const fzR = Math.max(0.12 * m * G, fzStaticR + dLong + aero * 0.55);
    // Transfert latéral : la roue extérieure est chargée, l'intérieure délestée ; le pneu
    // étant sensible à la charge, l'essieu perd de l'adhérence totale.
    const dLat = (m * Math.abs(s.ay) * spec.cgh) / spec.track;
    const capOf = (fz: number, fz0: number, share: number) => {
      const t = Math.min(0.95, (dLat * share) / (fz / 2));
      return mu * fz * (1 - 0.1 * (fz / fz0 - 1)) * (1 - 0.25 * t * t);
    };

    const vyF = vr + b.w * spec.lf, vyR = vr - b.w * spec.lr;
    const vlF = vf * cd + vyF * sd, vtF = -vf * sd + vyF * cd;
    const front: Axle = { fz: fzF, cap: capOf(fzF, fzStaticF, spec.rollF), vl: vlF, vt: vtF, alpha: Math.atan2(vtF, Math.max(Math.abs(vlF), V_MIN_LAT)) };
    const rear: Axle = { fz: fzR, cap: capOf(fzR, fzStaticR, 1 - spec.rollF) * spec.rearGrip, vl: vf, vt: vyR, alpha: Math.atan2(vyR, Math.max(Math.abs(vf), V_MIN_LAT)) };

    // ABS : le couple de freinage ne dépasse pas ce que le pneu peut transmettre.
    let bF = tbF, bR = tbR + handbrake * spec.brake * spec.wheelR * 0.7;
    if (abs) {
      bF = Math.min(bF, front.cap * spec.wheelR * 0.92);
      bR = Math.min(bR, rear.cap * spec.wheelR * 0.92 + handbrake * spec.brake * spec.wheelR * 0.7);
    }

    // Boîte robotisée / auto : pendant le passage, le moteur se cale sur le régime du nouveau
    // rapport (coup de gaz au rétrogradage), pour que l'embrayage ne bloque pas les roues.
    if (s.shift > 0 && box.clutch === null && s.gear !== 0 && s.stall <= 0) {
      const target = Math.abs((rearDriven ? s.wr : s.wf) * ratio);
      s.eng = clamp(target, spec.idle / RPM, spec.limiter / RPM);
    }
    // Moteur.
    const rpm = s.eng * RPM;
    let thr = s.stall > 0 || s.shift > 0 ? 0 : throttle;
    if (s.stall <= 0 && rpm < spec.idle) thr = Math.max(thr, clamp((spec.idle - rpm) / 250, 0, 0.3));
    if (rpm > spec.limiter) thr = 0;
    if (tcs) {
      const allowed = Math.max(1.2, 0.1 * Math.abs(vf));
      if (s.spin > allowed) thr *= clamp(1 - (s.spin - allowed) / 2, 0.15, 1);
      // Contrôle de stabilité : les roues motrices à la limite en virage, on coupe les gaz.
      const sat = rearDriven ? s.slipR : s.slipF;
      if (sat > 0.9 && Math.abs(vf) > 5) thr *= clamp(1 - (sat - 0.9) * 3, 0.1, 1);
    }
    // Frottements internes (frein moteur) : s'opposent à la rotation, nuls moteur arrêté.
    const friction = peak * (0.04 + 0.11 * (rpm / spec.redline)) * clamp(s.eng / 8, 0, 1);
    const tEng = s.stall > 0 ? -friction : thr * torqueAt(spec, rpm) * power - (1 - thr) * friction;

    // Embrayage : imposé (pédale) ou automatique (comme un convertisseur / un pilote doux).
    let clutch: number;
    if (s.gear === 0) clutch = 0;
    else if (box.clutch !== null) clutch = box.clutch;
    else {
      const wheelEng = Math.abs((rearDriven ? s.wr : s.wf) * ratio);
      // Démarrage : l'embrayage patine jusqu'à ce que le moteur prenne ses tours.
      const launch = clamp((rpm - spec.idle * 1.15) / 1400, 0, 1);
      clutch = s.locked && wheelEng * RPM > spec.idle * 0.95 ? 1 : launch;
      if (s.shift > 0) clutch = 0;
    }

    // Roues motrices (groupe qui partage la même rotation) et roues libres.
    const wd = rearDriven ? s.wr : s.wf;
    const drivenAxles: Axle[] = driven === 'awd' ? [front, rear] : rearDriven ? [rear] : [front];
    const tyresAt = (w: number) => {
      let fx = 0;
      for (const a of drivenAxles) fx += tyre(a, w, spec, spec.slipAngle).fx;
      return fx;
    };
    const fx0 = tyresAt(wd);
    const eps = 0.05;
    const kd = Math.max(0, (fx0 - tyresAt(wd + eps)) / eps); // dFx/dω (le pneu freine la roue)
    const bD = (frontDriven ? bF : 0) + (rearDriven ? bR : 0);
    const iw = AXLE_INERTIA * nDriven;
    const ie = ENGINE_INERTIA * ratio * ratio;
    let wdNew: number;
    const slipW = s.eng - wd * ratio;
    // Embrayage trop relâché ou moteur calé : les disques se décollent.
    if (s.locked && (clutch < 0.6 || s.stall > 0)) s.locked = false;
    if (clutch > 0 && s.locked && s.gear !== 0) {
      // Embrayage verrouillé : moteur et roues ne font qu'un.
      const tDrive = tEng * ratio * DRIVELINE_EFF;
      wdNew = coulomb(wd, h, tDrive - fx0 * spec.wheelR, bD, iw + ie, h * kd * spec.wheelR);
      const tReq = tEng - ENGINE_INERTIA * ratio * ((wdNew - wd) / h);
      if (Math.abs(tReq) > clutchCap * clutch) s.locked = false;
      s.eng = Math.max(0, wdNew * ratio);
    } else {
      // Embrayage qui patine (ou débrayé) : il transmet au plus sa capacité.
      const cap = clutchCap * clutch;
      const tc = cap * Math.sign(slipW) * Math.min(1, Math.abs(slipW) / 2);
      wdNew = coulomb(wd, h, tc * ratio * DRIVELINE_EFF - fx0 * spec.wheelR, bD, iw, h * kd * spec.wheelR);
      const engNew = s.eng + (h * (tEng - tc)) / ENGINE_INERTIA;
      // L'écart change de signe : les disques se collent.
      if (clutch > 0.6 && s.gear !== 0 && s.stall <= 0 && Math.sign(engNew - wdNew * ratio) !== Math.sign(slipW)) {
        s.locked = true;
        s.eng = Math.max(0, wdNew * ratio);
      } else s.eng = Math.max(0, engNew);
    }
    // Calage : sous le régime de ralenti, le moteur s'arrête (embrayage relâché trop tôt).
    if (s.stall <= 0 && s.eng * RPM < spec.idle * 0.4) {
      s.stall = 0.8;
      s.locked = false;
    }
    if (rearDriven) s.wr = wdNew;
    else s.wf = wdNew;
    if (driven === 'awd') s.wf = wdNew;
    // Roues libres (non motrices).
    if (!frontDriven) {
      const f = tyre(front, s.wf, spec, spec.slipAngle).fx;
      const k2 = Math.max(0, (f - tyre(front, s.wf + eps, spec, spec.slipAngle).fx) / eps);
      s.wf = coulomb(s.wf, h, -f * spec.wheelR, bF, AXLE_INERTIA, h * k2 * spec.wheelR);
    }
    if (!rearDriven) {
      const f = tyre(rear, s.wr, spec, spec.slipAngle).fx;
      const k2 = Math.max(0, (f - tyre(rear, s.wr + eps, spec, spec.slipAngle).fx) / eps);
      s.wr = coulomb(s.wr, h, -f * spec.wheelR, bR, AXLE_INERTIA, h * k2 * spec.wheelR);
    }

    // Forces des pneus avec les rotations mises à jour.
    const tf = tyre(front, s.wf, spec, spec.slipAngle);
    const tr = tyre(rear, s.wr, spec, spec.slipAngle);
    const fxC = tf.fx * cd - tf.fy * sd + tr.fx;
    const fyF = tf.fx * sd + tf.fy * cd;
    const fyC = fyF + tr.fy;
    // Résistances : air (sur la vitesse) et roulement (dans l'axe).
    const sp = Math.sqrt(v2);
    const drag = 0.5 * 1.2 * spec.cda * sp;
    const roll = crr * m * G * clamp(vf / 0.6, -1, 1);
    const axW = (fxC - roll) * cos - fyC * sin - drag * vx;
    const ayW = (fxC - roll) * sin + fyC * cos - drag * vy;
    vx += (axW / m) * h;
    vy += (ayW / m) * h;
    const mz = spec.lf * fyF - spec.lr * tr.fy;
    b.w += (mz / iz) * h;
    // À l'arrêt complet, plus de rotation parasite.
    if (v2 < 0.04 && Math.abs(b.w) < 0.05) b.w = 0;
    b.a += b.w * h;
    b.x += vx * h * U;
    b.y += vy * h * U;

    // Suspension : les accélérations ressenties sont filtrées (~80 ms).
    const kf = Math.min(1, h / 0.08);
    s.ax += ((fxC - roll) / m - s.ax) * kf;
    s.ay += (fyC / m - s.ay) * kf;

    // Couple d'auto-alignement : traînée pneumatique qui s'effondre passé le pic (volant léger).
    const ny = Math.abs(front.alpha / spec.slipAngle);
    const trail = 0.035 * Math.max(0, 1 - ny / 2.2) * (1 - 0.6 * Math.min(1, Math.abs(tf.sx) / 0.4)) + 0.012;
    ffb += (-tf.fy * trail) / (spec.mu * fzStaticF * 0.03);
    slipF += tf.sigma;
    slipR += tr.sigma;
    // Patinage en vitesse de glissement (m/s), plus parlant que le ratio près de l'arrêt.
    spinAcc += (rearDriven ? s.wr : s.wf) * spec.wheelR - (rearDriven ? rear.vl : front.vl);
  }
  if (s.stall > 0) {
    // Redémarrage (démarreur) : au point mort ou embrayage enfoncé ; la boîte auto s'en charge.
    const canStart = s.gear === 0 || box.clutch === null || box.clutch < 0.2;
    s.stall = canStart ? Math.max(0, s.stall - dt) : Math.max(s.stall, 0.3);
    if (s.stall === 0) s.eng = Math.max(s.eng, spec.idle / RPM);
    else s.eng *= Math.exp(-dt * 4);
  }
  s.ffb = clamp(ffb / SUBSTEPS, -1.5, 1.5);
  s.slipF = slipF / SUBSTEPS;
  s.slipR = slipR / SUBSTEPS;
  s.spin = spinAcc / SUBSTEPS;
  b.vx = vx * U;
  b.vy = vy * U;
  b.load = clamp(s.ax / 9, -1, 1);
  vf0 = vx * Math.cos(b.a) + vy * Math.sin(b.a);
  const vr0 = -vx * Math.sin(b.a) + vy * Math.cos(b.a);
  const drift = Math.abs(vr0) > 2.5 && vf0 > 6 && Math.abs(Math.atan2(vr0, vf0)) > 0.2;
  return { drift };
}

/**
 * Intègre la rotation d'une roue sur un sous-pas, de façon semi-implicite (le pneu est très
 * raide) ; le frein agit comme un frottement sec qui peut bloquer la roue.
 * `damp` = h × d(force pneu × rayon)/dω.
 */
function coulomb(w: number, h: number, torque: number, brake: number, inertia: number, damp: number): number {
  const den = inertia + damp;
  const free = w + (h * torque) / den;
  const stop = (h * brake) / den;
  if (Math.abs(free) <= stop) return 0;
  return free - Math.sign(free) * stop;
}

/** Régime moteur en tr/min. */
export const engineRpm = (s: SimState) => s.eng * RPM;

/** Texte du rapport engagé. */
export const gearLabel = (g: number) => (g < 0 ? 'R' : g === 0 ? 'N' : String(g));
