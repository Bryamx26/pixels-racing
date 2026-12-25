/**
 * Couleur de l'interface et opacité des panneaux en piste.
 *
 * L'interface est dessinée en lavande ; les autres couleurs s'en déduisent. Chaque teinte garde
 * sa clarté ou presque, donc les textes restent aussi lisibles partout.
 */
export type ThemeId = 'lavande' | 'glacier' | 'menthe' | 'citron' | 'soleil' | 'peche' | 'rose' | 'argent';

type Rgb = [number, number, number];
/** Clarté et intensité (OKLCH). */
type Tone = [number, number];

interface Theme {
  id: ThemeId;
  name: string;
  /** Teinte (degrés) et tons : accent, bande, bouton, fond. Absents : couleurs d'origine. */
  hue?: number;
  tones?: [Tone, Tone, Tone, Tone];
  /** Force du voile coloré de l'accueil : une teinte chaude éteindrait la voiture. */
  veil: number;
  /** Couleur des alertes, si celle d'origine se confondrait avec le thème. */
  alert?: string;
}

export const THEMES: Theme[] = [
  { id: 'lavande', name: 'Lavande', veil: 0.75 },
  { id: 'glacier', name: 'Glacier', hue: 238, tones: [[0.56, 0.14], [0.79, 0.1], [0.875, 0.06], [0.94, 0.028]], veil: 0.6 },
  { id: 'menthe', name: 'Menthe', hue: 168, tones: [[0.52, 0.1], [0.82, 0.115], [0.9, 0.07], [0.955, 0.032]], veil: 0.45 },
  { id: 'citron', name: 'Citron vert', hue: 122, tones: [[0.52, 0.13], [0.885, 0.2], [0.93, 0.13], [0.965, 0.05]], veil: 0.28 },
  { id: 'soleil', name: 'Soleil', hue: 88, tones: [[0.55, 0.115], [0.865, 0.16], [0.92, 0.095], [0.962, 0.038]], veil: 0.28 },
  { id: 'peche', name: 'Pêche', hue: 48, tones: [[0.55, 0.145], [0.81, 0.115], [0.89, 0.062], [0.95, 0.028]], veil: 0.35, alert: '#ee2a4d' },
  { id: 'rose', name: 'Rose', hue: 356, tones: [[0.56, 0.175], [0.8, 0.12], [0.885, 0.065], [0.948, 0.028]], veil: 0.6 },
  { id: 'argent', name: 'Argent', hue: 270, tones: [[0.5, 0.012], [0.775, 0.008], [0.875, 0.005], [0.945, 0.003]], veil: 0.6 },
];

/** Tons lavande qui correspondent aux quatre tons d'un thème. */
const SOURCE: Tone[] = [[0.62, 0.165], [0.777, 0.125], [0.862, 0.077], [0.928, 0.042]];
const ALERT = '#ff5a36';

/** Variables de la feuille de style, en lavande (mêmes valeurs que `:root`). */
export const BASE: Record<string, string> = {
  '--night': '#0a0710',
  '--lav-1': '#ebe1ff',
  '--lav-2': '#d9c9ff',
  '--lav-3': '#c2a5fb',
  '--lav-4': '#936bd9',
  '--mute': '#b9b1c7',
  '--mute-ink': '#6a6374',
  '--mute-lav': '#5b5268',
  '--dim': '#4a4456',
  '--alert': '#ff5a36',
  '--lav-25': '#d0b9fc',
  '--veil': '#7a4fd0',
  '--mute-2': '#a79fb6',
  '--mute-1': '#c9c1d8',
  '--line-1': '#d8d3df',
  '--line-2': '#cfc8da',
  '--line-3': '#ddd7e6',
  '--soft-1': '#e4e0eb',
  '--soft-2': '#ece8f2',
  '--ink-lav': '#3b2a5e',
  '--night-6': '#3a3446',
  '--night-5': '#2b2636',
  '--night-4': '#2a2234',
  '--night-3': '#1a1522',
  '--night-2': '#120e19',
};
/** Les mêmes en « r g b », pour les fonds transparents. */
const CHANNELS: Record<string, string> = { '--night-rgb': '#0a0710', '--night-2-rgb': '#120e19', '--lav-2-rgb': '#d9c9ff', '--lav-3-rgb': '#c2a5fb' };

