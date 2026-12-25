/// <reference types="vite/client" />
/**
 * Bibliothèque de modèles : donne le modèle (géométrie + matériaux partagés) d'un asset, pour une
 * variante et un niveau de détail, fabriqué une seule fois puis réutilisé par toutes les instances.
 *
 * Deux sources :
 * - « procedural » (par défaut) : le code de l'asset (asset.ts) fabrique le modèle ;
 * - « glb » : le fichier modele.glb du dossier de l'asset est chargé (GLTFLoader). Ses nœuds
 *   s'appellent `v<variante>_lod<niveau>` ; un matériau qui porte le nom d'un matériau partagé
 *   (« ecorce », « feuillage »…) est remplacé par celui-ci. Un asset sans GLB reste procédural.
 *
 * Remplacer un asset par un modèle détaillé = déposer son modele.glb (mêmes noms de nœuds) dans
 * son dossier : le placement, les instances et les niveaux de détail n'en savent rien.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASSETS } from './catalogue';
import { finish } from './kit/geometry';
import { material, MATERIAL_KEYS } from './kit/materials';
import type { BuiltModel } from './types';

export type ModelSource = 'procedural' | 'glb';

/** Adresses des modele.glb présents dans la bibliothèque (résolues par Vite). */
const GLB = import.meta.glob('./**/modele.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export class AssetLibrary {
  private models = new Map<string, BuiltModel>();
  private scenes = new Map<string, THREE.Object3D>();
  private loading: Promise<void> | null = null;
  /** Vrai quand les modèles demandés sont disponibles. */
  ready: boolean;

  constructor(readonly source: ModelSource = 'procedural') {
    this.ready = source === 'procedural';
  }

  /** Charge (une fois) les GLB des assets donnés ; sans effet en mode procédural. */
  preload(ids: string[] = Object.keys(ASSETS)): Promise<void> {
    if (this.source === 'procedural') return Promise.resolve();
    if (!this.loading) {
      const loader = new GLTFLoader();
      this.loading = Promise.all(
        ids.map(async (id) => {
          const url = GLB[`./${ASSETS[id].info.folder}/modele.glb`];
          if (!url) return;
          try {
            const gltf = await loader.loadAsync(url);
            this.scenes.set(id, gltf.scene);
          } catch (e) {
            console.warn(`Décor : ${id}/modele.glb illisible, modèle procédural gardé`, e);
          }
        }),
      ).then(() => {
        this.ready = true;
      });
    }
    return this.loading;
  }

  /** Le modèle d'un asset (variante, niveau de détail), partagé. */
  model(id: string, variant: number, lod: number): BuiltModel {
    const key = `${id}:${variant}:${lod}`;
    let m = this.models.get(key);
    if (!m) {
      m = this.fromGlb(id, variant, lod) ?? ASSETS[id].build(variant, lod);
      this.models.set(key, m);
    }
    return m;
  }

  private fromGlb(id: string, variant: number, lod: number): BuiltModel | null {
    const root = this.scenes.get(id);
    const node = root?.getObjectByName(`v${variant}_lod${lod}`);
    if (!node) return null;
    // Un maillage à plusieurs matériaux arrive en plusieurs maillages : on les refond en groupes.
    const meshes: THREE.Mesh[] = [];
    node.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    if (!meshes.length) return null;
    const geos = meshes.map((m) => {
      const g = m.geometry.clone();
      if (g.attributes._acover) {
        g.setAttribute('aCover', g.attributes._acover);
        g.deleteAttribute('_acover');
      }
      return finish(g);
    });
    const geometry = mergeGeometries(geos, true)!;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mats = meshes.map((m) => {
      const src = m.material as THREE.Material;
      return MATERIAL_KEYS.includes(src.name) ? material(src.name) : src;
    });
    return { geometry, material: mats };
  }
}
