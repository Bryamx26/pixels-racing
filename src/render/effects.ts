/**
 * Les douze effets du rendu réaliste, chacun derrière un interrupteur (Paramètres > Effets).
 * `set(on)` agit en pleine course : un uniforme partagé passe de 0 à 1, une passe se coupe, une
 * ombre disparaît. Rien n'est recompilé, sauf « Ombres douces » (le type de carte d'ombre).
 *
 * Les effets d'image (occlusion, lumière volumétrique, flou de mouvement, étalonnage) vivent dans
 * le post-traitement : en qualité basse, sans post-traitement, ils n'ont pas d'effet.
 */
import type * as THREE from 'three';

/** Uniformes partagés par les matériaux (valeur 0 = éteint, 1 = allumé). */
export const FX = {
  uFxSnow: { value: 1 },
  uFxRuts: { value: 1 },
  uFxIce: { value: 1 },
  uFxGlow: { value: 1 },
  uFxBacklit: { value: 1 },
};

export type EffectId =
  | 'neige'
  | 'ornieres'
  | 'glace'
  | 'occlusion'
  | 'contact'
  | 'ciel'
  | 'ombres'
  | 'miroir'
  | 'translucide'
  | 'contreJour'
  | 'volumetrique'
  | 'flou'
  | 'etalonnage'
  | 'champVitesse';

export interface EffectInfo {
  id: EffectId;
  name: string;
  hint: string;
  /** Allumé par défaut. */
  on: boolean;
}

/** La liste des interrupteurs, dans l'ordre des douze prompts (le champ de vision à part, éteint). */
export const EFFECTS: EffectInfo[] = [
  { id: 'neige', name: 'Neige procédurale', hint: 'Deux blancs, congères, rides du vent, paillettes', on: true },
  { id: 'ornieres', name: 'Ornières tassées', hint: 'Traces creusées, sculptures, bourrelets', on: true },
  { id: 'glace', name: 'Glace brillante', hint: 'Les vraies plaques de glace de la piste', on: true },
  { id: 'occlusion', name: 'Occlusion ambiante', hint: 'Ombre dans les creux (qualité moyenne et plus)', on: true },
  { id: 'contact', name: 'Ombres de contact', hint: 'Sous chaque voiture et chaque roue', on: true },
  { id: 'ciel', name: 'Ciel photo au couchant', hint: 'Ciel HDRI de Poly Haven (connexion requise)', on: true },
  { id: 'ombres', name: 'Ombres douces', hint: 'Éteint : ombres nettes', on: true },
  { id: 'miroir', name: "Miroir de l'eau", hint: 'Réflexion plane des mares (haute et ultra)', on: true },
  { id: 'translucide', name: 'Neige translucide', hint: 'Le soleil traverse les crêtes', on: true },
  { id: 'contreJour', name: 'Particules à contre-jour', hint: 'La neige soulevée brille face au soleil', on: true },
  { id: 'volumetrique', name: 'Lumière volumétrique', hint: 'Faisceaux des phares, rayons (haute et ultra)', on: true },
  { id: 'flou', name: 'Flou de mouvement', hint: 'Les voitures restent nettes', on: true },
  { id: 'etalonnage', name: 'Étalonnage cinéma', hint: 'Grain, objectif, couleurs de film', on: true },
  { id: 'champVitesse', name: 'Champ de vision à la vitesse', hint: 'Caméra de poursuite, au-delà de 180 km/h', on: false },
];

export type EffectFlags = Record<EffectId, boolean>;

export const defaultEffects = (): EffectFlags => Object.fromEntries(EFFECTS.map((e) => [e.id, e.on])) as EffectFlags;

/** Ce que les effets règlent ailleurs que dans les uniformes partagés (scene.ts s'y conforme). */
export interface EffectTarget {
  setEffect(id: EffectId, on: boolean): void;
}

/** Applique un interrupteur : uniformes partagés, puis la scène pour le reste. */
export function setEffect(target: EffectTarget, id: EffectId, on: boolean): void {
  const v = on ? 1 : 0;
  if (id === 'neige') FX.uFxSnow.value = v;
  else if (id === 'ornieres') FX.uFxRuts.value = v;
  else if (id === 'glace') FX.uFxIce.value = v;
  else if (id === 'translucide') FX.uFxGlow.value = v;
  else if (id === 'contreJour') FX.uFxBacklit.value = v;
  target.setEffect(id, on);
}

/** Tous les interrupteurs d'un coup (chargement, réinitialisation). */
export function applyEffects(target: EffectTarget, flags: EffectFlags): void {
  for (const e of EFFECTS) setEffect(target, e.id, flags[e.id] ?? e.on);
}

/** Rend un matériau sensible aux interrupteurs partagés (onBeforeCompile). */
export function withFx(sh: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(sh.uniforms, FX);
}
