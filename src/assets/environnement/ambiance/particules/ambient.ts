/**
 * Particules d'ambiance en jeu : flocons au col enneigé, poussière en suspension sur les pistes
 * sèches, pollen en forêt. Elles naissent autour et devant la caméra, dans la réserve de
 * particules des roues (render/particles.ts) : même dessin, même éclairage, même budget, aucun
 * second système. Elles n'en prennent qu'une petite part (`share`).
 */
import * as THREE from 'three';
import { Puff, type Particles } from '../../../../render/particles';
import type { Biome } from '../../biomes';
import { MOTES } from './asset';

const KIND: Partial<Record<Biome, { mote: number; puff: Puff; rate: number; life: number }>> = {
  neige: { mote: 1, puff: Puff.Powder, rate: 1, life: 7 },
  terre: { mote: 0, puff: Puff.Dust, rate: 0.35, life: 6 },
  foret: { mote: 2, puff: Puff.Dust, rate: 0.25, life: 8 },
};

export class AmbientParticles {
  /** Part maximale de la réserve de particules (0..1). */
  share = 0.18;
  private carry = 0;
  private dir = new THREE.Vector3();

  update(dt: number, camera: THREE.Camera, biome: Biome, particles: Particles, capacity: number, floor: (x: number, z: number) => number): void {
    const k = KIND[biome];
    if (!k || dt <= 0) return;
    const M = MOTES[k.mote];
    // Population visée, puis naissances par seconde pour la tenir.
    const alive = capacity * this.share * k.rate;
    this.carry += (alive / k.life) * dt;
    camera.getWorldDirection(this.dir);
    const c = camera.position;
    while (this.carry >= 1) {
      this.carry -= 1;
      // Dans un volume devant la caméra (là où on les voit), plus dense au premier plan.
      const ahead = 2 + Math.random() ** 1.5 * 28, side = (Math.random() - 0.5) * 24;
      const x = c.x + this.dir.x * ahead - this.dir.z * side, z = c.z + this.dir.z * ahead + this.dir.x * side;
      const g = floor(x, z);
      const y = Math.max(g + 0.2, c.y + (Math.random() - 0.35) * 6);
      const s = M.size[0] + Math.random() * (M.size[1] - M.size[0]);
      particles.emit({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * M.drift,
        vy: -M.fall * (0.6 + Math.random() * 0.8),
        vz: (Math.random() - 0.5) * M.drift,
        life: k.life * (0.7 + Math.random() * 0.6),
        size0: s,
        size1: s,
        alpha: M.alpha[0] + Math.random() * (M.alpha[1] - M.alpha[0]),
        floor: g,
        slopeX: 0,
        slopeZ: 0,
        kind: k.puff,
        color: M.color,
      });
    }
  }
}
