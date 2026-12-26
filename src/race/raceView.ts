/**
 * Les voitures des pilotes IA à l'écran, et les fantômes du contre-la-montre.
 *
 * Chaque adversaire est une vraie `CarView` (même modèle, mêmes roues, même carrosserie
 * déformable que la voiture du joueur), allégée : niveaux de détail plus rapprochés, pas de
 * vraies lumières de phares (ce sont elles qui coûtent le plus), ombres seulement de près.
 * En contre-la-montre, les voitures IA sont des fantômes translucides qui s'effacent quand la
 * caméra s'en approche (on ne roule pas « dans » un fantôme). Les voitures hors du champ de la
 * caméra ne sont ni mises à jour ni dessinées.
 */
import * as THREE from 'three';
import type { CarId } from '../cars';
import type { Vehicle } from '../physics/vehicle';
import { CarView } from '../render/carView';
import { contactShadow, placeContact } from '../render/scene';
import type { Entrant, Race } from './race';

interface Shown {
  e: Entrant | null;
  car: Vehicle;
  view: CarView;
  /** Matériaux rendus translucides (fantômes), avec leur opacité d'origine. */
  ghost: { m: THREE.Material & { opacity: number }; base: number }[];
  shadows: boolean;
  /** Ombre de contact sous la voiture (aucune sous un fantôme). */
  contact: THREE.Mesh | null;
}

const GHOST_OPACITY = 0.38;
const sphere = new THREE.Sphere();
const frustum = new THREE.Frustum();
const proj = new THREE.Matrix4();

export class RaceView {
  readonly group = new THREE.Group();
  private readonly shown: Shown[] = [];

  constructor(race: Race, model: CarId, mode: 'race' | 'trial') {
    this.group.name = 'RaceCars';
    for (const e of race.entrants) {
      if (e.player) continue;
      this.add(e.car, model, e.paint, e, mode === 'trial');
    }
  }

  /** Ajoute une voiture : un adversaire, ou le fantôme du meilleur temps du joueur. */
  add(car: Vehicle, model: CarId, paint: string, e: Entrant | null, ghost: boolean): CarView {
    const view = new CarView(car, model, { light: true });
    view.sedan.materials.paint.color.set(paint);
    const mats: Shown['ghost'] = [];
    if (ghost) {
      const seen = new Set<THREE.Material>();
      view.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (seen.has(m)) continue;
          seen.add(m);
          const mm = m as THREE.Material & { opacity: number };
          mats.push({ m: mm, base: mm.transparent ? mm.opacity : 1 });
          mm.transparent = true;
          mm.depthWrite = false;
          mm.opacity = (mm.transparent ? mm.opacity : 1) * GHOST_OPACITY;
          mm.needsUpdate = true;
        }
      });
    }
    this.group.add(view.group);
    const contact = ghost ? null : contactShadow();
    if (contact) this.group.add(contact);
    this.shown.push({ e, car, view, ghost: mats, shadows: !ghost, contact });
    return view;
  }

  /** Pose les voitures sur la simulation ; celles hors du champ de la caméra restent figées. */
  update(dt: number, camera: THREE.Camera, headlights: boolean): void {
    proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(proj);
    const cam = camera.position;
    for (const s of this.shown) {
      const p = s.car.pos;
      sphere.center.set(p.x, p.y, p.z);
      sphere.radius = 3.5;
      const visible = frustum.intersectsSphere(sphere);
      s.view.group.visible = visible;
      if (s.contact) s.contact.visible = visible;
      if (!visible) continue;
      s.view.update(dt, { headlights });
      if (s.contact) placeContact(s.contact, s.car);
      const d = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
      // Ombres portées seulement de près : au-delà, elles ne se voient plus et coûtent cher.
      const shadow = s.shadows && d < 45;
      if (shadow !== s.view.castsShadow) s.view.setShadows(shadow);
      if (s.ghost.length) {
        // Le fantôme s'efface quand la caméra entre dedans.
        const fade = Math.max(0, Math.min(1, (d - 4) / 8));
        for (const g of s.ghost) g.m.opacity = g.base * GHOST_OPACITY * fade;
        s.view.group.visible = fade > 0.02;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.shown) {
      s.view.dispose();
      s.contact?.geometry.dispose();
      (s.contact?.material as THREE.Material | undefined)?.dispose();
    }
    this.shown.length = 0;
  }
}
