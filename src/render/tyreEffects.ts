/**
 * Relie la physique des roues à l'image : à chaque instant simulé, chaque pneu dit ce que son
 * travail au sol produit (surfaceFx.ts) et cette classe en fait des traces et des particules.
 * Elle lit la simulation sans jamais la modifier.
 */
import * as THREE from 'three';
import { surfaceFx, heatUp, newWork, smooth, tyreWork } from '../physics/surfaceFx';
import { Surface, type GroundHit, type SurfaceFx } from '../physics/ground';
import { V3 } from '../physics/math';
import type { Vehicle } from '../physics/vehicle';
import { Particles, Puff, type Birth } from './particles';
import type { GameScene } from './scene';
import type { GroundTextures } from './textures';
import { TyreMarks, type MarkPoint } from './tyreMarks';

/** Les effets avancent tous les 4 pas de physique (250 Hz) : 32 cm entre deux points à 290 km/h. */
const EVERY = 4;
const KIND = { rubber: 0, soil: 0.5, snow: 1 } as const;
/** Distance (m) au bout de laquelle un pneu a perdu l'essentiel de la terre collée à lui. */
const CLEAN = 14;
const SMOKE: [number, number, number] = [0.62, 0.63, 0.66];
const WATER: [number, number, number] = [0.6, 0.64, 0.68];
const RUBBER: [number, number, number] = [0.015, 0.015, 0.016];

