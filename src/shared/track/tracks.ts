/**
 * Circuits : une boucle fermée de points de contrôle (unités monde), lissée en spline.
 * Le premier point est la ligne de départ ; la course tourne dans l'ordre des points.
 * Pour ajouter un circuit : un nouvel objet ici. `npm test` vérifie que les portions
 * de piste ne se chevauchent pas et que les virages ne sont pas trop serrés.
 */
export type Surface = 'asphalte' | 'terre' | 'neige';

/** Adhérence de chaque revêtement (multiplie l'adhérence des pneus). */
export const SURFACE_GRIP: Record<Surface, number> = { asphalte: 1, terre: 0.84, neige: 0.72 };
export const SURFACE_NAMES: Record<Surface, string> = { asphalte: 'Asphalte', terre: 'Terre', neige: 'Neige' };

export interface TrackDef {
  id: string;
  name: string;
  /** Taille de l'image du circuit (monde). */
  width: number;
  height: number;
  points: [number, number][];
  /** Graine du décor (arbres, tribunes). */
  seed: number;
  grass: string;
  /** Pont : la piste se croise en ce point, le second passage est en hauteur. */
  bridge?: [number, number];
  /**
   * Décor : ville (rues et immeubles), forêt de pins, bord de mer (la mer au sud, sous la
   * corniche) ou montagne enneigée. Sans thème : campagne.
   */
  theme?: 'city' | 'forest' | 'coast' | 'snow';
  /** Revêtement : la terre et la neige accrochent moins que l'asphalte (par défaut). */
  surface?: Surface;
  /** Rivière (décor) : ligne médiane et largeur ; la piste la franchit sur des ponts. */
  river?: { points: [number, number][]; width: number };
  /** Parc (décor) : polygone de pelouse, et un étang (centre, rayons). */
  park?: [number, number][];
  pond?: [number, number, number, number];
}

