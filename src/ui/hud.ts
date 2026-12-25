/**
 * Tableau de bord, posé au-dessus de l'image 3D : volant, pédales, vitesse, régime, rapport,
 * chronos, carte, barre du tour, limite de vitesse et alertes. Tout vient de la simulation.
 * Appelé à chaque image : on ne touche la page que si une valeur a changé.
 */
import type { ImpactEvent, Vehicle } from '../physics/vehicle';
import type { Circuit } from '../track/circuit';
import { carDamage, damaged, silhouette } from './damage';
import { $, $$, live, liveDash, liveClass, liveText, liveTurn, num } from './dom';
import { formatTime } from './settings';
import { curvePath, level, SPEED_HI, SPEED_LO, trackMap, type LapTimer, type TrackMap } from './telemetry';

/** Commandes et forces du moment, pour l'affichage. */
export interface HudInput {
  throttle: number;
  brake: number;
  clutch: number;
  /** Force envoyée au volant (−1..1) et part du temps passée en saturation. */
  ffb: number;
  clip: number;
}
export interface HudOptions {
  /** Vue à bord : le volant 3D est visible, on n'en dessine pas un second. */
  cockpit: boolean;
  /** Limite affichée (km/h), 0 = aucune. */
  speedLimit: number;
  /** Nom de la touche du démarreur et de celle qui répare. */
  starterKey: string;
  repairKey: string;
}

const RPM_MAX = 7600;
/** Le régime et l'angle du volant couvrent ces arcs (degrés). */
const RPM_ARC = 180, STEER_ARC = 240;
/** Puissance de choc qui déclenche l'alerte (12 m/s contre un mur = 1) : frotter un rail ne suffit pas. */
const SHOCK = 0.2;

export class Hud {
  private root = $('hud');
  private leds = $$('i', $('leds'));
  private gates: HTMLElement[] = [];
  private map: TrackMap;
  private toastTimer = 0;
  private camTimer = 0;
  private alertTimer = 0;
  private shockPeak = 0;
  private damageWait = 0;
  private nowPoints = 0;
  private lastLap = -1;

  // Écritures paresseuses.
  private set = {
    speed: liveText('speed'), rpm: liveText('rpm'), boost: liveText('boost'), gear: liveText('gear'), mode: liveText('gbMode'), note: liveText('gbNote'),
    deg: liveText('steerDeg'), ffb: liveText('ffbText'), lapNo: liveText('lapNo'), sector: liveText('lapSector'), cur: liveText('lapCur'), last: liveText('lapLast'),
    best: liveText('lapBest'), delta: liveText('delta'), limit: liveText('limitValue'), limitText: liveText('limitText'), engine: liveText('alertEngine'), help: liveText('alertHelp'),
    rim: liveTurn('wheelRim'), steerDot: liveTurn('steerDot'), rpmDot: liveTurn('rpmDot'),
    steerArc: liveDash('steerArc'), rpmArc: liveDash('rpmArc'),
    abs: liveClass('abs', 'on'), tcs: liveClass('tcs', 'on'), flash: liveClass('leds', 'flash'), clip: liveClass('force', 'clip'), over: liveClass('limit', 'over'),
    good: liveClass('delta', 'good'), void_: liveClass('times', 'void'), warn: liveClass('gearBox', 'warn'), stall: liveClass('gearBox', 'stall'), cockpit: liveClass('hud', 'cockpit'), free: liveClass('hud', 'free'),
    pGas: this.bar('pGas'), pBrake: this.bar('pBrake'), pClutch: this.bar('pClutch'),
    ffbBar: this.move('ffbBar', (v) => `scaleX(${v.toFixed(3)})`),
    ruler: this.move('rulerDot', (v) => `translateX(${v.toFixed(2)}%)`),
    head: this.move('stripHead', (v) => `translateX(${v.toFixed(2)}%)`),
    lit: live<number>((n) => this.leds.forEach((l, i) => l.classList.toggle('on', i < n))),
    gate: live<string>((g) => this.gates.forEach((e) => e.classList.toggle('on', e.textContent === g))),
    hasDelta: live<boolean>((on) => ($('delta').hidden = !on)),
    isVoid: live<boolean>((on) => (($('lapVoid').hidden = !on), ($('lapRow').hidden = on))),
    hasLimit: live<boolean>((on) => ($('limit').hidden = !on)),
    hasAbs: live<boolean>((on) => ($('abs').hidden = !on)),
    hasTcs: live<boolean>((on) => ($('tcs').hidden = !on)),
    dot: live<string>((v) => {
      const [x, y] = v.split(' ');
      this.car.setAttribute('cx', x);
      this.car.setAttribute('cy', y);
    }),
  };
  private car: SVGCircleElement;
  private paintDamage = silhouette($<SVGSVGElement>('damage'));
  private paintAlert = silhouette($<SVGSVGElement>('alertShape'));

  private readonly rally: boolean;

