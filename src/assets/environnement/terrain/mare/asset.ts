/**
 * Mare : grande flaque permanente au creux d'un pré ou sous les arbres (forme 2 de terrain/eau,
 * même matériau « eau »). Asset à part pour que le placement connaisse sa vraie emprise : il lui
 * faut un sol presque plat sur plusieurs mètres.
 */
import { materials } from '../../kit/materials';
import type { AssetDef } from '../../types';
import { pool } from '../eau/asset';

export const mare: AssetDef = {
  info: {
    id: 'mare',
    name: 'Mare',
    category: 'terrain',
    folder: 'terrain/mare',
    variants: 1,
    radius: 3.2,
    height: 0.05,
    scale: [0.8, 1.15],
    align: 'vertical',
    sink: -0.04,
    maxSlope: 0.045,
    level: true,
    lods: [45, 120],
    drawDistance: 320,
    shadows: false,
  },
  build: (_variant, lod) => ({ geometry: pool(2, lod), material: materials('eau') }),
};
