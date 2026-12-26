/**
 * Contrat d'un asset d'environnement : ce que le placement doit savoir (emprise, hauteur, échelle,
 * orientation sur la pente, distances d'affichage) et comment obtenir son modèle 3D, niveau de
 * détail par niveau de détail.
 *
 * Un asset est aujourd'hui fabriqué par du code (`build`) ; il peut être remplacé par un modèle
 * GLB détaillé sans rien toucher d'autre (voir loader.ts et README.md).
 */
import type * as THREE from 'three';

export type AssetCategory = 'vegetation' | 'terrain' | 'infrastructure' | 'rallye' | 'ambiance';

/**
 * Pose sur le sol :
 * - vertical : reste droit (arbres, poteaux, spectateurs), le pied s'enfonce du côté haut de la pente ;
 * - ground : épouse la pente (rochers, débris, neige) ;
 * - lean : penche à moitié (buissons, herbes, bottes, caisses).
 */
export type GroundAlign = 'vertical' | 'ground' | 'lean';

/** Collision physique (cylindre vertical) d'un asset posé là où la voiture peut aller. */
export interface AssetCollision {
  radius: number;
  height: number;
}

/** Données d'un asset, sans Three.js : lues par le placement (et par les tests, sous Node). */
export interface AssetInfo {
  id: string;
  /** Nom affiché sur la planche de référence. */
  name: string;
  category: AssetCategory;
  /** Dossier de l'asset, depuis assets/environnement/. */
  folder: string;
  /** Nombre de variantes (formes différentes du même objet). */
  variants: number;
  /** Noms des variantes (planche, débogage). */
  variantNames?: string[];
  /** Rayon de l'emprise au sol à l'échelle 1 (m) : espacement et distance à la route. */
  radius: number;
  /** Portée horizontale au-dessus du sol (houppier, bras de lampadaire), à l'échelle 1 (m). */
  reach?: number;
  /** Hauteur à l'échelle 1 (m). */
  height: number;
  /** Échelle tirée au hasard entre ces bornes. */
  scale: [number, number];
  align: GroundAlign;
  /** Enfoncement de base dans le sol (m, à l'échelle 1) : un rocher n'est jamais posé sur sa pointe. */
  sink: number;
  /** Distances (m) où l'on passe au niveau de détail suivant (longueur = niveaux - 1). */
  lods: number[];
  /** Au-delà, l'asset n'est plus dessiné (m, multiplié par le réglage de qualité). */
  drawDistance: number;
  /**
   * Densité progressive : part des objets effacés peu à peu sur la fin du dernier niveau de détail
   * (0 = aucun ; 0,9 = il n'en reste qu'un sur dix au bout de la distance d'affichage).
   */
  thin?: number;
  /** Pente du sol maximale (rad) où l'asset peut être posé (0,6 par défaut ; l'eau veut du plat). */
  maxSlope?: number;
  /** Surface de niveau (eau) : jamais enfoncée selon la pente, posée à la hauteur moyenne du sol. */
  level?: boolean;
  /** Porte une ombre (niveaux de détail 0 et 1 seulement). */
  shadows: boolean;
  collision?: AssetCollision;
  /** Objet en longueur (barrière, clôture) : longueur d'un élément, posé bout à bout. */
  segment?: number;
}

/** Un modèle prêt à instancier : géométrie fusionnée (un groupe par matériau) et ses matériaux. */
export interface BuiltModel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

export interface AssetDef {
  info: AssetInfo;
  /** Fabrique la variante `variant` au niveau de détail `lod` (0 = le plus fin). */
  build(variant: number, lod: number): BuiltModel;
}
