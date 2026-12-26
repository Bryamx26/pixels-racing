/**
 * Règles de décor par milieu. Distances en mètres AU-DELÀ du bord de la plateforme roulable
 * (accotements et dégagements compris) ; densités pour 100 m de bord de route, de chaque côté.
 *
 * Pour enrichir un milieu : ajouter une règle ici, rien d'autre à toucher.
 */

export type Biome = 'foret' | 'terre' | 'neige' | 'asphalte' | 'circuit';

export interface ScatterRule {
  id: string;
  /** Variantes permises (toutes par défaut). */
  variants?: number[];
  per100: number;
  band: [number, number];
  /** > 1 : plus d'objets près du bord de la bande. */
  bias?: number;
  /** Groupes de n1 à n2 objets, dans un rayon `spread`. */
  cluster?: [number, number];
  spread?: number;
  scale?: [number, number];
  /** Couché le long de la route (andain, banquette de neige). */
  alongRoad?: boolean;
}

export interface LineRule {
  id: string;
  variants?: number[];
  /** Tronçons par km de bord de route ; longueur d'un tronçon (m). */
  perKm: number;
  run: [number, number];
  offset: [number, number];
  /** Espacement (m) pour les objets ponctuels en file (lampadaires) ; sinon la longueur d'un élément. */
  spacing?: number;
  /** road : face tournée vers la route (lampadaire) ; sinon couché le long de la route. */
  facing?: 'road';
}

export interface BiomeRules {
  scatter: ScatterRule[];
  lines: LineRule[];
  /** Part de résineux dans la forêt de fond. */
  conifers: number;
}

export const BIOMES: Record<Exclude<Biome, 'circuit'>, BiomeRules> = {
  // Sous-bois : fougères et herbes, branches mortes, litière, souches de rochers moussus.
  foret: {
    conifers: 0.45,
    scatter: [
      { id: 'herbe', variants: [0, 2], per100: 26, band: [0.2, 6], bias: 1.6, cluster: [2, 5], spread: 1.2 },
      { id: 'buisson', per100: 7, band: [0.8, 14], bias: 1.3, cluster: [1, 3], spread: 2.5 },
      { id: 'debris', variants: [0, 1, 2], per100: 9, band: [0.5, 12] },
      { id: 'debris', variants: [4], per100: 0.6, band: [3, 16] },
      { id: 'rocher', variants: [0, 2], per100: 2.2, band: [1.5, 25], cluster: [1, 3], spread: 3 },
      { id: 'pierre', per100: 3, band: [0.3, 5] },
      // Flaques dans les creux du bas-côté, et une mare de temps en temps sous les arbres.
      { id: 'eau', per100: 0.9, band: [0.2, 4] },
      { id: 'mare', per100: 0.12, band: [8, 40] },
    ],
    lines: [{ id: 'cloture', variants: [0, 2], perKm: 0.35, run: [25, 70], offset: [4, 9] }],
  },
  // Lande sèche des pistes en terre : herbes jaunies, pierres, andains, rochers, buissons épars.
  terre: {
    conifers: 0.3,
    scatter: [
      { id: 'herbe', variants: [1, 2], per100: 30, band: [0.1, 8], bias: 1.5, cluster: [2, 6], spread: 1.4 },
      { id: 'pierre', per100: 10, band: [0.1, 6], bias: 1.4 },
      { id: 'terre', variants: [1], per100: 2.2, band: [0.2, 1.2], alongRoad: true },
      { id: 'terre', variants: [0, 2], per100: 1, band: [2, 10] },
      { id: 'rocher', variants: [0, 1, 2], per100: 2.6, band: [1.5, 30], cluster: [1, 4], spread: 4 },
      { id: 'buisson', variants: [1, 2], per100: 3.5, band: [1.5, 18], cluster: [1, 2], spread: 2 },
      { id: 'debris', variants: [0, 3], per100: 3, band: [0.3, 8] },
      { id: 'eau', per100: 0.5, band: [0.1, 3] },
      { id: 'mare', per100: 0.08, band: [10, 45] },
    ],
    lines: [
      { id: 'cloture', perKm: 0.6, run: [30, 90], offset: [3, 7] },
      { id: 'poteau', variants: [1, 2], perKm: 0.08, run: [1, 1], offset: [1.5, 2.5], spacing: 100, facing: 'road' },
    ],
  },
  // Col enneigé : banquettes de chasse-neige, congères, rochers enneigés, brouillard froid.
  neige: {
    conifers: 1,
    scatter: [
      { id: 'neige', variants: [2], per100: 7, band: [0.1, 1.2], alongRoad: true },
      { id: 'neige', variants: [0, 1], per100: 3.5, band: [1.5, 14], bias: 1.3 },
      { id: 'rocher', variants: [3], per100: 3, band: [1.5, 28], cluster: [1, 3], spread: 3.5 },
      { id: 'pierre', variants: [0, 2], per100: 1.2, band: [0.5, 6] },
      { id: 'herbe', variants: [1], per100: 3, band: [0.5, 5], cluster: [1, 3], spread: 0.8, scale: [0.5, 0.8] },
    ],
    lines: [{ id: 'signalisation', variants: [2], perKm: 0.6, run: [60, 160], offset: [0.6, 0.9], spacing: 25, facing: 'road' }],
  },
  // Route goudronnée de vallée : barrières, lampadaires dans les traversées, bas-côtés tondus.
  asphalte: {
    conifers: 0.35,
    scatter: [
      { id: 'herbe', variants: [0, 2], per100: 14, band: [0.3, 6], bias: 1.4, cluster: [1, 4], spread: 1.2 },
      { id: 'buisson', per100: 4.5, band: [1.5, 16], cluster: [1, 3], spread: 2.5 },
      { id: 'rocher', variants: [0, 1], per100: 0.8, band: [3, 25] },
      { id: 'pierre', variants: [1], per100: 1.5, band: [0.3, 4] },
      { id: 'signalisation', variants: [2], per100: 2, band: [0.6, 0.9] },
      { id: 'eau', variants: [0], per100: 0.3, band: [0.4, 3] },
      { id: 'mare', per100: 0.08, band: [12, 50] },
    ],
    lines: [
      { id: 'barriere', variants: [0, 1], perKm: 0.9, run: [20, 50], offset: [0.4, 0.8] },
      { id: 'lampadaire', perKm: 1.4, run: [120, 260], offset: [1.0, 1.6], spacing: 36, facing: 'road' },
      { id: 'cloture', variants: [0, 1], perKm: 0.3, run: [30, 70], offset: [5, 10] },
    ],
  },
};

/** Circuit fermé : il a déjà ses rails, tribunes et stands ; on garnit seulement les abords. */
export const CIRCUIT_RULES: BiomeRules = {
  conifers: 0.5,
  scatter: [
    { id: 'buisson', per100: 2.5, band: [6, 24], cluster: [1, 3], spread: 3 },
    { id: 'rocher', variants: [0, 1], per100: 0.6, band: [8, 40] },
    { id: 'herbe', variants: [0, 2], per100: 6, band: [2, 10], cluster: [1, 3], spread: 1.5 },
  ],
  // Circuit : éclairage le long de certaines lignes droites.
  lines: [{ id: 'lampadaire', perKm: 1.5, run: [120, 240], offset: [2.5, 3.5], spacing: 40, facing: 'road' }],
};

export const rulesOf = (b: Biome): BiomeRules => (b === 'circuit' ? CIRCUIT_RULES : BIOMES[b]);
