/**
 * Un pilote IA. Il conduit la même voiture, avec la même physique que le joueur : il ne
 * touche qu'au volant, aux pédales et au frein à main (DriverInput), jamais à la voiture.
 *
 * - Trajectoire : il suit SA trajectoire de course (racingLine.ts), pas la voiture du joueur,
 *   avec un petit écart propre à son niveau (personne ne passe deux fois au même centimètre).
 * - Vitesse : profil de vitesse calculé sur l'adhérence ; il freine avant les virages,
 *   remet les gaz en sortie et apprend le circuit tronçon par tronçon (il ralentit là où il a
 *   glissé, ose un peu plus là où il passait large).
 * - Trafic : il suit à distance, choisit un côté pour dépasser (de préférence l'intérieur du
 *   virage suivant), se décale quand une voiture est à sa hauteur, freine pour éviter un choc,
 *   et défend sa place par un seul changement de ligne avant un freinage.
 * - Erreurs : freinage tardif, sortie large, levée de pied, blocage, selon son niveau.
 *
 * La décision est prise 100 fois par seconde ; entre deux décisions, les mains tournent le
 * volant à vitesse humaine. Module pur, testé sous Node.
 */
import type { CarSpec } from '../physics/tempete';
import { NO_INPUT, type DriverInput, type Vehicle } from '../physics/vehicle';
import type { Circuit } from '../track/circuit';
import { mulberry, skillOf, type DriverProfile, type Level, type Skill } from './drivers';
import { speedProfile, type RacingLine } from './racingLine';

/** Une voiture en course, vue par les pilotes : où elle est sur la piste et à quelle vitesse. */
export interface Runner {
  car: Vehicle;
  /** Échantillon le plus proche, écart latéral (m, + = droite), vitesse (m/s). */
  idx: number;
  u: number;
  speed: number;
  /** Distance parcourue depuis le départ (m). */
  progress: number;
}

type Mistake = 'lateBrake' | 'wide' | 'lift' | 'lockup';

export class AiDriver {
  readonly skill: Skill;
  readonly input: DriverInput = { ...NO_INPUT };
  /** Ce que le pilote a appris du circuit : adhérence osée par tronçon (1 = ce qu'il croit). */
  readonly local: Float32Array;
  private profile: Float32Array;
  private relearn = 0;
  private readonly rng: () => number;
  private readonly N: number;
  private readonly wheelbase: number;
  private readonly width: number;
  /** Volant visé et volant tenu (−1..1). */
  private steerWant = 0;
  /** Voie visée (écart au centre, m) et poids de la voie face à la trajectoire (0..1). */
  private readonly lane = { u: 0, w: 0 };
  private readonly laneWant = { u: 0, w: 0 };
  /** Décalage pour laisser la place à une voiture à hauteur, écart propre au pilote. */
  private push = 0;
  private noise = 0;
  private wide = 0;
  private passing: { side: number; target: Runner; until: number; u: number } | null = null;
  private defended = -1;
  private defendUntil = 0;
  private mistake: { kind: Mistake; t: number } | null = null;
  private shaken = 0;
  private noisePhase: number;
  private launchWait = -1;
  private time = 0;
  private slideMark = -1;
  /** Pédales visées (les pieds les rejoignent pas à pas). */
  private readonly pedals = { throttle: 0, brake: 0 };
  /** Correction lente de l'écart à la ligne (sous-virage tenu). */
  private drift = 0;
  /** Secondes passées bloqué, hors piste ou à l'envers : au-delà, la course le remet en piste. */
  stuck = 0;
  /** État du trafic (débogage) : qui il suit, s'il dépasse, s'il défend. */
  debug = '';
  /** Dernière erreur commise (affichée par le débogage, comptée par les tests). */
  mistakes = 0;
  lastMistake: Mistake | null = null;