/** Opacité d'origine des panneaux en piste ; elle correspond à 80 %. */
export const PANELS: Record<string, number> = { '--o-glass': 0.8, '--o-map': 0.9, '--o-pedals': 0.92, '--o-gear': 0.94, '--o-strip': 0.88, '--o-touch': 0.82, '--o-wheel': 0.42 };
export const OPACITY = { min: 40, max: 100, default: 80 };

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function toLch(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(x, y), ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360];
}

function toLinear(L: number, C: number, H: number): Rgb {
  const x = C * Math.cos((H * Math.PI) / 180), y = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * x + 0.2158037573 * y) ** 3, m = (L - 0.1055613458 * x - 0.0638541728 * y) ** 3, s = (L - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** Couleur la plus proche que l'écran sait afficher. */
function toRgb(L: number, C: number, H: number): Rgb {
  let v = toLinear(L, C, H);
  while (C > 0 && v.some((x) => x < -0.0005 || x > 1.0005)) v = toLinear(L, (C = Math.max(0, C - 0.002)), H);
  return v.map((x) => Math.round(255 * gam(Math.min(1, Math.max(0, x))))) as Rgb;
}

/** Une couleur lavande dans un autre thème ; les couleurs neutres (noir, blanc) ne changent pas. */
function convert(rgb: Rgb, t: Theme): Rgb {
  if (!t.tones || t.hue === undefined) return rgb;
  const [L, C, H] = toLch(rgb);
  if (C < 0.004 || H < 280 || H > 330) return rgb;
  if (L <= 0.55 || C <= 0.036) return toRgb(L, C * Math.min(1, t.tones[0][1] / SOURCE[0][1]), t.hue);
  const i = L < SOURCE[1][0] ? 0 : L < SOURCE[2][0] ? 1 : 2, a = t.tones[i], b = t.tones[i + 1];
  const k = Math.min(1.1, Math.max(-0.3, (L - SOURCE[i][0]) / (SOURCE[i + 1][0] - SOURCE[i][0])));
  return toRgb(a[0] + (b[0] - a[0]) * k, Math.max(0, a[1] + (b[1] - a[1]) * k), t.hue);
}

const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hexOf = (c: Rgb) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

export const themeOf = (id: string): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0];
/** Couleur `#rrggbb` de l'interface dans un thème. */
export const colorIn = (hex: string, t: Theme): string => (hex === ALERT ? t.alert ?? ALERT : hexOf(convert(parse(hex), t)));

/** Opacité d'un panneau : 80 % garde le dessin d'origine, 100 % est plein. */
export function panelOpacity(base: number, percent: number): number {
  const p = Math.min(OPACITY.max, Math.max(OPACITY.min, percent)), d = OPACITY.default;
  return p <= d ? (base * p) / d : base + ((1 - base) * (p - d)) / (100 - d);
}

let current = THEMES[0];
const cache = new Map<string, string>();
/** Pour ce qui est dessiné hors de la feuille de style (garage, éditeur). `alpha` : transparence. */
export function themed(hex: string, alpha = 1): string {
  let c = cache.get(hex);
  if (!c) cache.set(hex, (c = colorIn(hex, current)));
  return alpha === 1 ? c : `rgba(${parse(c).join(', ')}, ${alpha})`;
}

/** Applique la couleur et l'opacité à toute la page. */
export function applyTheme(id: string, opacity: number): void {
  const css = document.documentElement.style;
  current = themeOf(id);
  cache.clear();
  for (const [k, v] of Object.entries(BASE)) css.setProperty(k, themed(v));
  for (const [k, v] of Object.entries(CHANNELS)) css.setProperty(k, parse(themed(v)).join(' '));
  css.setProperty('--veil-o', String(current.veil));
  for (const [k, v] of Object.entries(PANELS)) css.setProperty(k, panelOpacity(v, opacity).toFixed(3));
}
