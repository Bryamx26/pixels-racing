/**
 * Navigation entre les écrans, à la souris, au clavier, à la manette et au volant.
 * Clavier : flèches, Entrée, Échap. Manette et volant : croix, A ou ✕ pour valider, B ou ○ pour
 * revenir. Le déplacement suit la place des boutons à l'écran, sans liste à tenir à jour.
 */
import { isWheelPad, pads } from '../input/controls';
import { $, $$ } from './dom';

export type ScreenId = 'home' | 'modes' | 'race' | 'results' | 'garage' | 'circuits' | 'settings' | 'controls' | 'pause' | 'drive' | 'editor';
const INNER: ScreenId[] = ['garage', 'circuits', 'settings', 'controls'];
const TITLES: Partial<Record<ScreenId, string>> = { modes: 'Jouer', race: 'Contre l’IA', results: 'Résultats', garage: 'Garage', circuits: 'Circuits', settings: 'Paramètres', controls: 'Commandes', pause: 'Pause', editor: 'Éditeur de mondes' };
const VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover';

/** Croix d'un volant : Chrome la donne sur l'axe 9, de −1 (haut) à 1 par huitièmes de tour. */
export function hat(v: number | undefined): [number, number] {
  // Au repos l'axe sort de −1..1 ; 0 pile = jamais lu.
  if (v === undefined || v === 0 || Math.abs(v) > 1.01) return [0, 0];
  const k = Math.round((v + 1) * 3.5) % 8;
  return [k >= 1 && k <= 3 ? 1 : k >= 5 ? -1 : 0, k >= 3 && k <= 5 ? 1 : k <= 1 || k === 7 ? -1 : 0];
}

export class Nav {
  screen: ScreenId = 'home';
  /** Écran d'où l'on est venu : l'accueil, la page des modes ou la pause. */
  origin: 'home' | 'modes' | 'pause' = 'home';
  /** Suspend la manette et le volant (calibrage, choix d'un bouton). */
  mute = false;
  onChange: (to: ScreenId, from: ScreenId) => void = () => {};
  /** Retour depuis un écran sans parent (pause : reprendre ; accueil : rien). */
  onBack: (from: ScreenId) => void = () => {};
  /** Le joueur navigue au clavier, à la manette ou au volant : on montre où il est. */
  private keys = false;
  private held = '';
  private repeatAt = 0;
  private enterTimer = 0;
  /** Dernier bouton utilisé sur chaque écran : on le retrouve en revenant. */
  private last = new Map<ScreenId, HTMLElement>();

  constructor() {
    for (const b of $$<HTMLButtonElement>('[data-go]')) b.addEventListener('click', () => this.go(b.dataset.go as ScreenId, b.dataset.focus));
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('pointerdown', () => (this.keys = false), true);
  }

  go(to: ScreenId, focus?: string): void {
    const from = this.screen, used = document.activeElement as HTMLElement | null;
    if (used && used !== document.body) this.last.set(from, used);
    if (to === 'home' || to === 'modes' || to === 'pause') this.origin = to;
    this.screen = to;
    // Sur <html> aussi : la taille de base des textes dépend de l'écran.
    document.body.dataset.screen = document.documentElement.dataset.screen = to;
    $('home').hidden = to !== 'home';
    $('modes').hidden = to !== 'modes';
    $('race').hidden = to !== 'race';
    $('results').hidden = to !== 'results';
    $('pause').hidden = to !== 'pause';
    $('editor').hidden = to !== 'editor';
    const inner = INNER.includes(to);
    $('inner').hidden = !inner;
    for (const s of INNER) $(s).hidden = s !== to;
    for (const b of $$('.tabs button')) b.dataset.go === to ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    document.title = TITLES[to] ? `${TITLES[to]} — Pixels Racing` : 'Pixels Racing — simulation';
    // En piste, un zoom resté du menu cacherait des commandes : on revient à l'échelle 1.
    $$<HTMLMetaElement>('meta[name=viewport]', document.documentElement)[0].content = VIEWPORT + (to === 'drive' ? ', maximum-scale=1' : '');
    this.onChange(to, from);
    if (to === 'drive') {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    // Entrée animée, retirée ensuite pour ne pas rejouer à chaque changement.
    const box = $(inner ? 'inner' : to);
    box.scrollTop = 0;
    clearTimeout(this.enterTimer);
    box.classList.remove('enter');
    void box.offsetWidth;
    box.classList.add('enter');
    this.enterTimer = window.setTimeout(() => box.classList.remove('enter'), 2000);
    const again = from === 'drive' ? undefined : this.last.get(to);
    const first = focus ? $(focus) : again && this.targets().includes(again) ? again : ($$('[data-first]', box)[0] ?? $$(`.tabs [data-go='${to}']`)[0]);
    // Au doigt et à la souris, le focus va sur l'écran lui-même : un lecteur d'écran l'annonce.
    (this.keys && first ? first : $(to)).focus({ preventScroll: true });
  }

  /** Revient à l'accueil, aux modes ou à la pause, selon d'où l'on vient. */
  back(): void {
    if (INNER.includes(this.screen)) this.go(this.origin);
    else this.onBack(this.screen);
  }

  private get root(): HTMLElement {
    const ask = $('exitAsk');
    if (this.screen === 'home' && !ask.hidden) return ask;
    return $(INNER.includes(this.screen) ? 'inner' : this.screen);
  }

  private targets(): HTMLElement[] {
    return $$<HTMLElement>('button, input, [tabindex="0"]', this.root).filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent !== null);
  }

