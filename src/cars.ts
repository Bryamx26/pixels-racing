/**
 * Les voitures du jeu : fiche physique, modèle 3D, caméras et ce que le garage en affiche.
 * Le rendu et la simulation ne connaissent que ces fiches : ajouter une voiture, c'est ajouter
 * une entrée ici.
 */
import type { CarSpec } from './physics/tempete';
import { TEMPETE, TOP_SPEED_KMH, ZERO_TO_100_S } from './physics/tempete';
import { RAFALE, RAFALE_TOP_SPEED_KMH, RAFALE_ZERO_TO_100_S } from './physics/rafale';
import { RALLY_DATA, RALLY_SPEC } from './vehicles/rallyHatch/spec';
import { SPEC, VEHICLE_DATA } from './vehicles/sportSedan/spec';

export type CarId = 'tempete' | 'rafale';

export interface CarDef {
  id: CarId;
  name: string;
  /** Catégorie affichée sous le nom. */
  kind: string;
  spec: CarSpec;
  /** Moteur, en clair (garage). */
  engine: string;
  topSpeed: number;
  zeroTo100: number;
  /** Peinture unie au choix (faux : décoration fixe). */
  paintable: boolean;
  cameras: { driver: { x: number; y: number; z: number }; hood: { x: number; y: number; z: number } };
  /** Position de la caméra pare-chocs (x, m). */
  bumperX: number;
  /** Longueur, pour cadrer le garage. */
  length: number;
  /** Largeur des pneus (m), pour leurs traces. */
  tyreWidth: number;
}

export const CARS: Record<CarId, CarDef> = {
  tempete: {
    id: 'tempete',
    name: 'Tempête',
    kind: 'Berline sportive',
    spec: TEMPETE,
    engine: 'V8 biturbo',
    topSpeed: TOP_SPEED_KMH,
    zeroTo100: ZERO_TO_100_S,
    paintable: true,
    cameras: VEHICLE_DATA.cameras,
    bumperX: 2.35,
    length: SPEC.length,
    tyreWidth: SPEC.tyreWidth,
  },
  rafale: {
    id: 'rafale',
    name: 'Rafale R5',
    kind: 'Voiture de rallye',
    spec: RAFALE,
    engine: '4 cylindres 1,6 l turbo',
    topSpeed: RAFALE_TOP_SPEED_KMH,
    zeroTo100: RAFALE_ZERO_TO_100_S,
    paintable: false,
    cameras: RALLY_DATA.cameras,
    bumperX: RALLY_SPEC.length / 2 - 0.12,
    length: RALLY_SPEC.length,
    tyreWidth: RALLY_SPEC.tyreWidth,
  },
};

export const carDef = (id: string | undefined): CarDef => CARS[(id as CarId) in CARS ? (id as CarId) : 'tempete'];
