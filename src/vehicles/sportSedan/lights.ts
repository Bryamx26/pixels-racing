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
    /** Position du projecteur droit (le gauche est symétrique). */
    head: { x: number; y: number; z: number } = { x: 2.3, y: 0.66, z: 0.58 },
    /** Lueur des feux éteints (1 : celle de la Tempête ; presque 0 : optiques fumées). */
    private idle = 1,
  ) {
    if (realLights && parent) {
      for (const z of [-head.z, head.z]) {
        const s = new THREE.SpotLight('#eaf1ff', 0, 160, 0.34, 0.8, 1);
        s.position.set(head.x, head.y, z);
        s.target.position.set(40, 0, z * 3);
        parent.add(s, s.target);
        this.spots.push(s);
      }
    }
    this.apply();
  }

  /** Les vrais projecteurs (vides sans `realLights`), lus par la lumière volumétrique. */
  get beams(): readonly THREE.SpotLight[] {
    return this.spots;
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
    const m = this.m, idle = this.idle;
    // Feux de jour toujours allumés ; plus forts en croisement et en route.
    // Au-dessus de 1, le halo (bloom) prend le relais.
    m.headLed.emissiveIntensity = this.headlights ? 7 : 3.2 * idle;
    m.headBeam.emissiveIntensity = this.highBeam ? 16 : this.headlights ? 9 : 0.15 * idle;
    m.tail.emissiveIntensity = this.headlights ? 2.6 : 0.6 * idle;
    m.brake.emissiveIntensity = this.brake ? 9 : this.headlights ? 0.6 : 0.25 * idle;
    m.reverse.emissiveIntensity = this.reverse ? 2.6 : 0.02 * idle;
    const on = Math.floor(this.blink * 2.8) % 2 === 0;
    m.turnL.emissiveIntensity = (this.turn === 'left' || this.turn === 'hazard') && on ? 3 : 0.05 * idle;
    m.turnR.emissiveIntensity = (this.turn === 'right' || this.turn === 'hazard') && on ? 3 : 0.05 * idle;
    for (const s of this.spots) {
      s.intensity = this.highBeam ? 420 : this.headlights ? 230 : 0;
      s.angle = this.highBeam ? 0.4 : 0.34;
      // Croisement : faisceau rabattu vers la route ; route : faisceau à l'horizontale, plus loin.
      s.distance = this.highBeam ? 220 : 160;
      s.target.position.y = this.highBeam ? s.position.y + 0.5 : 0;
    }
  }
}
