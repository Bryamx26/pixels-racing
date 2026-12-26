/**
 * Simulation d'une voiture, pas fixe de 1 ms (1000 Hz) :
 *  - caisse = corps rigide 6 degrés de liberté (inerties réelles) ;
 *  - 4 suspensions indépendantes (ressort, amortisseur compression/détente, butée, antiroulis) ;
 *  - pneus Pacejka à glissements relaxés (le pneu se déforme avant de glisser) ;
 *  - roues avec leur inertie : patinage, blocage, ABS, frein à main ;
 *  - moteur turbo, embrayage à friction, boîte H / séquentielle / automatique, différentiels ;
 *  - carrosserie déformable (softbody.ts) qui encaisse les chocs contre les murs et le sol,
 *    avec des dégâts mécaniques (moteur, géométrie des roues tordue).
 */
import { clamp, Quat, RPM, V3 } from './math';
import { clutchEngagement, diffLock, Engine, type Drive } from './drivetrain';
import { SURFACES, Surface, type Ground, type GroundHit, type SurfaceId, type SurfaceInfo } from './ground';
import { bend, sedanCrashNodes, zoneDamage, type CrashNode } from './softbody';
import { centeringTorque, clearForces, FORCE_KEYS, noForces } from './steeringForces';
import type { CarSpec } from './tempete';
import { Tyre, type TyreForces } from './tyre';

export const PHYS_DT = 1 / 1000;
const G = 9.81;
const AIR = 1.225;

export type GearboxMode = 'auto' | 'sequential' | 'manual';

export interface DriverInput {
  /** Direction −1..1 (+ = droite), en fraction de la rotation du volant de la voiture. */
  steer: number;
  /**
   * Qui tient le volant : 'position' = un vrai volant impose l'angle ; 'driver' = clavier ou
   * manette, des mains virtuelles tournent vers `steer` ; 'free' = volant lâché, seules les
   * forces des pneus et de la direction le font bouger.
   */
  hands?: 'position' | 'driver' | 'free';
  throttle: number;
  brake: number;
  /** Pédale d'embrayage 0 (relâchée) … 1 (enfoncée). */
  clutch: number;
  handbrake: number;
  /** Levier en H : rapport tenu (−1 = marche arrière, 0 = point mort), null sans levier. */
  hGear: number | null;
  shiftUp: boolean;
  shiftDown: boolean;
  starter: boolean;
}

export const NO_INPUT: DriverInput = { steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: 0, hGear: null, shiftUp: false, shiftDown: false, starter: false };

export interface Assists {
  gearbox: GearboxMode;
  /** Embrayage automatique (démarrages et passages sans pédale). */
  autoClutch: boolean;
  abs: boolean;
  tcs: boolean;
  drive: Drive;
  /** Assistance de direction (0..1) : 0,5 = celle de la voiture, plus = volant plus léger. */
  steerAssist: number;
  /** Centrage artificiel du volant (0..1), en plus des pneus. À 0, aucun ressort n'est ajouté. */
  autoCenter: number;
}

export const DEFAULT_ASSISTS: Assists = { gearbox: 'auto', autoClutch: true, abs: true, tcs: false, drive: 'AWD', steerAssist: 0.5, autoCenter: 0 };

/**
 * Choc sur une roue avant : part de la force de contact qui passe par la roue (le reste va à la
 * caisse), et couple que la biellette transmet avant de plier (N·m au pivot).
 */
const WHEEL_SHARE = 0.35, TIE_ROD_MAX = 1500;

/** Variables simples de la voiture, à garder pour reprendre une session. */
const STATE = [
  'gear', 'targetGear', 'shiftTimer', 'reverseTimer', 'shiftCooldown', 'clutchEngage', 'clutchTorque', 'grinding', 'throttleOut', 'steerInput', 'steerVel',
  'engineDamage', 'scrape', 'steerTorque', 'handTorque', 'torqueSum', 'time', 'carry', 'prevShiftUp', 'prevShiftDown',
] as const;

/** État complet de la voiture à un instant (voir `save` et `restore`). */
export interface VehicleState {
  values: Record<string, unknown>;
  pos: V3;
  rot: Quat;
  vel: V3;
  angVel: V3;
  wheels: WheelState[];
  engine: Partial<Engine>;
  nodes: [number, number, number][];
}

export interface WheelState {
  /** Point d'attache de la suspension, repère du modèle. */
  hx: number;
  hy: number;
  hz: number;
  front: boolean;
  left: boolean;
  /** Compression (m), vitesse de compression (m/s). */
  compression: number;
  compressionVel: number;
  contact: boolean;
  surface: SurfaceId;
  /** Rotation (rad/s), angle cumulé (rad) et braquage (rad, + = gauche). */
  omega: number;
  angle: number;
  steer: number;
  /** Glissements relaxés. */
  kappa: number;
  alpha: number;
  /** Charge (N), forces (N), couple d'auto-alignement (N·m). */
  load: number;
  fx: number;
  fy: number;
  mz: number;
  /** Glissement normalisé (1 = limite). */
  slip: number;
  /** Vitesse de glisse du pneu sur le sol (m/s), pour le crissement. */
  slideSpeed: number;
  /** Vitesse de la bande de roulement par rapport au sol (m/s) : patinage (+) ou blocage (−), et dérive (+ = droite). */
  slipX: number;
  slipY: number;
  /** Couple moteur reçu, couple de frein (N·m). */
  driveTorque: number;
  brakeTorque: number;
  /** Pression de frein à l'étrier (0..1) et plafond imposé par l'ABS (0..1). */
  pressure: number;
  absCap: number;
  /** Pincement dû aux chocs (rad). */
  toe: number;
  /** Vitesse verticale absolue du moyeu (m/s, le long de l'axe de la caisse). */
  hubVel: number;
  /** Torsion de la gomme au sol quand on braque presque à l'arrêt (rad). */
  twist: number;
  /** Couple de cette roue autour de son pivot de direction (N·m, + = vers la gauche). */
  kingpinTorque: number;
}

/** Contact d'une roue pendant un pas (réutilisé, pour ne rien allouer à 1000 Hz). */
interface Contact {
  point: V3;
  n: V3;
  f: V3;
  r: V3;
  hit: GroundHit;
}

export interface ImpactEvent {
  /** Énergie approximative (0..1 pour le volant et le son) et lieu (repère du modèle). */
  power: number;
  x: number;
  y: number;
  z: number;
}

export class Vehicle {
  readonly spec: CarSpec;
  readonly tyre: Tyre;
  readonly tyreRear: Tyre;
  readonly engine: Engine;
  readonly nodes: CrashNode[];
  assists: Assists = { ...DEFAULT_ASSISTS };

  // Corps rigide (position = centre de gravité).
  pos = new V3();
  rot = new Quat();
  vel = new V3();
  angVel = new V3();

