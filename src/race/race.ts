/**
 * Une course : grille de départ, compte à rebours, tours, classement en direct, écarts,
 * arrivée et résultats. Deux formules :
 *
 * - « course » : départ groupé sur la grille, contacts entre voitures, plusieurs tours ;
 * - « contre-la-montre » (rallye) : chacun pour soi sur la spéciale ; les pilotes IA roulent
 *   en même temps que le joueur, en fantômes (sans contact), et leurs temps font le classement,
 *   avec des temps intermédiaires.
 *
 * Les voitures IA sont de vraies `Vehicle` : elles avancent au même pas de 1 ms que la
 * voiture du joueur (`step`, appelé après chaque pas de sa physique). Module pur (ni page ni
 * Three.js), testé sous Node.
 */
import { PHYS_DT, type DriverInput, type Vehicle } from '../physics/vehicle';
import type { Circuit } from '../track/circuit';
import { AiDriver, type Runner } from './aiDriver';
import { field, type Difficulty, type DriverProfile, type Level } from './drivers';
import type { RacingLine } from './racingLine';

export type RaceMode = 'race' | 'trial';
export type GridSpot = 'back' | 'middle' | 'pole';

export interface RaceConfig {
  mode: RaceMode;
  opponents: number;
  difficulty: Difficulty;
  laps: number;
  grid: GridSpot;
  seed: number;
}

export const DEFAULT_RACE: RaceConfig = { mode: 'race', opponents: 5, difficulty: 'intermediaire', laps: 3, grid: 'back', seed: 1 };

export interface Entrant {
  name: string;
  tag: string;
  number: number;
  paint: string;
  level: Level | null;
  player: boolean;
  car: Vehicle;
  ai: AiDriver | null;
  runner: Runner;
  /** Tours bouclés (−1 : encore derrière la ligne de départ). */
  laps: number;
  /** Temps à l'arrivée (s), ou null. */
  finish: number | null;
  /** Temps de passage aux intermédiaires (contre-la-montre) et meilleur tour. */
  splits: number[];
  best: number | null;
  lapStart: number;
  /** Temps de passage à chaque point de contrôle (tous les 40 m), pour les écarts. */
  cp: Float32Array;
  /** Remises en piste. */
  rescues: number;
}

/** Durée du compte à rebours (s) : cinq feux rouges qui s'allument, puis le départ. */
export const COUNTDOWN = { race: 5, trial: 5 };
const CP = 40;
const THINK = 0.01;

export class Race {
  readonly entrants: Entrant[] = [];
  readonly player: Entrant;
  /** Temps de course (s) : négatif pendant le compte à rebours. */
  clock: number;
  phase: 'countdown' | 'running' | 'done' = 'countdown';
  /** Essais et captures : la voiture du joueur est confiée à un pilote IA dès le départ. */
  autoPlayer = false;
  /** Après l'arrivée, la voiture du joueur est ramenée au pas par un pilote. */
  private readonly cooldown: AiDriver;
  private think = 0;
  /** Points de passage des intermédiaires (m depuis le départ). */
  readonly splitAt: number[];
  /** Événements à montrer au joueur (intermédiaires, tours, remises en piste), vidés par l'écran. */
  readonly events: { kind: 'split' | 'lap' | 'finish' | 'rescue' | 'go'; e: Entrant; i?: number; t?: number }[] = [];

  constructor(
    readonly circuit: Circuit,
    readonly line: RacingLine,
    playerCar: Vehicle,
    readonly config: RaceConfig,
    makeCar: () => Vehicle,
    playerName = 'Toi',
  ) {
    this.clock = -COUNTDOWN[config.mode];
    const laps = config.mode === 'trial' ? 1 : Math.max(1, config.laps);
    this.config = { ...config, laps };
    const cpCount = Math.ceil((laps * circuit.length) / CP) + 2;
    const runner = (car: Vehicle): Runner => ({ car, idx: -1, u: 0, speed: 0, progress: 0 });
    const make = (p: Partial<Entrant> & { car: Vehicle; name: string; tag: string }): Entrant => ({
      number: 0, paint: '#ffffff', level: null, player: false, ai: null, runner: runner(p.car), laps: -1, finish: null,
      splits: [], best: null, lapStart: 0, cp: new Float32Array(cpCount).fill(NaN), rescues: 0, ...p,
    });
    this.player = make({ car: playerCar, name: playerName, tag: 'TOI', player: true, number: 1 });
    const grid = field(Math.min(8, Math.max(0, config.opponents)), config.difficulty, config.seed);
    const ais = grid.map(({ profile, level }: { profile: DriverProfile; level: Level }, i) => {
      const car = makeCar();
      const ai = new AiDriver(car, profile, level, circuit, line, config.seed * 977 + i * 131);
      return make({ car, ai, name: profile.name, tag: profile.tag, number: profile.number, paint: profile.paint, level });
    });
    // Ordre sur la grille : les plus rapides devant, le joueur à la place demandée.
    const rank: Record<Level, number> = { elite: 0, expert: 1, intermediaire: 2, debutant: 3 };
    ais.sort((a, b) => rank[a.level!] - rank[b.level!]);
    const at = config.grid === 'pole' ? 0 : config.grid === 'middle' ? Math.floor(ais.length / 2) : ais.length;
    this.entrants = [...ais.slice(0, at), this.player, ...ais.slice(at)];
    // Course : tout le monde se touche. Contre-la-montre : les IA sont des fantômes.
    const cars = this.entrants.map((e) => e.car);
    for (const e of this.entrants) e.car.others = config.mode === 'race' ? cars.filter((c) => c !== e.car) : [];
    // Le pilote de fin de course ne touche pas aux aides du joueur avant l'arrivée.
    const assists = playerCar.assists;
    this.cooldown = new AiDriver(playerCar, { name: '', tag: '', number: 0, paint: '', style: 'prudent' }, 'debutant', circuit, line, 7);
    this.cooldownAssists = playerCar.assists;
    playerCar.assists = assists;
    this.splitAt = config.mode === 'trial' ? [circuit.length / 3, (2 * circuit.length) / 3] : [];
    this.placeGrid();
  }