  constructor(circuit: Circuit, redline: number, gears: number) {
    this.rally = circuit.def.rally === true;
    const S = circuit.samples;
    this.map = trackMap(S, 24);
    const svg = $<SVGSVGElement>('map');
    svg.setAttribute('viewBox', this.map.viewBox);
    $$<SVGPathElement>('.road', svg)[0].setAttribute('d', this.map.d);
    const [x, y] = this.map.at(S[0].x, S[0].z);
    $$<SVGPathElement>('.line', svg)[0].setAttribute('d', `M${x} ${y - 11}V${y + 11}`);
    this.car = $$<SVGCircleElement>('circle', svg)[0];
    const red = (redline / RPM_MAX) * 100;
    $<SVGPathElement>('redZone').style.strokeDasharray = `0 ${red} ${100 - red} 0`;
    for (const g of ['P', 'R', 'N', ...Array.from({ length: gears }, (_, i) => String(i + 1))]) {
      const e = document.createElement('span');
      e.textContent = g;
      $('gates').append(e);
      this.gates.push(e);
    }
    $$<SVGSVGElement>('svg', $('strip'))[0].setAttribute('viewBox', `0 0 ${S.length} 100`);
  }

  private bar(id: string): (v: number) => void {
    const el = $(id);
    const put = live<string>((v) => el.style.setProperty('--v', v));
    return (v) => put(v.toFixed(2));
  }
  private move(id: string, css: (v: number) => string): (v: number) => void {
    const el = $(id);
    const put = live<string>((v) => (el.style.transform = v));
    return (v) => put(css(v));
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  toggleMin(): void {
    this.root.classList.toggle('min');
  }

  /** Message court, au milieu de l'écran (aussi dans les menus). */
  toast(text: string, s = 2): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    this.toastTimer = s;
  }

  camera(name: string): void {
    const el = $('camName');
    el.textContent = name;
    el.classList.add('show');
    this.camTimer = 1.5;
  }

  /** Meilleur tour à suivre, en blanc dans la barre du bas (null : aucun). */
  setBest(speed: Float32Array | null): void {
    $<SVGPathElement>('stripBest').setAttribute('d', speed ? curvePath(speed, SPEED_LO, SPEED_HI) : '');
  }

  /** Chocs du moment ; seuls les vrais chocs s'affichent, pas les frottements. */
  impacts(list: ImpactEvent[], car: Vehicle): void {
    for (const i of list) {
      if (i.power < SHOCK || (this.alertTimer > 0 && i.power <= this.shockPeak)) continue;
      this.shockPeak = i.power;
      const where = i.y > 1.15 ? 'sur le toit' : i.x > 1.55 ? "à l'avant" : i.x < -1.55 ? "à l'arrière" : i.z < 0 ? 'à gauche' : 'à droite';
      $('alertTitle').textContent = `Choc ${where}`;
      this.alertTimer = 4;
      this.damageWait = 0;
      const el = $('alert');
      if (el.hidden) this.root.classList.add('alerting');
      el.hidden = false;
    }
    if (list.length && this.alertTimer > 0) this.set.engine(`Moteur à ${Math.round(100 - car.engineDamage * 60)} %`);
  }

  /** Voiture réparée ou replacée : plus d'alerte. */
  clearAlert(): void {
    this.alertTimer = 0;
    this.damageWait = 0;
    $('alert').hidden = true;
    this.root.classList.remove('alerting');
  }