  constructor(
    readonly car: Vehicle,
    readonly driver: DriverProfile,
    readonly level: Level,
    private readonly circuit: Circuit,
    private readonly line: RacingLine,
    seed: number,
  ) {
    this.skill = skillOf(level, driver.style);
    this.rng = mulberry(seed);
    this.N = circuit.samples.length;
    this.local = new Float32Array(this.N).fill(1);
    this.profile = speedProfile(line, this.pace());
    const spec: CarSpec = car.spec;
    this.wheelbase = spec.wheelbase;
    this.width = car.hull.z1 - car.hull.z0;
    this.noisePhase = this.rng() * 100;
    car.assists = { ...car.assists, gearbox: 'auto', autoClutch: true, abs: true, tcs: this.skill.tcs, steerAssist: 0.5, autoCenter: 0 };
  }

  private pace() {
    return { corner: this.skill.corner, brake: this.skill.brake, bold: this.skill.bold };
  }

  /** Vitesse visée au point `i` (m/s), pour les tests et le débogage. */
  target(i: number): number {
    return this.profile[((i % this.N) + this.N) % this.N];
  }

  /** Nouveau départ : volant droit, rien d'appris oublié (le pilote connaît déjà le circuit). */
  reset(): void {
    this.steerWant = 0;
    this.lane.w = this.laneWant.w = this.push = 0;
    this.passing = null;
    this.mistake = null;
    this.drift = 0;
    this.pedals.throttle = this.pedals.brake = 0;
    this.launchWait = -1;
    this.stuck = 0;
    Object.assign(this.input, NO_INPUT);
  }

