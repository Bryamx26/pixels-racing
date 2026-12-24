/**
 * Commandes tactiles : volant à tourner au doigt (ou flèches, ou inclinaison du téléphone),
 * pédales progressives et boutons. Comme avec les autres commandes, il n'y a pas de ressort :
 * quand on lâche le volant, ce sont les pneus qui le ramènent, et l'image du volant le montre.
 */
import { clamp } from '../physics/math';

export type TouchSteer = 'wheel' | 'arrows' | 'tilt';
export type TouchShow = 'auto' | 'on' | 'off';

export interface TouchConfig {
  show: TouchShow;
  steer: TouchSteer;
  /** Angle du volant à l'écran (ou inclinaison ×4) pour braquer à fond, en degrés. */
  lock: number;
}

export const TOUCH_DEFAULT: TouchConfig = { show: 'auto', steer: 'wheel', lock: 140 };

/** Le doigt est l'entrée principale de cet appareil (téléphone, tablette). */
export const coarsePointer = (): boolean => matchMedia('(pointer: coarse)').matches;

/** Précis autour du centre, rapide vers la butée. */
const CURVE = 1.6;
export const shape = (x: number): number => Math.sign(x) * Math.abs(x) ** CURVE;
export const unshape = (y: number): number => Math.sign(y) * Math.abs(y) ** (1 / CURVE);

/** Boutons maintenus et boutons à impulsion (data-t dans index.html). */
type Hold = 'handbrake' | 'clutch' | 'up' | 'down' | 'starter' | 'back' | 'left' | 'right';
type Tap = 'camera' | 'reset' | 'pause' | 'lights';

export class TouchControls {
  readonly held = new Set<Hold>();
  private taps = new Set<Tap>();
  throttle = 0;
  brake = 0;
  /** Position demandée (−1..1, + = droite), ou null quand le volant est lâché. */
  private grabbed: number | null = null;
  private tilt: number | null = null;
  private listening = false;
  /** Dernière entrée tactile (sinon clavier ou manette) : décide de l'affichage automatique. */
  private recent = coarsePointer();
  private rim: HTMLElement;

  constructor(private root: HTMLElement, public config: TouchConfig) {
    this.rim = root.querySelector<HTMLElement>('#tWheel')!;
    this.bindWheel();
    this.bindPedal('#tGas', (v) => (this.throttle = v));
    this.bindPedal('#tBrake', (v) => (this.brake = v));
    root.querySelectorAll<HTMLElement>('[data-hold]').forEach((b) => {
      const k = b.dataset.hold as Hold;
      this.press(b, () => this.held.add(k), () => this.held.delete(k));
    });
    root.querySelectorAll<HTMLElement>('[data-tap]').forEach((b) => this.press(b, () => this.taps.add(b.dataset.tap as Tap), () => {}));
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.recent = true;
    }, true);
    addEventListener('keydown', () => (this.recent = false));
    addEventListener('gamepadconnected', () => (this.recent = false));
  }

  /** Les commandes tactiles doivent-elles être affichées ? */
  get wanted(): boolean {
    return this.config.show === 'on' || (this.config.show === 'auto' && this.recent);
  }

  /** Relâche tout (pause, changement d'écran, perte de focus). */
  release(): void {
    this.held.clear();
    this.taps.clear();
    this.throttle = this.brake = 0;
    this.grabbed = null;
    this.root.querySelectorAll('.on').forEach((e) => e.classList.remove('on'));
    this.root.querySelectorAll<HTMLElement>('.fill').forEach((e) => (e.style.height = '0'));
  }

  take(k: Tap): boolean {
    return this.taps.delete(k);
  }

  /** Position de volant demandée (−1..1), ou null si personne ne tient le volant. */
  get steer(): number | null {
    if (this.config.steer === 'wheel') return this.grabbed;
    return this.config.steer === 'tilt' ? this.tilt : null;
  }

  /** −1, 0 ou 1 en mode flèches. */
  get arrow(): number {
    return this.config.steer === 'arrows' ? (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0) : 0;
  }

  /** Fait tourner l'image du volant ; `position` est sa position réelle quand on ne le tient pas. */
  draw(position: number): void {
    const x = this.grabbed ?? position;
    this.rim.style.transform = `rotate(${(x * this.config.lock).toFixed(1)}deg)`;
    this.shown = x;
  }
  private shown = 0;

  /**
   * Active le capteur d'inclinaison (à appeler pendant un appui : iOS demande la permission).
   * Renvoie faux si le téléphone n'en donne pas l'accès.
   */
  async enableTilt(): Promise<boolean> {
    if (this.listening) return true;
    const D = (window as { DeviceOrientationEvent?: typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (!D) return false;
    try {
      if (D.requestPermission && (await D.requestPermission()) !== 'granted') return false;
    } catch {
      return false;
    }
    addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      this.tilt = tiltSteer(e.beta, e.gamma, screen.orientation?.angle ?? 0, this.config.lock / 4);
    });
    this.listening = true;
    return true;
  }

  private bindWheel(): void {
    const zone = this.root.querySelector<HTMLElement>('#tSteer')!;
    let id: number | null = null, last = 0, deg = 0;
    const angle = (e: PointerEvent) => {
      const r = zone.getBoundingClientRect();
      return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      zone.setPointerCapture(id);
      last = angle(e);
      // On saisit le volant là où il est : aucun saut.
      deg = this.shown * this.config.lock;
      this.grabbed = clamp(this.shown, -1, 1);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const a = angle(e);
      let d = a - last;
      d -= Math.round(d / 360) * 360;
      last = a;
      deg = clamp(deg + d, -this.config.lock, this.config.lock);
      this.grabbed = deg / this.config.lock;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.grabbed = null;
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(t, end);
  }

  /** Pédale : plus le doigt est haut, plus on appuie. */
  private bindPedal(sel: string, set: (v: number) => void): void {
    const el = this.root.querySelector<HTMLElement>(sel)!;
    const fill = el.querySelector<HTMLElement>('.fill')!;
    const put = (v: number) => {
      set(v);
      fill.style.height = `${v * 100}%`;
    };
    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      put(clamp((r.bottom - e.clientY) / (r.height * 0.7), 0.12, 1));
    };
    this.press(el, at, () => put(0), at);
  }

  /** Appui suivi par doigt : plusieurs commandes peuvent être tenues en même temps. */
  private press(el: HTMLElement, down: (e: PointerEvent) => void, up: () => void, move?: (e: PointerEvent) => void): void {
    let id: number | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      el.classList.add('on');
      down(e);
    });
    if (move) el.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) move(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('on');
      up();
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  }
}

/**
 * Direction par inclinaison : angle entre le bord droit de l'écran et l'horizontale, quelle que
 * soit l'orientation du téléphone. Bord droit vers le bas = droite. `full` : angle de braquage maxi.
 */
export function tiltSteer(beta: number, gamma: number, screenAngle: number, full: number): number {
  const r = Math.PI / 180;
  // Gravité dans le repère du téléphone, projetée sur l'axe droit de l'écran.
  const gx = Math.cos(beta * r) * Math.sin(gamma * r), gy = -Math.sin(beta * r);
  const right = gx * Math.cos(screenAngle * r) - gy * Math.sin(screenAngle * r);
  const deg = Math.asin(clamp(right, -1, 1)) / r;
  const dead = 1;
  return Math.abs(deg) < dead ? 0 : clamp((deg - Math.sign(deg) * dead) / (full - dead), -1, 1);
}
