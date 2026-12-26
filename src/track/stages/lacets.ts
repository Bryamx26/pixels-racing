/**
 * « Spéciale des Lacets » : spéciale sur asphalte de montagne, ~3,7 km en boucle, 85 m de
 * dénivelé. Départ en fond de vallée, montée en lacets serrés (trois épingles, gravillons ramenés
 * à la corde par les coupes), route de crête rapide et bosselée, puis longue descente en courbes
 * vers un sous-bois humide et l'arrivée.
 */
import { TRACK_FORMAT, type TrackData } from '../trackData';

export const LACETS: TrackData = {
  format: TRACK_FORMAT,
  version: 1,
  name: 'Spéciale des Lacets',
  style: 'rally',
  halfWidth: 3.6,
  road: 'asphalte',
  nodes: [
    { x: -150, z: 0, y: 0, width: 4.2 },
    { x: 0, z: 0, y: 0, width: 4.2 },
    { x: 150, z: -10, y: 3 },
    { x: 300, z: -40, y: 7 },
    { x: 450, z: -30, y: 12 },
    { x: 580, z: -50, y: 18.5 },
    // Épingle 1 (gauche).
    { x: 630, z: -95, y: 22, width: 4.2, run: 6 },
    { x: 590, z: -135, y: 25.5 },
    { x: 450, z: -140, y: 32 },
    { x: 330, z: -150, y: 37.5 },
    // Épingle 2 (droite).
    { x: 275, z: -195, y: 41, width: 4.2, run: 6 },
    { x: 320, z: -235, y: 44 },
    { x: 460, z: -230, y: 51 },
    { x: 580, z: -245, y: 56 },
    // Épingle 3 (gauche).
    { x: 635, z: -290, y: 59.5, width: 4.2, run: 6 },
    { x: 590, z: -330, y: 63 },
    { x: 440, z: -330, y: 70 },
    { x: 300, z: -345, y: 75 },
    // Route de crête.
    { x: 180, z: -400, y: 80, width: 3.8 },
    { x: 40, z: -450, y: 83, width: 3.8 },
    { x: -100, z: -420, y: 85 },
    { x: -220, z: -480, y: 85 },
    { x: -330, z: -440, y: 83 },
    // Descente.
    { x: -430, z: -360, y: 78 },
    { x: -470, z: -250, y: 70 },
    { x: -430, z: -150, y: 60 },
    { x: -500, z: -60, y: 48 },
    { x: -560, z: 40, y: 36 },
    { x: -500, z: 120, y: 24 },
    { x: -380, z: 120, y: 15 },
    { x: -300, z: 60, y: 7, width: 4 },
  ],
  zones: [
    { from: 5.4, to: 7.2, surface: 'asphalte gravillonné' },
    { from: 9.4, to: 11.2, surface: 'asphalte gravillonné' },
    { from: 13.4, to: 15.2, surface: 'asphalte gravillonné' },
    { from: 17.6, to: 19.2, surface: 'asphalte gravillonné', part: 'verge' },
    { from: 27.2, to: 29.4, surface: 'asphalte mouillé' },
    { from: 27, to: 29.6, surface: 'boue', part: 'verge' },
  ],
  features: [
    { kind: 'bump', at: 2.2, length: 20, height: 0.22 },
    { kind: 'crest', at: 18.6, length: 34, height: 1.5 },
    { kind: 'dip', at: 20.5, length: 16, height: 0.45 },
    { kind: 'crest', at: 21.6, length: 30, height: 1.2 },
    { kind: 'compression', at: 25.6, length: 32, height: 1.3 },
    { kind: 'bump', at: 29.5, length: 12, height: 0.25 },
  ],
  props: [
    { kind: 'cone', at: 0.15, offset: -5 },
    { kind: 'cone', at: 0.15, offset: 5 },
    { kind: 'hay', at: 5.8, offset: 6.8 },
    { kind: 'hay', at: 6.0, offset: 6.8 },
    { kind: 'hay', at: 6.2, offset: 6.8 },
    { kind: 'sign', at: 9.3, offset: 6.2 },
    { kind: 'hay', at: 9.8, offset: -6.8 },
    { kind: 'hay', at: 10.0, offset: -6.8 },
    { kind: 'hay', at: 10.2, offset: -6.8 },
    { kind: 'hay', at: 13.8, offset: 6.8 },
    { kind: 'hay', at: 14.0, offset: 6.8 },
    { kind: 'hay', at: 14.2, offset: 6.8 },
    { kind: 'rock', at: 19.4, offset: -7.2, size: 1.3 },
    { kind: 'rock', at: 21.2, offset: 7.4 },
    { kind: 'sign', at: 25.2, offset: -6.2 },
    { kind: 'log', at: 28.3, offset: -8 },
    { kind: 'rock', at: 23.8, offset: 7.6, size: 1.2 },
  ],
};