  wheels: WheelState[];
  /** −1 marche arrière, 0 point mort, 1..n. */
  gear = 0;
  /** Rapport visé pendant un passage (séquentielle, auto). */
  private targetGear = 0;
  private shiftTimer = 0;
  private reverseTimer = 0;
  /** Délai mini entre deux passages automatiques (s). */
  private shiftCooldown = 0;
  /** Embrayage réellement engagé (0..1) et couple qui le traverse. */
  clutchEngage = 1;
  clutchTorque = 0;
  /** Craquement de boîte (levier passé sans débrayer). */
  grinding = false;
  /** Gaz réellement donnés au moteur (après TCS). */
  throttleOut = 0;
  /** Position du volant de la voiture (−1..1, + = droite) et sa vitesse (rad/s). */
  steerInput = 0;
  steerVel = 0;
  /** Dégâts mécaniques : 0 = neuf. */
  engineDamage = 0;
  /** La déformation a changé depuis la dernière lecture (le rendu doit déformer le maillage). */
  deformDirty = false;
  impacts: ImpactEvent[] = [];
  /** Force de frottement de la caisse au sol ou aux murs (pour le son), N. */
  scrape = 0;
  /**
   * Couple ressenti au volant (N·m, + = tire vers la droite), moyenné sur le dernier appel
   * à update() : pivots des roues → crémaillère → direction assistée → colonne.
   */
  steerTorque = 0;
  /** Le détail de `steerTorque` par origine physique ; la somme des parts est `steerTorque`. */
  readonly steerForces = noForces();
  /** Le même détail au dernier pas de calcul (1 ms). */
  private readonly now = noForces();
  /** Couple des chocs autour des pivots avant (N·m, + = vers la gauche), à gauche et à droite. */
  private readonly hitTorque = [0, 0];
  /** Couple physique au dernier pas. */
  private handTorque = 0;
  private torqueSum = 0;
  time = 0;
  /**
   * Autres voitures que celle-ci peut toucher (course contre des adversaires). Chaque nœud de
   * la carrosserie est testé contre la boîte des autres caisses ; la réaction est rendue à
   * l'autre voiture par `receive`, au pas suivant : la quantité de mouvement est conservée.
   */
  others: Vehicle[] = [];
  /** Boîte de la caisse dans le repère du modèle (bornes des nœuds de la carrosserie). */
  readonly hull: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
  /** Forces reçues d'autres voitures, appliquées au pas suivant (monde, autour de `pos`). */
  private readonly pendingF = new V3();
  private readonly pendingT = new V3();

  private readonly invI: [number, number, number];
  private readonly I: [number, number, number];
  private readonly com: V3;
  private readonly springK: number[];
  private readonly damp: { bump: number; rebound: number }[];
  private readonly tmp: TyreForces = { fx: 0, fy: 0, mz: 0, slip: 0 };
  private prevShiftUp = false;
  private prevShiftDown = false;

  constructor(spec: CarSpec, readonly ground: Ground) {
    this.spec = spec;
    this.tyre = new Tyre(spec.tyre);
    this.tyreRear = new Tyre(spec.tyreRear);
    this.engine = new Engine(spec.engine);
    this.nodes = (spec.crash ?? sedanCrashNodes)();
    const nx = this.nodes.map((n) => n.x0), ny = this.nodes.map((n) => n.y0), nz = this.nodes.map((n) => n.z0);
    this.hull = { x0: Math.min(...nx), x1: Math.max(...nx), y0: Math.min(...ny), y1: Math.max(...ny), z0: Math.min(...nz), z1: Math.max(...nz) };
    this.I = spec.inertia;
    this.invI = [1 / spec.inertia[0], 1 / spec.inertia[1], 1 / spec.inertia[2]];
    this.com = new V3(spec.centerOfMass.x, spec.centerOfMass.y, spec.centerOfMass.z);
    const s = spec.suspension;
    const R = spec.tyre.radius;
    // Répartition statique des masses entre essieux (selon la position du centre de gravité).
    const xf = spec.wheels.find((w) => w.front)!.x;
    const xr = spec.wheels.find((w) => !w.front)!.x;
    const frontShare = (this.com.x - xr) / (xf - xr);
    this.springK = [];
    this.damp = [];
    this.wheels = spec.wheels.map((w) => {
      const total = (spec.mass * (w.front ? frontShare : 1 - frontShare)) / 2;
      const corner = total - s.unsprung;
      const freq = w.front ? s.freqFront : s.freqRear;
      // Raideur à la roue réglée par la fréquence propre, puis hauteur pour l'écrasement statique.
      const k = corner * (2 * Math.PI * freq) ** 2;
      this.springK.push(k);
      const crit = 2 * Math.sqrt(k * corner);
      this.damp.push({ bump: crit * s.dampBump, rebound: crit * s.dampRebound });
      const static_ = (corner * G) / k;
      return {
        hx: w.x,
        // Le pneu s'écrase un peu sous le poids : la caisse garde la hauteur du modèle 3D.
        hy: R - (total * G) / s.tyreK + s.travel - static_,
        hz: w.z,
        front: w.front,
        left: w.z < 0,
        compression: static_,
        compressionVel: 0,
        contact: false,
        surface: Surface.Asphalt,
        omega: 0,
        angle: 0,
        steer: 0,
        kappa: 0,
        alpha: 0,
        load: 0,
        fx: 0,
        fy: 0,
        mz: 0,
        slip: 0,
        slideSpeed: 0,
        slipX: 0,
        slipY: 0,
        driveTorque: 0,
        brakeTorque: 0,
        pressure: 0,
        absCap: 1,
        toe: 0,
        hubVel: 0,
        twist: 0,
        kingpinTorque: 0,
      };
    });
  }

  /** Place la voiture (roues au sol) en (x, z), cap `heading` (rad, 0 = +x, + = vers −z). */
  reset(x: number, z: number, heading: number): void {
    const g = this.ground.sample(x, z);
    this.rot = Quat.axisAngle(new V3(0, 1, 0), heading);
    this.pos = new V3(x, g.y, z).add(this.rot.rotate(this.com)).add(new V3(0, 0.01, 0));
    this.vel = new V3();
    this.angVel = new V3();
    for (const w of this.wheels) {
      w.omega = w.kappa = w.alpha = w.hubVel = w.twist = w.pressure = 0;
      w.absCap = 1;
    }
    this.steerInput = this.steerVel = this.steerTorque = this.handTorque = 0;
    clearForces(this.steerForces);
    clearForces(this.now);
    this.gear = this.targetGear = 0;
    this.shiftTimer = 0;
    this.engine.omega = this.spec.engine.idleRpm / RPM;
    this.engine.running = true;
  }

  /** Répare la carrosserie et la mécanique. */
  repair(): void {
    for (const n of this.nodes) n.dx = n.dy = n.dz = 0;
    for (const w of this.wheels) w.toe = 0;
    this.engineDamage = 0;
    this.deformDirty = true;
  }

  /** Copie tout l'état : une session quittée reprend exactement au même instant. */
  save(): VehicleState {
    const all = this as unknown as Record<string, unknown>;
    return {
      values: Object.fromEntries(STATE.map((k) => [k, all[k]])),
      pos: this.pos.clone(),
      rot: this.rot.clone(),
      vel: this.vel.clone(),
      angVel: this.angVel.clone(),
      wheels: this.wheels.map((w) => ({ ...w })),
      engine: { ...this.engine },
      nodes: this.nodes.map((n) => [n.dx, n.dy, n.dz]),
    };
  }

