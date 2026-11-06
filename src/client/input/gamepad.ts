/**
 * Manettes Xbox et PlayStation (et compatibles) : type de manette, noms des boutons,
 * navigation dans les menus et raccourcis (menu, carte, remise sur la route).
 * La conduite elle-même est lue dans Controls.read().
 */

export type PadKind = 'xbox' | 'ps' | 'other';

const WHEEL_ID = /wheel|volant|G29|G920|G923|G27|G25|Driving Force|Thrustmaster|T300|T150|T248|TMX|T-GT|Fanatec|Moza|Simucube/i;
const PS_ID = /playstation|dualsense|dualshock|054c|wireless controller|sony/i;
const XBOX_ID = /xbox|xinput|045e|microsoft/i;

export function padKind(pad: Gamepad | null | undefined): PadKind {
  if (!pad) return 'other';
  if (PS_ID.test(pad.id)) return 'ps';
  if (XBOX_ID.test(pad.id)) return 'xbox';
  return 'other';
}

/** Volant ou pédalier : nom connu, ou manette sans disposition standard et sans nom de manette. */
export function isWheelPad(pad: Gamepad): boolean {
  if (WHEEL_ID.test(pad.id)) return true;
  return pad.mapping !== 'standard' && padKind(pad) === 'other';
}

/** Noms des boutons (disposition standard) selon la manette. */
const NAMES: Record<PadKind, Record<string, string>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'VIEW', menu: 'MENU', l3: 'L3', r3: 'R3' },
  ps: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', view: 'CREATE', menu: 'OPTIONS', l3: 'L3', r3: 'R3' },
  other: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'SELECT', menu: 'START', l3: 'L3', r3: 'R3' },
};

let lastKind: PadKind | null = null;

/** Type de la dernière manette utilisée (null si aucune). */
export const currentPadKind = () => lastKind;

export function padName(kind: PadKind): string {
  return kind === 'xbox' ? 'Xbox' : kind === 'ps' ? 'PlayStation' : '';
}

/** Aide des commandes pour la manette donnée. */
export function padHelp(kind: PadKind): string {
  const n = NAMES[kind];
  return `<b>${n.rt}</b>/<b>${n.a}</b> gaz · <b>${n.lt}</b>/<b>${n.b}</b> frein · stick gauche diriger · <b>${n.x}</b>/<b>${n.lb}</b> turbo · <b>${n.y}</b>/<b>${n.rb}</b> objet · <b>${n.menu}</b> pause · <b>${n.view}</b> carte · <b>R3</b> route`;
}

// Boutons de la disposition standard.
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };

function key(code: string): void {
  dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
  dispatchEvent(new KeyboardEvent('keyup', { code, key: code }));
}

