/**
 * Commandes : volant (Logitech G29 et autres, avec pédalier et levier en H), manette et clavier.
 * Le volant est lu tel quel (1:1, pas d'aide) ; au clavier et à la manette, la direction est
 * filtrée et limitée selon la vitesse, sinon la voiture serait inconduisible.
 */
import { clamp } from '../physics/math';
import type { DriverInput } from '../physics/vehicle';
import { shape, unshape, type TouchControls } from './touch';

export interface WheelConfig {
  enabled: boolean;
  /** Rotation physique du volant, butée à butée (degrés) : 900 pour un G29. */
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
  shiftUpButton: number;
  shiftDownButton: number;
  handbrakeButton: number;
  /** Boutons : caméra, remise en piste, démarreur. */
  cameraButton: number;
  resetButton: number;
  starterButton: number;
}

/** Logitech G29 / G920 / G923 sous Chrome et Edge (valeurs par défaut, à calibrer au besoin). */
export const G29_DEFAULT: WheelConfig = {
  enabled: true,
  device: 900,
  steerAxis: 0,
  steerSign: 1,
  steerCenter: 0,
  gasAxis: 2,
  gasRest: 1,
  brakeAxis: 5,
  brakeRest: 1,
  clutchAxis: 1,
  clutchRest: 1,
  gearButtons: [12, 13, 14, 15, 16, 17, 18],
  shiftUpButton: 4,
  shiftDownButton: 5,
  handbrakeButton: -1,
  cameraButton: 3,
  resetButton: 9,
  starterButton: 23,
};

const WHEEL_ID = /wheel|volant|G29|G920|G923|G27|G25|Driving Force|Thrustmaster|T300|T150|T248|TMX|T-GT|Fanatec|Moza|Simucube|046d.*c24f|046d.*c260/i;

/** Volant ou pédalier : nom connu, ou périphérique sans disposition standard. */
export function isWheelPad(pad: Gamepad): boolean {
  return WHEEL_ID.test(pad.id) || (pad.mapping !== 'standard' && pad.axes.length >= 3);
}

/** Pression d'une pédale (0..1) à partir de sa valeur au repos (−1 ou 1 selon les volants). */
export function pedal(v: number, rest: number): number {
  return clamp(Math.abs(v - rest) / (Math.abs(rest) > 0.5 ? 2 : 1), 0, 1);
}

export function pads(): Gamepad[] {
  return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
}

export interface Actions {
  camera: boolean;
  reset: boolean;
  pause: boolean;
  hud: boolean;
  lights: boolean;
  repair: boolean;
  look: number;
}

export class Controls {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  wheel: WheelConfig = { ...G29_DEFAULT };
  /** Angle du volant physique (degrés, + = droite) et sa vitesse lissée (degrés/s). */
  wheelDeg = 0;
  wheelVel = 0;
  /** Le volant a servi à la dernière lecture. */
  usingWheel = false;
  /** Un levier en H est branché (au moins un bouton de rapport configuré). */
  hasShifter = false;
  /** Rotation du volant de la voiture, butée à butée (degrés) : le volant physique y est calé 1:1. */
  carLockDeg = 900;
  /** Rotation imposée au volant par le retour de force quand il est connecté (degrés). */
  hardwareRange: number | null = null;
  /** Commandes à l'écran (null : aucune). */
  touch: TouchControls | null = null;
  private kbSteer = 0;
  private prevButtons = new Map<number, boolean[]>();

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  private key(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }
  private hit(...codes: string[]): boolean {
    return codes.some((c) => this.pressed.has(c));
  }

