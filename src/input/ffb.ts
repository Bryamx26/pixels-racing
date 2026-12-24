/**
 * Retour de force des volants Logitech (G29, G27, G25, Driving Force GT / Pro) dans le
 * navigateur, par WebHID (Chrome et Edge). Le protocole est celui des volants « classiques »
 * de Logitech, documenté par le pilote Linux hid-lg4ff : une force constante mise à jour
 * jusqu'à 250 fois par seconde, la rotation (butée) et les LED du compte-tours du G29.
 *
 * Le ressort de rappel interne du volant est coupé et maintenu coupé, en conduite comme dans
 * les menus : la force vient du couple de direction simulé, plus les effets que le joueur a
 * demandés (voir ffbSignal.ts et ffbEffects.ts).
 */
import type { Road } from './ffbEffects';
import { FfbSignal } from './ffbSignal';

/** Sous-ensemble de WebHID utilisé ici (absent des types DOM de TypeScript). */
interface HidDevice {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}
interface Hid {
  requestDevice(o: { filters: { vendorId: number; productId?: number }[] }): Promise<HidDevice[]>;
  getDevices(): Promise<HidDevice[]>;
  addEventListener(type: 'disconnect', cb: (e: Event & { device: HidDevice }) => void): void;
}

const LOGITECH = 0x046d;
/** Volants qui comprennent le protocole classique (pas le G920/G923 Xbox, en HID++). */
const CLASSIC = new Set([
  0xc24f, // G29 (PC / PS4)
  0xc260, // G29 (mode PS4)
  0xc266, 0xc267, // G923 PlayStation
  0xc29b, // G27
  0xc299, // G25
  0xc29a, // Driving Force GT
  0xc298, // Driving Force Pro
  0xc294, // Driving Force / mode compatible
]);

const hid = (): Hid | null => ((navigator as Navigator & { hid?: Hid }).hid ?? null);

export class WheelFfb {
  private dev: HidDevice | null = null;
  private busy = false;
  private queue: number[][] = [];
  private lastForce = -1;
  private lastLeds = -1;
  readonly signal = new FfbSignal();
  /** Sens du moteur (certains montages tirent à l'envers ; détecté par `detect`). */
  invert = false;
  /** Force envoyée au moteur (−1..1, + = droite), pour l'affichage. */
  force = 0;
  private active = false;
  private keepAlive = 0;
  private detecting = false;
  /** Rotation imposée au volant (degrés), ou null pour laisser celle du pilote Logitech. */
  range: number | null = null;
  onChange: () => void = () => {};

  static get supported(): boolean {
    return !!hid() && isSecureContext;
  }

  get connected(): boolean {
    return !!this.dev?.opened;
  }

  get name(): string {
    return this.dev?.productName ?? '';
  }

  /** Demande l'accès au volant (doit suivre un clic). */
  async connect(): Promise<string | null> {
    const h = hid();
    if (!h) return 'Ton navigateur ne gère pas le retour de force : utilise Chrome ou Edge sur ordinateur.';
    try {
      const list = await h.requestDevice({ filters: [{ vendorId: LOGITECH }] });
      const dev = list.find((d) => CLASSIC.has(d.productId)) ?? list[0];
      if (!dev) return 'Aucun volant choisi.';
      return await this.open(dev);
    } catch (e) {
      return `Connexion refusée : ${(e as Error).message}`;
    }
  }

  /** Reprend un volant déjà autorisé (au chargement de la page, sans clic). */
  async resume(): Promise<void> {
    const h = hid();
    if (!h) return;
    try {
      const dev = (await h.getDevices()).find((d) => d.vendorId === LOGITECH && CLASSIC.has(d.productId));
      if (dev) await this.open(dev);
      h.addEventListener('disconnect', (e) => {
        if (e.device === this.dev) {
          this.dev = null;
          this.onChange();
        }
      });
    } catch {
      /* pas de retour de force : le jeu marche sans */
    }
  }

  private async open(dev: HidDevice): Promise<string | null> {
    if (!CLASSIC.has(dev.productId)) return `${dev.productName} n'utilise pas le protocole des G29/G27 : retour de force indisponible.`;
    if (!dev.opened) await dev.open();
    this.dev = dev;
    this.lastForce = this.lastLeds = -1;
    this.springOff();
    this.stop();
    if (this.range) this.setRange(this.range);
    this.onChange();
    return null;
  }

  async disconnect(): Promise<void> {
    const dev = this.dev;
    if (!dev) return;
    this.stop();
    this.setLeds(0);
    await this.flush();
    this.dev = null;
    try {
      await dev.close();
    } catch {
      /* déjà fermé */
    }
    this.onChange();
  }

