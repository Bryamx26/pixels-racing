/**
 * Retour de force des volants Logitech (G29, G27, G25, Driving Force GT / Pro) dans le
 * navigateur, par WebHID (Chrome et Edge). Le protocole est celui des volants « classiques »
 * de Logitech, documenté par le pilote Linux hid-lg4ff : une force constante recalculée
 * 60 fois par seconde, le réglage de la rotation (butée) et les LED du compte-tours du G29.
 *
 * Le jeu calcule lui-même toutes les forces (auto-alignement des pneus, poids du volant,
 * vibreurs, chocs) : le volant ne fait que les appliquer.
 */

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

/** Ce que le jeu fournit à chaque image pour calculer la force. */
export interface FfbFrame {
  /** Couple d'auto-alignement du train avant (−1..1, positif = tire vers la droite). */
  align: number;
  /** Vitesse (m/s). */
  speed: number;
  /** Glissement de l'avant (1 = limite d'adhérence) : au-delà, le volant s'allège. */
  slipFront: number;
  /** Vitesse de rotation du volant (degrés/s), pour l'amortissement. */
  wheelVel: number;
  /** Angle du volant (degrés), pour le poids à l'arrêt. */
  wheelDeg: number;
  /** Secousses : vibreurs, herbe, terre (0..1). */
  rough: number;
  /** En jeu (sinon : simple ressort de rappel, comme dans les menus). */
  driving: boolean;
}

export class WheelFfb {
  private dev: HidDevice | null = null;
  private busy = false;
  private queue: number[][] = [];
  private lastForce = -1;
  private lastLeds = -1;
  private bump = 0;
  private phase = 0;
  /** Intensité générale (0..1) et sens (certains montages tirent à l'envers). */
  strength = 0.7;
  invert = false;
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
    // Ressort de rappel du volant coupé : c'est le jeu qui donne le poids du volant.
    this.send([0xf5, 0, 0, 0, 0, 0, 0]);
    if (this.range) this.setRange(this.range);
    this.onChange();
    return null;
  }

  async disconnect(): Promise<void> {
    const dev = this.dev;
    if (!dev) return;
    this.stop();
    this.setLeds(0);
    this.springOn();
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

  /** Coup dans le volant (choc, mur) : `power` 0..1. */
  impact(power: number): void {
    this.bump = Math.max(this.bump, Math.min(1, power));
  }

  /** Ressort de rappel du volant (menus, pause). */
  springOn(): void {
    this.lastForce = -1;
    this.send([0x13, 0, 0, 0, 0, 0, 0]);
    this.send([0xfe, 0x0d, 0x03, 0x03, 0x60, 0, 0]);
    this.send([0x14, 0, 0, 0, 0, 0, 0]);
  }

  /** Arrête la force constante. */
  stop(): void {
    this.lastForce = 0x80;
    this.send([0x13, 0, 0, 0, 0, 0, 0]);
  }

  /** Force d'essai vers la droite pendant une demi-seconde (vérifier le sens). */
  test(): void {
    this.send([0xf5, 0, 0, 0, 0, 0, 0]);
    this.constant(0.45);
    setTimeout(() => this.stop(), 500);
  }

  private wasDriving = false;

  /** Calcule et envoie la force pour cette image. */
  update(f: FfbFrame, dt: number): void {
    if (!this.connected) return;
    if (!f.driving) {
      if (this.wasDriving) this.springOn();
      this.wasDriving = false;
      return;
    }
    if (!this.wasDriving) this.send([0xf5, 0, 0, 0, 0, 0, 0]);
    this.wasDriving = true;
    // 1. Auto-alignement : le volant revient au centre et devient léger quand l'avant glisse.
    const fade = Math.min(1, f.speed / 6);
    let force = f.align * 0.8 * fade;
    // 2. À l'arrêt et à basse vitesse, les pneus frottent sur le sol : volant lourd.
    const park = 1 - fade;
    force += -Math.sign(f.wheelDeg) * Math.min(1, Math.abs(f.wheelDeg) / 120) * 0.12 * park;
    // 3. Amortissement (inertie de la direction), qui évite les oscillations.
    force += -f.wheelVel * (0.0009 + 0.0012 * park);
    // 4. Vibreurs, herbe, terre : petites secousses alternées.
    this.phase += dt * (18 + f.speed * 0.6);
    if (f.rough > 0) force += Math.sin(this.phase * Math.PI * 2) * 0.16 * f.rough;
    // 5. Chocs.
    if (this.bump > 0) {
      force += (Math.random() < 0.5 ? -1 : 1) * this.bump * 0.7;
      this.bump = Math.max(0, this.bump - dt * 6);
    }
    this.constant(Math.max(-1, Math.min(1, force * this.strength)));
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
    if (cmd[0] === 0x11) this.queue = this.queue.filter((c) => c[0] !== 0x11);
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
