/**
 * « Spéciale des Trois Vallées » : la piste de démonstration du format de piste (trackData.ts).
 * Tout y est décrit par des données : tracé, largeur, dévers, matières, reliefs et obstacles.
 *
 * ~5 km en boucle, 60 m de dénivelé. Départ sur l'asphalte de la vallée, épingle relevée sur
 * l'asphalte mouillé du pont, route gravillonnée puis gravier en montée (crête, tôle ondulée,
 * saut), col enneigé avec une plaque de glace, descente en gravier vers une compression et un
 * second saut, passage en forêt (terre, boue), lit de rivière ensablé, retour sur l'asphalte.
 */
import { TRACK_FORMAT, type TrackData } from '../trackData';

export const TROIS_VALLEES: TrackData = {
  format: TRACK_FORMAT,
  version: 1,
  name: 'Spéciale des Trois Vallées',
  style: 'rally',
  halfWidth: 4.2,
  road: 'asphalte',
  nodes: [
    { x: -200, z: 0, y: 0, width: 5 },
    { x: 0, z: 0, y: 0, width: 5 },
    { x: 150, z: -20, y: 3, width: 4.6 },
    { x: 260, z: -80, y: 7 },
    { x: 330, z: -170, y: 11 },
    { x: 350, z: -270, y: 14 },
    // Épingle relevée sur le pont mouillé.
    { x: 335, z: -345, y: 16, width: 4.8, run: 6 },
    { x: 290, z: -385, y: 17, width: 5, bank: -8, run: 6 },
    { x: 245, z: -360, y: 18, width: 4.8, bank: -6, run: 6 },
    { x: 240, z: -280, y: 19 },
    { x: 200, z: -200, y: 21 },
    { x: 120, z: -170, y: 23 },
    // Montée en gravier.
    { x: 20, z: -230, y: 26, width: 4 },
    { x: -80, z: -300, y: 30, width: 3.8 },
    { x: -150, z: -400, y: 34 },
    { x: -120, z: -500, y: 38 },
    { x: -20, z: -560, y: 42 },
    { x: 100, z: -600, y: 46 },
    { x: 230, z: -620, y: 50 },
    { x: 360, z: -600, y: 54 },
    // Col enneigé.
    { x: 480, z: -560, y: 58, width: 3.6 },
    { x: 580, z: -500, y: 60, width: 3.5 },
    { x: 650, z: -420, y: 60, width: 3.5, bank: -3 },
    { x: 690, z: -320, y: 58, width: 3.6 },
    { x: 700, z: -200, y: 54, width: 3.9 },
    // Descente vers la forêt.
    { x: 680, z: -90, y: 48, width: 4 },
    { x: 620, z: 0, y: 42 },
    { x: 540, z: 60, y: 35 },
    { x: 440, z: 90, y: 28, width: 3.8 },
    { x: 340, z: 130, y: 20, width: 3.8 },
    { x: 230, z: 170, y: 14 },
    { x: 110, z: 160, y: 9, width: 4.2 },
    { x: 0, z: 120, y: 5, width: 4.6 },
    { x: -120, z: 90, y: 3, width: 5 },
    { x: -250, z: 70, y: 1, width: 5 },
    { x: -330, z: 30, y: 0, width: 5 },
  ],
  zones: [
    { from: 5.5, to: 9, surface: 'asphalte mouillé' },
    { from: 9, to: 11.5, surface: 'asphalte gravillonné' },
    { from: 11.5, to: 20, surface: 'gravier' },
    { from: 19.5, to: 24.5, surface: 'neige', part: 'verge' },
    { from: 20, to: 23.5, surface: 'neige' },
    { from: 21.3, to: 21.9, surface: 'glace' },
    { from: 23.5, to: 27, surface: 'gravier' },
    { from: 27, to: 28.5, surface: 'terre' },
    { from: 28.5, to: 29.3, surface: 'boue' },
    { from: 28.4, to: 29.4, surface: 'boue', part: 'verge' },
    { from: 29.3, to: 30.6, surface: 'terre' },
    { from: 30.6, to: 31.4, surface: 'sable' },
    { from: 30.5, to: 31.5, surface: 'sable', part: 'verge' },
    { from: 31.4, to: 32.5, surface: 'asphalte gravillonné' },
  ],
  features: [
    { kind: 'bump', at: 3.5, length: 22, height: 0.25 },
    { kind: 'crest', at: 13.5, length: 40, height: 2.2 },
    { kind: 'waves', at: 15.5, length: 40, height: 0.16, count: 8 },
    { kind: 'jump', at: 17.4, length: 30, height: 1.6 },
    { kind: 'dip', at: 19, length: 16, height: 0.6 },
    { kind: 'compression', at: 25.8, length: 34, height: 1.8 },
    { kind: 'jump', at: 27.6, length: 26, height: 1.3 },
    { kind: 'bump', at: 29.8, length: 10, height: 0.35 },
    { kind: 'crest', at: 33.3, length: 36, height: 1.6 },
  ],
  props: [
    { kind: 'cone', at: 0.15, offset: -5.6 },
    { kind: 'cone', at: 0.15, offset: 5.6 },
    // Bottes de paille à l'extérieur de l'épingle.
    { kind: 'hay', at: 6.8, offset: -7.2 },
    { kind: 'hay', at: 7.0, offset: -7.2 },
    { kind: 'hay', at: 7.2, offset: -7.2 },
    { kind: 'sign', at: 17.0, offset: 6.5 },
    { kind: 'rock', at: 14.2, offset: 7.5 },
    { kind: 'rock', at: 16.3, offset: -7.8, size: 1.4 },
    { kind: 'rock', at: 18.6, offset: 7.2 },
    { kind: 'sign', at: 27.2, offset: -6.5 },
    { kind: 'log', at: 29.0, offset: -8.5 },
    { kind: 'rock', at: 24.5, offset: 7.6, size: 1.3 },
    { kind: 'rock', at: 26.4, offset: -7.4 },
  ],
};