  /** Rotation du volant (butée physique), en degrés. */
  setRange(deg: number): void {
    this.range = deg;
    const r = Math.round(Math.max(40, Math.min(900, deg)));
    this.send([0xf8, 0x81, r & 0xff, (r >> 8) & 0xff, 0, 0, 0]);
  }

  /** LED du compte-tours (5 LED du G29) : `level` 0..1, clignote au rupteur. */
  setLeds(level: number, flash = false): void {
    const n = Math.max(0, Math.min(5, Math.round(level * 5)));
    let bits = (1 << n) - 1;
    if (flash) bits = Math.floor(performance.now() / 90) % 2 ? 0x1f : 0;
    if (bits === this.lastLeds) return;
    this.lastLeds = bits;
    this.send([0xf8, 0x12, bits, 0, 0, 0, 0]);
  }

  /**
   * Coupe le ressort de rappel interne du volant. Un G29 le remet en marche à sa connexion, et
   * G HUB peut le réactiver : on renvoie donc l'ordre régulièrement.
   */
  private springOff(): void {
    this.send([0xf5, 0, 0, 0, 0, 0, 0]);
  }

  /** Arrête la force constante : le volant devient libre (jamais de recentrage). */
  stop(): void {
    this.force = 0;
    this.active = false;
    this.signal.reset();
    if (this.lastForce === 0x80) return;
    this.lastForce = 0x80;
    this.send([0x13, 0, 0, 0, 0, 0, 0]);
  }

  /**
   * Trouve le sens du moteur : pousse doucement le volant et regarde de quel côté il part.
   * `angle` lit l'angle du volant (degrés, + = droite). Le volant doit être lâché.
   */
  async detect(angle: () => number): Promise<string> {
    if (!this.connected) return "Connecte d'abord le retour de force.";
    this.detecting = true;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    this.springOff();
    const a0 = angle();
    let moved = 0;
    // Force croissante, coupée dès que le volant a bougé de 8°.
    for (let i = 0; i < 40 && Math.abs(moved) < 8; i++) {
      this.raw(Math.min(0.4, 0.12 + i * 0.012));
      await wait(20);
      moved = angle() - a0;
    }
    this.raw(0);
    await wait(120);
    this.detecting = false;
    this.stop();
    if (Math.abs(moved) < 3) return "Le volant n'a pas bougé : lâche-le et vérifie qu'il est alimenté.";
    this.invert = moved < 0;
    return `Sens réglé automatiquement (${this.invert ? 'inversé' : 'normal'}).`;
  }

  /**
   * Un tic de la boucle de force, en conduite.
   * @param torque couple au volant simulé (N·m, + = droite)
   * @param wheelVel vitesse du volant physique (rad/s, + = droite)
   * @param road centrage demandé et surface, pour les effets artificiels
   */
  update(torque: number, wheelVel: number, speed: number, dt: number, road?: Road): void {
    if (this.detecting) return;
    this.active = true;
    this.force = this.signal.update(torque, wheelVel, speed, dt, road);
    if (!this.connected) return;
    this.keepAlive -= dt;
    if (this.keepAlive <= 0) {
      this.keepAlive = 2;
      this.springOff();
    }
    this.constant(this.force);
  }

  get driving(): boolean {
    return this.active;
  }

  /** Force brute vers la droite (détection), sans filtre ni inversion. */
  private raw(level: number): void {
    const inv = this.invert;
    this.invert = false;
    this.constant(level);
    this.invert = inv;
  }

  private constant(level: number): void {
    const v = Math.round(0x80 + (this.invert ? -level : level) * 127);
    const x = Math.max(0, Math.min(255, v));
    if (x === this.lastForce) return;
    this.lastForce = x;
    if (x === 0x80) this.send([0x13, 0, 0, 0, 0, 0, 0]);
    else this.send([0x11, 0x08, x, 0x80, 0, 0, 0]);
  }

  /** Envoie une commande de 7 octets ; une seule à la fois, la plus récente force l'emporte. */
  private send(cmd: number[]): void {
    if (!this.dev?.opened) return;
    // Une seule force en attente : inutile d'envoyer les anciennes.
    if (cmd[0] === 0x11 || cmd[0] === 0x13) this.queue = this.queue.filter((c) => c[0] !== 0x11 && c[0] !== 0x13);
    this.queue.push(cmd);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length && this.dev?.opened) {
      const cmd = this.queue.shift()!;
      try {
        await this.dev.sendReport(0, new Uint8Array(cmd));
      } catch {
        this.queue = [];
        break;
      }
    }
    this.busy = false;
  }

  private async flush(): Promise<void> {
    for (let i = 0; i < 20 && (this.busy || this.queue.length); i++) await new Promise((r) => setTimeout(r, 15));
  }
}