  private readonly cooldownAssists: Vehicle['assists'];
  /** Aides du joueur, mises de côté pendant que le pilote de fin de course conduit. */
  private playerAssists: Vehicle['assists'] | null = null;

  /** Fin de la course (retour au menu, nouveau départ) : le joueur retrouve ses aides. */
  dispose(): void {
    if (this.playerAssists) this.player.car.assists = this.playerAssists;
    this.playerAssists = null;
    for (const e of this.entrants) e.car.others = [];
  }

  get started(): boolean {
    return this.clock >= 0;
  }

  /** Place chaque voiture sur la grille (course) ou sur la ligne de départ (contre-la-montre). */
  placeGrid(): void {
    const c = this.circuit, S = c.samples, N = S.length;
    const heading = (i: number) => -Math.atan2(S[i].tz, S[i].tx);
    this.entrants.forEach((e, k) => {
      let i: number, u: number;
      if (this.config.mode === 'trial') {
        // Même départ pour tous : les fantômes partent avec le joueur.
        i = N - 4;
        u = 0;
      } else {
        // Deux files décalées, 8 m entre deux rangs, la première juste derrière la ligne.
        const row = Math.floor(k / 2), col = k % 2;
        i = (N - 5 - row * 5 - col * 2 + N) % N;
        const hw = S[i].hw;
        u = (col ? 1 : -1) * Math.min(2.6, Math.max(1.2, hw - 1.6));
      }
      const p = c.lateral(S[i], u);
      e.car.reset(p.x, p.z, heading(i));
      e.car.repair();
      e.ai?.reset();
      e.laps = -1;
      e.finish = null;
      e.splits = [];
      e.best = null;
      e.cp.fill(NaN);
      e.rescues = 0;
      if (e.player && this.playerAssists) {
        e.car.assists = this.playerAssists;
        this.playerAssists = null;
      }
      e.runner.idx = i;
      e.runner.u = u;
      e.runner.progress = S[i].s - c.length;
    });
    this.clock = -COUNTDOWN[this.config.mode];
    this.phase = 'countdown';
    this.events.length = 0;
    this.think = 0;
  }

  /**
   * Commandes du joueur, retouchées par la course : voiture tenue sur la grille (il peut faire
   * monter le régime), puis rendue à un pilote après l'arrivée.
   */
  control(dt: number, input: DriverInput): DriverInput {
    // Sur la grille : embrayage et frein à main tenus, le moteur peut monter en régime.
    if (!this.started) return { ...input, handbrake: 1, clutch: 1 };
    if (this.player.finish !== null || this.autoPlayer) return this.cooldown.hands(dt);
    return input;
  }

  /** Un pas de physique (1 ms), juste après celui de la voiture du joueur. */
  step(dt = PHYS_DT): void {
    const before = this.clock;
    this.clock += dt;
    if (before < 0 && this.clock >= 0) {
      this.phase = 'running';
      this.events.push({ kind: 'go', e: this.player });
    }
    for (const e of this.entrants) if (e.ai) e.car.update(dt, e.ai.hands(dt));
    this.think += dt;
    if (this.think >= THINK) {
      this.track(this.think);
      this.think = 0;
    }
  }

