/**
 * Contrôle des forces en direct, à droite de l'écran de conduite : ce que le volant reçoit
 * et d'où ça vient. Deux blocs séparés : le couple PHYSIQUE calculé par la voiture, par origine,
 * puis les effets AJOUTÉS par les réglages. En bas, ce qui part vraiment au moteur.
 */
import { ADDED_KEYS, ADDED_NAMES, type AddedForces } from '../input/ffbEffects';
import type { WheelFfb } from '../input/ffb';
import type { Vehicle } from '../physics/vehicle';
import { FORCE_KEYS, FORCE_NAMES } from '../physics/steeringForces';
import { $, live, num } from './dom';

/** Une barre centrée couvre ± cette valeur (N·m). */
const SPAN = 6;
/** Les chiffres changent 8 fois par seconde : au-delà, ils sont illisibles. */
const TEXT_EVERY = 0.125;

class Line {
  private shown = 0;
  private readonly bar: (v: string) => void;
  private readonly text: (v: string) => void;
  constructor(root: HTMLElement, name: string, cls = '') {
    const el = document.createElement('div');
    el.className = `fline ${cls}`;
    const label = document.createElement('span'), track = document.createElement('div'), fill = document.createElement('i'), out = document.createElement('b');
    label.textContent = name;
    track.append(fill);
    el.append(label, track, out);
    root.append(el);
    this.bar = live<string>((v) => (fill.style.transform = v));
    this.text = live<string>((v) => (out.textContent = v));
  }
  /** Montée immédiate, descente douce : un choc de quelques millisecondes reste visible. */
  set(v: number, dt: number, write: boolean): void {
    this.shown = Math.abs(v) >= Math.abs(this.shown) ? v : this.shown + (v - this.shown) * Math.min(1, dt * 7);
    this.bar(`scaleX(${Math.max(-1, Math.min(1, this.shown / SPAN)).toFixed(3)})`);
    if (write) this.text(num(Math.abs(this.shown) < 0.05 ? 0 : this.shown, 1));
  }
}

export class ForcePanel {
  private readonly root = $('forces');
  private readonly total: Line;
  private readonly parts: Line[];
  private readonly sum: Line;
  private readonly added: Line[];
  private readonly sent = live<string>((v) => ($('forcesSent').textContent = v));
  private readonly note = live<string>((v) => ($('forcesNote').textContent = v));
  private wait = 0;

  constructor() {
    const phys = $('forcesPhys'), add = $('forcesAdded');
    this.total = new Line(phys, 'Couple physique', 'total');
    this.parts = FORCE_KEYS.map((k) => new Line(phys, FORCE_NAMES[k]));
    this.sum = new Line(add, 'Effets ajoutés', 'total');
    this.added = ADDED_KEYS.map((k) => new Line(add, ADDED_NAMES[k]));
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  update(dt: number, car: Vehicle, ffb: WheelFfb, wheel: boolean, hz: number): void {
    if (this.root.hidden) return;
    const write = (this.wait -= dt) <= 0;
    if (write) this.wait = TEXT_EVERY;
    this.total.set(car.steerTorque, dt, write);
    FORCE_KEYS.forEach((k, i) => this.parts[i].set(car.steerForces[k], dt, write));
    // Sans vrai volant, le seul effet possible est le centrage, appliqué au volant simulé.
    const f: AddedForces = wheel ? ffb.signal.effects.forces : { center: car.centerTorque, damping: 0, friction: 0, grain: 0 };
    this.sum.set(f.center + f.damping + f.friction + f.grain, dt, write);
    ADDED_KEYS.forEach((k, i) => this.added[i].set(f[k], dt, write));
    if (!write) return;
    const s = ffb.signal;
    this.sent(wheel ? `${num(ffb.force * 100)} %` : '–');
    this.note(!wheel ? 'Aucun volant utilisé' : ffb.problem ? 'Le volant refuse les forces' : !ffb.connected ? 'Retour de force non connecté' : s.auto < 0.97 ? `Gain réduit à ${num(s.auto * 100)} % : moteur saturé` : `${num(hz)} mises à jour par seconde`);
  }
}
