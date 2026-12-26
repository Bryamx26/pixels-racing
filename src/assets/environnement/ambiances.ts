/**
 * Cadres d'ambiance : le paysage autour d'une épreuve (forêt, montagne, neige en forêt,
 * campagne, collines). Un cadre règle la forêt (part du sol boisé, densité, essences), les haies
 * et les arbres isolés, la brume, les rayons de soleil, les reliefs au loin et l'air (brume
 * lointaine, voile, nuages). Les milieux de biomes.ts (sous-bois, lande, neige, asphalte) gardent
 * la main sur ce qui pousse au bord de la route ; le cadre décide du reste du paysage.
 *
 * Chaque épreuve a son cadre (table EVENTS) ; un monde de l'éditeur reçoit celui que désignent
 * sa matière et son relief (settingFor).
 *
 * Ce module ne dépend ni de Three.js ni du DOM : il tourne aussi dans les tests (Node).
 */
import type { Circuit } from '../../track/circuit';
import { Surface } from '../../physics/ground';

export type SettingId = 'foret' | 'montagne' | 'neige' | 'campagne' | 'collines';

/** Essences d'arbres : asset et variante. */
export const SPECIES = {
  chene: ['arbre', 0],
  frene: ['arbre', 1],
  jeune: ['arbre', 2],
  bouleau: ['arbre', 3],
  peuplier: ['arbre', 4],
  epicea: ['sapin', 0],
  epiceaHaut: ['sapin', 1],
  sapinJeune: ['sapin', 2],
  sapinNeige: ['sapin', 3],
  pin: ['sapin', 4],
} as const satisfies Record<string, readonly [string, number]>;
export type Species = keyof typeof SPECIES;

export interface Setting {
  id: SettingId;
  name: string;
  forest: {
    /** Nombre d'arbres visé sur toute la carte. */
    trees: number;
    /** Part du sol boisé (−1 = aucun bois, 0 = la moitié, 1 = tout). */
    cover: number;
    /** Taille des massifs (m) : grands bois ou bosquets. */
    patch: number;
    /** Distance minimale au bord de la plateforme (m). */
    edge: number;
    /** Espacement des troncs (m, à l'échelle 1) : plus petit = forêt plus serrée. */
    spacing: number;
    /** Part des arbres plantés dans les 140 m autour de la route (le reste, partout). */
    corridor: number;
    /** Arbres épars hors des bois (part du tirage gardée en terrain ouvert). */
    open: number;
  };
  /** Essences et leur poids. */
  species: Partial<Record<Species, number>>;
  /** Arbres isolés à l'extérieur des virages (par virage marqué, 0..1). */
  specimens: number;
  /** Haies (bocage) : tronçons par km de route. */
  hedges: number;
  /** Brume de sous-bois : multiplie les bancs de brume et en ajoute dans les bois. */
  mist: number;
  /** Rayons de soleil entre les arbres (0..1). */
  shafts: number;
  /** Assombrissement sous les arbres (0..1). */
  canopy: number;
  /** Reliefs au loin. */
  hills: {
    /** Hauteur des collines proches et des montagnes lointaines (m). */
    near: number;
    far: number;
    /** Altitudes où la forêt laisse place à la roche, puis à la neige (m). */
    rock: number;
    snow: number;
    /** Couleur des pentes boisées (linéaire). */
    wood: [number, number, number];
    /** Couleur des prés et pentes ouvertes (linéaire). */
    grass: [number, number, number];
  };
  /** Air : brume lointaine (multiplie la densité), voile (turbidité ajoutée), nuages (multiplie). */
  air: { fog: number; haze: number; clouds: number; reliefFog: number };
}

