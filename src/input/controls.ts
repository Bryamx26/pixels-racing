/**
 * Commandes : volant (Logitech G29 et autres, avec pédalier et levier en H), manette et clavier.
 * Le volant est lu tel quel (1:1, pas d'aide) ; au clavier et à la manette, la direction est
 * filtrée et limitée selon la vitesse, sinon la voiture serait inconduisible.
 */
import { clamp } from '../physics/math';
import type { DriverInput } from '../physics/vehicle';
import { defaultBindings, type Bindings, type KeyAction } from './bindings';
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
  /** Boutons : caméra, remise en piste, démarreur, réparation. */
  cameraButton: number;
  resetButton: number;
  starterButton: number;
  repairButton: number;
  /** Pause (−1 : non choisi). */
  pauseButton: number;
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
  /** ✕ et □ : libres sur le G29, à portée de pouce. */
  handbrakeButton: 0,
  cameraButton: 3,
  resetButton: 9,
  starterButton: 23,
  repairButton: 1,
  pauseButton: -1,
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

/** Réponse des pédales : tout à zéro et 1 = course brute, telle que lue. */
export interface PedalTuning {
  /** Zones mortes en début de course (0..0,2). */
  gasDead: number;
  brakeDead: number;
  clutchDead: number;
  /** Progressivité du frein : au-dessus de 1, le début de course est plus doux. */
  brakeGamma: number;
}
export const DEFAULT_PEDALS: PedalTuning = { gasDead: 0, brakeDead: 0, clutchDead: 0, brakeGamma: 1 };

/** Applique la zone morte puis la progressivité à une course de pédale (0..1). */
export function shapePedal(v: number, dead: number, gamma = 1): number {
  return Math.pow(clamp((v - dead) / (1 - dead), 0, 1), gamma);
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
  pedals: PedalTuning = { ...DEFAULT_PEDALS };
  bindings: Bindings = defaultBindings();
  /** Sensibilité de direction (1 = volant calé 1:1 sur celui de la voiture). */
  sensitivity = 1;
  /** Le jeu écoute le clavier (en conduite) ; dans les menus, les touches servent à naviguer. */
  active = false;
  /** Angle du volant physique (degrés, + = droite) et sa vitesse lissée (degrés/s). */
  wheelDeg = 0;
  wheelVel = 0;
  /** Le volant a servi à la dernière lecture. */
  usingWheel = false;
  /** Course brute de la pédale de frein (0..1), avant zone morte et progressivité. */
  rawBrake = 0;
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
      if (!this.active) return;
      if (Object.values(this.bindings.keys).some((c) => c.includes(e.code)) && !e.ctrlKey && !e.metaKey) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** Oublie les touches tenues : un appui fait dans un menu ne doit rien déclencher en piste. */
  flush(): void {
    this.keys.clear();
    this.pressed.clear();
    this.prevButtons.clear();
  }

  private key(a: KeyAction): boolean {
    return this.bindings.keys[a].some((c) => this.keys.has(c));
  }
  private hit(a: KeyAction): boolean {
    return this.bindings.keys[a].some((c) => this.pressed.has(c));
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

    // --- Clavier (touches par position, réassignables : voir bindings.ts) ---
    const kl = this.key('left'), kr = this.key('right');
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
    let throttle = this.key('throttle') ? 1 : 0;
    let brake = this.key('brake') ? 1 : 0;
    let handbrake = this.key('handbrake') ? 1 : 0;
    let clutch = this.key('clutch') ? 1 : 0;
    input.shiftUp = this.key('shiftUp');
    input.shiftDown = this.key('shiftDown');
    input.starter = this.key('starter');
    actions.camera = this.hit('camera');
    actions.reset = this.hit('reset');
    actions.pause = this.hit('pause');
    actions.hud = this.hit('hud');
    actions.lights = this.hit('lights');
    actions.repair = this.hit('repair');
    actions.look = (this.key('lookRight') ? 1 : 0) - (this.key('lookLeft') ? 1 : 0);
    if (this.key('lookBack')) actions.look = 2;

    // --- Écran tactile ---
    if (t) {
      // À haute vitesse, la butée du volant à l'écran donne un braquage utile (au-delà de la limite).
      const reach = Math.min(1, assistMax * 1.5);
      if (t.steer !== null) {
        steer = shape(t.steer) * reach;
        hands = 'driver';
      }
      t.draw(clamp(unshape(column / (reach * this.sensitivity)), -1, 1));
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
      // Premier relevé après un menu : un bouton encore tenu ne compte pas comme un appui.
      const edge = (i: number) => i >= 0 && !!now[i] && was.length > 0 && !was[i];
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
        const p = this.pedals;
        throttle = Math.max(throttle, shapePedal(pedal(pad.axes[w.gasAxis] ?? w.gasRest, w.gasRest), p.gasDead));
        this.rawBrake = pedal(pad.axes[w.brakeAxis] ?? w.brakeRest, w.brakeRest);
        brake = Math.max(brake, shapePedal(this.rawBrake, p.brakeDead, p.brakeGamma));
        if (w.clutchAxis >= 0 && w.clutchAxis < pad.axes.length) clutch = Math.max(clutch, shapePedal(pedal(pad.axes[w.clutchAxis], w.clutchRest), p.clutchDead));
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
        actions.repair ||= edge(w.repairButton);
        actions.pause ||= edge(w.pauseButton);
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
      const b = this.bindings.pad;
      throttle = Math.max(throttle, btn(b.throttle));
      brake = Math.max(brake, btn(b.brake));
      handbrake = Math.max(handbrake, btn(b.handbrake));
      input.shiftUp ||= btn(b.shiftUp) > 0.5;
      input.shiftDown ||= btn(b.shiftDown) > 0.5;
      clutch = Math.max(clutch, btn(b.clutch));
      actions.camera ||= edge(b.camera);
      actions.reset ||= edge(b.reset);
      actions.repair ||= edge(b.repair);
      actions.pause ||= edge(b.pause);
      actions.look = actions.look || (pad.axes[2] ?? 0);
    }
    if (this.usingWheel) {
      // Volant : degrés → fraction de la rotation du volant de la voiture.
      input.steer = clamp((steer / (this.carLockDeg / 2)) * this.sensitivity, -1, 1);
    } else input.steer = clamp(steer * this.sensitivity, -1, 1);
    input.hands = hands;
    input.throttle = throttle;
    input.brake = brake;
    input.clutch = clutch;
    input.handbrake = handbrake;
    this.pressed.clear();
    return { input, actions };
  }
}
