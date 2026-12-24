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
  collections?: { outputReports?: { reportId?: number }[] }[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}
interface Hid {
  requestDevice(o: { filters: { vendorId: number; productId?: number }[] }): Promise<HidDevice[]>;
  getDevices(): Promise<HidDevice[]>;
  addEventListener(type: 'connect' | 'disconnect', cb: (e: Event & { device: HidDevice }) => void): void;
}

const LOGITECH = 0x046d;
/** Volants qui comprennent le protocole classique (pas le G920/G923 Xbox, en HID++). */
const CLASSIC = new Set([
  0xc24f, // G29 (PC / PS4)
  0xc266, // G923 PlayStation
  0xc29b, // G27
  0xc299, // G25
  0xc29a, // Driving Force GT
  0xc298, // Driving Force Pro
  0xc294, // Driving Force / mode compatible
]);

/**
 * Modes où le volant tourne et répond comme une manette, mais IGNORE les forces du protocole
 * classique. Un G29 y reste tant que rien ne l'en sort ; G HUB le fait quand il est ouvert, sinon
 * c'est à nous. Il disparaît alors une seconde et revient sous son vrai numéro (0xc24f).
 */
const LOCKED = new Map<number, { report: number; cmds: number[][] }>([
  [0xc260, { report: 0x30, cmds: [[0xf8, 0x09, 0x05, 0x01, 0x01, 0, 0]] }], // G29, bouton sur PS4
  [0xc267, { report: 0x30, cmds: [[0xf8, 0x09, 0x07, 0x01, 0x01, 0, 0]] }], // G923, bouton sur PS4
  [0xc294, { report: 0, cmds: [[0xf8, 0x0a, 0, 0, 0, 0, 0], [0xf8, 0x09, 0x05, 0x01, 0x01, 0, 0]] }], // bouton sur PS3
]);
const usable = (d: HidDevice) => d.vendorId === LOGITECH && (CLASSIC.has(d.productId) || LOCKED.has(d.productId));
/** Sous Windows, un volant apparaît en plusieurs morceaux : seul celui qui a des sorties convient. */
const writable = (d: HidDevice) => !d.collections || d.collections.some((c) => (c.outputReports?.length ?? 0) > 0);
/** Le meilleur candidat : une sortie d'abord, puis le mode complet plutôt qu'un mode bridé. */
function best(list: HidDevice[]): HidDevice | undefined {
  const score = (d: HidDevice) => (writable(d) ? 2 : 0) + (LOCKED.has(d.productId) ? 0 : 1);
  return list.filter(usable).sort((a, b) => score(b) - score(a))[0];
}
const SWITCH_BY_HAND = 'Ferme cette page, mets le petit bouton du volant sur PS3, débranche puis rebranche sa prise USB et son alimentation, rouvre le jeu et clique sur Connecter.';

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
  /** Ce qui empêche la force d'arriver au volant, en clair ; vide si tout va bien. */
  problem = '';
  /** Commandes reçues par le volant et commandes refusées, depuis la connexion. */
  sent = 0;
  failed = 0;
  private failRun = 0;
  private listening = false;
  /** Volant sorti du mode PS4 ou PS3 : on attend qu'il revienne. */
  private switching = false;

  static get supported(): boolean {
    return !!hid() && isSecureContext;
  }

  get connected(): boolean {
    return !!this.dev?.opened;
  }

  get name(): string {
    return this.dev?.productName ?? '';
  }

  /** Numéro du modèle vu par le navigateur (ex. « c24f » : G29 en mode complet). */
  get mode(): string {
    return this.dev ? this.dev.productId.toString(16) : '';
  }

  /** Demande l'accès au volant (doit suivre un clic). */
  async connect(): Promise<string | null> {
    const h = hid();
    if (!h) return 'Ton navigateur ne gère pas le retour de force : utilise Chrome ou Edge sur ordinateur.';
    try {
      this.listen(h);
      const list = await h.requestDevice({ filters: [{ vendorId: LOGITECH }] });
      const dev = best(list) ?? list[0];
      if (!dev) return 'Aucun volant choisi : dans la petite fenêtre de Chrome, clique sur le G29, puis sur Connexion.';
      return await this.open(dev);
    } catch (e) {
      return `Connexion refusée : ${(e as Error).message}. Ferme les autres jeux et onglets qui utilisent le volant, puis réessaie.`;
    }
  }

  /** Reprend un volant déjà autorisé (au chargement de la page, sans clic). */
  async resume(): Promise<void> {
    const h = hid();
    if (!h) return;
    try {
      this.listen(h);
      const dev = best(await h.getDevices());
      if (dev) await this.open(dev);
    } catch {
      /* pas de retour de force : le jeu marche sans */
    }
  }

  private listen(h: Hid): void {
    if (this.listening) return;
    this.listening = true;
    h.addEventListener('disconnect', (e) => {
      if (e.device !== this.dev) return;
      this.dev = null;
      this.queue = [];
      this.onChange();
    });
    // Volant rebranché, ou revenu après un changement de mode : on le reprend sans clic.
    h.addEventListener('connect', (e) => {
      if (this.dev || this.switching || !usable(e.device) || !writable(e.device)) return;
      void this.open(e.device).catch(() => {});
    });
  }

  /**
   * Sort le volant d'un mode qui ignore les forces. Renvoie vrai s'il a quitté ce mode : il
   * revient alors comme un nouvel appareil, que le navigateur peut demander d'autoriser.
   */
  private async unlock(dev: HidDevice): Promise<boolean> {
    const s = LOCKED.get(dev.productId)!;
    let gone = false;
    hid()!.addEventListener('disconnect', (e) => {
      if (e.device === dev) gone = true;
    });
    this.switching = true;
    try {
      for (const c of s.cmds) await dev.sendReport(s.report, new Uint8Array(c));
    } catch {
      /* il a pu partir avant de répondre : on regarde ce qu'il fait */
    }
    for (let i = 0; i < 30 && !gone; i++) await new Promise((r) => setTimeout(r, 100));
    this.switching = false;
    return gone;
  }

  private async open(dev: HidDevice): Promise<string | null> {
    const back = await this.prepare(dev);
    this.problem = back ?? '';
    this.onChange();
    return back;
  }

  private async prepare(dev: HidDevice): Promise<string | null> {
    if (LOCKED.has(dev.productId)) {
      if (!dev.opened) await dev.open();
      if (await this.unlock(dev)) {
        // Déjà autorisé une fois sous son vrai numéro : on le retrouve sans rien demander.
        for (let i = 0; i < 40; i++) {
          const real = (await hid()!.getDevices()).find((d) => usable(d) && writable(d) && !LOCKED.has(d.productId));
          if (real) return this.prepare(real);
          await new Promise((r) => setTimeout(r, 100));
        }
        return 'Ton volant vient de passer en mode PC. Clique encore une fois sur Connecter et choisis-le de nouveau.';
      }
      if (!CLASSIC.has(dev.productId)) {
        await dev.close().catch(() => {});
        return `Ton volant est resté en mode PS4 : dans ce mode, il ignore les forces. ${SWITCH_BY_HAND}`;
      }
    }
    if (!CLASSIC.has(dev.productId)) return `${dev.productName} n'utilise pas le protocole des G29/G27 : retour de force indisponible.`;
    if (!writable(dev)) return `${dev.productName} : cette partie du volant ne reçoit pas de force. Clique sur Connecter et choisis l'autre ligne « G29 ».`;
    if (!dev.opened) await dev.open();
    this.dev = dev;
    this.sent = this.failed = this.failRun = 0;
    this.lastForce = this.lastLeds = -1;
    this.springOff();
    this.stop();
    if (this.range) this.setRange(this.range);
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
   * Essai du moteur : pousse nettement à droite puis à gauche, volant tenu souplement, et dit si
   * le volant a reçu les ordres et s'il a bougé. Ne dépend ni de la voiture ni des réglages.
   */
  async test(angle: () => number): Promise<string> {
    if (!this.connected) return this.problem || "Connecte d'abord le retour de force.";
    this.detecting = true;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const ok = this.sent, bad = this.failed, a0 = angle();
    let moved = 0;
    this.springOff();
    for (const side of [1, -1]) {
      for (let i = 0; i < 25; i++) {
        // Montée en 0,1 s, et arrêt si le volant part trop loin.
        const far = Math.abs(angle() - a0) > 60;
        this.raw(far ? 0 : side * 0.5 * Math.min(1, (i + 1) / 5));
        await wait(20);
        moved = Math.max(moved, Math.abs(angle() - a0));
      }
      this.raw(0);
      await wait(200);
    }
    this.detecting = false;
    this.stop();
    if (this.failed > bad && this.sent === ok) return `Le volant refuse les ordres (mode ${this.mode}). Ferme G HUB et les autres jeux, débranche et rebranche le volant, puis reconnecte-le.`;
    if (moved < 3) return `Ordres reçus, mais le volant n'a pas bougé (mode ${this.mode}). Vérifie que son alimentation est branchée au mur. Si tu as senti les poussées, tout va bien.`;
    return `Le moteur marche : le volant a bougé de ${Math.round(moved)}°.`;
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
        // Un pilote bloqué ne répond jamais : sans limite de temps, plus aucune force ne partirait.
        let timer = 0;
        const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('délai dépassé')), 500) as unknown as number));
        await Promise.race([this.dev.sendReport(0, new Uint8Array(cmd)), late]).finally(() => clearTimeout(timer));
        this.sent++;
        this.failRun = 0;
        if (this.problem) {
          this.problem = '';
          this.onChange();
        }
      } catch {
        this.failed++;
        // L'ordre est perdu : la prochaine force doit repartir, même identique.
        this.lastForce = -1;
        // Un raté isolé ne compte pas ; une série, si, et le joueur doit le savoir.
        if (++this.failRun === 20) {
          this.problem = 'Le volant refuse les forces. Ferme G HUB et les autres jeux, débranche et rebranche le volant, puis reconnecte-le.';
          this.onChange();
        }
        // L'arrêt doit arriver coûte que coûte : le volant ne doit pas rester sous tension.
        if (cmd[0] === 0x13 && this.failRun < 20 && !this.queue.length) {
          await new Promise((r) => setTimeout(r, 20));
          this.queue.push(cmd);
          continue;
        }
        break;
      }
    }
    this.busy = false;
  }

  private async flush(): Promise<void> {
    for (let i = 0; i < 20 && (this.busy || this.queue.length); i++) await new Promise((r) => setTimeout(r, 15));
  }
}
