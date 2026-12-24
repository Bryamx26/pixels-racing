import type { CarInput } from '../../shared/input';
import { clamp } from '../../shared/math';
import { isWheelPad } from './gamepad';

/**
 * Commandes du joueur : clavier (touches par position physique, ZQSD/WASD et flèches),
 * boutons tactiles et manette. Au clavier et au tactile, la direction monte
 * progressivement pour permettre des trajectoires fines.
 */
/** Volant (Logitech, Thrustmaster, Fanatec…) : axes repérés par le calibrage, rotation réglable. */
export interface WheelConfig {
  enabled: boolean;
  /** Rotation en jeu, butée à butée (degrés) : 900 = comme une vraie voiture. */
  rotation: number;
  /** Rotation physique du volant, butée à butée (degrés). */
  device: number;
  steerAxis: number;
  steerSign: number;
  steerCenter: number;
  gasAxis: number;
  gasRest: number;
  brakeAxis: number;
  brakeRest: number;
  /** Pédale d'embrayage (−1 : aucune). */
  clutchAxis: number;
  clutchRest: number;
  /** Boutons du levier en H : 1re à 6e puis marche arrière (−1 : non branché). */
  gearButtons: number[];
  /** Palettes au volant : rapport + et rapport −. */
  shiftUpButton: number;
  shiftDownButton: number;
  /** Bouton du frein à main (−1 : aucun). */
  handbrakeButton: number;
  /** En simulation, prendre la rotation du volant de la vraie voiture (540° à 900°). */
  carLock: boolean;
}

export const DEFAULT_WHEEL: WheelConfig = {
  enabled: false,
  rotation: 900,
  device: 900,
  steerAxis: 0,
  steerSign: 1,
  steerCenter: 0,
  gasAxis: 2,
  gasRest: 1,
  brakeAxis: 5,
  brakeRest: 1,
  // Logitech G29 / G920 / G923 sous Chrome : embrayage sur l'axe 1, levier en H sur les
  // boutons 12 à 17 (1re à 6e) et 18 (marche arrière), palettes droite 4 (+) et gauche 5 (−).
  clutchAxis: 1,
  clutchRest: 1,
  gearButtons: [12, 13, 14, 15, 16, 17, 18],
  shiftUpButton: 4,
  shiftDownButton: 5,
  handbrakeButton: -1,
  carLock: true,
};

/** Options de la conduite simulation, choisies dans les réglages. */
export interface SimDriving {
  on: boolean;
  /** 0 automatique, 1 séquentielle, 2 levier en H. */
  gearbox: number;
  abs: boolean;
  tcs: boolean;
}

/** Pression d'une pédale (0..1) à partir de sa valeur au repos. */
export function pedal(v: number, rest: number): number {
  return clamp(Math.abs(v - rest) / (Math.abs(rest) > 0.5 ? 2 : 1), 0, 1);
}

/** Volant branché de préférence, sinon la première manette qui a des axes. */
export function firstPad(): Gamepad | null {
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.axes.length > 0);
  return pads.find(isWheelPad) ?? pads[0] ?? null;
}

export class Controls {
  private keys = new Set<string>();
  private touchKeys = new Set<string>();
  private pointers = new Map<number, { x: number; y: number }>();
  private steer = 0;
  /** Volant tactile : angle affiché (degrés), doigt qui le tient, dernier angle du doigt. */
  private tw = { deg: 0, finger: -1, last: 0 };
  private twEl: HTMLElement | null;
  private twSvg: SVGElement | null;
  /** Volant tactile à la place de ◀ ▶, et sa butée (degrés de chaque côté). */
  touchWheel = false;
  touchLock = 135;
  autoGas = false;
  wheel: WheelConfig = { ...DEFAULT_WHEEL };
  /** Vibrations (manette et téléphone). */
  rumbleOn = true;
  /** Conduite simulation (boîte, embrayage, aides). */
  sim: SimDriving = { on: false, gearbox: 0, abs: true, tcs: true };
  /** Rotation du volant de la voiture pilotée (degrés), quand `wheel.carLock` est actif. */
  carLockDeg = 900;
  /** Rotation physique imposée au volant par le retour de force (sinon `wheel.device`). */
  hardwareRange: number | null = null;
  /** Dernière lecture du volant : angle (degrés) et vitesse de rotation (degrés/s). */
  wheelDeg = 0;
  wheelVel = 0;
  /** Un volant a été lu au dernier tick. */
  wheelActive = false;
  private prevShift = { up: false, down: false };
  onEscape: () => void = () => {};