  restore(s: VehicleState): void {
    Object.assign(this, s.values);
    this.pos = s.pos.clone();
    this.rot = s.rot.clone();
    this.vel = s.vel.clone();
    this.angVel = s.angVel.clone();
    s.wheels.forEach((w, i) => Object.assign(this.wheels[i], w));
    Object.assign(this.engine, s.engine);
    s.nodes.forEach(([dx, dy, dz], i) => Object.assign(this.nodes[i], { dx, dy, dz }));
    this.impacts.length = 0;
    this.deformDirty = true;
  }

  get forward(): V3 {
    return this.rot.rotate(new V3(1, 0, 0));
  }
  get up(): V3 {
    return this.rot.rotate(new V3(0, 1, 0));
  }
  get right(): V3 {
    return this.rot.rotate(new V3(0, 0, 1));
  }
  /** Vitesse le long de la voiture (m/s). */
  get speed(): number {
    return this.vel.dot(this.forward);
  }

  /** Point du modèle → monde. */
  toWorld(x: number, y: number, z: number): V3 {
    return this.rot.rotate(new V3(x - this.com.x, y - this.com.y, z - this.com.z)).add(this.pos);
  }

  /** Position et orientation du modèle 3D (origine au sol sous la voiture). */
  modelOrigin(): V3 {
    // Prolongé du temps pas encore simulé (< 1 ms) : à 300 km/h, cela évite 8 cm de saccade.
    return this.pos.sub(this.rot.rotate(this.com)).addScaled(this.vel, this.carry);
  }

  /** Rapport total (boîte × pont) du rapport en cours, signé. */
  ratio(gear = this.gear): number {
    const gb = this.spec.gearbox;
    if (gear === 0) return 0;
    return (gear < 0 ? -gb.reverse : gb.gears[gear - 1]) * gb.final;
  }

  /**
   * Appelé après chaque pas de 1 ms, pour ce qui doit suivre les roues au plus près (traces,
   * projections) quelle que soit la cadence d'affichage. Il lit l'état et n'y écrit jamais.
   */
  onStep: ((dt: number) => void) | null = null;

  /** Contact de la roue `i` au dernier pas : point au sol, axe de la roue et sa droite (monde). */
  contactOf(i: number): { readonly point: V3; readonly f: V3; readonly r: V3 } {
    return this.contacts[i];
  }

  private carry = 0;
  /** Reste de temps non simulé (< 1 ms) : le rendu prolonge le mouvement d'autant. */
  get remainder(): number {
    return this.carry;
  }

  /**
   * Avance la simulation de `dt` secondes, en pas fixes de 1 ms. Le reste est gardé pour
   * l'appel suivant : le résultat ne dépend pas de la fréquence d'affichage.
   */
  update(dt: number, input: DriverInput): void {
    this.impacts.length = 0;
    this.carry += dt;
    const n = Math.floor(this.carry / PHYS_DT + 1e-6);
    if (n === 0) return;
    this.carry = Math.max(0, this.carry - n * PHYS_DT);
    this.torqueSum = 0;
    const sum = this.steerForces;
    clearForces(sum);
    const from = this.steerInput;
    const to = clamp(input.steer, -1, 1);
    const half = (this.spec.steering.lockDeg / 2) * (Math.PI / 180);
    const held = (input.hands ?? 'position') === 'position';
    // Vrai volant : l'angle est interpolé entre deux lectures (pas de marches d'escalier).
    if (held) this.steerVel = ((to - from) * half) / (n * PHYS_DT);
    for (let i = 0; i < n; i++) {
      if (held) this.steerInput = from + ((to - from) * (i + 1)) / n;
      else this.turnColumn(PHYS_DT, input.hands === 'driver' ? to : null, half);
      this.step(PHYS_DT, input);
      this.onStep?.(PHYS_DT);
      this.torqueSum += this.handTorque;
      for (const k of FORCE_KEYS) sum[k] += this.now[k];
    }
    this.steerTorque = this.torqueSum / n;
    for (const k of FORCE_KEYS) sum[k] /= n;
    this.prevShiftUp = input.shiftUp;
    this.prevShiftDown = input.shiftDown;
  }

  /**
   * Centrage ARTIFICIEL demandé dans les réglages (N·m, + = droite) ; 0 d'origine. Il n'entre
   * jamais dans `steerTorque`, qui reste le couple physique.
   */
  get centerTorque(): number {
    return centeringTorque(this.steerInput * (this.spec.steering.lockDeg / 2) * (Math.PI / 180), this.assists.autoCenter);
  }

  /**
   * Volant qui n'est pas tenu par un vrai volant : une masse en rotation, soumise au couple de
   * la direction et, si `target` n'est pas null, aux mains du pilote. Le seul ressort possible
   * est le centrage artificiel demandé dans les réglages (0 d'origine).
   */
  private turnColumn(dt: number, target: number | null, half: number): void {
    const st = this.spec.steering;
    let t = this.handTorque + this.centerTorque;
    if (target !== null) t += clamp((target - this.steerInput) * half * 45 - this.steerVel * 2.2, -16, 16);
    let v = this.steerVel + (t / st.inertia) * dt;
    // Frottement sec : peut arrêter le volant, jamais le faire repartir.
    const dry = (st.friction / st.inertia) * dt;
    v = Math.abs(v) <= dry ? 0 : v - Math.sign(v) * dry;
    this.steerInput += (v * dt) / half;
    if (Math.abs(this.steerInput) >= 1) {
      this.steerInput = Math.sign(this.steerInput);
      v = 0;
    }
    this.steerVel = v;
  }

  // Vecteurs de travail réutilisés à chaque pas.
  private readonly fwd_ = new V3();
  private readonly up_ = new V3();
  private readonly force = new V3();
  private readonly torque = new V3();
  private readonly rel = new V3();
  private readonly tmpA = new V3();
  private readonly tmpB = new V3();
  private readonly arb = [0, 0, 0, 0];
  private readonly lockT = [0, 0, 0, 0];
  private readonly contacts: Contact[] = [0, 1, 2, 3].map(() => ({
    point: new V3(),
    n: new V3(),
    f: new V3(),
    r: new V3(),
    hit: { y: 0, nx: 0, ny: 1, nz: 0, surface: Surface.Asphalt },
  }));

  private addForce(f: V3, at: V3): void {
    const rx = at.x - this.pos.x, ry = at.y - this.pos.y, rz = at.z - this.pos.z;
    this.force.addScaled(f, 1);
    this.torque.x += ry * f.z - rz * f.y;
    this.torque.y += rz * f.x - rx * f.z;
    this.torque.z += rx * f.y - ry * f.x;
  }

  /** Vitesse d'un point de la caisse, donné par rapport au centre de gravité. */
  private velAt(r: V3, out: V3): V3 {
    out.crossOf(this.angVel, r);
    return out.addScaled(this.vel, 1);
  }

  private worldInto(x: number, y: number, z: number, out: V3): V3 {
    out.set(x - this.com.x, y - this.com.y, z - this.com.z);
    this.rot.rotate(out, out);
    return out.addScaled(this.pos, 1);
  }