interface WheelMemory {
  heat: number;
  mark: number;
  smear: number;
  heap: number;
  /** Matière collée au pneu (0..1), de quelle surface, et poussière du bord de route. */
  dirty: number;
  dirt: SurfaceFx | null;
  edge: number;
  /** Fractions de particules en attente. */
  due: { smoke: number; crumbs: number; dust: number; debris: number; spray: number };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class TyreEffects {
  readonly group = new THREE.Group();
  readonly marks: TyreMarks;
  readonly particles: Particles;
  /** Densité d'émission 0..1 : qualité choisie × marge du GPU. */
  density = 1;
  /** Moins de nuages, mais plus opaques, quand la densité baisse. */
  private thick = 1;
  private wheels: WheelMemory[];
  private work = newWork();
  private hit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0, surface: Surface.Asphalt };
  private p: MarkPoint = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dx: 1, dz: 0, fx: 1, fz: 0, mark: 0, smear: 0, heap: 0, color: [0, 0, 0], kind: 0 };
  private b: Birth = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size0: 0, size1: 0, alpha: 1, floor: 0, slopeX: 0, slopeZ: 0, kind: Puff.Dust, color: SMOKE };
  private v = new V3();
  /** Vitesse du contact, et de la bande de roulement par rapport au sol (m/s, monde). */
  private body = new V3();
  private tread = new V3();
  private tick = 0;
  private size = new THREE.Vector2();
  private place = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private at = new THREE.Vector3();
  private half = new THREE.Vector3();

  /**
   * @param width largeur du pneu (m)
   * @param length longueur de la voiture (m)
   * @param dusty poussière déposée au bord de la chaussée au point (x, z), 0..1
   */
  constructor(private car: Vehicle, tex: GroundTextures, private width: number, private length: number, budget: { marks: number; particles: number }, private dusty: (x: number, z: number) => number = () => 0) {
    this.marks = new TyreMarks(tex, budget.marks, width);
    this.particles = new Particles(budget.particles);
    this.group.name = 'EffetsRoues';
    this.group.add(this.marks.mesh, this.particles.mesh);
    this.wheels = car.wheels.map(() => ({ heat: 0, mark: 0, smear: 0, heap: 0, dirty: 0, dirt: null, edge: 0, due: { smoke: 0, crumbs: 0, dust: 0, debris: 0, spray: 0 } }));
    car.onStep = (dt) => {
      this.particles.time += dt;
      if (++this.tick % EVERY === 0) this.step(dt * EVERY);
    };
  }

  private step(dt: number): void {
    const car = this.car;
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], m = this.wheels[i];
      m.heat = heatUp(m.heat, w, dt);
      if (!w.contact) {
        this.marks.lift(i);
        m.mark = 0;
        continue;
      }
      const c = car.contactOf(i);
      // Vitesse du contact : translation + rotation de la caisse.
      const v = this.v.subOf(c.point, car.pos);
      this.body.crossOf(car.angVel, v).addScaled(car.vel, 1);
      const speed = Math.hypot(this.body.x, this.body.z);
      const g = car.ground.sample(c.point.x, c.point.z, c.point.y + 0.5, this.hit);
      const fx = surfaceFx(w.surface);
      const k = tyreWork(w, fx, speed, m.heat, this.work);
      this.tread.set(0, 0, 0).addScaled(c.f, -w.slipX).addScaled(c.r, w.slipY);

      // Terre ramassée hors de la route, puis semée sur l'asphalte.
      let look = fx, extra = 0;
      if (fx.mark !== 'rubber') {
        m.dirty += (Math.min(1, fx.dust + fx.debris) - m.dirty) * (1 - Math.exp((-dt * speed) / 4));
        m.dirt = fx;
      } else if (m.dirty > 0.02) {
        m.dirty *= Math.exp((-dt * speed) / CLEAN);
        extra = m.dirty;
        if (m.dirt) look = m.dirt;
      }
      // Poussière que les voitures laissent au bord de la chaussée : la route la dessine aussi.
      if (this.tick % 32 === 0) m.edge = fx.mark === 'rubber' && fx.spray === 0 ? this.dusty(c.point.x, c.point.z) : 0;
      k.dust += (m.edge * 0.8 + extra) * (22 * Math.min(1.5, speed / 28) + 26 * smooth(0.8, 9, k.slide));
      k.debris += extra * 14 * smooth(3, 20, speed);

      this.trace(i, m, k.mark, fx, look, extra, g, c.f, speed, dt);
      this.throwUp(m, fx, look, g, c.point, speed, dt);
    }
  }

  private trace(i: number, m: WheelMemory, mark: number, fx: SurfaceFx, look: SurfaceFx, extra: number, g: GroundHit, f: V3, speed: number, dt: number): void {
    const p = this.p, pt = this.car.contactOf(i).point, k = this.work;
    let kind: number = KIND[fx.mark], color = fx.track, smear = k.smear, heap = k.heap;
    // Pneu sale sur route propre : il laisse d'abord de la terre, puis de la gomme.
    if (kind === 0 && extra * 0.55 > mark) {
      mark = extra * 0.55;
      kind = KIND[look.mark];
      color = look.track;
      smear = 0.3;
      heap = 0;
    }
    // La trace se forme en quelques centièmes de seconde, elle n'apparaît pas d'un coup.
    const a = 1 - Math.exp(-dt / 0.035);
    m.mark += (mark - m.mark) * a;
    m.smear += (smear - m.smear) * a;
    m.heap += (heap - m.heap) * a;
    p.x = pt.x;
    p.y = g.y;
    p.z = pt.z;
    p.nx = g.nx;
    p.ny = g.ny;
    p.nz = g.nz;
    const l = Math.hypot(f.x, f.z) || 1;
    p.fx = f.x / l;
    p.fz = f.z / l;
    // À l'arrêt ou presque, la direction du déplacement n'a pas de sens : on prend l'axe de la roue.
    if (speed > 0.4) (p.dx = this.body.x / speed), (p.dz = this.body.z / speed);
    else (p.dx = p.fx), (p.dz = p.fz);
    p.mark = m.mark < 0.015 ? 0 : m.mark;
    p.smear = m.smear;
    p.heap = m.heap;
    p.color = color;
    p.kind = kind;
    this.marks.add(i, p);
  }

  private throwUp(m: WheelMemory, fx: SurfaceFx, look: SurfaceFx, g: GroundHit, pt: V3, speed: number, dt: number): void {
    const k = this.work, d = m.due, q = dt * this.density;
    if (k.smoke + k.crumbs + k.dust + k.debris + k.spray <= 0) return;
    const b = this.b, V = this.body, T = this.tread;
    b.floor = g.y;
    b.slopeX = -g.nx / g.ny;
    b.slopeZ = -g.nz / g.ny;
    const snow = look.mark === 'snow';
    // La vitesse étale et allonge les nuages ; la glisse les densifie.
    const fast = Math.min(1.5, speed / 30), hard = smooth(1, 10, k.slide);
    const at = (up: number) => {
      const s = (Math.random() - 0.5) * this.width;
      b.x = pt.x - this.unitZ(V, speed) * s + rnd(-0.06, 0.06);
      b.z = pt.z + this.unitX(V, speed) * s + rnd(-0.06, 0.06);
      b.y = g.y + up;
    };

    for (d.smoke += k.smoke * q; d.smoke >= 1; d.smoke--) {
      at(rnd(0.05, 0.16));
      b.vx = V.x * 0.16 + T.x * 0.12 + rnd(-0.7, 0.7);
      b.vz = V.z * 0.16 + T.z * 0.12 + rnd(-0.7, 0.7);
      b.vy = rnd(0.3, 1.1);
      b.life = rnd(1.1, 2.2) + hard * 0.7;
      b.size0 = 0.2;
      b.size1 = rnd(0.9, 1.5) + hard * 0.7;
      b.alpha = (0.1 + 0.2 * smooth(18, 110, m.heat)) * this.thick;
      b.kind = Puff.Smoke;
      b.color = SMOKE;
      this.particles.emit(b);
    }
    for (d.crumbs += k.crumbs * q; d.crumbs >= 1; d.crumbs--) {
      at(0.02);
      this.fling(0.25, 0.75, rnd(0.6, 2.2));
      b.life = rnd(1.2, 2.6);
      b.size0 = b.size1 = rnd(0.004, 0.011);
      b.alpha = 1;
      b.kind = Puff.Rubber;
      b.color = RUBBER;
      this.particles.emit(b);
    }
    for (d.dust += k.dust * q; d.dust >= 1; d.dust--) {
      at(rnd(0.04, 0.2));
      // Entraînée par la voiture, et chassée par la bande de roulement (vers l'arrière quand la
      // roue patine, vers l'avant quand elle est bloquée, sur le côté en dérive).
      const drag = rnd(0.1, 0.34), push = rnd(0.12, 0.42);
      b.vx = V.x * drag + T.x * push + rnd(-0.6, 0.6) * (1 + fast);
      b.vz = V.z * drag + T.z * push + rnd(-0.6, 0.6) * (1 + fast);
      b.vy = rnd(0.3, 0.9) + fast * rnd(0.2, 1.1) + hard * rnd(0.2, 1.4);
      b.life = snow ? rnd(1, 2) + hard * 0.8 : rnd(1.6, 3.2) + hard;
      b.size0 = snow ? 0.13 : 0.18;
      b.size1 = (snow ? rnd(0.7, 1.2) : rnd(0.9, 1.6)) + fast * 1.1 + hard * 0.7;
      b.alpha = ((snow ? 0.24 : 0.22) + 0.14 * hard) * this.thick;
      b.kind = snow ? Puff.Powder : Puff.Dust;
      b.color = look.color;
      this.particles.emit(b);
    }
    for (d.debris += k.debris * q; d.debris >= 1; d.debris--) {
      at(0.03);
      this.fling(0.35, 1, rnd(0.5, 1.6) + fast * rnd(0, 2.2) + Math.min(k.slide, 14) * rnd(0.08, 0.4));
      const big = Math.random() ** 3;
      const stone = !snow && look.dust > 0 && Math.random() < 0.45;
      b.size0 = b.size1 = snow ? 0.012 + 0.045 * big : stone ? 0.008 + 0.02 * big : 0.012 + 0.036 * big;
      // Au sol, elles restent un moment avant de s'effacer : la neige et la terre s'accumulent.
      b.life = rnd(3, 6);
      b.alpha = 1;
      b.kind = snow ? Puff.SnowLump : stone ? Puff.Stone : Puff.Clod;
      b.color = snow ? look.color : stone ? STONE : look.track;
      this.particles.emit(b);
    }
    for (d.spray += k.spray * q; d.spray >= 1; d.spray--) {
      at(rnd(0.05, 0.25));
      const drag = rnd(0.25, 0.6);
      b.vx = V.x * drag + T.x * 0.2 + rnd(-1, 1);
      b.vz = V.z * drag + T.z * 0.2 + rnd(-1, 1);
      b.vy = rnd(0.8, 1.6) + fast * rnd(0.6, 2.4);
      b.life = rnd(0.5, 1.1);
      b.size0 = 0.12;
      b.size1 = rnd(0.7, 1.2) + fast * 0.8;
      b.alpha = 0.2 * this.thick;
      b.kind = Puff.Spray;
      b.color = fx.mark === 'soil' ? look.color : WATER;
      this.particles.emit(b);
    }
  }

  /** Vitesse d'un éclat : celle de la bande de roulement, plus un peu de celle de la voiture. */
  private fling(lo: number, hi: number, up: number): void {
    const b = this.b, V = this.body, T = this.tread, k = rnd(lo, hi) * Math.min(1, 15 / (this.work.slide + 0.01));
    const spread = 0.35 + this.work.slide * 0.09;
    b.vx = T.x * k + V.x * 0.22 + rnd(-spread, spread);
    b.vz = T.z * k + V.z * 0.22 + rnd(-spread, spread);
    b.vy = up;
  }
  private unitX(v: V3, speed: number): number {
    return speed > 0.4 ? v.x / speed : 1;
  }
  private unitZ(v: V3, speed: number): number {
    return speed > 0.4 ? v.z / speed : 0;
  }

  /** Une fois par image : budget du moment, lumière, envoi à la carte graphique. */
  update(scene: GameScene): void {
    const e = scene.effects;
    this.marks.resize(e.marks);
    this.particles.resize(e.particles);
    this.density = Math.min(1, e.particles / 2000) * e.load;
    this.thick = Math.max(this.density, 0.15) ** -0.4;
    this.marks.flush();
    // Boîte de la caisse : du bas de caisse au toit, d'un pare-chocs à l'autre.
    const car = this.car, o = car.modelOrigin(), { x, y, z, w } = car.rot;
    const LOW = 0.2, HIGH = 1.42;
    this.half.set(this.length / 2, (HIGH - LOW) / 2, 0.92);
    this.q.set(x, y, z, w);
    this.at.set(0, (HIGH + LOW) / 2, 0).applyQuaternion(this.q);
    this.place.compose(this.at.set(this.at.x + o.x, this.at.y + o.y, this.at.z + o.z), this.q, ONE);
    this.particles.setCar(this.place, this.half);
    this.particles.update(scene.scene, scene.sun, scene.camera, scene.renderer.getDrawingBufferSize(this.size).y);
  }
}

const ONE = new THREE.Vector3(1, 1, 1);
const STONE: [number, number, number] = [0.27, 0.25, 0.225];