/** Éléments de menu atteignables à la manette, dans l'ordre du document. */
function focusables(): HTMLElement[] {
  const list = document.querySelectorAll<HTMLElement>(
    '#screens button, #screens select, #screens input, .roam-map:not([hidden]) button',
  );
  return [...list].filter((el) => {
    if ((el as HTMLButtonElement).disabled || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

/**
 * Lit les boutons à chaque image : navigation dans les menus (croix, stick, A/✕ valider,
 * B/○ retour) et raccourcis en jeu (MENU/OPTIONS pause, VIEW/CREATE carte, L3/R3 route).
 */
export class GamepadUi {
  private prev = new Map<number, boolean[]>();
  private focused: HTMLElement | null = null;
  private repeatAt = 0;
  private lastDir = '';
  onConnect: (kind: PadKind, name: string) => void = () => {};

  constructor() {
    addEventListener('gamepadconnected', (e) => {
      const pad = (e as GamepadEvent).gamepad;
      if (isWheelPad(pad)) return;
      lastKind = padKind(pad);
      this.onConnect(lastKind, padName(lastKind));
    });
    // Souris ou tactile : on retire la surbrillance de la manette.
    addEventListener('pointerdown', () => this.setFocus(null), true);
  }

  poll(now: number): void {
    const pads = navigator.getGamepads?.() ?? [];
    const els = focusables();
    if (this.focused && !els.includes(this.focused)) this.setFocus(null);
    for (const pad of pads) {
      if (!pad || isWheelPad(pad)) continue;
      const was = this.prev.get(pad.index) ?? [];
      const down = pad.buttons.map((b) => b.pressed || b.value > 0.5);
      this.prev.set(pad.index, down);
      const hit = (i: number) => down[i] && !was[i];
      if (down.some(Boolean) || Math.abs(pad.axes[0] ?? 0) > 0.5 || Math.abs(pad.axes[1] ?? 0) > 0.5) lastKind = padKind(pad);

      if (hit(B.menu)) key('Escape');
      if (els.length === 0) {
        // En jeu : carte et remise sur la route (monde ouvert).
        if (hit(B.view)) key('KeyM');
        if (hit(B.l3) || hit(B.r3)) key('KeyR');
        continue;
      }
      if (hit(B.view)) key('KeyM');

      // Menus.
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      const dir = down[B.up] || ay < -0.6 ? 'up' : down[B.down] || ay > 0.6 ? 'down' : down[B.left] || ax < -0.6 ? 'left' : down[B.right] || ax > 0.6 ? 'right' : '';
      if (dir && (dir !== this.lastDir || now >= this.repeatAt)) {
        this.repeatAt = now + (dir !== this.lastDir ? 380 : 130);
        this.move(dir, els);
      }
      this.lastDir = dir;
      if (hit(B.a)) this.activate(els);
      if (hit(B.b)) {
        const back = els.find((el) => /^(back|resume|ok|menu)$/.test(el.dataset.a ?? ''));
        if (back) back.click();
        else key('Escape');
      }
    }
  }

  private setFocus(el: HTMLElement | null): void {
    this.focused?.classList.remove('pad-focus');
    this.focused = el;
    if (!el) return;
    el.classList.add('pad-focus');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private activate(els: HTMLElement[]): void {
    const el = this.focused ?? null;
    if (!el) return this.setFocus(els[0]);
    if (el instanceof HTMLSelectElement) {
      // A/✕ sur une liste : option suivante.
      el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
      el.dispatchEvent(new Event('change'));
    } else if (el instanceof HTMLInputElement && el.type === 'text') {
      el.focus();
    } else el.click();
  }

  /** Déplace la surbrillance vers l'élément le plus proche dans la direction voulue. */
  private move(dir: string, els: HTMLElement[]): void {
    const cur = this.focused;
    if (!cur) return this.setFocus(els[0]);
    // Gauche/droite sur une liste : change la valeur.
    if (cur instanceof HTMLSelectElement && (dir === 'left' || dir === 'right')) {
      const i = cur.selectedIndex + (dir === 'right' ? 1 : -1);
      if (i >= 0 && i < cur.options.length) {
        cur.selectedIndex = i;
        cur.dispatchEvent(new Event('change'));
      }
      return;
    }
    const a = cur.getBoundingClientRect();
    const vertical = dir === 'up' || dir === 'down';
    // Écart bord à bord dans la direction voulue, décalage sur l'autre axe.
    const cands = els
      .filter((el) => el !== cur)
      .map((el) => {
        const r = el.getBoundingClientRect();
        const gap = dir === 'up' ? a.top - r.bottom : dir === 'down' ? r.top - a.bottom : dir === 'left' ? a.left - r.right : r.left - a.right;
        const overlap = vertical ? r.left < a.right && r.right > a.left : r.top < a.bottom && r.bottom > a.top;
        const across = vertical ? Math.abs(r.left + r.width / 2 - (a.left + a.width / 2)) : Math.abs(r.top + r.height / 2 - (a.top + a.height / 2));
        return { el, gap, overlap, across };
      })
      .filter((c) => c.gap > -6);
    // D'abord ce qui est en face (même colonne ou même ligne), le plus proche ; sinon le plus près en biais.
    const inLine = cands.filter((c) => c.overlap);
    let best: HTMLElement | null = null;
    if (inLine.length) {
      const g = Math.min(...inLine.map((c) => c.gap));
      best = inLine.filter((c) => c.gap <= g + 8).sort((x, y) => x.across - y.across)[0].el;
    } else if (cands.length) best = cands.sort((x, y) => x.gap + x.across * 2 - (y.gap + y.across * 2))[0].el;
    if (best) this.setFocus(best);
  }
}