  /**
   * Décide (100 fois par seconde). `go` : le départ est donné. `others` : les autres voitures
   * en course (fantômes exclus).
   */
  think(dt: number, me: Runner, others: Runner[], go: boolean): void {
    this.time += dt;
    const car = this.car, c = this.circuit, S = c.samples, N = this.N, L = this.line, sk = this.skill;
    const idx = me.idx, v = Math.max(0, car.speed);
    const inp = this.input;
    // --- Grille : frein à main serré, puis départ après un temps de réaction ---------------------
    if (!go) {
      Object.assign(inp, NO_INPUT, { handbrake: 1 });
      this.pedals.throttle = this.pedals.brake = 0;
      this.steerWant = 0;
      return;
    }
    if (this.launchWait === -1) this.launchWait = sk.reaction * (0.7 + 0.6 * this.rng());
    if (this.launchWait > 0) {
      this.launchWait = Math.max(0, this.launchWait - dt);
      inp.handbrake = 1;
      this.pedals.throttle = 0.35;
      if (this.launchWait > 0) return;
    }
    inp.handbrake = 0;

    // --- Apprentissage du circuit -------------------------------------------------------------------
    const fwd = car.forward, right = car.right;
    const beta = v > 4 ? Math.atan2(car.vel.dot(right), car.vel.dot(fwd)) : 0;
    const limit = c.def.rally ? 0.2 : 0.13;
    if (v > 10 && Math.abs(beta) > limit && this.slideMark !== idx) {
      // Glissade : il se méfiera de ce tronçon (et de l'approche) au prochain passage.
      this.slideMark = idx;
      for (let k = -18; k <= 4; k++) {
        const j = (idx + k + N) % N;
        this.local[j] = Math.max(0.82, this.local[j] * 0.985);
      }
      this.relearn = 0;
    } else if (v > 8 && Math.abs(beta) < limit * 0.35 && !this.mistake) {
      this.local[idx] = Math.min(1 + sk.learn, this.local[idx] + 0.004 * dt * 60);
    }
    this.relearn -= dt;
    if (this.relearn <= 0) {
      this.relearn = 1.5;
      speedProfile(L, this.pace(), this.local, this.profile);
    }

    // --- Erreurs ------------------------------------------------------------------------------------------
    if (this.mistake && (this.mistake.t -= dt) <= 0) this.mistake = null;
    const ahead = this.profile[(idx + 30) % N];
    if (!this.mistake && this.rng() < (sk.errors / 60) * dt * (this.shaken > 0 ? 2 : 1)) {
      const braking = ahead < v * 0.8;
      const kinds: Mistake[] = braking ? ['lateBrake', 'lockup', 'wide'] : ['wide', 'lift'];
      const kind = kinds[Math.floor(this.rng() * kinds.length)];
      this.mistake = { kind, t: kind === 'lift' ? 0.7 : kind === 'lockup' ? 0.6 : 2.2 };
      this.mistakes++;
      this.lastMistake = kind;
    }
    this.shaken = Math.max(0, this.shaken - dt);
    if (car.impacts.length) this.shaken = 3;
    const m = this.mistake?.kind;

    // --- Vitesse visée ----------------------------------------------------------------------------------
    // On regarde un peu devant : le temps que la pression monte dans les freins.
    const preview = Math.round((v * (m === 'lateBrake' ? 0.02 : 0.2)) / 2);
    let vt = this.profile[(idx + preview) % N] * (m === 'lateBrake' ? 1.1 : 1) * (this.shaken > 0 ? 0.95 : 1);

    // --- Trafic -------------------------------------------------------------------------------------------
    // Le pilote vise sa trajectoire, ou une « voie » (écart fixe au centre de la piste) pour
    // dépasser ou défendre ; `lane.w` passe de l'une à l'autre à vitesse humaine.
    const W = this.width + 0.6;
    const len = car.hull.x1 - car.hull.x0;
    const lap = c.length;
    const cornerSide = this.nextCorner(idx);
    const gapTo = (o: Runner) => {
      const g = o.progress - me.progress;
      return g - Math.round(g / lap) * lap;
    };
    let push = 0;
    let follow: Runner | null = null, followGap = Infinity;
    let threat = false;
    for (const o of others) {
      const gap = gapTo(o), du = o.u - me.u;
      // À hauteur : chacun garde la place d'une voiture.
      if (Math.abs(gap) < len + 1 && Math.abs(du) < W + 0.2) push -= Math.sign(du || 1) * (W + 0.2 - Math.abs(du));
      if (gap > 0 && gap < 50) {
        // Devant, sur la ligne que je vais suivre ?
        const k = o.idx;
        if (Math.abs(o.u - this.planned(k)) < W && gap < followGap) (follow = o), (followGap = gap);
        // Choc imminent sur ma position actuelle : on freine.
        const closing = v - o.speed;
        if (Math.abs(du) < W * 0.9 && closing > 0 && (gap - len) / closing < 1.2) vt = Math.min(vt, Math.max(0, o.speed - 2));
      } else if (gap < -1 && gap > -16 && o.speed > v - 1) threat = true;
    }
    // Dépassement : il faut aller plus vite (en général, freiner plus tard), de la place et l'envie.
    // Le pilote choisit une voie (de préférence l'intérieur du prochain virage) et s'y tient.
    if (!this.passing && follow && followGap < 30) {
      const mine = this.profile[(idx + 10) % N];
      if (mine > follow.speed + 0.8 && this.rng() < sk.aggression * dt * 5) {
        const room = L.room[follow.idx];
        const pref = cornerSide || (follow.u < 0 ? 1 : -1);
        const free = (side: number) => side * follow!.u < room * 0.65 - W * 0.6 + 0.2 || Math.abs(side * room * 0.7 - follow!.u) > W;
        const side = free(pref) ? pref : sk.aggression > 0.3 && free(-pref) ? -pref : 0;
        if (side) this.passing = { side, target: follow, until: this.time + 7, u: side * Math.max(W * 0.5, room * 0.7) };
      }
    }
    if (this.passing) {
      const p = this.passing, g = gapTo(p.target);
      this.laneWant.u = p.u;
      this.laneWant.w = 1;
      // Devant de plus d'une voiture : dépassement réussi. Trop long sans être passé : il renonce.
      if (g < -len - 2.5 || g > 45 || (this.time > p.until && g > 0)) {
        this.passing = null;
        this.laneWant.w = 0;
      }
    } else if (threat && cornerSide && this.defended !== this.cornerId(idx) && this.rng() < sk.defence * dt * 3 && ahead < v * 0.85) {
      // Défense : un seul changement de ligne, vers l'intérieur, avant le freinage.
      this.defended = this.cornerId(idx);
      this.laneWant.u = cornerSide * L.room[idx] * 0.75;
      this.laneWant.w = 1;
      this.defendUntil = this.time + 4;
    } else if (this.time > this.defendUntil) this.laneWant.w = 0;
    // Derrière une voiture sans la dépasser : il garde son écart.
    if (follow && !this.passing) {
      const want = 3 + len + v * sk.gap * 0.5;
      vt = Math.min(vt, follow.speed + (followGap - want) * 0.6);
    }
    // La voie bouge à vitesse humaine : ~2 m/s en travers, une seconde pour quitter la trajectoire.
    const lane = this.lane;
    lane.u += Math.max(-2 * dt, Math.min(2 * dt, this.laneWant.u - lane.u));
    // Le point visé ne se déplace jamais de plus de ~1,8 m/s en travers, et pas du tout en
    // plein freinage (un écart brusque à ce moment-là fait partir la voiture en tête-à-queue).
    const span = Math.max(0.5, Math.abs(lane.u - L.offset[idx]));
    const rateW = (1.8 * dt) / span;
    const braking = this.input.brake > 0.45;
    lane.w += Math.max(-rateW, Math.min(braking ? 0 : rateW, this.laneWant.w - lane.w));
    this.push += Math.max(-1.5 * dt, Math.min(1.5 * dt, push - this.push));
    // Hors de la trajectoire, les virages sont plus serrés ou plus larges : vitesse revue.
    if (lane.w > 0.05) vt = Math.min(vt, this.laneSpeed(idx, v));
    this.debug = `${follow ? `suit ${followGap.toFixed(0)}m` : ''}${this.passing ? ` dépasse ${this.passing.side > 0 ? 'D' : 'G'}` : ''}${threat ? ' menacé' : ''} voie ${lane.u.toFixed(1)}×${lane.w.toFixed(1)}`;
    this.wide = m === 'wide' ? -cornerSide * 1.4 : 0;

    // --- Direction : suivi de la trajectoire -----------------------------------------------------------
    // Braquage = courbure un peu devant (anticipation) + erreur de cap + écart latéral (méthode
    // de Stanley), plus un contre-braquage quand l'arrière glisse.
    const lead = Math.round((v * 0.18) / 2);
    const j = (idx + lead) % N;
    this.noise = this.wide + sk.noise * (Math.sin(this.time * 0.31 + this.noisePhase) * 0.6 + Math.sin(this.time * 0.73 + this.noisePhase * 2) * 0.4);
    const e = this.planned(idx) - me.u;
    const a0 = (idx + lead + N - 2) % N, a1 = (idx + lead + 3) % N;
    const ux0 = this.planned(a0), ux1 = this.planned(a1);
    const p0x = S[a0].x + S[a0].rx * ux0, p0z = S[a0].z + S[a0].rz * ux0;
    const p1x = S[a1].x + S[a1].rx * ux1, p1z = S[a1].z + S[a1].rz * ux1;
    const dx = p1x - p0x, dz = p1z - p0z;
    const psi = Math.atan2(fwd.x * dz - fwd.z * dx, fwd.x * dx + fwd.z * dz);
    const spec = car.spec;
    // Courbure du chemin suivi (trajectoire, ou voie : celle du centre rapportée à l'écart).
    const kc = S[j].curv, kLane = kc / Math.max(0.3, 1 - kc * this.planned(j));
    const kPath = L.curv[j] + (kLane - L.curv[j]) * this.lane.w;
    const ff = Math.atan(this.wheelbase * kPath);
    this.drift = Math.max(-0.05, Math.min(0.05, this.drift + e * 0.01 * dt));
    const delta = ff + psi * 0.9 + Math.max(-0.08, Math.min(0.08, Math.atan((1.1 * e) / (v + 3)))) + this.drift;
    const counter = (beta / spec.steering.maxAngle) * sk.counter;
    this.steerWant = Math.max(-1, Math.min(1, delta / spec.steering.maxAngle + counter * 0.5));

    // --- Pédales ------------------------------------------------------------------------------------------
    const err = vt - v;
    const off = Math.abs(e) > 2.8;
    const corner = Math.abs(L.curv[idx]) > 1 / 300;
    let throttle = err > -0.6 ? Math.min(1, 0.3 + err * 0.35) : 0;
    let brake = err < -0.8 ? Math.min(1, (-err - 0.4) * 0.22) : 0;
    // En appui dans un virage, on ne lâche pas tout d'un coup (le transfert de charge ferait
    // décrocher l'arrière) : un filet de gaz, et un freinage seulement s'il va vraiment trop vite.
    if (corner && err > -3 && v > 12) {
      throttle = Math.max(throttle, 0.18);
      brake = 0;
    }
    // Hors de sa ligne ou en glisse : on remet les gaz progressivement.
    if (off) throttle *= 0.5;
    const sliding = Math.abs(beta) > limit;
    if (sliding) throttle = Math.min(throttle, c.def.rally ? 0.5 : 0.12);
    if (m === 'lift') throttle = Math.min(throttle, 0.1);
    if (m === 'lockup' && brake > 0.3) brake = 1;
    this.pedals.throttle = throttle;
    this.pedals.brake = brake;
    // Épingle sur la terre : un coup de frein à main aide à pivoter.
    inp.handbrake = c.def.rally && v < 16 && v > 6 && Math.abs(L.curv[(idx + 4) % N]) > 1 / 16 && sk.hands > 2 ? 0.6 : 0;

    // --- Bloqué, hors piste ou à l'envers -------------------------------------------------------------
    const s = S[idx];
    const wrongWay = fwd.x * s.tx + fwd.z * s.tz < -0.2;
    const lost = Math.abs(me.u) > s.hw + 8;
    if (car.up.y < 0.35 || (v < 1.2 && this.time > 3) || wrongWay || lost) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
  }

