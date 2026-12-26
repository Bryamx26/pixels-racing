/**
 * « Spéciale du Col Blanc » : spéciale sur neige tassée, ~3,3 km en boucle autour d'un col.
 * Bas-côtés et talus enneigés, plaques de glace à l'ombre des virages, compression au fond de
 * la combe, crête aveugle sous le col, petit saut à la redescente et longue courbe vers l'arrivée.
 */
import { TRACK_FORMAT, type TrackData } from '../trackData';

export const COL_BLANC: TrackData = {
  format: TRACK_FORMAT,
  version: 1,
  name: 'Spéciale du Col Blanc',
  style: 'rally',
  halfWidth: 3.6,
  road: 'neige',
  nodes: [
    { x: -150, z: 0, y: 0, width: 4.2 },
    { x: 0, z: 0, y: 0, width: 4.2 },
    { x: 160, z: 20, y: 1 },
    { x: 300, z: 0, y: 3 },
    { x: 400, z: -80, y: 6 },
    { x: 420, z: -200, y: 9 },
    { x: 360, z: -300, y: 12 },
    { x: 380, z: -410, y: 15 },
    { x: 480, z: -470, y: 17 },
    { x: 600, z: -440, y: 18 },
    { x: 680, z: -500, y: 20 },
    { x: 690, z: -600, y: 22 },
    { x: 640, z: -660, y: 23, width: 3.9 },
    { x: 570, z: -640, y: 23.5, width: 3.9 },
    { x: 520, z: -580, y: 24 },
    { x: 420, z: -620, y: 25 },
    // Sous le col.
    { x: 300, z: -680, y: 26, width: 3.3 },
    { x: 160, z: -650, y: 25, width: 3.3 },
    { x: 40, z: -700, y: 24 },
    { x: -80, z: -640, y: 22 },
    { x: -140, z: -540, y: 19 },
    { x: -250, z: -480, y: 17 },
    { x: -280, z: -370, y: 14 },
    { x: -200, z: -280, y: 11 },
    { x: -260, z: -180, y: 8 },
    { x: -340, z: -110, y: 5 },
    { x: -310, z: -30, y: 2, width: 4 },
  ],
  zones: [
    { from: 6.1, to: 6.7, surface: 'glace' },
    { from: 12.6, to: 13.3, surface: 'glace' },
    { from: 21.6, to: 22.2, surface: 'glace' },
    { from: 25.4, to: 25.9, surface: 'glace' },
  ],
  features: [
    { kind: 'bump', at: 2.4, length: 18, height: 0.25 },
    { kind: 'compression', at: 9.4, length: 30, height: 1.2 },
    { kind: 'crest', at: 16.2, length: 40, height: 1.8 },
    { kind: 'jump', at: 18.6, length: 26, height: 1.1 },
    { kind: 'dip', at: 23.5, length: 16, height: 0.5 },
    { kind: 'bump', at: 24.6, length: 12, height: 0.3 },
  ],
  props: [
    { kind: 'cone', at: 0.15, offset: -5 },
    { kind: 'cone', at: 0.15, offset: 5 },
    { kind: 'sign', at: 5.8, offset: 6.2 },
    { kind: 'rock', at: 7.6, offset: -7.4, size: 1.3 },
    { kind: 'sign', at: 12.2, offset: -6.2 },
    { kind: 'rock', at: 13.0, offset: 7.2 },
    { kind: 'rock', at: 15.4, offset: -7.6 },
    { kind: 'sign', at: 18.1, offset: 6.2 },
    { kind: 'log', at: 20.4, offset: 8 },
    { kind: 'rock', at: 22.5, offset: 7.4, size: 1.4 },
    { kind: 'log', at: 25.0, offset: -8 },
  ],
};