  private step(dt: number, input: DriverInput): void {
    this.time += dt;
    const spec = this.spec;
    const fwd = this.rot.rotate(this.fwd_.set(1, 0, 0), this.fwd_);
    const up = this.rot.rotate(this.up_.set(0, 1, 0), this.up_);
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    if (this.others.length) {
      this.force.addScaled(this.pendingF, 1);
      this.torque.addScaled(this.pendingT, 1);
      this.pendingF.set(0, 0, 0);
      this.pendingT.set(0, 0, 0);
    }
    const speedX = this.vel.dot(fwd);

    if (input.starter) this.engine.start();
    this.gearbox(input, dt);

    // --- Direction ---------------------------------------------------------------------
    const st = spec.steering;
    const steerAngle = -clamp(this.steerInput, -1, 1) * st.maxAngle;
    const tanA = Math.tan(steerAngle);
    const L = spec.wheelbase, Wt = spec.track;
    const steerRatio = ((st.lockDeg / 2) * (Math.PI / 180)) / st.maxAngle;

    // --- Suspensions et pneus : le moyeu est une masse entre le ressort et le pneu -----------
    const R = spec.tyre.radius;
    const s = spec.suspension;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const c = this.contacts[i];
      // Épure d'Ackermann : la roue intérieure braque plus.
      let a = 0;
      if (w.front && Math.abs(tanA) > 1e-5) {
        // Rayon de virage (+ = à gauche, centre côté z < 0) vu depuis la roue.
        const ack = Math.atan(L / (L / tanA + (w.left ? -Wt / 2 : Wt / 2)));
        a = steerAngle + (ack - steerAngle) * st.ackermann;
      }
      w.steer = a + w.toe;
      const mount = this.worldInto(w.hx, w.hy, w.hz, c.point);
      const g = this.ground.sample(mount.x, mount.z, mount.y + 0.6, c.hit);
      c.n.set(g.nx, g.ny, g.nz);
      const denom = up.dot(c.n);
      const relief = this.ground.relief;
      // Sol meuble : le pneu s'y enfonce (la voiture roule plus bas) et le sol se tasse sous lui.
      const ground = SURFACES[g.surface];
      let bump = -(ground.sink ?? 0);
      if (relief) {
        bump += relief(mount.x, mount.z, g.surface);
        // Pente locale de la bosse sous le pneu : elle incline la force du sol, ce qui tire
        // un peu la roue de côté. C'est ainsi que la route « remonte » dans la direction.
        const e = 0.14;
        const b0 = bump + (ground.sink ?? 0);
        c.n.x -= clamp((relief(mount.x + e, mount.z, g.surface) - b0) / e, -0.15, 0.15);
        c.n.z -= clamp((relief(mount.x, mount.z + e, g.surface) - b0) / e, -0.15, 0.15);
        const nl = c.n.length();
        c.n.set(c.n.x / nl, c.n.y / nl, c.n.z / nl);
      }
      // Distance le long de −up entre l'attache et le plan du sol.
      const dist = denom > 0.25 ? ((mount.y - g.y - bump) * g.ny) / denom : 1e3;
      const mountVel = this.velAt(this.rel.subOf(mount, this.pos), this.tmpA).dot(up);
      w.compressionVel = w.hubVel - mountVel;
      w.compression += w.compressionVel * dt;
      // Écrasement du pneu et force du sol sur le moyeu.
      const squash = R + s.travel - w.compression - dist;
      let ft = 0;
      if (squash > 0) {
        w.contact = true;
        w.surface = g.surface;
        // Pincement de la jante au-delà de 6 cm d'écrasement.
        // Sol mou (boue, sable, neige) : sa raideur s'ajoute en série à celle du pneu.
        const k = s.tyreK * (ground.stiffness ?? 1);
        ft = Math.max(0, squash * k + Math.max(0, squash - 0.06) * 2.5e6 - w.hubVel * s.tyreC);
      } else w.contact = false;
      w.load = ft;
      mount.addScaled(up, -Math.min(dist, s.travel - w.compression + R));
    }

