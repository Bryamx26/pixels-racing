/**
 * Catalogue de la bibliothèque : tous les assets d'environnement, par identifiant.
 * Ajouter un asset = créer son dossier (asset.ts, planche, modèle) et l'inscrire ici.
 */
import type { AssetDef, AssetInfo } from './types';
import { brouillard } from './ambiance/brouillard/asset';
import { debris } from './ambiance/debris/asset';
import { particules } from './ambiance/particules/asset';
import { barriere } from './infrastructure/barriere/asset';
import { cloture } from './infrastructure/cloture/asset';
import { lampadaire } from './infrastructure/lampadaire/asset';
import { panneau } from './infrastructure/panneau/asset';
import { poteau } from './infrastructure/poteau/asset';
import { botteDePaille } from './rallye/botte_de_paille/asset';
import { caisse } from './rallye/caisse/asset';
import { controle } from './rallye/controle/asset';
import { drapeau } from './rallye/drapeau/asset';
import { pneu } from './rallye/pneu/asset';
import { rubalise } from './rallye/rubalise/asset';
import { signalisation } from './rallye/signalisation/asset';
import { spectateur } from './rallye/spectateur/asset';
import { eau } from './terrain/eau/asset';
import { mare } from './terrain/mare/asset';
import { neige } from './terrain/neige/asset';
import { pierre } from './terrain/pierre/asset';
import { rocher } from './terrain/rocher/asset';
import { terre } from './terrain/terre/asset';
import { arbre } from './vegetation/arbre/asset';
import { buisson } from './vegetation/buisson/asset';
import { herbe } from './vegetation/herbe/asset';
import { sapin } from './vegetation/sapin/asset';

export const ASSETS: Record<string, AssetDef> = Object.fromEntries([arbre, sapin, buisson, herbe, rocher, pierre, terre, neige, eau, mare, barriere, panneau, poteau, cloture, lampadaire, spectateur, botteDePaille, pneu, signalisation, drapeau, caisse, rubalise, controle, brouillard, particules, debris].map((a) => [a.info.id, a]));

export const ASSET_IDS = Object.keys(ASSETS);

export function info(id: string): AssetInfo {
  const a = ASSETS[id];
  if (!a) throw new Error(`Asset d'environnement inconnu : ${id}`);
  return a.info;
}