  /**
   * Lit toutes les commandes.
   * @param speed vitesse de la voiture (m/s), pour limiter la direction au clavier et à la manette
   * @param lockRad braquage maxi des roues (rad) et empattement (m)
   * @param column position actuelle du volant de la voiture (−1..1), libre quand rien n'est pressé
   */
  read(dt: number, speed: number, lockRad: number, wheelbase: number, column: number): { input: DriverInput; actions: Actions } {
    const input: DriverInput = { steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: 0, hGear: null, shiftUp: false, shiftDown: false, starter: false };
    const actions: Actions = { camera: false, reset: false, pause: false, hud: false, lights: false, repair: false, look: 0 };

    // --- Clavier (touches par position : ZQSD sur AZERTY, WASD sur QWERTY) ---
    const kl = this.key('KeyA', 'ArrowLeft'), kr = this.key('KeyD', 'ArrowRight');
    const v = Math.abs(speed);
    // Braquage qui donne ~1,1 g à cette vitesse, plus une marge pour la dérive.
    const assistMax = clamp((((wheelbase * 9.81 * 1.1) / Math.max(v * v, 1) + 0.09) / lockRad), 0.12, 1);
    const t = this.touch;
    const target = clamp((kr ? 1 : 0) - (kl ? 1 : 0) + (t?.arrow ?? 0), -1, 1);
    // Touche relâchée = volant lâché : ce sont les pneus qui le ramènent, pas le jeu.
    let hands: DriverInput['hands'] = target ? 'driver' : 'free';
    if (target) {
      const rate = Math.sign(target) !== Math.sign(this.kbSteer) ? 4 : 2;
      this.kbSteer += clamp(target * assistMax - this.kbSteer, -rate * dt, rate * dt);
    } else this.kbSteer = column;
    let steer = this.kbSteer;
    let throttle = this.key('KeyW', 'ArrowUp') ? 1 : 0;
    let brake = this.key('KeyS', 'ArrowDown') ? 1 : 0;
    let handbrake = this.key('Space') ? 1 : 0;
    let clutch = this.key('ShiftLeft') ? 1 : 0;
    input.shiftUp = this.key('KeyE');
    input.shiftDown = this.key('KeyQ');
    input.starter = this.key('KeyI');
    actions.camera = this.hit('KeyC');
    actions.reset = this.hit('KeyR');
    actions.pause = this.hit('Escape', 'KeyP');
    actions.hud = this.hit('KeyH');
    actions.lights = this.hit('KeyL');
    actions.repair = this.hit('Backspace');
    actions.look = (this.key('KeyX') ? 1 : 0) - (this.key('KeyZ') ? 1 : 0);
    if (this.key('KeyV')) actions.look = 2;

    // --- Écran tactile ---
    if (t) {
      // À haute vitesse, la butée du volant à l'écran donne un braquage utile (au-delà de la limite).
      const reach = Math.min(1, assistMax * 1.5);
      if (t.steer !== null) {
        steer = shape(t.steer) * reach;
        hands = 'driver';
      }
      t.draw(clamp(unshape(column / reach), -1, 1));
      throttle = Math.max(throttle, t.throttle);
      brake = Math.max(brake, t.brake);
      if (t.held.has('handbrake')) handbrake = 1;
      if (t.held.has('clutch')) clutch = 1;
      input.shiftUp ||= t.held.has('up');
      input.shiftDown ||= t.held.has('down');
      input.starter ||= t.held.has('starter');
      if (t.held.has('back')) actions.look = 2;
      actions.camera ||= t.take('camera');
      actions.reset ||= t.take('reset');
      actions.pause ||= t.take('pause');
      actions.lights ||= t.take('lights');
    }

    // --- Manettes et volant ---
    this.usingWheel = false;
    for (const pad of pads()) {
      const btn = (i: number) => (i >= 0 ? (pad.buttons[i]?.value ?? 0) : 0);
      const was = this.prevButtons.get(pad.index) ?? [];
      const now = pad.buttons.map((b) => b.pressed || b.value > 0.5);
      const edge = (i: number) => i >= 0 && !!now[i] && !was[i];
      this.prevButtons.set(pad.index, now);
      const w = this.wheel;
      if (isWheelPad(pad) && w.enabled) {
        const raw = (pad.axes[w.steerAxis] ?? 0) - w.steerCenter;
        const deg = raw * w.steerSign * ((this.hardwareRange ?? w.device) / 2);
        if (!this.usingWheel) {
          // Le navigateur ne rafraîchit la position que par à-coups : vitesse lissée sur ~15 ms.
          const v = dt > 0 ? (deg - this.wheelDeg) / dt : 0;
          this.wheelVel += (v - this.wheelVel) * (1 - Math.exp(-dt / 0.015));
          this.wheelDeg = deg;
        }
        this.usingWheel = true;
        steer = deg;
        hands = 'position';
        throttle = Math.max(throttle, pedal(pad.axes[w.gasAxis] ?? w.gasRest, w.gasRest));
        brake = Math.max(brake, pedal(pad.axes[w.brakeAxis] ?? w.brakeRest, w.brakeRest));
        if (w.clutchAxis >= 0 && w.clutchAxis < pad.axes.length) clutch = Math.max(clutch, pedal(pad.axes[w.clutchAxis], w.clutchRest));
        const gears = w.gearButtons;
        this.hasShifter = gears.some((b) => b >= 0 && b < pad.buttons.length);
        if (this.hasShifter) {
          let g = 0;
          gears.forEach((b, i) => {
            if (b >= 0 && btn(b) > 0.5) g = i === 6 ? -1 : i + 1;
          });
          input.hGear = g;
        }
        input.shiftUp ||= btn(w.shiftUpButton) > 0.5;
        input.shiftDown ||= btn(w.shiftDownButton) > 0.5;
        handbrake = Math.max(handbrake, btn(w.handbrakeButton));
        input.starter ||= btn(w.starterButton) > 0.5;
        actions.camera ||= edge(w.cameraButton);
        actions.reset ||= edge(w.resetButton);
        continue;
      }
      if (pad.mapping !== 'standard') continue;
      // Manette : stick gauche (courbe progressive), gâchettes, boutons.
      const x = pad.axes[0] ?? 0;
      const sx = Math.abs(x) < 0.08 ? 0 : Math.sign(x) * ((Math.abs(x) - 0.08) / 0.92) ** 1.6;
      if (sx !== 0) {
        steer = sx * assistMax * 1.15;
        hands = 'driver';
      }
      throttle = Math.max(throttle, btn(7));
      brake = Math.max(brake, btn(6));
      handbrake = Math.max(handbrake, btn(0));
      input.shiftUp ||= btn(5) > 0.5;
      input.shiftDown ||= btn(4) > 0.5;
      clutch = Math.max(clutch, btn(2));
      actions.camera ||= edge(3);
      actions.reset ||= edge(8);
      actions.pause ||= edge(9);
      actions.look = actions.look || (pad.axes[2] ?? 0);
    }
    if (this.usingWheel) {
      // Volant : degrés → fraction de la rotation du volant de la voiture.
      input.steer = clamp(steer / (this.carLockDeg / 2), -1, 1);
    } else input.steer = clamp(steer, -1, 1);
    input.hands = hands;
    input.throttle = throttle;
    input.brake = brake;
    input.clutch = clutch;
    input.handbrake = handbrake;
    this.pressed.clear();
    return { input, actions };
  }
}
