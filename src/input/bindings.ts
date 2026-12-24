/**
 * Touches et boutons réassignables. Le clavier garde des codes physiques (`KeyboardEvent.code`) :
 * les commandes sont au même endroit en AZERTY et en QWERTY, seul le nom affiché change.
 */
export type KeyAction =
  | 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'clutch' | 'shiftUp' | 'shiftDown' | 'camera'
  | 'lookLeft' | 'lookRight' | 'lookBack' | 'reset' | 'starter' | 'lights' | 'hud' | 'repair' | 'pause';
export type PadAction = 'throttle' | 'brake' | 'handbrake' | 'clutch' | 'shiftUp' | 'shiftDown' | 'camera' | 'reset' | 'repair' | 'pause';

export interface Bindings {
  /** La première touche est celle que le joueur choisit ; les suivantes restent en secours. */
  keys: Record<KeyAction, string[]>;
  pad: Record<PadAction, number>;
}

export const defaultBindings = (): Bindings => ({
  keys: {
    throttle: ['KeyW', 'ArrowUp'],
    brake: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    handbrake: ['Space'],
    clutch: ['ShiftLeft'],
    shiftUp: ['KeyE'],
    shiftDown: ['KeyQ'],
    camera: ['KeyC'],
    lookLeft: ['KeyZ'],
    lookRight: ['KeyX'],
    lookBack: ['KeyV'],
    reset: ['KeyR'],
    starter: ['KeyI'],
    lights: ['KeyL'],
    hud: ['KeyH'],
    repair: ['Backspace'],
    pause: ['Escape', 'KeyP'],
  },
  pad: { throttle: 7, brake: 6, handbrake: 0, clutch: 2, shiftUp: 5, shiftDown: 4, camera: 3, reset: 8, repair: 1, pause: 9 },
});

export const KEY_NAMES: Record<KeyAction, string> = {
  throttle: 'Accélérer',
  brake: 'Freiner',
  left: 'Gauche',
  right: 'Droite',
  handbrake: 'Frein à main',
  clutch: 'Embrayage',
  shiftUp: 'Rapport\u00a0+',
  shiftDown: 'Rapport\u00a0−',
  camera: 'Caméra',
  lookLeft: 'Regard à gauche',
  lookRight: 'Regard à droite',
  lookBack: 'Regard arrière',
  reset: 'Remise en piste',
  starter: 'Démarreur',
  lights: 'Phares',
  hud: 'Tableau de bord',
  repair: 'Réparer',
  pause: 'Pause',
};

/** Réglages relus du navigateur, complétés par les touches d'origine. */
export function mergeBindings(saved?: Partial<Bindings>): Bindings {
  const d = defaultBindings();
  return { keys: { ...d.keys, ...saved?.keys }, pad: { ...d.pad, ...saved?.pad } };
}

/** Autres actions qui utilisent déjà cette touche ou ce bouton. */
export function conflicts<K extends string>(table: Record<K, string[] | number>, action: K): K[] {
  const uses = (v: string[] | number): (string | number)[] => (typeof v === 'number' ? [v] : v);
  const mine = uses(table[action]);
  return (Object.keys(table) as K[]).filter((k) => k !== action && uses(table[k]).some((c) => c !== -1 && mine.includes(c)));
}

// --- Noms affichés -----------------------------------------------------------------------------------

const SPECIAL: Record<string, string> = {
  Space: 'Espace', Escape: 'Échap', Backspace: 'Retour arrière', Enter: 'Entrée', Tab: 'Tab', CapsLock: 'Verr. maj',
  ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite', AltLeft: 'Alt', AltRight: 'Alt Gr',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: 'Suppr', Insert: 'Inser', Home: 'Début', End: 'Fin', PageUp: 'Page ↑', PageDown: 'Page ↓',
};
/** Lettres déplacées sur un clavier français, quand le navigateur ne donne pas la disposition. */
const AZERTY: Record<string, string> = { KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', Semicolon: 'M', KeyM: ',' };
let layout: { get(code: string): string | undefined } | null = null;

/** Demande la disposition du clavier du joueur (Chrome et Edge). */
export async function readLayout(): Promise<void> {
  const k = (navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<typeof layout> } }).keyboard;
  try {
    layout = (await k?.getLayoutMap?.()) ?? null;
  } catch {
    layout = null;
  }
}

export function keyLabel(code: string): string {
  if (SPECIAL[code]) return SPECIAL[code];
  const real = layout?.get(code);
  if (real) return real.toUpperCase();
  if (AZERTY[code]) return AZERTY[code];
  return code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Pavé ');
}

const PAD_LABELS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'VIEW', 'MENU', 'Stick G', 'Stick D', '↑', '↓', '←', '→', 'GUIDE'];
export const padLabel = (b: number): string => (b < 0 ? 'À choisir' : (PAD_LABELS[b] ?? `Bouton ${b + 1}`));

/** Boutons du G29 vus par Chrome ; les autres volants affichent un numéro. */
const WHEEL_LABELS: Record<number, string> = { 0: '✕', 1: '□', 2: '○', 3: '△', 4: 'Palette droite', 5: 'Palette gauche', 6: 'R2', 7: 'L2', 8: 'SHARE', 9: 'OPTIONS', 10: 'R3', 11: 'L3', 19: '+', 20: '−', 23: 'ENTRÉE', 24: 'PS' };
export const wheelLabel = (b: number): string => (b < 0 ? 'À choisir' : (WHEEL_LABELS[b] ?? `Bouton ${b + 1}`));