    // Barres antiroulis : écart de compression gauche/droite par essieu.
    const arbF = (this.wheels[0].compression - this.wheels[1].compression) * s.arbFront;
    const arbR = (this.wheels[2].compression - this.wheels[3].compression) * s.arbRear;
    this.arb[0] = arbF;
    this.arb[1] = -arbF;
    this.arb[2] = arbR;
    this.arb[3] = -arbR;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const c = w.compression;
      const dmp = this.damp[i];
      let fs = this.springK[i] * c + (w.compressionVel > 0 ? dmp.bump : dmp.rebound) * w.compressionVel + this.arb[i];
      // Butées de compression et de détente.
      if (c > s.travel) fs += (c - s.travel) * 400000 + Math.max(0, w.compressionVel) * 8000;
      if (c < 0) fs += c * 120000 + Math.min(0, w.compressionVel) * 2500;
      this.addForce(this.tmpA.set(up.x * fs, up.y * fs, up.z * fs), this.contacts[i].point);
      w.hubVel += ((w.load - fs) / s.unsprung - G * up.y) * dt;
    }

    // --- Transmission -----------------------------------------------------------------------
    const driven = this.drivenShares();
    const ratio = this.ratio();
    const gb = spec.gearbox;
    let gbOmega = 0;
    for (let i = 0; i < 4; i++) gbOmega += driven[i] * this.wheels[i].omega;
    gbOmega *= ratio;

    // Antipatinage : coupe les gaz quand une roue motrice patine.
    let thr = input.throttle;
    if (this.assists.gearbox === 'auto' && this.gear < 0) thr = input.brake;
    if (this.assists.tcs) {
      let spin = 0;
      for (let i = 0; i < 4; i++) if (driven[i] > 0 && this.wheels[i].contact) spin = Math.max(spin, this.wheels[i].kappa);
      if (spin > 0.12) thr *= clamp(1 - (spin - 0.12) * 8, 0.15, 1);
    }
    if (this.shiftTimer > 0 && this.assists.gearbox !== 'manual') thr = 0;
    this.throttleOut = thr;
    const engT = this.engine.produce(thr, dt) * (1 - this.engineDamage * 0.6);

    // Embrayage : pédale du joueur, plus l'embrayage automatique.
    let engage = clutchEngagement(input.clutch);
    const auto = this.assists.autoClutch || this.assists.gearbox !== 'manual';
    if (auto) {
      const rpm = this.engine.rpm;
      // Démarrage : patine selon le régime pour ne pas caler.
      const launch = clamp((rpm - 950) / 900, 0, 1);
      const gbRpm = Math.abs(gbOmega) * RPM;
      let a = gbRpm > 1500 ? 1 : Math.max(launch, gbRpm > 1100 ? 0.8 : 0);
      if (this.shiftTimer > 0) a = 0;
      engage = Math.min(engage, a);
    }
    if (ratio === 0) engage = 0;
    this.clutchEngage = engage;

    const Iw = spec.tyre.inertia;
    let clutchT = 0;
    if (engage > 0 && ratio !== 0) {
      // Couple qui synchroniserait moteur et boîte en un pas, borné par la capacité de l'embrayage.
      const sumSq = driven[0] ** 2 + driven[1] ** 2 + driven[2] ** 2 + driven[3] ** 2;
      const invIg = (ratio * ratio * sumSq) / Iw;
      const invIe = 1 / spec.engine.inertia;
      let freeAcc = 0;
      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        freeAcc += driven[i] * ((-w.fx * R) / Iw);
      }
      freeAcc *= ratio;
      const dw = this.engine.omega - gbOmega + dt * (engT * invIe - freeAcc);
      const sync = dw / (dt * (invIe + invIg));
      const cap = gb.clutchCapacity * engage;
      clutchT = clamp(sync, -cap, cap);
    }
    this.clutchTorque = clutchT;
    this.engine.omega += ((engT - clutchT) / spec.engine.inertia) * dt;
    if (this.engine.omega < 0) this.engine.omega = 0;
    if (!this.engine.running && this.engine.omega < 5 && engage < 0.1) this.engine.omega = Math.max(0, this.engine.omega - dt * 50);

    const wheelDrive = clutchT * ratio * gb.efficiency;
    // Différentiels (couple de blocage entre les roues d'un essieu et entre les essieux).
    const lockT = this.lockT;
    lockT[0] = lockT[1] = lockT[2] = lockT[3] = 0;
    const o0 = this.wheels[0].omega, o1 = this.wheels[1].omega, o2 = this.wheels[2].omega, o3 = this.wheels[3].omega;
    if (driven[2] > 0) {
      const d = diffLock(spec.diffRear, o2 - o3, wheelDrive * (driven[2] + driven[3]));
      lockT[2] -= d;
      lockT[3] += d;
    }
    if (driven[0] > 0) {
      const d = diffLock(spec.diffFront, o0 - o1, wheelDrive * (driven[0] + driven[1]));
      lockT[0] -= d;
      lockT[1] += d;
      const dc = diffLock(spec.diffCenter, (o0 + o1) / 2 - (o2 + o3) / 2, wheelDrive);
      lockT[0] -= dc / 2;
      lockT[1] -= dc / 2;
      lockT[2] += dc / 2;
      lockT[3] += dc / 2;
    }

    // --- Pneus : forces au sol --------------------------------------------------------------
    const part = this.now;
    clearForces(part);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const c = this.contacts[i];
      const tyre = w.front ? this.tyre : this.tyreRear;
      const tp = tyre.p;
      const sf = SURFACES[w.surface];
      // Axe de la roue (braquage + = vers la gauche, c.-à-d. vers −z), couché sur le sol.
      const f = this.rot.rotate(c.f.set(Math.cos(w.steer), 0, -Math.sin(w.steer)), c.f);
      f.addScaled(c.n, -f.dot(c.n));
      const fl = f.length() || 1;
      f.set(f.x / fl, f.y / fl, f.z / fl);
      const r = c.r.crossOf(f, c.n);
      w.driveTorque = wheelDrive * driven[i] + lockT[i];
      // Freins : pédale → pression (montée non instantanée) → répartiteur arrière → ABS → étrier.
      const pedal = this.assists.gearbox === 'auto' && this.gear < 0 ? input.throttle : input.brake;
      const br = spec.brakes;
      // Avec l'ABS, le répartiteur électronique (EBD) laisse passer toute la pression arrière et
      // l'ABS surveille chaque roue ; sans lui, c'est le limiteur mécanique qui protège l'arrière.
      const valve = !w.front && !this.assists.abs && pedal > br.rearKnee;
      const line = valve ? br.rearKnee + (pedal - br.rearKnee) * br.rearSlope : pedal;
      let p = w.pressure + (line - w.pressure) * (1 - Math.exp(-dt / br.lag));
      // ABS : il lit le glissement de chaque roue. Au-delà du pic d'adhérence, il relâche vite la
      // pression ; revenu sous le pic, il la remet plus doucement. D'où les pulsations d'un vrai ABS.
      if (this.assists.abs && w.contact && input.handbrake < 0.1 && Math.abs(speedX) > 2 && p > 0.02) {
        const n = -w.kappa / tyre.peakKappa(w.load, sf.peakScale);
        if (n > 1.5) w.absCap = Math.max(0, Math.min(w.absCap, p) - dt / 0.15);
        else if (n < 1.1) w.absCap = Math.min(1, w.absCap + dt / 0.1);
      } else w.absCap = Math.min(1, w.absCap + dt / 0.05);
      w.pressure = p;
      if (p > w.absCap) p = w.absCap;
      let tb = p * (w.front ? br.front : br.rear);
      if (!w.front) tb += input.handbrake * br.handbrake;
      w.brakeTorque = tb;
      w.kingpinTorque = 0;

      if (!w.contact) {
        w.fx = w.fy = w.mz = w.slip = w.slideSpeed = w.slipX = w.slipY = 0;
        w.kappa *= 0.99;
        w.alpha *= 0.99;
        w.twist *= 0.99;
      } else {
        const v = this.velAt(this.rel.subOf(c.point, this.pos), this.tmpA);
        const vx = v.dot(f), vy = v.dot(r);
        const absVx = Math.abs(vx);
        // Glissements relaxés (semi-implicite : stable même à l'arrêt).
        const slipVel = w.omega * R - vx;
        w.slipX = slipVel;
        w.slipY = vy;
        // Près de la limite, la longueur de relaxation raccourcit : le pneu répond plus vite.
        const relax = Tyre.relaxScale(w.slip);
        const rl = tp.relaxLong * relax, rt = tp.relaxLat * relax;
        w.kappa = clamp((w.kappa + (dt * slipVel) / rl) / (1 + (dt * absVx) / rl), -4, 4);
        w.alpha = clamp((w.alpha + (dt * vy) / rt) / (1 + (dt * absVx) / rt), -3, 3);
        const { grip, lateral } = surfaceGrip(sf, tp.loose, w.kappa, absVx);
        tyre.forces(w.load, w.kappa, w.alpha, grip, this.tmp, sf.peakScale, lateral);
        let fx = this.tmp.fx, fy = this.tmp.fy;
        // Amortissement à très basse vitesse (évite que la voiture tremble à l'arrêt).
        const low = clamp(1 - absVx / 2.5, 0, 1);
        const lim = tyre.maxForce(w.load, Math.max(grip, lateral));
        if (low > 0) {
          fx = clamp(fx + slipVel * 900 * low, -lim, lim);
          fy = clamp(fy - vy * 2500 * low, -lim, lim);
        }
        // Résistance au roulement et enfoncement (herbe, graviers, boue, sable) : une force sur la
        // caisse, au contact, opposée au déplacement. Elle n'entre pas dans l'équilibre de la roue :
        // sinon la roue libre la compenserait en accélérant, et elle disparaîtrait.
        const roll = -Math.sign(vx) * Math.min((sf.rolling + sf.drag * absVx) * w.load, absVx * 400);
        w.fx = fx;
        w.fy = fy;
        w.slip = this.tmp.slip;
        w.slideSpeed = Math.hypot(slipVel, vy) * clamp(w.slip - 0.7, 0, 1);
        const fxr = fx + roll;
        const F = this.tmpB.set(f.x * fxr + r.x * fy, f.y * fxr + r.y * fy, f.z * fxr + r.z * fy);
        this.addForce(F, c.point);
        // Part de la réaction du sol que la suspension (le long de l'axe de caisse) n'a pas prise.
        const along = c.n.dot(up);
        this.addForce(this.tmpA.set((c.n.x - up.x * along) * w.load, (c.n.y - up.y * along) * w.load, (c.n.z - up.z * along) * w.load), c.point);
        let mz = this.tmp.mz;
        if (w.front) {
          // Gomme tordue en braquant à l'arrêt : elle résiste, puis glisse ; en roulant, elle se
          // déroule. C'est un frottement élastique autour de l'angle ACTUEL, pas un rappel au centre.
          const spinRate = (-this.steerVel / steerRatio) + this.angVel.dot(up);
          const maxTwist = 0.05;
          w.twist = clamp((w.twist + spinRate * dt) / (1 + (absVx * dt) / 0.12), -maxTwist, maxTwist);
          const rubber = -(w.twist / maxTwist) * lim * 0.045;
          this.kingpin(w, f, r, c.n, mz, rubber);
          mz += rubber;
        }
        w.mz = mz;
      }

      // Rotation de la roue : moteur, sol, frein (le frein bloque la roue sans la faire repartir).
      const tyreT = w.contact ? -w.fx * R : 0;
      let om = w.omega + ((w.driveTorque + tyreT) / tp.inertia) * dt;
      const brakeDw = ((tb + 2) / tp.inertia) * dt;
      if (Math.abs(om) <= brakeDw) om = 0;
      else om -= Math.sign(om) * brakeDw;
      w.omega = om;
      w.angle += w.omega * dt;
    }
    // --- Aérodynamique ---------------------------------------------------------------------------
    const v2 = this.vel.dot(this.vel);
    if (v2 > 0.01) {
      this.force.addScaled(this.vel, -0.5 * AIR * spec.aero.cdA * Math.sqrt(v2));
      const q = 0.5 * AIR * v2;
      const lf = -q * spec.aero.liftFront, lr = -q * spec.aero.liftRear;
      this.addForce(this.tmpA.set(up.x * lf, up.y * lf, up.z * lf), this.worldInto(spec.wheels[0].x, 0.5, 0, this.rel));
      this.addForce(this.tmpA.set(up.x * lr, up.y * lr, up.z * lr), this.worldInto(spec.wheels[2].x, 0.5, 0, this.rel));
    }

    // --- Carrosserie : contacts et déformation -----------------------------------------------
    this.crash();

    // --- Couple au volant -------------------------------------------------------------------------
    // Pivots → crémaillère → direction assistée → colonne. Uniquement des forces de la simulation.
    const assist = (st.assistLow + (st.assistHigh - st.assistLow) * clamp(Math.abs(speedX) / 50, 0, 1)) * (0.5 + this.assists.steerAssist);
    part.impact = clamp(this.hitTorque[0], -TIE_ROD_MAX, TIE_ROD_MAX) + clamp(this.hitTorque[1], -TIE_ROD_MAX, TIE_ROD_MAX);
    const toHand = -1 / steerRatio / assist;
    part.align *= toHand;
    part.trail *= toHand;
    part.load *= toHand;
    part.drive *= toHand;
    part.twist *= toHand;
    part.impact *= toHand;
    part.column = -this.steerVel * st.damping;
    this.handTorque = part.align + part.trail + part.load + part.drive + part.twist + part.impact + part.column;

    // --- Intégration du corps rigide ------------------------------------------------------------
    // À la verticale, seule la masse suspendue bouge : les roues ont leur propre mouvement.
    const F = this.force;
    const sprung = spec.mass - 4 * s.unsprung;
    const extra = F.dot(up) * (1 / sprung - 1 / spec.mass);
    this.vel.addScaled(F, dt / spec.mass).addScaled(up, extra * dt);
    this.vel.y -= G * dt;
    // Vitesse angulaire dans le repère de la voiture, équations d'Euler.
    const wl = this.rot.unrotate(this.angVel, this.tmpA);
    const tl = this.rot.unrotate(this.torque, this.tmpB);
    const [Ix, Iy, Iz] = this.I;
    const ax = (tl.x - (Iz - Iy) * wl.y * wl.z) * this.invI[0];
    const ay = (tl.y - (Ix - Iz) * wl.z * wl.x) * this.invI[1];
    const az = (tl.z - (Iy - Ix) * wl.x * wl.y) * this.invI[2];
    wl.x += ax * dt;
    wl.y += ay * dt;
    wl.z += az * dt;
    this.rot.rotate(wl, this.angVel);
    this.pos.addScaled(this.vel, dt);
    this.rot.integrate(this.angVel, dt);
  }

  private readonly arm = new V3();
  /**
   * Couple d'une roue avant autour de son pivot (N·m, + = vers la gauche) : moment de TOUTES les
   * forces du sol (latérale, longitudinale, charge verticale) appliquées au point de contact, qui
   * est décalé du pivot par la chasse et le déport, plus les couples propres du pneu. Chaque
   * origine est ajoutée à sa part de `now`.
   * @param f axe de roulement, @param r axe latéral, @param n normale du sol (monde)
   */
  private kingpin(w: WheelState, f: V3, r: V3, n: V3, align: number, rubber: number): void {
    const st = this.spec.steering;
    const side = w.left ? -1 : 1;
    // Pivot incliné vers l'arrière (chasse) et vers l'intérieur, normalisé.
    let ax = -Math.sin(st.caster), ay = 1, az = -side * Math.sin(st.kingpin);
    const l = Math.hypot(ax, ay, az);
    ax /= l;
    ay /= l;
    az /= l;
    // Point de contact autour du pivot, tourné avec la roue (formule de Rodrigues).
    const x0 = -st.casterTrail, z0 = side * st.scrub;
    const co = Math.cos(w.steer), si = Math.sin(w.steer);
    const d = (ax * x0 + az * z0) * (1 - co);
    const x = x0 * co + ay * z0 * si + ax * d;
    const y = (az * x0 - ax * z0) * si + ay * d;
    const z = z0 * co - ay * x0 * si + az * d;
    // Bras de levier (axe × point) : le moment d'une force est son produit scalaire avec lui.
    const arm = this.rot.rotate(this.arm.set(ay * z - az * y, az * x - ax * z, ax * y - ay * x), this.arm);
    const drive = arm.dot(f) * w.fx, trail = arm.dot(r) * w.fy, load = arm.dot(n) * w.load;
    const part = this.now;
    part.drive += drive;
    part.trail += trail;
    part.load += load;
    part.align += align * ay;
    part.twist += rubber * ay;
    w.kingpinTorque = drive + trail + load + (align + rubber) * ay;
  }

  /**
   * Choc près d'une roue avant : le pneu et la jante prennent une part de la force, qui fait
   * tourner la roue autour de son pivot et remonte par la biellette. La force sur la voiture ne
   * change pas : on suit seulement le chemin qu'elle prend.
   * @param f force de contact (monde), appliquée au point (lx, ly, lz) du modèle
   */
  private hitWheel(f: V3, lx: number, ly: number, lz: number): void {
    const R = this.spec.tyre.radius;
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      const x = lx - w.hx, z = lz - w.hz;
      // Hors de portée de la roue (devant, derrière, au-dessus du pneu ou à l'intérieur).
      const near = 1 - (Math.abs(x) - R) / 0.45;
      if (near <= 0 || ly > 2.6 * R || (w.left ? z > 0.25 : z < -0.25)) continue;
      const F = this.rot.unrotate(f, this.arm);
      // Le contact se fait sur le pneu : le bras de levier ne dépasse pas son rayon.
      const bx = clamp(x, -R, R), bz = clamp(z, -0.15, 0.15);
      this.hitTorque[i] += (bz * F.x - bx * F.z) * WHEEL_SHARE * Math.min(1, near);
    }
  }

  private readonly shares = [0, 0, 0, 0];
  /** Part du couple de la boîte reçue par chaque roue (FL, FR, RL, RR). */
  drivenShares(): number[] {
    const f = this.assists.drive === 'RWD' ? 0 : this.spec.frontSplit;
    const o = this.shares;
    o[0] = o[1] = f / 2;
    o[2] = o[3] = (1 - f) / 2;
    return o;
  }

  // ---------------------------------------------------------------------------------------------
  private gearbox(input: DriverInput, dt: number): void {
    const gb = this.spec.gearbox;
    const top = gb.gears.length;
    const mode = this.assists.gearbox;
    this.grinding = false;
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      // Au milieu du passage, le nouveau rapport s'engage.
      if (this.shiftTimer <= gb.shiftTime / 2 && this.gear !== this.targetGear) this.gear = this.targetGear;
      if (this.shiftTimer < 0) this.shiftTimer = 0;
    }
    const up = input.shiftUp && !this.prevShiftUp;
    const down = input.shiftDown && !this.prevShiftDown;
    const shift = (g: number) => {
      g = clamp(g, -1, top);
      if (g === this.targetGear) return;
      this.targetGear = g;
      this.shiftTimer = gb.shiftTime;
    };
    const speed = this.speed;
    if (mode === 'manual' && input.hGear !== null) {
      // Levier en H : le rapport tenu, à condition de débrayer (ou embrayage auto).
      const want = input.hGear;
      if (want !== this.gear) {
        const free = want === 0 || clutchEngagement(input.clutch) < 0.25 || this.assists.autoClutch;
        // Marche arrière en roulant vers l'avant : ça craque.
        const crash = (want < 0 && speed > 2) || (want > 0 && speed < -2);
        if (free && !crash) {
          this.gear = this.targetGear = want;
        } else {
          this.grinding = want !== 0;
          this.gear = this.targetGear = 0;
        }
      }
      return;
    }
    if (mode === 'sequential' || mode === 'manual') {
      if (up && this.shiftTimer <= 0) shift(this.targetGear + 1);
      if (down && this.shiftTimer <= 0) shift(this.targetGear - 1);
      return;
    }
    // Automatique.
    if (up && this.shiftTimer <= 0) shift(Math.max(1, this.targetGear + 1));
    if (down && this.shiftTimer <= 0) shift(Math.max(1, this.targetGear - 1));
    const stopped = Math.abs(speed) < 1;
    if (this.gear <= 0 && this.shiftTimer <= 0) {
      if (input.throttle > 0.05 && (this.gear === 0 || stopped)) shift(1);
    }
    // Marche arrière : rester sur le frein à l'arrêt.
    if (stopped && input.brake > 0.3 && input.throttle < 0.05) {
      this.reverseTimer += dt;
      if (this.reverseTimer > 0.5 && this.gear >= 0) shift(-1);
    } else this.reverseTimer = 0;
    if (this.gear < 0 && stopped && input.throttle > 0.05 && input.brake < 0.05) shift(1);
    this.shiftCooldown -= dt;
    if (this.gear >= 1 && this.shiftTimer <= 0 && this.shiftCooldown <= 0) {
      const rpm = Math.abs(this.wheelsOmega() * this.ratio()) * RPM;
      const e = this.spec.engine;
      // Passe le rapport supérieur près du rupteur à fond, plus tôt en conduite tranquille.
      const upRpm = e.redline - 250 - (1 - input.throttle) * 3000;
      const downRpm = 1400 + input.throttle * 2000 + input.brake * 1800;
      if (rpm > upRpm && this.gear < top) {
        shift(this.gear + 1);
        this.shiftCooldown = 0.6;
      } else if (this.gear > 1) {
        const lower = Math.abs(this.wheelsOmega() * this.ratio(this.gear - 1)) * RPM;
        // Hystérésis : le rapport inférieur ne doit pas renvoyer aussitôt au-dessus du seuil de montée.
        if (rpm < downRpm && lower < Math.min(e.redline - 600, upRpm - 500)) {
          shift(this.gear - 1);
          // Au freinage, les rétrogradages s'enchaînent plus vite.
          this.shiftCooldown = input.brake > 0.3 ? 0.3 : 0.6;
        }
      }
    }
  }

  private wheelsOmega(): number {
    const d = this.drivenShares();
    return this.wheels.reduce((a, w, i) => a + w.omega * d[i], 0);
  }

  // ---------------------------------------------------------------------------------------------
  private readonly nodeHit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0, surface: Surface.Asphalt };
  private readonly nodeP = new V3();

  private crash(): void {
    const K = 1.6e6, C = 3e4, MU = 0.45, RADIUS = 0.05;
    this.scrape = 0;
    this.hitTorque[0] = this.hitTorque[1] = 0;
    const g0 = this.ground;
    // Rejet rapide : voiture d'aplomb, loin des murs et sans suspension écrasée → rien ne touche.
    const near = this.nearCars();
    if (this.up_.y > 0.96 && !near && !g0.wallHit(this.pos.x, this.pos.y, this.pos.z, 3.4)) {
      let low = false;
      for (const w of this.wheels) if (!w.contact || w.compression > this.spec.suspension.travel * 0.55) low = true;
      if (!low) return;
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const nd = this.nodes[i];
      const lx = nd.x0 + nd.dx, ly = nd.y0 + nd.dy, lz = nd.z0 + nd.dz;
      const p = this.worldInto(lx, ly, lz, this.nodeP);
      // Sol.
      const g = g0.sample(p.x, p.z, p.y + 1, this.nodeHit);
      const gd = (g.y - (p.y - RADIUS)) * g.ny;
      let depth = 0, n: V3 | null = null;
      if (gd > 0) {
        depth = gd;
        n = new V3(g.nx, g.ny, g.nz);
      }
      const wh = g0.wallHit(p.x, p.y, p.z, RADIUS);
      if (wh && wh.depth > depth) {
        depth = wh.depth;
        n = new V3(wh.nx, 0, wh.nz);
      }
      // Autres voitures : le nœud entré dans la boîte d'une caisse en est repoussé.
      let hit: Vehicle | null = null;
      if (near)
        for (const o of this.others) {
          const ch = o.hullHit(p);
          if (ch && ch.depth > depth) {
            depth = ch.depth;
            n = ch.n;
            hit = o;
          }
        }
      if (!n) continue;
      const rel = p.sub(this.pos);
      const v = this.velAt(rel, new V3());
      if (hit) v.subOf(v, hit.velAt(p.sub(hit.pos), new V3()));
      const vn = v.dot(n);
      // Contact peu élastique : en se décollant, la tôle rend peu d'énergie (restitution ~0,15).
      // Entre deux voitures, le contact est plus souple : deux tôles qui plient, pas un mur.
      const k = hit ? K * 0.3 : K;
      let fn = k * depth * (vn > 0 ? 0.12 : 1) - C * Math.min(vn, 0) * Math.min(1, depth * 40);
      if (fn <= 0) continue;
      const hard = fn;
      // La tôle plie quand la force dépasse sa limite élastique.
      if (fn > nd.yield) {
        const ln = this.rot.unrotate(n);
        const bent = bend(this.nodes, i, ln.x, ln.y, ln.z, (fn - nd.yield) / K);
        if (bent > 0) {
          fn = nd.yield;
          this.deformDirty = true;
          if (bent > 0.002) this.impacts.push({ power: clamp(Math.abs(vn) / 12, 0, 1), x: lx, y: ly, z: lz });
        }
      }
      // Frottement de la tôle (glisse).
      const vt = v.sub(n.scale(vn));
      const vtl = vt.length();
      const ft = vtl > 1e-3 ? vt.scale((-MU * fn * Math.min(1, vtl / 0.5)) / vtl) : new V3();
      const push = n.scale(fn).add(ft);
      this.addForce(push, p);
      // La même force, opposée, à l'autre voiture ; sa tôle plie aussi si le choc dépasse sa limite.
      if (hit) hit.receive(push, p, n, hard, Math.abs(vn));
      this.hitWheel(push, lx, ly, lz);
      this.scrape += fn * Math.min(1, vtl / 3);
    }
    if (this.deformDirty) this.updateMechanicalDamage();
  }

  /** Une autre voiture est assez près pour que les caisses se touchent. */
  private nearCars(): boolean {
    for (const o of this.others) {
      const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z, dy = o.pos.y - this.pos.y;
      if (dx * dx + dz * dz < 49 && Math.abs(dy) < 3) return true;
    }
    return false;
  }

  /**
   * Point du monde entré dans la boîte de la caisse : profondeur et normale sortante (monde),
   * par la face la plus proche ; null s'il est dehors.
   */
  hullHit(p: V3): { depth: number; n: V3 } | null {
    const q = this.rot.unrotate(p.sub(this.pos));
    const h = this.hull, x = q.x + this.com.x, y = q.y + this.com.y, z = q.z + this.com.z;
    if (x < h.x0 || x > h.x1 || y < h.y0 - 0.05 || y > h.y1 + 0.05 || z < h.z0 || z > h.z1) return null;
    const faces: [number, number, number, number][] = [
      [h.x1 - x, 1, 0, 0],
      [x - h.x0, -1, 0, 0],
      [h.z1 - z, 0, 0, 1],
      [z - h.z0, 0, 0, -1],
    ];
    let best = faces[0];
    for (const f of faces) if (f[0] < best[0]) best = f;
    const n = this.rot.rotate(new V3(best[1], best[2], best[3]));
    n.y = 0;
    const l = n.length() || 1;
    return { depth: best[0], n: n.scale(1 / l) };
  }

  /**
   * Force reçue d'une autre voiture au point `at` (monde) : appliquée au pas suivant. `n` est
   * la normale qui repousse l'autre voiture (elle pousse donc celle-ci vers −n) ; au-delà de la
   * limite élastique du nœud le plus proche, la tôle plie.
   */
  receive(push: V3, at: V3, n: V3, force: number, speed: number): void {
    const rx = at.x - this.pos.x, ry = at.y - this.pos.y, rz = at.z - this.pos.z;
    const fx = -push.x, fy = -push.y, fz = -push.z;
    this.pendingF.x += fx;
    this.pendingF.y += fy;
    this.pendingF.z += fz;
    this.pendingT.x += ry * fz - rz * fy;
    this.pendingT.y += rz * fx - rx * fz;
    this.pendingT.z += rx * fy - ry * fx;
    // Nœud le plus proche du contact.
    const q = this.rot.unrotate(at.sub(this.pos));
    const lx = q.x + this.com.x, ly = q.y + this.com.y, lz = q.z + this.com.z;
    let bi = -1, bd = 0.36;
    for (let i = 0; i < this.nodes.length; i++) {
      const nd = this.nodes[i];
      const d = (nd.x0 + nd.dx - lx) ** 2 + (nd.y0 + nd.dy - ly) ** 2 + (nd.z0 + nd.dz - lz) ** 2;
      if (d < bd) (bd = d), (bi = i);
    }
    if (bi < 0 || force <= this.nodes[bi].yield) return;
    // Vers l'intérieur de cette caisse : l'autre voiture pousse selon −n.
    const ln = this.rot.unrotate(n.scale(-1));
    const bent = bend(this.nodes, bi, ln.x, ln.y, ln.z, (force - this.nodes[bi].yield) / 1.6e6);
    if (bent > 0) {
      this.deformDirty = true;
      this.updateMechanicalDamage();
      if (bent > 0.002) this.impacts.push({ power: clamp(speed / 12, 0, 1), x: lx, y: ly, z: lz });
    }
  }

  private updateMechanicalDamage(): void {
    // Avant enfoncé : radiateur et moteur touchés.
    this.engineDamage = clamp((zoneDamage(this.nodes, 'front') - 0.12) / 0.35, 0, 0.85);
    // Roues : un choc près d'une roue tord la suspension (pincement).
    for (const w of this.wheels) {
      let push = 0;
      for (const n of this.nodes) {
        if (Math.abs(n.x0 - w.hx) > 0.75 || Math.sign(n.z0) !== Math.sign(w.hz) || n.y0 > 1) continue;
        // Enfoncement vers l'intérieur (z) et vers l'arrière/avant (x).
        push = Math.max(push, Math.abs(n.dz) + Math.abs(n.dx) * 0.5);
      }
      const bentToe = clamp((push - 0.06) * 0.35, 0, 0.12);
      w.toe = (w.left ? 1 : -1) * bentToe * (w.front ? 1 : 0.6);
    }
  }
}

