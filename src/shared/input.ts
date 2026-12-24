import { clamp } from './math';

/** Commandes d'une voiture pour un tick. Analogiques pour la manette, 0/1 au clavier et au tactile. */
export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (frein, puis marche arrière à l'arrêt)
  steer: number; // -1 (gauche) .. 1 (droite)
  /** Déclenche le turbo (si la jauge est assez remplie). */
  boost?: boolean;
  /** Utilise l'objet ramassé. */
  item?: boolean;
  // --- Conduite simulation (volant, pédalier, boîte) ---
  /** Direction lue sur un vrai volant : angle des roues proportionnel, sans assistance. */
  raw?: boolean;
  /** Boîte : 0 automatique, 1 séquentielle, 2 levier en H. */
  box?: number;
  /** Levier en H : rapport tenu (−1 marche arrière, 0 point mort, 1..6). */
  gear?: number;
  /** Pédale d'embrayage (0 relâchée .. 1 enfoncée). */
  clutch?: number;
  /** Levier en H sans pédale d'embrayage : embrayage automatique. */
  autoClutch?: boolean;
  /** Boîte séquentielle : palette + / − (vrai pendant un seul tick). */
  shiftUp?: boolean;
  shiftDown?: boolean;
  /** Frein à main (0..1). */
  handbrake?: number;
  /** Aides : ABS (par défaut actif) et antipatinage. */
  abs?: boolean;
  tcs?: boolean;
}

export const NO_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0 };

/**
 * Format réseau compact : [seq, gaz, frein, direction, boutons, embrayage, frein à main, rapport]
 * (valeurs ×100 ; boutons : 1 turbo, 2 objet, 4 rapport +, 8 rapport −, 16 volant, 32 sans ABS,
 * 64 antipatinage, 128 embrayage auto, 256 × boîte).
 */
export type PackedInput = [seq: number, throttle: number, brake: number, steer: number, buttons: number, clutch?: number, handbrake?: number, gear?: number];

export function packInput(seq: number, i: CarInput): PackedInput {
  return [
    seq,
    Math.round(i.throttle * 100),
    Math.round(i.brake * 100),
    Math.round(i.steer * 1000) / 10,
    (i.boost ? 1 : 0) |
      (i.item ? 2 : 0) |
      (i.shiftUp ? 4 : 0) |
      (i.shiftDown ? 8 : 0) |
      (i.raw ? 16 : 0) |
      (i.abs === false ? 32 : 0) |
      (i.tcs ? 64 : 0) |
      (i.autoClutch ? 128 : 0) |
      ((i.box ?? 0) & 3) * 256,
    Math.round((i.clutch ?? 0) * 100),
    Math.round((i.handbrake ?? 0) * 100),
    Math.round(i.gear ?? 0),
  ];
}

/** Décode et valide une commande reçue (les valeurs hors bornes sont ramenées dans les bornes). */
export function unpackInput(p: unknown): { seq: number; input: CarInput } | null {
  if (!Array.isArray(p) || p.length < 4 || !p.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const buttons = p[4] ?? 0;
  return {
    seq: p[0],
    input: {
      throttle: clamp(p[1] / 100, 0, 1),
      brake: clamp(p[2] / 100, 0, 1),
      steer: clamp(p[3] / 100, -1, 1),
      boost: (buttons & 1) !== 0,
      item: (buttons & 2) !== 0,
      shiftUp: (buttons & 4) !== 0,
      shiftDown: (buttons & 8) !== 0,
      raw: (buttons & 16) !== 0,
      abs: (buttons & 32) === 0,
      tcs: (buttons & 64) !== 0,
      autoClutch: (buttons & 128) !== 0,
      box: clamp(Math.floor(buttons / 256) & 3, 0, 2),
      clutch: clamp((p[5] ?? 0) / 100, 0, 1),
      handbrake: clamp((p[6] ?? 0) / 100, 0, 1),
      gear: clamp(Math.round(p[7] ?? 0), -1, 6),
    },
  };
}