  /** Un pas de physique (1 ms) : les mains amènent le volant vers la consigne. */
  hands(dt: number): DriverInput {
    const inp = this.input, p = this.pedals;
    const step = this.skill.hands * dt;
    inp.steer += Math.max(-step, Math.min(step, this.steerWant - inp.steer));
    // Les pieds aussi ont une vitesse : on enfonce les gaz en ~0,4 s, on les relâche en ~0,15 s.
    inp.throttle += Math.max(-7 * dt, Math.min(2.5 * dt, p.throttle - inp.throttle));
    inp.brake += Math.max(-6 * dt, Math.min(6 * dt, p.brake - inp.brake));
    return inp;
  }

  /** Écart au centre visé au point `k` : trajectoire, voie, place laissée, écart propre. */
  private planned(k: number): number {
    const L = this.line, room = L.room[k] + 0.3;
    const u = L.offset[k] + (this.lane.u - L.offset[k]) * this.lane.w + this.push + this.noise;
    return Math.max(-room, Math.min(room, u));
  }

  /** Vitesse tenable sur la voie (écart fixe au centre) dans les 80 m qui viennent. */
  private laneSpeed(idx: number, v: number): number {
    const S = this.circuit.samples, L = this.line, N = this.N, g = 9.81;
    let best = Infinity;
    for (let k = 0; k < 40; k++) {
      const i = (idx + k) % N;
      const kc = S[i].curv, u = this.planned(i);
      const kl = Math.abs(kc / Math.max(0.3, 1 - kc * u));
      const mu = L.mu[i] * this.skill.corner * this.local[i];
      const vc = kl > 1e-4 ? Math.sqrt((mu * g) / kl) : 95;
      best = Math.min(best, Math.sqrt(vc * vc + 2 * mu * g * 0.8 * k * 2));
    }
    return Math.max(best, Math.min(v, 8));
  }

  /** Côté de l'intérieur du prochain virage marqué (+1 droite, −1 gauche, 0 aucun) dans 150 m. */
  private nextCorner(idx: number): number {
    const L = this.line, N = this.N;
    for (let k = 4; k < 75; k++) {
      const cv = L.curv[(idx + k) % N];
      if (Math.abs(cv) > 1 / 120) return Math.sign(cv);
    }
    return 0;
  }

  /** Identifiant du prochain virage (échantillon de son entrée) : une seule défense par virage. */
  private cornerId(idx: number): number {
    const L = this.line, N = this.N;
    for (let k = 4; k < 75; k++) if (Math.abs(L.curv[(idx + k) % N]) > 1 / 120) return Math.floor(((idx + k) % N) / 20);
    return -2;
  }
}
