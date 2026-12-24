import * as THREE from 'three';
import type { SedanMaterials } from './materials';

export type TurnSignal = 'left' | 'right' | 'hazard' | null;

/**
 * Feux de la berline : jour, croisement, route, position arrière, stop, clignotants, recul.
 * Tout passe par l'intensité émissive des matériaux (aucun coût de rendu) ; deux vrais projecteurs
 * sont créés seulement si on le demande (garage, conduite de nuit).
 */
export class SedanLights {
  private headlights = false;
  private highBeam = false;
  private brake = false;
  private reverse = false;
  private turn: TurnSignal = null;
  private blink = 0;
  private spots: THREE.SpotLight[] = [];

  constructor(
    private m: SedanMaterials,
    parent: THREE.Object3D | null = null,
    realLights = false,
  ) {
    if (realLights && parent) {
      for (const z of [-0.58, 0.58]) {
        const s = new THREE.SpotLight('#eef4ff', 0, 60, 0.42, 0.5, 1.2);
        s.position.set(2.3, 0.66, z);
        s.target.position.set(12, 0, z * 1.6);
        parent.add(s, s.target);
        this.spots.push(s);
      }
    }
    this.apply();
  }

  setHeadlights(on: boolean): void {
    this.headlights = on;
    this.apply();
  }
  setHighBeam(on: boolean): void {
    this.highBeam = on;
    this.apply();
  }
  setBrakeLights(on: boolean): void {
    if (on === this.brake) return;
    this.brake = on;
    this.apply();
  }
  setReverseLights(on: boolean): void {
    if (on === this.reverse) return;
    this.reverse = on;
    this.apply();
  }
  setTurnSignal(side: TurnSignal): void {
    this.turn = side;
    this.blink = 0;
    this.apply();
  }

  /** Clignotement des clignotants (1,4 Hz), à appeler à chaque image. */
  update(dt: number): void {
    if (!this.turn) return;
    this.blink += dt;
    this.apply();
  }

  private apply(): void {
    const m = this.m;
    // Feux de jour toujours allumés ; plus forts en croisement et en route.
    m.headLed.emissiveIntensity = this.headlights ? 3 : 2;
    m.headBeam.emissiveIntensity = this.highBeam ? 4 : this.headlights ? 2.4 : 0.15;
    m.tail.emissiveIntensity = this.headlights ? 1.6 : 0.9;
    m.brake.emissiveIntensity = this.brake ? 3.2 : this.headlights ? 0.6 : 0.25;
    m.reverse.emissiveIntensity = this.reverse ? 2.6 : 0.02;
    const on = Math.floor(this.blink * 2.8) % 2 === 0;
    m.turnL.emissiveIntensity = (this.turn === 'left' || this.turn === 'hazard') && on ? 3 : 0.05;
    m.turnR.emissiveIntensity = (this.turn === 'right' || this.turn === 'hazard') && on ? 3 : 0.05;
    for (const s of this.spots) {
      s.intensity = this.highBeam ? 60 : this.headlights ? 30 : 0;
      s.angle = this.highBeam ? 0.5 : 0.42;
    }
  }
}
