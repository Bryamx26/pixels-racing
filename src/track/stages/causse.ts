/**
 * « Spéciale du Causse » : spéciale en gravier sur un plateau calcaire sec, ~4,3 km en boucle.
 * Longue ligne de départ, crête rapide, tôle ondulée, épingle au bout du plateau, traversée d'un
 * bois en terre avec un saut, enchaînement de courbes le long de la crête nord, seconde épingle
 * dans le vallon ouest puis longue descente bosselée vers l'arrivée.
 */
import { TRACK_FORMAT, type TrackData } from '../trackData';

export const CAUSSE: TrackData = {
  format: TRACK_FORMAT,
  version: 1,
  name: 'Spéciale du Causse',
  style: 'rally',
  halfWidth: 3.8,
  road: 'gravier',
  nodes: [
    { x: -200, z: 0, y: 0, width: 4.4 },
    { x: 0, z: 0, y: 0, width: 4.4 },
    { x: 180, z: 15, y: 1 },
    { x: 350, z: -10, y: 3 },
    { x: 480, z: -60, y: 5 },
    { x: 600, z: -50, y: 6 },
    { x: 700, z: -110, y: 8 },
    { x: 730, z: -220, y: 10 },
    { x: 800, z: -300, y: 12 },
    { x: 900, z: -320, y: 14 },
    // Épingle au bout du plateau.
    { x: 950, z: -360, y: 15, width: 4.2, run: 6 },
    { x: 942, z: -398, y: 15.5, width: 4.3, run: 6 },
    { x: 895, z: -408, y: 16, width: 4.1 },
    { x: 800, z: -440, y: 17 },
    // Le bois : terre, saut.
    { x: 740, z: -520, y: 19, width: 3.5 },
    { x: 760, z: -620, y: 21, width: 3.4 },
    { x: 700, z: -720, y: 23, width: 3.5 },
    { x: 580, z: -760, y: 25 },
    // Crête nord : courbes enchaînées.
    { x: 450, z: -730, y: 26 },
    { x: 340, z: -780, y: 27 },
    { x: 220, z: -740, y: 27 },
    { x: 100, z: -790, y: 26 },
    { x: -40, z: -760, y: 25 },
    { x: -170, z: -780, y: 24 },
    { x: -300, z: -740, y: 22 },
    // Épingle du vallon ouest.
    { x: -400, z: -790, y: 21 },
    { x: -462, z: -858, y: 20, width: 4.1 },
    { x: -512, z: -882, y: 19.5, width: 4.3, run: 6 },
    { x: -548, z: -848, y: 19, width: 4.2, run: 6 },
    { x: -530, z: -775, y: 18 },
    // Descente bosselée.
    { x: -500, z: -650, y: 16 },
    { x: -540, z: -540, y: 14 },
    { x: -480, z: -430, y: 12 },
    { x: -520, z: -320, y: 10 },
    { x: -470, z: -200, y: 7 },
    { x: -400, z: -90, y: 4 },
    { x: -320, z: -20, y: 2, width: 4.2 },
  ],
  zones: [
    { from: 13.6, to: 17.6, surface: 'terre' },
    { from: 15.2, to: 15.8, surface: 'boue' },
    { from: 15.1, to: 15.9, surface: 'boue', part: 'verge' },
    { from: 21.5, to: 22.3, surface: 'sable' },
    { from: 21.4, to: 22.4, surface: 'sable', part: 'verge' },
  ],
  features: [
    { kind: 'crest', at: 2.6, length: 42, height: 1.8 },
    { kind: 'waves', at: 5.2, length: 36, height: 0.14, count: 7 },
    { kind: 'dip', at: 7.4, length: 18, height: 0.5 },
    { kind: 'jump', at: 16.6, length: 28, height: 1.4 },
    { kind: 'crest', at: 19.5, length: 38, height: 1.6 },
    { kind: 'compression', at: 23.4, length: 30, height: 1.2 },
    { kind: 'crest', at: 30.5, length: 40, height: 2 },
    { kind: 'waves', at: 32.6, length: 30, height: 0.12, count: 6 },
    { kind: 'bump', at: 34.4, length: 12, height: 0.3 },
  ],
  props: [
    { kind: 'cone', at: 0.15, offset: -5 },
    { kind: 'cone', at: 0.15, offset: 5 },
    { kind: 'sign', at: 9.6, offset: -6.5 },
    { kind: 'hay', at: 10.6, offset: 7.2 },
    { kind: 'hay', at: 10.85, offset: 7.2 },
    { kind: 'hay', at: 11.1, offset: 7.2 },
    { kind: 'rock', at: 4.4, offset: 7.4 },
    { kind: 'rock', at: 6.3, offset: -7.6, size: 1.3 },
    { kind: 'sign', at: 16.1, offset: 6.2 },
    { kind: 'log', at: 14.6, offset: -8 },
    { kind: 'log', at: 17.2, offset: 8.2 },
    { kind: 'rock', at: 20.3, offset: 7.5, size: 1.4 },
    { kind: 'rock', at: 22.8, offset: -7.3 },
    { kind: 'hay', at: 26.8, offset: 7.2 },
    { kind: 'hay', at: 27.05, offset: 7.2 },
    { kind: 'hay', at: 27.3, offset: 7.2 },
    { kind: 'sign', at: 30, offset: -6.5 },
    { kind: 'rock', at: 31.4, offset: 7.6 },
    { kind: 'rock', at: 33.5, offset: -7.4, size: 1.2 },
  ],
};