  private key(e: KeyboardEvent): void {
    if (this.screen === 'drive' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    this.keys = true;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] as [number, number] | undefined;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.back();
    } else if (dir) {
      // Sur un curseur, gauche et droite changent la valeur ; dans un champ de texte, elles déplacent le curseur.
      const type = (document.activeElement as HTMLInputElement | null)?.type;
      if (dir[0] && (type === 'range' || type === 'text')) return;
      e.preventDefault();
      this.move(...dir);
    }
  }

  /** Va au bouton le plus proche dans une direction. */
  move(dx: number, dy: number): void {
    const all = this.targets();
    const from = document.activeElement as HTMLElement | null;
    if (!from || !all.includes(from)) {
      ($$('[data-first]', this.root)[0] ?? all[0])?.focus();
      return;
    }
    const a = from.getBoundingClientRect();
    let best: HTMLElement | null = null, score = Infinity;
    for (const e of all) {
      if (e === from) continue;
      const b = e.getBoundingClientRect();
      const along = dx ? dx * (b.left + b.width / 2 - a.left - a.width / 2) : dy * (b.top + b.height / 2 - a.top - a.height / 2);
      if (along < 4) continue;
      // Écart de côté : nul si les deux boutons se font face.
      const side = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
      const gap = dx ? Math.max(0, dx > 0 ? b.left - a.right : a.left - b.right) : Math.max(0, dy > 0 ? b.top - a.bottom : a.top - b.bottom);
      const s = gap + side * 3 + along * 0.05;
      if (s < score) (score = s), (best = e);
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** Manette et volant, à lire à chaque image dans les menus. */
  poll(now: number): void {
    if (this.screen === 'drive') return;
    let act = '';
    for (const p of pads()) {
      const wheel = isWheelPad(p);
      const on = (i: number) => (p.buttons[i]?.value ?? 0) > 0.5;
      let x = 0, y = 0;
      if (wheel) [x, y] = hat(p.axes[9]);
      else if (p.mapping === 'standard') {
        const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
        x = on(15) || ax > 0.6 ? 1 : on(14) || ax < -0.6 ? -1 : 0;
        y = on(13) || ay > 0.6 ? 1 : on(12) || ay < -0.6 ? -1 : 0;
      } else continue;
      if (on(0)) act = 'ok';
      else if (on(wheel ? 2 : 1)) act = 'back';
      else if (y) act = y > 0 ? 'down' : 'up';
      else if (x) act = x > 0 ? 'right' : 'left';
      if (act) break;
    }
    if (this.mute) {
      this.held = act;
      return;
    }
    if (!act) {
      this.held = '';
      return;
    }
    this.keys = true;
    const fresh = act !== this.held;
    if (!fresh && (act === 'ok' || act === 'back' || now < this.repeatAt)) return;
    this.repeatAt = now + (fresh ? 380 : 110);
    this.held = act;
    const el = document.activeElement as HTMLInputElement | null;
    if (act === 'ok') {
      if (el && this.targets().includes(el)) el.click();
      else this.move(0, 1);
    }
    else if (act === 'back') this.back();
    else if ((act === 'left' || act === 'right') && el?.type === 'range') {
      if (act === 'left') el.stepDown();
      else el.stepUp();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else this.move(act === 'left' ? -1 : act === 'right' ? 1 : 0, act === 'up' ? -1 : act === 'down' ? 1 : 0);
  }

  /** Bouton encore enfoncé en arrivant dans un menu : il ne valide rien. */
  hold(): void {
    this.held = 'ok';
  }
}
