/**
 * Vignettes des trois lumières, photographiées dans le vrai jeu : une seule fois, une par image
 * affichée, puis gardées en mémoire. L'écran qui les demande recouvre la vue 3D pendant ce temps.
 */
import type { Vehicle } from '../physics/vehicle';
import type { Circuit } from '../track/circuit';
import type { CarView } from './carView';
import type { Ambiance, GameScene } from './scene';

export const LIGHTS: { id: Ambiance; name: string }[] = [
  { id: 'morning', name: 'Matin' },
  { id: 'afternoon', name: 'Après-midi' },
  { id: 'sunset', name: 'Coucher de soleil' },
  { id: 'dusk', name: 'Tombée de la nuit' },
];
/** Point du circuit photographié (sortie des esses). */
const SPOT = 676;

export class LightShots {
  private shots = new Map<Ambiance, HTMLCanvasElement>();
  onShot: () => void = () => {};

  constructor(private scene: GameScene, private car: Vehicle, private view: CarView, private circuit: Circuit) {}

  get(a: Ambiance): HTMLCanvasElement | null {
    return this.shots.get(a) ?? null;
  }

  /** Prend la prochaine vignette ; faux quand il n'en manque plus. La voiture revient à sa place. */
  step(current: Ambiance): boolean {
    // La lumière du moment d'abord : elle ne demande aucun recalcul.
    const next = this.shots.has(current) ? LIGHTS.find((l) => !this.shots.has(l.id))?.id : current;
    if (!next) return false;
    const { scene, car, view, circuit } = this;
    const saved = car.save(), mode = scene.mode;
    const s = circuit.samples[SPOT];
    car.reset(s.x, s.z, -Math.atan2(s.tz, s.tx));
    car.repair();
    if (scene.options.ambiance !== next) scene.setAmbiance(next);
    scene.mode = 'chase';
    scene.look = 0;
    view.update(1, { headlights: next !== 'afternoon' });
    scene.updateCamera(car, 1);
    scene.render(0);
    const c = document.createElement('canvas');
    c.width = 736;
    c.height = 440;
    const src = scene.renderer.domElement, k = Math.max(c.width / src.width, c.height / src.height);
    c.getContext('2d')!.drawImage(src, (c.width - src.width * k) / 2, (c.height - src.height * k) / 2, src.width * k, src.height * k);
    this.shots.set(next, c);
    scene.mode = mode;
    car.restore(saved);
    if (next !== current) scene.setAmbiance(current);
    view.update(1, { headlights: current !== 'afternoon' });
    this.onShot();
    return true;
  }
}