export const SETTINGS: Record<SettingId, Setting> = {
  foret: {
    id: 'foret',
    name: 'Rallye en forêt',
    forest: { trees: 16000, cover: 0.55, patch: 340, edge: 2.6, spacing: 3.1, corridor: 0.62, open: 0.03 },
    species: { chene: 3, frene: 2, jeune: 1.5, bouleau: 1.5, epicea: 2.5, epiceaHaut: 1.5, sapinJeune: 1, pin: 1.2 },
    specimens: 0.5,
    hedges: 0,
    mist: 1.8,
    shafts: 1,
    canopy: 0.85,
    hills: { near: 120, far: 260, rock: 520, snow: 900, wood: [0.034, 0.055, 0.024], grass: [0.09, 0.12, 0.05] },
    air: { fog: 1.25, haze: 0.4, clouds: 1, reliefFog: 0.55 },
  },
  montagne: {
    id: 'montagne',
    name: 'Circuit de montagne',
    forest: { trees: 10000, cover: 0.05, patch: 260, edge: 3, spacing: 3.4, corridor: 0.55, open: 0.05 },
    species: { epicea: 3, epiceaHaut: 2, pin: 2.5, sapinJeune: 1, bouleau: 1, frene: 0.6 },
    specimens: 0.6,
    hedges: 0,
    mist: 1,
    shafts: 0.55,
    canopy: 0.6,
    hills: { near: 230, far: 760, rock: 260, snow: 560, wood: [0.03, 0.048, 0.026], grass: [0.075, 0.095, 0.045] },
    air: { fog: 0.6, haze: -0.4, clouds: 0.8, reliefFog: 0.34 },
  },
  neige: {
    id: 'neige',
    name: 'Route enneigée en forêt',
    forest: { trees: 14000, cover: 0.42, patch: 300, edge: 2.8, spacing: 3, corridor: 0.62, open: 0.03 },
    species: { sapinNeige: 6, epicea: 1.2, epiceaHaut: 1, sapinJeune: 0.8, pin: 0.6 },
    specimens: 0.35,
    hedges: 0,
    mist: 1.6,
    shafts: 0.35,
    canopy: 0.7,
    hills: { near: 170, far: 600, rock: 300, snow: 120, wood: [0.03, 0.045, 0.035], grass: [0.6, 0.63, 0.68] },
    air: { fog: 1.4, haze: 0.5, clouds: 1.3, reliefFog: 0.6 },
  },
  campagne: {
    id: 'campagne',
    name: 'Rallye dans la campagne',
    forest: { trees: 6500, cover: -0.42, patch: 200, edge: 3, spacing: 3.6, corridor: 0.5, open: 0.025 },
    species: { chene: 4, frene: 2.5, peuplier: 2, jeune: 1.2, bouleau: 0.6, pin: 0.6 },
    specimens: 1,
    hedges: 3.2,
    mist: 0.6,
    shafts: 0.4,
    canopy: 0.5,
    hills: { near: 70, far: 180, rock: 900, snow: 2000, wood: [0.04, 0.058, 0.026], grass: [0.12, 0.13, 0.05] },
    air: { fog: 0.9, haze: 0.6, clouds: 0.85, reliefFog: 0.5 },
  },
  collines: {
    id: 'collines',
    name: 'Collines et vallons',
    forest: { trees: 9000, cover: -0.12, patch: 240, edge: 3, spacing: 3.3, corridor: 0.55, open: 0.04 },
    species: { chene: 3, frene: 2, jeune: 1.4, bouleau: 1, peuplier: 0.8, epicea: 1.6, pin: 1 },
    specimens: 0.8,
    hedges: 1.4,
    mist: 1,
    shafts: 0.7,
    canopy: 0.65,
    hills: { near: 130, far: 330, rock: 600, snow: 1100, wood: [0.036, 0.056, 0.026], grass: [0.1, 0.125, 0.05] },
    air: { fog: 1, haze: 0, clouds: 1, reliefFog: 0.48 },
  },
};

export const SETTING_IDS = Object.keys(SETTINGS) as SettingId[];

/** Cadre de chaque épreuve intégrée (par nom). */
const EVENTS: Record<string, SettingId> = {
  'Spéciale des Crêtes': 'foret',
  'Spéciale des Lacets': 'montagne',
  'Spéciale du Col Blanc': 'neige',
  'Spéciale du Causse': 'campagne',
  'Spéciale des Trois Vallées': 'collines',
  "Val d'Orage": 'collines',
};

/** Cadre d'une piste : celui de l'épreuve, sinon celui que désignent sa matière et son relief. */
export function settingFor(c: Circuit): Setting {
  const named = EVENTS[c.def.name];
  if (named) return SETTINGS[named];
  const S = c.samples;
  let snow = 0, asphalt = 0, mud = 0, gravel = 0, y0 = Infinity, y1 = -Infinity;
  for (const s of S) {
    if (s.road === Surface.Snow || s.road === Surface.Ice || s.verge === Surface.Snow) snow++;
    else if (s.road === Surface.Asphalt || s.road === Surface.WetAsphalt || s.road === Surface.Concrete || s.road === Surface.DustyAsphalt) asphalt++;
    else if (s.road === Surface.Mud || s.verge === Surface.Mud) mud++;
    else if (s.road === Surface.RallyGravel || s.road === Surface.Gravel || s.road === Surface.Sand) gravel++;
    y0 = Math.min(y0, s.y);
    y1 = Math.max(y1, s.y);
  }
  const n = S.length;
  if (snow > n * 0.35) return SETTINGS.neige;
  if (y1 - y0 > 55) return SETTINGS.montagne;
  if (!c.def.rally) return SETTINGS.collines;
  if (mud > n * 0.25) return SETTINGS.foret;
  if (gravel > n * 0.45) return SETTINGS.campagne;
  if (asphalt > n * 0.5) return SETTINGS.collines;
  return SETTINGS.foret;
}

/** Tirage d'une essence selon les poids du cadre (r dans 0..1) ; `conifer` force un résineux ou un feuillu. */
export function pickSpecies(s: Setting, r: number, conifer?: boolean): Species {
  const list = (Object.entries(s.species) as [Species, number][]).filter(([k]) => conifer === undefined || (SPECIES[k][0] === 'sapin') === conifer);
  const pool = list.length ? list : (Object.entries(s.species) as [Species, number][]);
  const total = pool.reduce((a, [, w]) => a + w, 0);
  let t = r * total;
  for (const [k, w] of pool) if ((t -= w) <= 0) return k;
  return pool[pool.length - 1][0];
}

/** Part de résineux du cadre. */
export function coniferShare(s: Setting): number {
  let a = 0, t = 0;
  for (const [k, w] of Object.entries(s.species) as [Species, number][]) {
    t += w;
    if (SPECIES[k][0] === 'sapin') a += w;
  }
  return t ? a / t : 0.5;
}