  /** Minuteries des messages, en piste comme dans les menus. */
  tick(dt: number): void {
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) $('toast').classList.remove('show');
    if (this.camTimer > 0 && (this.camTimer -= dt) <= 0) $('camName').classList.remove('show');
  }

  update(dt: number, car: Vehicle, lap: LapTimer, input: HudInput, o: HudOptions): void {
    const s = this.set, e = car.engine, spec = car.spec.engine, a = car.assists;
    const kmh = Math.round(Math.abs(car.speed) * 3.6), rpm = e.rpm;

    // --- Vitesse, régime, rapport ---
    s.speed(String(kmh));
    s.rpm(num(Math.round(rpm / 10) * 10));
    s.boost(num(Math.max(0, (e.boost - spec.turboBase) * 2.2), 1));
    const p = Math.min(1, rpm / RPM_MAX);
    s.rpmArc(`${(p * 100).toFixed(2)} 200`);
    s.rpmDot(p * RPM_ARC);
    // Témoins de passage : s'allument de 5000 tr/min au rupteur, puis clignotent.
    s.lit(Math.max(0, Math.min(10, Math.round(((rpm - 5000) / (spec.redline - 5000)) * 10))));
    s.flash(rpm > spec.redline - 100 && Math.floor(performance.now() / 80) % 2 === 0);
    // P n'existe pas dans la boîte : c'est l'affichage du point mort à l'arrêt, en automatique.
    const gear = car.gear < 0 ? 'R' : car.gear > 0 ? String(car.gear) : a.gearbox === 'auto' && kmh === 0 ? 'P' : 'N';
    s.gate(gear);
    s.mode(a.gearbox === 'auto' ? 'Auto' : a.gearbox === 'sequential' ? 'Séquentielle' : 'Manuelle');
    const stalled = !e.running;
    s.stall(stalled);
    s.warn(stalled || car.grinding);
    s.gear(stalled ? 'Calé' : gear);
    s.note(stalled ? `Démarrer : ${o.starterKey}` : car.grinding ? 'Débraye !' : a.drive === 'AWD' ? '4 × 4' : 'Propulsion');
    s.hasAbs(a.abs);
    s.hasTcs(a.tcs);
    let locking = false, spinning = false;
    for (const w of car.wheels) {
      // Voyant ABS : allumé quand l'ABS retient la pression d'une roue.
      locking ||= w.absCap < w.pressure - 0.02;
      spinning ||= w.kappa > 0.12;
    }
    s.abs(locking && kmh > 7);
    s.tcs(car.throttleOut < e.torque && spinning);

    // --- Volant : l'angle réel, sans lissage ni courbe ---
    const half = car.spec.steering.lockDeg / 2, deg = car.steerInput * half;
    s.cockpit(o.cockpit);
    s.rim(deg);
    s.steerDot(car.steerInput * (STEER_ARC / 2));
    s.ruler(car.steerInput * 50);
    const seg = car.steerInput * 50;
    s.steerArc(seg >= 0 ? `0 50 ${seg.toFixed(2)} 100` : `0 ${(50 + seg).toFixed(2)} ${(-seg).toFixed(2)} 100`);
    s.deg(`${num(deg)}°`);
    s.ffbBar(input.ffb);
    const clip = input.clip > 0.15;
    s.clip(clip);
    s.ffb(clip ? 'Force saturée, baisse-la' : `Force ${Math.round(Math.abs(input.ffb) * 100)} %`);
    s.pGas(input.throttle);
    s.pBrake(input.brake);
    s.pClutch(input.clutch);

    // --- Limite de vitesse ---
    s.hasLimit(o.speedLimit > 0);
    s.limit(String(o.speedLimit));
    const over = o.speedLimit > 0 && kmh > o.speedLimit;
    s.over(over);
    s.limitText(over ? `+${kmh - o.speedLimit}` : 'Limite');

    // --- Chronos et barre du tour ---
    s.free(lap.free);
    if (!lap.free) this.lap(lap);
    const [x, y] = this.map.at(car.pos.x, car.pos.z);
    s.dot(`${x.toFixed(1)} ${y.toFixed(1)}`);

    // --- Dégâts, relevés cinq fois par seconde ---
    if ((this.damageWait -= dt) <= 0) {
      this.damageWait = 0.2;
      const d = carDamage(car);
      this.paintDamage(d);
      this.paintAlert(d);
      $('damage').toggleAttribute('hidden', !damaged(d));
    }
    if (this.alertTimer > 0) {
      s.help(`${o.repairKey} : réparer`);
      if ((this.alertTimer -= dt) <= 0) {
        $('alert').hidden = true;
        this.root.classList.remove('alerting');
      }
    }
  }

  private lap(lap: LapTimer): void {
    const s = this.set;
    s.lapNo(`${this.rally ? 'SPÉCIALE, PASSAGE' : 'TOUR'} ${Math.max(1, lap.n)}`);
    s.sector(`Secteur ${lap.sector() + 1}`);
    s.cur(formatTime(lap.running ? lap.t : 0));
    s.last(formatTime(lap.last));
    s.best(formatTime(lap.best));
    s.void_(lap.invalid);
    s.isVoid(lap.invalid);
    const d = lap.delta();
    s.hasDelta(d !== null);
    if (d !== null) {
      s.good(d <= 0);
      s.delta(`${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}`);
    }
    s.head((Math.max(0, lap.idx) / lap.size) * 100);
    // Vitesse du tour en cours : un point tous les 10 m, ajouté au fur et à mesure.
    const line = $<SVGPolylineElement>('stripNow');
    const id = lap.running ? lap.n : 0;
    if (id !== this.lastLap || (lap.idx < this.nowPoints - 40 && lap.idx >= 0)) {
      this.lastLap = id;
      this.nowPoints = 0;
      line.points.clear();
    }
    if (!lap.running) return;
    while (this.nowPoints + 5 <= lap.idx) {
      const i = this.nowPoints;
      const v = lap.speed[i];
      this.nowPoints += 5;
      if (isNaN(v)) continue;
      const pt = line.ownerSVGElement!.createSVGPoint();
      pt.x = i;
      pt.y = level(v, SPEED_LO, SPEED_HI);
      line.points.appendItem(pt);
    }
  }

  /** Redessine la courbe du tour en cours (reprise d'une session). */
  redraw(): void {
    this.lastLap = -1;
  }
}