export const TRACKS: TrackDef[] = [
  {
    id: 'neon',
    name: 'Circuit Néon',
    width: 3100,
    height: 2150,
    seed: 7,
    grass: '#3f8f3a',
    points: [
      [1000, 1900], [1500, 1900], [1950, 1900], [2400, 1880], [2700, 1700], [2780, 1350], [2600, 1050],
      [2700, 760], [2830, 520], [2740, 290], [2350, 200], [1950, 250], [1700, 450], [1600, 800],
      [1400, 1000], [1150, 900], [1080, 600], [950, 320], [650, 220], [350, 300], [250, 600],
      [400, 850], [700, 950], [800, 1200], [660, 1450], [440, 1515], [295, 1578], [235, 1720], [295, 1862], [440, 1915], [660, 1910],
    ],
  },
  {
    id: 'lac',
    name: 'Anneau du Lac',
    width: 2900,
    height: 1800,
    seed: 23,
    grass: '#4a9a3c',
    points: [
      [1100, 1550], [1600, 1550], [2100, 1540], [2500, 1400], [2650, 1050], [2500, 700], [2100, 520],
      [1750, 640], [1500, 520], [1250, 330], [850, 300], [480, 420], [280, 780], [300, 1180],
      [450, 1450], [700, 1550],
    ],
  },
  {
    id: 'huit',
    name: 'Le Grand Huit',
    width: 3100,
    height: 2050,
    seed: 41,
    grass: '#3d8a44',
    bridge: [1500, 1000],
    points: [
      [800, 1600], [1150, 1420], [1500, 1000], [1850, 620], [2300, 420], [2750, 620], [2850, 1050],
      [2650, 1480], [2200, 1620], [1850, 1400], [1500, 1000], [1150, 620], [750, 420], [330, 580],
      [230, 1000], [330, 1420], [500, 1600],
    ],
  },
  {
    id: 'ville',
    name: 'Centre-Ville',
    width: 3600,
    height: 2500,
    seed: 77,
    grass: '#4a9a3c',
    theme: 'city',
    bridge: [1450, 1300],
    river: { points: [[2400, -400], [2300, 500], [2450, 1300], [2350, 2100], [2450, 2900]], width: 170 },
    park: [[60, 330], [1000, 330], [1250, 900], [1330, 1300], [1100, 1750], [760, 1960], [60, 1960]],
    pond: [700, 1250, 150, 95],
    points: [
      [600, 2150], [1000, 2150], [1200, 1850], [1450, 1300], [1700, 850], [2050, 700], [2600, 650], [3100, 800],
      [3300, 1200], [3150, 1650], [2700, 1900], [2200, 1950], [1850, 1750], [1450, 1300], [1100, 1000], [850, 600],
      [500, 450], [250, 800], [300, 1300], [250, 1800], [350, 2100],
    ],
  },
  // Spéciales de rallye (vue 3D) : terre en forêt, lacets dans la neige, corniche en bord de mer.
  {
    id: 'pinede',
    name: 'Spéciale de la Pinède',
    width: 4400,
    height: 3400,
    seed: 103,
    grass: '#6f9a3a',
    theme: 'forest',
    surface: 'terre',
    points: [
      [1200, 3000], [1900, 3050], [2500, 2950], [3000, 3050], [3500, 2900], [3850, 2550], [3650, 2250], [3250, 2080],
      [3250, 1750], [3450, 1580], [3800, 1500], [4000, 1150], [3700, 800], [3200, 680], [2850, 820], [2500, 620],
      [2000, 450], [1450, 700], [1350, 1000], [1600, 1300], [1500, 1650], [1050, 1800], [600, 1780], [450, 2150],
      [700, 2600], [900, 2900],
    ],
  },
  {
    id: 'col',
    name: 'Col des Neiges',
    width: 3300,
    height: 3900,
    seed: 211,
    grass: '#e8eef4',
    theme: 'snow',
    surface: 'neige',
    points: [
      [1200, 3500], [2600, 3500], [2950, 3380], [2970, 3070], [2600, 2950], [1000, 2950], [700, 2830], [680, 2520],
      [1000, 2400], [2600, 2400], [2950, 2280], [2970, 1970], [2600, 1850], [1000, 1850], [700, 1730], [680, 1420],
      [1000, 1300], [2600, 1300], [2950, 1180], [2970, 870], [2600, 750], [1000, 750], [550, 800], [330, 1200],
      [330, 2000], [330, 2800], [380, 3300], [700, 3500],
    ],
  },
  {
    id: 'corniche',
    name: 'La Corniche',
    width: 4400,
    height: 3000,
    seed: 307,
    grass: '#8fa94a',
    theme: 'coast',
    surface: 'asphalte',
    points: [
      [1000, 2500], [1800, 2600], [2600, 2450], [3300, 2550], [3900, 2300], [4000, 1800], [3600, 1500], [3700, 1000],
      [3300, 600], [2750, 650], [2500, 1050], [2100, 1000], [1700, 600], [1000, 450], [600, 800], [850, 1150],
      [1250, 1350], [1300, 1650], [1050, 1850], [600, 1900], [400, 2300], [600, 2550],
    ],
  },
];

/** Circuits créés dans l'éditeur (envoyés par l'hôte d'une salle ou chargés en solo). */
const custom = new Map<string, TrackDef>();

export function registerTrack(def: TrackDef): void {
  custom.set(def.id, def);
}

export function getTrackDef(id: string): TrackDef {
  return TRACKS.find((t) => t.id === id) ?? custom.get(id) ?? TRACKS[0];
}

export const isOfficialTrack = (id: string) => TRACKS.some((t) => t.id === id);

/** Taille du monde de l'éditeur. */
export const EDITOR_WIDTH = 3000;
export const EDITOR_HEIGHT = 2000;

/** Construit la définition d'un circuit personnalisé ; l'id dépend des points (même tracé = même id). */
export function customTrackDef(name: string, points: [number, number][]): TrackDef {
  let h = 2166136261;
  for (const [x, y] of points) h = Math.imul(h ^ (Math.round(x) * 31 + Math.round(y)), 16777619);
  return {
    id: 'perso-' + (h >>> 0).toString(36),
    name: name.slice(0, 24) || 'Mon circuit',
    width: EDITOR_WIDTH,
    height: EDITOR_HEIGHT,
    seed: h >>> 0,
    grass: '#43913d',
    points: points.map(([x, y]) => [Math.round(x), Math.round(y)]),
  };
}

/** Modèle de départ : un ovale allongé avec une petite chicane. */
export const EDITOR_TEMPLATE: [number, number][] = [
  [1200, 1650], [1800, 1650], [2350, 1600], [2650, 1300], [2650, 800], [2350, 450], [1800, 380],
  [1450, 520], [1150, 380], [650, 420], [350, 750], [350, 1250], [650, 1600],
];