  /** Positions, tours, intermédiaires, décisions des pilotes (100 fois par seconde). */
  private track(dt: number): void {
    const c = this.circuit, S = c.samples, N = S.length, L = c.length;
    for (const e of this.entrants) {
      const r = e.runner, car = e.car;
      const prev = r.idx;
      r.idx = c.nearest(car.pos.x, car.pos.z, prev);
      // Voiture déplacée loin (remise en piste) : recherche complète.
      const s = S[r.idx];
      if ((s.x - car.pos.x) ** 2 + (s.z - car.pos.z) ** 2 > 3600) r.idx = c.nearest(car.pos.x, car.pos.z);
      const sn = S[r.idx];
      r.u = (car.pos.x - sn.x) * sn.rx + (car.pos.z - sn.z) * sn.rz;
      r.speed = car.speed;
      // Ligne franchie dans un sens ou dans l'autre.
      if (prev > N * 0.75 && r.idx < N * 0.25) this.crossLine(e);
      else if (prev < N * 0.25 && r.idx > N * 0.75 && e.laps >= 0) e.laps--;
      r.progress = e.laps * L + sn.s;
      if (e.finish !== null || !this.started) continue;
      const k = Math.floor(r.progress / CP);
      if (k >= 0 && k < e.cp.length && isNaN(e.cp[k])) e.cp[k] = this.clock;
      this.splitAt.forEach((at, i) => {
        if (e.splits.length === i && r.progress >= at && e.laps === 0) {
          e.splits.push(this.clock);
          this.events.push({ kind: 'split', e, i, t: this.clock });
        }
      });
    }
    // Les pilotes décident en voyant les autres voitures (en course seulement).
    const live = this.config.mode === 'race';
    for (const e of this.entrants) {
      if (!e.ai) continue;
      e.ai.think(dt, e.runner, live ? this.entrants.filter((o) => o !== e).map((o) => o.runner) : [], this.started);
      if (e.ai.stuck > 3.5) this.rescue(e);
    }
    if (this.player.finish !== null || this.autoPlayer) this.cooldown.think(dt, this.player.runner, live ? this.entrants.filter((o) => !o.player).map((o) => o.runner) : [], this.started);
    if (this.phase === 'running' && this.entrants.every((e) => e.finish !== null)) this.phase = 'done';
  }

  private crossLine(e: Entrant): void {
    e.laps++;
    if (e.laps === 0) {
      e.lapStart = Math.max(0, this.clock);
      return;
    }
    if (!this.started || e.finish !== null) return;
    const t = this.clock - e.lapStart;
    e.lapStart = this.clock;
    if (e.best === null || t < e.best) e.best = t;
    if (e.laps >= this.config.laps) {
      e.finish = this.clock;
      this.events.push({ kind: 'finish', e, t: this.clock });
      if (e.player) this.cooldownStart();
    } else this.events.push({ kind: 'lap', e, i: e.laps, t });
  }

  private cooldownStart(): void {
    this.cooldown.reset();
    this.playerAssists = this.player.car.assists;
    this.player.car.assists = this.cooldownAssists;
  }

  /** Remise en piste d'un pilote IA bloqué, sur sa trajectoire, à l'écart des autres voitures. */
  private rescue(e: Entrant): void {
    const c = this.circuit, S = c.samples, N = S.length;
    let i = e.runner.idx;
    const busy = (j: number) =>
      this.entrants.some((o) => o !== e && (this.config.mode === 'race' || o.player === false) && Math.hypot(o.car.pos.x - S[j].x, o.car.pos.z - S[j].z) < 9);
    for (let k = 0; k < 30 && busy(i); k++) i = (i - 3 + N) % N;
    const p = c.lateral(S[i], this.line.offset[i]);
    e.car.reset(p.x, p.z, -Math.atan2(S[i].tz, S[i].tx));
    e.ai!.reset();
    e.ai!.stuck = 0;
    e.rescues++;
    this.events.push({ kind: 'rescue', e });
  }

  /** Classement : les arrivés par temps, puis les autres par distance parcourue. */
  standings(): Entrant[] {
    return this.entrants.slice().sort((a, b) => {
      if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity);
      return b.runner.progress - a.runner.progress;
    });
  }

  /** Écart (s) de `e` sur `ref` au dernier point de contrôle passé par les deux ; null si inconnu. */
  gap(e: Entrant, ref: Entrant): number | null {
    if (e.finish !== null && ref.finish !== null) return e.finish - ref.finish;
    const k = Math.min(Math.floor(e.runner.progress / CP), e.cp.length - 1);
    for (let j = k; j >= 0 && j > k - 3; j--) if (!isNaN(e.cp[j]) && !isNaN(ref.cp[j])) return e.cp[j] - ref.cp[j];
    return null;
  }

  /**
   * Temps final d'un concurrent pas encore arrivé, estimé sur son rythme (résultats affichés
   * avant que tout le monde ait fini).
   */
  projected(e: Entrant): number | null {
    if (e.finish !== null) return e.finish;
    if (!this.started || e.runner.progress < 50) return null;
    const total = this.config.laps * this.circuit.length;
    return (this.clock * total) / Math.max(1, e.runner.progress);
  }
}
