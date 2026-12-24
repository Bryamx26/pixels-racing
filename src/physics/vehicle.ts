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
import { SURFACES, Surface, type Ground } from './ground';
import { bend, sedanCrashNodes, zoneDamage, type CrashNode } from './softbody';
import type { CarSpec } from './tempete';
import { Tyre, type TyreForces } from './tyre';

export const PHYS_DT = 1 / 1000;
const G = 9.81;
const AIR = 1.225;

export type GearboxMode = 'auto' | 'sequential' | 'manual';

export interface DriverInput {
  /** Direction −1..1 (+ = droite), en fraction de la rotation du volant de la voiture. */
  steer: number;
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
}

export const DEFAULT_ASSISTS: Assists = { gearbox: 'auto', autoClutch: true, abs: true, tcs: false, drive: 'AWD' };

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
  surface: Surface;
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
  /** Couple moteur reçu, couple de frein (N·m). */
  driveTorque: number;
  brakeTorque: number;
  /** Pincement dû aux chocs (rad). */
  toe: number;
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
  /** Dernier volant d'entrée, pour le HUD. */
  steerInput = 0;
  /** Dégâts mécaniques : 0 = neuf. */
  engineDamage = 0;
  /** La déformation a changé depuis la dernière lecture (le rendu doit déformer le maillage). */
  deformDirty = false;
  impacts: ImpactEvent[] = [];
  /** Force de frottement de la caisse au sol ou aux murs (pour le son), N. */
  scrape = 0;
  /** Couple de direction (N·m, + = tire le volant vers la gauche). */
  steerTorque = 0;
  time = 0;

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
    this.engine = new Engine(spec.engine);
    this.nodes = sedanCrashNodes();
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
      const corner = (spec.mass * (w.front ? frontShare : 1 - frontShare)) / 2;
      const freq = w.front ? s.freqFront : s.freqRear;
      // Raideur à la roue réglée par la fréquence propre, puis hauteur pour l'écrasement statique.
      const k = corner * (2 * Math.PI * freq) ** 2;
      this.springK.push(k);
      const crit = 2 * Math.sqrt(k * corner);
      this.damp.push({ bump: crit * s.dampBump, rebound: crit * s.dampRebound });
      const static_ = (corner * G) / k;
      return {
        hx: w.x,
        hy: R + s.travel - static_,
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
        driveTorque: 0,
        brakeTorque: 0,
        toe: 0,
      };
    });
  }

  /** Place la voiture (roues au sol) en (x, z), cap `heading` (rad, 0 = +x, + = vers −z). */
  reset(x: number, z: number, heading: number): void {
    const g = this.ground.sample(x, z);
    this.rot = Quat.axisAngle(new V3(0, 1, 0), heading);
    this.pos = new V3(x, g.y, z).add(this.rot.rotate(this.com)).add(new V3(0, 0.05, 0));
    this.vel = new V3();
    this.angVel = new V3();
    for (const w of this.wheels) {
      w.omega = w.kappa = w.alpha = 0;
    }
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
    return this.pos.sub(this.rot.rotate(this.com));
  }

  private pointVel(r: V3): V3 {
    return this.vel.add(this.angVel.cross(r));
  }

  /** Rapport total (boîte × pont) du rapport en cours, signé. */
  ratio(gear = this.gear): number {
    const gb = this.spec.gearbox;
    if (gear === 0) return 0;
    return (gear < 0 ? -gb.reverse : gb.gears[gear - 1]) * gb.final;
  }

  /** Avance la simulation de `dt` secondes (en pas de 1 ms). */
  update(dt: number, input: DriverInput): void {
    this.impacts = [];
    const n = Math.max(1, Math.round(dt / PHYS_DT));
    for (let i = 0; i < n; i++) this.step(PHYS_DT, input);
    this.prevShiftUp = input.shiftUp;
    this.prevShiftDown = input.shiftDown;
  }

  private step(dt: number, input: DriverInput): void {
    this.time += dt;
    const spec = this.spec;
    const fwd = this.forward;
    const up = this.up;
    const force = new V3();
    const torque = new V3();
    const addForce = (f: V3, at: V3) => {
      force.addScaled(f, 1);
      torque.addScaled(at.sub(this.pos).cross(f), 1);
    };
    force.y -= spec.mass * G;

    if (input.starter) this.engine.start();
    this.gearbox(input, dt);

    // --- Direction ---------------------------------------------------------------------
    this.steerInput = input.steer;
    const st = spec.steering;
    const steerAngle = -clamp(input.steer, -1, 1) * st.maxAngle;
    const tanA = Math.tan(steerAngle);
    const L = spec.wheelbase, Wt = spec.track;

    // --- Suspensions et pneus -------------------------------------------------------------
    const R = spec.tyre.radius;
    const s = spec.suspension;
    const comps: number[] = [];
    const ctx: { point: V3; n: V3; f: V3; r: V3; grip: number; rolling: number; drag: number }[] = [];
    this.wheels.forEach((w, i) => {
      // Épure d'Ackermann : la roue intérieure braque plus.
      let a = 0;
      if (w.front && Math.abs(tanA) > 1e-5) {
        // Rayon de virage (+ = à gauche, centre côté z < 0) vu depuis la roue.
        const turnR = L / tanA;
        const ack = Math.atan(L / (turnR + (w.left ? -Wt / 2 : Wt / 2)));
        a = steerAngle + (ack - steerAngle) * st.ackermann;
      }
      w.steer = a + w.toe;
      const mount = this.toWorld(w.hx, w.hy, w.hz);
      const g = this.ground.sample(mount.x, mount.z, mount.y + 0.6);
      const nrm = new V3(g.nx, g.ny, g.nz);
      const denom = up.dot(nrm);
      // Distance le long de −up entre l'attache et le plan du sol.
      const dist = denom > 0.25 ? ((mount.y - g.y) * g.ny) / denom : Infinity;
      const maxLen = s.travel + R;
      const prev = w.compression;
      if (dist < maxLen) {
        w.contact = true;
        w.compression = Math.min(maxLen - dist, s.travel + 0.08);
        w.surface = g.surface;
      } else {
        w.contact = false;
        w.compression = 0;
      }
      w.compressionVel = (w.compression - prev) / dt;
      comps[i] = w.compression;
      ctx[i] = {
        point: mount.sub(up.scale(Math.min(dist, maxLen))),
        n: nrm,
        f: new V3(),
        r: new V3(),
        grip: SURFACES[g.surface].grip,
        rolling: SURFACES[g.surface].rolling,
        drag: SURFACES[g.surface].drag,
      };
    });

    // Barres antiroulis : écart de compression gauche/droite par essieu.
    const arb = [0, 0, 0, 0];
    for (const [l, r, k] of [[0, 1, s.arbFront], [2, 3, s.arbRear]] as const) {
      const d = (comps[l] - comps[r]) * k;
      arb[l] = d;
      arb[r] = -d;
    }

    // Forces de suspension (charge des pneus).
    this.wheels.forEach((w, i) => {
      if (!w.contact) {
        w.load = 0;
        return;
      }
      const c = w.compression;
      const dmp = this.damp[i];
      let fs = this.springK[i] * c + (w.compressionVel > 0 ? dmp.bump : dmp.rebound) * w.compressionVel + arb[i];
      // Butée de fin de course.
      if (c > s.travel) fs += (c - s.travel) * 400000 + Math.max(0, w.compressionVel) * 8000;
      fs = Math.max(0, fs);
      addForce(up.scale(fs), ctx[i].point);
      w.load = fs * Math.max(0, up.dot(ctx[i].n));
    });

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
      const spin = Math.max(...this.wheels.map((w, i) => (driven[i] > 0 && w.contact ? w.kappa : 0)));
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
      const sumSq = driven.reduce((a, b) => a + b * b, 0);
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
    const lockT = [0, 0, 0, 0];
    const wv = this.wheels.map((w) => w.omega);
    if (driven[2] > 0) {
      const d = diffLock(spec.diffRear, wv[2] - wv[3], wheelDrive * (driven[2] + driven[3]));
      lockT[2] -= d;
      lockT[3] += d;
    }
    if (driven[0] > 0) {
      const d = diffLock(spec.diffFront, wv[0] - wv[1], wheelDrive * (driven[0] + driven[1]));
      lockT[0] -= d;
      lockT[1] += d;
      const dc = diffLock(spec.diffCenter, (wv[0] + wv[1]) / 2 - (wv[2] + wv[3]) / 2, wheelDrive);
      lockT[0] -= dc / 2;
      lockT[1] -= dc / 2;
      lockT[2] += dc / 2;
      lockT[3] += dc / 2;
    }

    // --- Pneus : forces au sol --------------------------------------------------------------
    let alignTorque = 0;
    this.wheels.forEach((w, i) => {
      const c = ctx[i];
      const cosA = Math.cos(w.steer), sinA = Math.sin(w.steer);
      // Axe de la roue (braquage + = vers la gauche, c.-à-d. vers −z).
      const wf = this.rot.rotate(new V3(cosA, 0, -sinA));
      const f = wf.sub(c.n.scale(wf.dot(c.n))).normalize();
      const r = f.cross(c.n);
      c.f = f;
      c.r = r;
      w.driveTorque = wheelDrive * driven[i] + lockT[i];
      // Freins (répartis), frein à main sur l'arrière, ABS.
      let tb = input.brake * (w.front ? spec.brakes.front : spec.brakes.rear);
      if (this.assists.gearbox === 'auto' && this.gear < 0) tb = input.throttle * (w.front ? spec.brakes.front : spec.brakes.rear);
      if (!w.front) tb += input.handbrake * spec.brakes.handbrake;
      if (this.assists.abs && w.kappa < -0.11 && input.handbrake < 0.1 && Math.abs(this.speed) > 2) tb *= 0.35;
      w.brakeTorque = tb;

      if (!w.contact) {
        w.fx = w.fy = w.mz = w.slip = w.slideSpeed = 0;
        w.kappa *= 0.9;
        w.alpha *= 0.9;
      } else {
        const rel = c.point.sub(this.pos);
        const v = this.pointVel(rel);
        const vx = v.dot(f), vy = v.dot(r);
        const absVx = Math.abs(vx);
        const tp = spec.tyre;
        // Glissements relaxés (semi-implicite : stable même à l'arrêt).
        const slipVel = w.omega * R - vx;
        w.kappa = (w.kappa + (dt * slipVel) / tp.relaxLong) / (1 + (dt * absVx) / tp.relaxLong);
        w.alpha = (w.alpha + (dt * vy) / tp.relaxLat) / (1 + (dt * absVx) / tp.relaxLat);
        w.kappa = clamp(w.kappa, -4, 4);
        w.alpha = clamp(w.alpha, -3, 3);
        this.tyre.forces(w.load, w.kappa, w.alpha, c.grip, this.tmp);
        let fx = this.tmp.fx, fy = this.tmp.fy;
        // Amortissement à très basse vitesse (évite que la voiture tremble à l'arrêt).
        const low = clamp(1 - absVx / 2.5, 0, 1);
        if (low > 0) {
          const lim = this.tyre.maxForce(w.load, c.grip);
          fx = clamp(fx + slipVel * 900 * low, -lim, lim);
          fy = clamp(fy - vy * 2500 * low, -lim, lim);
        }
        // Résistance au roulement et enfoncement (herbe, graviers).
        const roll = (c.rolling + c.drag * absVx) * w.load;
        fx -= Math.sign(vx) * Math.min(roll, absVx * 400);
        w.fx = fx;
        w.fy = fy;
        w.mz = this.tmp.mz;
        w.slip = this.tmp.slip;
        w.slideSpeed = Math.hypot(slipVel, vy) * clamp(w.slip - 0.7, 0, 1);
        addForce(f.scale(fx).add(r.scale(fy)), c.point);
        if (w.front) alignTorque += w.mz + w.fy * spec.steering.casterTrail;
      }

      // Rotation de la roue : moteur, sol, frein (le frein bloque la roue sans la faire repartir).
      const tyreT = w.contact ? -w.fx * R : 0;
      let om = w.omega + ((w.driveTorque + tyreT) / Iw) * dt;
      const brakeDw = ((tb + 2) / Iw) * dt;
      if (Math.abs(om) <= brakeDw) om = 0;
      else om -= Math.sign(om) * brakeDw;
      w.omega = om;
      w.angle += w.omega * dt;
    });
    this.steerTorque = alignTorque;

    // --- Aérodynamique ---------------------------------------------------------------------------
    const v2 = this.vel.dot(this.vel);
    if (v2 > 0.01) {
      const sp = Math.sqrt(v2);
      addForce(this.vel.scale(-0.5 * AIR * spec.aero.cdA * sp), this.pos);
      const q = 0.5 * AIR * v2;
      addForce(up.scale(-q * spec.aero.liftFront), this.toWorld(spec.wheels[0].x, 0.5, 0));
      addForce(up.scale(-q * spec.aero.liftRear), this.toWorld(spec.wheels[2].x, 0.5, 0));
    }

    // --- Carrosserie : contacts et déformation -----------------------------------------------
    this.crash(addForce, fwd);

    // --- Intégration du corps rigide ------------------------------------------------------------
    this.vel.addScaled(force, dt / spec.mass);
    // Vitesse angulaire dans le repère de la voiture, équations d'Euler.
    const wl = this.rot.unrotate(this.angVel);
    const tl = this.rot.unrotate(torque);
    const [Ix, Iy, Iz] = this.I;
    const gyro = new V3(Ix * wl.x, Iy * wl.y, Iz * wl.z);
    const wxI = wl.cross(gyro);
    wl.x += (tl.x - wxI.x) * this.invI[0] * dt;
    wl.y += (tl.y - wxI.y) * this.invI[1] * dt;
    wl.z += (tl.z - wxI.z) * this.invI[2] * dt;
    this.angVel = this.rot.rotate(wl);
    this.pos.addScaled(this.vel, dt);
    this.rot.integrate(this.angVel, dt);
  }

  /** Part du couple de la boîte reçue par chaque roue (FL, FR, RL, RR). */
  drivenShares(): number[] {
    if (this.assists.drive === 'RWD') return [0, 0, 0.5, 0.5];
    const f = this.spec.frontSplit;
    return [f / 2, f / 2, (1 - f) / 2, (1 - f) / 2];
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
  private crash(addForce: (f: V3, at: V3) => void, fwd: V3): void {
    const K = 1.6e6, C = 3e4, MU = 0.45, RADIUS = 0.05;
    this.scrape = 0;
    const g0 = this.ground;
    for (let i = 0; i < this.nodes.length; i++) {
      const nd = this.nodes[i];
      const lx = nd.x0 + nd.dx, ly = nd.y0 + nd.dy, lz = nd.z0 + nd.dz;
      const p = this.toWorld(lx, ly, lz);
      // Sol.
      const g = g0.sample(p.x, p.z, p.y + 1);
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
      if (!n) continue;
      const rel = p.sub(this.pos);
      const v = this.pointVel(rel);
      const vn = v.dot(n);
      // Contact peu élastique : en se décollant, la tôle rend peu d'énergie (restitution ~0,15).
      let fn = K * depth * (vn > 0 ? 0.12 : 1) - C * Math.min(vn, 0) * Math.min(1, depth * 40);
      if (fn <= 0) continue;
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
      addForce(n.scale(fn).add(ft), p);
      this.scrape += fn * Math.min(1, vtl / 3);
    }
    if (this.deformDirty) this.updateMechanicalDamage(fwd);
  }

  private updateMechanicalDamage(_fwd: V3): void {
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