  constructor(private touchRoot: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.onEscape();
      if (GAME_KEYS.has(e.code) && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.pointers.clear();
      this.refreshTouch();
    });

    // Tactile : on suit chaque doigt et on regarde quel bouton il recouvre, ce qui
    // permet de glisser de ◀ à ▶ sans lever le pouce.
    const btns = [...touchRoot.querySelectorAll<HTMLElement>('.tbtn')];
    const update = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 0) this.pointers.delete(e.pointerId);
      else this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.refreshTouch(btns);
    };
    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.refreshTouch(btns);
    };
    for (const b of btns) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (b.hasPointerCapture?.(e.pointerId)) b.releasePointerCapture(e.pointerId);
        update(e);
      });
    }
    addEventListener('pointermove', (e) => this.pointers.has(e.pointerId) && update(e));
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    touchRoot.addEventListener('contextmenu', (e) => e.preventDefault());

    // Volant tactile : on suit l'angle du doigt autour du centre, sans limite de tours
    // (l'écart est déroulé à chaque mouvement), puis on bloque à la butée.
    this.twEl = touchRoot.querySelector<HTMLElement>('#twheel');
    this.twSvg = this.twEl?.querySelector('svg') ?? null;
    const fingerAngle = (e: PointerEvent): number | null => {
      const r = this.twEl!.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      // Trop près du centre, l'angle saute : on l'ignore.
      return Math.hypot(dx, dy) < r.width * 0.08 ? null : (Math.atan2(dy, dx) * 180) / Math.PI;
    };
    this.twEl?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.tw.finger !== -1) return;
      const a = fingerAngle(e);
      this.tw.finger = e.pointerId;
      this.tw.last = a ?? NaN;
      this.twEl!.classList.add('on');
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.tw.finger) return;
      const a = fingerAngle(e);
      if (a === null) return;
      if (!Number.isNaN(this.tw.last)) {
        let d = a - this.tw.last;
        if (d > 180) d -= 360;
        else if (d < -180) d += 360;
        this.tw.deg = clamp(this.tw.deg + d, -this.touchLock, this.touchLock);
      }
      this.tw.last = a;
      this.drawWheel();
    });
    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.tw.finger) return;
      this.tw.finger = -1;
      this.twEl!.classList.remove('on');
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    addEventListener('blur', () => {
      this.tw.finger = -1;
      this.twEl?.classList.remove('on');
    });
  }

  /** Affiche ou masque le volant tactile (à la place de ◀ ▶). */
  setTouchWheel(on: boolean, lock = this.touchLock): void {
    this.touchWheel = on;
    this.touchLock = lock;
    this.tw.deg = clamp(this.tw.deg, -lock, lock);
    this.touchRoot.classList.toggle('wheel-mode', on);
    this.drawWheel();
  }

  private drawWheel(): void {
    if (this.twSvg) this.twSvg.style.transform = `rotate(${this.tw.deg.toFixed(1)}deg)`;
  }

  private refreshTouch(btns = [...this.touchRoot.querySelectorAll<HTMLElement>('.tbtn')]): void {
    this.touchKeys.clear();
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      const pad = 10;
      const on = [...this.pointers.values()].some(
        (p) => p.x >= r.left - pad && p.x <= r.right + pad && p.y >= r.top - pad && p.y <= r.bottom + pad,
      );
      b.classList.toggle('on', on);
      if (on) this.touchKeys.add(b.dataset.k!);
    }
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  /** Rotation du volant en jeu (degrés, butée à butée). */
  steerRotation(): number {
    return this.sim.on && this.wheel.carLock ? this.carLockDeg : this.wheel.rotation;
  }

  /** Lit les commandes pour un tick de simulation. */
  read(dt: number): CarInput {
    const t = this.touchKeys;
    const sim = this.sim.on;
    let left = this.down('ArrowLeft', 'KeyA') || t.has('left');
    let right = this.down('ArrowRight', 'KeyD') || t.has('right');
    let gas = this.down('ArrowUp', 'KeyW') || t.has('gas') ? 1 : 0;
    let brake = this.down('ArrowDown', 'KeyS') || t.has('brake') ? 1 : 0;
    // En simulation : pas de turbo ; Espace = frein à main, Maj = rapport +, Ctrl = rapport −.
    let boost = !sim && (this.down('Space', 'ShiftLeft', 'ShiftRight') || t.has('boost'));
    let item = this.down('KeyE', 'KeyF', 'Enter') || (!sim && this.down('ControlLeft', 'ControlRight')) || t.has('item');
    let handbrake = sim && this.down('Space') ? 1 : 0;
    let up = sim && this.down('ShiftLeft', 'ShiftRight', 'PageUp');
    let downShift = sim && this.down('ControlLeft', 'ControlRight', 'PageDown');
    let clutch = 0;
    let gear = 0;
    let hasClutch = false;
    let hasLever = false;
    if (this.autoGas && !brake) gas = 1;

    let analog: number | null = null;
    let wheelUsed = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const btn = (i: number) => (i >= 0 ? (pad.buttons[i]?.value ?? 0) : 0);
      const wheel = this.wheel;
      if (wheel.enabled && isWheelPad(pad)) {
        // Volant : braquage linéaire (sans zone morte ni filtrage), pédales séparées.
        const raw = (pad.axes[wheel.steerAxis] ?? 0) - wheel.steerCenter;
        const deg = raw * wheel.steerSign * ((this.hardwareRange ?? wheel.device) / 2);
        if (!wheelUsed) {
          this.wheelVel = dt > 0 ? (deg - this.wheelDeg) / dt : 0;
          this.wheelDeg = deg;
        }
        wheelUsed = true;
        analog = clamp(deg / (this.steerRotation() / 2), -1, 1);
        gas = Math.max(gas, pedal(pad.axes[wheel.gasAxis] ?? wheel.gasRest, wheel.gasRest));
        brake = Math.max(brake, pedal(pad.axes[wheel.brakeAxis] ?? wheel.brakeRest, wheel.brakeRest));
        if (gas < 0.04) gas = 0;
        if (brake < 0.04) brake = 0;
        if (sim) {
          if (wheel.clutchAxis >= 0 && wheel.clutchAxis < pad.axes.length) {
            hasClutch = true;
            const c = pedal(pad.axes[wheel.clutchAxis], wheel.clutchRest);
            clutch = Math.max(clutch, c < 0.04 ? 0 : c);
          }
          wheel.gearButtons.forEach((b, i) => {
            if (b < 0 || b >= pad.buttons.length) return;
            hasLever = true;
            if (btn(b) > 0.5) gear = i === 6 ? -1 : i + 1;
          });
          up ||= btn(wheel.shiftUpButton) > 0.5;
          downShift ||= btn(wheel.shiftDownButton) > 0.5;
          handbrake = Math.max(handbrake, btn(wheel.handbrakeButton));
          item ||= btn(1) > 0.5 || btn(2) > 0.5 || btn(3) > 0.5;
        } else {
          boost ||= btn(0) > 0.5 || btn(4) > 0.5 || btn(5) > 0.5;
          item ||= btn(1) > 0.5 || btn(2) > 0.5 || btn(3) > 0.5;
        }
        continue;
      }
      const x = pad.axes[0] ?? 0;
      // Manette : courbe progressive (précise au centre, pleine à fond).
      if (Math.abs(x) > 0.12) {
        const u = (Math.abs(x) - 0.12) / 0.88;
        analog = Math.sign(x) * clamp(u * (0.55 + 0.45 * u), 0, 1);
      }
      // Gâchettes analogiques (RT/R2 gaz, LT/L2 frein), avec une petite zone morte
      // car certaines manettes ne reviennent pas tout à fait à zéro.
      const trig = (i: number) => (btn(i) < 0.06 ? 0 : (btn(i) - 0.06) / 0.94);
      gas = Math.max(gas, trig(7), btn(0));
      brake = Math.max(brake, trig(6), btn(1));
      if (sim) {
        // Manette en simulation : RB/R1 rapport +, LB/L1 rapport −, X/□ frein à main, Y/△ objet.
        up ||= btn(5) > 0.5;
        downShift ||= btn(4) > 0.5;
        handbrake = Math.max(handbrake, btn(2));
        item ||= btn(3) > 0.5;
      } else {
        boost ||= btn(2) > 0.5 || btn(4) > 0.5;
        item ||= btn(3) > 0.5 || btn(5) > 0.5;
      }
      left ||= btn(14) > 0.5;
      right ||= btn(15) > 0.5;
    }

    if (this.touchWheel) {
      // Lâché, le volant revient au centre comme une vraie direction.
      if (this.tw.finger === -1 && this.tw.deg !== 0) {
        this.tw.deg -= Math.sign(this.tw.deg) * Math.min(Math.abs(this.tw.deg), dt * 720);
        this.drawWheel();
      }
      if (analog === null && (this.tw.finger !== -1 || this.tw.deg !== 0)) analog = this.tw.deg / this.touchLock;
    }

    const target = (right ? 1 : 0) - (left ? 1 : 0);
    if (analog !== null) this.steer = analog;
    else if (target === 0) this.steer -= Math.sign(this.steer) * Math.min(Math.abs(this.steer), dt * 10);
    else {
      // Contre-braquage immédiat, montée progressive sinon.
      if (Math.sign(this.steer) !== target) this.steer = 0;
      this.steer = clamp(this.steer + target * dt * 6, -1, 1);
    }
    this.wheelActive = wheelUsed;
    if (!sim) return { throttle: gas, brake, steer: this.steer, boost, item };
    // Palettes / touches : un seul tick par appui.
    const shiftUp = up && !this.prevShift.up;
    const shiftDown = downShift && !this.prevShift.down;
    this.prevShift = { up, down: downShift };
    // Levier en H sans volant (clavier, manette) : la boîte devient séquentielle.
    let box = this.sim.gearbox;
    if (box === 2 && !(wheelUsed && hasLever)) box = 1;
    return {
      throttle: gas,
      brake,
      steer: this.steer,
      item,
      raw: wheelUsed,
      box,
      gear: box === 2 ? gear : 0,
      clutch: box === 2 ? clutch : 0,
      autoClutch: box === 2 && !hasClutch,
      shiftUp,
      shiftDown,
      handbrake,
      abs: this.sim.abs,
      tcs: this.sim.tcs,
    };
  }
}

/** Vibration de la manette (et du téléphone) : `strong` 0..1, durée en ms. */
export function rumble(on: boolean, strong: number, ms: number): void {
  if (!on || strong <= 0.02) return;
  let done = false;
  for (const pad of navigator.getGamepads?.() ?? []) {
    const act = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (act?.playEffect) {
      void act.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(strong * 0.7, 0, 1) }).catch(() => {});
      done = true;
    }
  }
  if (!done && isTouchDevice() && strong > 0.25) navigator.vibrate?.(Math.round(ms * strong));
}

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

/** Vrai si l'appareil est tactile (téléphone, tablette). */
export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