/**
 * Adhérence d'une surface pour un pneu, en long (accélération, freinage) et en travers (virage).
 * Tout vient des propriétés de la surface : une surface ajoutée au registre n'a rien à coder ici.
 * @param loose avantage des pneus terre (TyreParams.loose)
 * @param kappa glissement longitudinal (< 0 = freinage)
 * @param v vitesse de roulement (m/s)
 */
export function surfaceGrip(sf: SurfaceInfo, loose: number | undefined, kappa: number, v: number): { grip: number; lateral: number } {
  let g = sf.grip, l = sf.lateral ?? sf.grip;
  // Pneus terre : ils mordent dans les sols meubles (jamais plus que sur l'asphalte).
  const lo = sf.loose ?? 0;
  if (loose && lo > 0) {
    const k = 1 + (loose - 1) * lo;
    g = Math.min(0.95, g * k);
    l = Math.min(0.95, l * k);
  }
  // Roue qui freine : un sol meuble forme un bourrelet devant le pneu.
  if (kappa < 0 && sf.brake !== undefined) g *= 1 + (sf.brake - 1) * Math.min(1, -kappa / 0.15);
  // Film d'eau : l'adhérence baisse avec le carré de la vitesse (aquaplanage progressif).
  if (sf.water) {
    const wf = Math.max(0.3, 1 - sf.water * (v / 50) ** 2);
    g *= wf;
    l *= wf;
  }
  return { grip: g, lateral: l };
}
